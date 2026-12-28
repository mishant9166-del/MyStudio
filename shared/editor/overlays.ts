import type { EditorProject, TextOverlayItem, TextOverlayTemplate } from './schema';
import { computeEndScreenLayout, computeContentEndUs } from './endScreen';
import { escapeAssText, formatAssTimestamp, getCaptionStyleForFrame } from './subtitles';
import type { TimeUs } from './time';

/** Use Nirmala UI first in BOTH preview and export so Hindi Devanagari renders identically. */
export const OVERLAY_FONT_FAMILY = 'Nirmala UI';
export const OVERLAY_FONT_CSS_STACK = "'Nirmala UI', 'Noto Sans Devanagari', 'Segoe UI', sans-serif";

export interface OverlayFramePlacement {
  x: number;
  y: number;
  /** ASS Alignment (7=top-left, 8=top-center, 5=center, 1=bottom-left, 2=bottom-center) */
  assAlignment: 1 | 2 | 5 | 8;
  fontSizePx: number;
  subtitleFontSizePx: number;
  padX: number;
  padY: number;
  accentW: number;
  maxWidth: number;
  safeLeft: number;
  safeRight: number;
  safeTop: number;
  safeBottom: number;
  /** Animated start/end offset in pixels for slide-up */
  slideOffsetPx: number;
}

/**
 * Parses a CSS hex color (#RGB or #RRGGBB) into integer 0..255 RGB channels.
 */
export function parseHexColor(hex: string): { r: number; g: number; b: number } {
  const clean = (hex || '#FFFFFF').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return { r: 255, g: 255, b: 255 };
}

/**
 * Converts a CSS #RRGGBB color and opacity basis points (0..10000, 10000=opaque)
 * into an ASS `&HAABBGGRR` color string (where AA=00 is opaque and AA=FF is transparent).
 */
export function hexToAssColor(hex: string, opacityBp = 10000): string {
  const { r, g, b } = parseHexColor(hex);
  const clampedBp = Math.max(0, Math.min(10000, Math.round(opacityBp)));
  const alphaByte = Math.round(((10000 - clampedBp) / 10000) * 255);
  const h2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  return `&H${h2(alphaByte)}${h2(b)}${h2(g)}${h2(r)}`;
}

/**
 * Converts a CSS #RRGGBB color into ASS BGR-only `&HBBGGRR&` (used inside inline \1c tags).
 */
export function hexToAssBgrTag(hex: string): string {
  const { r, g, b } = parseHexColor(hex);
  const h2 = (n: number) => n.toString(16).toUpperCase().padStart(2, '0');
  return `&H${h2(b)}${h2(g)}${h2(r)}&`;
}

/** Creates a sensible default text overlay item for a template. */
export function createDefaultTextOverlay(params: {
  id: string;
  template: TextOverlayTemplate;
  timelineStartUs: TimeUs;
}): TextOverlayItem {
  const { id, template, timelineStartUs } = params;
  if (template === 'lower-third') {
    return {
      id,
      template,
      text: 'Speaker Name',
      subtitle: 'Role or Subtitle',
      timelineStartUs,
      durationUs: 4_000_000,
      position: 'bottom-left',
      fontSize: 42,
      textColor: '#FFFFFF',
      bgColor: '#0F172A',
      bgOpacityBp: 8800,
      accentColor: '#2563EB',
      animation: 'slide-up',
      animDurationUs: 350_000,
      locked: true,
    };
  }
  if (template === 'callout') {
    return {
      id,
      template,
      text: 'Important Note',
      timelineStartUs,
      durationUs: 3_000_000,
      position: 'top-center',
      fontSize: 38,
      textColor: '#FFFFFF',
      bgColor: '#1E293B',
      bgOpacityBp: 9000,
      accentColor: '#F59E0B',
      animation: 'fade',
      animDurationUs: 300_000,
      locked: true,
    };
  }
  return {
    id,
    template: 'title',
    text: 'Your Title Here',
    subtitle: 'Subtitle text',
    timelineStartUs,
    durationUs: 3_500_000,
    position: 'center',
    fontSize: 72,
    textColor: '#FFFFFF',
    bgColor: '#0F172A',
    bgOpacityBp: 7000,
    accentColor: '#2563EB',
    animation: 'fade',
    animDurationUs: 350_000,
    locked: true,
  };
}

/**
 * Shared safe-zone placement calculation used by BOTH preview canvas and ASS export.
 * On 9:16 vertical video, respects top 12%, bottom 22%, AND right 16% button rail.
 * When `captionsActive` is true, shifts bottom overlays upward so they never collide.
 */
