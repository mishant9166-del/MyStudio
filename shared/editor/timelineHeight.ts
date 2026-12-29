export const TIMELINE_HEIGHT_STORAGE_KEY = 'mystudio.editor.timelineHeightPx';

export const TIMELINE_HANDLE_PX = 6;
export const TIMELINE_TOOLBAR_PX = 42;
export const TIMELINE_RULER_PX = 20;
export const TIMELINE_TRACK_ROW_PX = 36;
export const TIMELINE_MIN_TRACKS = 2;
export const TIMELINE_DEFAULT_TRACKS = 4;

/** Top bar (44px) + project bar (60px) */
export const TIMELINE_TOP_BARS_PX = 104;
/** Minimum preview picture height required at max timeline height (U1 requirement #3). */
export const TIMELINE_MIN_PREVIEW_PICTURE_PX = 200;
/** Seek bar + transport controls below preview picture + panel padding. */
export const TIMELINE_PREVIEW_CHROME_PX = 96;

/** Minimum timeline height: resize handle + toolbar + ruler + 2 tracks. */
export const TIMELINE_MIN_HEIGHT_PX =
  TIMELINE_HANDLE_PX +
  TIMELINE_TOOLBAR_PX +
  TIMELINE_RULER_PX +
  TIMELINE_MIN_TRACKS * TIMELINE_TRACK_ROW_PX; // 140px

/** Minimum default timeline height showing all 4 default tracks cleanly (no clipping). */
export const TIMELINE_FOUR_TRACKS_HEIGHT_PX =
  TIMELINE_HANDLE_PX +
  TIMELINE_TOOLBAR_PX +
  TIMELINE_RULER_PX +
  TIMELINE_DEFAULT_TRACKS * TIMELINE_TRACK_ROW_PX +
  12; // 224px

export function getMaxTimelineHeightPx(windowHeightPx: number): number {
  const safeH = Math.max(400, Math.round(Number.isFinite(windowHeightPx) ? windowHeightPx : 768));
  const reserved = TIMELINE_TOP_BARS_PX + TIMELINE_MIN_PREVIEW_PICTURE_PX + TIMELINE_PREVIEW_CHROME_PX;
  return Math.max(TIMELINE_MIN_HEIGHT_PX, safeH - reserved);
}

/**
 * Default height is ~36% of window height, never less than what shows all four default tracks
 * (unless clamped by maxHeight on an unusually short window).
 */
export function getDefaultTimelineHeightPx(windowHeightPx: number): number {
  const safeH = Math.max(400, Math.round(Number.isFinite(windowHeightPx) ? windowHeightPx : 768));
  const target = Math.max(TIMELINE_FOUR_TRACKS_HEIGHT_PX, Math.round(safeH * 0.36));
  const maxH = getMaxTimelineHeightPx(safeH);
  return Math.min(maxH, Math.max(TIMELINE_MIN_HEIGHT_PX, target));
}

/**
 * Computes the rendered timeline height clamped to [min, max].
 * Does NOT mutate or overwrite the user's saved height on window resize (U1 requirement #2).
 */
export function resolveRenderedTimelineHeightPx(
  windowHeightPx: number,
  savedHeightPx: number | null | undefined
): number {
  const maxH = getMaxTimelineHeightPx(windowHeightPx);
  if (typeof savedHeightPx === 'number' && Number.isFinite(savedHeightPx) && savedHeightPx > 0) {
    return Math.min(maxH, Math.max(TIMELINE_MIN_HEIGHT_PX, Math.round(savedHeightPx)));
  }
  return getDefaultTimelineHeightPx(windowHeightPx);
}

export function parseSavedTimelineHeight(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}
