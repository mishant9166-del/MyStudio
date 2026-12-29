import { addClip, addMedia } from './operations';
import {
  getClipDurationUs,
  getTrackAudioRole,
  MAX_AUDIO_TRACKS,
  MAX_TOTAL_TRACKS,
  type EditorProject,
  type TimelineTrack,
} from './schema';
import { assertSignedTimeUs, assertTimeUs, type TimeUs } from './time';

/** Default WebRTC mic processing constraints for voiceover (all off by default). */
export const DEFAULT_VOICEOVER_CONSTRAINTS = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
} as const;

/** Peak amplitude threshold on signed 16-bit PCM (<= -66 dBFS counts as silent). */
export const VOICEOVER_SILENCE_MAX_ABS = 16;

export const VOICEOVER_SILENT_ERROR_MESSAGE =
  'Recorded take is silent (no microphone sound detected). Check that the right microphone is selected, not muted in Windows, and that the Input Level meter moves when you speak.';

export const VOICEOVER_EMPTY_ERROR_MESSAGE =
  'No audio data was captured from the microphone (0 bytes received). Check that your microphone is connected, not muted or in exclusive use by another app, and try recording again.';

export interface WavPcm16Stats {
  dataOffset: number;
  dataSize: number;
  sampleCount: number;
  maxAbs: number;
  rms: number;
  peakDb: number;
  rmsDb: number;
  isSilent: boolean;
}

/**
 * Parses a RIFF/WAVE PCM 16-bit mono buffer by locating its real `data` chunk
 * (handles FFmpeg's 78-byte LIST/INFO headers as well as standard 44-byte headers)
 * and computes peak/RMS level and silence detection.
 */
export function analyzeWavPcm16(wavBytes: Uint8Array): WavPcm16Stats {
  const view = new DataView(wavBytes.buffer, wavBytes.byteOffset, wavBytes.byteLength);
  let dataOffset = Math.min(44, wavBytes.byteLength);
  let dataSize = Math.max(0, wavBytes.byteLength - dataOffset);

  if (
    wavBytes.byteLength >= 12 &&
    view.getUint32(0, false) === 0x52494646 && // 'RIFF'
    view.getUint32(8, false) === 0x57415645 // 'WAVE'
  ) {
    let off = 12;
    while (off + 8 <= wavBytes.byteLength) {
      const chunkId = view.getUint32(off, false);
      const chunkSize = view.getUint32(off + 4, true);
      if (chunkId === 0x64617461) { // 'data'
        dataOffset = off + 8;
        dataSize = Math.max(0, Math.min(chunkSize, wavBytes.byteLength - dataOffset));
        break;
      }
      off += 8 + chunkSize + (chunkSize % 2);
    }
  }

  const sampleCount = Math.floor(dataSize / 2);
  let maxAbs = 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const sample = view.getInt16(dataOffset + i * 2, true);
    const abs = sample < 0 ? -sample : sample;
    if (abs > maxAbs) maxAbs = abs;
    sumSq += sample * sample;
  }

  const rms = sampleCount > 0 ? Math.sqrt(sumSq / sampleCount) : 0;
  const peakDb = maxAbs > 0 ? 20 * Math.log10(maxAbs / 32768) : -96;
  const rmsDb = rms > 0 ? 20 * Math.log10(rms / 32768) : -96;

  return {
    dataOffset,
    dataSize: sampleCount * 2,
    sampleCount,
    maxAbs,
    rms,
    peakDb: Number(peakDb.toFixed(1)),
    rmsDb: Number(rmsDb.toFixed(1)),
    isSilent: maxAbs <= VOICEOVER_SILENCE_MAX_ABS,
  };
}

export interface VoiceoverStreamConfig {
  deviceId: string;
  echoCancellation: boolean;
  noiseSuppression: boolean;
  autoGainControl: boolean;
}

/**
 * Returns true when the live input level meter stream can be reused directly for recording,
 * preventing a second concurrent getUserMedia() stream on the same Windows microphone.
 */
export function shouldReuseVoiceoverStream(
  current: { config: VoiceoverStreamConfig; hasLiveAudioTrack: boolean } | null,
  desired: VoiceoverStreamConfig
): boolean {
  if (!current || !current.hasLiveAudioTrack) return false;
  return (
    current.config.deviceId === desired.deviceId &&
    current.config.echoCancellation === desired.echoCancellation &&
    current.config.noiseSuppression === desired.noiseSuppression &&
    current.config.autoGainControl === desired.autoGainControl
  );
}

/** Warn AFTER the take if cumulative preview video stall exceeds 40 ms (do not stop recording). */
export const PREVIEW_BUFFER_STALL_LIMIT_MS = 40;
/** Stop recording ONLY if the preview picture freezes continuously for over 500 ms. */
export const PREVIEW_FREEZE_STOP_MS = 500;
/** Ignore timer/frame jitter up to 25 ms so normal rAF/decode cadence is not miscounted as a stall. */
export const PREVIEW_JITTER_TOLERANCE_MS = 25;

