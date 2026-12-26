import {
  createEmptyProject,
  type EditorProject,
  type MediaAsset,
  type SceneSwitchEvent,
  type TimelineClip,
  type TimelineMarker,
  type TimelineTrack,
} from './schema';
import type { RationalFps, TimeUs } from './time';

export const SESSION_MANIFEST_VERSION = 1 as const;

export interface SessionMainRecording {
  filePath: string;
  name?: string;
  durationUs: TimeUs;
  width?: number;
  height?: number;
  fps?: RationalFps;
  hasAudio?: boolean;
}

export interface SessionIsoSource {
  sourceId: string;
  name: string;
  kind: 'video' | 'audio';
  filePath: string;
  durationUs: TimeUs;
  /** Signed offset relative to session start in integer microseconds. */
  startOffsetUs: TimeUs;
  width?: number;
  height?: number;
  fps?: RationalFps;
  hasAudio?: boolean;
  failed?: boolean;
  error?: string;
}

export interface SessionSceneSwitch {
  id: string;
  timeUs: TimeUs;
  sceneId: string;
  sceneName: string;
  /** Source IDs active in this scene (only valid recorded ISO sources will be cut in). */
  isoSourceIds: string[];
}

export interface SessionMarker {
  id: string;
  timeUs: TimeUs;
  label: string;
  color?: string;
}

export interface LiveSessionManifest {
  version: typeof SESSION_MANIFEST_VERSION;
  sessionId: string;
  name: string;
  startedAt: string;
  durationUs: TimeUs;
  mainRecording: SessionMainRecording;
  isoSources: SessionIsoSource[];
  sceneSwitches: SessionSceneSwitch[];
  markers: SessionMarker[];
}

export interface BuildProjectFromSessionResult {
  project: EditorProject;
  warnings: string[];
}

interface TimelineSegment {
  startUs: TimeUs;
  endUs: TimeUs;
  sceneId: string;
  sceneName: string;
  isoSourceIds: string[];
}

function toIntUs(value: number): TimeUs {
  return Math.max(0, Math.trunc(value));
}

function toSignedIntUs(value: number): TimeUs {
  return Math.trunc(value);
}

/**
 * Splits [0, durationUs) into contiguous, non-overlapping scene segments ordered by timeUs.
 * Scene switches act as real editable cuts.
 */
function buildSceneSegments(
  durationUs: TimeUs,
  sceneSwitches: SessionSceneSwitch[],
  fallbackIsoIds: string[]
): TimelineSegment[] {
  const totalUs = toIntUs(durationUs);
  if (totalUs <= 0) return [];

  const sorted = [...sceneSwitches]
    .map((sw) => ({ ...sw, timeUs: Math.min(totalUs, toIntUs(sw.timeUs)) }))
    .sort((a, b) => a.timeUs - b.timeUs);

  if (sorted.length === 0) {
    return [
      {
        startUs: 0,
        endUs: totalUs,
        sceneId: 'scene-default',
        sceneName: 'Scene 1',
        isoSourceIds: fallbackIsoIds,
      },
    ];
  }

  const segments: TimelineSegment[] = [];

  // If the first switch happens after 0, cover [0, firstSwitch) with main fallback / initial scene.
  if (sorted[0].timeUs > 0) {
    segments.push({
      startUs: 0,
      endUs: sorted[0].timeUs,
      sceneId: sorted[0].sceneId,
      sceneName: sorted[0].sceneName,
      isoSourceIds: sorted[0].isoSourceIds,
    });
  }

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const nextStartUs = i + 1 < sorted.length ? sorted[i + 1].timeUs : totalUs;
    if (nextStartUs <= cur.timeUs) continue;
    segments.push({
      startUs: cur.timeUs,
      endUs: nextStartUs,
      sceneId: cur.sceneId,
      sceneName: cur.sceneName,
      isoSourceIds: cur.isoSourceIds,
    });
  }

  if (segments.length === 0) {
    segments.push({
      startUs: 0,
      endUs: totalUs,
      sceneId: sorted[0].sceneId,
      sceneName: sorted[0].sceneName,
      isoSourceIds: sorted[0].isoSourceIds,
    });
  }

  return segments;
}

/**
 * Converts a recorded live session manifest into a valid EditorProject.
 * Rules:
 * - Never modifies any source file.
 * - Main recording is always added to the Media Library.
 * - Each valid ISO source gets its own sync-locked track with signed startOffsetUs.
 * - Scene switches become real editable cuts (trimmed clips).
 * - If no ISO video source was recorded, or a scene has none, the main recording is placed on track-v1
 *   so the timeline is never blank.
 * - Failed ISO sources produce clear warnings while keeping the rest of the session intact.
 */
