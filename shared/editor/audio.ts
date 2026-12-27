import { getClipDurationUs, type TimelineClip, type TimelineTrack } from './schema';
import type { TimeUs } from './time';

/** Single integer volume unit: basis points (0..20000, 10000 = 100% / 0.0 dB). */
export const VOLUME_BP_ZERO = 0;
export const VOLUME_BP_UNITY = 10000;
export const VOLUME_BP_MAX = 20000;

/** Shared LGPL FFmpeg noise reduction filter chain used by both preview cache and export. */
export const NOISE_REDUCTION_FILTER = 'highpass=f=80,afftdn=nf=-25';

/** Exact measured latency of highpass=f=80,afftdn=nf=-25 at 48 kHz (1348 samples = 28.083 ms). */
export const NR_DELAY_SAMPLES_48K = 1348;
export const NR_DELAY_US = 28083;
export const NR_DELAY_SEC_STR = '0.028083';

/** Minimum unnormalized meter peak resolution for real track & master level meters. */
export const METER_PEAKS_PER_SECOND = 20;

export function clampVolumeBp(bp: number): number {
  if (!Number.isFinite(bp)) return VOLUME_BP_UNITY;
  return Math.max(VOLUME_BP_ZERO, Math.min(VOLUME_BP_MAX, Math.round(bp)));
}

export function dbTenthsToBp(tenthsDb: number): number {
  if (!Number.isFinite(tenthsDb)) return VOLUME_BP_UNITY;
  return clampVolumeBp(Math.pow(10, tenthsDb / 200) * VOLUME_BP_UNITY);
}

export function bpToDbTenths(bp: number): number {
  const safe = clampVolumeBp(bp);
  if (safe <= 0) return -600; // -60.0 dB floor
  return Math.round(200 * Math.log10(safe / VOLUME_BP_UNITY));
}

export function bpToLinearGain(bp: number): number {
  return clampVolumeBp(bp) / VOLUME_BP_UNITY;
}

/**
 * Returns the track's volume in integer basis points, seamlessly reading older files
 * that only stored volumeTenthsDb.
 */
export function getTrackVolumeBp(track: TimelineTrack): number {
  if (typeof track.volumeBp === 'number' && Number.isInteger(track.volumeBp)) {
    return clampVolumeBp(track.volumeBp);
  }
  return dbTenthsToBp(track.volumeTenthsDb);
}

/**
 * Checks whether ANY track (video OR audio) has solo enabled.
 */
export function hasAnySoloTrack(tracks: TimelineTrack[]): boolean {
  return tracks.some((t) => Boolean(t.solo));
}

/**
 * Single source of truth for mute + solo across BOTH preview and export.
 * Includes audio coming from video tracks as well as dedicated audio tracks.
 */
export function isTrackAudible(tracks: TimelineTrack[], track: TimelineTrack): boolean {
  if (track.muted) return false;
  if (hasAnySoloTrack(tracks)) return Boolean(track.solo);
  return true;
}

/**
 * Stateless linear fade multiplier (0..1) computed strictly from integer microsecond position
 * inside the clip. Always stays exact after seek, pause, resume, trim, and split.
 */
export function computeClipFadeGain(
  offsetIntoClipUs: TimeUs,
  clipDurationUs: TimeUs,
  fadeInUs = 0,
  fadeOutUs = 0
): number {
  const dur = Math.max(0, Math.trunc(clipDurationUs));
  if (dur <= 0) return 0;

  const pos = Math.max(0, Math.min(dur, Math.trunc(offsetIntoClipUs)));
  const inUs = Math.max(0, Math.min(dur, Math.trunc(fadeInUs)));
  const outUs = Math.max(0, Math.min(dur, Math.trunc(fadeOutUs)));

  let gain = 1;
  if (inUs > 0 && pos < inUs) {
    gain = Math.min(gain, pos / inUs);
  }
  if (outUs > 0 && pos > dur - outUs) {
    gain = Math.min(gain, (dur - pos) / outUs);
  }
  return Math.max(0, Math.min(1, gain));
}

export function computeEffectiveClipGain(
  allTracks: TimelineTrack[],
  track: TimelineTrack,
  clip: TimelineClip,
  timelineTimeUs: TimeUs
): number {
  if (!isTrackAudible(allTracks, track)) return 0;
  const clipDurUs = getClipDurationUs(clip);
  const offsetUs = timelineTimeUs - clip.timelineStartUs;
  if (offsetUs < 0 || offsetUs > clipDurUs) return 0;

  const trackGain = bpToLinearGain(getTrackVolumeBp(track));
  const clipGain = bpToLinearGain(clip.volumeBp);
  const fadeGain = computeClipFadeGain(offsetUs, clipDurUs, clip.fadeInUs ?? 0, clip.fadeOutUs ?? 0);
  return trackGain * clipGain * fadeGain;
}

/**
 * Reads an unnormalized integer peak (0..100) at sourceTimeUs from precomputed peaks.
 */
export function samplePeakAtTimeUs(
  peaks: readonly number[] | undefined,
  durationUs: TimeUs,
  sourceTimeUs: TimeUs
): number {
  if (!peaks || peaks.length === 0 || durationUs <= 0) return 0;
  const clamped = Math.max(0, Math.min(durationUs, sourceTimeUs));
  const idx = Math.min(peaks.length - 1, Math.floor((clamped / durationUs) * peaks.length));
  return Math.max(0, Math.min(100, peaks[idx] ?? 0));
}

export interface TrackAndMasterLevels {
  /** Per-track level percentage (0..200+ so boosts above 100% are accurately shown). */
  trackLevelsPct: Record<string, number>;
  /** Combined master level percentage (0..200+). */
  masterLevelPct: number;
  /** True when masterLevelPct exceeds 100% (0 dBFS). */
  clipping: boolean;
}

/**
 * Computes real unnormalized per-track and master audio levels at playheadUs using precomputed
 * peaks (>= 20 peaks/sec), respecting mute, solo (including video tracks), fades, and 0..200% volume.
 */
export function computeTrackAndMasterLevels(
  tracks: TimelineTrack[],
  clips: TimelineClip[],
  mediaDurationsUs: ReadonlyMap<string, TimeUs>,
  mediaPeaks: Record<string, readonly number[] | undefined>,
  playheadUs: TimeUs
): TrackAndMasterLevels {
  const trackLevelsPct: Record<string, number> = {};
  let masterSum = 0;

  for (const track of tracks) {
    let peakPct = 0;
    for (const clip of clips) {
      if (clip.trackId !== track.id) continue;
      const clipEndUs = clip.timelineStartUs + getClipDurationUs(clip);
      if (playheadUs < clip.timelineStartUs || playheadUs >= clipEndUs) continue;

      const gain = computeEffectiveClipGain(tracks, track, clip, playheadUs);
      if (gain <= 0) continue;

      const srcDurUs = mediaDurationsUs.get(clip.mediaId) ?? 0;
      const srcTimeUs = clip.sourceInUs + (playheadUs - clip.timelineStartUs);
      const rawPeak = samplePeakAtTimeUs(mediaPeaks[clip.mediaId], srcDurUs, srcTimeUs);
      const scaled = rawPeak * gain;
      if (scaled > peakPct) peakPct = scaled;
    }
    const rounded = Math.round(peakPct);
    trackLevelsPct[track.id] = rounded;
    masterSum += peakPct;
  }

  const masterLevelPct = Math.round(masterSum);
  return {
    trackLevelsPct,
    masterLevelPct,
    clipping: masterLevelPct > 100,
  };
}
