import { getClipDurationUs, getTrackAudioRole, type EditorProject, type EndScreenConfig, type TimelineTrack } from './schema';
import type { TimeUs } from './time';

export const DEFAULT_END_SCREEN_DURATION_US: TimeUs = 4_000_000;
export const DEFAULT_END_SCREEN_FADE_IN_US: TimeUs = 500_000;
export const MIN_END_SCREEN_DURATION_US: TimeUs = 1_000_000;
export const MAX_END_SCREEN_DURATION_US: TimeUs = 15_000_000;

export function createDefaultEndScreen(overrides?: Partial<EndScreenConfig>): EndScreenConfig {
  return {
    enabled: false,
    durationUs: DEFAULT_END_SCREEN_DURATION_US,
    fadeInUs: DEFAULT_END_SCREEN_FADE_IN_US,
    bgColor: '#0F172A',
    heading: '',
    subtext: '',
    textColor: '#FFFFFF',
    ...overrides,
  };
}

/**
 * Identifies background music tracks using audioRole ('music'), falling back to
 * legacy rule (syncLocked === false, e.g. track-a2) for old projects.
 * Music tracks continue under the end screen and fade out cleanly without pushing its start later.
 */
export function isMusicTrack(track: TimelineTrack): boolean {
  return track.kind === 'audio' && getTrackAudioRole(track) === 'music';
}

/**
 * Computes the end of the main content (video, image, and sync-locked voiceover/audio clips).
 * Longer background music tracks NEVER push the end screen later.
 */
export function computeContentEndUs(project: EditorProject): TimeUs {
  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  let maxEnd = 0;
  for (const c of project.clips) {
    const track = trackMap.get(c.trackId);
    if (track && isMusicTrack(track)) continue;
    const endUs = c.timelineStartUs + getClipDurationUs(c);
    if (endUs > maxEnd) maxEnd = endUs;
  }
  return maxEnd;
}

/**
 * Returns the full project duration in integer µs (including the end screen when enabled).
 */
export function getProjectTotalDurationUs(project: EditorProject): TimeUs {
  const contentEndUs = computeContentEndUs(project);
  if (project.endScreen?.enabled && project.endScreen.durationUs > 0) {
    return contentEndUs + Math.trunc(project.endScreen.durationUs);
  }
  let allMax = contentEndUs;
  for (const c of project.clips) {
    const endUs = c.timelineStartUs + getClipDurationUs(c);
    if (endUs > allMax) allMax = endUs;
  }
  return allMax;
}

/**
 * Smooth gain multiplier (1.0 -> 0.0) for music continuing under the end screen in preview.
 */
export function computeEndScreenMusicGainMultiplier(
  track: TimelineTrack,
  endScreenStartUs: TimeUs | null,
  endScreenEndUs: TimeUs | null,
  timeUs: TimeUs
): number {
  if (!isMusicTrack(track) || endScreenStartUs === null || endScreenEndUs === null) return 1.0;
  if (timeUs <= endScreenStartUs) return 1.0;
  if (timeUs >= endScreenEndUs) return 0.0;
  const span = endScreenEndUs - endScreenStartUs;
  if (span <= 0) return 0.0;
  return Math.max(0, Math.min(1, 1 - (timeUs - endScreenStartUs) / span));
}

export interface MissingEndScreenAsset {
  role: 'background' | 'logo';
  filePath: string;
}

/**
 * Returns any configured end-screen image files that are missing on disk.
 * Export must refuse to run silently if any configured image is missing.
 */
export function findMissingEndScreenAssets(
  config: EndScreenConfig | undefined,
  fileExists: (filePath: string) => boolean
): MissingEndScreenAsset[] {
  if (!config?.enabled) return [];
  const missing: MissingEndScreenAsset[] = [];
  if (config.bgImagePath && !fileExists(config.bgImagePath)) {
    missing.push({ role: 'background', filePath: config.bgImagePath });
  }
  if (config.logoPath && !fileExists(config.logoPath)) {
    missing.push({ role: 'logo', filePath: config.logoPath });
  }
  return missing;
}

/**
 * Word-wraps English or Hindi (UTF-8) text by code-point count so lines never overflow frame bounds.
 */
