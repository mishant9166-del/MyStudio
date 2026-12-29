import type { EditorProject, MediaAsset, TimelineClip } from './schema';

export type ExportQualityPreset = 'small' | 'recommended' | 'high' | 'custom';

export const EXPORT_QUALITY_PRESETS: ReadonlyArray<{
  id: ExportQualityPreset;
  label: string;
  bitrateMbps?: number;
}> = [
  { id: 'small', label: 'Small (4 Mbps)', bitrateMbps: 4 },
  { id: 'recommended', label: 'Recommended (8 Mbps)', bitrateMbps: 8 },
  { id: 'high', label: 'High (16 Mbps)', bitrateMbps: 16 },
  { id: 'custom', label: 'Custom' },
];

export function clampExportBitrateMbps(mbps: number): number {
  if (!Number.isFinite(mbps)) return 8;
  return Math.max(1, Math.min(80, Math.round(mbps)));
}

/**
 * Resolves the exact video bitrate (Mbps) sent to the export engine for a given quality preset.
 */
export function resolveExportVideoBitrateMbps(
  preset: ExportQualityPreset,
  customMbps: number
): number {
  switch (preset) {
    case 'small':
      return 4;
    case 'recommended':
      return 8;
    case 'high':
      return 16;
    case 'custom':
      return clampExportBitrateMbps(customMbps);
  }
}

export interface EarliestVisualClipResult {
  clip: TimelineClip;
  media: MediaAsset;
  /** Exact source timestamp (trim-in point) for the preview frame. */
  sourceTimeUs: number;
}

/**
 * Finds the earliest video or image clip on the timeline (by `timelineStartUs`, tie-broken by `clip.id`),
 * NOT the first item in `project.clips`, and returns its trim-in source timestamp (`clip.sourceInUs`).
 */
export function findEarliestVisualClip(project: EditorProject): EarliestVisualClipResult | null {
  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const visualCandidates: Array<{ clip: TimelineClip; media: MediaAsset }> = [];

  for (const clip of project.clips) {
    const media = mediaMap.get(clip.mediaId);
    if (!media) continue;
    if (media.kind !== 'video' && media.kind !== 'image') continue;
    visualCandidates.push({ clip, media });
  }

  if (visualCandidates.length === 0) return null;

  visualCandidates.sort((a, b) => {
    if (a.clip.timelineStartUs !== b.clip.timelineStartUs) {
      return a.clip.timelineStartUs - b.clip.timelineStartUs;
    }
    return a.clip.id.localeCompare(b.clip.id);
  });

  const best = visualCandidates[0];
  return {
    clip: best.clip,
    media: best.media,
    sourceTimeUs: best.media.kind === 'image' ? 0 : Math.max(0, Math.round(best.clip.sourceInUs)),
  };
}
