import type { ClipEffect } from './schema';
import { escapeFfmpegFilterPath } from './subtitles';
import type { TimeUs } from './time';

export const MIN_LUT_3D_SIZE = 2;
export const MAX_LUT_3D_SIZE = 65;

export interface ParsedCubeLut {
  title?: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGB triplets in Adobe Cube order (red varies fastest): length === size^3 * 3 */
  data: Float32Array;
}

export interface ImportedLutAsset {
  id: string;
  name: string;
  /** Path inside permanent userData/LutAssets folder */
  filePath: string;
  size: number;
  fileSizeBytes?: number;
}

export interface AdjustmentLayerItem {
  id: string;
  name: string;
  timelineStartUs: TimeUs;
  durationUs: TimeUs;
  enabled?: boolean;
  /** Optional clip-style effect applied to composited video beneath this layer */
  effect?: ClipEffect;
  /** Optional imported .cube LUT id */
  lutId?: string;
  /** LUT blend strength in basis points (0..10000; 0 adds no filter at all) */
  lutStrengthBp?: number;
}

/**
 * Pipeline order documented for Stage 6D:
 *   1. Clip effects (including area blur) — per clip
 *   2. Transitions (xfade)
 *   3. Adjustment layers (effect + .cube 3D LUT) — composited video only
 *   4. Titles & End screen
 *   5. Burned-in captions
 */
export const ADJUSTMENT_LAYER_PIPELINE_ORDER = [
  'clip-effects',
  'transitions',
  'adjustment-layers',
  'titles-and-end-screen',
  'captions',
] as const;

/**
 * Parses and strictly validates an Adobe .cube 3D LUT file.
 */
export function parseCubeLut(rawText: string): ParsedCubeLut {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new Error('LUT file is empty.');
  }

  let title: string | undefined;
  let size: number | null = null;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  const lines = rawText.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed.startsWith('TITLE')) {
      const m = trimmed.match(/^TITLE\s+"?(.*?)"?$/i);
      if (m && m[1]) title = m[1];
      continue;
    }

    if (/^LUT_1D_SIZE\b/i.test(trimmed)) {
      throw new Error('1D .cube LUTs are not supported. Please import a 3D .cube LUT.');
    }

    if (/^LUT_3D_SIZE\b/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/);
      const n = Number(parts[1]);
      if (!Number.isInteger(n) || n < MIN_LUT_3D_SIZE || n > MAX_LUT_3D_SIZE) {
        throw new Error(
          `Invalid LUT_3D_SIZE "${parts[1] ?? ''}" (must be an integer between ${MIN_LUT_3D_SIZE} and ${MAX_LUT_3D_SIZE}).`
        );
      }
      size = n;
      continue;
    }

    if (/^DOMAIN_MIN\b/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || !parts.every(Number.isFinite)) {
        throw new Error(`Invalid DOMAIN_MIN on line ${i + 1}.`);
      }
      domainMin = [parts[0], parts[1], parts[2]];
      continue;
    }

    if (/^DOMAIN_MAX\b/i.test(trimmed)) {
      const parts = trimmed.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || !parts.every(Number.isFinite)) {
        throw new Error(`Invalid DOMAIN_MAX on line ${i + 1}.`);
      }
      domainMax = [parts[0], parts[1], parts[2]];
      continue;
    }

    const nums = trimmed.split(/\s+/).map(Number);
    if (nums.length !== 3 || !nums.every(Number.isFinite)) {
      throw new Error(`Invalid RGB triplet on line ${i + 1}: "${trimmed}".`);
    }
    values.push(nums[0], nums[1], nums[2]);
  }

  if (size === null) {
    throw new Error('Missing LUT_3D_SIZE declaration in .cube file.');
  }

  if (
    domainMax[0] <= domainMin[0] ||
    domainMax[1] <= domainMin[1] ||
    domainMax[2] <= domainMin[2]
  ) {
    throw new Error('DOMAIN_MAX must be strictly greater than DOMAIN_MIN on all channels.');
  }

  const expectedFloats = size * size * size * 3;
  if (values.length !== expectedFloats) {
    throw new Error(
      `Expected ${expectedFloats / 3} RGB entries for a ${size}x${size}x${size} LUT, but found ${values.length / 3}.`
    );
  }

  return {
    title,
    size,
    domainMin,
    domainMax,
    data: new Float32Array(values),
  };
}

function lutAt(lut: ParsedCubeLut, rIdx: number, gIdx: number, bIdx: number): [number, number, number] {
  const n = lut.size;
  const i = ((bIdx * n + gIdx) * n + rIdx) * 3;
  return [lut.data[i], lut.data[i + 1], lut.data[i + 2]];
}

/**
 * Exact tetrahedral 3D LUT interpolation matching FFmpeg's `lut3d=interp=tetrahedral`.
 * Inputs and outputs are normalized 0..1 RGB.
 * At strengthBp === 0, returns the original RGB unchanged.
 */
