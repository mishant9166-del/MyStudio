import {
  isTrackSyncLocked,
  type EditorProject,
  type MediaAsset,
  type SceneSwitchEvent,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
} from './schema';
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

  const shouldAffectTrack = (trackId: string): boolean => {
    if (trackId === target.trackId) return true;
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

  const nextClips: TimelineClip[] = [];
  for (const c of project.clips) {
    if (c.id === clipId) continue;

    if (!shouldAffectTrack(c.trackId)) {
      nextClips.push(c);
      continue;
    }

    const clipDurUs = c.sourceOutUs - c.sourceInUs;
    const clipStartUs = c.timelineStartUs;
    const clipEndUs = clipStartUs + clipDurUs;

    if (clipEndUs <= rangeStartUs) {
      // Entirely before deleted range
      nextClips.push(c);
    } else if (clipStartUs >= rangeEndUs) {
      // Entirely after deleted range -> shift left
      nextClips.push({ ...c, timelineStartUs: clipStartUs - rangeDurationUs });
    } else if (clipStartUs >= rangeStartUs && clipEndUs <= rangeEndUs) {
      // Entirely inside deleted range -> remove
      continue;
    } else if (clipStartUs < rangeStartUs && clipEndUs > rangeEndUs) {
      // Long clip spans entire deleted range -> split into left and right pieces
      const leftDurUs = rangeStartUs - clipStartUs;
      const rightSourceInUs = c.sourceInUs + (rangeEndUs - clipStartUs);
      nextClips.push({
        ...c,
        sourceOutUs: c.sourceInUs + leftDurUs,
      });
      nextClips.push({
        ...c,
        id: nextRightId(c.id),
        timelineStartUs: rangeStartUs,
        sourceInUs: rightSourceInUs,
        sourceOutUs: c.sourceOutUs,
      });
    } else if (clipStartUs < rangeStartUs) {
      // Crosses only the start of deleted range -> trim right
      const keepDurUs = rangeStartUs - clipStartUs;
      nextClips.push({
        ...c,
        sourceOutUs: c.sourceInUs + keepDurUs,
      });
    } else {
      // Crosses only the end of deleted range -> trim left & pull to rangeStartUs
      const trimLeftUs = rangeEndUs - clipStartUs;
      nextClips.push({
        ...c,
        timelineStartUs: rangeStartUs,
        sourceInUs: c.sourceInUs + trimLeftUs,
      });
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

  return touch(
    {
      ...project,
      clips: nextClips,
      markers: nextMarkers,
      sceneSwitches: nextSceneSwitches,
    },
    updatedAtIso
  );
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

  return touch(
    {
      ...project,
      clips: project.clips.map((c) =>
        c.id === clipId ? { ...c, sourceInUs: newSourceInUs, sourceOutUs: newSourceOutUs } : c
      ),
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

  const leftClip: TimelineClip = { ...clip, sourceOutUs: splitSourceUs };
  const rightClip: TimelineClip = {
    ...clip,
    id: rightClipId,
    timelineStartUs: splitTimelineUs,
    sourceInUs: splitSourceUs,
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