export function wrapEndScreenTextLines(text: string, maxCharsPerLine: number): string[] {
  const clean = (text || '').trim();
  if (!clean) return [];
  const maxChars = Math.max(8, Math.trunc(maxCharsPerLine));
  const outLines: string[] = [];

  for (const para of clean.split(/\r?\n/)) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let cur = '';
    for (const word of words) {
      const candidate = cur ? `${cur} ${word}` : word;
      if ([...candidate].length <= maxChars) {
        cur = candidate;
      } else {
        if (cur) outLines.push(cur);
        // Hard-break a single extra-long word if needed
        if ([...word].length > maxChars) {
          const chars = [...word];
          for (let i = 0; i < chars.length; i += maxChars) {
            outLines.push(chars.slice(i, i + maxChars).join(''));
          }
          cur = '';
        } else {
          cur = word;
        }
      }
    }
    if (cur) outLines.push(cur);
  }
  return outLines;
}

export interface EndScreenLayout {
  stageW: number;
  stageH: number;
  isVertical: boolean;
  maxTextWidthPx: number;
  logoMaxW: number;
  logoMaxH: number;
  logoCenterY: number;
  headingLines: string[];
  headingFontSizePx: number;
  headingTopY: number;
  subtextLines: string[];
  subtextFontSizePx: number;
  subtextTopY: number;
}

/**
 * Shared centered layout for End Screen preview and ASS export across 16:9, 9:16, and 1:1.
 * Keeps long English and Hindi text wrapped cleanly inside frame safe margins.
 */
export function computeEndScreenLayout(
  config: EndScreenConfig,
  stageW: number,
  stageH: number
): EndScreenLayout {
  const isVertical = stageH > stageW;
  const minDim = Math.min(stageW, stageH);
  const safeMarginRatio = isVertical ? 0.1 : 0.08;
  const maxTextWidthPx = Math.round(stageW * (1 - safeMarginRatio * 2));

  const headingFontSizePx = Math.max(18, Math.round(minDim * (isVertical ? 0.068 : 0.062)));
  const subtextFontSizePx = Math.max(13, Math.round(minDim * (isVertical ? 0.042 : 0.036)));

  // Conservative char budget for mixed English/Devanagari (Nirmala UI glyphs are slightly wider than Latin)
  const headingMaxChars = Math.max(10, Math.floor(maxTextWidthPx / (headingFontSizePx * 0.62)));
  const subtextMaxChars = Math.max(14, Math.floor(maxTextWidthPx / (subtextFontSizePx * 0.56)));

  const headingLines = wrapEndScreenTextLines(config.heading ?? '', headingMaxChars);
  const subtextLines = wrapEndScreenTextLines(config.subtext ?? '', subtextMaxChars);

  const hasLogo = Boolean(config.logoPath);
  const logoMaxW = Math.round(minDim * (isVertical ? 0.28 : 0.22));
  const logoMaxH = Math.round(minDim * (isVertical ? 0.28 : 0.22));

  const gapPx = Math.round(minDim * 0.03);
  const headingH = headingLines.length * Math.round(headingFontSizePx * 1.25);
  const subtextH = subtextLines.length * Math.round(subtextFontSizePx * 1.3);
  const totalBlockH =
    (hasLogo ? logoMaxH + (headingH || subtextH ? gapPx : 0) : 0) +
    headingH +
    (headingH && subtextH ? Math.round(gapPx * 0.6) : 0) +
    subtextH;

  let cursorY = Math.max(Math.round(stageH * 0.08), Math.round((stageH - totalBlockH) / 2));
  const logoCenterY = cursorY + Math.round(logoMaxH / 2);
  if (hasLogo) cursorY += logoMaxH + (headingH || subtextH ? gapPx : 0);

  const headingTopY = cursorY;
  cursorY += headingH + (headingH && subtextH ? Math.round(gapPx * 0.6) : 0);
  const subtextTopY = cursorY;

  return {
    stageW,
    stageH,
    isVertical,
    maxTextWidthPx,
    logoMaxW,
    logoMaxH,
    logoCenterY,
    headingLines,
    headingFontSizePx,
    headingTopY,
    subtextLines,
    subtextFontSizePx,
    subtextTopY,
  };
}
