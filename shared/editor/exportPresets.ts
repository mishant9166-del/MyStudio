import type { EditorProject } from './schema';
import type { RationalFps } from './time';
import {
  clampExportBitrateMbps,
  resolveExportVideoBitrateMbps,
  type ExportQualityPreset,
} from './exportUi';
import { resolveExportSourceFps } from './exportGraph';

export type ExportPresetResolution =
  | { mode: 'match-project' }
  | { mode: 'fixed'; width: number; height: number };

export type ExportPresetFps =
  | { mode: 'match-source' }
  | { mode: 'fixed'; num: number; den: number };

export interface ExportPresetSettings {
  format: 'mp4' | 'gif';
  resolution: ExportPresetResolution;
  fps: ExportPresetFps;
  qualityPreset: ExportQualityPreset;
  customBitrateMbps: number;
  audioBitrateKbps: number;
  burnCaptions: boolean;
}

export interface ExportPreset {
  id: string;
  name: string;
  builtin: boolean;
  settings: ExportPresetSettings;
}

export const SUPPORTED_MP4_RESOLUTIONS: ReadonlyArray<{ width: number; height: number }> = [
  { width: 1080, height: 1920 },
  { width: 720, height: 1280 },
  { width: 1920, height: 1080 },
  { width: 1280, height: 720 },
  { width: 3840, height: 2160 },
  { width: 1080, height: 1080 },
];

export const SUPPORTED_GIF_RESOLUTIONS: ReadonlyArray<{ width: number; height: number }> = [
  { width: 854, height: 480 },
  { width: 640, height: 360 },
  { width: 1280, height: 720 },
  { width: 480, height: 854 },
  { width: 480, height: 480 },
];

export const SUPPORTED_MP4_FPS: ReadonlyArray<RationalFps> = [
  { num: 50, den: 1 },
  { num: 30, den: 1 },
  { num: 60, den: 1 },
  { num: 24, den: 1 },
];

export const SUPPORTED_GIF_FPS: ReadonlyArray<RationalFps> = [
  { num: 10, den: 1 },
  { num: 25, den: 2 },
  { num: 15, den: 1 },
  { num: 20, den: 1 },
  { num: 24, den: 1 },
  { num: 25, den: 1 },
];

export const SUPPORTED_AUDIO_BITRATES_KBPS: ReadonlyArray<number> = [128, 192, 256, 320];

const VALID_QUALITY_PRESETS: ReadonlySet<string> = new Set([
  'small',
  'recommended',
  'high',
  'custom',
]);

/** Read-only built-in export presets using only settings the exporter really supports. */
export const BUILT_IN_EXPORT_PRESETS: ReadonlyArray<ExportPreset> = Object.freeze([
  {
    id: 'youtube-1080p',
    name: 'YouTube 1080p (Recommended)',
    builtin: true,
    settings: {
      format: 'mp4',
      resolution: { mode: 'fixed', width: 1920, height: 1080 },
      fps: { mode: 'match-source' },
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: false,
    },
  },
  {
    id: 'youtube-4k',
    name: 'YouTube 4K UHD',
    builtin: true,
    settings: {
      format: 'mp4',
      resolution: { mode: 'fixed', width: 3840, height: 2160 },
      fps: { mode: 'match-source' },
      qualityPreset: 'high',
      customBitrateMbps: 16,
      audioBitrateKbps: 192,
      burnCaptions: false,
    },
  },
  {
    id: 'shorts-9x16',
    name: 'Shorts / Reels (9:16 1080p)',
    builtin: true,
    settings: {
      format: 'mp4',
      resolution: { mode: 'fixed', width: 1080, height: 1920 },
      fps: { mode: 'fixed', num: 30, den: 1 },
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: false,
    },
  },
  {
    id: 'compact-720p',
    name: 'Compact Share (720p)',
    builtin: true,
    settings: {
      format: 'mp4',
      resolution: { mode: 'fixed', width: 1280, height: 720 },
      fps: { mode: 'match-source' },
      qualityPreset: 'small',
      customBitrateMbps: 4,
      audioBitrateKbps: 128,
      burnCaptions: false,
    },
  },
  {
    id: 'gif-480p-15',
    name: 'GIF Loop (480p, 15 fps)',
    builtin: true,
    settings: {
      format: 'gif',
      resolution: { mode: 'fixed', width: 854, height: 480 },
      fps: { mode: 'fixed', num: 15, den: 1 },
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: false,
    },
  },
]);

