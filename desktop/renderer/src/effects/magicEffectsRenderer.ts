import type { CustomMagicEffect, SelectedMagicEffect } from '../../../../shared/types';
import type { SceneTrackedFace } from './faceTrackerEngine';
import { BUILTIN_MAGIC_EFFECTS } from './magicEffectsCatalog';
import { resolveNotoSvgPath } from './notoEmojiStore';

// Reusable offscreen canvases to avoid per-frame allocations
let fxTempCanvas: HTMLCanvasElement | null = null;
let fxPixelCanvas: HTMLCanvasElement | null = null;

function getOffscreen(ref: 'temp' | 'pixel', w: number, h: number): HTMLCanvasElement {
  const targetW = Math.max(1, Math.floor(w));
  const targetH = Math.max(1, Math.floor(h));
  let c = ref === 'temp' ? fxTempCanvas : fxPixelCanvas;
  if (!c) {
    c = document.createElement('canvas');
    if (ref === 'temp') fxTempCanvas = c;
    else fxPixelCanvas = c;
  }
  if (c.width !== targetW) c.width = targetW;
  if (c.height !== targetH) c.height = targetH;
  return c;
}

// Cache for imported PNG / WebP / GIF images & decoded animated frames
interface CachedCustomAsset {
  img: HTMLImageElement;
  loaded: boolean;
  animatedFrames?: Array<{ canvas: HTMLCanvasElement; durationMs: number }>;
  totalDurationMs?: number;
  decodingStarted?: boolean;
}

const customAssetCache = new Map<string, CachedCustomAsset>();

function getOrLoadCustomAsset(effect: CustomMagicEffect): CachedCustomAsset | null {
  const src = effect.dataUrl || (effect.filePath ? `mystudio-file://${encodeURIComponent(effect.filePath)}` : '');
  if (!src) return null;

  const existing = customAssetCache.get(effect.id);
  if (existing) return existing;

  return loadAndDecodeAnimatedAsset(effect.id, src, effect.ext || '');
}

function loadAndDecodeAnimatedAsset(id: string, src: string, extHint: string): CachedCustomAsset {
  const existing = customAssetCache.get(id);
  if (existing) return existing;

  const img = new Image();
  const entry: CachedCustomAsset = { img, loaded: false };
  img.onload = () => {
    entry.loaded = true;
  };
  img.src = src;
  customAssetCache.set(id, entry);

  // Decode animated GIF/WebP frames via native Chromium ImageDecoder when available
  const ext = extHint.toLowerCase();
  const isAnimCandidate = ext === 'gif' || ext === 'webp' || src.startsWith('data:image/gif') || src.startsWith('data:image/webp') || src.endsWith('.webp') || src.endsWith('.gif');
  if (isAnimCandidate && typeof (window as any).ImageDecoder === 'function') {
    entry.decodingStarted = true;
    void (async () => {
      try {
        const resp = await fetch(src);
        const buf = await resp.arrayBuffer();
        const mime = (ext === 'webp' || src.startsWith('data:image/webp') || src.endsWith('.webp')) ? 'image/webp' : 'image/gif';
        const decoder = new (window as any).ImageDecoder({ data: buf, type: mime });
        await decoder.tracks.ready;
        const track = decoder.tracks.selectedTrack;
        const frameCount = Math.min(track?.frameCount || 1, 120);
        if (frameCount > 1) {
          const frames: Array<{ canvas: HTMLCanvasElement; durationMs: number }> = [];
          let totalMs = 0;
          for (let i = 0; i < frameCount; i++) {
            const res = await decoder.decode({ frameIndex: i });
            const vf = res.image;
            const c = document.createElement('canvas');
            c.width = vf.displayWidth || vf.codedWidth || 128;
            c.height = vf.displayHeight || vf.codedHeight || 128;
            const fctx = c.getContext('2d');
            if (fctx) fctx.drawImage(vf, 0, 0);
            const durMs = Math.max(20, Math.round((vf.duration || 100000) / 1000));
            vf.close();
            frames.push({ canvas: c, durationMs: durMs });
            totalMs += durMs;
          }
          entry.animatedFrames = frames;
          entry.totalDurationMs = Math.max(1, totalMs);
        }
        decoder.close?.();
      } catch {
        // Static <img> fallback already active
      }
    })();
  }

  return entry;
}

export function getAnimalEffectBoxSize(size: number, w = 1920, h = 1080): number {
  return Math.min(w, h) * 0.28 * clamp(size, 0.15, 2.5);
}

export function getEffectDisplayDimensions(
  effectId: string,
  size: number,
  w = 1920,
  h = 1080
): { width: number; height: number } {
  const box = getAnimalEffectBoxSize(size, w, h);
  if (
    effectId.startsWith('school-') ||
    effectId.startsWith('food-') ||
    effectId.startsWith('object-') ||
    effectId.startsWith('sport-') ||
    effectId.startsWith('noto-')
  ) {
    const entry = customAssetCache.get(effectId);
    const img = entry?.img;
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      const scale = box / Math.max(img.naturalWidth, img.naturalHeight);
      return {
        width: img.naturalWidth * scale,
        height: img.naturalHeight * scale,
      };
    }
  }
  return { width: box, height: box };
}

function renderAnimalEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number,
  rotationDeg = 0,
  flipX = false
) {
  const def = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === effectId);
  if (!def?.assetPath) return;
  const entry = loadAndDecodeAnimatedAsset(effectId, def.assetPath, 'png');
  const drawable = getCurrentAnimatedFrame(entry, nowMs);
  if (!drawable) return;

  const box = getAnimalEffectBoxSize(size, w, h);
  const t = nowMs / 1000;
  // Deterministic phase offset per position so multiple animals don't move identically
  const phase = (ox * 0.013 + oy * 0.017) % (Math.PI * 2);

  // Gentle breathing (subtle scale) & bobbing for all animals
  const breathY = 1 + Math.sin(t * 2.2 + phase) * 0.024;
  const breathX = 1 - Math.sin(t * 2.2 + phase) * 0.014;
  const bobY = Math.sin(t * 2.6 + phase) * box * 0.026;

  // Fish swims gently side to side
  const isSwimmer = effectId === 'animal-fish';
  const swimX = isSwimmer ? Math.sin(t * 1.45 + phase) * box * 0.18 : 0;
  const swimTiltDeg = isSwimmer ? Math.cos(t * 1.45 + phase) * 3.5 : 0;

  const cx = w / 2 + ox + swimX;
  const cy = h / 2 + oy + bobY;

  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);
  ctx.translate(cx, cy);
  if (rotationDeg || swimTiltDeg) ctx.rotate(((rotationDeg + swimTiltDeg) * Math.PI) / 180);
  ctx.scale((flipX ? -1 : 1) * breathX, breathY);
  ctx.drawImage(drawable, -box / 2, -box / 2, box, box);
  ctx.restore();
}

function getCurrentAnimatedFrame(entry: CachedCustomAsset, nowMs: number): HTMLCanvasElement | HTMLImageElement | null {
  if (entry.animatedFrames && entry.animatedFrames.length > 0 && entry.totalDurationMs) {
    let t = nowMs % entry.totalDurationMs;
    for (const f of entry.animatedFrames) {
      if (t < f.durationMs) return f.canvas;
      t -= f.durationMs;
    }
    return entry.animatedFrames[0].canvas;
  }
  return entry.loaded ? entry.img : null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function drawStarPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, spikes: number, outerR: number, innerR: number) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
}

