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
export type TranscriptLanguage = 'auto' | 'en' | 'hi';

export interface SourceTranscriptWord {
  id: string;
  mediaId: string;
  text: string;
  /** Exact integer microseconds relative to the start of the source file. */
  sourceStartUs: TimeUs;
  /** Exact integer microseconds relative to the start of the source file. */
  sourceEndUs: TimeUs;
  /** True when the user manually edited this word's text. */
  edited?: boolean;
}

export interface ProjectCaptionsSettings {
  enabled: boolean;
}

export type TextOverlayTemplate = 'title' | 'lower-third' | 'callout';
export type TextOverlayPosition = 'center' | 'bottom-left' | 'bottom-center' | 'top-center';
export type TextOverlayAnimation = 'none' | 'fade' | 'slide-up';

export interface TextOverlayItem {
  id: string;
  template: TextOverlayTemplate;
  text: string;
  subtitle?: string;
  timelineStartUs: TimeUs;
  durationUs: TimeUs;
  position: TextOverlayPosition;
  /** Base font size in pixels relative to a 1080px tall frame (or width on 9:16). */
  fontSize: number;
  /** Hex RGB string, e.g. "#FFFFFF" */
  textColor: string;
  /** Hex RGB string, e.g. "#0F172A" */
  bgColor: string;
  /** Background opacity in basis points: 0..10000 (10000 = 100% opaque). */
  bgOpacityBp: number;
  /** Accent bar hex RGB string (used by lower-third template), e.g. "#2563EB" */
  accentColor: string;
  animation: TextOverlayAnimation;
  /** In/out animation duration in integer microseconds (e.g. 350000 = 350ms). */
  animDurationUs: TimeUs;
}

export type TransitionType =
  | 'cross-dissolve'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'slide-down';