export function validateExportPresetSettings(
  raw: unknown
): { ok: true; settings: ExportPresetSettings } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Preset settings must be an object.' };
  }
  const s = raw as Record<string, unknown>;
  if (s.format !== 'mp4' && s.format !== 'gif') {
    return { ok: false, error: `Unsupported format: ${String(s.format)}` };
  }
  const isGif = s.format === 'gif';

  // Resolution
  const res = s.resolution as Record<string, unknown> | undefined;
  if (!res || typeof res !== 'object') {
    return { ok: false, error: 'Missing resolution setting.' };
  }
  let validRes: ExportPresetResolution;
  if (res.mode === 'match-project') {
    validRes = { mode: 'match-project' };
  } else if (res.mode === 'fixed') {
    const w = res.width;
    const h = res.height;
    const allowed = isGif ? SUPPORTED_GIF_RESOLUTIONS : SUPPORTED_MP4_RESOLUTIONS;
    if (
      typeof w !== 'number' ||
      typeof h !== 'number' ||
      !allowed.some((a) => a.width === w && a.height === h)
    ) {
      return { ok: false, error: `Unsupported ${s.format.toUpperCase()} resolution: ${String(w)}x${String(h)}` };
    }
    validRes = { mode: 'fixed', width: w, height: h };
  } else {
    return { ok: false, error: `Invalid resolution mode: ${String(res.mode)}` };
  }

  // FPS
  const fps = s.fps as Record<string, unknown> | undefined;
  if (!fps || typeof fps !== 'object') {
    return { ok: false, error: 'Missing frame rate setting.' };
  }
  let validFps: ExportPresetFps;
  if (fps.mode === 'match-source') {
    if (isGif) {
      return { ok: false, error: 'GIF presets must use a fixed supported GIF frame rate.' };
    }
    validFps = { mode: 'match-source' };
  } else if (fps.mode === 'fixed') {
    const num = fps.num;
    const den = fps.den;
    const allowed = isGif ? SUPPORTED_GIF_FPS : SUPPORTED_MP4_FPS;
    if (
      typeof num !== 'number' ||
      typeof den !== 'number' ||
      !allowed.some((a) => a.num === num && a.den === den)
    ) {
      return { ok: false, error: `Unsupported ${s.format.toUpperCase()} frame rate: ${String(num)}/${String(den)}` };
    }
    validFps = { mode: 'fixed', num, den };
  } else {
    return { ok: false, error: `Invalid frame rate mode: ${String(fps.mode)}` };
  }

  if (typeof s.qualityPreset !== 'string' || !VALID_QUALITY_PRESETS.has(s.qualityPreset)) {
    return { ok: false, error: `Unsupported quality preset: ${String(s.qualityPreset)}` };
  }
  const customBitrateMbps =
    typeof s.customBitrateMbps === 'number' && Number.isFinite(s.customBitrateMbps)
      ? clampExportBitrateMbps(s.customBitrateMbps)
      : 8;

  if (
    typeof s.audioBitrateKbps !== 'number' ||
    !SUPPORTED_AUDIO_BITRATES_KBPS.includes(s.audioBitrateKbps)
  ) {
    return { ok: false, error: `Unsupported audio bitrate: ${String(s.audioBitrateKbps)} kbps` };
  }

  return {
    ok: true,
    settings: {
      format: s.format,
      resolution: validRes,
      fps: validFps,
      qualityPreset: s.qualityPreset as ExportQualityPreset,
      customBitrateMbps,
      audioBitrateKbps: s.audioBitrateKbps,
      burnCaptions: Boolean(s.burnCaptions),
    },
  };
}

export function validateUserPresetList(
  raw: unknown
): { ok: true; presets: ExportPreset[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: 'Presets file must contain a JSON array.' };
  }
  const out: ExportPreset[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') {
      return { ok: false, error: `Preset #${i + 1} is invalid.` };
    }
    const p = item as Record<string, unknown>;
    if (typeof p.id !== 'string' || !p.id.trim()) {
      return { ok: false, error: `Preset #${i + 1} is missing an id.` };
    }
    if (seenIds.has(p.id)) {
      return { ok: false, error: `Duplicate preset id: ${p.id}` };
    }
    if (BUILT_IN_EXPORT_PRESETS.some((b) => b.id === p.id)) {
      return { ok: false, error: `Preset id collides with a built-in preset: ${p.id}` };
    }
    if (typeof p.name !== 'string' || !p.name.trim()) {
      return { ok: false, error: `Preset #${i + 1} is missing a name.` };
    }
    const sCheck = validateExportPresetSettings(p.settings);
    if (!sCheck.ok) {
      return { ok: false, error: `Preset "${p.name}": ${sCheck.error}` };
    }
    seenIds.add(p.id);
    out.push({
      id: p.id.trim(),
      name: p.name.trim(),
      builtin: false,
      settings: sCheck.settings,
    });
  }
  return { ok: true, presets: out };
}

