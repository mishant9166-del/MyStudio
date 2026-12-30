import {
  bpToDbTenths,
  clampVolumeBp,
} from './audio';
import {
  CLIP_EFFECT_IDS,
  getClipDurationUs,
  isTrackSyncLocked,
  MAX_AUDIO_TRACKS,
  MAX_TOTAL_TRACKS,
  MAX_VIDEO_TRACKS,
  PROJECT_SCHEMA_VERSION_WITH_LAYERS,
  type BlurRegion,
  type ClipEffect,
  type EndScreenConfig,
  type EditorProject,
  type MediaAsset,
  type SceneSwitchEvent,
  type TextOverlayItem,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
  type TimelineTransition,
  type TrackAudioRole,
  type TransitionType,
} from './schema';
import type { AdjustmentLayerItem, ImportedLutAsset } from './luts';
import { discoverAdjacentVideoCuts, pruneInvalidTransitions } from './transitions';
import { assertSignedTimeUs, assertTimeUs, type TimeUs } from './time';
import {
  DEFAULT_CLIP_SPEED_BP,
  isValidClipSpeedBp,
  sourceOffsetToTimelineUs,
  timelineOffsetToSourceUs,
} from './speed';

function touch(project: EditorProject, updatedAtIso?: string): EditorProject {
  return {
    ...project,
    updatedAt: updatedAtIso ?? new Date().toISOString(),
  };
}

export function addMedia(project: EditorProject, asset: MediaAsset, updatedAtIso?: string): EditorProject {
  if (project.media.some((m) => m.id === asset.id)) {
    throw new Error(`Media asset "${asset.id}" already exists in project.`);
  }
  assertTimeUs(asset.durationUs, 'asset.durationUs');
  if (asset.syncOffsetUs !== undefined) {
    assertSignedTimeUs(asset.syncOffsetUs, 'asset.syncOffsetUs');
  }
  return touch({ ...project, media: [...project.media, { ...asset }] }, updatedAtIso);
}

export function setMediaSyncOffset(
  project: EditorProject,
  mediaId: string,
  syncOffsetUs: TimeUs,
  updatedAtIso?: string
): EditorProject {
  assertSignedTimeUs(syncOffsetUs, 'syncOffsetUs');
  if (!project.media.some((m) => m.id === mediaId)) {
    throw new Error(`Media asset "${mediaId}" not found.`);
  }
  return touch(
    {
      ...project,
      media: project.media.map((m) => (m.id === mediaId ? { ...m, syncOffsetUs } : m)),
    },
    updatedAtIso
  );
}

export function removeMedia(project: EditorProject, mediaId: string, updatedAtIso?: string): EditorProject {
  const exists = project.media.some((m) => m.id === mediaId);
  if (!exists) throw new Error(`Media asset "${mediaId}" not found.`);
  return touch(
    pruneInvalidTransitions({
      ...project,
      media: project.media.filter((m) => m.id !== mediaId),
      clips: project.clips.filter((c) => c.mediaId !== mediaId),
    }),
    updatedAtIso
  );
}

export interface ClipOverlapPair {
  trackId: string;
  firstClipId: string;
  secondClipId: string;
}

/**
 * Returns every overlapping clip pair on the same track (exact integer microsecond bounds).
 * Used both to warn on legacy projects and to verify no edit introduces an overlap.
 */
export function findOverlappingClipPairs(clips: TimelineClip[]): ClipOverlapPair[] {
  const byTrack = new Map<string, TimelineClip[]>();
  for (const c of clips) {
    const list = byTrack.get(c.trackId) ?? [];
    list.push(c);
    byTrack.set(c.trackId, list);
  }
  const pairs: ClipOverlapPair[] = [];
  for (const [trackId, list] of byTrack.entries()) {
    const sorted = [...list].sort((a, b) => a.timelineStartUs - b.timelineStartUs || a.id.localeCompare(b.id));
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      const aEnd = a.timelineStartUs + getClipDurationUs(a);
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j];
        if (b.timelineStartUs < aEnd) {
          pairs.push({ trackId, firstClipId: a.id, secondClipId: b.id });
        } else {
          break;
        }
      }
    }
  }
  return pairs;
}

/**
 * Clamps a moved clip's timelineStartUs so it never overlaps another clip on targetTrackId.
 * Prefers snapping cleanly against the nearest touching neighbor edge.
 */
export function clampMoveStartNoOverlap(
  clips: TimelineClip[],
  clipId: string,
  targetTrackId: string,
  desiredStartUs: TimeUs
): TimeUs {
  const clip = clips.find((c) => c.id === clipId);
  const safeDesired = Math.max(0, Math.trunc(desiredStartUs));
  if (!clip) return safeDesired;
  const durUs = getClipDurationUs(clip);
  const others = clips
    .filter((c) => c.trackId === targetTrackId && c.id !== clipId)
    .map((c) => ({ start: c.timelineStartUs, end: c.timelineStartUs + getClipDurationUs(c) }))
    .sort((a, b) => a.start - b.start);

  const collides = (s: TimeUs) => others.some((o) => s < o.end && s + durUs > o.start);
  if (!collides(safeDesired)) return safeDesired;

  // If this clip is ALREADY overlapping some clip(s) on this track (e.g. a legacy project),
  // avoid jumping it abruptly across a neighbor on small drags. Keep it at its current position
  // until the user drags it to a non-overlapping spot.
  const currentlyOverlapping = others.some(
    (o) => clip.timelineStartUs < o.end && clip.timelineStartUs + durUs > o.start
  );
  if (currentlyOverlapping) {
    return clip.timelineStartUs;
  }

  // Candidate non-overlapping positions: right edge of each blocking clip, or left edge minus durUs
  const candidates: TimeUs[] = [0];
  for (const o of others) {
    if (o.start - durUs >= 0) candidates.push(o.start - durUs);
    candidates.push(o.end);
  }
  const valid = candidates.filter((cand) => cand >= 0 && !collides(cand));
  if (valid.length === 0) return clip.timelineStartUs;
  valid.sort((a, b) => Math.abs(a - safeDesired) - Math.abs(b - safeDesired) || a - b);
  return valid[0];
}

/**
 * Clamps a clip trim's sourceInUs/sourceOutUs so extending an edge stops at the neighbor clip.
 */
