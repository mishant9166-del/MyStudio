import {
  assertRationalFps,
  assertSignedTimeUs,
  assertTimeUs,
  type RationalFps,
  type TimeUs,
} from './time';

export const PROJECT_SCHEMA_VERSION = 1 as const;

export type MediaKind = 'video' | 'audio' | 'image';
export type TrackKind = 'video' | 'audio';
export type ClipLayout = 'fit' | 'fill' | 'crop';

export interface MediaAsset {
  id: string;
  name: string;
  filePath: string;
  kind: MediaKind;
  durationUs: TimeUs;
  /** Optional signed sync offset in integer microseconds (+ delays source, - advances source) */
  syncOffsetUs?: TimeUs;
  width?: number;
  height?: number;
  fps?: RationalFps;
  hasAudio?: boolean;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  locked: boolean;
  /** Integer tenths of a dB (e.g., 0 = 0.0 dB, -60 = -6.0 dB) to avoid float drift */
  volumeTenthsDb: number;
  /** Signed per-track sync offset in integer microseconds (+ delays track, - advances track) */
  syncOffsetUs: TimeUs;
  /** Optional for backward compatibility with older v1 files; defaults true except background music (track-a2). */
  syncLocked?: boolean;
}

export interface TimelineClip {
  id: string;
  trackId: string;
  mediaId: string;
  timelineStartUs: TimeUs;
  sourceInUs: TimeUs;
  sourceOutUs: TimeUs;
  /** Opacity in basis points: 0..10000 (10000 = 100%) */
  opacityBp: number;
  /** Linear gain in basis points: 0..20000 (10000 = 100%) */
  volumeBp: number;
  layout: ClipLayout;
}

export interface TimelineMarker {
  id: string;
  timeUs: TimeUs;
  label: string;
  color?: string;
}

export interface SceneSwitchEvent {
  id: string;
  timeUs: TimeUs;
  sceneId: string;
  sceneName: string;
}

export interface ProjectSettings {
  width: number;
  height: number;
  fps: RationalFps;
}

export interface EditorProject {
  schemaVersion: typeof PROJECT_SCHEMA_VERSION;
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  settings: ProjectSettings;
  media: MediaAsset[];
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  markers: TimelineMarker[];
  sceneSwitches: SceneSwitchEvent[];
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

export function isTrackSyncLocked(track: TimelineTrack): boolean {
  if (typeof track.syncLocked === 'boolean') return track.syncLocked;
  return track.id !== 'track-a2';
}

export function createDefaultTracks(): TimelineTrack[] {
  return [
    { id: 'track-v2', name: 'V2 Overlay', kind: 'video', muted: false, locked: false, volumeTenthsDb: 0, syncOffsetUs: 0, syncLocked: true },
    { id: 'track-v1', name: 'V1 Main Video', kind: 'video', muted: false, locked: false, volumeTenthsDb: 0, syncOffsetUs: 0, syncLocked: true },
    { id: 'track-a1', name: 'A1 Voiceover', kind: 'audio', muted: false, locked: false, volumeTenthsDb: 0, syncOffsetUs: 0, syncLocked: true },
    { id: 'track-a2', name: 'A2 Music', kind: 'audio', muted: false, locked: false, volumeTenthsDb: 0, syncOffsetUs: 0, syncLocked: false },
  ];
}

export function createEmptyProject(params: {
  id: string;
  name: string;
  nowIso?: string;
  settings?: Partial<ProjectSettings>;
}): EditorProject {
  const now = params.nowIso ?? new Date().toISOString();
  const settings: ProjectSettings = {
    width: params.settings?.width ?? 1920,
    height: params.settings?.height ?? 1080,
    fps: params.settings?.fps ?? { num: 30, den: 1 },
  };
  assertRationalFps(settings.fps);

  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    id: params.id,
    name: params.name,
    createdAt: now,
    updatedAt: now,
    settings,
    media: [],
    tracks: createDefaultTracks(),
    clips: [],
    markers: [],
    sceneSwitches: [],
  };
}

export function getClipDurationUs(clip: TimelineClip): TimeUs {
  return clip.sourceOutUs - clip.sourceInUs;
}