export function addUserPreset(
  userPresets: ReadonlyArray<ExportPreset>,
  name: string,
  settings: ExportPresetSettings,
  id?: string
): ExportPreset[] {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error('Preset name cannot be empty.');
  }
  const lower = trimmed.toLowerCase();
  if (
    BUILT_IN_EXPORT_PRESETS.some((p) => p.name.toLowerCase() === lower) ||
    userPresets.some((p) => p.name.toLowerCase() === lower)
  ) {
    throw new Error(`A preset named "${trimmed}" already exists.`);
  }
  const check = validateExportPresetSettings(settings);
  if (!check.ok) {
    throw new Error(check.error);
  }
  const nextId = id?.trim() || `user-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return [
    ...userPresets,
    {
      id: nextId,
      name: trimmed,
      builtin: false,
      settings: check.settings,
    },
  ];
}

export function renameUserPreset(
  presets: ReadonlyArray<ExportPreset>,
  id: string,
  newName: string
): ExportPreset[] {
  const target = presets.find((p) => p.id === id);
  if (!target) {
    throw new Error(`Preset "${id}" not found.`);
  }
  if (target.builtin) {
    throw new Error('Built-in presets are read-only and cannot be renamed.');
  }
  const trimmed = newName.trim();
  if (!trimmed) {
    throw new Error('Preset name cannot be empty.');
  }
  const lower = trimmed.toLowerCase();
  if (
    BUILT_IN_EXPORT_PRESETS.some((p) => p.name.toLowerCase() === lower) ||
    presets.some((p) => p.id !== id && p.name.toLowerCase() === lower)
  ) {
    throw new Error(`A preset named "${trimmed}" already exists.`);
  }
  return presets.map((p) => (p.id === id ? { ...p, name: trimmed } : p));
}

export function deleteUserPreset(
  presets: ReadonlyArray<ExportPreset>,
  id: string
): ExportPreset[] {
  const target = presets.find((p) => p.id === id);
  if (!target) {
    throw new Error(`Preset "${id}" not found.`);
  }
  if (target.builtin) {
    throw new Error('Built-in presets are read-only and cannot be deleted.');
  }
  return presets.filter((p) => p.id !== id);
}

/**
 * Checks whether a preset's aspect ratio matches the project's aspect ratio.
 * Prevents presets from silently stretching, cropping, or adding bars on mismatched projects.
 */
export function checkPresetAspectCompatibility(
  preset: ExportPreset,
  project: EditorProject
): { compatible: boolean; reason?: string } {
  const res = preset.settings.resolution;
  if (res.mode === 'match-project') return { compatible: true };
  const projW = project.settings.width;
  const projH = project.settings.height;
  if (!projW || !projH) return { compatible: true };

  const formatAspect = (w: number, h: number): string => {
    const r = w / h;
    if (Math.abs(r - 16 / 9) < 0.03) return '16:9';
    if (Math.abs(r - 9 / 16) < 0.03) return '9:16';
    if (Math.abs(r - 1) < 0.03) return '1:1';
    return `${w}×${h}`;
  };

  const presetRatio = res.width / res.height;
  const projRatio = projW / projH;
  if (Math.abs(presetRatio - projRatio) <= 0.02) {
    return { compatible: true };
  }

  const pLabel = formatAspect(res.width, res.height);
  const projLabel = formatAspect(projW, projH);
  return {
    compatible: false,
    reason: `Preset is ${pLabel} (${res.width}×${res.height}), but this project is ${projLabel} (${projW}×${projH}). Switch the project aspect ratio to ${pLabel} first to avoid bars, cropping, or framing changes.`,
  };
}

/**
 * Resolves a preset against the current project without ever modifying project aspect or framing.
 * Produces the exact same export parameters as choosing those same settings manually in ExportModal.
 */
export function resolvePresetToExportParams(
  preset: ExportPreset,
  project: EditorProject
): {
  format: 'mp4' | 'gif';
  width: number;
  height: number;
  fps: RationalFps;
  videoBitrateMbps: number;
  audioBitrateKbps: number;
  burnCaptions: boolean;
} {
  const s = preset.settings;
  const width = s.resolution.mode === 'match-project' ? project.settings.width : s.resolution.width;
  const height = s.resolution.mode === 'match-project' ? project.settings.height : s.resolution.height;
  const fps =
    s.fps.mode === 'match-source'
      ? resolveExportSourceFps(project)
      : { num: s.fps.num, den: s.fps.den };
  return {
    format: s.format,
    width,
    height,
    fps,
    videoBitrateMbps: resolveExportVideoBitrateMbps(s.qualityPreset, s.customBitrateMbps),
    audioBitrateKbps: s.audioBitrateKbps,
    burnCaptions: s.burnCaptions,
  };
}
