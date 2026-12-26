// Single consistent time unit for the MyStudio video editor:
// integer microseconds (TimeUs). Never use rounded floats for timeline math.

export type TimeUs = number;

export interface RationalFps {
  num: number;
  den: number;
}

export const US_PER_SECOND: TimeUs = 1_000_000;

export function assertTimeUs(value: number, label = 'timeUs'): TimeUs {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer in microseconds (got ${String(value)})`);
  }
  if (value < 0) {
    throw new Error(`${label} cannot be negative (got ${value})`);
  }
  return value;
}

/**
 * Signed integer microseconds for relative offsets (e.g., source A/V sync offset).
 */
export function assertSignedTimeUs(value: number, label = 'offsetUs'): TimeUs {
  if (typeof value !== 'number' || !Number.isInteger(value) || !Number.isSafeInteger(value)) {
    throw new Error(`${label} must be a safe integer in microseconds (got ${String(value)})`);
  }
  return value;
}

export function assertRationalFps(fps: RationalFps): RationalFps {
  if (
    !fps ||
    !Number.isInteger(fps.num) ||
    !Number.isInteger(fps.den) ||
    fps.num <= 0 ||
    fps.den <= 0
  ) {
    throw new Error(`Invalid rational fps: ${JSON.stringify(fps)}`);
  }
  return fps;
}

/**
 * Converts an integer frame index to integer microseconds using exact integer arithmetic
 * with half-up rounding to the nearest microsecond.
 */
export function framesToTimeUs(frameIndex: number, fps: RationalFps): TimeUs {
  if (!Number.isInteger(frameIndex) || frameIndex < 0) {
    throw new Error(`frameIndex must be a non-negative integer (got ${String(frameIndex)})`);
  }
  assertRationalFps(fps);
  // (frameIndex * 1_000_000 * den) / num using BigInt to avoid overflow
  const num = BigInt(frameIndex) * BigInt(US_PER_SECOND) * BigInt(fps.den);
  const den = BigInt(fps.num);
  return Number((num + den / 2n) / den);
}

/**
 * Converts integer microseconds to the nearest integer frame index using exact BigInt math.
 */
export function timeUsToFrames(timeUs: TimeUs, fps: RationalFps): number {
  assertTimeUs(timeUs, 'timeUs');
  assertRationalFps(fps);
  const num = BigInt(timeUs) * BigInt(fps.num);
  const den = BigInt(US_PER_SECOND) * BigInt(fps.den);
  return Number((num + den / 2n) / den);
}

export function formatTimeUs(timeUs: TimeUs): string {
  assertTimeUs(timeUs, 'timeUs');
  const totalMs = Math.floor(timeUs / 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60) % 60;
  const hr = Math.floor(totalSec / 3600);
  const msStr = String(ms).padStart(3, '0');
  const secStr = String(sec).padStart(2, '0');
  const minStr = String(min).padStart(2, '0');
  if (hr > 0) {
    return `${String(hr).padStart(2, '0')}:${minStr}:${secStr}.${msStr}`;
  }
  return `${minStr}:${secStr}.${msStr}`;
}

/**
 * Snaps targetUs to the nearest candidate edge within thresholdUs (exact integer microseconds).
 */
export function snapTimeUs(
  targetUs: TimeUs,
  candidates: TimeUs[],
  thresholdUs: TimeUs
): { timeUs: TimeUs; snapped: boolean } {
  assertTimeUs(targetUs, 'targetUs');
  assertTimeUs(thresholdUs, 'thresholdUs');
  let bestTime = targetUs;
  let bestDist = thresholdUs + 1;
  let snapped = false;

  for (const candidate of candidates) {
    if (!Number.isInteger(candidate) || candidate < 0) continue;
    const dist = Math.abs(candidate - targetUs);
    if (dist <= thresholdUs && dist < bestDist) {
      bestDist = dist;
      bestTime = candidate;
      snapped = true;
    }
  }

  return { timeUs: bestTime, snapped };
}