export function shouldStopForPreviewStall(params: {
  isPlayingVideo: boolean;
  stalledMs: number;
  limitMs?: number;
}): boolean {
  if (!params.isPlayingVideo) return false;
  return params.stalledMs > (params.limitMs ?? PREVIEW_FREEZE_STOP_MS);
}

export interface PreviewStallEvent {
  atMs: number;
  durationMs: number;
  reason: 'picture-frozen' | 'behind-realtime';
}

export interface PreviewStallState {
  hasStarted: boolean;
  startWallMs: number;
  startPlayheadUs: number;
  lastWallMs: number;
  lastPlayheadUs: number;
  consecutiveFreezeMs: number;
  /** Per-event summed stall duration (ignores individual timer jitter <= 25 ms). */
  totalStallMs: number;
  /** True end-to-end drift from take start: max(0, wallElapsedMs - playheadElapsedMs). */
  totalDriftMs: number;
  exceeded: boolean;
  shouldWarn: boolean;
  shouldStop: boolean;
  stallEvents: PreviewStallEvent[];
}

export function createPreviewStallState(initialWallMs: number, initialPlayheadUs: number): PreviewStallState {
  return {
    hasStarted: false,
    startWallMs: initialWallMs,
    startPlayheadUs: initialPlayheadUs,
    lastWallMs: initialWallMs,
    lastPlayheadUs: initialPlayheadUs,
    consecutiveFreezeMs: 0,
    totalStallMs: 0,
    totalDriftMs: 0,
    exceeded: false,
    shouldWarn: false,
    shouldStop: false,
    stallEvents: [],
  };
}

/**
 * Tracks preview video stall time and true cumulative drift across an entire recording take:
 * - Waits until the video playhead actually starts advancing before anchoring startWallMs/startPlayheadUs.
 * - Measures true `totalDriftMs = (nowWallMs - startWallMs) - (nowPlayheadUs - startPlayheadUs)/1000`,
 *   so many small lags (< 25 ms each) can NEVER hide under per-tick jitter tolerance.
 * - Normal zero-mean timer jitter cancels out in `totalDriftMs` instead of falsely inflating.
 * - Sets `shouldWarn` when `totalDriftMs > 40 ms` OR `totalStallMs > 40 ms` (does NOT stop recording).
 * - Sets `shouldStop` ONLY when the picture freezes continuously > 500 ms.
 */
export function updatePreviewStallState(
  state: PreviewStallState,
  nowWallMs: number,
  nowPlayheadUs: number,
  warnLimitMs = PREVIEW_BUFFER_STALL_LIMIT_MS,
  freezeStopMs = PREVIEW_FREEZE_STOP_MS,
  jitterToleranceMs = PREVIEW_JITTER_TOLERANCE_MS
): PreviewStallState {
  if (!state.hasStarted) {
    if (nowPlayheadUs <= state.lastPlayheadUs) {
      return {
        ...state,
        lastWallMs: nowWallMs,
        lastPlayheadUs: nowPlayheadUs,
      };
    }
    return {
      ...state,
      hasStarted: true,
      startWallMs: nowWallMs,
      startPlayheadUs: nowPlayheadUs,
      lastWallMs: nowWallMs,
      lastPlayheadUs: nowPlayheadUs,
    };
  }

  const wallDeltaMs = Math.max(0, nowWallMs - state.lastWallMs);
  const playheadDeltaMs = Math.max(0, (nowPlayheadUs - state.lastPlayheadUs) / 1000);
  const lagMs = wallDeltaMs - playheadDeltaMs;

  let stallDeltaMs = 0;
  let consecutiveFreezeMs = 0;
  let stallEvents = state.stallEvents;

  if (playheadDeltaMs <= 0 && wallDeltaMs > 0) {
    // Picture completely froze during this tick.
    stallDeltaMs = Math.round(wallDeltaMs);
    consecutiveFreezeMs = state.consecutiveFreezeMs + stallDeltaMs;
    stallEvents = [
      ...stallEvents,
      { atMs: Math.round(nowWallMs), durationMs: stallDeltaMs, reason: 'picture-frozen' },
    ];
  } else if (lagMs > jitterToleranceMs) {
    // Video fell noticeably behind real time (beyond normal rAF/frame jitter).
    stallDeltaMs = Math.round(lagMs);
    consecutiveFreezeMs = 0;
    stallEvents = [
      ...stallEvents,
      { atMs: Math.round(nowWallMs), durationMs: stallDeltaMs, reason: 'behind-realtime' },
    ];
  }

  const totalStallMs = state.totalStallMs + stallDeltaMs;
  const elapsedWallMs = Math.max(0, nowWallMs - state.startWallMs);
  const elapsedPlayheadMs = Math.max(0, (nowPlayheadUs - state.startPlayheadUs) / 1000);
  const totalDriftMs = Math.max(0, Math.round(elapsedWallMs - elapsedPlayheadMs));
  const shouldWarn = totalDriftMs > warnLimitMs || totalStallMs > warnLimitMs;
  const shouldStop = consecutiveFreezeMs > freezeStopMs;

  return {
    hasStarted: true,
    startWallMs: state.startWallMs,
    startPlayheadUs: state.startPlayheadUs,
    lastWallMs: nowWallMs,
    lastPlayheadUs: nowPlayheadUs,
    consecutiveFreezeMs,
    totalStallMs,
    totalDriftMs,
    exceeded: shouldWarn,
    shouldWarn,
    shouldStop,
    stallEvents,
  };
}

