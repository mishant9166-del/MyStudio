export const US_PER_SEC = 1_000_000;

/**
 * When paused (or on explicit seek/clip switch), seek if drift exceeds 10 ms.
 * One frame at 50 fps is exactly 20 ms (0.02 s), so 0.01 s guarantees frame steps never miss.
 */
export const PAUSED_SEEK_THRESHOLD_SEC = 0.01;

/**
 * During continuous playback (with hysteresis to stop playbackRate flutter on 50 fps video):
 * - Start nudging only when |drift| > 35 ms (inside our 40 ms sync budget).
 * - While already nudging, keep nudging until |drift| <= 15 ms, then return cleanly to 1.0.
 * - |drift| > 250 ms: perform a hard seek to resync.
 */
export const PLAYING_DEADZONE_SEC = 0.015;
export const PLAYING_NUDGE_START_SEC = 0.035;
export const PLAYING_HARD_SEEK_SEC = 0.25;
export const MIN_PLAYBACK_RATE = 0.97;
export const MAX_PLAYBACK_RATE = 1.03;
export const PLAYBACK_RATE_GAIN = 0.5;

/** Throttle interval for React UI playhead updates (~30 Hz). */
export const UI_PLAYHEAD_THROTTLE_MS = 33;

export interface MediaElementLike {
  readonly paused: boolean;
  play(): Promise<void>;
  pause(): void;
}

export interface PlaybackSyncInput {
  isPlaying: boolean;
  clipChanged: boolean;
  isUserSeek: boolean;
  currentTimeSec: number;
  targetTimeSec: number;
  /** Optional current playbackRate of the element for hysteresis. */
  currentPlaybackRate?: number;
  /** Optional base clip speed multiplier (default 1.0). Drift correction multiplies around this rate. */
  basePlaybackRate?: number;
}

export interface PlaybackSyncResult {
  shouldSeek: boolean;
  playbackRate: number;
  driftSec: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  return (err as { name?: unknown }).name === 'AbortError';
}

export function computePlaybackSync(input: PlaybackSyncInput): PlaybackSyncResult {
  const baseRate =
    typeof input.basePlaybackRate === 'number' && Number.isFinite(input.basePlaybackRate) && input.basePlaybackRate > 0
      ? input.basePlaybackRate
      : 1.0;
  const driftSec = input.targetTimeSec - input.currentTimeSec;
  const absDrift = Math.abs(driftSec);

  if (!input.isPlaying || input.clipChanged || input.isUserSeek) {
    return {
      shouldSeek: absDrift > PAUSED_SEEK_THRESHOLD_SEC,
      playbackRate: baseRate,
      driftSec,
    };
  }

  if (absDrift > PLAYING_HARD_SEEK_SEC) {
    return {
      shouldSeek: true,
      playbackRate: baseRate,
      driftSec,
    };
  }

  const isCurrentlyNudging =
    typeof input.currentPlaybackRate === 'number' &&
    Math.abs(input.currentPlaybackRate / baseRate - 1.0) >= 0.001;
  const activeThreshold = isCurrentlyNudging ? PLAYING_DEADZONE_SEC : PLAYING_NUDGE_START_SEC;

  if (absDrift > activeThreshold) {
    const rawFactor = clamp(1.0 + driftSec * PLAYBACK_RATE_GAIN, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE);
    // Quantize to 0.005 steps so Chromium's time-stretcher isn't reset every frame.
    const quantizedFactor = Math.round(rawFactor / 0.005) * 0.005;
    return {
      shouldSeek: false,
      playbackRate: baseRate * clamp(quantizedFactor, MIN_PLAYBACK_RATE, MAX_PLAYBACK_RATE),
      driftSec,
    };
  }

  return {
    shouldSeek: false,
    playbackRate: baseRate,
    driftSec,
  };
}

export interface CanvasClearInput {
  hasActiveBaseClip: boolean;
  readyState: number;
  hasDrawnFrameForClip: boolean;
}

/**
 * Prevents black-screen flashes during brief readyState dips while seeking/decoding an active clip.
 */
