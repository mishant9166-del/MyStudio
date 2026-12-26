import type { ClipLayout } from './schema';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Single shared PiP overlay layout calculation used by BOTH EditorPreview (canvas)
 * and FFmpeg export (filter_complex), ensuring 1:1 visual parity at any resolution.
 */
export function getOverlayPipRect(
  stageWidth: number,
  stageHeight: number,
  overlayIndex: number
): Rect {
  // Base ratios match 320x180 with 24px margin on a 1280x720 preview stage
  const pipW = Math.max(2, Math.round((stageWidth * 320) / 1280) & ~1);
  const pipH = Math.max(2, Math.round((stageHeight * 180) / 720) & ~1);
  const marginX = Math.round((stageWidth * 24) / 1280);
  const marginY = Math.round((stageHeight * 24) / 720);

  const slots: Rect[] = [
    { x: stageWidth - pipW - marginX, y: stageHeight - pipH - marginY, width: pipW, height: pipH }, // bottom-right
    { x: marginX, y: stageHeight - pipH - marginY, width: pipW, height: pipH },                     // bottom-left
    { x: stageWidth - pipW - marginX, y: marginY, width: pipW, height: pipH },                      // top-right
    { x: marginX, y: marginY, width: pipW, height: pipH },                                          // top-left
  ];

  return slots[overlayIndex % slots.length];
}

/**
 * Returns the FFmpeg scale/crop/pad filter chain for a clip matching Fit, Fill, or Crop layout.
 */
export function buildFfmpegLayoutFilter(
  layout: ClipLayout,
  targetW: number,
  targetH: number
): string {
  if (layout === 'fill' || layout === 'crop') {
    return `scale=${targetW}:${targetH}:force_original_aspect_ratio=increase,crop=${targetW}:${targetH},setsar=1`;
  }
  return `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease,pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`;
}

/**
 * Computes canvas draw rectangle for Fit / Fill / Crop matching FFmpeg output.
 */
export function computeCanvasDrawRect(
  srcW: number,
  srcH: number,
  dst: Rect,
  layout: ClipLayout
): { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number } {
  if (srcW <= 0 || srcH <= 0 || dst.width <= 0 || dst.height <= 0) {
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x, dy: dst.y, dw: dst.width, dh: dst.height };
  }
  const srcAspect = srcW / srcH;
  const dstAspect = dst.width / dst.height;

  if (layout === 'fill' || layout === 'crop') {
    if (srcAspect > dstAspect) {
      const sw = srcH * dstAspect;
      return { sx: (srcW - sw) / 2, sy: 0, sw, sh: srcH, dx: dst.x, dy: dst.y, dw: dst.width, dh: dst.height };
    }
    const sh = srcW / dstAspect;
    return { sx: 0, sy: (srcH - sh) / 2, sw: srcW, sh, dx: dst.x, dy: dst.y, dw: dst.width, dh: dst.height };
  }

  // Fit (letterbox / pillarbox centered)
  if (srcAspect > dstAspect) {
    const dh = dst.width / srcAspect;
    return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x, dy: dst.y + (dst.height - dh) / 2, dw: dst.width, dh };
  }
  const dw = dst.height * srcAspect;
  return { sx: 0, sy: 0, sw: srcW, sh: srcH, dx: dst.x + (dst.width - dw) / 2, dy: dst.y, dw, dh: dst.height };
}
