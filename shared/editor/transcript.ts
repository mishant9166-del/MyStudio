import { getClipDurationUs, isTrackSyncLocked, type EditorProject, type SourceTranscriptWord, type TranscriptLanguage } from './schema';
import { rippleDeleteRange } from './operations';
import { sourceOffsetToTimelineUs } from './speed';
import { assertTimeUs, type RationalFps, type TimeUs } from './time';

/** Default micro-fade applied on each side of a word cut (15 ms = 15,000 integer microseconds). */
export const TRANSCRIPT_CUT_MICRO_FADE_US: TimeUs = 15_000;

export interface VisibleTranscriptWord {
  /** Unique key per clip+word occurrence (since one media can appear in multiple clips). */
  key: string;
  wordId: string;
  clipId: string;
  trackId: string;
  mediaId: string;
  text: string;
  edited: boolean;
  /** Source-relative word start/end (µs). */
  sourceStartUs: TimeUs;
  sourceEndUs: TimeUs;
  /** Clamped timeline start/end (µs) within the clip. */
  timelineStartUs: TimeUs;
  timelineEndUs: TimeUs;
  /** True when the word is partly cut off by the clip's sourceInUs or sourceOutUs. */
  isPartial: boolean;
}

export interface CaptionCue {
  startUs: TimeUs;
  endUs: TimeUs;
  text: string;
  words: VisibleTranscriptWord[];
}

/** Frame duration in integer microseconds for a rational FPS (rounded to nearest µs). */
export function getFrameDurationUs(fps: RationalFps): TimeUs {
  return Math.max(1, Math.round((1_000_000 * fps.den) / fps.num));
}

/** Snap a timestamp in integer µs down (floor) to the nearest frame boundary. */
export function snapDownToFrameUs(timeUs: TimeUs, fps: RationalFps): TimeUs {
  const frameUs = getFrameDurationUs(fps);
  return Math.max(0, Math.floor(timeUs / frameUs) * frameUs);
}

/** Snap a timestamp in integer µs up (ceil) to the nearest frame boundary. */
export function snapUpToFrameUs(timeUs: TimeUs, fps: RationalFps): TimeUs {
  const frameUs = getFrameDurationUs(fps);
  return Math.max(0, Math.ceil(timeUs / frameUs) * frameUs);
}

/**
 * Derives visible transcript words dynamically from each clip's source range [sourceInUs, sourceOutUs].
 * Never reads or writes a `deleted` flag on source media: cutting a word in one clip leaves
 * other clips referencing the same media untouched, and undo automatically restores words.
 *
 * Partly-cut words rule:
 *   A word is included in a clip if its overlap with [clip.sourceInUs, clip.sourceOutUs] is > 0 µs.
 *   Its timeline start/end is clamped to that exact overlap, and `isPartial` is true.
 */
export function deriveVisibleWords(
  project: EditorProject,
  filter?: { trackId?: string; mediaId?: string }
): VisibleTranscriptWord[] {
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const result: VisibleTranscriptWord[] = [];

  const clips = project.clips
    .filter((c) => {
      if (filter?.trackId && c.trackId !== filter.trackId) return false;
      if (filter?.mediaId && c.mediaId !== filter.mediaId) return false;
      const asset = mediaMap.get(c.mediaId);
      return Boolean(asset && Array.isArray(asset.transcript) && asset.transcript.length > 0);
    })
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs || a.id.localeCompare(b.id));

  for (const clip of clips) {
    const asset = mediaMap.get(clip.mediaId);
    if (!asset?.transcript) continue;

    for (const word of asset.transcript) {
      const ovStart = Math.max(word.sourceStartUs, clip.sourceInUs);
      const ovEnd = Math.min(word.sourceEndUs, clip.sourceOutUs);
      if (ovEnd <= ovStart) continue;

      const timelineStartUs = clip.timelineStartUs + sourceOffsetToTimelineUs(clip, ovStart - clip.sourceInUs);
      const timelineEndUs = clip.timelineStartUs + sourceOffsetToTimelineUs(clip, ovEnd - clip.sourceInUs);
      const isPartial = ovStart > word.sourceStartUs || ovEnd < word.sourceEndUs;

      result.push({
        key: `${clip.id}:${word.id}`,
        wordId: word.id,
        clipId: clip.id,
        trackId: clip.trackId,
        mediaId: clip.mediaId,
        text: word.text,
        edited: Boolean(word.edited),
        sourceStartUs: word.sourceStartUs,
        sourceEndUs: word.sourceEndUs,
        timelineStartUs,
        timelineEndUs,
        isPartial,
      });
    }
  }

  result.sort((a, b) => a.timelineStartUs - b.timelineStartUs || a.key.localeCompare(b.key));
  return result;
}

