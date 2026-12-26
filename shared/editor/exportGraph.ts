import { buildFfmpegLayoutFilter, getOverlayPipRect } from './layout';
import { getClipDurationUs, type EditorProject, type MediaAsset, type TimelineClip, type TimelineTrack } from './schema';
import { US_PER_SECOND, type RationalFps, type TimeUs } from './time';

export const LGPL_H264_ENCODER_CHAIN = [
  'h264_qsv',
  'h264_nvenc',
  'h264_amf',
  'h264_mf',
  'libopenh264',
] as const;

export interface ExportOptions {
  outputPath: string;
  width: number;
  height: number;
  fps: RationalFps;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  preferredEncoder?: string;
}

export interface ExportPlan {
  totalDurationUs: TimeUs;
  estimatedBytes: number;
  inputArgs: string[];
  filterScript: string;
  hasAudioOutput: boolean;
  encoderChain: string[];
}

export interface ExportProgressInfo {
  percent: number;
  outTimeUs: TimeUs;
  speed?: string;
}

function usToSecStr(us: TimeUs): string {
  const safe = Math.max(0, Math.round(us));
  const secs = Math.floor(safe / US_PER_SECOND);
  const frac = String(safe % US_PER_SECOND).padStart(6, '0');
  return `${secs}.${frac}`;
}

function normalizeForCompare(filePath: string): string {
  return filePath.replace(/\\/g, '/').replace(/\/+$/g, '').toLowerCase();
}

export function isSourceFilePath(project: EditorProject, targetPath: string): boolean {
  const normTarget = normalizeForCompare(targetPath);
  return project.media.some((m) => normalizeForCompare(m.filePath) === normTarget);
}

export function estimateExportSizeBytes(
  durationUs: TimeUs,
  videoBitrateKbps: number,
  audioBitrateKbps: number
): number {
  const durationSec = Math.max(0, durationUs) / US_PER_SECOND;
  const totalBitsPerSec = Math.max(0, videoBitrateKbps + audioBitrateKbps) * 1000;
  // Add 3% container/muxing overhead
  return Math.ceil((totalBitsPerSec / 8) * durationSec * 1.03);
}

export function parseFfmpegProgressLine(
  line: string,
  totalDurationUs: TimeUs
): Partial<ExportProgressInfo> | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('out_time_us=')) {
    const raw = Number(trimmed.slice('out_time_us='.length));
    if (Number.isFinite(raw) && raw >= 0) {
      const outTimeUs = Math.round(raw);
      const percent =
        totalDurationUs > 0
          ? Math.max(0, Math.min(100, Math.round((outTimeUs / totalDurationUs) * 100)))
          : 0;
      return { outTimeUs, percent };
    }
  }
  if (trimmed.startsWith('speed=')) {
    return { speed: trimmed.slice('speed='.length).trim() };
  }
  if (trimmed === 'progress=end') {
    return { percent: 100, outTimeUs: totalDurationUs };
  }
  return null;
}

export function getExportEncoderChain(preferred?: string): string[] {
  const ordered = [
    ...(preferred ? [preferred] : []),
    ...LGPL_H264_ENCODER_CHAIN,
  ];
  return Array.from(new Set(ordered));
}

function trackDbToLinear(tenthsDb: number): number {
  return Math.pow(10, tenthsDb / 200);
}

/**
 * Builds an FFmpeg 8.1-compatible filter script (for `-/filter_complex <file>`)
 * matching EditorPreview layout, V1/V2/V3/V4+ PiP overlays, audio mixing,
 * mutes, signed sync offsets, VFR normalization, image clips, gaps, and mixed sample rates.
 */
