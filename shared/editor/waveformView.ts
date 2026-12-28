import { sourceOffsetToTimelineUs, timelineOffsetToSourceUs } from './speed';
import type { TimeUs } from './time';

export interface WaveformBar {
  /** Pixel offset relative to the clip's left edge. */
  x: number;
  /** Normalized amplitude in 0..1 (unnormalized peak / 100). */
  amp: number;
}

export interface ComputeVisibleWaveformBarsParams {
  peaks: readonly number[];
  mediaDurationUs: TimeUs;
  clip: {
    timelineStartUs: TimeUs;
    sourceInUs: TimeUs;
    sourceOutUs: TimeUs;
    speedBp?: number;
  };
  clipWidthPx: number;
  /** Visible start offset relative to the clip's left edge (px). */
  visibleStartPx: number;
  /** Visible end offset relative to the clip's left edge (px). */
  visibleEndPx: number;
  /** Horizontal distance between bar starts (default 3 px = 2 px bar + 1 px gap). */
  barStridePx?: number;
}

/**
 * Computes waveform bars strictly for the visible pixel slice of a timeline clip.
 * Complexity is O(visibleWidthPx / barStridePx) even for 30-minute clips at 6x zoom.
 * Display-only: follows trim, split, zoom, and clip speed (0.25x..4x) via exact BigInt mapping.
 */
export function computeVisibleWaveformBars(params: ComputeVisibleWaveformBarsParams): WaveformBar[] {
  const { peaks, mediaDurationUs, clip, clipWidthPx, visibleStartPx, visibleEndPx } = params;
  const barStridePx = Math.max(1, Math.trunc(params.barStridePx ?? 3));

  if (
    !peaks ||
    peaks.length === 0 ||
    mediaDurationUs <= 0 ||
    clipWidthPx <= 0 ||
    clip.sourceOutUs <= clip.sourceInUs
  ) {
    return [];
  }

  const startPx = Math.max(0, Math.floor(visibleStartPx / barStridePx) * barStridePx);
  const endPx = Math.min(clipWidthPx, Math.ceil(visibleEndPx));
  if (endPx <= startPx) return [];

  const srcDurUs = clip.sourceOutUs - clip.sourceInUs;
  const timelineDurUs = sourceOffsetToTimelineUs(clip, srcDurUs);
  if (timelineDurUs <= 0) return [];

  const maxIdx = peaks.length - 1;
  const bars: WaveformBar[] = [];

  for (let x = startPx; x < endPx; x += barStridePx) {
    const tlStartUs = Math.floor((x / clipWidthPx) * timelineDurUs);
    const tlEndUs = Math.ceil(((x + barStridePx) / clipWidthPx) * timelineDurUs);
    const srcStartUs = Math.max(clip.sourceInUs, Math.min(clip.sourceOutUs, clip.sourceInUs + timelineOffsetToSourceUs(clip, tlStartUs)));
    const srcEndUs = Math.max(srcStartUs, Math.min(clip.sourceOutUs, clip.sourceInUs + timelineOffsetToSourceUs(clip, tlEndUs)));

    const i0 = Math.max(0, Math.min(maxIdx, Math.floor((srcStartUs / mediaDurationUs) * peaks.length)));
    const i1 = Math.max(i0, Math.min(maxIdx, Math.floor((srcEndUs / mediaDurationUs) * peaks.length)));

    let maxPeak = 0;
    for (let i = i0; i <= i1; i++) {
      const v = peaks[i];
      if (v > maxPeak) maxPeak = v;
    }

    bars.push({
      x,
      amp: Math.max(0, Math.min(1, maxPeak / 100)),
    });
  }

  return bars;
}