/**
 * Sets or replaces a media asset's source-relative transcript words.
 */
export function setMediaTranscript(
  project: EditorProject,
  mediaId: string,
  words: SourceTranscriptWord[],
  language?: TranscriptLanguage,
  updatedAtIso?: string
): EditorProject {
  const exists = project.media.some((m) => m.id === mediaId);
  if (!exists) {
    throw new Error(`Media "${mediaId}" not found.`);
  }
  return {
    ...project,
    updatedAt: updatedAtIso ?? new Date().toISOString(),
    media: project.media.map((m) =>
      m.id === mediaId
        ? {
            ...m,
            transcript: words.map((w) => ({ ...w })),
            transcriptLanguage: language ?? m.transcriptLanguage ?? 'auto',
          }
        : m
    ),
  };
}

/**
 * Returns true if the media already has any user-edited transcript words.
 */
export function hasEditedTranscriptWords(project: EditorProject, mediaId: string): boolean {
  const asset = project.media.find((m) => m.id === mediaId);
  if (!asset?.transcript) return false;
  return asset.transcript.some((w) => Boolean(w.edited));
}

/**
 * Merges incoming re-transcribed words while preserving user-edited words by max time overlap.
 * Timing comes from the newly transcribed words; only the edited text (and `edited: true`) is carried over.
 */
export function mergeTranscriptKeepingEdits(
  existingWords: SourceTranscriptWord[],
  incomingWords: SourceTranscriptWord[]
): SourceTranscriptWord[] {
  const editedWords = existingWords.filter((w) => w.edited);
  if (editedWords.length === 0) {
    return incomingWords.map((w) => ({ ...w }));
  }

  const usedIncoming = new Set<string>();
  const merged = incomingWords.map((w) => ({ ...w }));

  for (const oldWord of editedWords) {
    let bestIdx = -1;
    let bestOverlap = 0;
    for (let i = 0; i < merged.length; i++) {
      if (usedIncoming.has(merged[i].id)) continue;
      const ov =
        Math.min(oldWord.sourceEndUs, merged[i].sourceEndUs) -
        Math.max(oldWord.sourceStartUs, merged[i].sourceStartUs);
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      merged[bestIdx] = {
        ...merged[bestIdx],
        text: oldWord.text,
        edited: true,
      };
      usedIncoming.add(merged[bestIdx].id);
    }
  }

  return merged;
}

/**
 * Edits a transcript word's text without changing its sourceStartUs or sourceEndUs.
 * Supports Latin script, Devanagari, and mixed Hinglish cleanly.
 */
export function editTranscriptWordText(
  project: EditorProject,
  mediaId: string,
  wordId: string,
  newText: string,
  updatedAtIso?: string
): EditorProject {
  const cleanText = newText.trim();
  if (!cleanText) {
    throw new Error('Word text cannot be empty.');
  }
  const asset = project.media.find((m) => m.id === mediaId);
  if (!asset) {
    throw new Error(`Media "${mediaId}" not found.`);
  }
  if (!asset.transcript || !asset.transcript.some((w) => w.id === wordId)) {
    throw new Error(`Transcript word "${wordId}" not found on media "${mediaId}".`);
  }
  return {
    ...project,
    updatedAt: updatedAtIso ?? new Date().toISOString(),
    media: project.media.map((m) =>
      m.id === mediaId
        ? {
            ...m,
            transcript: (m.transcript ?? []).map((w) =>
              w.id === wordId
                ? {
                    ...w,
                    text: cleanText,
                    edited: true,
                  }
                : w
            ),
          }
        : m
    ),
  };
}

/**
 * Toggles preview captions overlay on/off (saved inside project under schemaVersion: 1).
 */
export function setProjectCaptionsEnabled(
  project: EditorProject,
  enabled: boolean,
  updatedAtIso?: string
): EditorProject {
  return {
    ...project,
    updatedAt: updatedAtIso ?? new Date().toISOString(),
    captions: {
      ...(project.captions ?? { enabled: false }),
      enabled,
    },
  };
}

