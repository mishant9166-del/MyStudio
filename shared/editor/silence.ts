import { NOISE_REDUCTION_FILTER, NR_DELAY_SEC_STR } from './audio';
import { rippleDeleteRange } from './operations';
import {
  getClipDurationUs,
  isTrackSyncLocked,
  type EditorProject,
  type TimelineClip,
  type TimelineTrack,
} from './schema';
import { DEFAULT_CLIP_SPEED_BP, getClipSpeedBp, sourceOffsetToTimelineUs } from './speed';
import { US_PER_SECOND, type TimeUs } from './time';
import { getFrameDurationUs, snapDownToFrameUs, snapUpToFrameUs, TRANSCRIPT_CUT_MICRO_FADE_US } from './transcript';

export interface TimeRangeUs {
  startUs: TimeUs;
  endUs: TimeUs;
}

export interface SilenceDetectionSettings {
  /** Noise floor threshold in integer dB (e.g. -35). */
  thresholdDb: number;
  /** Minimum contiguous silence length in integer ms (e.g. 500). */
  minDurationMs: number;
  /** Padding kept on both sides of each cut in integer ms (e.g. 100). */
  padMs: number;
  /** When true, applies highpass+afftdn with exact delay compensation during detection. */
  useNoiseReduction: boolean;
}

export const DEFAULT_SILENCE_SETTINGS: SilenceDetectionSettings = {
  thresholdDb: -35,
  minDurationMs: 500,
  padMs: 100,
  useNoiseReduction: false,
};

export interface DetectedSilenceRegion {
  id: string;
  startUs: TimeUs;
  endUs: TimeUs;
  durationUs: TimeUs;
  /** True when another sync-locked audio-bearing track has speech/audio overlapping this range. */
  hasSpeechConflict: boolean;
  /** Names of sync-locked tracks whose speech conflicts with this silence range. */
  conflictTrackNames: string[];
  /** User review choice: true = remove on apply, false = keep. Defaults to !hasSpeechConflict. */
  remove: boolean;
}

/**
 * Builds the FFmpeg audio filter graph for silencedetect.
 * When useNoiseReduction is true, compensates afftdn's measured 28.083 ms delay
 * (NR_DELAY_SEC_STR) so detected silence timestamps do not shift.
 */
export function buildSilencedetectFilter(params: {
  thresholdDb: number;
  minDurationMs: number;
  useNoiseReduction: boolean;
}): string {
  const threshold = Math.max(-90, Math.min(-1, Math.round(params.thresholdDb)));
  const minDurSec = (Math.max(50, Math.round(params.minDurationMs)) / 1000).toFixed(3);
  const nrPrefix = params.useNoiseReduction
    ? `${NOISE_REDUCTION_FILTER},apad=pad_dur=0.05,atrim=start=${NR_DELAY_SEC_STR},asetpts=PTS-STARTPTS,`
    : '';
  return `${nrPrefix}silencedetect=noise=${threshold}dB:d=${minDurSec}`;
}

/**
 * Parses FFmpeg `silencedetect` stderr output into exact integer microsecond ranges.
 * Handles open-ended trailing silence at EOF using `mediaDurationUs`.
 */
export function parseSilencedetectOutput(stderrText: string, mediaDurationUs: TimeUs): TimeRangeUs[] {
  const ranges: TimeRangeUs[] = [];
  let pendingStartUs: TimeUs | null = null;

  const lines = stderrText.split(/\r?\n/);
  for (const line of lines) {
    const startMatch = line.match(/silence_start:\s*(-?[0-9]+(?:\.[0-9]+)?)/);
    if (startMatch) {
      const sec = Number(startMatch[1]);
      if (Number.isFinite(sec)) {
        pendingStartUs = Math.max(0, Math.round(sec * US_PER_SECOND));
      }
      continue;
    }

    const endMatch = line.match(/silence_end:\s*(-?[0-9]+(?:\.[0-9]+)?)/);
    if (endMatch) {
      const sec = Number(endMatch[1]);
      if (Number.isFinite(sec)) {
        const endUs = Math.min(mediaDurationUs, Math.max(0, Math.round(sec * US_PER_SECOND)));
        const startUs = pendingStartUs ?? 0;
        if (endUs > startUs) {
          ranges.push({ startUs, endUs });
        }
        pendingStartUs = null;
      }
    }
  }

  // Open-ended silence reaching EOF
  if (pendingStartUs !== null && mediaDurationUs > pendingStartUs) {
    ranges.push({ startUs: pendingStartUs, endUs: mediaDurationUs });
  }

  return ranges;
}

/** Merges overlapping or touching sorted ranges. */
function mergeRanges(ranges: TimeRangeUs[]): TimeRangeUs[] {
  if (ranges.length <= 1) return ranges.map((r) => ({ ...r }));
  const sorted = [...ranges].sort((a, b) => a.startUs - b.startUs || a.endUs - b.endUs);
  const out: TimeRangeUs[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const last = out[out.length - 1];
    if (sorted[i].startUs <= last.endUs) {
      last.endUs = Math.max(last.endUs, sorted[i].endUs);
    } else {
      out.push({ ...sorted[i] });
    }
  }
  return out;
}

