import type { ClipEffect, ClipEffectId } from './schema';

export interface EffectCatalogItem {
  id: ClipEffectId;
  label: string;
  description: string;
  defaultStrengthBp: number;
  /** CSS-only thumbnail filter used on our own gradient preview swatches (no third-party assets). */
  swatchFilter: string;
  /** True when the swatch also shows a soft corner darkening vignette. */
  swatchVignette?: boolean;
}

export const EFFECT_CATALOG: readonly EffectCatalogItem[] = [
  {
    id: 'bw',
    label: 'Black & White',
    description: 'Desaturate clip to monochrome',
    defaultStrengthBp: 10000,
    swatchFilter: 'grayscale(1)',
  },
  {
    id: 'warm',
    label: 'Warm',
    description: 'Subtle golden warmth',
    defaultStrengthBp: 7000,
    swatchFilter: 'sepia(0.28) saturate(1.18)',
  },
  {
    id: 'cool',
    label: 'Cool',
    description: 'Clean crisp blue cast',
    defaultStrengthBp: 7000,
    swatchFilter: 'hue-rotate(190deg) saturate(0.65)',
  },
  {
    id: 'vintage',
    label: 'Vintage',
    description: 'Warm faded film tone with soft edges',
    defaultStrengthBp: 7500,
    swatchFilter: 'sepia(0.55) contrast(0.95)',
    swatchVignette: true,
  },
  {
    id: 'vignette',
    label: 'Vignette',
    description: 'Softly darken frame corners',
    defaultStrengthBp: 7000,
    swatchFilter: 'none',
    swatchVignette: true,
  },
  {
    id: 'blur',
    label: 'Blur',
    description: 'Resolution-scaled Gaussian blur',
    defaultStrengthBp: 5000,
    swatchFilter: 'blur(2.5px)',
  },
  {
    id: 'sharpen',
    label: 'Sharpen',
    description: 'Resolution-scaled edge sharpening',
    defaultStrengthBp: 6000,
    swatchFilter: 'contrast(1.18)',
  },
] as const;

export const REFERENCE_WIDTH_PX = 1920;

export function getEffectCatalogItem(id: ClipEffectId): EffectCatalogItem | undefined {
  return EFFECT_CATALOG.find((item) => item.id === id);
}

/** 3x3 linear RGB color mixing matrix in row-major order: [rr, rg, rb, gr, gg, gb, br, bg, bb]. */
export type RgbMatrix3x3 = [
  number, number, number,
  number, number, number,
  number, number, number,
];

const IDENTITY_3X3: RgbMatrix3x3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

// BT.709 luminance weights used identically in both FFmpeg colorchannelmixer and sRGB SVG <feColorMatrix>
const BW_MATRIX: RgbMatrix3x3 = [
  0.2126, 0.7152, 0.0722,
  0.2126, 0.7152, 0.0722,
  0.2126, 0.7152, 0.0722,
];

// All matrices tuned gently so 100% feels cinematic rather than clipped/harsh.
const WARM_MATRIX: RgbMatrix3x3 = [
  1.12, 0.04, 0.0,
  0.0, 1.02, 0.0,
  0.0, -0.04, 0.86,
];

const COOL_MATRIX: RgbMatrix3x3 = [
  0.86, -0.03, 0.0,
  0.0, 1.0, 0.04,
  0.0, 0.06, 1.16,
];

