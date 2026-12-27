import {
  getClipDurationUs,
  type EditorProject,
  type MediaAsset,
  type TimelineClip,
  type TimelineTransition,
  type TransitionType,
} from './schema';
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

  const tailHandleUs = blockRemoved
    ? 0
    : fromAsset.kind === 'image'
      ? half
      : Math.max(0, Math.min(half, fromAsset.durationUs - fromClip.sourceOutUs));

  const headHandleUs = blockRemoved
    ? 0
    : toAsset.kind === 'image'
      ? half
      : Math.max(0, Math.min(half, toClip.sourceInUs));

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

/**
 * Shared canvas draw offsets for preview transitions matching FFmpeg `xfade` directions.
 */
export function computeTransitionDrawOffsets(
  type: TransitionType,
  progress: number,
  stageW: number,
  stageH: number
): { fromX: number; fromY: number; toX: number; toY: number; toAlpha: number } {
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
  }
}
