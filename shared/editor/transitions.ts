import {
  getClipDurationUs,
  type EditorProject,
  type MediaAsset,
  type TimelineClip,
  type TimelineTransition,
  type TransitionType,
} from './schema';
import { timelineOffsetToSourceUs } from './speed';
import type { TimeUs } from './time';
import { getFrameDurationUs } from './transcript';

export interface AdjacentCutInfo {
  trackId: string;
  fromClipId: string;
  toClipId: string;
  cutTimeUs: TimeUs;
  /** True when both clips share the same source media and source frames were cut out between them. */
  isRemovedFootageCut: boolean;
  /** Maximum safe transition duration (integer µs) clamped to both clip durations. */
  maxDurationUs: TimeUs;
  /** Existing transition on this cut, if any. */
  transition: TimelineTransition | null;
}

export interface TransitionWindow {
  transition: TimelineTransition;
  fromClip: TimelineClip;
  toClip: TimelineClip;
  cutTimeUs: TimeUs;
  startUs: TimeUs;
  endUs: TimeUs;
  durationUs: TimeUs;
  isRemovedFootageCut: boolean;
  /** Handle available after fromClip.sourceOutUs (0 when editorial cut blocks it). */
  tailHandleUs: TimeUs;
  /** Handle available before toClip.sourceInUs (0 when editorial cut blocks it). */
  headHandleUs: TimeUs;
}

/**
 * Returns true if the cut between two adjacent clips removed footage from the same source file
 * (e.g. a silence cut, word cut, or manual jump cut).
 */
export function isEditorialRemovedFootageCut(
  fromClip: TimelineClip,
  toClip: TimelineClip
): boolean {
  return (
    fromClip.mediaId === toClip.mediaId &&
    toClip.sourceInUs > fromClip.sourceOutUs
  );
}

/**
 * Maps transition type to FFmpeg `xfade` transition name.
 */
export function toFfmpegXfadeName(type: TransitionType): string {
  switch (type) {
    case 'cross-dissolve':
      return 'fade';
    case 'slide-left':
      return 'slideleft';
    case 'slide-right':
      return 'slideright';
    case 'slide-up':
      return 'slideup';
    case 'slide-down':
      return 'slidedown';
    case 'fade-black':
      return 'fadeblack';
    case 'fade-white':
      return 'fadewhite';
    case 'wipe-left':
      return 'wipeleft';
    case 'wipe-right':
      return 'wiperight';
    case 'wipe-up':
      return 'wipeup';
    case 'wipe-down':
      return 'wipedown';
    case 'circle-open':
      return 'circleopen';
    case 'zoom-in':
      return 'zoomin';
  }
}

/**
 * Finds all adjacent touching cuts on video tracks (gap <= 1 frame tolerance).
 */
export function discoverAdjacentVideoCuts(
  project: EditorProject,
  trackId = 'track-v1'
): AdjacentCutInfo[] {
  const track = project.tracks.find((t) => t.id === trackId && t.kind === 'video');
  if (!track) return [];

  const frameUs = getFrameDurationUs(project.settings.fps);
  const clips = project.clips
    .filter((c) => c.trackId === trackId)
    .sort((a, b) => a.timelineStartUs - b.timelineStartUs || a.id.localeCompare(b.id));

  const transitions = project.transitions ?? [];
  const cuts: AdjacentCutInfo[] = [];

  for (let i = 0; i < clips.length - 1; i++) {
    const a = clips[i];
    const b = clips[i + 1];
    const aEnd = a.timelineStartUs + getClipDurationUs(a);
    const gap = Math.abs(b.timelineStartUs - aEnd);
    if (gap <= frameUs) {
      const existing =
        transitions.find(
          (tr) => tr.trackId === trackId && tr.fromClipId === a.id && tr.toClipId === b.id
        ) ?? null;
      const maxDur = Math.min(
        2_000_000,
        Math.min(getClipDurationUs(a), getClipDurationUs(b))
      );
      cuts.push({
        trackId,
        fromClipId: a.id,
        toClipId: b.id,
        cutTimeUs: b.timelineStartUs,
        isRemovedFootageCut: isEditorialRemovedFootageCut(a, b),
        maxDurationUs: Math.max(0, maxDur),
        transition: existing,
      });
    }
  }

  return cuts;
}

