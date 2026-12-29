import type { EditorProject } from './schema';

export const PROXY_TARGET_SHORT_EDGE_PX = 540;
export const PROXY_VIDEO_BITRATE_KBPS = 1500;
export const PROXY_AUDIO_BITRATE_KBPS = 128;
export const PROXY_MIN_FREE_DISK_BUFFER_BYTES = 200 * 1024 * 1024; // 200 MB headroom

export interface ProxyProgressEvent {
  mediaId: string;
  status: 'queued' | 'processing' | 'ready' | 'paused' | 'canceled' | 'error';
  percent: number;
  proxyPath?: string;
  error?: string;
}

export function buildProxyCacheKey(
  mediaId: string,
  fileSizeBytes: number,
  mtimeMs: number
): string {
  const safeId = mediaId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'media';
  const safeSize = Math.max(0, Math.trunc(fileSizeBytes));
  const safeMtime = Math.max(0, Math.trunc(mtimeMs));
  return `proxy_${safeId}_${safeSize}_${safeMtime}.mp4`;
}

export function estimateProxySizeBytes(
  durationUs: number,
  videoBitrateKbps = PROXY_VIDEO_BITRATE_KBPS,
  audioBitrateKbps = PROXY_AUDIO_BITRATE_KBPS
): number {
  const durationSec = Math.max(1, durationUs / 1_000_000);
  const totalBytesPerSec = ((videoBitrateKbps + audioBitrateKbps) * 1000) / 8;
  return Math.ceil(durationSec * totalBytesPerSec * 1.15);
}

export function shouldPauseProxies(flags: {
  studioRecording: boolean;
  studioStreaming: boolean;
  voiceRecording: boolean;
  exporting: boolean;
}): boolean {
  return Boolean(
    flags.studioRecording ||
      flags.studioStreaming ||
      flags.voiceRecording ||
      flags.exporting
  );
}

export function checkProxyDiskSpace(
  freeBytes: number | null,
  estimatedBytes: number
): { ok: boolean; reason?: string } {
  if (freeBytes === null || !Number.isFinite(freeBytes)) {
    return { ok: true };
  }
  const required = Math.max(0, estimatedBytes) + PROXY_MIN_FREE_DISK_BUFFER_BYTES;
  if (freeBytes < required) {
    const needMb = Math.ceil(required / (1024 * 1024));
    const haveMb = Math.floor(freeBytes / (1024 * 1024));
    return {
      ok: false,
      reason: `Not enough disk space for proxy generation (need ~${needMb} MB including buffer, have ${haveMb} MB free).`,
    };
  }
  return { ok: true };
}

/**
 * Builds LGPL FFmpeg arguments for generating a 540p edit proxy.
 * - Preserves original timestamps using `-fps_mode passthrough` (never deprecated `-vsync`, never forces CFR).
 * - Scales proportionally with even dimensions while preserving landscape/portrait orientation.
 * - Uses LGPL `libopenh264` with short GOP for responsive scrubbing.
 */
export function buildProxyFfmpegArgs(
  inputPath: string,
  outputPartialPath: string,
  options?: { hasAudio?: boolean }
): string[] {
  const hasAudio = options?.hasAudio !== false;
  const scaleFilter = `scale='if(gte(iw,ih),-2,min(${PROXY_TARGET_SHORT_EDGE_PX},iw))':'if(gte(iw,ih),min(${PROXY_TARGET_SHORT_EDGE_PX},ih),-2)'`;

  const args: string[] = [
    '-y',
    '-hide_banner',
    '-i', inputPath,
    '-map', '0:v:0',
  ];
  if (hasAudio) {
    args.push('-map', '0:a:0?');
  }
  args.push(
    '-vf', scaleFilter,
    '-fps_mode', 'passthrough',
    '-c:v', 'libopenh264',
    '-b:v', `${PROXY_VIDEO_BITRATE_KBPS}k`,
    '-g', '15',
    '-pix_fmt', 'yuv420p'
  );
  if (hasAudio) {
    args.push(
      '-c:a', 'aac',
      '-b:a', `${PROXY_AUDIO_BITRATE_KBPS}k`,
      '-ar', '48000'
    );
  } else {
    args.push('-an');
  }
  args.push(
    '-movflags', '+faststart',
    '-progress', 'pipe:1',
    '-nostats',
    outputPartialPath
  );
  return args;
}

/**
 * Resolves the media path used for editor PREVIEW playback only.
 * Export NEVER calls this helper — export always reads `MediaAsset.filePath`.
 */
export function resolvePreviewMediaPath(
  originalPath: string,
  mediaId: string,
  proxyPaths: Record<string, string> | undefined,
  useProxies: boolean
): string {
  if (useProxies && proxyPaths && proxyPaths[mediaId]) {
    return proxyPaths[mediaId];
  }
  return originalPath;
}

/**
 * Safety assertion verifying no project MediaAsset ever points to a generated proxy file.
 */
export function assertExportUsesOriginalPaths(
  project: EditorProject,
  proxyPaths: Record<string, string>
): boolean {
  const proxySet = new Set(Object.values(proxyPaths).map((p) => p.toLowerCase()));
  return project.media.every((m) => !proxySet.has(m.filePath.toLowerCase()));
}
