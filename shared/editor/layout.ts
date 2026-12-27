import type { ClipLayout } from './schema';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ClipFraming {
  /** Horizontal pan in basis points: -5000..5000 (0 = center). */
  panXBp?: number;
  /** Vertical pan in basis points: -5000..5000 (0 = center). */
  panYBp?: number;
  /** Zoom in basis points: 10000..30000 (10000 = 100%). */
  zoomBp?: number;
}

export interface DrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

/** Floor to an even integer >= 2 (yuv420p / H.264 safe). */
export function evenFloor(n: number): number {
  const safe = Math.max(2, Math.floor(n));
  return Math.max(2, safe & ~1);
}

/** Round to an even integer >= 2 (yuv420p / H.264 safe). */
export function evenRound(n: number): number {
  const safe = Math.max(2, Math.round(n));
  return Math.max(2, safe & ~1);
}

/** Normalizes any rotation angle from FFmpeg metadata to 0, 90, 180, or 270. */
export function normalizeRotationDeg(rawDeg?: number): 0 | 90 | 180 | 270 {
  if (typeof rawDeg !== 'number' || !Number.isFinite(rawDeg)) return 0;
  const mod = ((Math.round(rawDeg / 90) * 90) % 360 + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

/** Returns upright display dimensions after applying phone video rotation metadata. */
export function getEffectiveMediaDimensions(
  width: number,
  height: number,
  rotationDeg?: number
): { width: number; height: number } {
  const rot = normalizeRotationDeg(rotationDeg);
  if (rot === 90 || rot === 270) {
    return { width: height, height: width };
  }
  return { width, height };
}

export function isDefaultFraming(framing?: ClipFraming): boolean {
  if (!framing) return true;
  return (
    (framing.panXBp ?? 0) === 0 &&
    (framing.panYBp ?? 0) === 0 &&
    (framing.zoomBp ?? 10000) === 10000
  );
}

/**
 * Single shared PiP overlay layout calculation used by BOTH EditorPreview (canvas)
 * and FFmpeg export (filter_complex).
 * - For 16:9 / landscape (`stageWidth >= stageHeight`): EXACT legacy formula preserved.
 * - For 9:16 / vertical (`stageHeight > stageWidth`): scales cleanly from shorter dimension.
 */
export function getOverlayPipRect(
  stageWidth: number,
  stageHeight: number,
  overlayIndex: number
): Rect {
  let pipW: number;
  let pipH: number;
  let marginX: number;
  let marginY: number;

  if (stageHeight > stageWidth) {
    // Vertical 9:16: keep PiP comfortably proportioned to frame width
    pipW = evenRound((stageWidth * 320) / 1080);
    pipH = evenRound((pipW * 16) / 9);
    marginX = Math.round((stageWidth * 40) / 1080);
    marginY = Math.round((stageHeight * 80) / 1920);
  } else {
    // Existing 16:9 / landscape formula (unchanged)
    pipW = Math.max(2, Math.round((stageWidth * 320) / 1280) & ~1);
    pipH = Math.max(2, Math.round((stageHeight * 180) / 720) & ~1);
    marginX = Math.round((stageWidth * 24) / 1280);
    marginY = Math.round((stageHeight * 24) / 720);
  }

  const slots: Rect[] = [
    { x: stageWidth - pipW - marginX, y: stageHeight - pipH - marginY, width: pipW, height: pipH }, // bottom-right
    { x: marginX, y: stageHeight - pipH - marginY, width: pipW, height: pipH },                     // bottom-left
    { x: stageWidth - pipW - marginX, y: marginY, width: pipW, height: pipH },                      // top-right
    { x: marginX, y: marginY, width: pipW, height: pipH },                                          // top-left
  ];

  return slots[overlayIndex % slots.length];
}

/**
 * Single shared pixel-rounded, even-sized crop & draw calculation used by BOTH
 * EditorPreview (canvas) and FFmpeg export (filter_complex).
 */
export function computeCanvasDrawRect(
  srcW: number,
  srcH: number,
  dst: Rect,
  layout: ClipLayout,
  framing?: ClipFraming
): DrawRect {
  if (srcW <= 0 || srcH <= 0 || dst.width <= 0 || dst.height <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x, dy: dst.y, dw: dst.width, dh: dst.height };
  }

  const panX = Math.max(-5000, Math.min(5000, Math.round(framing?.panXBp ?? 0))) / 5000; // -1..1
  const panY = Math.max(-5000, Math.min(5000, Math.round(framing?.panYBp ?? 0))) / 5000; // -1..1
  const zoom = Math.max(10000, Math.min(30000, Math.round(framing?.zoomBp ?? 10000))) / 10000; // 1..3

  const srcAspect = srcW / srcH;
  const dstAspect = dst.width / dst.height;

  if (layout === 'fill' || layout === 'crop') {
    let baseSw: number;
    let baseSh: number;
    if (srcAspect > dstAspect) {
      baseSh = srcH;
      baseSw = srcH * dstAspect;
    } else {
      baseSw = srcW;
      baseSh = srcW / dstAspect;
    }

    const sw = Math.min(srcW, evenFloor(baseSw / zoom));
    const sh = Math.min(srcH, evenFloor(baseSh / zoom));
    const maxSx = Math.max(0, srcW - sw);
    const maxSy = Math.max(0, srcH - sh);

    const sx = Math.max(0, Math.min(maxSx, Math.round(((panX + 1) / 2) * maxSx) & ~1));
    const sy = Math.max(0, Math.min(maxSy, Math.round(((panY + 1) / 2) * maxSy) & ~1));

    return { sx, sy, sw, sh, dx: dst.x, dy: dst.y, dw: dst.width, dh: dst.height };
  }

  // Fit (letterbox / pillarbox centered) with optional zoom & pan
  if (zoom > 1.0001 || panX !== 0 || panY !== 0) {
    const sw = Math.min(srcW, evenFloor(srcW / zoom));
    const sh = Math.min(srcH, evenFloor(srcH / zoom));
    const maxSx = Math.max(0, srcW - sw);
    const maxSy = Math.max(0, srcH - sh);
    const sx = Math.max(0, Math.min(maxSx, Math.round(((panX + 1) / 2) * maxSx) & ~1));
    const sy = Math.max(0, Math.min(maxSy, Math.round(((panY + 1) / 2) * maxSy) & ~1));
    const effAspect = sw / sh;
    if (effAspect > dstAspect) {
      const dh = evenRound(dst.width / effAspect);
      return { sx, sy, sw, sh, dx: dst.x, dy: dst.y + Math.round((dst.height - dh) / 2), dw: dst.width, dh };
    }
    const dw = evenRound(dst.height * effAspect);
    return { sx, sy, sw, sh, dx: dst.x + Math.round((dst.width - dw) / 2), dy: dst.y, dw, dh: dst.height };
  }

  // Default Fit (unchanged exact centering)
  if (srcAspect > dstAspect) {
    const dh = evenRound(dst.width / srcAspect);
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x, dy: dst.y + Math.round((dst.height - dh) / 2), dw: dst.width, dh };
  }
  const dw = evenRound(dst.height * srcAspect);
  return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x + Math.round((dst.width - dw) / 2), dy: dst.y, dw, dh: dst.height };
}