export interface PlaceVoiceoverParams {
  mediaId: string;
  clipId: string;
  name: string;
  filePath: string;
  durationUs: TimeUs;
  /** Exact timeline start point where recording began (never shifted/moved). */
  startUs: TimeUs;
  /** Signed manual sync nudge in integer microseconds (stored on media asset). */
  syncOffsetUs?: TimeUs;
  preferredTrackId?: string;
  updatedAtIso?: string;
}

export interface PlaceVoiceoverResult {
  project: EditorProject;
  /** Track ID where clip was placed, or null when saved to Media only because track limit was reached. */
  trackId: string | null;
  createdTrack: boolean;
  trackLimitReached?: boolean;
  message?: string;
}

/**
 * Adds a finished voiceover recording to the project library and places its clip
 * at the EXACT `startUs` without ever moving it in time.
 * Priority (Stage U2):
 * 1. Chosen voice track (`preferredTrackId`, default `track-a1`) if free.
 * 2. Another free VOICE track (never a music track).
 * 3. Create a new voice track (undone together with the take).
 * 4. If at the track limit: keep recorded file in Media library and warn (never lose a take).
 */
export function placeVoiceoverRecording(
  project: EditorProject,
  params: PlaceVoiceoverParams
): PlaceVoiceoverResult {
  assertTimeUs(params.durationUs, 'durationUs');
  assertTimeUs(params.startUs, 'startUs');
  const syncOffsetUs = params.syncOffsetUs ?? 0;
  assertSignedTimeUs(syncOffsetUs, 'syncOffsetUs');

  const safeDurUs = Math.max(1000, params.durationUs);
  const startUs = params.startUs;
  const endUs = startUs + safeDurUs;

  const isTrackFree = (trackId: string): boolean => {
    for (const c of project.clips) {
      if (c.trackId !== trackId) continue;
      const cEnd = c.timelineStartUs + getClipDurationUs(c);
      if (c.timelineStartUs < endUs && cEnd > startUs) {
        return false;
      }
    }
    return true;
  };

  const voiceTracks = project.tracks.filter(
    (t) => t.kind === 'audio' && getTrackAudioRole(t) === 'voice'
  );
  const preferredId = params.preferredTrackId ?? 'track-a1';
  const orderedCandidates = [
    ...voiceTracks.filter((t) => t.id === preferredId),
    ...voiceTracks.filter((t) => t.id !== preferredId),
  ];

  let chosenTrackId: string | null = null;
  let createdTrack = false;
  for (const t of orderedCandidates) {
    if (isTrackFree(t.id)) {
      chosenTrackId = t.id;
      break;
    }
  }

  let next = project;
  if (!chosenTrackId) {
    const audioCount = project.tracks.filter((t) => t.kind === 'audio').length;
    if (project.tracks.length >= MAX_TOTAL_TRACKS || audioCount >= MAX_AUDIO_TRACKS) {
      // Never lose a take: keep the recorded file in Media library and tell the user clearly.
      next = addMedia(
        next,
        {
          id: params.mediaId,
          name: params.name,
          filePath: params.filePath,
          kind: 'audio',
          durationUs: safeDurUs,
          syncOffsetUs,
          hasAudio: true,
        },
        params.updatedAtIso
      );
      return {
        project: next,
        trackId: null,
        createdTrack: false,
        trackLimitReached: true,
        message: `All voice tracks are busy and the track limit (${MAX_AUDIO_TRACKS} audio / ${MAX_TOTAL_TRACKS} total) was reached. "${params.name}" was saved to Media — nothing was lost.`,
      };
    }

    const existingIds = new Set(project.tracks.map((t) => t.id));
    let n = audioCount + 1;
    let newId = `track-a${n}`;
    while (existingIds.has(newId)) {
      n++;
      newId = `track-a${n}`;
    }
    const newTrack: TimelineTrack = {
      id: newId,
      name: `A${n} Voiceover`,
      kind: 'audio',
      audioRole: 'voice',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      volumeBp: 10000,
      syncOffsetUs: 0,
      syncLocked: true,
    };
    next = {
      ...next,
      tracks: [...next.tracks, newTrack],
      updatedAt: params.updatedAtIso ?? new Date().toISOString(),
    };
    chosenTrackId = newId;
    createdTrack = true;
  }

  next = addMedia(
    next,
    {
      id: params.mediaId,
      name: params.name,
      filePath: params.filePath,
      kind: 'audio',
      durationUs: safeDurUs,
      syncOffsetUs,
      hasAudio: true,
    },
    params.updatedAtIso
  );

  next = addClip(
    next,
    {
      id: params.clipId,
      trackId: chosenTrackId,
      mediaId: params.mediaId,
      timelineStartUs: startUs,
      sourceInUs: 0,
      sourceOutUs: safeDurUs,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    },
    params.updatedAtIso
  );

  return { project: next, trackId: chosenTrackId, createdTrack };
}