export function buildExportPlan(
  projectSnapshot: EditorProject,
  options: ExportOptions
): ExportPlan {
  const clips = projectSnapshot.clips;
  if (clips.length === 0) {
    throw new Error('Cannot export an empty timeline. Add at least one clip first.');
  }
  if (isSourceFilePath(projectSnapshot, options.outputPath)) {
    throw new Error('Export output path cannot overwrite a source recording file.');
  }

  const totalDurationUs = clips.reduce(
    (max, c) => Math.max(max, c.timelineStartUs + getClipDurationUs(c)),
    0
  );
  if (totalDurationUs <= 0) {
    throw new Error('Timeline duration must be greater than zero.');
  }

  const fpsNum = options.fps.num;
  const fpsDen = options.fps.den;
  const fpsExpr = `${fpsNum}/${fpsDen}`;
  const outW = options.width;
  const outH = options.height;

  const mediaMap = new Map<string, MediaAsset>(projectSnapshot.media.map((m) => [m.id, m]));
  const trackMap = new Map<string, TimelineTrack>(projectSnapshot.tracks.map((t) => [t.id, t]));

  // Register each unique media file once as an FFmpeg input
  const mediaInputIdx = new Map<string, number>();
  const inputArgs: string[] = [];
  for (const clip of clips) {
    if (mediaInputIdx.has(clip.mediaId)) continue;
    const asset = mediaMap.get(clip.mediaId);
    if (!asset) {
      throw new Error(`Clip "${clip.id}" references missing media "${clip.mediaId}".`);
    }
    const idx = mediaInputIdx.size;
    mediaInputIdx.set(asset.id, idx);
    if (asset.kind === 'image') {
      inputArgs.push('-loop', '1', '-t', usToSecStr(totalDurationUs), '-i', asset.filePath);
    } else {
      inputArgs.push('-i', asset.filePath);
    }
  }

  // Count how many times each media input's video/audio streams will be consumed
  const videoUseCount = new Map<string, number>();
  const audioUseCount = new Map<string, number>();

  const videoTracks = projectSnapshot.tracks.filter((t) => t.kind === 'video');
  const baseTrack = videoTracks.find((t) => t.id === 'track-v1') ?? videoTracks[0] ?? null;
  const overlayTracks = videoTracks.filter((t) => baseTrack && t.id !== baseTrack.id);

  type ClipRenderItem = { clip: TimelineClip; track: TimelineTrack; asset: MediaAsset; slotIdx: number };
  const activeVideoItems: ClipRenderItem[] = [];
  const activeAudioItems: ClipRenderItem[] = [];

  for (const clip of clips) {
    const track = trackMap.get(clip.trackId);
    const asset = mediaMap.get(clip.mediaId);
    if (!track || !asset) continue;

    if (track.kind === 'video' && (asset.kind === 'video' || asset.kind === 'image')) {
      const slotIdx = track.id === baseTrack?.id ? -1 : overlayTracks.findIndex((t) => t.id === track.id);
      activeVideoItems.push({ clip, track, asset, slotIdx });
      videoUseCount.set(asset.id, (videoUseCount.get(asset.id) ?? 0) + 1);
    }

    const linearGain = (clip.volumeBp / 10000) * trackDbToLinear(track.volumeTenthsDb);
    const hasAudibleStream =
      !track.muted &&
      linearGain > 0 &&
      (asset.kind === 'audio' || (asset.kind === 'video' && asset.hasAudio !== false));

    if (hasAudibleStream) {
      activeAudioItems.push({ clip, track, asset, slotIdx: -1 });
      audioUseCount.set(asset.id, (audioUseCount.get(asset.id) ?? 0) + 1);
    }
  }

  // Build split / asplit fan-out pads so FFmpeg 8.1 handles 200+ cuts referencing the same file cleanly
  const filterLines: string[] = [];
  const nextVideoPad = new Map<string, number>();
  const nextAudioPad = new Map<string, number>();

  for (const [mediaId, count] of videoUseCount.entries()) {
    const inIdx = mediaInputIdx.get(mediaId)!;
    if (count > 1) {
      const outs = Array.from({ length: count }, (_, i) => `[vsrc_${inIdx}_${i}]`).join('');
      filterLines.push(`[${inIdx}:v]split=${count}${outs}`);
    }
    nextVideoPad.set(mediaId, 0);
  }

  for (const [mediaId, count] of audioUseCount.entries()) {
    const inIdx = mediaInputIdx.get(mediaId)!;
    if (count > 1) {
      const outs = Array.from({ length: count }, (_, i) => `[asrc_${inIdx}_${i}]`).join('');
      filterLines.push(`[${inIdx}:a]asplit=${count}${outs}`);
    }
    nextAudioPad.set(mediaId, 0);
  }

  const takeVideoPad = (mediaId: string): string => {
    const inIdx = mediaInputIdx.get(mediaId)!;
    const count = videoUseCount.get(mediaId) ?? 1;
    if (count <= 1) return `[${inIdx}:v]`;
    const n = nextVideoPad.get(mediaId) ?? 0;
    nextVideoPad.set(mediaId, n + 1);
    return `[vsrc_${inIdx}_${n}]`;
  };

  const takeAudioPad = (mediaId: string): string => {
    const inIdx = mediaInputIdx.get(mediaId)!;
    const count = audioUseCount.get(mediaId) ?? 1;
    if (count <= 1) return `[${inIdx}:a]`;
    const n = nextAudioPad.get(mediaId) ?? 0;
    nextAudioPad.set(mediaId, n + 1);
    return `[asrc_${inIdx}_${n}]`;
  };

  // Base black canvas fills timeline gaps automatically
  filterLines.push(
    `color=c=black:s=${outW}x${outH}:r=${fpsExpr}:d=${usToSecStr(totalDurationUs)}[vbase0]`
  );
  let currentV = 'vbase0';
  let overlayStep = 1;

  // Order base track clips first, then overlay tracks
  const orderedVideoItems = [...activeVideoItems].sort((a, b) => {
    if (a.slotIdx === b.slotIdx) return a.clip.timelineStartUs - b.clip.timelineStartUs;
    return a.slotIdx - b.slotIdx;
  });

  for (const item of orderedVideoItems) {
    const { clip, track, asset, slotIdx } = item;
    const durUs = getClipDurationUs(clip);
    const totalOffsetUs = (track.syncOffsetUs ?? 0) + (asset.syncOffsetUs ?? 0);
    const effectiveInUs = Math.max(0, clip.sourceInUs + totalOffsetUs);
    const effectiveOutUs = Math.max(effectiveInUs + 1000, effectiveInUs + durUs);
    const tlStartSec = usToSecStr(clip.timelineStartUs);
    const tlEndSec = usToSecStr(clip.timelineStartUs + durUs);

    const rect =
      slotIdx < 0
        ? { x: 0, y: 0, width: outW, height: outH }
        : getOverlayPipRect(outW, outH, slotIdx);

    const srcPad = takeVideoPad(asset.id);
    const clipPad = `vclip_${overlayStep}`;
    const nextPad = `vbase_${overlayStep}`;
    const opacity = Math.max(0, Math.min(1, clip.opacityBp / 10000));
    const layoutFilter = buildFfmpegLayoutFilter(clip.layout, rect.width, rect.height);
    const trimPart =
      asset.kind === 'image'
        ? `trim=start=0:duration=${usToSecStr(durUs)}`
        : `trim=start=${usToSecStr(effectiveInUs)}:end=${usToSecStr(effectiveOutUs)}`;
    const alphaPart =
      opacity < 0.999
        ? `,format=yuva420p,colorchannelmixer=aa=${opacity.toFixed(4)}`
        : ',format=yuv420p';

    // Normalize VFR (e.g. WebM) to constant CFR and shift PTS to timeline start
    filterLines.push(
      `${srcPad}${trimPart},setpts=PTS-STARTPTS+${tlStartSec}/TB,fps=${fpsExpr},${layoutFilter}${alphaPart}[${clipPad}]`
    );
    filterLines.push(
      `[${currentV}][${clipPad}]overlay=x=${rect.x}:y=${rect.y}:eof_action=pass:enable='between(t,${tlStartSec},${tlEndSec})'[${nextPad}]`
    );
    currentV = nextPad;
    overlayStep++;
  }

  filterLines.push(`[${currentV}]format=yuv420p[vout]`);

  // Audio graph: normalize all audio inputs to 48 kHz stereo and mix with exact delays & gains
  const audioPadsToMix: string[] = [];
  let audioStep = 0;

  for (const item of activeAudioItems) {
    const { clip, track, asset } = item;
    const durUs = getClipDurationUs(clip);
    const totalOffsetUs = (track.syncOffsetUs ?? 0) + (asset.syncOffsetUs ?? 0);

    // Positive sync offset delays playback on timeline; negative offset advances source trim
    const delayMs = totalOffsetUs > 0 ? Math.round(totalOffsetUs / 1000) : 0;
    const effectiveInUs = totalOffsetUs < 0 ? clip.sourceInUs + Math.abs(totalOffsetUs) : clip.sourceInUs;
    const effectiveOutUs = Math.max(effectiveInUs + 1000, effectiveInUs + durUs);
    const tlDelayMs = Math.round(clip.timelineStartUs / 1000) + delayMs;
    const linearGain = (clip.volumeBp / 10000) * trackDbToLinear(track.volumeTenthsDb);

    const srcPad = takeAudioPad(asset.id);
    const aPad = `aclip_${audioStep++}`;
    const delayPart = tlDelayMs > 0 ? `,adelay=${tlDelayMs}:all=1` : '';

    filterLines.push(
      `${srcPad}atrim=start=${usToSecStr(effectiveInUs)}:end=${usToSecStr(effectiveOutUs)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,volume=${linearGain.toFixed(4)}${delayPart}[${aPad}]`
    );
    audioPadsToMix.push(`[${aPad}]`);
  }

  // Always include a silent bed matching totalDurationUs so output audio covers gaps cleanly
  filterLines.push(`anullsrc=r=48000:cl=stereo:d=${usToSecStr(totalDurationUs)}[asilence]`);
  const allMixPads = ['[asilence]', ...audioPadsToMix];
  filterLines.push(
    `${allMixPads.join('')}amix=inputs=${allMixPads.length}:duration=first:dropout_transition=0:normalize=0[aout]`
  );

  return {
    totalDurationUs,
    estimatedBytes: estimateExportSizeBytes(
      totalDurationUs,
      options.videoBitrateKbps,
      options.audioBitrateKbps
    ),
    inputArgs,
    filterScript: filterLines.join(';\n') + '\n',
    hasAudioOutput: true,
    encoderChain: getExportEncoderChain(options.preferredEncoder),
  };
}