export interface TimelineTransition {
  id: string;
  trackId: string;
  fromClipId: string;
  toClipId: string;
  type: TransitionType;
  /** Transition duration in integer microseconds (100000..2000000). */
  durationUs: TimeUs;
  /** If true, user explicitly allowed pulling handle frames from removed footage across a cut. */
  allowRemovedHandle?: boolean;
}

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
  /** Optional display rotation metadata (0, 90, 180, or 270 degrees) for phone videos. */
  rotationDeg?: number;
  fps?: RationalFps;
  hasAudio?: boolean;
  /** Optional source-relative transcript words (no deleted flag; visibility derives from clips). */
  transcript?: SourceTranscriptWord[];
  /** Optional language setting used when transcribing this media. */
  transcriptLanguage?: TranscriptLanguage;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: TrackKind;
  muted: boolean;
  locked: boolean;
  /** Integer tenths of a dB (kept for backward compatibility with older v1 files). */
  volumeTenthsDb: number;
  /** Unified integer volume in basis points: 0..20000 (10000 = 100% / 0.0 dB). */
  volumeBp?: number;
  /** Signed per-track sync offset in integer microseconds (+ delays track, - advances track) */
  syncOffsetUs: TimeUs;
  /** Optional for backward compatibility with older v1 files; defaults true except background music (track-a2). */
  syncLocked?: boolean;
  /** Optional solo flag (applies across ALL tracks, including video track audio). */
  solo?: boolean;
  /** Optional basic noise reduction (uses highpass=f=80,afftdn=nf=-25 in both export and preview cache). */
  noiseReduction?: boolean;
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
  /** Optional fade in duration in integer microseconds. */
  fadeInUs?: TimeUs;
  /** Optional fade out duration in integer microseconds. */
  fadeOutUs?: TimeUs;
  layout: ClipLayout;
  /** Optional horizontal framing pan in basis points: -5000..5000 (0 = center). */
  panXBp?: number;
  /** Optional vertical framing pan in basis points: -5000..5000 (0 = center). */
  panYBp?: number;
  /** Optional zoom in basis points: 10000..30000 (10000 = 100%). */
  zoomBp?: number;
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
  /** Optional caption preview settings (kept additive under schemaVersion: 1). */
  captions?: ProjectCaptionsSettings;
  /** Optional titles, lower thirds, and callouts (additive under schemaVersion: 1). */
  textOverlays?: TextOverlayItem[];
  /** Optional video cut transitions (additive under schemaVersion: 1). */
  transitions?: TimelineTransition[];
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
      if (m.transcriptLanguage !== undefined && !['auto', 'en', 'hi'].includes(m.transcriptLanguage)) {
        errors.push(`Media "${m.id}" has invalid transcriptLanguage: ${String(m.transcriptLanguage)}.`);
      }
      if (m.transcript !== undefined) {
        if (!Array.isArray(m.transcript)) {
          errors.push(`Media "${m.id}" transcript must be an array.`);
        } else {
          for (const w of m.transcript) {
            if (!w || typeof w.id !== 'string' || !w.id) {
              errors.push(`Media "${m.id}" has transcript word with missing id.`);
              continue;
            }
            if (typeof w.text !== 'string') {
              errors.push(`Media "${m.id}" word "${w.id}" text must be a string.`);
            }
            try {
              assertTimeUs(w.sourceStartUs, `media[${m.id}].transcript[${w.id}].sourceStartUs`);
              assertTimeUs(w.sourceEndUs, `media[${m.id}].transcript[${w.id}].sourceEndUs`);
              if (w.sourceEndUs <= w.sourceStartUs) {
                errors.push(`Media "${m.id}" word "${w.id}" sourceEndUs must be greater than sourceStartUs.`);
              }
            } catch (err) {
              errors.push(err instanceof Error ? err.message : String(err));
            }
          }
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
      if (t.solo !== undefined && typeof t.solo !== 'boolean') {
        errors.push(`Track "${t.id}" solo must be a boolean.`);
      }
      if (t.noiseReduction !== undefined && typeof t.noiseReduction !== 'boolean') {
        errors.push(`Track "${t.id}" noiseReduction must be a boolean.`);
      }
      if (t.volumeBp !== undefined && (!Number.isInteger(t.volumeBp) || t.volumeBp < 0 || t.volumeBp > 20000)) {
        errors.push(`Track "${t.id}" volumeBp must be an integer between 0 and 20000.`);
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
      if (c.fadeInUs !== undefined) {
        try {
          assertTimeUs(c.fadeInUs, `clip[${c.id}].fadeInUs`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (c.fadeOutUs !== undefined) {
        try {
          assertTimeUs(c.fadeOutUs, `clip[${c.id}].fadeOutUs`);
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
      if (!['fit', 'fill', 'crop'].includes(c.layout)) {
        errors.push(`Clip "${c.id}" has invalid layout: ${String(c.layout)}.`);
      }
      if (c.panXBp !== undefined && (!Number.isInteger(c.panXBp) || c.panXBp < -5000 || c.panXBp > 5000)) {
        errors.push(`Clip "${c.id}" panXBp must be an integer between -5000 and 5000.`);
      }
      if (c.panYBp !== undefined && (!Number.isInteger(c.panYBp) || c.panYBp < -5000 || c.panYBp > 5000)) {
        errors.push(`Clip "${c.id}" panYBp must be an integer between -5000 and 5000.`);
      }
      if (c.zoomBp !== undefined && (!Number.isInteger(c.zoomBp) || c.zoomBp < 10000 || c.zoomBp > 30000)) {
        errors.push(`Clip "${c.id}" zoomBp must be an integer between 10000 and 30000.`);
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

  if (p.textOverlays !== undefined) {
    if (!Array.isArray(p.textOverlays)) {
      errors.push('Project textOverlays must be an array.');
    } else {
      const overlayIds = new Set<string>();
      for (const o of p.textOverlays) {
        if (!o?.id || overlayIds.has(o.id)) {
          errors.push(`Duplicate or missing textOverlay id: ${String(o?.id)}.`);
        }
        overlayIds.add(o.id);
        if (!['title', 'lower-third', 'callout'].includes(o.template)) {
          errors.push(`TextOverlay "${o.id}" has invalid template: ${String(o.template)}.`);
        }
        if (typeof o.text !== 'string') {
          errors.push(`TextOverlay "${o.id}" text must be a string.`);
        }
        try {
          assertTimeUs(o.timelineStartUs, `textOverlay[${o.id}].timelineStartUs`);
          assertTimeUs(o.durationUs, `textOverlay[${o.id}].durationUs`);
          assertTimeUs(o.animDurationUs, `textOverlay[${o.id}].animDurationUs`);
          if (o.durationUs <= 0) {
            errors.push(`TextOverlay "${o.id}" durationUs must be > 0.`);
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
        if (!Number.isInteger(o.bgOpacityBp) || o.bgOpacityBp < 0 || o.bgOpacityBp > 10000) {
          errors.push(`TextOverlay "${o.id}" bgOpacityBp must be an integer between 0 and 10000.`);
        }
      }
    }
  }

  if (p.transitions !== undefined) {
    if (!Array.isArray(p.transitions)) {
      errors.push('Project transitions must be an array.');
    } else {
      const trIds = new Set<string>();
      for (const tr of p.transitions) {
        if (!tr?.id || trIds.has(tr.id)) {
          errors.push(`Duplicate or missing transition id: ${String(tr?.id)}.`);
        }
        trIds.add(tr.id);
        if (!trackIds.has(tr.trackId)) {
          errors.push(`Transition "${tr.id}" references missing trackId "${tr.trackId}".`);
        }
        if (!clipIds.has(tr.fromClipId)) {
          errors.push(`Transition "${tr.id}" references missing fromClipId "${tr.fromClipId}".`);
        }
        if (!clipIds.has(tr.toClipId)) {
          errors.push(`Transition "${tr.id}" references missing toClipId "${tr.toClipId}".`);
        }
        if (
          !['cross-dissolve', 'slide-left', 'slide-right', 'slide-up', 'slide-down'].includes(
            tr.type
          )
        ) {
          errors.push(`Transition "${tr.id}" has invalid type: ${String(tr.type)}.`);
        }
        try {
          assertTimeUs(tr.durationUs, `transition[${tr.id}].durationUs`);
          if (tr.durationUs <= 0) {
            errors.push(`Transition "${tr.id}" durationUs must be > 0.`);
          }
        } catch (err) {
          errors.push(err instanceof Error ? err.message : String(err));
        }
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