export function computeOverlayPlacement(
  overlay: TextOverlayItem,
  frameWidth: number,
  frameHeight: number,
  captionsActive = false
): OverlayFramePlacement {
  const w = Math.max(16, Math.round(frameWidth));
  const h = Math.max(16, Math.round(frameHeight));
  const isVertical = h > w;

  const safeTop = isVertical ? Math.round(h * 0.12) : Math.round(h * 0.05);
  const safeBottom = isVertical ? Math.round(h * 0.22) : Math.round(h * 0.05);
  const safeLeft = isVertical ? Math.round(w * 0.06) : Math.round(w * 0.05);
  const safeRight = isVertical ? Math.round(w * 0.16) : Math.round(w * 0.05);

  const scale = isVertical ? w / 1080 : h / 1080;
  const fontSizePx = Math.max(16, Math.round(overlay.fontSize * scale));
  const subtitleFontSizePx = Math.max(12, Math.round(fontSizePx * 0.62));
  const padX = Math.max(8, Math.round(fontSizePx * 0.45));
  const padY = Math.max(6, Math.round(fontSizePx * 0.28));
  const accentW = Math.max(4, Math.round(fontSizePx * 0.14));
  const maxWidth = Math.max(64, w - safeLeft - safeRight);

  // Shift bottom overlays cleanly above active captions so they never overlap
  let captionLift = 0;
  if (captionsActive && (overlay.position === 'bottom-left' || overlay.position === 'bottom-center')) {
    const capStyle = getCaptionStyleForFrame(w, h);
    captionLift = Math.round(capStyle.fontSize * 2.6 + capStyle.boxPadding * 2);
  }

  let x = Math.round(safeLeft + maxWidth / 2);
  let y = Math.round(h / 2);
  let assAlignment: 1 | 2 | 5 | 8 = 5;

  if (overlay.position === 'custom') {
    const cxBp = Math.max(0, Math.min(10000, Math.round(overlay.customXbp ?? 5000)));
    const cyBp = Math.max(0, Math.min(10000, Math.round(overlay.customYbp ?? 5000)));
    x = Math.round((cxBp / 10000) * w);
    y = Math.round((cyBp / 10000) * h);
    assAlignment = 5;
  } else if (overlay.position === 'top-center') {
    x = Math.round(safeLeft + maxWidth / 2);
    y = safeTop + padY;
    assAlignment = 8;
  } else if (overlay.position === 'bottom-left') {
    x = safeLeft;
    y = Math.max(safeTop + fontSizePx, h - safeBottom - captionLift);
    assAlignment = 1;
  } else if (overlay.position === 'bottom-center') {
    x = Math.round(safeLeft + maxWidth / 2);
    y = Math.max(safeTop + fontSizePx, h - safeBottom - captionLift);
    assAlignment = 2;
  } else {
    // center
    x = Math.round(safeLeft + maxWidth / 2);
    y = Math.round(safeTop + (h - safeTop - safeBottom) / 2);
    assAlignment = 5;
  }

  return {
    x,
    y,
    assAlignment,
    fontSizePx,
    subtitleFontSizePx,
    padX,
    padY,
    accentW,
    maxWidth,
    safeLeft,
    safeRight,
    safeTop,
    safeBottom,
    slideOffsetPx: Math.max(12, Math.round(fontSizePx * 0.9)),
  };
}

/** Computes live animation opacity (0..1) and Y pixel offset for preview canvas parity. */
export function getOverlayAnimState(
  overlay: TextOverlayItem,
  playheadUs: TimeUs
): { opacity: number; offsetYRatio: number } {
  const rel = playheadUs - overlay.timelineStartUs;
  const dur = Math.max(1, overlay.durationUs);
  if (rel < 0 || rel >= dur) return { opacity: 0, offsetYRatio: 0 };

  if (overlay.animation === 'none' || overlay.animDurationUs <= 0) {
    return { opacity: 1, offsetYRatio: 0 };
  }

  const anim = Math.min(overlay.animDurationUs, Math.floor(dur / 2));
  if (anim <= 0) return { opacity: 1, offsetYRatio: 0 };

  let t = 1;
  if (rel < anim) t = rel / anim;
  else if (rel > dur - anim) t = (dur - rel) / anim;
  t = Math.max(0, Math.min(1, t));

  if (overlay.animation === 'slide-up') {
    // Ease out cubic
    const eased = 1 - Math.pow(1 - t, 3);
    return { opacity: eased, offsetYRatio: 1 - eased };
  }
  return { opacity: t, offsetYRatio: 0 };
}

/**
 * Generates UTF-8 ASS script for all project textOverlays (titles, lower thirds, callouts).
 * Completely independent of caption burn-in so titles ALWAYS export even when captions are OFF.
 * Uses Nirmala UI + libass/HarfBuzz so Hindi Devanagari renders identically to preview.
 */
