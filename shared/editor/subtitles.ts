import { type EditorProject } from './schema';
import { US_PER_SECOND, type TimeUs } from './time';
import { buildCaptionCues, deriveVisibleWords, type CaptionCue } from './transcript';

/** Standard Windows Devanagari-capable font matching preview caption styling. */
export const DEFAULT_CAPTION_FONT = 'Nirmala UI';

function pad2(n: number): string {
  return String(Math.max(0, Math.trunc(n))).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.max(0, Math.trunc(n))).padStart(3, '0');
}

/** Formats exact integer microseconds as SRT timestamp HH:MM:SS,mmm */
export function formatSrtTimestamp(timeUs: TimeUs): string {
  const totalMs = Math.max(0, Math.round(timeUs / 1000));
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
}

/** Formats exact integer microseconds as WebVTT timestamp HH:MM:SS.mmm */
export function formatVttTimestamp(timeUs: TimeUs): string {
  return formatSrtTimestamp(timeUs).replace(',', '.');
}

/** Formats exact integer microseconds as ASS timestamp H:MM:SS.cc (centiseconds) */
export function formatAssTimestamp(timeUs: TimeUs): string {
  const totalCs = Math.max(0, Math.round(timeUs / 10_000));
  const cs = totalCs % 100;
  const totalSec = Math.floor(totalCs / 100);
  const s = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  const m = totalMin % 60;
  const h = Math.floor(totalMin / 60);
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

/** Escapes special ASS control characters and preserves explicit line breaks via \N. */
export function escapeAssText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\r?\n/g, '\\N');
}

/**
 * Escapes a Windows or POSIX file path for safe embedding inside FFmpeg's single-quoted
 * filter option: ass='<escaped>'. Handles spaces, drive colons, and apostrophes using
 * FFmpeg's two-level filtergraph + option parser escaping (`'\\\''` for literal `'`).
 */
export function escapeFfmpegFilterPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/:/g, '\\:')
    .replace(/'/g, "'\\\\\\''");
}

/** Builds UTF-8 SRT content from timeline caption cues. */
export function buildSrtFromCues(cues: CaptionCue[]): string {
  if (cues.length === 0) return '';
  return (
    cues
      .map((cue, idx) => {
        const start = formatSrtTimestamp(cue.startUs);
        const end = formatSrtTimestamp(Math.max(cue.startUs + 1_000, cue.endUs));
        return `${idx + 1}\n${start} --> ${end}\n${cue.text}`;
      })
      .join('\n\n') + '\n'
  );
}

/** Builds UTF-8 WebVTT content from timeline caption cues. */
export function buildVttFromCues(cues: CaptionCue[]): string {
  const body = cues
    .map((cue) => {
      const start = formatVttTimestamp(cue.startUs);
      const end = formatVttTimestamp(Math.max(cue.startUs + 1_000, cue.endUs));
      return `${start} --> ${end}\n${cue.text}`;
    })
    .join('\n\n');
  return body ? `WEBVTT\n\n${body}\n` : 'WEBVTT\n';
}

export interface AssStyleOptions {
  width: number;
  height: number;
  fontName?: string;
}

export interface CaptionFrameStyle {
  fontName: string;
  fontSize: number;
  marginL: number;
  marginR: number;
  marginV: number;
  boxPadding: number;
  maxCharsPerLine: number;
  maxLines: number;
  isVertical: boolean;
}

/**
 * Single shared caption style & safe-zone layout calculation for BOTH preview and ASS burn-in.
 * - On 16:9 / landscape: preserves the exact existing look and placement.
 * - On 9:16 / vertical: places captions above the bottom 20% UI AND clear of the right 15% button rail.
 */
export function getCaptionStyleForFrame(
  width: number,
  height: number,
  fontName: string = DEFAULT_CAPTION_FONT
): CaptionFrameStyle {
  const w = Math.max(16, Math.round(width));
  const h = Math.max(16, Math.round(height));
  const isVertical = h > w;

  if (isVertical) {
    const fontSize = Math.max(20, Math.round((w * 48) / 1080));
    const marginV = Math.max(24, Math.round(h * 0.22)); // Above bottom Shorts/Reels UI
    const marginL = Math.max(16, Math.round(w * 0.06));
    const marginR = Math.max(24, Math.round(w * 0.16)); // Clear of right-side action buttons
    const boxPadding = Math.max(5, Math.round(fontSize * 0.25));
    return {
      fontName,
      fontSize,
      marginL,
      marginR,
      marginV,
      boxPadding,
      maxCharsPerLine: 22,
      maxLines: 2,
      isVertical: true,
    };
  }

  // Exact existing 16:9 / landscape metrics (unchanged)
  const fontSize = Math.max(18, Math.round((16 / 427) * h));
  const marginV = Math.max(12, Math.round((20 / 427) * h));
  const marginLR = Math.max(16, Math.round(w * 0.05));
  const boxPadding = Math.max(4, Math.round(fontSize * 0.25));
  return {
    fontName,
    fontSize,
    marginL: marginLR,
    marginR: marginLR,
    marginV,
    boxPadding,
    maxCharsPerLine: 42,
    maxLines: 2,
    isVertical: false,
  };
}

/**
 * Word-boundary line wrapper that NEVER drops words and never splits Devanagari matras.
 */