// Soft faded sepia-warm film matrix for Vintage
const VINTAGE_MATRIX: RgbMatrix3x3 = [
  0.52, 0.42, 0.10,
  0.22, 0.62, 0.14,
  0.16, 0.34, 0.36,
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function getEffectStrengthNormalized(effect: ClipEffect | undefined | null): number {
  if (!effect || !Number.isFinite(effect.strengthBp) || effect.strengthBp <= 0) {
    return 0;
  }
  return clamp(effect.strengthBp / 10000, 0, 1);
}

export function getLerpedColorMatrix(id: ClipEffectId, t: number): RgbMatrix3x3 {
  const target =
    id === 'bw'
      ? BW_MATRIX
      : id === 'warm'
      ? WARM_MATRIX
      : id === 'cool'
      ? COOL_MATRIX
      : id === 'vintage'
      ? VINTAGE_MATRIX
      : IDENTITY_3X3;
  return IDENTITY_3X3.map((v, i) => lerp(v, target[i], t)) as RgbMatrix3x3;
}

/** Resolution scale factor relative to 1080p (1920 px wide) so preview blur/sharpen track exports. */
export function getResolutionScale(widthPx: number): number {
  return clamp(Math.max(1, widthPx) / REFERENCE_WIDTH_PX, 0.2, 2.5);
}

export function getBlurSigmaPx(t: number, widthPx: number): number {
  return Math.max(0.25, 10.0 * t * getResolutionScale(widthPx));
}

export function getSharpenAmount(t: number, widthPx: number): number {
  // Scaled gently by resolution so 640px preview matches 1080p and 4K exports.
  return 2.0 * t * clamp(Math.max(1, widthPx) / REFERENCE_WIDTH_PX, 0.35, 2.0);
}

export function getVignetteAngleRad(id: ClipEffectId, t: number): number {
  // FFmpeg vignette angle in radians (max ~PI/3 for strong vignette, softer for vintage).
  const maxAngle = id === 'vintage' ? 0.52 : 1.05;
  return maxAngle * t;
}

/**
 * Computes exact FFmpeg `vignette` darkening alpha curve: `1 - cos(min(pi/2, angle * r))^4`
 * for normalized radius `r` in `[0..1]` where `r = hypot(dx, dy) / hypot(w/2, h/2)`.
 */
export function getVignetteCurveAlpha(angleRad: number, r: number): number {
  const a = clamp(angleRad * clamp(r, 0, 1), 0, Math.PI / 2);
  const c = Math.cos(a);
  const factor = c * c * c * c;
  return clamp(1 - factor, 0, 1);
}

/**
 * Generates radial gradient color stops matching FFmpeg's `vignette=angle=<rad>` cos^4 curve.
 */
export function getVignetteGradientStops(
  angleRad: number,
  segments = 16
): Array<{ offset: number; alpha: number }> {
  if (angleRad <= 0.0001) return [];
  const stops: Array<{ offset: number; alpha: number }> = [];
  for (let i = 0; i <= segments; i++) {
    const r = i / segments;
    stops.push({ offset: r, alpha: getVignetteCurveAlpha(angleRad, r) });
  }
  return stops;
}

export function getPreviewVignetteStrength(id: ClipEffectId, t: number): number {
  if (id === 'vignette' || id === 'vintage') return getVignetteAngleRad(id, t);
  return 0;
}

/**
 * Formats an SVG 5x4 color matrix string for `<feColorMatrix type="matrix" values="...">`
 * (always used with `color-interpolation-filters="sRGB"`).
 */
export function formatSvgColorMatrixValues(m: RgbMatrix3x3): string {
  const n = (v: number) => v.toFixed(4);
  return [
    `${n(m[0])} ${n(m[1])} ${n(m[2])} 0 0`,
    `${n(m[3])} ${n(m[4])} ${n(m[5])} 0 0`,
    `${n(m[6])} ${n(m[7])} ${n(m[8])} 0 0`,
    '0 0 0 1 0',
  ].join(' ');
}

/**
 * Formats a 3x3 unsharp-style `<feConvolveMatrix>` kernel string whose center/neighbor
 * weights sum to 1.0 (preserving overall image brightness).
 */
export function formatSvgSharpenKernel(amount: number): string {
  // 3x3 unsharp mask: identity + amount * (identity - box3x3/9)
  const side = -amount / 9;
  const center = 1 + amount * (8 / 9);
  const f = (v: number) => v.toFixed(4);
  return [
    f(side), f(side), f(side),
    f(side), f(center), f(side),
    f(side), f(side), f(side),
  ].join(' ');
}

/**
 * Builds the LGPL-safe FFmpeg filter fragment for a single clip effect (applied BEFORE
 * compositing overlays, captions, or titles).
 *
 * Confirmed LGPL-safe filters used: `hue`, `colorchannelmixer`, `vignette`, `gblur`, `unsharp`.
 * Never uses GPL-only filters (`eq`, `boxblur`, `smartblur`).
 * Returns `''` when no effect is set or `strengthBp <= 0`.
 */
export function buildFfmpegEffectFilter(
  effect: ClipEffect | undefined | null,
  targetWidthPx: number
): string {
  const t = getEffectStrengthNormalized(effect);
  if (!effect || t <= 0) return '';

  switch (effect.id) {
    case 'bw':
    case 'warm':
    case 'cool': {
      const m = getLerpedColorMatrix(effect.id, t);
      return `colorchannelmixer=rr=${m[0].toFixed(4)}:rg=${m[1].toFixed(4)}:rb=${m[2].toFixed(4)}:gr=${m[3].toFixed(4)}:gg=${m[4].toFixed(4)}:gb=${m[5].toFixed(4)}:br=${m[6].toFixed(4)}:bg=${m[7].toFixed(4)}:bb=${m[8].toFixed(4)}`;
    }
    case 'vintage': {
      const m = getLerpedColorMatrix('vintage', t);
      const angle = getVignetteAngleRad('vintage', t);
      return `colorchannelmixer=rr=${m[0].toFixed(4)}:rg=${m[1].toFixed(4)}:rb=${m[2].toFixed(4)}:gr=${m[3].toFixed(4)}:gg=${m[4].toFixed(4)}:gb=${m[5].toFixed(4)}:br=${m[6].toFixed(4)}:bg=${m[7].toFixed(4)}:bb=${m[8].toFixed(4)},vignette=angle=${angle.toFixed(4)}`;
    }
    case 'vignette': {
      const angle = getVignetteAngleRad('vignette', t);
      return `vignette=angle=${angle.toFixed(4)}`;
    }
    case 'blur': {
      const sigma = getBlurSigmaPx(t, targetWidthPx);
      return `gblur=sigma=${sigma.toFixed(3)}`;
    }
    case 'sharpen': {
      const amt = getSharpenAmount(t, targetWidthPx);
      return `unsharp=3:3:${amt.toFixed(3)}:3:3:0`;
    }
  }
}

export interface CanvasEffectSpec {
  /** 'none' when no filter should be applied (e.g. strength 0%). */
  cssFilter: string;
  /** Optional SVG filter definition to render in <svg><defs> with color-interpolation-filters="sRGB". */
  svgFilter:
    | { id: string; kind: 'colorMatrix'; values: string }
    | { id: string; kind: 'convolveMatrix'; kernelMatrix: string }
    | null;
  /** Vignette angle in radians matching FFmpeg `vignette=angle=<rad>` (0 = no vignette). */
  vignetteAlpha: number;
}

/**
 * Computes GPU-accelerated Canvas 2D preview filter specification matching the FFmpeg filter.
 * Note: Chromium Canvas and FFmpeg libavfilter differ slightly in colorspace/YUV rounding and
 * kernel edge handling, so preview is visually matched (not bit-identical).
 * Returns no filter at all when strengthBp <= 0.
 */
export function getCanvasEffectSpec(
  effect: ClipEffect | undefined | null,
  renderWidthPx: number,
  svgIdPrefix = 'mystudio-fx'
): CanvasEffectSpec {
  const t = getEffectStrengthNormalized(effect);
  if (!effect || t <= 0) {
    return { cssFilter: 'none', svgFilter: null, vignetteAlpha: 0 };
  }

  switch (effect.id) {
    case 'bw':
    case 'warm':
    case 'cool': {
      const filterId = `${svgIdPrefix}-${effect.id}-${Math.round(t * 10000)}`;
      const m = getLerpedColorMatrix(effect.id, t);
      return {
        cssFilter: `url(#${filterId})`,
        svgFilter: {
          id: filterId,
          kind: 'colorMatrix',
          values: formatSvgColorMatrixValues(m),
        },
        vignetteAlpha: 0,
      };
    }
    case 'vintage': {
      const filterId = `${svgIdPrefix}-vintage-${Math.round(t * 10000)}`;
      const m = getLerpedColorMatrix('vintage', t);
      return {
        cssFilter: `url(#${filterId})`,
        svgFilter: {
          id: filterId,
          kind: 'colorMatrix',
          values: formatSvgColorMatrixValues(m),
        },
        vignetteAlpha: getPreviewVignetteStrength('vintage', t),
      };
    }
    case 'vignette':
      return {
        cssFilter: 'none',
        svgFilter: null,
        vignetteAlpha: getPreviewVignetteStrength('vignette', t),
      };
    case 'blur': {
      const sigma = getBlurSigmaPx(t, renderWidthPx);
      return {
        cssFilter: `blur(${sigma.toFixed(2)}px)`,
        svgFilter: null,
        vignetteAlpha: 0,
      };
    }
    case 'sharpen': {
      const amt = getSharpenAmount(t, renderWidthPx);
      const filterId = `${svgIdPrefix}-sharpen-${Math.round(t * 10000)}-${Math.round(renderWidthPx)}`;
      return {
        cssFilter: `url(#${filterId})`,
        svgFilter: {
          id: filterId,
          kind: 'convolveMatrix',
          kernelMatrix: formatSvgSharpenKernel(amt),
        },
        vignetteAlpha: 0,
      };
    }
  }
}
