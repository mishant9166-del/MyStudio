import type { TimeUs } from './time';

/** Minimum clip speed in basis points (2500 = 0.25x). */
export const MIN_CLIP_SPEED_BP = 2500;
/** Maximum clip speed in basis points (40000 = 4.00x). */
export const MAX_CLIP_SPEED_BP = 40000;
/** Normal clip speed in basis points (10000 = 1.00x). */
export const DEFAULT_CLIP_SPEED_BP = 10000;
/** Step size in basis points (100 = 1%). */
export const CLIP_SPEED_STEP_BP = 100;

/**
 * Returns a clip's normalized integer speed in basis points (10000 = 1.00x).
 * Missing/undefined speedBp defaults to 10000 for backward compatibility with old projects.
 */
export function getClipSpeedBp(clip: { speedBp?: number }): number {
  const s = clip.speedBp;
  if (typeof s === 'number' && Number.isInteger(s) && s >= MIN_CLIP_SPEED_BP && s <= MAX_CLIP_SPEED_BP) {
    return s;
  }
  return DEFAULT_CLIP_SPEED_BP;
}

/**
 * Validates that speedBp is an integer in [2500, 40000] and a multiple of 100 (1% steps).
 */
export function isValidClipSpeedBp(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_CLIP_SPEED_BP &&
    value <= MAX_CLIP_SPEED_BP &&
    value % CLIP_SPEED_STEP_BP === 0
  );
}

/**
 * Converts a source-space duration (integer µs) to timeline-space duration (integer µs)
 * using exact BigInt half-up rounding: round(sourceDurUs * 10000 / speedBp).
 */
export function sourceOffsetToTimelineUs(
  clip: { speedBp?: number },
  sourceOffsetUs: TimeUs
): TimeUs {
  const speedBp = getClipSpeedBp(clip);
  if (sourceOffsetUs <= 0) return 0;
  if (speedBp === DEFAULT_CLIP_SPEED_BP) return Math.trunc(sourceOffsetUs);
  const num = BigInt(Math.trunc(sourceOffsetUs)) * BigInt(DEFAULT_CLIP_SPEED_BP);
  const den = BigInt(speedBp);
  return Number((num + den / 2n) / den);
}

/**
 * Converts a timeline-space offset (integer µs) to source-space offset (integer µs)
 * using exact BigInt half-up rounding: round(timelineOffsetUs * speedBp / 10000).
 */
export function timelineOffsetToSourceUs(
  clip: { speedBp?: number },
  timelineOffsetUs: TimeUs
): TimeUs {
  const speedBp = getClipSpeedBp(clip);
  if (timelineOffsetUs <= 0) return 0;
  if (speedBp === DEFAULT_CLIP_SPEED_BP) return Math.trunc(timelineOffsetUs);
  const num = BigInt(Math.trunc(timelineOffsetUs)) * BigInt(speedBp);
  const den = BigInt(DEFAULT_CLIP_SPEED_BP);
  return Number((num + den / 2n) / den);
}

export function getAtempoStages(speedBp: number | undefined): number[] {
  const safe = getClipSpeedBp({ speedBp });
  if (safe === DEFAULT_CLIP_SPEED_BP) return [];
  let remaining = safe / DEFAULT_CLIP_SPEED_BP;
  const stages: number[] = [];
  while (remaining > 2.0 + 1e-9) {
    stages.push(2);
    remaining /= 2.0;
  }
  while (remaining < 0.5 - 1e-9) {
    stages.push(0.5);
    remaining /= 0.5;
  }
  stages.push(Number(remaining.toFixed(6)));
  return stages;
}

/**
 * Builds an LGPL FFmpeg `atempo` filter chain covering 0.25x..4.00x (since each
 * `atempo` stage accepts 0.5..2.0). Returns empty string at 1.00x (speedBp === 10000).
 */
export function buildAtempoChain(speedBp: number | undefined): string {
  return getAtempoStages(speedBp)
    .map((t) => `atempo=${t}`)
    .join(',');
}

/**
 * Estimates total audio lead introduced by chained FFmpeg WSOLA `atempo` stages.
 * Each stage shifts its output earlier by ~18 ms / stageTempo; subsequent stages
 * scale that accumulated shift by 1 / nextStageTempo.
 */
export function estimateAtempoLeadMs(speedBp: number | undefined): number {
  const stages = getAtempoStages(speedBp);
  let leadMs = 0;
  for (const tempo of stages) {
    leadMs = leadMs / tempo + 18 / tempo;
  }
  return Math.round(leadMs);
}

/**
 * Formats clip speed for compact UI badges (e.g. "2x", "1.5x", "0.25x", "1.33x").
 */
export function formatSpeedLabel(speedBp: number | undefined): string {
  const safe = getClipSpeedBp({ speedBp });
  const val = safe / DEFAULT_CLIP_SPEED_BP;
  const fixed = val.toFixed(2).replace(/\.?0+$/, '');
  return `${fixed}x`;
}