function drawHeartPath(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  const s = size * 0.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.75);
  ctx.bezierCurveTo(cx - s * 1.4, cy - s * 0.1, cx - s * 0.85, cy - s * 1.05, cx, cy - s * 0.35);
  ctx.bezierCurveTo(cx + s * 0.85, cy - s * 1.05, cx + s * 1.4, cy - s * 0.1, cx, cy + s * 0.75);
  ctx.closePath();
}

function renderBorderEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number
) {
  const def = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === effectId);
  if (def?.assetPath) {
    const entry = loadAndDecodeAnimatedAsset(effectId, def.assetPath, 'png');
    const drawable = getCurrentAnimatedFrame(entry, nowMs);
    if (!drawable) return;
    ctx.save();
    ctx.globalAlpha = clamp(strengthNorm, 0, 1);
    ctx.drawImage(drawable, 0, 0, w, h);
    ctx.restore();
    return;
  }

  const t = nowMs / 1000;
  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);
  ctx.translate(ox, oy);
  const pad = Math.max(2, Math.min(w, h) * 0.025 * clamp(size, 0.3, 2.0));

  if (effectId === 'border-neon-frame') {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#00B4FF');
    grad.addColorStop(0.5, '#7C3AED');
    grad.addColorStop(1, '#22D3EE');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(1.5, pad * 0.55);
    ctx.shadowColor = '#00B4FF';
    ctx.shadowBlur = pad * 1.2;
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    ctx.shadowBlur = 0;
    ctx.lineWidth = Math.max(0.75, pad * 0.18);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.strokeRect(pad * 1.45, pad * 1.45, w - pad * 2.9, h - pad * 2.9);
  } else if (effectId === 'border-film-strip') {
    const barH = Math.max(4, h * 0.052 * clamp(size, 0.5, 1.8));
    ctx.fillStyle = '#0B0D12';
    ctx.fillRect(0, 0, w, barH);
    ctx.fillRect(0, h - barH, w, barH);
    const holeW = Math.max(2.5, barH * 0.55);
    const holeH = Math.max(2, barH * 0.48);
    const step = holeW * 1.8;
    const offset = (t * w * 0.021) % step;
    ctx.fillStyle = '#E2E8F0';
    for (let x = -step + offset; x < w + step; x += step) {
      ctx.fillRect(x, (barH - holeH) / 2, holeW, holeH);
      ctx.fillRect(x, h - barH + (barH - holeH) / 2, holeW, holeH);
    }
  } else if (effectId === 'border-broadcast-brackets') {
    const len = Math.max(24, Math.min(w, h) * 0.08 * clamp(size, 0.5, 1.8));
    const lw = Math.max(3, pad * 0.35);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = lw;
    ctx.lineCap = 'square';
    const corners: Array<[number, number, number, number]> = [
      [pad, pad, 1, 1],
      [w - pad, pad, -1, 1],
      [pad, h - pad, 1, -1],
      [w - pad, h - pad, -1, -1],
    ];
    for (const [cx, cy, dx, dy] of corners) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * len, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * len);
      ctx.stroke();
    }
    // Live tally dot
    const pulse = 0.55 + 0.45 * Math.sin(t * 4);
    ctx.fillStyle = `rgba(239, 68, 68, ${pulse})`;
    ctx.beginPath();
    ctx.arc(pad + lw * 2.5, pad + lw * 2.5, lw * 1.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (effectId === 'border-vignette-frame') {
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * (0.28 / clamp(size, 0.5, 1.6)),
      w / 2,
      h / 2,
      Math.max(w, h) * 0.65
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(4,8,18,0.88)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (effectId === 'border-gradient-ribbon') {
    const angle = t * 0.8;
    const x1 = w / 2 + Math.cos(angle) * w * 0.5;
    const y1 = h / 2 + Math.sin(angle) * h * 0.5;
    const x2 = w / 2 - Math.cos(angle) * w * 0.5;
    const y2 = h / 2 - Math.sin(angle) * h * 0.5;
    const grad = ctx.createLinearGradient(x1, y1, x2, y2);
    grad.addColorStop(0, '#F43F5E');
    grad.addColorStop(0.33, '#F59E0B');
    grad.addColorStop(0.66, '#10B981');
    grad.addColorStop(1, '#3B82F6');
    ctx.strokeStyle = grad;
    ctx.lineWidth = Math.max(6, pad * 0.85);
    ctx.strokeRect(pad * 0.5, pad * 0.5, w - pad, h - pad);
  }
  ctx.restore();
}

function renderOverlayEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number
) {
  const t = nowMs / 1000;
  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);
  ctx.translate(ox, oy);

  if (effectId === 'overlay-studio-bokeh') {
    const colors = ['rgba(56,189,248,0.28)', 'rgba(167,139,250,0.24)', 'rgba(251,191,36,0.22)'];
    for (let i = 0; i < 14; i++) {
      const px = ((Math.sin(i * 1.9 + t * (0.18 + (i % 3) * 0.05)) * 0.45 + 0.5) * w);
      const py = ((Math.cos(i * 2.3 + t * (0.14 + (i % 4) * 0.04)) * 0.45 + 0.5) * h);
      const r = (Math.min(w, h) * (0.04 + (i % 4) * 0.02)) * size;
      ctx.fillStyle = colors[i % colors.length];
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (effectId === 'overlay-sparkle-dust') {
    for (let i = 0; i < 18; i++) {
      const px = ((i * 137.5) % 100) / 100 * w;
      const py = (((i * 73.1 + t * 18) % 100) / 100) * h;
      const twinkle = 0.25 + 0.75 * Math.abs(Math.sin(t * 2.5 + i));
      const r = Math.max(3, Math.min(w, h) * 0.014 * size * twinkle);
      ctx.fillStyle = `rgba(255, 250, 210, ${twinkle})`;
      drawStarPath(ctx, px, py, 4, r, r * 0.3);
      ctx.fill();
    }
  } else if (effectId === 'overlay-rec-viewfinder') {
    const pad = Math.min(w, h) * 0.05;
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.0025);
    // Rule-of-thirds subtle lines
    ctx.beginPath();
    ctx.moveTo(w / 3, pad); ctx.lineTo(w / 3, h - pad);
    ctx.moveTo((2 * w) / 3, pad); ctx.lineTo((2 * w) / 3, h - pad);
    ctx.moveTo(pad, h / 3); ctx.lineTo(w - pad, h / 3);
    ctx.moveTo(pad, (2 * h) / 3); ctx.lineTo(w - pad, (2 * h) / 3);
    ctx.stroke();
    // Center crosshair
    const cr = Math.min(w, h) * 0.03 * size;
    ctx.beginPath();
    ctx.moveTo(w / 2 - cr, h / 2); ctx.lineTo(w / 2 + cr, h / 2);
    ctx.moveTo(w / 2, h / 2 - cr); ctx.lineTo(w / 2, h / 2 + cr);
    ctx.stroke();
    // REC pill
    const pillH = Math.max(18, h * 0.036 * size);
    const pillW = pillH * 2.6;
    ctx.fillStyle = 'rgba(15,23,42,0.72)';
    ctx.fillRect(pad, pad, pillW, pillH);
    if (Math.sin(t * 4) > -0.2) {
      ctx.fillStyle = '#EF4444';
      ctx.beginPath();
      ctx.arc(pad + pillH * 0.45, pad + pillH * 0.5, pillH * 0.22, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${Math.round(pillH * 0.52)}px "Segoe UI", Arial, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.fillText('REC', pad + pillH * 0.85, pad + pillH * 0.52);
  } else if (effectId === 'overlay-raindrops') {
    ctx.strokeStyle = 'rgba(186, 230, 253, 0.55)';
    ctx.lineWidth = Math.max(1.5, Math.min(w, h) * 0.0022 * size);
    ctx.lineCap = 'round';
    for (let i = 0; i < 36; i++) {
      const seedX = ((i * 89.3) % 100) / 100;
      const speed = 0.55 + (i % 5) * 0.12;
      const prog = ((t * speed + i * 0.17) % 1);
      const x = (seedX - prog * 0.12 + 0.1) * w;
      const y = prog * (h + 80) - 40;
      const len = Math.min(w, h) * 0.06 * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - len * 0.25, y + len);
      ctx.stroke();
    }
  } else if (effectId === 'overlay-confetti') {
    const palette = ['#F43F5E', '#38BDF8', '#FBBF24', '#34D399', '#A78BFA'];
    for (let i = 0; i < 28; i++) {
      const prog = ((t * (0.25 + (i % 4) * 0.06) + i * 0.13) % 1);
      const x = (((i * 53.7) % 100) / 100) * w + Math.sin(t * 2 + i) * w * 0.025;
      const y = prog * (h + 40) - 20;
      const s = Math.max(5, Math.min(w, h) * 0.014 * size);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(t * 2.2 + i);
      ctx.fillStyle = palette[i % palette.length];
      ctx.fillRect(-s / 2, -s * 0.35, s, s * 0.7);
      ctx.restore();
    }
  }
  ctx.restore();
}

function renderFilterEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  strengthNorm: number
) {
  const s = clamp(strengthNorm, 0, 1);
  if (s <= 0.01) return;

  if (effectId === 'filter-warm-sunset') {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = s * 0.75;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#FB923C');
    g.addColorStop(1, '#F43F5E');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (effectId === 'filter-cool-cinema') {
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.globalAlpha = s * 0.75;
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#0284C7');
    g.addColorStop(1, '#1E1B4B');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  } else if (effectId === 'filter-noir-bw' || effectId === 'filter-vintage-sepia' || effectId === 'filter-vibrant-pop') {
    // Capture physical canvas and redraw with GPU-accelerated ctx.filter
    const pw = ctx.canvas.width;
    const ph = ctx.canvas.height;
    if (pw <= 0 || ph <= 0) return;
    const temp = getOffscreen('temp', pw, ph);
    const tctx = temp.getContext('2d');
    if (!tctx) return;
    tctx.clearRect(0, 0, pw, ph);
    tctx.drawImage(ctx.canvas, 0, 0);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (effectId === 'filter-noir-bw') {
      ctx.filter = `grayscale(${Math.round(s * 100)}%) contrast(${Math.round(100 + s * 25)}%)`;
    } else if (effectId === 'filter-vintage-sepia') {
      ctx.filter = `sepia(${Math.round(s * 95)}%) contrast(${Math.round(100 + s * 10)}%) brightness(${Math.round(100 - s * 5)}%)`;
    } else {
      ctx.filter = `saturate(${Math.round(100 + s * 95)}%) contrast(${Math.round(100 + s * 18)}%)`;
    }
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(temp, 0, 0);
    ctx.restore();
  }
}

function renderDistortionEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  nowMs: number,
  strengthNorm: number
) {
  const pw = ctx.canvas.width;
  const ph = ctx.canvas.height;
  if (pw <= 0 || ph <= 0) return;
  const s = clamp(strengthNorm, 0.05, 1);

  const temp = getOffscreen('temp', pw, ph);
  const tctx = temp.getContext('2d');
  if (!tctx) return;
  tctx.clearRect(0, 0, pw, ph);
  tctx.drawImage(ctx.canvas, 0, 0);

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  if (effectId === 'distort-pixelate') {
    const blockPx = Math.max(4, Math.round(s * Math.max(pw, ph) * 0.035));
    const sw = Math.max(2, Math.floor(pw / blockPx));
    const sh = Math.max(2, Math.floor(ph / blockPx));
    const pix = getOffscreen('pixel', sw, sh);
    const pctx = pix.getContext('2d');
    if (pctx) {
      pctx.imageSmoothingEnabled = true;
      pctx.clearRect(0, 0, sw, sh);
      pctx.drawImage(temp, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, pw, ph);
      ctx.drawImage(pix, 0, 0, sw, sh, 0, 0, pw, ph);
    }
  } else if (effectId === 'distort-mirror-h') {
    const halfW = Math.floor(pw / 2);
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(temp, 0, 0, halfW, ph, 0, 0, halfW, ph);
    ctx.save();
    ctx.translate(pw, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(temp, 0, 0, halfW, ph, 0, 0, halfW, ph);
    ctx.restore();
  } else if (effectId === 'distort-kaleidoscope') {
    const hw = Math.floor(pw / 2);
    const hh = Math.floor(ph / 2);
    ctx.clearRect(0, 0, pw, ph);
    // Top-left
    ctx.drawImage(temp, 0, 0, hw, hh, 0, 0, hw, hh);
    // Top-right (mirror X)
    ctx.save();
    ctx.translate(pw, 0); ctx.scale(-1, 1);
    ctx.drawImage(temp, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
    // Bottom-left (mirror Y)
    ctx.save();
    ctx.translate(0, ph); ctx.scale(1, -1);
    ctx.drawImage(temp, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
    // Bottom-right (mirror XY)
    ctx.save();
    ctx.translate(pw, ph); ctx.scale(-1, -1);
    ctx.drawImage(temp, 0, 0, hw, hh, 0, 0, hw, hh);
    ctx.restore();
  } else if (effectId === 'distort-wave-ripple') {
    const strips = 36;
    const stripH = ph / strips;
    const amp = pw * 0.025 * s;
    const t = nowMs / 1000;
    ctx.fillStyle = '#0B0D12';
    ctx.fillRect(0, 0, pw, ph);
    for (let i = 0; i < strips; i++) {
      const sy = i * stripH;
      const dx = Math.sin(t * 4.5 + i * 0.45) * amp;
      ctx.drawImage(temp, 0, sy, pw, stripH + 1, dx, sy, pw, stripH + 1);
    }
  } else if (effectId === 'distort-rgb-split') {
    const shift = Math.max(2, Math.round(pw * 0.014 * s));
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(temp, 0, 0);
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = 0.38 * s;
    ctx.drawImage(temp, shift, 0);
    ctx.drawImage(temp, -shift, 0);
  }

  ctx.restore();
}

function renderEmojiEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number
) {
  const t = nowMs / 1000;
  const cx = w / 2 + ox;
  const cy = h / 2 + oy;
  const r = Math.min(w, h) * 0.14 * clamp(size, 0.2, 2.5);

  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);
  ctx.translate(cx, cy);
  const bob = Math.sin(t * 2.5) * r * 0.06;
  ctx.translate(0, bob);

  if (effectId === 'emoji-thumbs-up') {
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FDE047';
    // Stylized thumb + fist
    ctx.beginPath();
    ctx.roundRect(-r * 0.42, -r * 0.15, r * 0.85, r * 0.6, r * 0.16);
    ctx.fill();
    ctx.beginPath();
    ctx.roundRect(-r * 0.1, -r * 0.58, r * 0.32, r * 0.52, r * 0.14);
    ctx.fill();
  } else if (effectId === 'emoji-fire') {
    ctx.fillStyle = '#F97316';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.95);
    ctx.bezierCurveTo(r * 0.85, -r * 0.2, r * 0.8, r * 0.85, 0, r * 0.9);
    ctx.bezierCurveTo(-r * 0.8, r * 0.85, -r * 0.85, -r * 0.2, 0, -r * 0.95);
    ctx.fill();
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.35);
    ctx.bezierCurveTo(r * 0.45, r * 0.05, r * 0.4, r * 0.7, 0, r * 0.75);
    ctx.bezierCurveTo(-r * 0.4, r * 0.7, -r * 0.45, r * 0.05, 0, -r * 0.35);
    ctx.fill();
  } else if (effectId === 'emoji-heart') {
    ctx.shadowColor = '#F43F5E';
    ctx.shadowBlur = r * 0.35;
    ctx.fillStyle = '#F43F5E';
    drawHeartPath(ctx, 0, 0, r * 1.45);
    ctx.fill();
  } else if (effectId === 'emoji-star') {
    ctx.shadowColor = '#FBBF24';
    ctx.shadowBlur = r * 0.3;
    ctx.fillStyle = '#FACC15';
    drawStarPath(ctx, 0, 0, 5, r * 0.95, r * 0.44);
    ctx.fill();
  } else if (effectId === 'emoji-100') {
    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.roundRect(-r * 0.95, -r * 0.58, r * 1.9, r * 1.16, r * 0.24);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `900 ${Math.round(r * 0.82)}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('100', 0, r * 0.04);
  } else if (effectId === 'emoji-spark') {
    ctx.fillStyle = '#FACC15';
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -r * 0.95);
    ctx.lineTo(-r * 0.48, r * 0.08);
    ctx.lineTo(0, r * 0.08);
    ctx.lineTo(-r * 0.18, r * 0.95);
    ctx.lineTo(r * 0.52, -r * 0.1);
    ctx.lineTo(r * 0.02, -r * 0.1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function renderGifEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number
) {
  const t = nowMs / 1000;
  const cx = w / 2 + ox;
  const cy = h / 2 + oy;
  const r = Math.min(w, h) * 0.16 * clamp(size, 0.2, 2.5);

  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);

  if (effectId === 'gif-live-pulse') {
    const phase = (t * 0.9) % 1;
    ctx.strokeStyle = `rgba(239, 68, 68, ${1 - phase})`;
    ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath();
    ctx.arc(cx, cy, r * (0.35 + phase * 0.95), 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.32, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `800 ${Math.round(r * 0.24)}px "Segoe UI", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('LIVE', cx, cy + 1);
  } else if (effectId === 'gif-equalizer') {
    const bars = 5;
    const bw = r * 0.24;
    const gap = r * 0.1;
    const totalW = bars * bw + (bars - 1) * gap;
    const startX = cx - totalW / 2;
    const colors = ['#00B4FF', '#22D3EE', '#6366F1', '#22D3EE', '#00B4FF'];
    for (let i = 0; i < bars; i++) {
      const bh = r * (0.28 + 0.72 * Math.abs(Math.sin(t * 5.2 + i * 0.9)));
      ctx.fillStyle = colors[i];
      ctx.beginPath();
      ctx.roundRect(startX + i * (bw + gap), cy + r * 0.5 - bh, bw, bh, bw * 0.35);
      ctx.fill();
    }
  } else if (effectId === 'gif-starburst') {
    ctx.translate(cx, cy);
    ctx.rotate(t * 1.4);
    ctx.fillStyle = '#FBBF24';
    drawStarPath(ctx, 0, 0, 8, r * 0.95, r * 0.45);
    ctx.fill();
    ctx.fillStyle = '#FEF08A';
    drawStarPath(ctx, 0, 0, 8, r * 0.55, r * 0.24);
    ctx.fill();
  } else if (effectId === 'gif-floating-hearts') {
    for (let i = 0; i < 4; i++) {
      const p = ((t * 0.65 + i * 0.25) % 1);
      const hx = cx + Math.sin(t * 3 + i * 1.7) * r * 0.45;
      const hy = cy + r * 0.6 - p * r * 1.5;
      ctx.save();
      ctx.globalAlpha = clamp(strengthNorm, 0, 1) * (1 - p);
      ctx.fillStyle = i % 2 === 0 ? '#FB7185' : '#F43F5E';
      drawHeartPath(ctx, hx, hy, r * (0.45 + 0.15 * (i % 2)));
      ctx.fill();
      ctx.restore();
    }
  } else if (effectId === 'gif-countdown-ring') {
    const prog = (t * 0.5) % 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = Math.max(3, r * 0.12);
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#38BDF8';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.72, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

function renderCustomEffect(
  ctx: CanvasRenderingContext2D,
  custom: CustomMagicEffect,
  w: number,
  h: number,
  nowMs: number,
  strengthNorm: number,
  size: number,
  ox: number,
  oy: number
) {
  const cx = w / 2 + ox;
  const cy = h / 2 + oy;
  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);

  if (custom.kind === 'badge') {
    const label = custom.badgeText || custom.name || 'EFFECT';
    const fontSize = Math.round(Math.min(w, h) * 0.055 * clamp(size, 0.3, 2.5));
    ctx.font = `700 ${fontSize}px "Segoe UI", Arial, sans-serif`;
    const tw = ctx.measureText(label).width;
    const padX = fontSize * 0.7;
    const padY = fontSize * 0.38;
    const bw = tw + padX * 2;
    const bh = fontSize + padY * 2;
    ctx.fillStyle = custom.badgeColor || '#00B4FF';
    ctx.beginPath();
    ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, bh * 0.35);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, cy + 1);
  } else {
    const entry = getOrLoadCustomAsset(custom);
    const drawable = entry ? getCurrentAnimatedFrame(entry, nowMs) : null;
    if (drawable) {
      const natW = (drawable as any).naturalWidth || drawable.width || 256;
      const natH = (drawable as any).naturalHeight || drawable.height || 256;
      const targetMax = Math.min(w, h) * 0.32 * clamp(size, 0.15, 2.5);
      const scale = targetMax / Math.max(natW, natH, 1);
      const dw = natW * scale;
      const dh = natH * scale;
      ctx.drawImage(drawable, cx - dw / 2, cy - dh / 2, dw, dh);
    }
  }

  ctx.restore();
}