export function clampTrimNoOverlap(
  clips: TimelineClip[],
  clipId: string,
  desiredInUs: TimeUs,
  desiredOutUs: TimeUs
): { sourceInUs: TimeUs; sourceOutUs: TimeUs } {
  const clip = clips.find((c) => c.id === clipId);
  if (!clip) return { sourceInUs: desiredInUs, sourceOutUs: desiredOutUs };
  const startUs = clip.timelineStartUs;
  const others = clips
    .filter((c) => c.trackId === clip.trackId && c.id !== clipId)
    .map((c) => ({ start: c.timelineStartUs, end: c.timelineStartUs + getClipDurationUs(c) }))
    .sort((a, b) => a.start - b.start);

  let nextOutUs = desiredOutUs;
  // Find the earliest neighbor starting at or after our clip start
  for (const o of others) {
    if (o.start >= startUs) {
      const maxTimelineDur = Math.max(1000, o.start - startUs);
      if (sourceOffsetToTimelineUs(clip, nextOutUs - desiredInUs) > maxTimelineDur) {
        nextOutUs = desiredInUs + timelineOffsetToSourceUs(clip, maxTimelineDur);
      }
      break;
    }
  }
  if (nextOutUs <= desiredInUs) {
    return { sourceInUs: clip.sourceInUs, sourceOutUs: clip.sourceOutUs };
  }
  return { sourceInUs: desiredInUs, sourceOutUs: nextOutUs };
}

/**
 * Finds the earliest non-overlapping start time >= preferredStartUs on trackId for a clip of durationUs.
 */
export function findNextAvailableSlotUs(
  clips: TimelineClip[],
  trackId: string,
  durationUs: TimeUs,
  preferredStartUs = 0
): TimeUs {
  const safeDur = Math.max(1000, Math.trunc(durationUs));
  let candidate = Math.max(0, Math.trunc(preferredStartUs));
  const others = clips
    .filter((c) => c.trackId === trackId)
    .map((c) => ({ start: c.timelineStartUs, end: c.timelineStartUs + getClipDurationUs(c) }))
    .sort((a, b) => a.start - b.start);

  for (const o of others) {
    if (candidate + safeDur <= o.start) break;
    if (candidate < o.end) {
      candidate = o.end;
    }
  }
  return candidate;
}

export function addTrack(project: EditorProject, track: TimelineTrack, updatedAtIso?: string): EditorProject {
  if (project.tracks.some((t) => t.id === track.id)) {
    throw new Error(`Track "${track.id}" already exists.`);
  }
  assertSignedTimeUs(track.syncOffsetUs, 'track.syncOffsetUs');
  return touch({ ...project, tracks: [...project.tracks, { ...track }] }, updatedAtIso);
}

export function setTrackSyncOffset(
  project: EditorProject,
  trackId: string,
  syncOffsetUs: TimeUs,
  updatedAtIso?: string
): EditorProject {
  assertSignedTimeUs(syncOffsetUs, 'syncOffsetUs');
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    {
      ...project,
      tracks: project.tracks.map((t) => (t.id === trackId ? { ...t, syncOffsetUs } : t)),
    },
    updatedAtIso
  );
}

export function setTrackMuted(
  project: EditorProject,
  trackId: string,
  muted: boolean,
  updatedAtIso?: string
): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    { ...project, tracks: project.tracks.map((t) => (t.id === trackId ? { ...t, muted } : t)) },
    updatedAtIso
  );
}

export function setTrackSolo(
  project: EditorProject,
  trackId: string,
  solo: boolean,
  updatedAtIso?: string
): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    { ...project, tracks: project.tracks.map((t) => (t.id === trackId ? { ...t, solo } : t)) },
    updatedAtIso
  );
}

export function setTrackNoiseReduction(
  project: EditorProject,
  trackId: string,
  noiseReduction: boolean,
  updatedAtIso?: string
): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    {
      ...project,
      tracks: project.tracks.map((t) => (t.id === trackId ? { ...t, noiseReduction } : t)),
    },
    updatedAtIso
  );
}

export function setTrackVolumeBp(
  project: EditorProject,
  trackId: string,
  volumeBp: number,
  updatedAtIso?: string
): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  const safeBp = clampVolumeBp(volumeBp);
  const tenthsDb = bpToDbTenths(safeBp);
  return touch(
    {
      ...project,
      tracks: project.tracks.map((t) =>
        t.id === trackId ? { ...t, volumeBp: safeBp, volumeTenthsDb: tenthsDb } : t
      ),
    },
    updatedAtIso
  );
}

export function setClipVolumeBp(
  project: EditorProject,
  clipId: string,
  volumeBp: number,
  updatedAtIso?: string
): EditorProject {
  if (!project.clips.some((c) => c.id === clipId)) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  const safeBp = clampVolumeBp(volumeBp);
  return touch(
    { ...project, clips: project.clips.map((c) => (c.id === clipId ? { ...c, volumeBp: safeBp } : c)) },
    updatedAtIso
  );
}

export function setClipFades(
  project: EditorProject,
  clipId: string,
  fadeInUs: TimeUs,
  fadeOutUs: TimeUs,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(fadeInUs, 'fadeInUs');
  assertTimeUs(fadeOutUs, 'fadeOutUs');
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw new Error(`Clip "${clipId}" not found.`);
  const durUs = getClipDurationUs(clip);
  const clampedIn = Math.min(durUs, fadeInUs);
  const clampedOut = Math.min(durUs, fadeOutUs);
  return touch(
    {
      ...project,
      clips: project.clips.map((c) =>
        c.id === clipId ? { ...c, fadeInUs: clampedIn, fadeOutUs: clampedOut } : c
      ),
    },
    updatedAtIso
  );
}

/** Updates a clip's layout and manual framing (panXBp, panYBp, zoomBp) in exact integers. */
export function setClipFraming(
  project: EditorProject,
  clipId: string,
  patch: {
    layout?: TimelineClip['layout'];
    panXBp?: number;
    panYBp?: number;
    zoomBp?: number;
  },
  updatedAtIso?: string
): EditorProject {
  const exists = project.clips.some((c) => c.id === clipId);
  if (!exists) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  return touch(
    {
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c;
        return {
          ...c,
          ...(patch.layout !== undefined ? { layout: patch.layout } : {}),
          ...(patch.panXBp !== undefined
            ? { panXBp: Math.max(-5000, Math.min(5000, Math.round(patch.panXBp))) }
            : {}),
          ...(patch.panYBp !== undefined
            ? { panYBp: Math.max(-5000, Math.min(5000, Math.round(patch.panYBp))) }
            : {}),
          ...(patch.zoomBp !== undefined
            ? { zoomBp: Math.max(10000, Math.min(30000, Math.round(patch.zoomBp))) }
            : {}),
        };
      }),
    },
    updatedAtIso
  );
}

/** Changes project output canvas dimensions (e.g. 16:9, 9:16, 1:1) as one undo step. */
export function setProjectAspect(
  project: EditorProject,
  width: number,
  height: number,
  updatedAtIso?: string
): EditorProject {
  const safeW = Math.max(2, Math.round(width) & ~1);
  const safeH = Math.max(2, Math.round(height) & ~1);
  return touch(
    {
      ...project,
      settings: {
        ...project.settings,
        width: safeW,
        height: safeH,
      },
    },
    updatedAtIso
  );
}