export function buildProjectFromSession(
  manifest: LiveSessionManifest,
  projectId: string
): BuildProjectFromSessionResult {
  const warnings: string[] = [];
  const totalDurationUs = toIntUs(manifest.durationUs || manifest.mainRecording.durationUs);

  const project = createEmptyProject({
    id: projectId,
    name: manifest.name || 'Live Session',
    nowIso: manifest.startedAt || new Date().toISOString(),
    settings: {
      width: manifest.mainRecording.width ?? 1920,
      height: manifest.mainRecording.height ?? 1080,
      fps: manifest.mainRecording.fps ?? { num: 30, den: 1 },
    },
  });

  // Always add main recording to Media Library (never overwritten or modified).
  const mainMediaId = `media-main-${manifest.sessionId}`;
  const mainAsset: MediaAsset = {
    id: mainMediaId,
    name: manifest.mainRecording.name || 'Main Recording',
    filePath: manifest.mainRecording.filePath,
    kind: 'video',
    durationUs: Math.max(totalDurationUs, toIntUs(manifest.mainRecording.durationUs)),
    syncOffsetUs: 0,
    width: manifest.mainRecording.width,
    height: manifest.mainRecording.height,
    fps: manifest.mainRecording.fps,
    hasAudio: manifest.mainRecording.hasAudio ?? true,
  };
  project.media.push(mainAsset);

  const validIsoVideos: Array<{ source: SessionIsoSource; mediaId: string; trackId: string }> = [];
  const validIsoAudios: Array<{ source: SessionIsoSource; mediaId: string; trackId: string }> = [];

  for (const src of manifest.isoSources) {
    if (src.failed) {
      warnings.push(
        `ISO source "${src.name}" failed during recording and was skipped: ${src.error || 'unknown error'}`
      );
      continue;
    }
    if (!src.filePath || toIntUs(src.durationUs) <= 0) {
      warnings.push(`ISO source "${src.name}" produced no usable media and was skipped.`);
      continue;
    }

    const mediaId = `media-iso-${src.sourceId}`;
    const trackId = `track-iso-${src.sourceId}`;
    const offsetUs = toSignedIntUs(src.startOffsetUs);

    project.media.push({
      id: mediaId,
      name: src.name,
      filePath: src.filePath,
      kind: src.kind,
      durationUs: toIntUs(src.durationUs),
      syncOffsetUs: offsetUs,
      width: src.width,
      height: src.height,
      fps: src.fps,
      hasAudio: src.hasAudio,
    });

    const track: TimelineTrack = {
      id: trackId,
      name: `ISO: ${src.name}`,
      kind: src.kind,
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: offsetUs,
      syncLocked: true,
    };
    project.tracks.push(track);

    if (src.kind === 'video') {
      validIsoVideos.push({ source: src, mediaId, trackId });
    } else {
      validIsoAudios.push({ source: src, mediaId, trackId });
    }
  }

  const isoVideoById = new Map(validIsoVideos.map((entry) => [entry.source.sourceId, entry]));
  const allIsoVideoIds = validIsoVideos.map((entry) => entry.source.sourceId);
  const segments = buildSceneSegments(totalDurationUs, manifest.sceneSwitches, allIsoVideoIds);

  let clipCounter = 0;
  const nextClipId = () => `clip-${manifest.sessionId}-${++clipCounter}`;

  for (const seg of segments) {
    const activeIsoVideos = seg.isoSourceIds
      .map((id) => isoVideoById.get(id))
      .filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));

    if (activeIsoVideos.length === 0) {
      // Blank-timeline safety rule: place main recording on V1 whenever no ISO video exists for this scene.
      const sourceInUs = Math.min(seg.startUs, mainAsset.durationUs);
      const sourceOutUs = Math.min(seg.endUs, mainAsset.durationUs);
      if (sourceOutUs > sourceInUs) {
        const clip: TimelineClip = {
          id: nextClipId(),
          trackId: 'track-v1',
          mediaId: mainMediaId,
          timelineStartUs: seg.startUs,
          sourceInUs,
          sourceOutUs,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fit',
        };
        project.clips.push(clip);
      }
      continue;
    }

    for (const entry of activeIsoVideos) {
      const srcDurUs = toIntUs(entry.source.durationUs);
      const sourceInUs = Math.min(seg.startUs, srcDurUs);
      const sourceOutUs = Math.min(seg.endUs, srcDurUs);
      if (sourceOutUs <= sourceInUs) continue;
      project.clips.push({
        id: nextClipId(),
        trackId: entry.trackId,
        mediaId: entry.mediaId,
        timelineStartUs: seg.startUs,
        sourceInUs,
        sourceOutUs,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
    }
  }

  // Place valid ISO audio sources across their recorded duration, aligned by track.syncOffsetUs.
  for (const entry of validIsoAudios) {
    const srcDurUs = Math.min(totalDurationUs, toIntUs(entry.source.durationUs));
    if (srcDurUs <= 0) continue;
    project.clips.push({
      id: nextClipId(),
      trackId: entry.trackId,
      mediaId: entry.mediaId,
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: srcDurUs,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
  }

  // Copy markers with exact integer microseconds.
  project.markers = manifest.markers
    .map<TimelineMarker>((m) => ({
      id: m.id,
      timeUs: Math.min(totalDurationUs, toIntUs(m.timeUs)),
      label: m.label,
      color: m.color,
    }))
    .sort((a, b) => a.timeUs - b.timeUs);

  // Copy scene switches with exact integer microseconds.
  project.sceneSwitches = manifest.sceneSwitches
    .map<SceneSwitchEvent>((sw) => ({
      id: sw.id,
      timeUs: Math.min(totalDurationUs, toIntUs(sw.timeUs)),
      sceneId: sw.sceneId,
      sceneName: sw.sceneName,
    }))
    .sort((a, b) => a.timeUs - b.timeUs);

  return { project, warnings };
}
