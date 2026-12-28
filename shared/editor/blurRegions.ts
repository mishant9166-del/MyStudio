import type { BlurRegion } from './schema';

/** Strong blur by default (80% = 8000 bp) so faces/phone numbers have zero readable edges. */
export const DEFAULT_BLUR_STRENGTH_BP = 8000;

export function createDefaultBlurRegion(id: string): BlurRegion {
  return {
    id,
    xBp: 3500,
    yBp: 3500,
    wBp: 3000,
    hBp: 3000,
    strengthBp: DEFAULT_BLUR_STRENGTH_BP,
    locked: false,
  };
}

export interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Resolves a source-normalized blur region (0..10000 bp) to exact even pixel bounds
 * strictly inside [0, srcW] x [0, srcH].
 */
export function resolveBlurRegionPixels(
  region: BlurRegion,
  srcW: number,
  srcH: number
): PixelRect {
  const safeW = Math.max(2, Math.trunc(srcW));
  const safeH = Math.max(2, Math.trunc(srcH));
  const rawX = Math.round((Math.max(0, Math.min(10000, region.xBp)) / 10000) * safeW);
  const rawY = Math.round((Math.max(0, Math.min(10000, region.yBp)) / 10000) * safeH);
  const rawW = Math.round((Math.max(100, Math.min(10000, region.wBp)) / 10000) * safeW);
  const rawH = Math.round((Math.max(100, Math.min(10000, region.hBp)) / 10000) * safeH);

  const x = Math.max(0, Math.min(safeW - 2, rawX & ~1));
  const y = Math.max(0, Math.min(safeH - 2, rawY & ~1));
  const maxW = safeW - x;
  const maxH = safeH - y;
  const w = Math.max(2, Math.min(maxW, (rawW + 1) & ~1));
  const h = Math.max(2, Math.min(maxH, (rawH + 1) & ~1));
  return { x, y, w, h };
}

/**
 * Builds LGPL FFmpeg filtergraph lines applying fixed source-tied blur regions
 * BEFORE layout/crop/pan/zoom/effects/transitions/captions/titles.
 * Uses 3-step high-sigma gblur with replicated edges (no readable border details).
 */
export function buildFfmpegBlurRegionsLines(params: {
  regions: readonly BlurRegion[];
  srcW: number;
  srcH: number;
  inputPad: string;
  outputPad: string;
  tagPrefix: string;
}): string[] {
  const active = params.regions.filter((r) => r.strengthBp > 0 && r.wBp >= 100 && r.hBp >= 100);
  if (active.length === 0) return [];

  const lines: string[] = [];
  let current = params.inputPad;

  for (let i = 0; i < active.length; i++) {
    const r = active[i];
    const rect = resolveBlurRegionPixels(r, params.srcW, params.srcH);
    const baseSigma = Math.max(8, (r.strengthBp / 10000) * Math.max(14, params.srcW / 24));
    const sigma = Number(baseSigma.toFixed(2));
    const basePad = `${params.tagPrefix}_b${i}`;
    const cropSrcPad = `${params.tagPrefix}_c${i}`;
    const blurredPad = `${params.tagPrefix}_g${i}`;
    const nextPad = i === active.length - 1 ? params.outputPad : `${params.tagPrefix}_o${i}`;

    lines.push(`[${current}]split=2[${basePad}][${cropSrcPad}]`);
    lines.push(
      `[${cropSrcPad}]crop=${rect.w}:${rect.h}:${rect.x}:${rect.y},gblur=sigma=${sigma}:steps=3[${blurredPad}]`
    );
    lines.push(`[${basePad}][${blurredPad}]overlay=x=${rect.x}:y=${rect.y}[${nextPad}]`);
    current = nextPad;
  }

  return lines;
}
