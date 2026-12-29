import { getClipDurationUs, type TimelineClip } from './schema';
import { timelineOffsetToSourceUs } from './speed';

export const DEFAULT_THUMB_CACHE_MAX_ENTRIES = 200;
export const DEFAULT_THUMB_CACHE_MAX_BYTES = 12 * 1024 * 1024; // 12 MB memory cap (no disk cache)
export const EFFECT_THUMB_BUCKET_US = 100_000; // 100 ms bucket for effect base frame
export const TIMELINE_THUMB_HEIGHT_PX = 56;
export const TIMELINE_THUMB_TILE_WIDTH_PX = 64;
export const EFFECT_THUMB_WIDTH_PX = 160;
export const EFFECT_THUMB_SVG_ID_PREFIX = 'mystudio-fx-thumb';

export interface ThumbnailCacheStats {
  entries: number;
  bytes: number;
  maxEntries: number;
  maxBytes: number;
  hits: number;
  misses: number;
  evictions: number;
}

export interface ThumbnailLruCache<V = string> {
  get(key: string): V | undefined;
  has(key: string): boolean;
  set(key: string, value: V, byteSize: number): void;
  delete(key: string): boolean;
  deleteByPrefix(prefix: string): number;
  clear(): void;
  stats(): ThumbnailCacheStats;
}

/**
 * Pure in-memory LRU cache bounded by both entry count and total byte size.
 * No disk storage is used.
 */
export function createThumbnailLruCache<V = string>(options?: {
  maxEntries?: number;
  maxBytes?: number;
}): ThumbnailLruCache<V> {
  const maxEntries = Math.max(1, options?.maxEntries ?? DEFAULT_THUMB_CACHE_MAX_ENTRIES);
  const maxBytes = Math.max(1, options?.maxBytes ?? DEFAULT_THUMB_CACHE_MAX_BYTES);

  const map = new Map<string, { value: V; bytes: number }>();
  let totalBytes = 0;
  let hits = 0;
  let misses = 0;
  let evictions = 0;

  const evictIfNeeded = () => {
    while (map.size > maxEntries || totalBytes > maxBytes) {
      const oldestKey = map.keys().next().value as string | undefined;
      if (oldestKey === undefined) break;
      const entry = map.get(oldestKey);
      map.delete(oldestKey);
      if (entry) {
        totalBytes = Math.max(0, totalBytes - entry.bytes);
      }
      evictions++;
    }
  };

  return {
    get(key: string): V | undefined {
      const entry = map.get(key);
      if (!entry) {
        misses++;
        return undefined;
      }
      // Refresh recency
      map.delete(key);
      map.set(key, entry);
      hits++;
      return entry.value;
    },

    has(key: string): boolean {
      return map.has(key);
    },

    set(key: string, value: V, byteSize: number): void {
      const safeBytes = Math.max(0, Math.round(byteSize));
      // Refuse single items larger than the entire cache budget
      if (safeBytes > maxBytes) return;

      const existing = map.get(key);
      if (existing) {
        totalBytes = Math.max(0, totalBytes - existing.bytes);
        map.delete(key);
      }
      map.set(key, { value, bytes: safeBytes });
      totalBytes += safeBytes;
      evictIfNeeded();
    },

    delete(key: string): boolean {
      const existing = map.get(key);
      if (!existing) return false;
      totalBytes = Math.max(0, totalBytes - existing.bytes);
      return map.delete(key);
    },

    deleteByPrefix(prefix: string): number {
      let removed = 0;
      for (const [k, entry] of map.entries()) {
        if (k.startsWith(prefix)) {
          totalBytes = Math.max(0, totalBytes - entry.bytes);
          map.delete(k);
          removed++;
        }
      }
      return removed;
    },

    clear(): void {
      map.clear();
      totalBytes = 0;
    },

    stats(): ThumbnailCacheStats {
      return {
        entries: map.size,
        bytes: totalBytes,
        maxEntries,
        maxBytes,
        hits,
        misses,
        evictions,
      };
    },
  };
}

export interface FailedMediaTracker {
  isFailed(key: string): boolean;
  getReason(key: string): string | undefined;
  /** Records failure. Returns true if this is the FIRST time this key failed (caller should log once). */
  markFailed(key: string, reason: string): boolean;
  reset(key: string): void;
  clear(): void;
  size(): number;
}

/**
 * Memoizes missing or damaged media so the UI shows a placeholder and never retries
 * or logs the same error repeatedly.
 */
export function createFailedMediaTracker(): FailedMediaTracker {
  const failed = new Map<string, string>();
  return {
    isFailed(key: string): boolean {
      return failed.has(key);
    },
    getReason(key: string): string | undefined {
      return failed.get(key);
    },
    markFailed(key: string, reason: string): boolean {
      if (failed.has(key)) return false;
      failed.set(key, reason);
      return true;
    },
    reset(key: string): void {
      failed.delete(key);
    },
    clear(): void {
      failed.clear();
    },
    size(): number {
      return failed.size;
    },
  };
}

/**
 * Discrete source-time bucket size in milliseconds so small zoom/scroll/trim tweaks
 * share cached frames instead of re-extracting on every pixel.
 */