/**
 * Drops any transition that references a missing track, missing clip, wrong track,
 * reversed clip order, or clips separated by more than 1 frame (or another clip).
 * Safe to call on partially validated loaded JSON objects.
 */
export function sanitizeProjectTransitions(project: EditorProject): {
  project: EditorProject;
  removedCount: number;
} {
  if (!Array.isArray(project?.transitions) || project.transitions.length === 0) {
    return { project, removedCount: 0 };
  }
  if (!Array.isArray(project?.tracks) || !Array.isArray(project?.clips) || !project?.settings?.fps) {
    return { project, removedCount: 0 };
  }

  const validPairsByTrack = new Map<string, Set<string>>();
  const getValidPairs = (trackId: string): Set<string> => {
    let pairs = validPairsByTrack.get(trackId);
    if (!pairs) {
      pairs = new Set<string>();
      const cuts = discoverAdjacentVideoCuts(project, trackId);
      for (const cut of cuts) {
        pairs.add(`${cut.fromClipId}\0${cut.toClipId}`);
      }
      validPairsByTrack.set(trackId, pairs);
    }
    return pairs;
  };

  const kept = project.transitions.filter((tr) => {
    if (!tr || typeof tr.trackId !== 'string' || typeof tr.fromClipId !== 'string' || typeof tr.toClipId !== 'string') {
      return false;
    }
    return getValidPairs(tr.trackId).has(`${tr.fromClipId}\0${tr.toClipId}`);
  });

  const removedCount = project.transitions.length - kept.length;
  if (removedCount === 0) {
    return { project, removedCount: 0 };
  }
  return {
    project: { ...project, transitions: kept },
    removedCount,
  };
}

export function pruneInvalidTransitions(project: EditorProject): EditorProject {
  return sanitizeProjectTransitions(project).project;
}

/**
 * Computes exact centered transition window [cutUs - halfD, cutUs + halfD] without shifting
 * timeline duration or any downstream audio/caption/clip timing.
 */
export function resolveTransitionWindow(
  transition: TimelineTransition,
  clips: TimelineClip[],
  mediaMap: Map<string, MediaAsset>
): TransitionWindow | null {
  const fromClip = clips.find((c) => c.id === transition.fromClipId && c.trackId === transition.trackId);
  const toClip = clips.find((c) => c.id === transition.toClipId && c.trackId === transition.trackId);
  if (!fromClip || !toClip) return null;

  const fromAsset = mediaMap.get(fromClip.mediaId);
  const toAsset = mediaMap.get(toClip.mediaId);
  if (!fromAsset || !toAsset) return null;

  const fromDur = getClipDurationUs(fromClip);
  const toDur = getClipDurationUs(toClip);
  const cutTimeUs = toClip.timelineStartUs;
  const clampedDur = Math.min(transition.durationUs, fromDur, toDur);
  const half = Math.floor(clampedDur / 2);
  if (half <= 0) return null;

  const startUs = Math.max(fromClip.timelineStartUs, cutTimeUs - half);
  const endUs = Math.min(toClip.timelineStartUs + toDur, cutTimeUs + half);
  const durationUs = endUs - startUs;
  if (durationUs <= 0) return null;

  const isRemoved = isEditorialRemovedFootageCut(fromClip, toClip);
  const blockRemoved = isRemoved && !transition.allowRemovedHandle;

  const halfSrcFrom = timelineOffsetToSourceUs(fromClip, half);
  const halfSrcTo = timelineOffsetToSourceUs(toClip, half);

  const tailHandleUs = blockRemoved
    ? 0
    : fromAsset.kind === 'image'
      ? halfSrcFrom
      : Math.max(0, Math.min(halfSrcFrom, fromAsset.durationUs - fromClip.sourceOutUs));

  const headHandleUs = blockRemoved
    ? 0
    : toAsset.kind === 'image'
      ? halfSrcTo
      : Math.max(0, Math.min(halfSrcTo, toClip.sourceInUs));

  return {
    transition,
    fromClip,
    toClip,
    cutTimeUs,
    startUs,
    endUs,
    durationUs,
    isRemovedFootageCut: isRemoved,
    tailHandleUs,
    headHandleUs,
  };
}

