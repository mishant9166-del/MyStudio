import type { EditorProject, MediaAsset, MediaKind } from './schema';
import type { MediaStatus } from './media';
import type { RationalFps } from './time';
import { formatTimeUs } from './time';

export interface RelinkCandidateInfo {
  filePath: string;
  name: string;
  status: MediaStatus;
  error?: string;
  kind?: MediaKind;
  durationUs: number;
  width?: number;
  height?: number;
  rotationDeg?: number;
  fps?: RationalFps;
  hasAudio?: boolean;
  fileSizeBytes?: number;
  quickHash?: string;
}

export type RelinkIdentity = 'same' | 'different' | 'unknown';

export interface RelinkValidationResult {
  ok: boolean;
  blockedReasons: string[];
  warnings: string[];
  requiresConfirm: boolean;
  isDifferentFile: boolean;
  identity: RelinkIdentity;
  /** True when no stored fingerprint exists (e.g. old project) so the user must choose keep vs clear. */
  needsTranscriptChoice: boolean;
}

export interface FolderRelinkMatch {
  mediaId: string;
  mediaName: string;
  oldPath: string;
  candidatePath: string;
  candidateName: string;
  confidence: 'exact-name' | 'stem-name';
  candidate: RelinkCandidateInfo;
  validation: RelinkValidationResult;
}

const DURATION_DIFF_WARN_US = 100_000; // 100 ms
const FPS_DIFF_WARN = 0.01;

function fpsToNumber(fps?: RationalFps): number | null {
  if (!fps || !fps.den || fps.den <= 0) return null;
  return fps.num / fps.den;
}