function createSyntheticPreviewFace(w: number, h: number): SceneTrackedFace {
  const fw = Math.min(w, h) * 0.56;
  const fh = fw * 1.15;
  const cx = w * 0.5;
  const cy = h * 0.52;
  const eyeSpan = fw * 0.44;
  return {
    cx,
    cy,
    eyeSpan,
    faceWidth: fw,
    faceHeight: fh,
    roll: 0,
    yaw: 0,
    leftEye: { x: cx - eyeSpan * 0.5, y: cy - fh * 0.04 },
    rightEye: { x: cx + eyeSpan * 0.5, y: cy - fh * 0.04 },
    noseTip: { x: cx, y: cy + fh * 0.1 },
    forehead: { x: cx, y: cy - fh * 0.42 },
    chin: { x: cx, y: cy + fh * 0.48 },
    mouthCenter: { x: cx, y: cy + fh * 0.27 },
    leftCheek: { x: cx - fw * 0.42, y: cy + fh * 0.08 },
    rightCheek: { x: cx + fw * 0.42, y: cy + fh * 0.08 },
  };
}

export function computeEyeMappedTransform(
  leftEye: { x: number; y: number },
  rightEye: { x: number; y: number },
  size = 1.0
): { eyeMidX: number; eyeMidY: number; eyeDist: number; angle: number; drawSize: number } {
  // Always orient left-to-right on screen so mirrored (flipX) cameras do not rotate 180 degrees
  const pLeft = leftEye.x <= rightEye.x ? leftEye : rightEye;
  const pRight = leftEye.x <= rightEye.x ? rightEye : leftEye;
  const eyeMidX = (pLeft.x + pRight.x) * 0.5;
  const eyeMidY = (pLeft.y + pRight.y) * 0.5;
  const dx = pRight.x - pLeft.x;
  const dy = pRight.y - pLeft.y;
  const eyeDist = Math.max(8, Math.hypot(dx, dy));
  const angle = Math.atan2(dy, dx);
  // 1000x1000 source PNG has eye centres at (380, 500) and (620, 500) => 240px apart
  const scale = (eyeDist / 240) * clamp(size, 0.2, 2.5);
  return {
    eyeMidX,
    eyeMidY,
    eyeDist,
    angle,
    drawSize: 1000 * scale,
  };
}