/**
 * Resolves all transitions on a track and guarantees adjacent transitions at both ends
 * of a short clip NEVER collide (`windows[i].endUs <= windows[i + 1].startUs`).
 */
export function resolveAllTransitionWindows(
  transitions: TimelineTransition[],
  clips: TimelineClip[],
  mediaMap: Map<string, MediaAsset>,
  trackId?: string
): TransitionWindow[] {
  const filtered = trackId ? transitions.filter((t) => t.trackId === trackId) : transitions;
  const resolved = filtered
    .map((tr) => resolveTransitionWindow(tr, clips, mediaMap))
    .filter((w): w is TransitionWindow => w !== null)
    .sort((a, b) => a.cutTimeUs - b.cutTimeUs || a.startUs - b.startUs);

  // Prevent collisions when a short clip has transitions at both ends
  for (let i = 0; i < resolved.length - 1; i++) {
    const a = resolved[i];
    const b = resolved[i + 1];
    if (a.endUs > b.startUs) {
      const aHalf = a.cutTimeUs - a.startUs;
      const bHalf = b.cutTimeUs - b.startUs;
      const avail = Math.max(0, b.cutTimeUs - a.cutTimeUs);
      const total = aHalf + bHalf;
      const maxAHalf = total > 0 ? Math.floor((avail * aHalf) / total) : Math.floor(avail / 2);
      const maxBHalf = avail - maxAHalf;
      const aNewDur = Math.max(0, maxAHalf * 2);
      const bNewDur = Math.max(0, maxBHalf * 2);

      const aUpdated = resolveTransitionWindow(
        { ...a.transition, durationUs: Math.min(a.transition.durationUs, aNewDur) },
        clips,
        mediaMap
      );
      const bUpdated = resolveTransitionWindow(
        { ...b.transition, durationUs: Math.min(b.transition.durationUs, bNewDur) },
        clips,
        mediaMap
      );
      if (aUpdated) resolved[i] = aUpdated;
      if (bUpdated) resolved[i + 1] = bUpdated;
      // Final hard safety clamp for odd 1 µs rounding
      if (resolved[i].endUs > resolved[i + 1].startUs) {
        resolved[i] = { ...resolved[i], endUs: resolved[i + 1].startUs, durationUs: Math.max(0, resolved[i + 1].startUs - resolved[i].startUs) };
      }
    }
  }
  return resolved.filter((w) => w.durationUs > 0);
}

/**
 * Returns active transition progress (0..1) at playheadUs, or null if not inside a transition.
 */
export function getActiveTransitionAtTime(
  windows: TransitionWindow[],
  playheadUs: TimeUs
): { window: TransitionWindow; progress: number } | null {
  for (const w of windows) {
    if (playheadUs >= w.startUs && playheadUs < w.endUs) {
      const progress = Math.max(0, Math.min(1, (playheadUs - w.startUs) / w.durationUs));
      return { window: w, progress };
    }
  }
  return null;
}

export interface TransitionPreviewSpec {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  toAlpha: number;
  /** Optional solid dip overlay (for fade-black / fade-white). */
  dipColor?: string;
  dipAlpha?: number;
  /** Optional clip rect for incoming frame (for wipe-* transitions). */
  toClipRect?: { x: number; y: number; w: number; h: number };
  /** Optional circular clip radius centered on canvas (for circle-open). */
  toCircleRadius?: number;
  /** Optional outgoing zoom scale (for zoom-in). */
  fromScale?: number;
  fromAlpha?: number;
}

