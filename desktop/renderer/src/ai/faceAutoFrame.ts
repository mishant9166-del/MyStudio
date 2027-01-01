import type { ChromaBrushStroke } from '../../../../shared/types/index.d';
import { getAiVisualSettings, getLiveCaptionText, type AutoFrameStrength, type VirtualBgPreset } from './aiVisualState';
import { getPersonBoundingBox, getVirtualBgStatus, renderSegmentedBackgroundBlur, renderSegmentedPersonCutout } from './virtualBgBlurEngine';
import { renderWebGLChromaKey } from './virtualBgChromaEngine';

function drawVirtualBgPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  flipX: boolean,
  flipY: boolean,
  errorMsg: string | null
): void {
  ctx.save();
  ctx.fillStyle = '#0F131C';
  ctx.fillRect(x, y, w, h);

  if (flipX || flipY) {
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.translate(cx, cy);
    if (flipX) ctx.scale(-1, 1);
    if (flipY) ctx.scale(1, -1);
    ctx.translate(-cx, -cy);
  }

  const label = errorMsg ? 'Virtual Background Unavailable' : 'Preparing Virtual Background...';
  const sub = errorMsg || 'Camera hidden until background protection is ready';

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = errorMsg ? '#F87171' : '#E2E8F0';
  ctx.font = `600 ${Math.max(16, Math.round(Math.min(w, h) * 0.032))}px "Segoe UI", Arial, sans-serif`;
  ctx.fillText(label, x + w / 2, y + h / 2 - 14);

  ctx.fillStyle = '#94A3B8';
  ctx.font = `400 ${Math.max(12, Math.round(Math.min(w, h) * 0.021))}px "Segoe UI", Arial, sans-serif`;
  ctx.fillText(sub, x + w / 2, y + h / 2 + 18);
  ctx.restore();
}

interface TrackedCrop {
  cx: number; // normalized 0..1
  cy: number; // normalized 0..1
  zoom: number;
  lastAnalyzedAt: number;
  lastPersonSeenAt: number;
  hasLockedPerson: boolean;
  outOfZoneSince: number;
}

const TRACKERS = new Map<string, TrackedCrop>();
let samplerCanvas: HTMLCanvasElement | null = null;
let samplerCtx: CanvasRenderingContext2D | null = null;

// Reusable offscreen canvases for Virtual Background (Blur / Replace / Chroma Key)
let vbgFgCanvas: HTMLCanvasElement | null = null;
let vbgMaskCanvas: HTMLCanvasElement | null = null;
let vbgChromaCanvas: HTMLCanvasElement | null = null;
let cachedCustomBgUrl = '';
let cachedCustomBgImg: HTMLImageElement | null = null;
let cachedCustomBgReady = false;

const CHROMA_W = 320;
const CHROMA_H = 180;

function ensureCanvas(
  existing: HTMLCanvasElement | null,
  w: number,
  h: number,
  willRead = false
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const c = existing || document.createElement('canvas');
  if (c.width !== w) c.width = w;
  if (c.height !== h) c.height = h;
  const ctx = c.getContext('2d', willRead ? { willReadFrequently: true } : undefined);
  if (!ctx) return null;
  return { canvas: c, ctx };
}

function getCustomBgImage(url: string): HTMLImageElement | null {
  if (!url) return null;
  if (url !== cachedCustomBgUrl) {
    cachedCustomBgUrl = url;
    cachedCustomBgReady = false;
    const img = new Image();
    img.onload = () => {
      cachedCustomBgReady = true;
    };
    img.onerror = () => {
      cachedCustomBgReady = false;
    };
    img.src = url;
    cachedCustomBgImg = img;
  }
  return cachedCustomBgReady ? cachedCustomBgImg : null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b];
  }
  return [0, 177, 64];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) * 0.5;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function detectBorderChromaColor(data: Uint8ClampedArray, w: number, h: number): [number, number, number] {
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;
  // Sample top & upper-side border regions where background screen sits
  const sampleBand = Math.max(4, Math.floor(h * 0.12));
  for (let py = 0; py < sampleBand; py += 2) {
    for (let px = 0; px < w; px += 4) {
      if (px > w * 0.25 && px < w * 0.75) continue; // favor corners
      const idx = (py * w + px) * 4;
      rSum += data[idx];
      gSum += data[idx + 1];
      bSum += data[idx + 2];
      count++;
    }
  }
  if (count === 0) return [0, 177, 64];
  return [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)];
}

function drawReplacementBackdrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  preset: VirtualBgPreset,
  customImage: string
): void {
  if (preset === 'custom' && customImage) {
    const img = getCustomBgImage(customImage);
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const imgAr = img.naturalWidth / img.naturalHeight;
      const boxAr = w / h;
      let sx = 0;
      let sy = 0;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      if (imgAr > boxAr) {
        sw = img.naturalHeight * boxAr;
        sx = (img.naturalWidth - sw) / 2;
      } else {
        sh = img.naturalWidth / boxAr;
        sy = (img.naturalHeight - sh) / 2;
      }
      ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
      return;
    }
  }

  if (preset === 'ocean-blue') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#0EA5E9');
    grad.addColorStop(0.5, '#0369A1');
    grad.addColorStop(1, '#0F172A');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    return;
  }

  if (preset === 'warm-sunset') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#F59E0B');
    grad.addColorStop(0.45, '#BE185D');
    grad.addColorStop(1, '#1E1B4B');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    return;
  }

  if (preset === 'soft-bokeh') {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#134E4A');
    grad.addColorStop(0.55, '#1E293B');
    grad.addColorStop(1, '#312E81');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    const orbs = [
      { ox: 0.18, oy: 0.25, r: 0.16, c: 'rgba(45, 212, 191, 0.18)' },
      { ox: 0.82, oy: 0.22, r: 0.2, c: 'rgba(129, 140, 248, 0.18)' },
      { ox: 0.74, oy: 0.75, r: 0.24, c: 'rgba(56, 189, 248, 0.14)' },
      { ox: 0.22, oy: 0.8, r: 0.18, c: 'rgba(167, 139, 250, 0.14)' },
    ];
    for (const o of orbs) {
      const cx = x + w * o.ox;
      const cy = y + h * o.oy;
      const rad = Math.max(w, h) * o.r;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      rg.addColorStop(0, o.c);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = rg;
      ctx.fillRect(x, y, w, h);
    }
    return;
  }

  // Default: 'studio-dark'
  const rad = ctx.createRadialGradient(
    x + w * 0.5,
    y + h * 0.38,
    w * 0.05,
    x + w * 0.5,
    y + h * 0.5,
    Math.max(w, h) * 0.75
  );
  rad.addColorStop(0, '#273043');
  rad.addColorStop(0.55, '#141925');
  rad.addColorStop(1, '#090B10');
  ctx.fillStyle = rad;
  ctx.fillRect(x, y, w, h);
}

function drawSpeakerForegroundMask(
  maskCtx: CanvasRenderingContext2D,
  mw: number,
  mh: number,
  cxNorm: number,
  cyNorm: number,
  featherNorm: number,
  edgeRefinement: boolean
): void {
  maskCtx.clearRect(0, 0, mw, mh);
  const innerStop = edgeRefinement ? Math.max(0.32, 0.72 - featherNorm * 0.38) : 0.65;

  // Head & upper chest oval
  const hx = mw * cxNorm;
  const hy = mh * Math.min(0.56, cyNorm + 0.02);
  const hr = Math.min(mw, mh) * 0.36;
  const headGrad = maskCtx.createRadialGradient(hx, hy, hr * innerStop * 0.5, hx, hy, hr);
  headGrad.addColorStop(0, 'rgba(255,255,255,1)');
  headGrad.addColorStop(innerStop, 'rgba(255,255,255,0.92)');
  headGrad.addColorStop(1, 'rgba(255,255,255,0)');
  maskCtx.fillStyle = headGrad;
  maskCtx.fillRect(0, 0, mw, mh);

  // Shoulders & torso oval
  maskCtx.save();
  maskCtx.translate(mw * cxNorm, mh * 0.88);
  maskCtx.scale(1.55, 0.9);
  const sr = Math.min(mw, mh) * 0.42;
  const torsoGrad = maskCtx.createRadialGradient(0, 0, sr * innerStop * 0.4, 0, 0, sr);
  torsoGrad.addColorStop(0, 'rgba(255,255,255,1)');
  torsoGrad.addColorStop(innerStop, 'rgba(255,255,255,0.9)');
  torsoGrad.addColorStop(1, 'rgba(255,255,255,0)');
  maskCtx.fillStyle = torsoGrad;
  maskCtx.fillRect(-sr * 1.5, -sr * 1.5, sr * 3, sr * 3);
  maskCtx.restore();
}