export function chooseFrameBucketMs(pxPerSec: number, tileWidthPx = TIMELINE_THUMB_TILE_WIDTH_PX): number {
  const safePxPerSec = Math.max(1, pxPerSec);
  const rawSec = tileWidthPx / safePxPerSec;
  const rawMs = rawSec * 1000;
  // Snap to clean power-of-2-like intervals (ms)
  const steps = [100, 250, 500, 1000, 2000, 4000, 8000, 15000, 30000, 60000];
  for (const step of steps) {
    if (rawMs <= step * 1.15) return step;
  }
  return steps[steps.length - 1];
}

export function makeTimelineFrameKey(mediaId: string, bucketMs: number): string {
  return `tl:${mediaId}:${Math.max(0, Math.round(bucketMs))}`;
}

export function makeEffectFrameKey(mediaId: string, sourceTimeUs: number): string {
  const bucketUs =
    Math.floor(Math.max(0, Math.round(sourceTimeUs)) / EFFECT_THUMB_BUCKET_US) *
    EFFECT_THUMB_BUCKET_US;
  return `fx:${mediaId}:${bucketUs}`;
}

export interface FilmstripTileSlot {
  /** Horizontal offset from the clip's left edge in px. */
  slotX: number;
  /** Width of this tile in px (last tile may be clipped to clip width). */
  slotWidth: number;
  /** Exact integer source timestamp in microseconds (respecting trim and clip speed). */
  sourceTimeUs: number;
  /** Quantized bucket timestamp in milliseconds for cache reuse. */
  bucketMs: number;
  /** Cache key for the LRU cache. */
  cacheKey: string;
}

/**
 * Computes ONLY the visible filmstrip tile slots for a clip, using integer microseconds
 * and speed-aware source-time mapping so trim, split, and 0.25x..4x speed stay aligned.
 */
export function computeFilmstripPlan(params: {
  clip: TimelineClip;
  mediaDurationUs: number;
  clipWidthPx: number;
  clipLeftPx: number;
  viewportLeftPx: number;
  viewportWidthPx: number;
  pxPerSec: number;
  tileWidthPx?: number;
  overscanPx?: number;
}): FilmstripTileSlot[] {
  const {
    clip,
    mediaDurationUs,
    clipWidthPx,
    clipLeftPx,
    viewportLeftPx,
    viewportWidthPx,
    pxPerSec,
    tileWidthPx = TIMELINE_THUMB_TILE_WIDTH_PX,
    overscanPx = 128,
  } = params;

  const clipDurUs = getClipDurationUs(clip);
  if (clipWidthPx <= 0 || clipDurUs <= 0 || mediaDurationUs <= 0) return [];

  const visStartPx = Math.max(0, Math.floor(viewportLeftPx - overscanPx - clipLeftPx));
  const visEndPx = Math.min(
    clipWidthPx,
    Math.ceil(viewportLeftPx + viewportWidthPx + overscanPx - clipLeftPx)
  );
  if (visEndPx <= visStartPx) return [];

  const bucketMs = chooseFrameBucketMs(pxPerSec, tileWidthPx);
  const firstTileIdx = Math.max(0, Math.floor(visStartPx / tileWidthPx));
  const lastTileIdx = Math.max(firstTileIdx, Math.floor((visEndPx - 1) / tileWidthPx));

  const maxSourceUs = Math.max(0, mediaDurationUs - 1);
  const slots: FilmstripTileSlot[] = [];

  for (let i = firstTileIdx; i <= lastTileIdx; i++) {
    const slotX = i * tileWidthPx;
    if (slotX >= clipWidthPx) break;
    const slotWidth = Math.min(tileWidthPx, clipWidthPx - slotX);
    if (slotWidth <= 0) continue;

    // Map center of the visible tile from timeline px -> exact integer timeline offset -> source µs
    const frac = (slotX + slotWidth / 2) / clipWidthPx;
    const timelineOffsetUs = Math.max(0, Math.min(clipDurUs, Math.round(frac * clipDurUs)));
    const rawSourceUs = clip.sourceInUs + timelineOffsetToSourceUs(clip, timelineOffsetUs);
    const clampedSourceUs = Math.max(0, Math.min(maxSourceUs, rawSourceUs));

    // Quantize to bucketMs for cache hit rate when zooming/scrolling/trimming
    const rawMs = clampedSourceUs / 1000;
    const bucketedMs = Math.max(
      0,
      Math.min(Math.floor(maxSourceUs / 1000), Math.floor(rawMs / bucketMs) * bucketMs)
    );

    slots.push({
      slotX,
      slotWidth,
      sourceTimeUs: bucketedMs * 1000,
      bucketMs: bucketedMs,
      cacheKey: makeTimelineFrameKey(clip.mediaId, bucketedMs),
    });
  }

  return slots;
}

export interface ThumbnailPauseReasons {
  studioRecording?: boolean;
  studioStreaming?: boolean;
  voiceoverRecording?: boolean;
  exporting?: boolean;
}

/**
 * Thumbnail extraction pauses whenever Studio is recording or streaming,
 * or while voiceover recording or video export is running.
 */
export function shouldPauseThumbnails(reasons: ThumbnailPauseReasons): boolean {
  return Boolean(
    reasons.studioRecording ||
      reasons.studioStreaming ||
      reasons.voiceoverRecording ||
      reasons.exporting
  );
}