export type AddTrackKind = 'overlay' | 'voice' | 'music';

/**
 * Creates and inserts a new track of the requested type (overlay, voice, or music).
 * Track limits apply ONLY when adding new tracks; existing projects with more tracks
 * always open and save cleanly.
 */
export function createTrackForType(
  project: EditorProject,
  kind: AddTrackKind,
  opts?: { name?: string; id?: string; updatedAtIso?: string }
): { project: EditorProject; track: TimelineTrack } {
  const videoCount = project.tracks.filter((t) => t.kind === 'video').length;
  const audioCount = project.tracks.filter((t) => t.kind === 'audio').length;

  if (project.tracks.length >= MAX_TOTAL_TRACKS) {
    throw new Error(`Track limit reached (maximum ${MAX_TOTAL_TRACKS} tracks). Remove a track before adding another.`);
  }
  if (kind === 'overlay' && videoCount >= MAX_VIDEO_TRACKS) {
    throw new Error(`Video track limit reached (maximum ${MAX_VIDEO_TRACKS} video tracks).`);
  }
  if ((kind === 'voice' || kind === 'music') && audioCount >= MAX_AUDIO_TRACKS) {
    throw new Error(`Audio track limit reached (maximum ${MAX_AUDIO_TRACKS} audio tracks).`);
  }

  const existingIds = new Set(project.tracks.map((t) => t.id));
  const prefix = kind === 'overlay' ? 'track-v' : 'track-a';
  let idx = kind === 'overlay' ? videoCount + 1 : audioCount + 1;
  let newId = opts?.id && !existingIds.has(opts.id) ? opts.id : `${prefix}${idx}`;
  while (existingIds.has(newId)) {
    idx++;
    newId = `${prefix}${idx}`;
  }

  const defaultName =
    kind === 'overlay'
      ? `V${idx} Overlay`
      : kind === 'voice'
      ? `A${idx} Voiceover`
      : `A${idx} Music`;
  const trimmedName = (opts?.name ?? '').trim() || defaultName;

  const newTrack: TimelineTrack =
    kind === 'overlay'
      ? {
          id: newId,
          name: trimmedName,
          kind: 'video',
          muted: false,
          locked: false,
          volumeTenthsDb: 0,
          volumeBp: 10000,
          syncOffsetUs: 0,
          syncLocked: true,
        }
      : {
          id: newId,
          name: trimmedName,
          kind: 'audio',
          audioRole: kind as TrackAudioRole,
          muted: false,
          locked: false,
          volumeTenthsDb: 0,
          volumeBp: 10000,
          syncOffsetUs: 0,
          syncLocked: kind === 'voice',
        };

  let nextTracks: TimelineTrack[];
  if (kind === 'overlay') {
    // Insert at the top of the overlay stack so timeline top-to-bottom matches preview/export z-order
    const firstVideoIdx = project.tracks.findIndex((t) => t.kind === 'video');
    if (firstVideoIdx >= 0) {
      nextTracks = [
        ...project.tracks.slice(0, firstVideoIdx),
        newTrack,
        ...project.tracks.slice(firstVideoIdx),
      ];
    } else {
      nextTracks = [newTrack, ...project.tracks];
    }
  } else {
    nextTracks = [...project.tracks, newTrack];
  }

  return {
    project: touch({ ...project, tracks: nextTracks }, opts?.updatedAtIso),
    track: newTrack,
  };
}

export function renameTrack(
  project: EditorProject,
  trackId: string,
  name: string,
  updatedAtIso?: string
): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  const trimmed = String(name ?? '').trim();
  if (!trimmed) {
    throw new Error('Track name cannot be empty.');
  }
  return touch(
    {
      ...project,
      tracks: project.tracks.map((t) => (t.id === trackId ? { ...t, name: trimmed } : t)),
    },
    updatedAtIso
  );
}

export const PROTECTED_DEFAULT_TRACK_IDS = new Set([
  'track-v1',
  'track-v2',
  'track-a1',
  'track-a2',
]);

export function isProtectedDefaultTrack(trackId: string): boolean {
  return PROTECTED_DEFAULT_TRACK_IDS.has(trackId);
}

export function removeTrack(project: EditorProject, trackId: string, updatedAtIso?: string): EditorProject {
  if (trackId === 'track-v1') {
    throw new Error('V1 Main Video track cannot be removed.');
  }
  if (isProtectedDefaultTrack(trackId)) {
    throw new Error(`Default track "${trackId}" cannot be removed.`);
  }
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    pruneInvalidTransitions({
      ...project,
      tracks: project.tracks.filter((t) => t.id !== trackId),
      clips: project.clips.filter((c) => c.trackId !== trackId),
    }),
    updatedAtIso
  );
}

export function addClip(project: EditorProject, clip: TimelineClip, updatedAtIso?: string): EditorProject {
  if (project.clips.some((c) => c.id === clip.id)) {
    throw new Error(`Clip "${clip.id}" already exists.`);
  }
  if (!project.tracks.some((t) => t.id === clip.trackId)) {
    throw new Error(`Track "${clip.trackId}" not found.`);
  }
  const asset = project.media.find((m) => m.id === clip.mediaId);
  if (!asset) {
    throw new Error(`Media "${clip.mediaId}" not found.`);
  }
  assertTimeUs(clip.timelineStartUs, 'clip.timelineStartUs');
  assertTimeUs(clip.sourceInUs, 'clip.sourceInUs');
  assertTimeUs(clip.sourceOutUs, 'clip.sourceOutUs');
  if (clip.sourceOutUs <= clip.sourceInUs) {
    throw new Error('Clip sourceOutUs must be greater than sourceInUs.');
  }
  if (asset.kind !== 'image' && clip.sourceOutUs > asset.durationUs) {
    throw new Error(`Clip sourceOutUs (${clip.sourceOutUs}) exceeds media duration (${asset.durationUs}).`);
  }
  return touch({ ...project, clips: [...project.clips, { ...clip }] }, updatedAtIso);
}

export function removeClip(project: EditorProject, clipId: string, updatedAtIso?: string): EditorProject {
  if (!project.clips.some((c) => c.id === clipId)) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: project.clips.filter((c) => c.id !== clipId),
    }),
    updatedAtIso
  );
}

/**
 * Removes a clip and closes the gap across every sync-locked track (or only
 * the clip's own track if it is not sync-locked).
 * - Clips fully inside the deleted range are removed.
 * - Clips crossing the start are trimmed right.
 * - Clips crossing the end are trimmed left and shifted to rangeStartUs.
 * - Long clips spanning the entire range are split into left + right pieces
 *   with exact source in/out points preserved.
 * - Clips after the range shift left by the exact deleted duration.
 * - Markers inside the range are removed; later markers shift left.
 * - Scene switches keep the correct active scene at the cut point.
 */