export function shouldClearCanvas(input: CanvasClearInput): boolean {
  if (!input.hasActiveBaseClip) return true;
  if (input.readyState >= 2) return true;
  return !input.hasDrawnFrameForClip;
}

export interface ClipTimingSpan {
  id: string;
  timelineStartUs: number;
  sourceInUs: number;
  sourceOutUs: number;
  speedBp?: number;
}

export interface AdvanceFromVideoInput {
  activeClip: ClipTimingSpan;
  trackOffsetUs: number;
  assetOffsetUs: number;
  videoCurrentTimeSec: number;
  videoEnded?: boolean;
  totalDurationUs: number;
}

export interface AdvanceFromVideoResult {
  nextPlayheadUs: number;
  reachedClipEnd: boolean;
  reachedTimelineEnd: boolean;
}

/**
 * Converts the active base video element's currentTime into exact integer timeline microseconds,
 * clamping at the clip's sourceOutUs trim-out so playback immediately switches to the next clip
 * even when consecutive clips reference the same file.
 */
export function advancePlayheadFromVideo(input: AdvanceFromVideoInput): AdvanceFromVideoResult {
  const { activeClip, trackOffsetUs, assetOffsetUs, videoCurrentTimeSec, totalDurationUs } = input;
  const totalOffsetUs = trackOffsetUs + assetOffsetUs;
  const speedBp =
    typeof activeClip.speedBp === 'number' && Number.isInteger(activeClip.speedBp) && activeClip.speedBp > 0
      ? activeClip.speedBp
      : 10000;
  const srcDurUs = Math.max(0, activeClip.sourceOutUs - activeClip.sourceInUs);
  const clipDurationUs =
    speedBp === 10000
      ? srcDurUs
      : Number((BigInt(srcDurUs) * 10000n + BigInt(speedBp) / 2n) / BigInt(speedBp));
  const clipEndUs = activeClip.timelineStartUs + clipDurationUs;
  const srcUs = Math.round(videoCurrentTimeSec * US_PER_SEC);
  const trimOutSrcUs = Math.max(0, activeClip.sourceOutUs + totalOffsetUs);

  if (input.videoEnded || srcUs >= trimOutSrcUs) {
    return {
      nextPlayheadUs: clipEndUs,
      reachedClipEnd: true,
      reachedTimelineEnd: totalDurationUs > 0 && clipEndUs >= totalDurationUs,
    };
  }

  const srcDeltaUs = Math.max(0, srcUs - activeClip.sourceInUs - totalOffsetUs);
  const timelineDeltaUs =
    speedBp === 10000
      ? srcDeltaUs
      : Number((BigInt(srcDeltaUs) * 10000n + BigInt(speedBp) / 2n) / BigInt(speedBp));
  const rawTimelineUs = activeClip.timelineStartUs + timelineDeltaUs;
  const nextPlayheadUs = Math.trunc(clamp(rawTimelineUs, activeClip.timelineStartUs, clipEndUs));

  return {
    nextPlayheadUs,
    reachedClipEnd: nextPlayheadUs >= clipEndUs,
    reachedTimelineEnd: totalDurationUs > 0 && nextPlayheadUs >= totalDurationUs,
  };
}

export type PlayheadClockMode = 'video' | 'wait' | 'wall-clock';

export interface PlayheadClockInput {
  hasActiveBaseVideoClip: boolean;
  isClipBound: boolean;
  videoReadyState: number;
  videoPaused: boolean;
  videoSeeking: boolean;
  videoEnded?: boolean;
}

/**
 * Selects the playhead clock source during playback:
 * - 'wall-clock': only for timeline gaps or audio-only timelines (no active base video clip).
 * - 'video': active base video clip is bound, playing, not seeking, and has decoded frames (readyState >= 2).
 * - 'wait': active base video clip exists but is buffering/seeking/starting — hold playhead steady.
 */
