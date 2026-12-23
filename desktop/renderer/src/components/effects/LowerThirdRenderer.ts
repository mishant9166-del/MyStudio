import type { LowerThirdSource } from '../../../../../shared/types';

let cachedOffCanvas: HTMLCanvasElement | null = null;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const subProgress = (p: number, start: number, end: number) =>
  clamp01((p - start) / Math.max(0.0001, end - start));
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);

interface GlassFlareTheme {
  mainStops: Array<[number, string]>;
  wedgeStops: Array<[number, string]>;
  sweepStops: Array<[number, string]>;
  rightFacetStops: Array<[number, string]>;
  silverHStops: Array<[number, string]>;
  flareTint: string;
}

const GLASS_FLARE_THEMES: Record<'theme-cyan' | 'theme-orange', GlassFlareTheme> = {
  'theme-cyan': {
    mainStops: [
      [0, '#0072FF'],
      [0.24, '#00B4FF'],
      [0.50, '#00E5B8'],
      [0.74, '#2EE6C5'],
      [0.88, '#A7F3E5'],
      [1, 'rgba(225, 252, 248, 0.72)']
    ],
    wedgeStops: [
      [0, '#0052D4'],
      [0.55, '#0088FF'],
      [1, 'rgba(0, 180, 255, 0)']
    ],
    sweepStops: [
      [0, 'rgba(140, 245, 255, 0.34)'],
      [0.55, 'rgba(100, 235, 230, 0.14)'],
      [1, 'rgba(0, 210, 220, 0.02)']
    ],
    rightFacetStops: [
      [0, 'rgba(255,255,255,0)'],
      [0.45, 'rgba(200,255,245,0.14)'],
      [1, 'rgba(255,255,255,0.22)']
    ],
    silverHStops: [
      [0, 'rgba(195, 235, 235, 0.88)'],
      [0.28, 'rgba(235, 240, 244, 0.86)'],
      [0.85, 'rgba(220, 226, 232, 0.82)'],
      [1, 'rgba(205, 212, 220, 0.78)']
    ],
    flareTint: 'rgba(210, 245, 255, 0.28)'
  },
  'theme-orange': {
    mainStops: [
      [0, '#FFA200'],
      [0.20, '#FF4B0A'],
      [0.45, '#F50F45'],
      [0.72, '#FF6B4A'],
      [0.88, '#FFAD8D'],
      [1, 'rgba(255, 225, 215, 0.72)']
    ],
    wedgeStops: [
      [0, '#FFAA00'],
      [0.55, '#FF5500'],
      [1, 'rgba(255, 85, 0, 0)']
    ],
    sweepStops: [
      [0, 'rgba(255, 165, 200, 0.36)'],
      [0.55, 'rgba(255, 130, 175, 0.14)'],
      [1, 'rgba(255, 80, 110, 0.02)']
    ],
    rightFacetStops: [
      [0, 'rgba(255,255,255,0)'],
      [0.45, 'rgba(255,215,230,0.12)'],
      [1, 'rgba(255,255,255,0.20)']
    ],
    silverHStops: [
      [0, 'rgba(248, 215, 220, 0.86)'],
      [0.28, 'rgba(240, 243, 246, 0.86)'],
      [0.85, 'rgba(222, 228, 234, 0.82)'],
      [1, 'rgba(205, 212, 220, 0.78)']
    ],
    flareTint: 'rgba(255, 230, 220, 0.28)'
  }
};