/**
 * Returns the FFmpeg scale/crop/pad filter chain matching computeCanvasDrawRect 1:1.
 * When framing is default and no source dimensions are given, preserves the exact legacy filter.
 */
export function buildFfmpegLayoutFilter(
  layout: ClipLayout,
  targetW: number,
  targetH: number,
  framing?: ClipFraming,
  srcW?: number,
  srcH?: number
): string {
  const safeTargetW = evenRound(targetW);
  const safeTargetH = evenRound(targetH);

  // Use exact shared crop/scale rect when framing is customized or source dims are known
  if (srcW && srcH && srcW > 0 && srcH > 0 && !isDefaultFraming(framing)) {
    const r = computeCanvasDrawRect(srcW, srcH, { x: 0, y: 0, width: safeTargetW, height: safeTargetH }, layout, framing);
    if (layout === 'fill' || layout === 'crop') {
      return `crop=${r.sw}:${r.sh}:${r.sx}:${r.sy},scale=${safeTargetW}:${safeTargetH},setsar=1`;
    }
    return `crop=${r.sw}:${r.sh}:${r.sx}:${r.sy},scale=${safeTargetW}:${safeTargetH}:force_original_aspect_ratio=decrease,pad=${safeTargetW}:${safeTargetH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
  }

  if (layout === 'fill' || layout === 'crop') {
    return `scale=${safeTargetW}:${safeTargetH}:force_original_aspect_ratio=increase,crop=${safeTargetW}:${safeTargetH},setsar=1`;
  }
  return `scale=${safeTargetW}:${safeTargetH}:force_original_aspect_ratio=decrease,pad=${safeTargetW}:${safeTargetH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
}
