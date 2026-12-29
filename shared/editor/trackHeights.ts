export const TRACK_HEIGHTS_STORAGE_KEY = 'mystudio.editor.trackHeightsPx';

/** Minimum track height keeping name, M/S/NR, volume slider, meter & remove button unclipped. */
export const MIN_TRACK_HEIGHT_PX = 36;
export const DEFAULT_TRACK_HEIGHT_PX = 36;
export const MAX_TRACK_HEIGHT_PX = 120;

export type TrackHeightsMap = Record<string, number>;

export function clampTrackHeightPx(heightPx: number): number {
  if (!Number.isFinite(heightPx)) return DEFAULT_TRACK_HEIGHT_PX;
  return Math.min(MAX_TRACK_HEIGHT_PX, Math.max(MIN_TRACK_HEIGHT_PX, Math.round(heightPx)));
}

export function getTrackHeightPx(
  heights: TrackHeightsMap | undefined,
  trackId: string
): number {
  const raw = heights?.[trackId];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return DEFAULT_TRACK_HEIGHT_PX;
  return clampTrackHeightPx(raw);
}

export function parseSavedTrackHeights(raw: string | null | undefined): TrackHeightsMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: TrackHeightsMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof k === 'string' && k.length > 0 && typeof v === 'number' && Number.isFinite(v)) {
        out[k] = clampTrackHeightPx(v);
      }
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Computes filmstrip tile width so frames keep a natural landscape aspect ratio
 * and repeat cleanly on tall tracks instead of stretching or heavily cropping one frame.
 */
export function computeFilmstripTileWidthPx(trackHeightPx: number): number {
  const clipInnerHeight = Math.max(24, clampTrackHeightPx(trackHeightPx) - 8);
  // Natural ~16:9 tile width (rounded to even px)
  return Math.max(56, Math.round((clipInnerHeight * 16) / 9 / 2) * 2);
}

/**
 * Computes waveform canvas height filling the audio clip height cleanly.
 */
export function computeWaveformHeightPx(trackHeightPx: number): number {
  const clipInnerHeight = Math.max(24, clampTrackHeightPx(trackHeightPx) - 8);
  return Math.max(22, clipInnerHeight - 2);
}

/**
 * Finds which track index lies at vertical offset `relY` (relative to the top of the first track row),
 * honoring individual per-track heights for accurate cross-track clip dragging.
 */
export function findTrackIndexAtY(
  relY: number,
  tracks: ReadonlyArray<{ id: string }>,
  heights: TrackHeightsMap | undefined
): number {
  if (relY < 0 || tracks.length === 0) return -1;
  let cursor = 0;
  for (let i = 0; i < tracks.length; i++) {
    const h = getTrackHeightPx(heights, tracks[i].id);
    if (relY < cursor + h) return i;
    cursor += h;
  }
  return -1;
}
