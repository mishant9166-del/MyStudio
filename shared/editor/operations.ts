import {
  bpToDbTenths,
  clampVolumeBp,
} from './audio';
import {
  isTrackSyncLocked,
  type EditorProject,
  type MediaAsset,
  type SceneSwitchEvent,
  type TextOverlayItem,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
  type TimelineTransition,
  type TransitionType,
} from './schema';
import { discoverAdjacentVideoCuts } from './transitions';
import { assertSignedTimeUs, assertTimeUs, type TimeUs } from './time';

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
    {
      ...project,
      media: project.media.filter((m) => m.id !== mediaId),
      clips: project.clips.filter((c) => c.mediaId !== mediaId),
    },
    updatedAtIso
  );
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
  const durUs = clip.sourceOutUs - clip.sourceInUs;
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

export function removeTrack(project: EditorProject, trackId: string, updatedAtIso?: string): EditorProject {
  if (!project.tracks.some((t) => t.id === trackId)) {
    throw new Error(`Track "${trackId}" not found.`);
  }
  return touch(
    {
      ...project,
      tracks: project.tracks.filter((t) => t.id !== trackId),
      clips: project.clips.filter((c) => c.trackId !== trackId),
    },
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
  return touch({ ...project, clips: project.clips.filter((c) => c.id !== clipId) }, updatedAtIso);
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

    const clipDurUs = c.sourceOutUs - c.sourceInUs;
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
      const rightSourceInUs = c.sourceInUs + (rangeEndUs - clipStartUs);
      const leftPiece: TimelineClip = {
        ...c,
        sourceOutUs: c.sourceInUs + leftDurUs,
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
          sourceOutUs: c.sourceInUs + keepDurUs,
        })
      );
    } else {
      // Crosses only the end of deleted range -> trim left & pull to rangeStartUs
      const trimLeftUs = rangeEndUs - clipStartUs;
      nextClips.push(
        withEdgeFadeIn({
          ...c,
          timelineStartUs: rangeStartUs,
          sourceInUs: c.sourceInUs + trimLeftUs,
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

  // Drop transitions referencing deleted clips
  const remainingClipIds = new Set(nextClips.map((c) => c.id));
  const nextTransitions = project.transitions
    ? project.transitions.filter(
        (tr) => remainingClipIds.has(tr.fromClipId) && remainingClipIds.has(tr.toClipId)
      )
    : undefined;

  return touch(
    {
      ...project,
      clips: nextClips,
      markers: nextMarkers,
      sceneSwitches: nextSceneSwitches,
      ...(nextTextOverlays !== undefined ? { textOverlays: nextTextOverlays } : {}),
      ...(nextTransitions !== undefined ? { transitions: nextTransitions } : {}),
    },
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
  const rangeDurationUs = target.sourceOutUs - target.sourceInUs;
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

  return touch(
    {
      ...project,
      clips: project.clips.map((c) =>
        c.id === clipId
          ? { ...c, timelineStartUs: newTimelineStartUs, trackId: newTrackId ?? c.trackId }
          : c
      ),
    },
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

  const newDurUs = newSourceOutUs - newSourceInUs;
  return touch(
    {
      ...project,
      clips: project.clips.map((c) => {
        if (c.id !== clipId) return c;
        return {
          ...c,
          sourceInUs: newSourceInUs,
          sourceOutUs: newSourceOutUs,
          ...(c.fadeInUs !== undefined ? { fadeInUs: Math.min(newDurUs, c.fadeInUs) } : {}),
          ...(c.fadeOutUs !== undefined ? { fadeOutUs: Math.min(newDurUs, c.fadeOutUs) } : {}),
        };
      }),
    },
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

  const clipEndUs = clip.timelineStartUs + (clip.sourceOutUs - clip.sourceInUs);
  if (splitTimelineUs <= clip.timelineStartUs || splitTimelineUs >= clipEndUs) {
    throw new Error(
      `Split time (${splitTimelineUs}) must be strictly inside clip range (${clip.timelineStartUs}..${clipEndUs}).`
    );
  }

  const offsetUs = splitTimelineUs - clip.timelineStartUs;
  const splitSourceUs = clip.sourceInUs + offsetUs;
  const leftDurUs = splitSourceUs - clip.sourceInUs;
  const rightDurUs = clip.sourceOutUs - splitSourceUs;

  const leftClip: TimelineClip = {
    ...clip,
    sourceOutUs: splitSourceUs,
    ...(clip.fadeInUs !== undefined ? { fadeInUs: Math.min(leftDurUs, clip.fadeInUs) } : {}),
    ...(clip.fadeOutUs !== undefined ? { fadeOutUs: 0 } : {}),
  };
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    timelineStartUs: splitTimelineUs,
    sourceInUs: splitSourceUs,
    ...(clip.fadeInUs !== undefined ? { fadeInUs: 0 } : {}),
    ...(clip.fadeOutUs !== undefined ? { fadeOutUs: Math.min(rightDurUs, clip.fadeOutUs) } : {}),
  };

  return touch(
    {
      ...project,
      clips: project.clips.flatMap((c) => (c.id === clipId ? [leftClip, rightClip] : [c])),
    },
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