export function sampleCubeLutTetrahedral(
  lut: ParsedCubeLut,
  rIn: number,
  gIn: number,
  bIn: number,
  strengthBp = 10000
): [number, number, number] {
  const r = Math.max(0, Math.min(1, rIn));
  const g = Math.max(0, Math.min(1, gIn));
  const b = Math.max(0, Math.min(1, bIn));
  const w = Math.max(0, Math.min(10000, strengthBp)) / 10000;
  if (w === 0) return [r, g, b];

  const maxIdx = lut.size - 1;
  const rs = Math.max(0, Math.min(1, (r - lut.domainMin[0]) / (lut.domainMax[0] - lut.domainMin[0]))) * maxIdx;
  const gs = Math.max(0, Math.min(1, (g - lut.domainMin[1]) / (lut.domainMax[1] - lut.domainMin[1]))) * maxIdx;
  const bs = Math.max(0, Math.min(1, (b - lut.domainMin[2]) / (lut.domainMax[2] - lut.domainMin[2]))) * maxIdx;

  const r0 = Math.floor(rs);
  const g0 = Math.floor(gs);
  const b0 = Math.floor(bs);
  const r1 = Math.min(maxIdx, r0 + 1);
  const g1 = Math.min(maxIdx, g0 + 1);
  const b1 = Math.min(maxIdx, b0 + 1);

  const dr = rs - r0;
  const dg = gs - g0;
  const db = bs - b0;

  const c000 = lutAt(lut, r0, g0, b0);
  const c111 = lutAt(lut, r1, g1, b1);

  let outR: number;
  let outG: number;
  let outB: number;

  if (dr >= dg) {
    if (dg >= db) {
      const c100 = lutAt(lut, r1, g0, b0);
      const c110 = lutAt(lut, r1, g1, b0);
      outR = c000[0] + dr * (c100[0] - c000[0]) + dg * (c110[0] - c100[0]) + db * (c111[0] - c110[0]);
      outG = c000[1] + dr * (c100[1] - c000[1]) + dg * (c110[1] - c100[1]) + db * (c111[1] - c110[1]);
      outB = c000[2] + dr * (c100[2] - c000[2]) + dg * (c110[2] - c100[2]) + db * (c111[2] - c110[2]);
    } else if (dr >= db) {
      const c100 = lutAt(lut, r1, g0, b0);
      const c101 = lutAt(lut, r1, g0, b1);
      outR = c000[0] + dr * (c100[0] - c000[0]) + db * (c101[0] - c100[0]) + dg * (c111[0] - c101[0]);
      outG = c000[1] + dr * (c100[1] - c000[1]) + db * (c101[1] - c100[1]) + dg * (c111[1] - c101[1]);
      outB = c000[2] + dr * (c100[2] - c000[2]) + db * (c101[2] - c100[2]) + dg * (c111[2] - c101[2]);
    } else {
      const c001 = lutAt(lut, r0, g0, b1);
      const c101 = lutAt(lut, r1, g0, b1);
      outR = c000[0] + db * (c001[0] - c000[0]) + dr * (c101[0] - c001[0]) + dg * (c111[0] - c101[0]);
      outG = c000[1] + db * (c001[1] - c000[1]) + dr * (c101[1] - c001[1]) + dg * (c111[1] - c101[1]);
      outB = c000[2] + db * (c001[2] - c000[2]) + dr * (c101[2] - c001[2]) + dg * (c111[2] - c101[2]);
    }
  } else {
    if (db >= dg) {
      const c001 = lutAt(lut, r0, g0, b1);
      const c011 = lutAt(lut, r0, g1, b1);
      outR = c000[0] + db * (c001[0] - c000[0]) + dg * (c011[0] - c001[0]) + dr * (c111[0] - c011[0]);
      outG = c000[1] + db * (c001[1] - c000[1]) + dg * (c011[1] - c001[1]) + dr * (c111[1] - c011[1]);
      outB = c000[2] + db * (c001[2] - c000[2]) + dg * (c011[2] - c001[2]) + dr * (c111[2] - c011[2]);
    } else if (db >= dr) {
      const c010 = lutAt(lut, r0, g1, b0);
      const c011 = lutAt(lut, r0, g1, b1);
      outR = c000[0] + dg * (c010[0] - c000[0]) + db * (c011[0] - c010[0]) + dr * (c111[0] - c011[0]);
      outG = c000[1] + dg * (c010[1] - c000[1]) + db * (c011[1] - c010[1]) + dr * (c111[1] - c011[1]);
      outB = c000[2] + dg * (c010[2] - c000[2]) + db * (c011[2] - c010[2]) + dr * (c111[2] - c011[2]);
    } else {
      const c010 = lutAt(lut, r0, g1, b0);
      const c110 = lutAt(lut, r1, g1, b0);
      outR = c000[0] + dg * (c010[0] - c000[0]) + dr * (c110[0] - c010[0]) + db * (c111[0] - c110[0]);
      outG = c000[1] + dg * (c010[1] - c000[1]) + dr * (c110[1] - c010[1]) + db * (c111[1] - c110[1]);
      outB = c000[2] + dg * (c010[2] - c000[2]) + dr * (c110[2] - c010[2]) + db * (c111[2] - c110[2]);
    }
  }

  return [
    Math.max(0, Math.min(1, r + (outR - r) * w)),
    Math.max(0, Math.min(1, g + (outG - g) * w)),
    Math.max(0, Math.min(1, b + (outB - b) * w)),
  ];
}

