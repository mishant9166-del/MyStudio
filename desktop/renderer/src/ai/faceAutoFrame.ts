import { getAiVisualSettings, getLiveCaptionText, type AutoFrameStrength } from './aiVisualState';

interface TrackedCrop {
  cx: number; // normalized 0..1
  cy: number; // normalized 0..1
  zoom: number;
  lastAnalyzedAt: number;
}

const TRACKERS = new Map<string, TrackedCrop>();
let samplerCanvas: HTMLCanvasElement | null = null;
let samplerCtx: CanvasRenderingContext2D | null = null;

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
  now: number
): TrackedCrop {
  let state = TRACKERS.get(sourceId);
  const targetBaseZoom = strengthZoom(strength);

  if (!state) {
    state = { cx: 0.5, cy: 0.44, zoom: targetBaseZoom, lastAnalyzedAt: 0 };
    TRACKERS.set(sourceId, state);
  }

  let measuredCx = state.cx;
  let measuredCy = state.cy;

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
  state.zoom += (targetBaseZoom - state.zoom) * 0.08;

  return state;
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
  userZoom: number
): void {
  const ai = getAiVisualSettings();
  const hasAnyAiVisual =
    ai.autoFraming ||
    ai.relighting ||
    ai.eyeContactGlow ||
    ai.skinSmooth ||
    ai.portraitFocusBlur;

  let effSx = sx;
  let effSy = sy;
  let effSw = sw;
  let effSh = sh;
  let effZoom = userZoom;

  if (ai.autoFraming) {
    const track = updateAutoFrameTarget(sourceId, frame, ai.autoFramingStrength, performance.now());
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

  ctx.drawImage(frame, effSx, effSy, effSw, effSh, x + offsetX, y + offsetY, drawW, drawH);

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