function getFileStemLower(nameOrPath: string): string {
  const base = nameOrPath.replace(/^.*[\\/]/, '');
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

function getBaseNameLower(nameOrPath: string): string {
  return nameOrPath.replace(/^.*[\\/]/, '').toLowerCase();
}

/**
 * Returns the highest sourceOutUs required by any timeline clip referencing `mediaId`.
 */
export function getMaxRequiredSourceOutUs(project: EditorProject, mediaId: string): number {
  let maxOutUs = 0;
  for (const clip of project.clips) {
    if (clip.mediaId === mediaId && clip.sourceOutUs > maxOutUs) {
      maxOutUs = clip.sourceOutUs;
    }
  }
  return maxOutUs;
}

/**
 * Evaluates whether `candidate` can safely replace missing `asset` without modifying any clips.
 * Blocks wrong media type, unreadable/missing files, or files shorter than existing clips.
 * Warns on duration, resolution, frame-rate differences, or stale transcript/captions/waveforms.
 */
export function evaluateRelinkCandidate(
  project: EditorProject,
  asset: MediaAsset,
  candidate: RelinkCandidateInfo
): RelinkValidationResult {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];

  if (candidate.status !== 'ok') {
    blockedReasons.push(
      candidate.error || `Replacement file is ${candidate.status} and cannot be used.`
    );
  }

  if (candidate.kind && candidate.kind !== asset.kind) {
    blockedReasons.push(
      `Wrong media type: expected ${asset.kind}, but selected file is ${candidate.kind}.`
    );
  }

  const maxRequiredOutUs = getMaxRequiredSourceOutUs(project, asset.id);
  if (asset.kind !== 'image' && maxRequiredOutUs > 0 && candidate.durationUs < maxRequiredOutUs) {
    blockedReasons.push(
      `Replacement file is too short (${formatTimeUs(candidate.durationUs)}) for existing clips requiring at least ${formatTimeUs(maxRequiredOutUs)}.`
    );
  }

  let metadataDiffers = false;

  if (
    asset.kind !== 'image' &&
    asset.durationUs > 0 &&
    candidate.durationUs > 0 &&
    Math.abs(candidate.durationUs - asset.durationUs) > DURATION_DIFF_WARN_US
  ) {
    metadataDiffers = true;
    warnings.push(
      `Duration differs: original ${formatTimeUs(asset.durationUs)} vs replacement ${formatTimeUs(candidate.durationUs)}.`
    );
  }

  if (
    asset.width &&
    asset.height &&
    candidate.width &&
    candidate.height &&
    (candidate.width !== asset.width || candidate.height !== asset.height)
  ) {
    metadataDiffers = true;
    warnings.push(
      `Resolution differs: original ${asset.width}x${asset.height} vs replacement ${candidate.width}x${candidate.height}.`
    );
  }

  const origFps = fpsToNumber(asset.fps);
  const nextFps = fpsToNumber(candidate.fps);
  if (origFps !== null && nextFps !== null && Math.abs(origFps - nextFps) > FPS_DIFF_WARN) {
    metadataDiffers = true;
    warnings.push(
      `Frame rate differs: original ${origFps.toFixed(2)} fps vs replacement ${nextFps.toFixed(2)} fps.`
    );
  }

  const hasAssetFp = asset.fileSizeBytes !== undefined || asset.quickHash !== undefined;
  const hasCandFp = candidate.fileSizeBytes !== undefined || candidate.quickHash !== undefined;

  let identity: RelinkIdentity = 'unknown';
  if (metadataDiffers) {
    identity = 'different';
  } else if (hasAssetFp && hasCandFp) {
    const sizeMismatch =
      asset.fileSizeBytes !== undefined &&
      candidate.fileSizeBytes !== undefined &&
      asset.fileSizeBytes !== candidate.fileSizeBytes;
    const hashMismatch =
      asset.quickHash !== undefined &&
      candidate.quickHash !== undefined &&
      asset.quickHash !== candidate.quickHash;
    if (sizeMismatch || hashMismatch) {
      identity = 'different';
      warnings.push(
        'File content fingerprint differs from the original (even though duration, resolution, and frame rate match).'
      );
    } else {
      identity = 'same';
    }
  } else {
    identity = 'unknown';
  }

  const isDifferentFile = identity === 'different';
  const hasTranscript = Boolean(asset.transcript && asset.transcript.length > 0);
  const needsTranscriptChoice = identity === 'unknown';

  if (isDifferentFile) {
    if (hasTranscript) {
      warnings.push(
        'This is a different file. Its transcript and captions will be cleared; silence results, waveforms, and thumbnails will be rebuilt.'
      );
    } else {
      warnings.push(
        'This is a different file. Silence results, waveforms, and thumbnails will be rebuilt.'
      );
    }
  } else if (needsTranscriptChoice && hasTranscript) {
    warnings.push(
      'This project has no saved file fingerprint for this clip. Choose whether to keep or clear its existing transcripts and captions.'
    );
  }

  return {
    ok: blockedReasons.length === 0,
    blockedReasons,
    warnings,
    requiresConfirm: warnings.length > 0 || (needsTranscriptChoice && hasTranscript),
    isDifferentFile,
    identity,
    needsTranscriptChoice,
  };
}

/**
 * Matches missing media assets against scanned candidate files from a folder.
 * Returns candidates for user confirmation — never applies changes automatically.
 */
export function matchFolderCandidatesForMissingMedia(
  project: EditorProject,
  missingMediaIds: readonly string[],
  candidates: readonly RelinkCandidateInfo[]
): FolderRelinkMatch[] {
  const missingSet = new Set(missingMediaIds);
  const matches: FolderRelinkMatch[] = [];

  for (const asset of project.media) {
    if (!missingSet.has(asset.id)) continue;

    const targetBase = getBaseNameLower(asset.name);
    const targetStem = getFileStemLower(asset.name);

    let best: RelinkCandidateInfo | null = null;
    let confidence: 'exact-name' | 'stem-name' = 'exact-name';

    for (const c of candidates) {
      if (getBaseNameLower(c.name) === targetBase) {
        best = c;
        confidence = 'exact-name';
        break;
      }
    }

    if (!best) {
      for (const c of candidates) {
        if (c.kind === asset.kind && getFileStemLower(c.name) === targetStem) {
          best = c;
          confidence = 'stem-name';
          break;
        }
      }
    }

    if (!best) continue;

    matches.push({
      mediaId: asset.id,
      mediaName: asset.name,
      oldPath: asset.filePath,
      candidatePath: best.filePath,
      candidateName: best.name,
      confidence,
      candidate: best,
      validation: evaluateRelinkCandidate(project, asset, best),
    });
  }

  return matches;
}