/**
 * Escapes a Windows/POSIX file path for FFmpeg's `lut3d=file='...'` filtergraph option.
 * Handles spaces, apostrophes, drive colons, backslashes, and Unicode (including Hindi).
 */
export function escapeFfmpegLutPath(filePath: string): string {
  return escapeFfmpegFilterPath(filePath);
}

/**
 * Builds an LGPL FFmpeg filter fragment applying a 3D `.cube` LUT at `strengthBp` (0..10000).
 * Returns `null` when strengthBp <= 0 (zero filter emitted).
 */
export function buildLut3dFilterSegment(
  lutFilePath: string,
  strengthBp: number,
  options?: { inputLabel: string; outputLabel: string; timeRange?: { startUs: number; endUs: number } }
): string | null {
  const clamped = Math.max(0, Math.min(10000, Math.trunc(strengthBp)));
  if (clamped <= 0) return null;

  const escaped = escapeFfmpegLutPath(lutFilePath);
  const enableExpr = options?.timeRange
    ? `:enable='between(t,${(options.timeRange.startUs / 1_000_000).toFixed(6)},${(options.timeRange.endUs / 1_000_000).toFixed(6)})'`
    : '';

  if (!options) {
    return `lut3d=file='${escaped}':interp=tetrahedral${enableExpr}`;
  }

  if (clamped >= 10000) {
    return `[${options.inputLabel}]lut3d=file='${escaped}':interp=tetrahedral${enableExpr}[${options.outputLabel}]`;
  }

  const w = (clamped / 10000).toFixed(4);
  const inv = (1 - clamped / 10000).toFixed(4);
  return `[${options.inputLabel}]split[lbase_${options.outputLabel}][llut_${options.outputLabel}];[llut_${options.outputLabel}]lut3d=file='${escaped}':interp=tetrahedral[lfx_${options.outputLabel}];[lbase_${options.outputLabel}][lfx_${options.outputLabel}]blend=all_expr='A*${inv}+B*${w}'${enableExpr}[${options.outputLabel}]`;
}

/**
 * Packs a parsed 3D cube LUT into a 2D RGBA Uint8 atlas of dimensions `(size * size) x size`
 * suitable for fast WebGL 3D-LUT preview rendering (works in both WebGL1 and WebGL2).
 */
export function packCubeLutTo2DAtlas(lut: ParsedCubeLut): {
  width: number;
  height: number;
  pixels: Uint8Array;
} {
  const n = lut.size;
  const width = n * n;
  const height = n;
  const pixels = new Uint8Array(width * height * 4);
  for (let b = 0; b < n; b++) {
    for (let g = 0; g < n; g++) {
      for (let r = 0; r < n; r++) {
        const [rv, gv, bv] = lutAt(lut, r, g, b);
        const x = b * n + r;
        const y = g;
        const o = (y * width + x) * 4;
        pixels[o] = Math.max(0, Math.min(255, Math.round(rv * 255)));
        pixels[o + 1] = Math.max(0, Math.min(255, Math.round(gv * 255)));
        pixels[o + 2] = Math.max(0, Math.min(255, Math.round(bv * 255)));
        pixels[o + 3] = 255;
      }
    }
  }
  return { width, height, pixels };
}

/** Fragment shader source for WebGL 3D-LUT preview (matches packed 2D atlas layout). */
export const WEBGL_LUT3D_FRAGMENT_SHADER = `
precision mediump float;
uniform sampler2D u_image;
uniform sampler2D u_lut;
uniform float u_lutSize;
uniform float u_strength;
varying vec2 v_texCoord;

vec3 sampleLut3D(vec3 color) {
  float n = u_lutSize;
  float blueColor = clamp(color.b, 0.0, 1.0) * (n - 1.0);
  float slice0 = floor(blueColor);
  float slice1 = min(n - 1.0, slice0 + 1.0);
  float fracB = blueColor - slice0;

  float atlasW = n * n;
  float rCoord = (clamp(color.r, 0.0, 1.0) * (n - 1.0) + 0.5) / atlasW;
  float gCoord = (clamp(color.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;

  vec3 c0 = texture2D(u_lut, vec2((slice0 * n) / atlasW + rCoord, gCoord)).rgb;
  vec3 c1 = texture2D(u_lut, vec2((slice1 * n) / atlasW + rCoord, gCoord)).rgb;
  return mix(c0, c1, fracB);
}

void main() {
  vec4 src = texture2D(u_image, v_texCoord);
  vec3 graded = sampleLut3D(src.rgb);
  gl_FragColor = vec4(mix(src.rgb, graded, u_strength), src.a);
}
`;
