export type HmsSegment = 'hh' | 'mm' | 'ss';

export interface HmsSegments {
  hh: number;
  mm: number;
  ss: number;
}

export function msToHmsSegments(totalMs: number): HmsSegments {
  const clampedMs = Math.max(0, Math.min((99 * 3600 + 59 * 60 + 59) * 1000, Math.floor(totalMs)));
  const totalSec = Math.floor(clampedMs / 1000);
  const hh = Math.min(99, Math.floor(totalSec / 3600));
  const mm = Math.floor((totalSec % 3600) / 60);
  const ss = totalSec % 60;
  return { hh, mm, ss };
}

export function hmsSegmentsToMs(seg: HmsSegments): number {
  const hh = Math.max(0, Math.min(99, Math.trunc(seg.hh) || 0));
  const mm = Math.max(0, Math.min(59, Math.trunc(seg.mm) || 0));
  const ss = Math.max(0, Math.min(59, Math.trunc(seg.ss) || 0));
  return (hh * 3600 + mm * 60 + ss) * 1000;
}

export function formatSegmentTwoDigits(val: number): string {
  const n = Math.max(0, Math.min(99, Math.trunc(val) || 0));
  return n.toString().padStart(2, '0');
}

export function clampSegmentOnLeave(segment: HmsSegment, val: number): number {
  const n = Math.max(0, Math.trunc(val) || 0);
  if (segment === 'hh') return Math.min(99, n);
  return Math.min(59, n);
}

export function stepSegmentValue(segment: HmsSegment, val: number, delta: number): number {
  const max = segment === 'hh' ? 99 : 59;
  const cur = Math.max(0, Math.min(max, Math.trunc(val) || 0));
  const range = max + 1;
  return (((cur + delta) % range) + range) % range;
}

/**
 * Shifts digits in from the right on a 2-digit segment:
 * e.g. typing '5' -> 5 ('05'), then '0' -> 50 ('50').
 */
export function pushDigitFromRight(currentText: string, digit: string, typedCount: number): {
  nextText: string;
  nextValue: number;
  nextTypedCount: number;
  shouldAdvance: boolean;
} {
  const d = digit.replace(/\D/g, '').slice(-1);
  if (!d) {
    const val = parseInt(currentText, 10) || 0;
    return { nextText: formatSegmentTwoDigits(val), nextValue: val, nextTypedCount: typedCount, shouldAdvance: false };
  }
  const prevChar = typedCount === 0 ? '0' : (currentText.padStart(2, '0').slice(-1));
  const nextText = `${prevChar}${d}`;
  const nextValue = parseInt(nextText, 10) || 0;
  const nextTypedCount = typedCount + 1;
  return {
    nextText,
    nextValue,
    nextTypedCount: nextTypedCount >= 2 ? 0 : nextTypedCount,
    shouldAdvance: nextTypedCount >= 2,
  };
}

/**
 * Parses pasted time strings:
 * - "5:00" -> 00:05:00 (5 minutes)
 * - "1:30:00" -> 01:30:00 (1 hour 30 minutes)
 * - "90" -> 00:01:30 (or clamped 90s)
 */
export function parsePastedTimeToMs(raw: string): number | null {
  const cleaned = raw.trim().replace(/[^0-9:]/g, '');
  if (!cleaned) return null;

  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').map((p) => (p === '' ? 0 : parseInt(p, 10)));
    if (parts.some((n) => Number.isNaN(n))) return null;
    if (parts.length >= 3) {
      const [hh, mm, ss] = parts;
      return hmsSegmentsToMs({
        hh: Math.min(99, Math.max(0, hh)),
        mm: Math.min(59, Math.max(0, mm)),
        ss: Math.min(59, Math.max(0, ss)),
      });
    }
    if (parts.length === 2) {
      const [mm, ss] = parts;
      const totalSec = Math.max(0, mm) * 60 + Math.max(0, ss);
      return Math.min((99 * 3600 + 59 * 60 + 59) * 1000, totalSec * 1000);
    }
    return Math.min((99 * 3600 + 59 * 60 + 59) * 1000, Math.max(0, parts[0]) * 1000);
  }

  if (cleaned.length === 6) {
    const hh = parseInt(cleaned.slice(0, 2), 10) || 0;
    const mm = parseInt(cleaned.slice(2, 4), 10) || 0;
    const ss = parseInt(cleaned.slice(4, 6), 10) || 0;
    return hmsSegmentsToMs({ hh: Math.min(99, hh), mm: Math.min(59, mm), ss: Math.min(59, ss) });
  }
  const num = parseInt(cleaned, 10);
  if (Number.isNaN(num)) return null;
  return Math.min((99 * 3600 + 59 * 60 + 59) * 1000, Math.max(0, num) * 1000);
}