function renderSingleFaceAccessoryOrMask(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  face: SceneTrackedFace,
  nowMs: number,
  strengthNorm: number,
  size: number
) {
  const t = nowMs / 1000;
  const fw = face.faceWidth * clamp(size, 0.2, 2.5);
  const fh = face.faceHeight * clamp(size, 0.2, 2.5);
  const eyeSpan = (face.eyeSpan || face.faceWidth * 0.44) * clamp(size, 0.2, 2.5);
  const yawScaleX = clamp(1 - Math.abs(face.yaw) * 0.42, 0.45, 1.0);
  const yawShiftX = face.yaw * fw * 0.07;

  const assetDef = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === effectId);
  if (assetDef?.assetPath) {
    const entry = loadAndDecodeAnimatedAsset(effectId, assetDef.assetPath, 'png');
    const drawable = getCurrentAnimatedFrame(entry, nowMs);
    if (!drawable) return;

    const { eyeMidX, eyeMidY, angle, drawSize } = computeEyeMappedTransform(face.leftEye, face.rightEye, size);

    if (effectId === 'faceacc-flying-star') {
      // Orbit 5 stars above the head in an ellipse aligned to the face tilt
      const starCount = 5;
      const rx = fw * 0.48;
      const ry = fh * 0.12;
      const baseStarSize = fw * 0.22;

      ctx.save();
      ctx.globalAlpha = clamp(strengthNorm, 0, 1);
      ctx.translate(eyeMidX, eyeMidY);
      ctx.rotate(angle);
      ctx.translate(0, -fh * 0.56);

      const stars: Array<{ x: number; y: number; scale: number; spin: number; depth: number }> = [];
      for (let i = 0; i < starCount; i++) {
        const theta = t * 2.1 + (i * Math.PI * 2) / starCount;
        const depth = Math.sin(theta);
        stars.push({
          x: Math.cos(theta) * rx,
          y: depth * ry,
          scale: 0.72 + 0.36 * ((depth + 1) * 0.5),
          spin: Math.sin(t * 2.6 + i) * 0.28,
          depth,
        });
      }
      stars.sort((a, b) => a.depth - b.depth);
      for (const s of stars) {
        const sz = baseStarSize * s.scale;
        ctx.save();
        ctx.translate(s.x, s.y);
        ctx.rotate(s.spin);
        ctx.drawImage(drawable, -sz * 0.5, -sz * 0.5, sz, sz);
        ctx.restore();
      }
      ctx.restore();
      return;
    }

    // Kitty & Mouse Mask: shift slightly downward so nose/whiskers/mouth sit lower on the mouth rather than riding above it
    const yOffset =
      effectId === 'facemask-kitty' || effectId === 'faceacc-mouse-mask'
        ? drawSize * 0.045
        : 0;

    ctx.save();
    ctx.globalAlpha = clamp(strengthNorm, 0, 1);
    ctx.translate(eyeMidX, eyeMidY);
    ctx.rotate(angle);
    ctx.scale(yawScaleX, 1);
    ctx.drawImage(drawable, -drawSize * 0.5, -drawSize * 0.5 + yOffset, drawSize, drawSize);
    ctx.restore();
    return;
  }

  ctx.save();
  ctx.globalAlpha = clamp(strengthNorm, 0, 1);
  ctx.translate(face.cx + yawShiftX, face.cy);
  ctx.rotate(face.roll);
  ctx.scale(yawScaleX, 1);

  if (effectId === 'faceacc-aviator-glasses') {
    // Fit frame width to faceWidth & center each lens directly on left/right eye
    const halfSpan = eyeSpan * 0.5;
    const lensW = Math.min(fw * 0.41, eyeSpan * 0.88);
    const lensH = lensW * 0.82;
    const templeX = fw * 0.48;
    const metalColor = '#D4AF37';
    const metalHighlight = '#FEF08A';

    // Soft drop shadow on face
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = Math.max(4, fw * 0.045);
    ctx.shadowOffsetY = Math.max(2, fw * 0.02);

    // Temple arms extending to temples
    ctx.strokeStyle = metalColor;
    ctx.lineWidth = Math.max(1.5, fw * 0.015);
    ctx.lineCap = 'round';
    for (const dir of [-1, 1]) {
      const outerLensX = dir * (halfSpan + lensW * 0.48);
      ctx.beginPath();
      ctx.moveTo(outerLensX, -lensH * 0.26);
      ctx.lineTo(dir * templeX, -lensH * 0.3);
      ctx.stroke();
    }

    // Classic teardrop aviator lenses centered at +/- halfSpan
    for (const dir of [-1, 1]) {
      const lx = dir * halfSpan;
      const topY = -lensH * 0.44;
      const botY = lensH * 0.56;
      const wHalf = lensW * 0.5;

      const traceTeardrop = () => {
        ctx.beginPath();
        // Top brow curve
        ctx.moveTo(lx - wHalf * 0.82, topY + lensH * 0.14);
        ctx.bezierCurveTo(
          lx - wHalf * 0.35, topY - lensH * 0.04,
          lx + wHalf * 0.35, topY - lensH * 0.04,
          lx + wHalf * 0.82, topY + lensH * 0.14
        );
        // Outer cheek drop (wider on outer side)
        const outerSign = dir;
        ctx.bezierCurveTo(
          lx + outerSign * wHalf * 1.12, topY + lensH * 0.42,
          lx + outerSign * wHalf * 0.96, botY + lensH * 0.05,
          lx + outerSign * wHalf * 0.18, botY
        );
        // Inner nose-side curve
        ctx.bezierCurveTo(
          lx - outerSign * wHalf * 0.52, botY - lensH * 0.04,
          lx - outerSign * wHalf * 0.95, topY + lensH * 0.48,
          lx - wHalf * 0.82, topY + lensH * 0.14
        );
        ctx.closePath();
      };

      // Lens dark green/smoke gradient
      const lensGrad = ctx.createLinearGradient(lx, topY, lx, botY);
      lensGrad.addColorStop(0, 'rgba(15, 28, 24, 0.92)');
      lensGrad.addColorStop(0.55, 'rgba(24, 42, 38, 0.84)');
      lensGrad.addColorStop(1, 'rgba(30, 58, 52, 0.72)');
      traceTeardrop();
      ctx.fillStyle = lensGrad;
      ctx.fill();

      // Specular reflection inside lens
      ctx.save();
      traceTeardrop();
      ctx.clip();
      ctx.shadowColor = 'transparent';
      const reflGrad = ctx.createLinearGradient(lx - wHalf, topY, lx + wHalf * 0.4, botY);
      reflGrad.addColorStop(0, 'rgba(255,255,255,0.34)');
      reflGrad.addColorStop(0.45, 'rgba(255,255,255,0.08)');
      reflGrad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = reflGrad;
      ctx.beginPath();
      ctx.moveTo(lx - wHalf * 0.9, topY);
      ctx.lineTo(lx - wHalf * 0.15, topY);
      ctx.lineTo(lx - wHalf * 0.55, botY);
      ctx.lineTo(lx - wHalf * 1.1, botY);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Thin metallic rim
      traceTeardrop();
      ctx.strokeStyle = metalColor;
      ctx.lineWidth = Math.max(1.5, fw * 0.015);
      ctx.stroke();
    }

    // Double brow bar & nose bridge
    ctx.shadowColor = 'transparent';
    const innerGap = Math.max(2, halfSpan - lensW * 0.42);
    ctx.strokeStyle = metalColor;
    ctx.lineWidth = Math.max(1.5, fw * 0.016);
    ctx.beginPath();
    // Top sweat bar
    ctx.moveTo(-halfSpan * 0.75, -lensH * 0.43);
    ctx.quadraticCurveTo(0, -lensH * 0.48, halfSpan * 0.75, -lensH * 0.43);
    // Lower nose bridge
    ctx.moveTo(-innerGap, -lensH * 0.18);
    ctx.quadraticCurveTo(0, -lensH * 0.25, innerGap, -lensH * 0.18);
    ctx.stroke();

    // Subtle metallic highlight on brow bar
    ctx.strokeStyle = metalHighlight;
    ctx.lineWidth = Math.max(0.8, fw * 0.006);
    ctx.beginPath();
    ctx.moveTo(-halfSpan * 0.5, -lensH * 0.44);
    ctx.quadraticCurveTo(0, -lensH * 0.49, halfSpan * 0.5, -lensH * 0.44);
    ctx.stroke();
  } else if (effectId === 'faceacc-royal-crown') {
    const cyTop = -fh * 0.54;
    const cw = fw * 0.76;
    const ch = fw * 0.4;
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = Math.max(4, fw * 0.04);
    ctx.shadowOffsetY = Math.max(2, fw * 0.02);

    // Velvet inner cap
    ctx.fillStyle = '#7F1D1D';
    ctx.beginPath();
    ctx.ellipse(0, cyTop - ch * 0.28, cw * 0.42, ch * 0.35, 0, Math.PI, Math.PI * 2);
    ctx.fill();

    const grad = ctx.createLinearGradient(-cw * 0.5, cyTop - ch, cw * 0.5, cyTop);
    grad.addColorStop(0, '#D97706');
    grad.addColorStop(0.35, '#FEF08A');
    grad.addColorStop(0.65, '#FACC15');
    grad.addColorStop(1, '#B45309');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#92400E';
    ctx.lineWidth = Math.max(1.5, fw * 0.016);

    ctx.beginPath();
    ctx.moveTo(-cw * 0.5, cyTop);
    ctx.lineTo(-cw * 0.56, cyTop - ch * 0.8);
    ctx.lineTo(-cw * 0.24, cyTop - ch * 0.4);
    ctx.lineTo(0, cyTop - ch);
    ctx.lineTo(cw * 0.24, cyTop - ch * 0.4);
    ctx.lineTo(cw * 0.56, cyTop - ch * 0.8);
    ctx.lineTo(cw * 0.5, cyTop);
    ctx.quadraticCurveTo(0, cyTop + ch * 0.14, -cw * 0.5, cyTop);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Tip pearls & faceted gems
    ctx.shadowColor = 'transparent';
    for (const [px, py] of [[-cw * 0.56, cyTop - ch * 0.8], [0, cyTop - ch], [cw * 0.56, cyTop - ch * 0.8]]) {
      ctx.fillStyle = '#FEF9C3';
      ctx.beginPath();
      ctx.arc(px, py, fw * 0.032, 0, Math.PI * 2);
      ctx.fill();
    }
    const gems: Array<[number, number, string]> = [
      [0, cyTop - ch * 0.28, '#EF4444'],
      [-cw * 0.28, cyTop - ch * 0.18, '#3B82F6'],
      [cw * 0.28, cyTop - ch * 0.18, '#10B981'],
    ];
    for (const [gx, gy, col] of gems) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(gx, gy, fw * 0.042, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath();
      ctx.arc(gx - fw * 0.012, gy - fw * 0.012, fw * 0.014, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (effectId === 'faceacc-cat-ears') {
    const earY = -fh * 0.44;
    const earW = fw * 0.3;
    const earH = fw * 0.34;
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = Math.max(4, fw * 0.035);
    for (const dir of [-1, 1]) {
      const ex = dir * fw * 0.34;
      const furGrad = ctx.createLinearGradient(ex, earY - earH, ex, earY + earH * 0.3);
      furGrad.addColorStop(0, '#0F172A');
      furGrad.addColorStop(1, '#334155');
      ctx.fillStyle = furGrad;
      ctx.beginPath();
      ctx.moveTo(ex - dir * earW * 0.45, earY + earH * 0.2);
      ctx.quadraticCurveTo(ex - dir * earW * 0.1, earY - earH * 0.6, ex + dir * earW * 0.28, earY - earH);
      ctx.quadraticCurveTo(ex + dir * earW * 0.52, earY - earH * 0.3, ex + dir * earW * 0.55, earY + earH * 0.35);
      ctx.closePath();
      ctx.fill();

      const innerGrad = ctx.createLinearGradient(ex, earY - earH * 0.6, ex, earY + earH * 0.2);
      innerGrad.addColorStop(0, '#FB7185');
      innerGrad.addColorStop(1, '#FECDD3');
      ctx.fillStyle = innerGrad;
      ctx.beginPath();
      ctx.moveTo(ex - dir * earW * 0.2, earY + earH * 0.14);
      ctx.lineTo(ex + dir * earW * 0.2, earY - earH * 0.65);
      ctx.lineTo(ex + dir * earW * 0.34, earY + earH * 0.22);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = Math.max(1.5, fw * 0.014);
    for (const dir of [-1, 1]) {
      for (let wIdx = -1; wIdx <= 1; wIdx++) {
        ctx.beginPath();
        ctx.moveTo(dir * fw * 0.24, fh * 0.16 + wIdx * fw * 0.045);
        ctx.quadraticCurveTo(dir * fw * 0.38, fh * 0.14 + wIdx * fw * 0.055, dir * fw * 0.54, fh * 0.15 + wIdx * fw * 0.075);
        ctx.stroke();
      }
    }
  } else if (effectId === 'faceacc-studio-headphones') {
    const bandR = fw * 0.58;
    ctx.shadowColor = 'rgba(0,0,0,0.42)';
    ctx.shadowBlur = Math.max(4, fw * 0.04);
    // Outer metal band
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = Math.max(4, fw * 0.065);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -fh * 0.04, bandR, Math.PI * 1.07, Math.PI * 1.93);
    ctx.stroke();
    // Padded cushion arc
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = Math.max(3, fw * 0.045);
    ctx.beginPath();
    ctx.arc(0, -fh * 0.04, bandR - fw * 0.015, Math.PI * 1.22, Math.PI * 1.78);
    ctx.stroke();

    for (const dir of [-1, 1]) {
      const cxCup = dir * fw * 0.56;
      const cyCup = fh * 0.02;
      const cupGrad = ctx.createLinearGradient(cxCup - fw * 0.1, cyCup - fw * 0.18, cxCup + fw * 0.1, cyCup + fw * 0.18);
      cupGrad.addColorStop(0, '#334155');
      cupGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = cupGrad;
      ctx.strokeStyle = '#00B4FF';
      ctx.lineWidth = Math.max(1.5, fw * 0.02);
      ctx.beginPath();
      ctx.roundRect(cxCup - fw * 0.095, cyCup - fw * 0.19, fw * 0.19, fw * 0.38, fw * 0.085);
      ctx.fill();
      ctx.stroke();
    }
  } else if (effectId === 'faceacc-party-hat') {
    const baseY = -fh * 0.52;
    const hatW = fw * 0.46;
    const hatH = fw * 0.6;
    ctx.shadowColor = 'rgba(0,0,0,0.35)';
    ctx.shadowBlur = Math.max(4, fw * 0.035);
    const hatGrad = ctx.createLinearGradient(-hatW * 0.5, baseY, hatW * 0.5, baseY - hatH);
    hatGrad.addColorStop(0, '#DB2777');
    hatGrad.addColorStop(0.5, '#F472B6');
    hatGrad.addColorStop(1, '#BE185D');
    ctx.fillStyle = hatGrad;
    ctx.beginPath();
    ctx.moveTo(-hatW * 0.5, baseY);
    ctx.lineTo(0, baseY - hatH);
    ctx.lineTo(hatW * 0.5, baseY);
    ctx.quadraticCurveTo(0, baseY + hatW * 0.12, -hatW * 0.5, baseY);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = Math.max(2, fw * 0.032);
    ctx.beginPath();
    ctx.moveTo(-hatW * 0.28, baseY - hatH * 0.42);
    ctx.lineTo(hatW * 0.34, baseY - hatH * 0.18);
    ctx.stroke();

    ctx.fillStyle = '#38BDF8';
    ctx.beginPath();
    ctx.arc(0, baseY - hatH, fw * 0.08, 0, Math.PI * 2);
    ctx.fill();
  } else if (effectId === 'facemask-cyber-visor') {
    const vw = fw * 0.9;
    const vh = fw * 0.28;
    const grad = ctx.createLinearGradient(-vw * 0.5, 0, vw * 0.5, 0);
    grad.addColorStop(0, 'rgba(0, 180, 255, 0.82)');
    grad.addColorStop(0.5, 'rgba(139, 92, 246, 0.82)');
    grad.addColorStop(1, 'rgba(236, 72, 153, 0.82)');
    ctx.fillStyle = grad;
    ctx.strokeStyle = '#E0F2FE';
    ctx.lineWidth = Math.max(1.5, fw * 0.018);
    ctx.shadowColor = '#00B4FF';
    ctx.shadowBlur = fw * 0.08;
    ctx.beginPath();
    ctx.moveTo(-vw * 0.5, -vh * 0.36);
    ctx.lineTo(vw * 0.5, -vh * 0.36);
    ctx.lineTo(vw * 0.43, vh * 0.45);
    ctx.lineTo(vw * 0.1, vh * 0.25);
    ctx.lineTo(0, vh * 0.42);
    ctx.lineTo(-vw * 0.1, vh * 0.25);
    ctx.lineTo(-vw * 0.43, vh * 0.45);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    const scanX = -vw * 0.4 + ((t * 0.9) % 1) * vw * 0.8;
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1.5, fw * 0.014);
    ctx.beginPath();
    ctx.moveTo(scanX, -vh * 0.28);
    ctx.lineTo(scanX - vh * 0.2, vh * 0.32);
    ctx.stroke();
  } else if (effectId === 'facemask-fox-mask') {
    const mw = fw * 0.9;
    const mh = fh * 0.44;
    ctx.shadowColor = 'rgba(0,0,0,0.4)';
    ctx.shadowBlur = Math.max(4, fw * 0.04);
    const foxGrad = ctx.createLinearGradient(0, -mh * 0.8, 0, mh * 0.5);
    foxGrad.addColorStop(0, '#F97316');
    foxGrad.addColorStop(1, '#C2410C');
    ctx.fillStyle = foxGrad;
    ctx.beginPath();
    ctx.moveTo(-mw * 0.5, -mh * 0.35);
    ctx.lineTo(-mw * 0.36, -mh * 0.88);
    ctx.lineTo(-mw * 0.12, -mh * 0.38);
    ctx.lineTo(0, -mh * 0.25);
    ctx.lineTo(mw * 0.12, -mh * 0.38);
    ctx.lineTo(mw * 0.36, -mh * 0.88);
    ctx.lineTo(mw * 0.5, -mh * 0.35);
    ctx.lineTo(mw * 0.34, mh * 0.32);
    ctx.lineTo(0, mh * 0.58);
    ctx.lineTo(-mw * 0.34, mh * 0.32);
    ctx.closePath();
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#FFF7ED';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(dir * mw * 0.24, mh * 0.15, mw * 0.16, mh * 0.18, dir * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#0F172A';
    ctx.beginPath();
    ctx.arc(0, mh * 0.46, fw * 0.055, 0, Math.PI * 2);
    ctx.fill();
  } else if (effectId === 'facemask-masquerade') {
    const mw = fw * 0.88;
    const mh = fw * 0.34;
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = Math.max(4, fw * 0.04);
    const maskGrad = ctx.createLinearGradient(-mw * 0.5, 0, mw * 0.5, 0);
    maskGrad.addColorStop(0, '#312E81');
    maskGrad.addColorStop(0.5, '#1E1B4B');
    maskGrad.addColorStop(1, '#312E81');
    ctx.fillStyle = maskGrad;
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = Math.max(1.5, fw * 0.022);

    ctx.beginPath();
    ctx.moveTo(-mw * 0.5, -mh * 0.15);
    ctx.bezierCurveTo(-mw * 0.35, -mh * 0.78, -mw * 0.08, -mh * 0.45, 0, -mh * 0.2);
    ctx.bezierCurveTo(mw * 0.08, -mh * 0.45, mw * 0.35, -mh * 0.78, mw * 0.5, -mh * 0.15);
    ctx.bezierCurveTo(mw * 0.42, mh * 0.58, mw * 0.1, mh * 0.45, 0, mh * 0.15);
    ctx.bezierCurveTo(-mw * 0.1, mh * 0.45, -mw * 0.42, mh * 0.58, -mw * 0.5, -mh * 0.15);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.shadowColor = 'transparent';
    ctx.globalCompositeOperation = 'destination-out';
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(dir * eyeSpan * 0.5, 0, mw * 0.14, mh * 0.24, dir * -0.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  } else if (effectId === 'facemask-neon-skull') {
    ctx.strokeStyle = '#22D3EE';
    ctx.lineWidth = Math.max(2, fw * 0.026);
    ctx.shadowColor = '#22D3EE';
    ctx.shadowBlur = fw * 0.07;

    for (const dir of [-1, 1]) {
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.arc(dir * eyeSpan * 0.5, 0, fw * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, fh * 0.08);
    ctx.lineTo(-fw * 0.06, fh * 0.2);
    ctx.lineTo(fw * 0.06, fh * 0.2);
    ctx.closePath();
    ctx.stroke();
    const mouthY = fh * 0.31;
    const mouthW = fw * 0.36;
    ctx.beginPath();
    ctx.moveTo(-mouthW * 0.5, mouthY);
    ctx.lineTo(mouthW * 0.5, mouthY);
    for (let i = -2; i <= 2; i++) {
      ctx.moveTo(i * (mouthW / 5), mouthY - fh * 0.05);
      ctx.lineTo(i * (mouthW / 5), mouthY + fh * 0.05);
    }
    ctx.stroke();
  } else if (effectId === 'facemask-sparkle-blush') {
    for (const dir of [-1, 1]) {
      const bx = dir * fw * 0.28;
      const by = fh * 0.14;
      const grad = ctx.createRadialGradient(bx, by, 0, bx, by, fw * 0.17);
      grad.addColorStop(0, 'rgba(244, 63, 94, 0.58)');
      grad.addColorStop(1, 'rgba(244, 63, 94, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(bx, by, fw * 0.17, 0, Math.PI * 2);
      ctx.fill();

      const pulse = 0.7 + 0.3 * Math.sin(t * 4 + dir);
      ctx.fillStyle = '#FEF08A';
      drawStarPath(ctx, bx + dir * fw * 0.04, by - fw * 0.04, 4, fw * 0.05 * pulse, fw * 0.016 * pulse);
      ctx.fill();
    }
  }

  ctx.restore();
}

export function renderSingleMagicEffect(
  ctx: CanvasRenderingContext2D,
  effectId: string,
  customEffects: CustomMagicEffect[],
  nowMs: number,
  w: number,
  h: number,
  opts?: { size?: number; x?: number; y?: number; strength?: number; rotation?: number; flipX?: boolean; trackedFaces?: SceneTrackedFace[] }
) {
  const size = opts?.size ?? 1.0;
  const ox = (opts?.x ?? 0) * w;
  const oy = (opts?.y ?? 0) * h;
  const strengthNorm = clamp((opts?.strength ?? 85) / 100, 0, 1);

  if (effectId.startsWith('animal-')) {
    renderAnimalEffect(ctx, effectId, w, h, nowMs, strengthNorm, size, ox, oy, opts?.rotation || 0, Boolean(opts?.flipX));
  } else if (effectId.startsWith('emoji-noto-')) {
    const def = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === effectId);
    if (def?.assetPath) {
      const entry = loadAndDecodeAnimatedAsset(effectId, def.assetPath, 'webp');
      const drawable = getCurrentAnimatedFrame(entry, nowMs);
      if (drawable) {
        const box = getAnimalEffectBoxSize(size, w, h);
        const cx = w / 2 + ox;
        const cy = h / 2 + oy;
        ctx.save();
        ctx.globalAlpha = clamp(strengthNorm, 0, 1);
        ctx.translate(cx, cy);
        if (opts?.rotation) ctx.rotate((opts.rotation * Math.PI) / 180);
        if (opts?.flipX) ctx.scale(-1, 1);
        ctx.drawImage(drawable, -box / 2, -box / 2, box, box);
        ctx.restore();
      }
    }
  } else if (
    effectId.startsWith('school-') ||
    effectId.startsWith('food-') ||
    effectId.startsWith('object-') ||
    effectId.startsWith('sport-')
  ) {
    const def = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === effectId);
    if (def?.assetPath) {
      const entry = loadAndDecodeAnimatedAsset(effectId, def.assetPath, 'png');
      const drawable = getCurrentAnimatedFrame(entry, nowMs);
      if (drawable) {
        const { width: dw, height: dh } = getEffectDisplayDimensions(effectId, size, w, h);
        const cx = w / 2 + ox;
        const cy = h / 2 + oy;
        ctx.save();
        ctx.globalAlpha = clamp(strengthNorm, 0, 1);
        ctx.translate(cx, cy);
        if (opts?.rotation) ctx.rotate((opts.rotation * Math.PI) / 180);
        if (opts?.flipX) ctx.scale(-1, 1);
        ctx.drawImage(drawable, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
    }
  } else if (effectId.startsWith('noto-')) {
    const svgPath = resolveNotoSvgPath(effectId);
    if (svgPath) {
      const entry = loadAndDecodeAnimatedAsset(effectId, svgPath, 'png');
      const drawable = getCurrentAnimatedFrame(entry, nowMs);
      if (drawable) {
        const { width: dw, height: dh } = getEffectDisplayDimensions(effectId, size, w, h);
        const cx = w / 2 + ox;
        const cy = h / 2 + oy;
        ctx.save();
        ctx.globalAlpha = clamp(strengthNorm, 0, 1);
        ctx.translate(cx, cy);
        if (opts?.rotation) ctx.rotate((opts.rotation * Math.PI) / 180);
        if (opts?.flipX) ctx.scale(-1, 1);
        ctx.drawImage(drawable, -dw / 2, -dh / 2, dw, dh);
        ctx.restore();
      }
    }
  } else if (effectId.startsWith('border-')) {
    renderBorderEffect(ctx, effectId, w, h, nowMs, strengthNorm, size, ox, oy);
  } else if (effectId.startsWith('overlay-')) {
    renderOverlayEffect(ctx, effectId, w, h, nowMs, strengthNorm, size, ox, oy);
  } else if (effectId.startsWith('filter-')) {
    renderFilterEffect(ctx, effectId, w, h, strengthNorm);
  } else if (effectId.startsWith('distort-')) {
    renderDistortionEffect(ctx, effectId, nowMs, strengthNorm);
  } else if (effectId.startsWith('emoji-')) {
    renderEmojiEffect(ctx, effectId, w, h, nowMs, strengthNorm, size, ox, oy);
  } else if (effectId.startsWith('gif-')) {
    renderGifEffect(ctx, effectId, w, h, nowMs, strengthNorm, size, ox, oy);
  } else if (effectId.startsWith('faceacc-') || effectId.startsWith('facemask-')) {
    const faces = opts?.trackedFaces !== undefined
      ? opts.trackedFaces
      : [createSyntheticPreviewFace(w, h)];
    for (const face of faces) {
      renderSingleFaceAccessoryOrMask(ctx, effectId, face, nowMs, strengthNorm, size);
    }
  } else {
    const custom = customEffects.find((c) => c.id === effectId);
    if (custom) {
      renderCustomEffect(ctx, custom, w, h, nowMs, strengthNorm, size, ox, oy);
    }
  }
}

export function renderMagicEffects(
  ctx: CanvasRenderingContext2D,
  selectedEffects: SelectedMagicEffect[] | undefined,
  customEffects: CustomMagicEffect[],
  nowMs: number,
  w = 1920,
  h = 1080,
  trackedFaces: SceneTrackedFace[] = []
) {
  if (!selectedEffects || selectedEffects.length === 0) return;
  // Borders render above camera/screen, followed by Blackboard (so letters/stickers sit on it), then other stickers
  const borders = selectedEffects.filter((e) => e.enabled && e.effectId.startsWith('border-'));
  const blackboards = selectedEffects.filter((e) => e.enabled && e.effectId === 'school-blackboard');
  const others = selectedEffects.filter(
    (e) => e.enabled && !e.effectId.startsWith('border-') && e.effectId !== 'school-blackboard'
  );
  for (const eff of [...borders, ...blackboards, ...others]) {
    renderSingleMagicEffect(ctx, eff.effectId, customEffects, nowMs, w, h, {
      size: eff.size,
      x: eff.x,
      y: eff.y,
      strength: eff.strength,
      rotation: eff.rotation,
      flipX: eff.flipX,
      trackedFaces,
    });
  }
}