/**
 * Shared canvas draw spec for ALL 13 preview transitions matching FFmpeg `xfade` curves.
 */
export function computeTransitionDrawOffsets(
  type: TransitionType,
  progress: number,
  stageW: number,
  stageH: number
): TransitionPreviewSpec {
  const p = Math.max(0, Math.min(1, progress));
  switch (type) {
    case 'cross-dissolve':
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: p };
    case 'slide-left': {
      const dx = Math.round(p * stageW);
      return { fromX: -dx, fromY: 0, toX: stageW - dx, toY: 0, toAlpha: 1 };
    }
    case 'slide-right': {
      const dx = Math.round(p * stageW);
      return { fromX: dx, fromY: 0, toX: dx - stageW, toY: 0, toAlpha: 1 };
    }
    case 'slide-up': {
      const dy = Math.round(p * stageH);
      return { fromX: 0, fromY: -dy, toX: 0, toY: stageH - dy, toAlpha: 1 };
    }
    case 'slide-down': {
      const dy = Math.round(p * stageH);
      return { fromX: 0, fromY: dy, toX: 0, toY: dy - stageH, toAlpha: 1 };
    }
    case 'fade-black':
      // Matched to bundled FFmpeg xfade=fadeblack measured at 25%/50%/75%:
      // dips fully to black by ~25%, fades incoming in over ~30%..100%.
      return p <= 0.25
        ? { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 0, dipColor: '#000000', dipAlpha: p / 0.25 }
        : p <= 0.35
          ? { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 0, dipColor: '#000000', dipAlpha: 1 }
          : { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, dipColor: '#000000', dipAlpha: Math.max(0, (1 - p) / 0.65) };
    case 'fade-white':
      // Matched to bundled FFmpeg xfade=fadewhite measured at 25%/50%/75%.
      return p <= 0.25
        ? { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 0, dipColor: '#FFFFFF', dipAlpha: p / 0.25 }
        : p <= 0.35
          ? { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 0, dipColor: '#FFFFFF', dipAlpha: 1 }
          : { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, dipColor: '#FFFFFF', dipAlpha: Math.max(0, (1 - p) / 0.65) };
    case 'wipe-left': {
      const w = Math.round(p * stageW);
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, toClipRect: { x: stageW - w, y: 0, w, h: stageH } };
    }
    case 'wipe-right': {
      const w = Math.round(p * stageW);
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, toClipRect: { x: 0, y: 0, w, h: stageH } };
    }
    case 'wipe-up': {
      const h = Math.round(p * stageH);
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, toClipRect: { x: 0, y: stageH - h, w: stageW, h } };
    }
    case 'wipe-down': {
      const h = Math.round(p * stageH);
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, toClipRect: { x: 0, y: 0, w: stageW, h } };
    }
    case 'circle-open': {
      // Matched to FFmpeg xfade=circleopen: stays closed near 25%, ~50% area at 50%, open by ~75%.
      const maxR = Math.hypot(stageW / 2, stageH / 2);
      const t = Math.max(0, Math.min(1, (p - 0.22) / 0.56));
      return { fromX: 0, fromY: 0, toX: 0, toY: 0, toAlpha: 1, toCircleRadius: t * maxR };
    }
    case 'zoom-in':
      // Matched to FFmpeg xfade=zoomin: zooms outgoing clip first, then crossfades in over 0.55..1.0.
      return {
        fromX: 0,
        fromY: 0,
        toX: 0,
        toY: 0,
        toAlpha: p <= 0.55 ? 0 : Math.min(1, (p - 0.55) / 0.45),
        fromScale: 1 + 0.5 * p,
        fromAlpha: 1,
      };
  }
}