export interface RippleDeleteRangeOptions {
  rangeStartUs: TimeUs;
  rangeEndUs: TimeUs;
  /** If true, deletes range across all sync-locked tracks and shifts markers/scene switches. */
  syncAcrossAllLocked: boolean;
  /** Optional track id always affected even if not sync-locked. */
  primaryTrackId?: string;
  /** Optional clip id always removed outright (used by rippleDeleteClip). */
  excludeClipId?: string;
  /** Optional micro-fade (integer µs) applied to cut edges without overwriting longer fades. */
  microFadeUs?: TimeUs;
  updatedAtIso?: string;
}

/**
 * Removes [rangeStartUs, rangeEndUs) from the timeline and closes the gap.
 * - Long clips crossing the range are split cleanly preserving source in/out points.
 * - Optional microFadeUs applies Math.max(existingFade, microFadeUs) at the cut boundary
 *   so longer user-configured fades are never overwritten.
 */
export function rippleDeleteRange(
  project: EditorProject,
  options: RippleDeleteRangeOptions
): EditorProject {
  const {
    rangeStartUs,
    rangeEndUs,
    syncAcrossAllLocked,
    primaryTrackId,
    excludeClipId,
    microFadeUs = 0,
    updatedAtIso,
  } = options;
  assertTimeUs(rangeStartUs, 'rangeStartUs');
  assertTimeUs(rangeEndUs, 'rangeEndUs');
  assertTimeUs(microFadeUs, 'microFadeUs');
  if (rangeEndUs <= rangeStartUs) {
    throw new Error(`rangeEndUs (${rangeEndUs}) must be greater than rangeStartUs (${rangeStartUs}).`);
  }

  const rangeDurationUs = rangeEndUs - rangeStartUs;

  const shouldAffectTrack = (trackId: string): boolean => {
    if (primaryTrackId && trackId === primaryTrackId) return true;
    if (!syncAcrossAllLocked) return false;
    const track = project.tracks.find((t) => t.id === trackId);
    return track ? isTrackSyncLocked(track) : false;
  };

  const existingIds = new Set(project.clips.map((c) => c.id));
  const nextRightId = (baseId: string): string => {
    let candidate = `${baseId}-r`;
    let n = 2;
    while (existingIds.has(candidate)) {
      candidate = `${baseId}-r${n++}`;
    }
    existingIds.add(candidate);
    return candidate;
  };

  const withEdgeFadeOut = (clip: TimelineClip): TimelineClip => {
    if (microFadeUs <= 0) return clip;
    const dur = clip.sourceOutUs - clip.sourceInUs;
    const target = Math.min(dur, Math.max(clip.fadeOutUs ?? 0, microFadeUs));
    return target === (clip.fadeOutUs ?? 0) ? clip : { ...clip, fadeOutUs: target };
  };

  const withEdgeFadeIn = (clip: TimelineClip): TimelineClip => {
    if (microFadeUs <= 0) return clip;
    const dur = clip.sourceOutUs - clip.sourceInUs;
    const target = Math.min(dur, Math.max(clip.fadeInUs ?? 0, microFadeUs));
    return target === (clip.fadeInUs ?? 0) ? clip : { ...clip, fadeInUs: target };
  };

  const nextClips: TimelineClip[] = [];
  for (const c of project.clips) {
    if (excludeClipId && c.id === excludeClipId) continue;

    if (!shouldAffectTrack(c.trackId)) {
      nextClips.push(c);
      continue;
    }

    const clipDurUs = getClipDurationUs(c);
    const clipStartUs = c.timelineStartUs;
    const clipEndUs = clipStartUs + clipDurUs;

    if (clipEndUs <= rangeStartUs) {
      // Entirely before deleted range
      nextClips.push(clipEndUs === rangeStartUs ? withEdgeFadeOut(c) : c);
    } else if (clipStartUs >= rangeEndUs) {
      // Entirely after deleted range -> shift left
      const shifted: TimelineClip = { ...c, timelineStartUs: clipStartUs - rangeDurationUs };
      nextClips.push(clipStartUs === rangeEndUs ? withEdgeFadeIn(shifted) : shifted);
    } else if (clipStartUs >= rangeStartUs && clipEndUs <= rangeEndUs) {
      // Entirely inside deleted range -> remove
      continue;
    } else if (clipStartUs < rangeStartUs && clipEndUs > rangeEndUs) {
      // Long clip spans entire deleted range -> split into left and right pieces
      const leftDurUs = rangeStartUs - clipStartUs;
      const rightSourceInUs = c.sourceInUs + timelineOffsetToSourceUs(c, rangeEndUs - clipStartUs);
      const leftPiece: TimelineClip = {
        ...c,
        sourceOutUs: c.sourceInUs + timelineOffsetToSourceUs(c, leftDurUs),
      };
      const rightPiece: TimelineClip = {
        ...c,
        id: nextRightId(c.id),
        timelineStartUs: rangeStartUs,
        sourceInUs: rightSourceInUs,
        sourceOutUs: c.sourceOutUs,
      };
      nextClips.push(withEdgeFadeOut(leftPiece));
      nextClips.push(withEdgeFadeIn(rightPiece));
    } else if (clipStartUs < rangeStartUs) {
      // Crosses only the start of deleted range -> trim right
      const keepDurUs = rangeStartUs - clipStartUs;
      nextClips.push(
        withEdgeFadeOut({
          ...c,
          sourceOutUs: c.sourceInUs + timelineOffsetToSourceUs(c, keepDurUs),
        })
      );
    } else {
      // Crosses only the end of deleted range -> trim left & pull to rangeStartUs
      const trimLeftUs = rangeEndUs - clipStartUs;
      nextClips.push(
        withEdgeFadeIn({
          ...c,
          timelineStartUs: rangeStartUs,
          sourceInUs: c.sourceInUs + timelineOffsetToSourceUs(c, trimLeftUs),
        })
      );
    }
  }

  // Update markers only when deleting across sync-locked tracks
  const nextMarkers = syncAcrossAllLocked
    ? project.markers
        .filter((m) => m.timeUs < rangeStartUs || m.timeUs >= rangeEndUs)
        .map((m) => (m.timeUs >= rangeEndUs ? { ...m, timeUs: m.timeUs - rangeDurationUs } : m))
    : project.markers;

  // Update scene switches so the correct camera scene is active at the cut point
  let nextSceneSwitches = project.sceneSwitches;
  if (syncAcrossAllLocked) {
    const sorted = [...project.sceneSwitches].sort((a, b) => a.timeUs - b.timeUs);
    const before = sorted.filter((s) => s.timeUs < rangeStartUs);
    const inside = sorted.filter((s) => s.timeUs >= rangeStartUs && s.timeUs < rangeEndUs);
    const after = sorted
      .filter((s) => s.timeUs >= rangeEndUs)
      .map((s) => ({ ...s, timeUs: s.timeUs - rangeDurationUs }));

    if (inside.length > 0 && !after.some((s) => s.timeUs === rangeStartUs)) {
      const lastInside = inside[inside.length - 1];
      const activeBefore = before.length > 0 ? before[before.length - 1] : null;
      if (!activeBefore || activeBefore.sceneId !== lastInside.sceneId) {
        nextSceneSwitches = [...before, { ...lastInside, timeUs: rangeStartUs }, ...after];
      } else {
        nextSceneSwitches = [...before, ...after];
      }
    } else {
      nextSceneSwitches = [...before, ...after];
    }
  }

  // Update textOverlays when deleting across sync-locked tracks
  let nextTextOverlays = project.textOverlays;
  if (syncAcrossAllLocked && project.textOverlays && project.textOverlays.length > 0) {
    nextTextOverlays = [];
    for (const o of project.textOverlays) {
      const oStart = o.timelineStartUs;
      const oEnd = o.timelineStartUs + o.durationUs;
      if (oEnd <= rangeStartUs) {
        nextTextOverlays.push(o);
      } else if (oStart >= rangeEndUs) {
        nextTextOverlays.push({ ...o, timelineStartUs: oStart - rangeDurationUs });
      } else if (oStart >= rangeStartUs && oEnd <= rangeEndUs) {
        continue; // Entirely inside deleted range
      } else if (oStart < rangeStartUs && oEnd > rangeEndUs) {
        nextTextOverlays.push({ ...o, durationUs: o.durationUs - rangeDurationUs });
      } else if (oStart < rangeStartUs) {
        nextTextOverlays.push({ ...o, durationUs: rangeStartUs - oStart });
      } else {
        nextTextOverlays.push({ ...o, timelineStartUs: rangeStartUs, durationUs: oEnd - rangeEndUs });
      }
    }
  }

  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: nextClips,
      markers: nextMarkers,
      sceneSwitches: nextSceneSwitches,
      ...(nextTextOverlays !== undefined ? { textOverlays: nextTextOverlays } : {}),
    }),
    updatedAtIso
  );
}

