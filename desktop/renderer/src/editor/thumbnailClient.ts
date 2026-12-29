import {
  createFailedMediaTracker,
  createThumbnailLruCache,
  DEFAULT_THUMB_CACHE_MAX_BYTES,
  DEFAULT_THUMB_CACHE_MAX_ENTRIES,
  TIMELINE_THUMB_HEIGHT_PX,
} from '../../../../shared/editor/browser';

export const timelineThumbCache = createThumbnailLruCache<string>({
  maxEntries: DEFAULT_THUMB_CACHE_MAX_ENTRIES,
  maxBytes: DEFAULT_THUMB_CACHE_MAX_BYTES,
});

export const effectBaseFrameCache = createThumbnailLruCache<string>({
  maxEntries: 4,
  maxBytes: 2 * 1024 * 1024,
});

export const failedThumbMedia = createFailedMediaTracker();

const inFlight = new Map<string, Promise<string | null>>();
const failureResetListeners = new Set<() => void>();
let isPausedFlag = false;
let reqCounter = 0;

export function subscribeThumbFailureReset(fn: () => void): () => void {
  failureResetListeners.add(fn);
  return () => {
    failureResetListeners.delete(fn);
  };
}

export function setRendererThumbsPaused(paused: boolean): void {
  const next = Boolean(paused);
  if (next === isPausedFlag) return;
  isPausedFlag = next;
  window.electronAPI?.editorSetThumbsPaused?.(next)?.catch?.(() => {});
}

export function isRendererThumbsPaused(): boolean {
  return isPausedFlag;
}

export function cancelThumbRequests(requestIdPrefix?: string): void {
  window.electronAPI?.editorCancelThumbs?.(requestIdPrefix ? { requestIdPrefix } : undefined)?.catch?.(() => {});
}

export function resetThumbFailuresForMedia(mediaId?: string): void {
  if (!mediaId) {
    failedThumbMedia.clear();
  } else {
    failedThumbMedia.reset(mediaId);
  }
  for (const fn of failureResetListeners) fn();
}

export function clearAllThumbCaches(): void {
  timelineThumbCache.clear();
  effectBaseFrameCache.clear();
  failedThumbMedia.clear();
  inFlight.clear();
}

export async function requestTimelineFrame(params: {
  mediaId: string;
  filePath: string;
  cacheKey: string;
  sourceTimeUs: number;
  heightPx?: number;
  requestIdPrefix?: string;
}): Promise<string | null> {
  const {
    mediaId,
    filePath,
    cacheKey,
    sourceTimeUs,
    heightPx = TIMELINE_THUMB_HEIGHT_PX,
    requestIdPrefix = 'tl',
  } = params;

  const cached = timelineThumbCache.get(cacheKey);
  if (cached) return cached;

  if (failedThumbMedia.isFailed(mediaId)) return null;
  if (isPausedFlag) return null;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const api = window.electronAPI?.editorGetFrame;
  if (!api) return null;

  const requestId = `${requestIdPrefix}:${++reqCounter}`;
  const promise = api({
    filePath,
    sourceTimeUs,
    heightPx,
    requestId,
  })
    .then((res) => {
      inFlight.delete(cacheKey);
      if (res?.ok && res.dataUrl) {
        timelineThumbCache.set(cacheKey, res.dataUrl, res.byteSize ?? res.dataUrl.length);
        return res.dataUrl;
      }
      // Never mark a file failed on paused/canceled/placeholder replies.
      if (res?.failed === true || res?.denied === true) {
        failedThumbMedia.markFailed(mediaId, res.error || 'Preview unavailable');
      }
      return null;
    })
    .catch((err) => {
      inFlight.delete(cacheKey);
      failedThumbMedia.markFailed(mediaId, err instanceof Error ? err.message : String(err));
      return null;
    });

  inFlight.set(cacheKey, promise);
  return promise;
}

export async function requestEffectBaseFrame(params: {
  mediaId: string;
  filePath: string;
  cacheKey: string;
  sourceTimeUs: number;
  widthPx: number;
}): Promise<string | null> {
  const { mediaId, filePath, cacheKey, sourceTimeUs, widthPx } = params;

  const cached = effectBaseFrameCache.get(cacheKey);
  if (cached) return cached;

  if (failedThumbMedia.isFailed(mediaId)) return null;
  if (isPausedFlag) return null;

  const existing = inFlight.get(cacheKey);
  if (existing) return existing;

  const api = window.electronAPI?.editorGetFrame;
  if (!api) return null;

  const requestId = `fx:${++reqCounter}`;
  const promise = api({
    filePath,
    sourceTimeUs,
    widthPx,
    requestId,
  })
    .then((res) => {
      inFlight.delete(cacheKey);
      if (res?.ok && res.dataUrl) {
        effectBaseFrameCache.set(cacheKey, res.dataUrl, res.byteSize ?? res.dataUrl.length);
        return res.dataUrl;
      }
      if (res?.failed === true || res?.denied === true) {
        failedThumbMedia.markFailed(mediaId, res.error || 'Preview unavailable');
      }
      return null;
    })
    .catch((err) => {
      inFlight.delete(cacheKey);
      failedThumbMedia.markFailed(mediaId, err instanceof Error ? err.message : String(err));
      return null;
    });

  inFlight.set(cacheKey, promise);
  return promise;
}