export function choosePlayheadClockMode(input: PlayheadClockInput): PlayheadClockMode {
  if (!input.hasActiveBaseVideoClip) {
    return 'wall-clock';
  }
  if (input.isClipBound && input.videoEnded) {
    return 'video';
  }
  if (
    input.isClipBound &&
    !input.videoPaused &&
    !input.videoSeeking &&
    input.videoReadyState >= 2
  ) {
    return 'video';
  }
  return 'wait';
}

export function shouldEmitUiPlayhead(
  nowMs: number,
  lastEmittedMs: number,
  force = false,
  throttleMs = UI_PLAYHEAD_THROTTLE_MS
): boolean {
  if (force) return true;
  return nowMs - lastEmittedMs >= throttleMs;
}

/**
 * Mutes audio while dragging the scrub slider so seeking jumps don't emit pops or snippets.
 */
export function shouldMuteDuringScrub(isScrubbing: boolean): boolean {
  return Boolean(isScrubbing);
}

interface ElementPlayState {
  inFlight: boolean;
  pauseAfterStart: boolean;
  failedErrorKey: string | null;
}

export interface MediaPlaybackControllerOptions {
  onError: (message: string) => void;
  onLog: (level: 'warn' | 'error', message: string) => void;
}

/**
 * Serializes play() / pause() calls per media element so pause() never aborts an in-flight play()
 * promise. Redundant play() calls are skipped. Only errors named "AbortError" are suppressed from
 * the user-facing error banner, and they are still logged.
 */
export class MediaPlaybackController {
  private readonly states = new WeakMap<MediaElementLike, ElementPlayState>();
  private readonly options: MediaPlaybackControllerOptions;

  constructor(options: MediaPlaybackControllerOptions) {
    this.options = options;
  }

  private getState(el: MediaElementLike): ElementPlayState {
    let state = this.states.get(el);
    if (!state) {
      state = { inFlight: false, pauseAfterStart: false, failedErrorKey: null };
      this.states.set(el, state);
    }
    return state;
  }

  resetError(el: MediaElementLike): void {
    const state = this.getState(el);
    state.failedErrorKey = null;
  }

  requestPlay(el: MediaElementLike, assetName: string): void {
    const state = this.getState(el);
    state.pauseAfterStart = false;

    // Do not spam el.play() / mystudio.log every animation frame after a fatal playback error.
    if (state.failedErrorKey !== null) {
      return;
    }

    if (state.inFlight || !el.paused) {
      return;
    }

    state.inFlight = true;
    let promise: Promise<void>;
    try {
      promise = el.play();
    } catch (err) {
      state.inFlight = false;
      this.handlePlayError(err, assetName);
      return;
    }

    Promise.resolve(promise)
      .then(() => {
        state.inFlight = false;
        state.failedErrorKey = null;
        if (state.pauseAfterStart) {
          state.pauseAfterStart = false;
          el.pause();
        }
      })
      .catch((err) => {
        state.inFlight = false;
        state.pauseAfterStart = false;
        if (!isAbortError(err)) {
          state.failedErrorKey = `${assetName}:${err instanceof Error ? err.message : String(err)}`;
        }
        this.handlePlayError(err, assetName);
      });
  }

  requestPause(el: MediaElementLike): void {
    const state = this.getState(el);
    state.failedErrorKey = null;
    if (state.inFlight) {
      state.pauseAfterStart = true;
      return;
    }
    if (!el.paused) {
      el.pause();
    }
  }

  /**
   * Used only during unmount / src teardown where the element is being disposed immediately.
   */
  forcePause(el: MediaElementLike): void {
    const state = this.getState(el);
    state.pauseAfterStart = false;
    state.inFlight = false;
    state.failedErrorKey = null;
    if (!el.paused) {
      el.pause();
    }
  }

  private handlePlayError(err: unknown, assetName: string): void {
    const detail = err instanceof Error ? err.message : String(err);
    if (isAbortError(err)) {
      this.options.onLog('warn', `Ignored AbortError during playback (${assetName}): ${detail}`);
      return;
    }
    const msg = `Playback error (${assetName}): ${detail}`;
    this.options.onLog('error', msg);
    this.options.onError(msg);
  }
}