export function rippleDeleteClip(project: EditorProject, clipId: string, updatedAtIso?: string): EditorProject {
  const target = project.clips.find((c) => c.id === clipId);
  if (!target) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  const targetTrack = project.tracks.find((t) => t.id === target.trackId);
  const syncAcrossAllLocked = targetTrack ? isTrackSyncLocked(targetTrack) : false;

  const rangeStartUs = target.timelineStartUs;
  const rangeDurationUs = getClipDurationUs(target);
  const rangeEndUs = rangeStartUs + rangeDurationUs;

  return rippleDeleteRange(project, {
    rangeStartUs,
    rangeEndUs,
    syncAcrossAllLocked,
    primaryTrackId: target.trackId,
    excludeClipId: clipId,
    updatedAtIso,
  });
}

export function moveClip(
  project: EditorProject,
  clipId: string,
  newTimelineStartUs: TimeUs,
  newTrackId?: string,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(newTimelineStartUs, 'newTimelineStartUs');
  if (newTrackId && !project.tracks.some((t) => t.id === newTrackId)) {
    throw new Error(`Track "${newTrackId}" not found.`);
  }
  const found = project.clips.some((c) => c.id === clipId);
  if (!found) throw new Error(`Clip "${clipId}" not found.`);
  const existing = project.clips.find((c) => c.id === clipId)!;
  const targetTrackId = newTrackId ?? existing.trackId;
  if (newTrackId && newTrackId !== existing.trackId) {
    const srcTrack = project.tracks.find((t) => t.id === existing.trackId);
    const dstTrack = project.tracks.find((t) => t.id === newTrackId);
    if (srcTrack && dstTrack && srcTrack.kind !== dstTrack.kind) {
      throw new Error(`Cannot move a ${srcTrack.kind} clip onto a ${dstTrack.kind} track.`);
    }
  }
  const safeStartUs = clampMoveStartNoOverlap(project.clips, clipId, targetTrackId, newTimelineStartUs);

  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: project.clips.map((c) =>
        c.id === clipId
          ? { ...c, timelineStartUs: safeStartUs, trackId: targetTrackId }
          : c
      ),
    }),
    updatedAtIso
  );
}

export function trimClip(
  project: EditorProject,
  clipId: string,
  newSourceInUs: TimeUs,
  newSourceOutUs: TimeUs,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(newSourceInUs, 'newSourceInUs');
  assertTimeUs(newSourceOutUs, 'newSourceOutUs');
  if (newSourceOutUs <= newSourceInUs) {
    throw new Error('Trim error: sourceOutUs must be greater than sourceInUs.');
  }

  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw new Error(`Clip "${clipId}" not found.`);
  const asset = project.media.find((m) => m.id === clip.mediaId);
  if (asset && asset.kind !== 'image' && newSourceOutUs > asset.durationUs) {
    throw new Error(`Trim error: sourceOutUs (${newSourceOutUs}) exceeds media duration (${asset.durationUs}).`);
  }

  const clamped = clampTrimNoOverlap(project.clips, clipId, newSourceInUs, newSourceOutUs);
  const newDurUs = getClipDurationUs({ ...clip, sourceInUs: clamped.sourceInUs, sourceOutUs: clamped.sourceOutUs });
  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c;
        return {
          ...c,
          sourceInUs: clamped.sourceInUs,
          sourceOutUs: clamped.sourceOutUs,
          ...(c.fadeInUs !== undefined ? { fadeInUs: Math.min(newDurUs, c.fadeInUs) } : {}),
          ...(c.fadeOutUs !== undefined ? { fadeOutUs: Math.min(newDurUs, c.fadeOutUs) } : {}),
        };
      }),
    }),
    updatedAtIso
  );
}