/**
 * Immutably relinks a MediaAsset to `candidate` without modifying any clips or source files.
 * Throws if validation blocks the replacement (wrong type, unreadable, or too short).
 */
export function applyRelinkToProject(
  project: EditorProject,
  mediaId: string,
  candidate: RelinkCandidateInfo,
  options?: { clearTranscript?: boolean; updatedAtIso?: string }
): EditorProject {
  const asset = project.media.find((m) => m.id === mediaId);
  if (!asset) {
    throw new Error(`Media "${mediaId}" not found.`);
  }

  const check = evaluateRelinkCandidate(project, asset, candidate);
  if (!check.ok) {
    throw new Error(`Cannot relink "${asset.name}": ${check.blockedReasons.join(' ')}`);
  }

  const shouldClearTranscript = options?.clearTranscript ?? check.isDifferentFile;

  const updatedMedia = project.media.map((m) => {
    if (m.id !== mediaId) return m;
    const next: MediaAsset = {
      ...m,
      filePath: candidate.filePath,
      name: candidate.name || m.name,
      durationUs: candidate.durationUs > 0 ? candidate.durationUs : m.durationUs,
      ...(candidate.width !== undefined ? { width: candidate.width } : {}),
      ...(candidate.height !== undefined ? { height: candidate.height } : {}),
      ...(candidate.rotationDeg !== undefined ? { rotationDeg: candidate.rotationDeg } : {}),
      ...(candidate.fps !== undefined ? { fps: candidate.fps } : {}),
      ...(candidate.hasAudio !== undefined ? { hasAudio: candidate.hasAudio } : {}),
      ...(candidate.fileSizeBytes !== undefined ? { fileSizeBytes: candidate.fileSizeBytes } : {}),
      ...(candidate.quickHash !== undefined ? { quickHash: candidate.quickHash } : {}),
    };
    if (shouldClearTranscript) {
      delete next.transcript;
      delete next.transcriptLanguage;
    }
    return next;
  });

  return {
    ...project,
    media: updatedMedia,
    updatedAt: options?.updatedAtIso ?? new Date().toISOString(),
  };
}

/**
 * Returns true if any selected valid folder-relink match has identity 'unknown',
 * carries existing transcript words, and still lacks an explicit 'keep' or 'clear' choice.
 */
export function hasPendingFolderTranscriptChoices(
  project: EditorProject,
  matches: readonly FolderRelinkMatch[],
  selectedIds: Record<string, boolean>,
  transcriptChoices: Record<string, 'keep' | 'clear' | undefined>
): boolean {
  for (const m of matches) {
    if (!m.validation.ok || !selectedIds[m.mediaId]) continue;
    if (!m.validation.needsTranscriptChoice) continue;
    const asset = project.media.find((a) => a.id === m.mediaId);
    const hasTranscript = Boolean(asset?.transcript && asset.transcript.length > 0);
    if (!hasTranscript) continue;
    const choice = transcriptChoices[m.mediaId];
    if (choice !== 'keep' && choice !== 'clear') return true;
  }
  return false;
}

/**
 * Silently fills missing fileSizeBytes / quickHash on a MediaAsset when a present file is probed.
 * Returns the exact same project reference if nothing changed.
 */
export function backfillMediaFingerprint(
  project: EditorProject,
  mediaId: string,
  fingerprint: { fileSizeBytes?: number; quickHash?: string }
): EditorProject {
  const idx = project.media.findIndex((m) => m.id === mediaId);
  if (idx === -1) return project;
  const asset = project.media[idx];
  const needSize = asset.fileSizeBytes === undefined && fingerprint.fileSizeBytes !== undefined;
  const needHash = asset.quickHash === undefined && fingerprint.quickHash !== undefined;
  if (!needSize && !needHash) return project;

  const updatedMedia = project.media.slice();
  updatedMedia[idx] = {
    ...asset,
    ...(needSize ? { fileSizeBytes: fingerprint.fileSizeBytes } : {}),
    ...(needHash ? { quickHash: fingerprint.quickHash } : {}),
  };
  return {
    ...project,
    media: updatedMedia,
  };
}