export const drawLowerThird = (
  ctx: CanvasRenderingContext2D,
  source: LowerThirdSource,
  x: number,
  y: number,
  w: number,
  h: number,
  hideText: boolean = false,
  animProgress: number = 1
) => {
  ctx.save();
  const p = clamp01(animProgress);

  // ============================================================
  // THEME 1 & THEME 3 — MODERN CYAN & BROADCAST ORANGE
  // ============================================================

  if (source.theme === 'theme-cyan' || source.theme === 'theme-orange') {
    const theme = GLASS_FLARE_THEMES[source.theme];
    const REF_W = 960;
    const REF_H = 230;

    const sx = w / REF_W;
    const sy = h / REF_H;
    const s = Math.min(sx, sy);

    const X = (v: number) => x + v * sx;
    const Y = (v: number) => y + v * sy;

    const path = (points: Array<[number, number]>, c: CanvasRenderingContext2D = ctx) => {
      c.beginPath();
      points.forEach(([px, py], index) => {
        if (index === 0) c.moveTo(X(px), Y(py));
        else c.lineTo(X(px), Y(py));
      });
      c.closePath();
    };

    const fillPathWithGradient = (
      points: Array<[number, number]>,
      gradient: CanvasGradient,
      c: CanvasRenderingContext2D = ctx
    ) => {
      path(points, c);
      c.fillStyle = gradient;
      c.fill();
    };

    const drawGlassBackground = (c: CanvasRenderingContext2D) => {
      // 1. Main Top Panel
      const topPoints: Array<[number, number]> = [[82, 59], [898, 59], [864, 118], [46, 118]];
      c.save();
      c.globalAlpha = 0.92;
      const topGrad = c.createLinearGradient(X(46), Y(88), X(898), Y(88));
      theme.mainStops.forEach(([stop, color]) => topGrad.addColorStop(stop, color));
      fillPathWithGradient(topPoints, topGrad, c);
      c.restore();

      // 2. Left Diagonal Wedge + Subtle Pinstripes
      c.save();
      const leftWedge: Array<[number, number]> = [[82, 59], [206, 59], [168, 118], [46, 118]];
      const wedgeGrad = c.createLinearGradient(X(46), Y(68), X(206), Y(115));
      theme.wedgeStops.forEach(([stop, color]) => wedgeGrad.addColorStop(stop, color));
      fillPathWithGradient(leftWedge, wedgeGrad, c);

      path(leftWedge, c);
      c.clip();
      c.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      c.lineWidth = 3.5 * s;
      for (let ox = 20; ox <= 210; ox += 14) {
        c.beginPath();
        c.moveTo(X(ox + 44), Y(57));
        c.lineTo(X(ox + 4), Y(120));
        c.stroke();
      }
      c.restore();

      // 3. Sweeping Diagonal Glass Reflection (Top Half)
      c.save();
      const sweepPoints: Array<[number, number]> = [[82, 59], [835, 59], [455, 118], [46, 118]];
      const sweepGrad = c.createLinearGradient(X(260), Y(59), X(340), Y(118));
      theme.sweepStops.forEach(([stop, color]) => sweepGrad.addColorStop(stop, color));
      fillPathWithGradient(sweepPoints, sweepGrad, c);
      c.restore();

      // 4. Right Secondary Glass Facet
      c.save();
      const rightFacet: Array<[number, number]> = [[485, 59], [898, 59], [864, 118], [410, 118]];
      const rightGrad = c.createLinearGradient(X(410), Y(59), X(898), Y(118));
      theme.rightFacetStops.forEach(([stop, color]) => rightGrad.addColorStop(stop, color));
      fillPathWithGradient(rightFacet, rightGrad, c);
      c.restore();

      // 5. Crisp Top Edge Highlight
      c.save();
      const topRim: Array<[number, number]> = [[82, 59], [898, 59], [895, 64], [79, 64]];
      const rimGrad = c.createLinearGradient(X(0), Y(59), X(0), Y(65));
      rimGrad.addColorStop(0, 'rgba(255,255,255,0.48)');
      rimGrad.addColorStop(1, 'rgba(255,255,255,0)');
      fillPathWithGradient(topRim, rimGrad, c);
      c.restore();

      // 6. Frosted Translucent Silver Lower Panel
      const silverPoints: Array<[number, number]> = [[74, 118], [766, 118], [714, 164], [45, 164]];
      c.save();
      const silverHGrad = c.createLinearGradient(X(45), Y(141), X(766), Y(141));
      theme.silverHStops.forEach(([stop, color]) => silverHGrad.addColorStop(stop, color));
      fillPathWithGradient(silverPoints, silverHGrad, c);

      path(silverPoints, c);
      c.clip();
      const silverVGrad = c.createLinearGradient(X(0), Y(118), X(0), Y(164));
      silverVGrad.addColorStop(0, 'rgba(255,255,255,0.40)');
      silverVGrad.addColorStop(0.45, 'rgba(255,255,255,0.08)');
      silverVGrad.addColorStop(0.92, 'rgba(148,163,184,0.22)');
      silverVGrad.addColorStop(1, 'rgba(255,255,255,0.55)');
      c.fillStyle = silverVGrad;
      c.fillRect(X(42), Y(118), 728 * sx, 48 * sy);
      c.restore();
    };

    const isAnimating = p < 0.999;
    const bgT = isAnimating ? easeOutCubic(subProgress(p, 0.0, 0.72)) : 1;
    const bgAlpha = isAnimating ? subProgress(p, 0.0, 0.28) : 1;
    const titleT = isAnimating ? easeOutCubic(subProgress(p, 0.22, 0.85)) : 1;
    const titleAlpha = isAnimating ? subProgress(p, 0.20, 0.50) : 1;
    const subT = isAnimating ? easeOutCubic(subProgress(p, 0.30, 0.92)) : 1;
    const subAlpha = isAnimating ? subProgress(p, 0.28, 0.58) : 1;
    const flareT = isAnimating ? easeOutCubic(subProgress(p, 0.28, 1.0)) : 1;
    const flareAlpha = isAnimating ? subProgress(p, 0.22, 0.50) : 1;

    // Single-pass right-side fade (no outer halo, no vertical cut)
    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= bgAlpha;
      const wipeRight = X(24 + 905 * bgT);
      ctx.beginPath();
      ctx.moveTo(X(0), Y(0));
      ctx.lineTo(wipeRight + 44 * sx, Y(0));
      ctx.lineTo(wipeRight - 14 * sx, Y(REF_H));
      ctx.lineTo(X(0), Y(REF_H));
      ctx.closePath();
      ctx.clip();
      ctx.translate(-36 * sx * (1 - bgT), 0);
    }

    if (typeof document !== 'undefined') {
      const targetW = Math.ceil(w) || 1920;
      const targetH = Math.ceil(h) || 1080;
      if (!cachedOffCanvas) cachedOffCanvas = document.createElement('canvas');
      const offCanvas = cachedOffCanvas;
      if (offCanvas.width !== targetW || offCanvas.height !== targetH) {
        offCanvas.width = targetW;
        offCanvas.height = targetH;
      }
      const offCtx = offCanvas.getContext('2d');
      if (offCtx) {
        offCtx.setTransform(1, 0, 0, 1, 0, 0);
        offCtx.clearRect(0, 0, targetW, targetH);
        offCtx.translate(-x, -y);
        drawGlassBackground(offCtx);

        offCtx.save();
        offCtx.setTransform(1, 0, 0, 1, 0, 0);
        offCtx.globalCompositeOperation = 'destination-out';
        const fadeMask = offCtx.createLinearGradient(w * 0.62, 0, w * 0.94, 0);
        fadeMask.addColorStop(0, 'rgba(0,0,0,0)');
        fadeMask.addColorStop(1, 'rgba(0,0,0,1)');
        offCtx.fillStyle = fadeMask;
        offCtx.fillRect(0, 0, targetW, targetH);
        offCtx.restore();

        ctx.drawImage(offCanvas, x, y);
      } else {
        drawGlassBackground(ctx);
      }
    } else {
      drawGlassBackground(ctx);
    }
    ctx.restore();

    // Seam Highlight + 4-Point Star Flare at Y(118)
    const flareX = X(160 + (698 - 160) * flareT);
    const flareY = Y(118);

    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    if (isAnimating) ctx.globalAlpha *= flareAlpha;

    const seamLine = ctx.createLinearGradient(X(48), flareY, X(868), flareY);
    seamLine.addColorStop(0, 'rgba(255,255,255,0.28)');
    seamLine.addColorStop(0.65, 'rgba(255,255,255,0.65)');
    seamLine.addColorStop(0.79, 'rgba(255,255,255,0.95)');
    seamLine.addColorStop(0.88, 'rgba(255,255,255,0.25)');
    seamLine.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = seamLine;
    ctx.fillRect(X(48), flareY - 1 * s, 820 * sx, 2 * sy);

    const flareGrad = ctx.createRadialGradient(flareX, flareY, 0, flareX, flareY, 30 * s);
    flareGrad.addColorStop(0, 'rgba(255,255,255,1)');
    flareGrad.addColorStop(0.12, 'rgba(255,255,255,0.85)');
    flareGrad.addColorStop(0.35, theme.flareTint);
    flareGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = flareGrad;
    ctx.beginPath();
    ctx.arc(flareX, flareY, 30 * s, 0, Math.PI * 2);
    ctx.fill();

    const vSpike = ctx.createLinearGradient(flareX, Y(86), flareX, Y(150));
    vSpike.addColorStop(0, 'rgba(255,255,255,0)');
    vSpike.addColorStop(0.5, 'rgba(255,255,255,0.92)');
    vSpike.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = vSpike;
    ctx.fillRect(flareX - 1 * s, Y(86), 2 * sx, 64 * sy);

    // Bottom Silver Rim Soft Highlight (near X(292), Y(164))
    const botGlowX = X(292);
    const botGlowY = Y(164);
    const botRim = ctx.createLinearGradient(X(45), botGlowY, X(714), botGlowY);
    botRim.addColorStop(0, 'rgba(255,255,255,0.2)');
    botRim.addColorStop(0.37, 'rgba(255,255,255,0.92)');
    botRim.addColorStop(0.7, 'rgba(255,255,255,0.35)');
    botRim.addColorStop(1, 'rgba(255,255,255,0.1)');
    ctx.fillStyle = botRim;
    ctx.fillRect(X(45), botGlowY - 1 * s, 669 * sx, 2 * sy);

    const botFlare = ctx.createRadialGradient(botGlowX, botGlowY, 0, botGlowX, botGlowY, 23 * s);
    botFlare.addColorStop(0, 'rgba(255,255,255,0.85)');
    botFlare.addColorStop(0.35, 'rgba(255,255,255,0.22)');
    botFlare.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = botFlare;
    ctx.beginPath();
    ctx.arc(botGlowX, botGlowY, 23 * s, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Title & Subtitle
    if (!hideText) {
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= titleAlpha;
        ctx.translate(-26 * sx * (1 - titleT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';
      const titleText = source.title || 'Title';
      const maxTitleWidth = (832 - 92) * sx;
      let titleFontSize = Math.max(18, 39 * s);
      ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      const mTitle = ctx.measureText(titleText).width;
      if (mTitle > maxTitleWidth && mTitle > 0) {
        titleFontSize = Math.max(13, titleFontSize * (maxTitleWidth / mTitle));
        ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(titleText, X(92), Y(89));
      ctx.restore();

      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= subAlpha;
        ctx.translate(-18 * sx * (1 - subT), -8 * sy * (1 - subT));
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1e293b';
      const subText = source.subtitle || 'Subtitle';
      const maxSubWidth = (702 - 74) * sx;
      let subFontSize = Math.max(12, 22 * s);
      ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      const mSub = ctx.measureText(subText).width;
      if (mSub > maxSubWidth && mSub > 0) {
        subFontSize = Math.max(10, subFontSize * (maxSubWidth / mSub));
        ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(subText, X(74), Y(141));
      ctx.restore();
    }
  }

  // ============================================================
  // THEME 2 — MINIMAL DARK
  // ============================================================

  else if (source.theme === 'theme-dark' || source.theme === 'theme-indigo') {

    const REF_W = 960;
    const REF_H = 230;

    const sx = w / REF_W;
    const sy = h / REF_H;
    const s = Math.min(sx, sy);

    const X = (v: number) => x + v * sx;
    const Y = (v: number) => y + v * sy;

    const isAnimating = p < 0.999;
    const topT = isAnimating ? easeOutCubic(subProgress(p, 0.0, 0.72)) : 1;
    const topAlpha = isAnimating ? subProgress(p, 0.0, 0.28) : 1;
    const botT = isAnimating ? easeOutCubic(subProgress(p, 0.14, 0.84)) : 1;
    const botAlpha = isAnimating ? subProgress(p, 0.12, 0.42) : 1;
    const titleT = isAnimating ? easeOutCubic(subProgress(p, 0.24, 0.90)) : 1;
    const titleAlpha = isAnimating ? subProgress(p, 0.22, 0.54) : 1;
    const subT = isAnimating ? easeOutCubic(subProgress(p, 0.32, 0.96)) : 1;
    const subAlpha = isAnimating ? subProgress(p, 0.30, 0.62) : 1;

    const barLeft = X(42);
    const barWidth = 876 * sx;
    const topBarY = Y(59);
    const topBarH = 61 * sy;
    const botBarY = Y(120);
    const botBarH = 42 * sy;

    // 1. Top Dark Slate Panel
    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= topAlpha;
      ctx.beginPath();
      ctx.rect(barLeft, topBarY, barWidth * topT, topBarH);
      ctx.clip();
      ctx.translate(-28 * sx * (1 - topT), 0);
    }
    ctx.fillStyle = 'rgba(66, 77, 90, 0.90)';
    ctx.fillRect(barLeft, topBarY, barWidth, topBarH);
    ctx.restore();

    // 2. Bottom Light Gray Panel
    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= botAlpha;
      ctx.beginPath();
      ctx.rect(barLeft, botBarY, barWidth * botT, botBarH);
      ctx.clip();
      ctx.translate(-24 * sx * (1 - botT), 0);
    }
    ctx.fillStyle = 'rgba(235, 238, 240, 0.97)';
    ctx.fillRect(barLeft, botBarY, barWidth, botBarH);
    ctx.restore();

    // 3. Text
    if (!hideText) {
      // Title
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= titleAlpha;
        ctx.translate(-22 * sx * (1 - titleT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFFFFF';

      const titleText = source.title || 'Title';
      const maxTitleWidth = (892 - 68) * sx;
      let titleFontSize = Math.max(20, 48 * s);
      ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      const measuredTitleWidth = ctx.measureText(titleText).width;
      if (measuredTitleWidth > maxTitleWidth && measuredTitleWidth > 0) {
        titleFontSize = Math.max(14, titleFontSize * (maxTitleWidth / measuredTitleWidth));
        ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(titleText, X(68), Y(94));
      ctx.restore();

      // Subtitle
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= subAlpha;
        ctx.translate(-18 * sx * (1 - subT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#1e293b';

      const subText = source.subtitle || 'Subtitle';
      const maxSubWidth = (892 - 68) * sx;
      let subFontSize = Math.max(13, 26 * s);
      ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      const measuredSubWidth = ctx.measureText(subText).width;
      if (measuredSubWidth > maxSubWidth && measuredSubWidth > 0) {
        subFontSize = Math.max(10, subFontSize * (maxSubWidth / measuredSubWidth));
        ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(subText, X(68), Y(142));
      ctx.restore();
    }
  }

  // ============================================================
  // THEME 4 — WHITE PILL (FROSTED ROUNDED CAPSULE)
  // ============================================================

  else if (source.theme === 'theme-pill' || source.theme === 'theme-red') {
    const REF_W = 960;
    const REF_H = 230;

    const sx = w / REF_W;
    const sy = h / REF_H;
    const s = Math.min(sx, sy);

    const X = (v: number) => x + v * sx;
    const Y = (v: number) => y + v * sy;

    const isAnimating = p < 0.999;
    const pillT = isAnimating ? easeOutCubic(subProgress(p, 0.0, 0.75)) : 1;
    const pillAlpha = isAnimating ? subProgress(p, 0.0, 0.28) : 1;
    const titleT = isAnimating ? easeOutCubic(subProgress(p, 0.22, 0.88)) : 1;
    const titleAlpha = isAnimating ? subProgress(p, 0.20, 0.52) : 1;
    const subT = isAnimating ? easeOutCubic(subProgress(p, 0.30, 0.95)) : 1;
    const subAlpha = isAnimating ? subProgress(p, 0.28, 0.60) : 1;

    const pillLeft = X(42);
    const pillTop = Y(60);
    const pillFullW = 848 * sx;
    const pillH = 108 * sy;
    const pillR = pillH / 2;
    const minW = Math.min(pillFullW, pillH);
    const currW = isAnimating ? minW + (pillFullW - minW) * pillT : pillFullW;

    const tracePill = (px: number, py: number, pw: number, ph: number, pr: number) => {
      const r = Math.min(pr, pw / 2, ph / 2);
      ctx.beginPath();
      ctx.moveTo(px + r, py);
      ctx.lineTo(px + pw - r, py);
      ctx.arcTo(px + pw, py, px + pw, py + r, r);
      ctx.arcTo(px + pw, py + ph, px + pw - r, py + ph, r);
      ctx.lineTo(px + r, py + ph);
      ctx.arcTo(px, py + ph, px, py + ph - r, r);
      ctx.arcTo(px, py, px + r, py, r);
      ctx.closePath();
    };

    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= pillAlpha;
    }
    tracePill(pillLeft, pillTop, currW, pillH, pillR);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.91)';
    ctx.fill();

    if (!hideText) {
      ctx.clip();

      const textLeft = Math.max(X(102), pillLeft + pillR * 0.65);
      const textRight = Math.min(X(840), pillLeft + pillFullW - pillR * 0.65);
      const maxPillTextWidth = Math.max(80 * sx, textRight - textLeft);

      // Title
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= titleAlpha;
        ctx.translate(-22 * sx * (1 - titleT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#383838';
      const titleText = source.title || 'Title';
      let titleFontSize = Math.max(18, 40 * s);
      ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      const mTitle = ctx.measureText(titleText).width;
      if (mTitle > maxPillTextWidth && mTitle > 0) {
        titleFontSize = Math.max(13, titleFontSize * (maxPillTextWidth / mTitle));
        ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(titleText, textLeft, Y(96));
      ctx.restore();

      // Subtitle
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= subAlpha;
        ctx.translate(-18 * sx * (1 - subT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#3c3c3c';
      const subText = source.subtitle || 'Subtitle';
      let subFontSize = Math.max(12, 23 * s);
      ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      const mSub = ctx.measureText(subText).width;
      if (mSub > maxPillTextWidth && mSub > 0) {
        subFontSize = Math.max(10, subFontSize * (maxPillTextWidth / mSub));
        ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(subText, textLeft, Y(138));
      ctx.restore();
    }
    ctx.restore();
  }

  // ============================================================
  // THEME 5 — CLEAN GREEN (GREEN LEFT STRIPE + WHITE SLANTED BAR)
  // ============================================================

  else if (source.theme === 'theme-green') {
    const REF_W = 960;
    const REF_H = 230;

    const sx = w / REF_W;
    const sy = h / REF_H;
    const s = Math.min(sx, sy);

    const X = (v: number) => x + v * sx;
    const Y = (v: number) => y + v * sy;

    const isAnimating = p < 0.999;
    const barT = isAnimating ? easeOutCubic(subProgress(p, 0.0, 0.42)) : 1;
    const barAlpha = isAnimating ? subProgress(p, 0.0, 0.22) : 1;
    const bodyT = isAnimating ? easeOutCubic(subProgress(p, 0.12, 0.78)) : 1;
    const bodyAlpha = isAnimating ? subProgress(p, 0.10, 0.36) : 1;
    const titleT = isAnimating ? easeOutCubic(subProgress(p, 0.26, 0.88)) : 1;
    const titleAlpha = isAnimating ? subProgress(p, 0.24, 0.56) : 1;
    const subT = isAnimating ? easeOutCubic(subProgress(p, 0.34, 0.95)) : 1;
    const subAlpha = isAnimating ? subProgress(p, 0.32, 0.64) : 1;

    const barTop = Y(60);
    const barBottom = Y(166);
    const barH = barBottom - barTop;

    // 1. Bright Green Vertical Accent Bar
    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= barAlpha;
    }
    const currBarH = barH * barT;
    const currBarY = barTop + (barH - currBarH) / 2;
    ctx.fillStyle = '#2de036';
    ctx.fillRect(X(40), currBarY, 8 * sx, currBarH);
    ctx.restore();

    // 2. White Chamfered/Slanted Banner Body
    ctx.save();
    if (isAnimating) {
      ctx.globalAlpha *= bodyAlpha;
      const wipeRight = X(48 + (895 - 48) * bodyT);
      ctx.beginPath();
      ctx.moveTo(X(48), barTop);
      ctx.lineTo(wipeRight, barTop);
      ctx.lineTo(wipeRight - 60 * sx, barBottom);
      ctx.lineTo(X(48), barBottom);
      ctx.closePath();
      ctx.clip();
      ctx.translate(-24 * sx * (1 - bodyT), 0);
    }

    ctx.beginPath();
    ctx.moveTo(X(48), barTop);
    ctx.lineTo(X(888), barTop);
    ctx.lineTo(X(828), barBottom);
    ctx.lineTo(X(48), barBottom);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.fill();

    if (!hideText) {
      ctx.clip();

      // Title
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= titleAlpha;
        ctx.translate(-20 * sx * (1 - titleT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#3a3a3a';
      const titleText = source.title || 'Title';
      const maxTitleWidth = (856 - 66) * sx;
      let titleFontSize = Math.max(18, 41 * s);
      ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      const mTitle = ctx.measureText(titleText).width;
      if (mTitle > maxTitleWidth && mTitle > 0) {
        titleFontSize = Math.max(13, titleFontSize * (maxTitleWidth / mTitle));
        ctx.font = `700 ${titleFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(titleText, X(66), Y(95));
      ctx.restore();

      // Subtitle
      ctx.save();
      if (isAnimating) {
        ctx.globalAlpha *= subAlpha;
        ctx.translate(-16 * sx * (1 - subT), 0);
      }
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#3f3f3f';
      const subText = source.subtitle || 'Subtitle';
      const maxSubWidth = (816 - 66) * sx;
      let subFontSize = Math.max(12, 24 * s);
      ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      const mSub = ctx.measureText(subText).width;
      if (mSub > maxSubWidth && mSub > 0) {
        subFontSize = Math.max(10, subFontSize * (maxSubWidth / mSub));
        ctx.font = `400 ${subFontSize}px "Segoe UI", Arial, sans-serif`;
      }
      ctx.fillText(subText, X(66), Y(137));
      ctx.restore();
    }
    ctx.restore();
  }

  ctx.restore();
};