export function buildGraphicsAssFromProject(
  project: EditorProject,
  width: number,
  height: number,
  options?: { captionsActive?: boolean }
): string {
  const overlays = project.textOverlays ?? [];
  const hasEndScreenText = Boolean(
    project.endScreen?.enabled &&
      ((project.endScreen.heading ?? '').trim() || (project.endScreen.subtext ?? '').trim())
  );
  if (overlays.length === 0 && !hasEndScreenText) return '';

  const w = Math.max(16, Math.round(width));
  const h = Math.max(16, Math.round(height));
  const captionsActive = Boolean(options?.captionsActive);

  const styleLines: string[] = [];
  const events: string[] = [];

  overlays.forEach((ov, idx) => {
    if (!ov.text.trim() && !(ov.subtitle ?? '').trim()) return;
    const p = computeOverlayPlacement(ov, w, h, captionsActive);
    const styleName = `OV_${idx}`;
    const primaryCol = hexToAssColor(ov.textColor, 10000);
    const bgCol = hexToAssColor(ov.bgColor, ov.bgOpacityBp);
    const borderStyle = ov.bgOpacityBp > 0 ? 3 : 1;
    const outline = ov.bgOpacityBp > 0 ? p.padY : 0;

    styleLines.push(
      `Style: ${styleName},${OVERLAY_FONT_FAMILY},${p.fontSizePx},${primaryCol},&H000000FF,${bgCol},${bgCol},-1,0,0,0,100,100,0,0,${borderStyle},${outline},0,${p.assAlignment},${p.safeLeft},${p.safeRight},${p.safeBottom},1`
    );

    const startUs = ov.timelineStartUs;
    const endUs = ov.timelineStartUs + ov.durationUs;
    const startTs = formatAssTimestamp(startUs);
    const endTs = formatAssTimestamp(Math.max(startUs + 10_000, endUs));
    const animMs = Math.min(
      Math.round(ov.animDurationUs / 1000),
      Math.floor(ov.durationUs / 2000)
    );

    let animTag = `\\pos(${p.x},${p.y})`;
    if (ov.animation === 'fade' && animMs > 0) {
      animTag += `\\fad(${animMs},${animMs})`;
    } else if (ov.animation === 'slide-up' && animMs > 0) {
      animTag = `\\move(${p.x},${p.y + p.slideOffsetPx},${p.x},${p.y},0,${animMs})\\fad(${animMs},${animMs})`;
    }

    const primaryText = escapeAssText(ov.text);
    let body = primaryText;
    if (ov.subtitle && ov.subtitle.trim()) {
      const subText = escapeAssText(ov.subtitle.trim());
      body += `\\N{\\fs${p.subtitleFontSizePx}\\b0}${subText}`;
    }

    // Accent bar prefix for lower thirds using exact BGR color match
    if (ov.template === 'lower-third') {
      const accentBgr = hexToAssBgrTag(ov.accentColor);
      body = `{\\1c${accentBgr}}▌{\\1c${hexToAssBgrTag(ov.textColor)}} ${body}`;
    }

    events.push(`Dialogue: 1,${startTs},${endTs},${styleName},,0,0,0,,{${animTag}}${body}`);
  });

  // Append End Screen wrapped English/Hindi heading & subtext (Layer 0, below any extended titles on Layer 1)
  if (project.endScreen?.enabled) {
    const es = project.endScreen;
    const esLayout = computeEndScreenLayout(es, w, h);
    const esStartUs = computeContentEndUs(project);
    const esEndUs = esStartUs + es.durationUs;
    const esStartTs = formatAssTimestamp(esStartUs);
    const esEndTs = formatAssTimestamp(Math.max(esStartUs + 10_000, esEndUs));
    const fadeInMs = Math.max(0, Math.round((es.fadeInUs ?? 0) / 1000));
    const fadeTag = fadeInMs > 0 ? `\\fad(${fadeInMs},0)` : '';
    const textCol = hexToAssColor(es.textColor || '#FFFFFF', 10000);
    const cx = Math.round(w / 2);

    if (esLayout.headingLines.length > 0) {
      styleLines.push(
        `Style: ES_HEAD,${OVERLAY_FONT_FAMILY},${esLayout.headingFontSizePx},${textCol},&H000000FF,&H80000000,&H80000000,-1,0,0,0,100,100,0,0,1,0,0,8,0,0,0,1`
      );
      const body = esLayout.headingLines.map((l) => escapeAssText(l)).join('\\N');
      events.push(`Dialogue: 0,${esStartTs},${esEndTs},ES_HEAD,,0,0,0,,{\\pos(${cx},${esLayout.headingTopY})${fadeTag}}${body}`);
    }
    if (esLayout.subtextLines.length > 0) {
      styleLines.push(
        `Style: ES_SUB,${OVERLAY_FONT_FAMILY},${esLayout.subtextFontSizePx},${textCol},&H000000FF,&H80000000,&H80000000,0,0,0,0,100,100,0,0,1,0,0,8,0,0,0,1`
      );
      const body = esLayout.subtextLines.map((l) => escapeAssText(l)).join('\\N');
      events.push(`Dialogue: 0,${esStartTs},${esEndTs},ES_SUB,,0,0,0,,{\\pos(${cx},${esLayout.subtextTopY})${fadeTag}}${body}`);
    }
  }

  if (events.length === 0) return '';

  return [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${w}`,
    `PlayResY: ${h}`,
    'ScaledBorderAndShadow: yes',
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    ...styleLines,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
    ...events,
    '',
  ].join('\n');
}