export function splitClip(
  project: EditorProject,
  clipId: string,
  splitTimelineUs: TimeUs,
  rightClipId: string,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(splitTimelineUs, 'splitTimelineUs');
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) throw new Error(`Clip "${clipId}" not found.`);
  if (project.clips.some((c) => c.id === rightClipId)) {
    throw new Error(`Clip "${rightClipId}" already exists.`);
  }

  const origDurUs = getClipDurationUs(clip);
  const clipEndUs = clip.timelineStartUs + origDurUs;
  if (splitTimelineUs <= clip.timelineStartUs || splitTimelineUs >= clipEndUs) {
    throw new Error(
      `Split time (${splitTimelineUs}) must be strictly inside clip range (${clip.timelineStartUs}..${clipEndUs}).`
    );
  }

  const offsetUs = splitTimelineUs - clip.timelineStartUs;
  const rawSplitSourceUs = clip.sourceInUs + timelineOffsetToSourceUs(clip, offsetUs);
  let splitSourceUs = Math.max(clip.sourceInUs + 1, Math.min(clip.sourceOutUs - 1, rawSplitSourceUs));

  // Avoid ±1 µs rounding drift between left+right timeline durations on non-integer speeds.
  for (const delta of [0, -1, 1, -2, 2]) {
    const cand = rawSplitSourceUs + delta;
    if (cand <= clip.sourceInUs || cand >= clip.sourceOutUs) continue;
    const ld = sourceOffsetToTimelineUs(clip, cand - clip.sourceInUs);
    const rd = sourceOffsetToTimelineUs(clip, clip.sourceOutUs - cand);
    if (ld + rd === origDurUs) {
      splitSourceUs = cand;
      break;
    }
  }

  const leftDurUs = sourceOffsetToTimelineUs(clip, splitSourceUs - clip.sourceInUs);
  const rightDurUs = sourceOffsetToTimelineUs(clip, clip.sourceOutUs - splitSourceUs);
  const exactRightStartUs = clip.timelineStartUs + leftDurUs;

  const leftClip: TimelineClip = {
    ...clip,
    sourceOutUs: splitSourceUs,
    ...(clip.blurRegions ? { blurRegions: clip.blurRegions.map((r) => ({ ...r })) } : {}),
    ...(clip.fadeInUs !== undefined ? { fadeInUs: Math.min(leftDurUs, clip.fadeInUs) } : {}),
    ...(clip.fadeOutUs !== undefined ? { fadeOutUs: 0 } : {}),
  };
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    timelineStartUs: exactRightStartUs,
    sourceInUs: splitSourceUs,
    ...(clip.blurRegions ? { blurRegions: clip.blurRegions.map((r) => ({ ...r })) } : {}),
    ...(clip.fadeInUs !== undefined ? { fadeInUs: 0 } : {}),
    ...(clip.fadeOutUs !== undefined ? { fadeOutUs: Math.min(rightDurUs, clip.fadeOutUs) } : {}),
  };

  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: project.clips.flatMap((c) => (c.id === clipId ? [leftClip, rightClip] : [c])),
    }),
    updatedAtIso
  );
}

export function addMarker(project: EditorProject, marker: TimelineMarker, updatedAtIso?: string): EditorProject {
  assertTimeUs(marker.timeUs, 'marker.timeUs');
  if (project.markers.some((m) => m.id === marker.id)) {
    throw new Error(`Marker "${marker.id}" already exists.`);
  }
  return touch({ ...project, markers: [...project.markers, { ...marker }] }, updatedAtIso);
}

export function removeMarker(project: EditorProject, markerId: string, updatedAtIso?: string): EditorProject {
  if (!project.markers.some((m) => m.id === markerId)) {
    throw new Error(`Marker "${markerId}" not found.`);
  }
  return touch({ ...project, markers: project.markers.filter((m) => m.id !== markerId) }, updatedAtIso);
}

export function addSceneSwitch(
  project: EditorProject,
  event: SceneSwitchEvent,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(event.timeUs, 'sceneSwitch.timeUs');
  if (project.sceneSwitches.some((s) => s.id === event.id)) {
    throw new Error(`Scene switch "${event.id}" already exists.`);
  }
  return touch({ ...project, sceneSwitches: [...project.sceneSwitches, { ...event }] }, updatedAtIso);
}

export function removeSceneSwitch(
  project: EditorProject,
  eventId: string,
  updatedAtIso?: string
): EditorProject {
  if (!project.sceneSwitches.some((s) => s.id === eventId)) {
    throw new Error(`Scene switch "${eventId}" not found.`);
  }
  return touch(
    { ...project, sceneSwitches: project.sceneSwitches.filter((s) => s.id !== eventId) },
    updatedAtIso
  );
}

// --------------------------------------------------------
// TEXT OVERLAYS / LOWER THIRDS (Batch 12)
// --------------------------------------------------------

export function addTextOverlay(
  project: EditorProject,
  overlay: TextOverlayItem,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(overlay.timelineStartUs, 'overlay.timelineStartUs');
  assertTimeUs(overlay.durationUs, 'overlay.durationUs');
  if (overlay.durationUs <= 0) throw new Error('Text overlay duration must be > 0.');
  const existing = project.textOverlays ?? [];
  if (existing.some((o) => o.id === overlay.id)) {
    throw new Error(`Text overlay "${overlay.id}" already exists.`);
  }
  return touch(
    {
      ...project,
      textOverlays: [...existing, { ...overlay }],
    },
    updatedAtIso
  );
}

export function updateTextOverlay(
  project: EditorProject,
  overlayId: string,
  patch: Partial<Omit<TextOverlayItem, 'id'>>,
  updatedAtIso?: string
): EditorProject {
  const existing = project.textOverlays ?? [];
  if (!existing.some((o) => o.id === overlayId)) {
    throw new Error(`Text overlay "${overlayId}" not found.`);
  }
  return touch(
    {
      ...project,
      textOverlays: existing.map((o) => {
        if (o.id !== overlayId) return o;
        const next: TextOverlayItem = {
          ...o,
          ...patch,
          id: o.id,
          timelineStartUs: Math.max(0, Math.round(patch.timelineStartUs ?? o.timelineStartUs)),
          durationUs: Math.max(100_000, Math.round(patch.durationUs ?? o.durationUs)),
          bgOpacityBp: Math.max(0, Math.min(10000, Math.round(patch.bgOpacityBp ?? o.bgOpacityBp))),
          animDurationUs: Math.max(0, Math.round(patch.animDurationUs ?? o.animDurationUs)),
        };
        return next;
      }),
    },
    updatedAtIso
  );
}

export function removeTextOverlay(
  project: EditorProject,
  overlayId: string,
  updatedAtIso?: string
): EditorProject {
  const existing = project.textOverlays ?? [];
  if (!existing.some((o) => o.id === overlayId)) {
    throw new Error(`Text overlay "${overlayId}" not found.`);
  }
  return touch(
    {
      ...project,
      textOverlays: existing.filter((o) => o.id !== overlayId),
    },
    updatedAtIso
  );
}

// --------------------------------------------------------
// VIDEO TRANSITIONS (Batch 12)
// --------------------------------------------------------

export function setTransition(
  project: EditorProject,
  transition: TimelineTransition,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(transition.durationUs, 'transition.durationUs');
  const existing = project.transitions ?? [];
  const filtered = existing.filter(
    (tr) =>
      tr.id !== transition.id &&
      !(
        tr.trackId === transition.trackId &&
        tr.fromClipId === transition.fromClipId &&
        tr.toClipId === transition.toClipId
      )
  );
  return touch(
    {
      ...project,
      transitions: [
        ...filtered,
        {
          ...transition,
          durationUs: Math.max(100_000, Math.min(2_000_000, Math.round(transition.durationUs))),
        },
      ],
    },
    updatedAtIso
  );
}