export function wrapCaptionLines(text: string, maxCharsPerLine: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const limit = Math.max(8, Math.round(maxCharsPerLine));
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    if (!cur) {
      cur = word;
    } else if (cur.length + 1 + word.length <= limit) {
      cur = `${cur} ${word}`;
    } else {
      lines.push(cur);
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Reflows caption cues so no cue exceeds `maxLines`, splitting long captions into
 * consecutive timed cues without EVER dropping a word.
 */
export function reflowCaptionCuesForFrame(
  cues: CaptionCue[],
  width: number,
  height: number
): CaptionCue[] {
  const style = getCaptionStyleForFrame(width, height);
  const out: CaptionCue[] = [];

  for (const cue of cues) {
    const rawWords = cue.words && cue.words.length > 0 ? cue.words : null;
    const textTokens = cue.text.split(/\s+/).filter(Boolean);
    if (textTokens.length === 0) continue;

    // Group tokens into lines of <= maxCharsPerLine
    const lineGroups: Array<{ tokens: string[]; wordStartIdx: number; wordEndIdx: number }> = [];
    let curTokens: string[] = [];
    let curStartIdx = 0;
    let curLen = 0;

    for (let i = 0; i < textTokens.length; i++) {
      const tok = textTokens[i];
      if (curTokens.length === 0) {
        curTokens = [tok];
        curStartIdx = i;
        curLen = tok.length;
      } else if (curLen + 1 + tok.length <= style.maxCharsPerLine) {
        curTokens.push(tok);
        curLen += 1 + tok.length;
      } else {
        lineGroups.push({ tokens: curTokens, wordStartIdx: curStartIdx, wordEndIdx: i - 1 });
        curTokens = [tok];
        curStartIdx = i;
        curLen = tok.length;
      }
    }
    if (curTokens.length > 0) {
      lineGroups.push({
        tokens: curTokens,
        wordStartIdx: curStartIdx,
        wordEndIdx: textTokens.length - 1,
      });
    }

    if (lineGroups.length <= style.maxLines) {
      out.push({
        ...cue,
        text: lineGroups.map((g) => g.tokens.join(' ')).join('\n'),
      });
      continue;
    }

    // Split into consecutive cues of at most `maxLines` lines each — zero words dropped!
    const totalDur = Math.max(10_000, cue.endUs - cue.startUs);
    const totalChunks = Math.ceil(lineGroups.length / style.maxLines);

    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
      const slice = lineGroups.slice(chunkIdx * style.maxLines, (chunkIdx + 1) * style.maxLines);
      const firstWordIdx = slice[0].wordStartIdx;
      const lastWordIdx = slice[slice.length - 1].wordEndIdx;

      let startUs: TimeUs;
      let endUs: TimeUs;
      if (rawWords && rawWords[firstWordIdx] && rawWords[lastWordIdx]) {
        startUs = rawWords[firstWordIdx].timelineStartUs;
        endUs = Math.max(startUs + 10_000, rawWords[lastWordIdx].timelineEndUs);
      } else {
        startUs = cue.startUs + Math.round((firstWordIdx / textTokens.length) * totalDur);
        endUs = cue.startUs + Math.round(((lastWordIdx + 1) / textTokens.length) * totalDur);
        endUs = Math.max(startUs + 10_000, endUs);
      }

      out.push({
        startUs,
        endUs,
        text: slice.map((g) => g.tokens.join(' ')).join('\n'),
        words: rawWords ? rawWords.slice(firstWordIdx, lastWordIdx + 1) : [],
      });
    }
  }

  return out;
}

/**
 * Builds UTF-8 ASS subtitle content matching the preview overlay:
 * - Devanagari-capable font (Nirmala UI by default on Windows)
 * - Bottom-center alignment (Alignment=2)
 * - Translucent dark pill/box background (BorderStyle=3, BackColour=&H40000000 ≈ bg-black/75)
 * - On 9:16, clears bottom 22% AND right-side 16% button rail, splitting long cues cleanly.
 */
export function buildAssFromCues(cues: CaptionCue[], options: AssStyleOptions): string {
  const width = Math.max(16, Math.round(options.width));
  const height = Math.max(16, Math.round(options.height));
  const style = getCaptionStyleForFrame(width, height, options.fontName);
  const reflowed = reflowCaptionCuesForFrame(cues, width, height);

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${width}`,
    `PlayResY: ${height}`,
    'ScaledBorderAndShadow: yes',
    'WrapStyle: 0',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: MyStudio,${style.fontName},${style.fontSize},&H00FFFFFF,&H000000FF,&H40000000,&H40000000,-1,0,0,0,100,100,0,0,3,${style.boxPadding},0,2,${style.marginL},${style.marginR},${style.marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ].join('\n');

  const events = reflowed.map((cue) => {
    const start = formatAssTimestamp(cue.startUs);
    const end = formatAssTimestamp(Math.max(cue.startUs + US_PER_SECOND / 100, cue.endUs));
    return `Dialogue: 0,${start},${end},MyStudio,,0,0,0,,${escapeAssText(cue.text)}`;
  });

  return `${header}\n${events.join('\n')}${events.length > 0 ? '\n' : ''}`;
}

/** Derives timeline caption cues directly from the current project state. */
export function getProjectCaptionCues(project: EditorProject): CaptionCue[] {
  return buildCaptionCues(deriveVisibleWords(project));
}

export function buildSrtFromProject(project: EditorProject): string {
  return buildSrtFromCues(getProjectCaptionCues(project));
}

export function buildVttFromProject(project: EditorProject): string {
  return buildVttFromCues(getProjectCaptionCues(project));
}

export function buildAssFromProject(
  project: EditorProject,
  width: number,
  height: number,
  fontName?: string
): string {
  return buildAssFromCues(getProjectCaptionCues(project), { width, height, fontName });
}