export interface CutWordOptions {
  clipId: string;
  wordId: string;
  /** Optional symmetric padding in integer µs around the word before frame snapping. */
  padUs?: TimeUs;
  /** Micro-fade applied to cut edges (defaults to 15 ms; never overwrites longer fades). */
  microFadeUs?: TimeUs;
  updatedAtIso?: string;
}

/**
 * Cuts a single word out of a specific clip on the timeline using frame-snapped ripple delete.
 * - Snaps start down and end up to the project's frame boundaries (exact integer µs).
 * - Clamps to the clip's timeline bounds so neighboring clips are not accidentally trimmed.
 * - Applies 15 ms micro-fades without overwriting longer fades set by the user.
 * - Affects all sync-locked tracks if the clip's track is sync-locked (one atomic undo step).
 */
export function cutWordFromTimeline(
  project: EditorProject,
  options: CutWordOptions
): EditorProject {
  const {
    clipId,
    wordId,
    padUs = 0,
    microFadeUs = TRANSCRIPT_CUT_MICRO_FADE_US,
    updatedAtIso,
  } = options;
  assertTimeUs(padUs, 'padUs');
  assertTimeUs(microFadeUs, 'microFadeUs');

  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw new Error(`Clip "${clipId}" not found.`);
  const asset = project.media.find((m) => m.id === clip.mediaId);
  const word = asset?.transcript?.find((w) => w.id === wordId);
  if (!word) throw new Error(`Word "${wordId}" not found on media "${clip.mediaId}".`);

  const clipStartUs = clip.timelineStartUs;
  const clipEndUs = clip.timelineStartUs + getClipDurationUs(clip);
  const ovStart = Math.max(word.sourceStartUs, clip.sourceInUs);
  const ovEnd = Math.min(word.sourceEndUs, clip.sourceOutUs);
  if (ovEnd <= ovStart) {
    throw new Error(`Word "${wordId}" is not visible in clip "${clipId}".`);
  }

  const rawStartUs = clipStartUs + sourceOffsetToTimelineUs(clip, ovStart - clip.sourceInUs);
  const rawEndUs = clipStartUs + sourceOffsetToTimelineUs(clip, ovEnd - clip.sourceInUs);

  const paddedStartUs = Math.max(clipStartUs, rawStartUs - padUs);
  const paddedEndUs = Math.min(clipEndUs, rawEndUs + padUs);

  const snappedStartUs = Math.max(clipStartUs, snapDownToFrameUs(paddedStartUs, project.settings.fps));
  const snappedEndUs = Math.min(clipEndUs, snapUpToFrameUs(paddedEndUs, project.settings.fps));

  if (snappedEndUs <= snappedStartUs) {
    return project;
  }

  const track = project.tracks.find((t) => t.id === clip.trackId);
  const syncAcrossAllLocked = track ? isTrackSyncLocked(track) : false;

  return rippleDeleteRange(project, {
    rangeStartUs: snappedStartUs,
    rangeEndUs: snappedEndUs,
    syncAcrossAllLocked,
    primaryTrackId: clip.trackId,
    microFadeUs,
    updatedAtIso,
  });
}

/**
 * Groups visible transcript words into readable caption cues (for preview captions overlay).
 */
export function buildCaptionCues(
  visibleWords: VisibleTranscriptWord[],
  maxWordsPerCue = 7,
  maxGapUs: TimeUs = 800_000
): CaptionCue[] {
  const cues: CaptionCue[] = [];
  let current: VisibleTranscriptWord[] = [];

  const flush = () => {
    if (current.length === 0) return;
    cues.push({
      startUs: current[0].timelineStartUs,
      endUs: current[current.length - 1].timelineEndUs,
      text: current.map((w) => w.text).join(' '),
      words: current,
    });
    current = [];
  };

  for (const w of visibleWords) {
    if (current.length > 0) {
      const prev = current[current.length - 1];
      const gap = w.timelineStartUs - prev.timelineEndUs;
      const endsSentence = /[.!?।]$/.test(prev.text);
      if (current.length >= maxWordsPerCue || gap > maxGapUs || endsSentence) {
        flush();
      }
    }
    current.push(w);
  }
  flush();
  return cues;
}

export function getActiveCaptionCueAtTime(
  cues: CaptionCue[],
  playheadUs: TimeUs
): CaptionCue | null {
  for (const cue of cues) {
    if (playheadUs >= cue.startUs && playheadUs < cue.endUs) {
      return cue;
    }
  }
  return null;
}