const SAMPLE_W = 64;
const SAMPLE_H = 36;

function getSampler(): CanvasRenderingContext2D | null {
  if (typeof document === 'undefined') return null;
  if (!samplerCanvas) {
    samplerCanvas = document.createElement('canvas');
    samplerCanvas.width = SAMPLE_W;
    samplerCanvas.height = SAMPLE_H;
    samplerCtx = samplerCanvas.getContext('2d', { willReadFrequently: true });
  }
  return samplerCtx;
}

function strengthZoom(strength: AutoFrameStrength): number {
  if (strength === 'tight') return 1.42;
  if (strength === 'subtle') return 1.18;
  return 1.28;
}

/**
 * Lightweight skin-tone + upper-center face centroid estimator running at ~8 Hz
 * on a 64x36 downsample, smoothly interpolated with exponential damping.
 */
function updateAutoFrameTarget(
  sourceId: string,
  frame: CanvasImageSource,
  strength: AutoFrameStrength,
  now: number,
  usePersonDetector = false
): TrackedCrop {
  let state = TRACKERS.get(sourceId);
  const baseZoom = strengthZoom(strength);
  let targetZoom = baseZoom;

  if (!state) {
    state = {
      cx: 0.5,
      cy: 0.44,
      zoom: baseZoom,
      lastAnalyzedAt: 0,
      lastPersonSeenAt: 0,
      hasLockedPerson: false,
      outOfZoneSince: 0,
    };
    TRACKERS.set(sourceId, state);
  }

  let measuredCx = state.cx;
  let measuredCy = state.cy;

  // Prefer MediaPipe person segmentation bounding box for accurate cross-platform auto-cropping
  if (usePersonDetector) {
    const person = getPersonBoundingBox(sourceId, frame, now);
    if (person) {
      state.lastPersonSeenAt = now;
      state.hasLockedPerson = true;
      measuredCx = Math.max(0.18, Math.min(0.82, person.cx));
      measuredCy = Math.max(0.22, Math.min(0.72, person.cy));
      const desiredFill = strength === 'tight' ? 0.78 : strength === 'subtle' ? 0.56 : 0.68;
      const dominantSpan = Math.max(person.widthNorm * 0.9, person.heightNorm * 0.85);
      if (dominantSpan > 0.15) {
        const dynamicZoom = Math.max(1.12, Math.min(2.0, desiredFill / dominantSpan));
        // Wide zoom deadzone: ignore small posture/hand changes so zoom stays rock-steady
        targetZoom = Math.abs(dynamicZoom - state.zoom) > 0.24 ? dynamicZoom : state.zoom;
      } else {
        targetZoom = state.zoom;
      }

      // Position deadzone (9% of frame) + 350ms dwell before panning on sustained shift
      const dx = measuredCx - state.cx;
      const dy = measuredCy - state.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.09) {
        if (state.outOfZoneSince === 0) {
          state.outOfZoneSince = now;
        }
        if (now - state.outOfZoneSince >= 350) {
          const panAlpha = 0.025;
          state.cx += dx * panAlpha;
          state.cy += dy * panAlpha;
        }
      } else {
        state.outOfZoneSince = 0;
      }
      state.zoom += (targetZoom - state.zoom) * 0.018;
      return state;
    }

    // If person temporarily leaves or sways at edge, hold steady for 1.5s before gently zooming out
    if (state.hasLockedPerson) {
      if (now - state.lastPersonSeenAt >= 1500) {
        state.cx += (0.5 - state.cx) * 0.025;
        state.cy += (0.45 - state.cy) * 0.025;
        state.zoom += (1.0 - state.zoom) * 0.025;
      }
      return state;
    }
  }

  if (now - state.lastAnalyzedAt >= 110) {
    state.lastAnalyzedAt = now;
    const sctx = getSampler();
    if (sctx) {
      try {
        sctx.clearRect(0, 0, SAMPLE_W, SAMPLE_H);
        sctx.drawImage(frame, 0, 0, SAMPLE_W, SAMPLE_H);
        const img = sctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data;

        let weightSum = 0;
        let wx = 0;
        let wy = 0;

        for (let py = 2; py < SAMPLE_H - 4; py++) {
          for (let px = 4; px < SAMPLE_W - 4; px++) {
            const idx = (py * SAMPLE_W + px) * 4;
            const r = img[idx];
            const g = img[idx + 1];
            const b = img[idx + 2];

            // Broad multi-skin-tone YCbCr + RGB heuristic
            const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            const luma = 0.299 * r + 0.587 * g + 0.114 * b;

            const isSkin =
              luma > 38 &&
              cb >= 74 &&
              cb <= 132 &&
              cr >= 131 &&
              cr <= 178 &&
              r > b;

            if (isSkin) {
              // Favor upper-middle frame slightly where speaker faces typically sit
              const verticalBias = py < SAMPLE_H * 0.65 ? 1.35 : 0.7;
              const weight = verticalBias * (1 + Math.min(1, luma / 180));
              weightSum += weight;
              wx += (px / SAMPLE_W) * weight;
              wy += (py / SAMPLE_H) * weight;
            }
          }
        }

        if (weightSum > 8) {
          measuredCx = Math.max(0.22, Math.min(0.78, wx / weightSum));
          measuredCy = Math.max(0.22, Math.min(0.68, wy / weightSum));
        } else {
          measuredCx = 0.5;
          measuredCy = 0.44;
        }
      } catch {
        // Canvas tainted or unreadable; keep smoothed previous target
      }
    }
  }

  // Smooth exponential easing to eliminate camera jitter
  const alpha = 0.065;
  state.cx += (measuredCx - state.cx) * alpha;
  state.cy += (measuredCy - state.cy) * alpha;
  state.zoom += (targetZoom - state.zoom) * 0.08;

  return state;
}