/** Computes complement (non-silent / speech) ranges inside [windowStartUs, windowEndUs). */
function complementRanges(
  windowStartUs: TimeUs,
  windowEndUs: TimeUs,
  silences: TimeRangeUs[]
): TimeRangeUs[] {
  const merged = mergeRanges(
    silences
      .map((s) => ({
        startUs: Math.max(windowStartUs, s.startUs),
        endUs: Math.min(windowEndUs, s.endUs),
      }))
      .filter((s) => s.endUs > s.startUs)
  );
  const speech: TimeRangeUs[] = [];
  let cursor = windowStartUs;
  for (const s of merged) {
    if (s.startUs > cursor) {
      speech.push({ startUs: cursor, endUs: s.startUs });
    }
    cursor = Math.max(cursor, s.endUs);
  }
  if (cursor < windowEndUs) {
    speech.push({ startUs: cursor, endUs: windowEndUs });
  }
  return speech;
}

/**
 * Maps source-file silence ranges for a single clip onto timeline integer µs,
 * respecting the exact same signed syncOffsetUs convention as exportGraph.ts.
 */
export function mapClipSilencesToTimeline(
  clip: TimelineClip,
  track: TimelineTrack,
  assetSyncOffsetUs: TimeUs,
  sourceSilences: TimeRangeUs[]
): { clipAudioStartUs: TimeUs; clipAudioEndUs: TimeUs; silences: TimeRangeUs[] } {
  const durUs = getClipDurationUs(clip);
  const totalOffsetUs = (track.syncOffsetUs ?? 0) + (assetSyncOffsetUs ?? 0);

  // Positive offset delays audio on timeline; negative offset advances source trim
  const effectiveInUs = totalOffsetUs < 0 ? clip.sourceInUs + Math.abs(totalOffsetUs) : clip.sourceInUs;
  const srcDurUs = Math.max(0, clip.sourceOutUs - clip.sourceInUs);
  const effectiveOutUs = effectiveInUs + srcDurUs;
  const timelineShiftUs = totalOffsetUs > 0 ? totalOffsetUs : 0;

  const clipAudioStartUs = clip.timelineStartUs + timelineShiftUs;
  const clipAudioEndUs = clipAudioStartUs + durUs;

  const silences: TimeRangeUs[] = [];
  for (const s of sourceSilences) {
    const ovStart = Math.max(s.startUs, effectiveInUs);
    const ovEnd = Math.min(s.endUs, effectiveOutUs);
    if (ovEnd <= ovStart) continue;
    const speedBp = getClipSpeedBp(clip);
    const mapOffset = (srcOff: number) =>
      speedBp === DEFAULT_CLIP_SPEED_BP ? srcOff : sourceOffsetToTimelineUs(clip, srcOff);
    silences.push({
      startUs: clipAudioStartUs + mapOffset(ovStart - effectiveInUs),
      endUs: clipAudioStartUs + mapOffset(ovEnd - effectiveInUs),
    });
  }

  return { clipAudioStartUs, clipAudioEndUs, silences };
}

/**
 * Computes candidate silence regions on `primaryTrackId`, checking ALL other
 * sync-locked audio-bearing tracks (strictly by `isTrackSyncLocked`, never by name).
 *
 * - Applies `padMs` symmetrically inward and snaps inward to frame boundaries
 *   (`snapUp` start, `snapDown` end) so speech edges are never clipped.
 * - Any candidate overlapping speech (non-silence) on another sync-locked track is
 *   flagged `hasSpeechConflict: true` and defaulted to `remove: false` (Keep).
 */