export function validateProject(input: unknown): ValidationResult {
  const errors: string[] = [];

  if (!input || typeof input !== 'object') {
    return { valid: false, errors: ['Project file is not a valid JSON object.'] };
  }

  const p = input as Partial<EditorProject>;

  if (p.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    errors.push(
      `Unsupported project schemaVersion: ${String(p.schemaVersion)} (expected ${PROJECT_SCHEMA_VERSION}).`
    );
  }
  if (!p.id || typeof p.id !== 'string') errors.push('Project is missing a valid string id.');
  if (!p.name || typeof p.name !== 'string') errors.push('Project is missing a valid string name.');
  if (!p.createdAt || typeof p.createdAt !== 'string') errors.push('Project is missing createdAt.');
  if (!p.updatedAt || typeof p.updatedAt !== 'string') errors.push('Project is missing updatedAt.');

  if (!p.settings || typeof p.settings !== 'object') {
    errors.push('Project is missing settings.');
  } else {
    if (!Number.isInteger(p.settings.width) || p.settings.width <= 0) {
      errors.push(`Invalid settings.width: ${String(p.settings.width)}.`);
    }
    if (!Number.isInteger(p.settings.height) || p.settings.height <= 0) {
      errors.push(`Invalid settings.height: ${String(p.settings.height)}.`);
    }
    try {
      assertRationalFps(p.settings.fps);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
    }
  }

  const mediaIds = new Set<string>();
  const mediaMap = new Map<string, MediaAsset>();
  if (!Array.isArray(p.media)) {
    errors.push('Project media must be an array.');
  } else {
    for (const m of p.media) {
      if (!m.id || mediaIds.has(m.id)) errors.push(`Duplicate or missing media id: ${String(m?.id)}.`);
      mediaIds.add(m.id);
      mediaMap.set(m.id, m);
      if (!m.filePath || typeof m.filePath !== 'string') {
        errors.push(`Media "${m.id}" is missing filePath.`);
      }
      if (!['video', 'audio', 'image'].includes(m.kind)) {
        errors.push(`Media "${m.id}" has invalid kind: ${String(m.kind)}.`);
      }
      try {
        assertTimeUs(m.durationUs, `media[${m.id}].durationUs`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
      if (m.syncOffsetUs !== undefined) {
        try {
          assertSignedTimeUs(m.syncOffsetUs, `media[${m.id}].syncOffsetUs`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (m.fps !== undefined) {
        try {
          assertRationalFps(m.fps);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  const trackIds = new Set<string>();
  if (!Array.isArray(p.tracks)) {
    errors.push('Project tracks must be an array.');
  } else {
    for (const t of p.tracks) {
      if (!t.id || trackIds.has(t.id)) errors.push(`Duplicate or missing track id: ${String(t?.id)}.`);
      trackIds.add(t.id);
      if (!['video', 'audio'].includes(t.kind)) {
        errors.push(`Track "${t.id}" has invalid kind: ${String(t.kind)}.`);
      }
      if (!Number.isInteger(t.volumeTenthsDb)) {
        errors.push(`Track "${t.id}" volumeTenthsDb must be an integer.`);
      }
      try {
        assertSignedTimeUs(t.syncOffsetUs, `track[${t.id}].syncOffsetUs`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
      if (t.syncLocked !== undefined && typeof t.syncLocked !== 'boolean') {
        errors.push(`Track "${t.id}" syncLocked must be a boolean.`);
      }
    }
  }

  const clipIds = new Set<string>();
  if (!Array.isArray(p.clips)) {
    errors.push('Project clips must be an array.');
  } else {
    for (const c of p.clips) {
      if (!c.id || clipIds.has(c.id)) errors.push(`Duplicate or missing clip id: ${String(c?.id)}.`);
      clipIds.add(c.id);
      if (!trackIds.has(c.trackId)) errors.push(`Clip "${c.id}" references missing trackId "${c.trackId}".`);
      if (!mediaIds.has(c.mediaId)) errors.push(`Clip "${c.id}" references missing mediaId "${c.mediaId}".`);
      try {
        assertTimeUs(c.timelineStartUs, `clip[${c.id}].timelineStartUs`);
        assertTimeUs(c.sourceInUs, `clip[${c.id}].sourceInUs`);
        assertTimeUs(c.sourceOutUs, `clip[${c.id}].sourceOutUs`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
      if (c.sourceOutUs <= c.sourceInUs) {
        errors.push(`Clip "${c.id}" sourceOutUs (${c.sourceOutUs}) must be greater than sourceInUs (${c.sourceInUs}).`);
      }
      const asset = mediaMap.get(c.mediaId);
      if (asset && asset.kind !== 'image' && c.sourceOutUs > asset.durationUs) {
        errors.push(
          `Clip "${c.id}" sourceOutUs (${c.sourceOutUs}) exceeds media duration (${asset.durationUs}).`
        );
      }
      if (!Number.isInteger(c.opacityBp) || c.opacityBp < 0 || c.opacityBp > 10000) {
        errors.push(`Clip "${c.id}" opacityBp must be an integer between 0 and 10000.`);
      }
      if (!Number.isInteger(c.volumeBp) || c.volumeBp < 0 || c.volumeBp > 20000) {
        errors.push(`Clip "${c.id}" volumeBp must be an integer between 0 and 20000.`);
      }
      if (!['fit', 'fill', 'crop'].includes(c.layout)) {
        errors.push(`Clip "${c.id}" has invalid layout: ${String(c.layout)}.`);
      }
    }
  }

  if (!Array.isArray(p.markers)) {
    errors.push('Project markers must be an array.');
  } else {
    for (const mk of p.markers) {
      if (!mk.id) errors.push('Marker is missing id.');
      try {
        assertTimeUs(mk.timeUs, `marker[${mk.id}].timeUs`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  if (!Array.isArray(p.sceneSwitches)) {
    errors.push('Project sceneSwitches must be an array.');
  } else {
    for (const sw of p.sceneSwitches) {
      if (!sw.id) errors.push('Scene switch is missing id.');
      if (!sw.sceneId) errors.push(`Scene switch "${sw.id}" is missing sceneId.`);
      try {
        assertTimeUs(sw.timeUs, `sceneSwitch[${sw.id}].timeUs`);
      } catch (err) {
        errors.push(err instanceof Error ? err.message : String(err));
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