const lastProcessedCameraFrames = new Map<string, HTMLCanvasElement>();

function cacheProcessedCameraFrame(sourceId: string, src: CanvasImageSource): void {
  if (typeof document === 'undefined') return;
  let cached = lastProcessedCameraFrames.get(sourceId);
  if (!cached) {
    cached = document.createElement('canvas');
    cached.width = 320;
    cached.height = 180;
    lastProcessedCameraFrames.set(sourceId, cached);
  }
  const cCtx = cached.getContext('2d');
  if (!cCtx) return;
  cCtx.clearRect(0, 0, cached.width, cached.height);
  cCtx.drawImage(src, 0, 0, cached.width, cached.height);
}

/**
 * Draws a camera frame onto the studio canvas with Phase 2 AI enhancements:
 * Auto-Framing (Center Stage), Virtual Relighting, Eye-Contact Catchlight,
 * Soft Skin Glow, and Portrait Background Focus Vignette.
 */
export function drawCameraWithAiEnhancements(
  ctx: CanvasRenderingContext2D,
  sourceId: string,
  frame: CanvasImageSource,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  x: number,
  y: number,
  w: number,
  h: number,
  userZoom: number,
  flipX = false,
  flipY = false,
  chromaStrokes?: ChromaBrushStroke[],
  aiOverride?: ReturnType<typeof getAiVisualSettings>,
  solidBackdropColor?: string,
  isThumbnail = false
): void {
  const ai = aiOverride ?? getAiVisualSettings();

  // For preset thumbnails, NEVER re-run segmentation or CPU chroma key and NEVER show raw background.
  // Reuse the already-processed canvas when Virtual Background (blur/colour/image/chroma) is ON.
  if (isThumbnail && ai.virtualBgEnabled) {
    const cached = lastProcessedCameraFrames.get(sourceId);
    if (cached) {
      ctx.drawImage(cached, x, y, w, h);
    } else {
      drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, getVirtualBgStatus().error);
    }
    return;
  }
  const hasAnyAiVisual =
    ai.autoFraming ||
    ai.relighting ||
    ai.eyeContactGlow ||
    ai.skinSmooth ||
    ai.portraitFocusBlur ||
    ai.virtualBgEnabled;

  let effSx = sx;
  let effSy = sy;
  let effSw = sw;
  let effSh = sh;
  let effZoom = userZoom;

  if (ai.autoFraming) {
    const track = updateAutoFrameTarget(sourceId, frame, ai.autoFramingStrength, performance.now(), true);
    const cropSw = sw / track.zoom;
    const cropSh = sh / track.zoom;
    const centerInSrcX = sx + track.cx * sw;
    const centerInSrcY = sy + track.cy * sh;
    effSx = Math.max(sx, Math.min(sx + sw - cropSw, centerInSrcX - cropSw / 2));
    effSy = Math.max(sy, Math.min(sy + sh - cropSh, centerInSrcY - cropSh / 2));
    effSw = cropSw;
    effSh = cropSh;
  }

  ctx.save();
  if (hasAnyAiVisual || effZoom !== 1) {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
  }

  // Compose CSS canvas filters for Virtual Relighting & Skin Softener
  const filterParts: string[] = [];
  if (ai.relighting) {
    const k = Math.max(0, Math.min(1, ai.relightingIntensity / 100));
    const bright = (1 + 0.24 * k).toFixed(2);
    const contrast = (1 + 0.08 * k).toFixed(2);
    const saturate = (1 + 0.1 * k).toFixed(2);
    filterParts.push(`brightness(${bright}) contrast(${contrast}) saturate(${saturate})`);
  }
  if (ai.skinSmooth) {
    filterParts.push('blur(0.45px) contrast(0.98) brightness(1.03)');
  }
  if (filterParts.length > 0 && 'filter' in ctx) {
    ctx.filter = filterParts.join(' ');
  }

  const drawW = effZoom !== 1 ? w * effZoom : w;
  const drawH = effZoom !== 1 ? h * effZoom : h;
  const offsetX = (w - drawW) / 2;
  const offsetY = (h - drawH) / 2;

  if (ai.virtualBgEnabled && ai.virtualBgMode === 'chroma') {
    if (ai.chromaBackdrop && !ai.chromaDebugMask) {
      ctx.save();
      if (flipX || flipY) {
        const rcx = x + w / 2;
        const rcy = y + h / 2;
        ctx.translate(rcx, rcy);
        if (flipX) ctx.scale(-1, 1);
        if (flipY) ctx.scale(1, -1);
        ctx.translate(-rcx, -rcy);
      }
      drawReplacementBackdrop(ctx, x, y, w, h, 'custom', ai.chromaBackdrop);
      ctx.restore();
    }

    const chromaOut = renderWebGLChromaKey({
      sourceId,
      frame,
      sx: effSx,
      sy: effSy,
      sw: effSw,
      sh: effSh,
      outW: drawW,
      outH: drawH,
      algorithm: ai.chromaAlgorithm,
      pickMode: ai.chromaPickMode,
      samples: ai.chromaSamples && ai.chromaSamples.length > 0 ? ai.chromaSamples : [ai.chromaColor],
      similarity: ai.chromaSimilarity,
      smoothness: ai.chromaSmoothness,
      spillSuppression: ai.chromaSpillReduction,
      spillToggle: ai.chromaSpillToggle,
      edgeShrink: ai.chromaAlgorithm === 'hsl' ? ai.chromaShrinkContour : ai.chromaEdgeShrink,
      edgeSoftness: ai.chromaEdgeSoftness,
      blurContour: ai.chromaBlurContour,
      temporalSmoothing: ai.chromaTemporalSmoothing,
      hueRange: ai.chromaHueRange,
      satRange: ai.chromaSatRange,
      lightRange: ai.chromaLightRange,
      debugMask: ai.chromaDebugMask,
      strokes: chromaStrokes,
    });

    if (chromaOut) {
      cacheProcessedCameraFrame(sourceId, chromaOut);
      ctx.drawImage(chromaOut, x + offsetX, y + offsetY, drawW, drawH);
    } else {
      const chroma = ensureCanvas(vbgChromaCanvas, CHROMA_W, CHROMA_H, true);
    if (chroma) {
      vbgChromaCanvas = chroma.canvas;
      const cCtx = chroma.ctx;
      cCtx.clearRect(0, 0, CHROMA_W, CHROMA_H);
      cCtx.drawImage(frame, effSx, effSy, effSw, effSh, 0, 0, CHROMA_W, CHROMA_H);
      try {
        const imgData = cCtx.getImageData(0, 0, CHROMA_W, CHROMA_H);
        const data = imgData.data;
        const [tr, tg, tb] =
          ai.chromaPickMode === 'auto'
            ? detectBorderChromaColor(data, CHROMA_W, CHROMA_H)
            : hexToRgb(ai.chromaColor || '#00B140');

        const isHsl = ai.chromaAlgorithm === 'hsl';
        const spill = isHsl
          ? ai.chromaSpillToggle
            ? 0.75
            : 0
          : Math.max(0, Math.min(1, ai.chromaSpillReduction / 100));
        const isGreenKey = tg >= tr && tg >= tb;
        const isBlueKey = tb > tr && tb > tg;

        if (isHsl) {
          const [th, ts, tl] = rgbToHsl(tr, tg, tb);
          const hTol = Math.max(0.03, (ai.chromaHueRange / 100) * 0.25);
          const sTol = Math.max(0.12, (ai.chromaSatRange / 100) * 0.85);
          const lTol = Math.max(0.12, (ai.chromaLightRange / 100) * 0.85);
          const contourFeather = 0.04 + (ai.chromaBlurContour / 100) * 0.14;

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const [ph, ps, pl] = rgbToHsl(r, g, b);
            let dh = Math.abs(ph - th);
            if (dh > 0.5) dh = 1.0 - dh;
            const ds = Math.abs(ps - ts);
            const dl = Math.abs(pl - tl);
            const normDist = Math.max(dh / hTol, ds / sTol, dl / lTol);

            if (normDist < 1.0) {
              data[i + 3] = 0;
            } else if (normDist < 1.0 + contourFeather * 3.0) {
              const t = (normDist - 1.0) / (contourFeather * 3.0);
              data[i + 3] = Math.round(t * t * (3.0 - 2.0 * t) * 255);
            }
          }

          // Optional Shrink contour (alpha erosion) in HSL mode
          const shrinkPx = Math.round((ai.chromaShrinkContour / 100) * 3);
          if (shrinkPx > 0) {
            const alphaCopy = new Uint8Array(CHROMA_W * CHROMA_H);
            for (let p = 0; p < alphaCopy.length; p++) alphaCopy[p] = data[p * 4 + 3];
            for (let py = 0; py < CHROMA_H; py++) {
              for (let px = 0; px < CHROMA_W; px++) {
                let minA = 255;
                for (let oy = -shrinkPx; oy <= shrinkPx; oy++) {
                  const ny = Math.max(0, Math.min(CHROMA_H - 1, py + oy));
                  for (let ox = -shrinkPx; ox <= shrinkPx; ox++) {
                    const nx = Math.max(0, Math.min(CHROMA_W - 1, px + ox));
                    const a = alphaCopy[ny * CHROMA_W + nx];
                    if (a < minA) minA = a;
                  }
                }
                data[(py * CHROMA_W + px) * 4 + 3] = minA;
              }
            }
          }
        } else {
          // YUV (YCbCr) distance including weighted luminance so neutral/dark colors don't key out the whole person
          const tY = 0.299 * tr + 0.587 * tg + 0.114 * tb;
          const tCb = 128 - 0.168736 * tr - 0.331264 * tg + 0.5 * tb;
          const tCr = 128 + 0.5 * tr - 0.418688 * tg - 0.081312 * tb;
          const threshold = Math.max(4, (ai.chromaSimilarity / 100) * 48);
          const smooth = Math.max(3, (ai.chromaSmoothness / 100) * 28 + (ai.chromaBlurContour / 100) * 12);

          for (let i = 0; i < data.length; i += 4) {
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            const pY = 0.299 * r + 0.587 * g + 0.114 * b;
            const pCb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
            const pCr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
            const dY = (pY - tY) * 0.5;
            const dist = Math.hypot(pCb - tCb, pCr - tCr, dY);

            if (dist < threshold) {
              data[i + 3] = 0;
            } else if (dist < threshold + smooth) {
              const t = (dist - threshold) / smooth;
              data[i + 3] = Math.round(t * t * (3.0 - 2.0 * t) * 255);
            }
          }
        }

        if (spill > 0) {
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] === 0) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            if (isGreenKey) {
              const maxRB = Math.max(r, b);
              if (g > maxRB) {
                data[i + 1] = Math.round(g - (g - maxRB) * spill * 0.85);
              }
            } else if (isBlueKey) {
              const maxRG = Math.max(r, g);
              if (b > maxRG) {
                data[i + 2] = Math.round(b - (b - maxRG) * spill * 0.85);
              }
            }
          }
        }

        cCtx.putImageData(imgData, 0, 0);
        cacheProcessedCameraFrame(sourceId, vbgChromaCanvas);
        ctx.drawImage(vbgChromaCanvas, x + offsetX, y + offsetY, drawW, drawH);
      } catch {
        drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, getVirtualBgStatus().error);
      }
    } else {
      drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, getVirtualBgStatus().error);
    }
    }
  } else if (ai.virtualBgEnabled && ai.virtualBgMode === 'blur') {
    const vbgStatus = getVirtualBgStatus();
    if (ai.virtualBgBlurAmount <= 0 && !ai.virtualBgBlurDebugMask) {
      if (vbgStatus.ready && !vbgStatus.error) {
        ctx.drawImage(frame, effSx, effSy, effSw, effSh, x + offsetX, y + offsetY, drawW, drawH);
      } else {
        drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, vbgStatus.error);
      }
    } else {
      const blurredOut = renderSegmentedBackgroundBlur({
        sourceId,
        frame,
        sx: effSx,
        sy: effSy,
        sw: effSw,
        sh: effSh,
        outW: drawW,
        outH: drawH,
        blurAmount: ai.virtualBgBlurAmount,
        edgeFeather: ai.virtualBgEdgeFeather,
        edgeRefinement: ai.virtualBgEdgeRefinement,
        debugMask: ai.virtualBgBlurDebugMask,
      });
      if (blurredOut) {
        const postStatus = getVirtualBgStatus();
        if (postStatus.ready && postStatus.personDetected === false) {
          drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, postStatus.error || 'No person detected — check lighting or camera framing.');
        } else {
          cacheProcessedCameraFrame(sourceId, blurredOut);
          ctx.drawImage(blurredOut, x + offsetX, y + offsetY, drawW, drawH);
        }
      } else {
        drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, vbgStatus.error);
      }
    }
  } else if (ai.virtualBgEnabled && ai.virtualBgMode === 'replace') {
    ctx.save();
    if (flipX || flipY) {
      const rcx = x + w / 2;
      const rcy = y + h / 2;
      ctx.translate(rcx, rcy);
      if (flipX) ctx.scale(-1, 1);
      if (flipY) ctx.scale(1, -1);
      ctx.translate(-rcx, -rcy);
    }
    if (solidBackdropColor) {
      ctx.fillStyle = solidBackdropColor;
      ctx.fillRect(x, y, w, h);
    } else {
      drawReplacementBackdrop(
        ctx,
        x,
        y,
        w,
        h,
        ai.virtualBgReplacePreset,
        ai.virtualBgCustomImage
      );
    }
    ctx.restore();

    const cutout = renderSegmentedPersonCutout({
      sourceId,
      frame,
      sx: effSx,
      sy: effSy,
      sw: effSw,
      sh: effSh,
      outW: drawW,
      outH: drawH,
      edgeFeather: ai.virtualBgEdgeFeather,
      edgeRefinement: ai.virtualBgEdgeRefinement,
    });
    if (cutout) {
      const vbgStatus = getVirtualBgStatus();
      if (vbgStatus.ready && vbgStatus.personDetected === false) {
        drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, vbgStatus.error || 'No person detected — check lighting or camera framing.');
      } else {
        cacheProcessedCameraFrame(sourceId, cutout);
        ctx.drawImage(cutout, x + offsetX, y + offsetY, drawW, drawH);
      }
    } else {
      drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, getVirtualBgStatus().error);
    }
  } else if (ai.virtualBgEnabled) {
    // Never fall back to raw camera while Virtual Background is ON
    drawVirtualBgPlaceholder(ctx, x, y, w, h, flipX, flipY, getVirtualBgStatus().error);
  } else {
    ctx.drawImage(frame, effSx, effSy, effSw, effSh, x + offsetX, y + offsetY, drawW, drawH);
  }

  // Reset filter before lighting/vignette overlays
  if ('filter' in ctx) {
    ctx.filter = 'none';
  }

  // Virtual Studio Key Light (soft warm radial face illumination + gentle ambient fill)
  if (ai.relighting) {
    const k = Math.max(0, Math.min(1, ai.relightingIntensity / 100));
    const keyX = x + w * 0.42;
    const keyY = y + h * 0.32;
    const radius = Math.max(w, h) * 0.55;
    const keyGrad = ctx.createRadialGradient(keyX, keyY, radius * 0.06, keyX, keyY, radius);
    keyGrad.addColorStop(0, `rgba(255, 244, 230, ${(0.22 * k).toFixed(3)})`);
    keyGrad.addColorStop(0.5, `rgba(255, 248, 240, ${(0.08 * k).toFixed(3)})`);
    keyGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = keyGrad;
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Eye-Contact / Screen Catchlight (subtle bright lift right around speaker face/eye zone)
  if (ai.eyeContactGlow) {
    const eyeX = x + w * 0.5;
    const eyeY = y + h * 0.34;
    const r = Math.min(w, h) * 0.24;
    const catchGrad = ctx.createRadialGradient(eyeX, eyeY, r * 0.05, eyeX, eyeY, r);
    catchGrad.addColorStop(0, 'rgba(232, 248, 255, 0.16)');
    catchGrad.addColorStop(0.6, 'rgba(255, 255, 255, 0.05)');
    catchGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = catchGrad;
    ctx.fillRect(x, y, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }

  // Portrait Background Focus Vignette (darkens outer edges to pull attention to speaker)
  if (ai.portraitFocusBlur) {
    const cx = x + w * 0.5;
    const cy = y + h * 0.44;
    const innerR = Math.min(w, h) * 0.3;
    const outerR = Math.max(w, h) * 0.72;
    const vig = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.65, 'rgba(10, 14, 22, 0.18)');
    vig.addColorStop(1, 'rgba(5, 8, 15, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(x, y, w, h);
  }

  ctx.restore();
}

/**
 * Burns the live AI caption subtitle bar onto the 1920x1080 compositing canvas
 * so recordings and virtual camera outputs carry live subtitles cleanly.
 */
export function drawLiveCaptionsOnCanvas(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number
): void {
  const ai = getAiVisualSettings();
  if (!ai.liveCaptions || !ai.burnCaptionsIntoCanvas) return;

  const text = getLiveCaptionText().trim();
  if (!text) return;

  ctx.save();
  ctx.font = '600 34px "Inter", "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxLineWidth = canvasWidth * 0.76;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const next = current ? `${current} ${word}` : word;
    if (ctx.measureText(next).width > maxLineWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) lines.push(current);

  const visibleLines = lines.slice(-2);
  const lineH = 44;
  const padX = 28;
  const padY = 14;
  const boxW = Math.min(
    maxLineWidth + padX * 2,
    Math.max(...visibleLines.map(l => ctx.measureText(l).width)) + padX * 2
  );
  const boxH = visibleLines.length * lineH + padY * 2;
  const boxX = (canvasWidth - boxW) / 2;
  const boxY = canvasHeight - boxH - 46;

  ctx.fillStyle = 'rgba(10, 14, 23, 0.76)';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(boxX, boxY, boxW, boxH, 14);
  } else {
    ctx.rect(boxX, boxY, boxW, boxH);
  }
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  visibleLines.forEach((line, idx) => {
    const ly = boxY + padY + lineH * idx + lineH / 2;
    ctx.fillText(line, canvasWidth / 2, ly);
  });

  ctx.restore();
}