export function buildDetectedSilences(params: {
  project: EditorProject;
  primaryTrackId: string;
  sourceSilencesByMediaId: Record<string, TimeRangeUs[]>;
  settings: SilenceDetectionSettings;
}): DetectedSilenceRegion[] {
  const { project, primaryTrackId, sourceSilencesByMediaId, settings } = params;
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const primaryTrack = trackMap.get(primaryTrackId);
  if (!primaryTrack) {
    throw new Error(`Track "${primaryTrackId}" not found.`);
  }

  const padUs = Math.max(0, Math.round(settings.padMs) * 1000);
  const frameUs = getFrameDurationUs(project.settings.fps);

  // 1. Collect candidate timeline silence intervals from the primary track
  const rawPrimarySilences: TimeRangeUs[] = [];
  const primaryClips = project.clips.filter((c) => c.trackId === primaryTrackId);
  for (const clip of primaryClips) {
    const asset = mediaMap.get(clip.mediaId);
    if (!asset || asset.kind === 'image') continue;
    if (asset.kind === 'video' && asset.hasAudio === false) continue;
    const mapped = mapClipSilencesToTimeline(
      clip,
      primaryTrack,
      asset.syncOffsetUs ?? 0,
      sourceSilencesByMediaId[asset.id] ?? []
    );
    rawPrimarySilences.push(...mapped.silences);
  }

  const mergedCandidates = mergeRanges(rawPrimarySilences);
  if (mergedCandidates.length === 0) return [];

  // 2. Collect non-silent (speech) intervals on ALL OTHER sync-locked tracks (by flag, not name)
  const otherSpeechByTrack: Array<{ trackName: string; speech: TimeRangeUs[] }> = [];
  if (isTrackSyncLocked(primaryTrack)) {
    for (const track of project.tracks) {
      if (track.id === primaryTrackId) continue;
      if (!isTrackSyncLocked(track)) continue;

      const trackSpeech: TimeRangeUs[] = [];
      const trackClips = project.clips.filter((c) => c.trackId === track.id);
      for (const clip of trackClips) {
        const asset = mediaMap.get(clip.mediaId);
        if (!asset || asset.kind === 'image') continue;
        if (asset.kind === 'video' && asset.hasAudio === false) continue;

        const mapped = mapClipSilencesToTimeline(
          clip,
          track,
          asset.syncOffsetUs ?? 0,
          sourceSilencesByMediaId[asset.id] ?? []
        );
        const clipSpeech = complementRanges(
          mapped.clipAudioStartUs,
          mapped.clipAudioEndUs,
          mapped.silences
        );
        trackSpeech.push(...clipSpeech);
      }
      if (trackSpeech.length > 0) {
        otherSpeechByTrack.push({ trackName: track.name, speech: mergeRanges(trackSpeech) });
      }
    }
  }

  // 3. Apply padding, snap inward to frame boundaries, and check cross-track speech conflicts
  const results: DetectedSilenceRegion[] = [];
  let idx = 0;
  for (const cand of mergedCandidates) {
    const paddedStartUs = cand.startUs + padUs;
    const paddedEndUs = cand.endUs - padUs;
    if (paddedEndUs <= paddedStartUs) continue;

    // Snap INWARD (start UP, end DOWN) so we never clip adjacent words
    const snappedStartUs = snapUpToFrameUs(paddedStartUs, project.settings.fps);
    const snappedEndUs = snapDownToFrameUs(paddedEndUs, project.settings.fps);
    const durationUs = snappedEndUs - snappedStartUs;
    if (durationUs < frameUs) continue;

    const conflictTrackNames: string[] = [];
    for (const other of otherSpeechByTrack) {
      const overlaps = other.speech.some(
        (sp) => Math.min(sp.endUs, snappedEndUs) > Math.max(sp.startUs, snappedStartUs)
      );
      if (overlaps) conflictTrackNames.push(other.trackName);
    }

    const hasSpeechConflict = conflictTrackNames.length > 0;
    results.push({
      id: `sil-${++idx}-${snappedStartUs}`,
      startUs: snappedStartUs,
      endUs: snappedEndUs,
      durationUs,
      hasSpeechConflict,
      conflictTrackNames,
      // Protect speech on other sync-locked tracks by defaulting conflicting ranges to Keep
      remove: !hasSpeechConflict,
    });
  }

  return results;
}

/**
 * Deterministic fingerprint of timeline state that affects silence positions.
 * If this changes after detection, UI clears stale results and asks the user to re-detect.
 */
export function getSilenceTimelineFingerprint(project: EditorProject): string {
  const tracks = project.tracks
    .map((t) => `${t.id}:${isTrackSyncLocked(t) ? 1 : 0}:${t.syncOffsetUs ?? 0}`)
    .sort()
    .join('|');
  const media = project.media
    .map((m) => `${m.id}:${m.syncOffsetUs ?? 0}:${m.hasAudio === false ? 0 : 1}`)
    .sort()
    .join('|');
  const clips = project.clips
    .map(
      (c) =>
        `${c.id}:${c.trackId}:${c.mediaId}:${c.timelineStartUs}:${c.sourceInUs}:${c.sourceOutUs}`
    )
    .sort()
    .join('|');
  return `${project.settings.fps.num}/${project.settings.fps.den}#${tracks}#${media}#${clips}`;
}

/**
 * Applies all selected silence cuts RIGHT-TO-LEFT so earlier cut timestamps never shift.
 * Uses each track's `syncLocked` flag (never track name) and applies 15 ms micro-fades
 * without overwriting longer user fades.
 * Returns a single new project state suitable for one atomic undo step.
 */
export function applySilenceCuts(
  project: EditorProject,
  regions: DetectedSilenceRegion[],
  primaryTrackId: string,
  microFadeUs: TimeUs = TRANSCRIPT_CUT_MICRO_FADE_US,
  updatedAtIso?: string
): EditorProject {
  const toCut = regions
    .filter((r) => r.remove && r.endUs > r.startUs)
    .sort((a, b) => b.startUs - a.startUs || b.endUs - a.endUs);

  if (toCut.length === 0) return project;

  const primaryTrack = project.tracks.find((t) => t.id === primaryTrackId);
  const syncAcrossAllLocked = primaryTrack ? isTrackSyncLocked(primaryTrack) : false;

  let next = project;
  for (const r of toCut) {
    next = rippleDeleteRange(next, {
      rangeStartUs: r.startUs,
      rangeEndUs: r.endUs,
      syncAcrossAllLocked,
      primaryTrackId,
      microFadeUs,
      updatedAtIso,
    });
  }
  return next;
}