export function removeTransition(
  project: EditorProject,
  transitionId: string,
  updatedAtIso?: string
): EditorProject {
  const existing = project.transitions ?? [];
  return touch(
    {
      ...project,
      transitions: existing.filter((tr) => tr.id !== transitionId),
    },
    updatedAtIso
  );
}

/**
 * Applies a transition to adjacent cuts on `trackId`.
 * By default skips editorial cuts where footage was removed (silence/word cuts) so
 * removed footage is NEVER silently shown! Returns counts for UI feedback.
 */
export function applyTransitionToAllCuts(
  project: EditorProject,
  params: {
    trackId?: string;
    type: TransitionType;
    durationUs: TimeUs;
    includeRemovedFootageCuts?: boolean;
    updatedAtIso?: string;
  }
): { project: EditorProject; appliedCount: number; skippedRemovedCount: number } {
  const trackId = params.trackId ?? 'track-v1';
  const cuts = discoverAdjacentVideoCuts(project, trackId);
  let next = project;
  let appliedCount = 0;
  let skippedRemovedCount = 0;

  for (const cut of cuts) {
    if (cut.isRemovedFootageCut && !params.includeRemovedFootageCuts) {
      skippedRemovedCount++;
      continue;
    }
    if (cut.maxDurationUs < 100_000) continue;
    const clampedDur = Math.min(params.durationUs, cut.maxDurationUs);
    next = setTransition(
      next,
      {
        id: cut.transition?.id ?? `tr-${cut.fromClipId}-${cut.toClipId}`,
        trackId,
        fromClipId: cut.fromClipId,
        toClipId: cut.toClipId,
        type: params.type,
        durationUs: clampedDur,
      },
      params.updatedAtIso
    );
    appliedCount++;
  }

  return { project: next, appliedCount, skippedRemovedCount };
}

/**
 * Sets or removes the single visual effect on a timeline clip.
 * Passing `null` removes the effect completely.
 * Passing `strengthBp: 0` stores 0 (no filter emitted in preview or export).
 */
export function setClipEffect(
  project: EditorProject,
  clipId: string,
  effect: ClipEffect | null,
  updatedAtIso?: string
): EditorProject {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  if (effect !== null) {
    if (!CLIP_EFFECT_IDS.includes(effect.id)) {
      throw new Error(`Invalid effect id: ${String(effect.id)}.`);
    }
    if (!Number.isInteger(effect.strengthBp) || effect.strengthBp < 0 || effect.strengthBp > 10000) {
      throw new Error('effect.strengthBp must be an integer between 0 and 10000.');
    }
  }
  return touch(
    {
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c;
        if (effect === null) {
          const { effect: _removed, ...rest } = c;
          return rest;
        }
        return { ...c, effect: { id: effect.id, strengthBp: effect.strengthBp } };
      }),
    },
    updatedAtIso
  );
}

/**
 * Sets a clip's playback speed (2500..40000 in 1% steps of 100 bp; 10000 = 1.00x).
 * - Disabled for still images.
 * - Ripples later clips forward (slower) or backward (faster) across the clip's track
 *   and all sync-locked tracks, and shifts later titles and markers by the exact delta.
 * - Clamps fades and transitions safely so none exceed the new clip duration.
 */
export function setClipSpeed(
  project: EditorProject,
  clipId: string,
  speedBp: number,
  updatedAtIso?: string
): EditorProject {
  if (!isValidClipSpeedBp(speedBp)) {
    throw new Error('speedBp must be an integer between 2500 (0.25x) and 40000 (4x) in steps of 100 (1%).');
  }
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  const asset = project.media.find((m) => m.id === clip.mediaId);
  if (asset && asset.kind === 'image') {
    throw new Error('Clip speed cannot be changed for still images.');
  }

  const oldDurUs = getClipDurationUs(clip);
  const oldEndUs = clip.timelineStartUs + oldDurUs;
  const updatedClipBase: TimelineClip =
    speedBp === DEFAULT_CLIP_SPEED_BP
      ? (() => {
          const { speedBp: _removed, ...rest } = clip;
          return rest;
        })()
      : { ...clip, speedBp };
  const newDurUs = getClipDurationUs(updatedClipBase);
  const deltaUs = newDurUs - oldDurUs;

  const updatedClip: TimelineClip = {
    ...updatedClipBase,
    ...(updatedClipBase.fadeInUs !== undefined
      ? { fadeInUs: Math.min(newDurUs, updatedClipBase.fadeInUs) }
      : {}),
    ...(updatedClipBase.fadeOutUs !== undefined
      ? { fadeOutUs: Math.min(newDurUs, updatedClipBase.fadeOutUs) }
      : {}),
  };

  const trackMap = new Map(project.tracks.map((t) => [t.id, t]));
  const targetTrack = trackMap.get(clip.trackId);
  const syncRipple = targetTrack ? isTrackSyncLocked(targetTrack) : false;

  const shouldShiftTrack = (trackId: string): boolean => {
    if (trackId === clip.trackId) return true;
    if (!syncRipple) return false;
    const t = trackMap.get(trackId);
    return t ? isTrackSyncLocked(t) : false;
  };

  // Detect linked companion audio/video clips sharing the same media & exact timeline span
  // on sync-locked tracks so changing speed on a video also speeds its separated audio.
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const linkedClipIds = new Set<string>([clipId]);
  if (syncRipple) {
    for (const c of project.clips) {
      if (c.id === clipId || !shouldShiftTrack(c.trackId)) continue;
      if (c.mediaId !== clip.mediaId) continue;
      const cAsset = mediaMap.get(c.mediaId);
      if (cAsset && cAsset.kind === 'image') continue;
      const cEndUs = c.timelineStartUs + getClipDurationUs(c);
      if (c.timelineStartUs === clip.timelineStartUs && cEndUs === oldEndUs) {
        linkedClipIds.add(c.id);
      }
    }
  }

  const nextClips = project.clips.map((c) => {
    if (c.id === clipId) return updatedClip;
    if (linkedClipIds.has(c.id)) {
      const linkedBase: TimelineClip =
        speedBp === DEFAULT_CLIP_SPEED_BP
          ? (() => {
              const { speedBp: _removed, ...rest } = c;
              return rest;
            })()
          : { ...c, speedBp };
      const linkedNewDur = getClipDurationUs(linkedBase);
      return {
        ...linkedBase,
        ...(linkedBase.fadeInUs !== undefined ? { fadeInUs: Math.min(linkedNewDur, linkedBase.fadeInUs) } : {}),
        ...(linkedBase.fadeOutUs !== undefined ? { fadeOutUs: Math.min(linkedNewDur, linkedBase.fadeOutUs) } : {}),
      };
    }
    if (deltaUs !== 0 && shouldShiftTrack(c.trackId) && c.timelineStartUs >= oldEndUs) {
      return { ...c, timelineStartUs: Math.max(0, c.timelineStartUs + deltaUs) };
    }
    return c;
  });

  const nextMarkers =
    deltaUs !== 0 && syncRipple
      ? project.markers.map((m) =>
          m.timeUs >= oldEndUs ? { ...m, timeUs: Math.max(0, m.timeUs + deltaUs) } : m
        )
      : project.markers;

  const nextTextOverlays =
    deltaUs !== 0 && syncRipple && project.textOverlays
      ? project.textOverlays.map((o) =>
          o.timelineStartUs >= oldEndUs
            ? { ...o, timelineStartUs: Math.max(0, o.timelineStartUs + deltaUs) }
            : o
        )
      : project.textOverlays;

  // Clamp or drop transitions referencing this clip if the new duration is shorter.
  let nextTransitions = project.transitions;
  if (project.transitions && project.transitions.length > 0) {
    nextTransitions = [];
    for (const tr of project.transitions) {
      if (tr.fromClipId === clipId || tr.toClipId === clipId) {
        if (newDurUs < 100_000) continue;
        const clampedDur = Math.min(tr.durationUs, newDurUs);
        nextTransitions.push(clampedDur === tr.durationUs ? tr : { ...tr, durationUs: clampedDur });
      } else {
        nextTransitions.push(tr);
      }
    }
  }

  return touch(
    pruneInvalidTransitions({
      ...project,
      clips: nextClips,
      markers: nextMarkers,
      ...(nextTextOverlays !== undefined ? { textOverlays: nextTextOverlays } : {}),
      ...(nextTransitions !== undefined ? { transitions: nextTransitions } : {}),
    }),
    updatedAtIso
  );
}

/**
 * Sets (or clears) fixed source-tied area-blur boxes on a clip as a single undo step.
 */
export function setClipBlurRegions(
  project: EditorProject,
  clipId: string,
  blurRegions: BlurRegion[],
  updatedAtIso?: string
): EditorProject {
  const clip = project.clips.find((c) => c.id === clipId);
  if (!clip) {
    throw new Error(`Clip "${clipId}" not found.`);
  }
  const cloned = blurRegions.map((r) => ({ ...r }));
  return touch(
    {
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c;
        if (cloned.length === 0) {
          const { blurRegions: _removed, ...rest } = c;
          return rest;
        }
        return { ...c, blurRegions: cloned };
      }),
    },
    updatedAtIso
  );
}

/**
 * Sets or clears the project's end screen configuration as a single undo step.
 */
export function setProjectEndScreen(
  project: EditorProject,
  endScreen: EndScreenConfig | null,
  updatedAtIso?: string
): EditorProject {
  if (endScreen === null) {
    const { endScreen: _removed, ...rest } = project;
    return touch(rest as EditorProject, updatedAtIso);
  }
  return touch(
    {
      ...project,
      endScreen: { ...endScreen },
    },
    updatedAtIso
  );
}

/**
 * Adds an imported .cube 3D LUT asset and bumps schemaVersion to 2
 * so older builds safely reject the file instead of exporting without LUTs.
 */
export function addImportedLut(
  project: EditorProject,
  lut: ImportedLutAsset,
  updatedAtIso?: string
): EditorProject {
  const existing = project.luts ?? [];
  if (existing.some((l) => l.id === lut.id)) {
    throw new Error(`LUT "${lut.id}" already exists.`);
  }
  return touch(
    {
      ...project,
      schemaVersion: PROJECT_SCHEMA_VERSION_WITH_LAYERS,
      luts: [...existing, { ...lut }],
    },
    updatedAtIso
  );
}

export function removeImportedLut(
  project: EditorProject,
  lutId: string,
  updatedAtIso?: string
): EditorProject {
  const nextLuts = (project.luts ?? []).filter((l) => l.id !== lutId);
  const nextLayers = (project.adjustmentLayers ?? []).map((layer) =>
    layer.lutId === lutId ? { ...layer, lutId: undefined, lutStrengthBp: 0 } : layer
  );
  return touch(
    {
      ...project,
      luts: nextLuts,
      ...(project.adjustmentLayers ? { adjustmentLayers: nextLayers } : {}),
    },
    updatedAtIso
  );
}

/**
 * Adds a timeline adjustment layer and bumps schemaVersion to 2
 * so older builds safely reject the file instead of ignoring adjustment layers during export.
 */
export function addAdjustmentLayer(
  project: EditorProject,
  layer: AdjustmentLayerItem,
  updatedAtIso?: string
): EditorProject {
  assertTimeUs(layer.timelineStartUs, 'layer.timelineStartUs');
  assertTimeUs(layer.durationUs, 'layer.durationUs');
  if (layer.durationUs <= 0) {
    throw new Error('Adjustment layer duration must be positive.');
  }
  const existing = project.adjustmentLayers ?? [];
  if (existing.some((l) => l.id === layer.id)) {
    throw new Error(`Adjustment layer "${layer.id}" already exists.`);
  }
  return touch(
    {
      ...project,
      schemaVersion: PROJECT_SCHEMA_VERSION_WITH_LAYERS,
      adjustmentLayers: [...existing, { ...layer }],
    },
    updatedAtIso
  );
}

export function updateAdjustmentLayer(
  project: EditorProject,
  layerId: string,
  patch: Partial<Omit<AdjustmentLayerItem, 'id'>>,
  updatedAtIso?: string
): EditorProject {
  const existing = project.adjustmentLayers ?? [];
  if (!existing.some((l) => l.id === layerId)) {
    throw new Error(`Adjustment layer "${layerId}" not found.`);
  }
  if (patch.timelineStartUs !== undefined) assertTimeUs(patch.timelineStartUs, 'timelineStartUs');
  if (patch.durationUs !== undefined) {
    assertTimeUs(patch.durationUs, 'durationUs');
    if (patch.durationUs <= 0) throw new Error('Adjustment layer duration must be positive.');
  }
  return touch(
    {
      ...project,
      adjustmentLayers: existing.map((l) => (l.id === layerId ? { ...l, ...patch } : l)),
    },
    updatedAtIso
  );
}

export function removeAdjustmentLayer(
  project: EditorProject,
  layerId: string,
  updatedAtIso?: string
): EditorProject {
  return touch(
    {
      ...project,
      adjustmentLayers: (project.adjustmentLayers ?? []).filter((l) => l.id !== layerId),
    },
    updatedAtIso
  );
}
