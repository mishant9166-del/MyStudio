export const LGPL_STREAM_ENCODERS = [
  'h264_videotoolbox',
  'h264_qsv',
  'h264_nvenc',
  'h264_amf',
  'h264_mf',
  'libopenh264',
] as const;

export const MAX_STREAM_BACKPRESSURE_BYTES = 2 * 1024 * 1024; // 2 MB cap prevents RAM growth on slow uploads
export const STREAM_STALL_TIMEOUT_MS = 10_000; // 10 seconds with no progress = stalled connection
export const STREAM_RECONNECT_DELAYS_MS = [2000, 4000, 8000, 15000, 15000] as const;

export interface RtmpFfmpegOptions {
  codec: string;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  rtmpUrl: string;
}

/**
 * Strips any stream key (raw, URL-encoded, or trailing path token) from logs and error text.
 */
export function redactStreamKey(text: string, streamKey: string): string {
  if (!text) return text;
  let result = text;
  if (streamKey && streamKey.length >= 3) {
    const escaped = streamKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'g'), '***REDACTED***');
    const encoded = encodeURIComponent(streamKey);
    if (encoded !== streamKey) {
      const encEscaped = encoded.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      result = result.replace(new RegExp(encEscaped, 'g'), '***REDACTED***');
    }
  }
  // Also redact any trailing token after /live2/ or /app/ style RTMP paths
  result = result.replace(/(rtmps?:\/\/[^\s"'\/]+\/[^\s"'\/]+\/)[^\s"'?]+/gi, '$1***REDACTED***');
  return result;
}

/**
 * Builds LGPL v3 FFmpeg 8.1 args for live RTMP/FLV streaming:
 * - Constant frame rate (`-fps_mode cfr`)
 * - Keyframe every 2 seconds (`-g fps*2`, `-keyint_min fps*2`)
 * - Controlled bitrate (`-b:v`, `-maxrate`, `-bufsize`)
 */
export function buildRtmpFfmpegArgs(opts: RtmpFfmpegOptions): string[] {
  const fps = Math.max(1, Math.min(120, Math.round(opts.fps || 30)));
  const gop = fps * 2; // keyframe every 2 seconds
  const vKbps = Math.max(300, Math.round(opts.videoBitrateKbps || 3000));
  const aKbps = Math.max(64, Math.round(opts.audioBitrateKbps || 128));

  return [
    '-hide_banner',
    '-nostats',
    '-fflags',
    '+genpts',
    '-i',
    'pipe:0',
    '-c:v',
    opts.codec,
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(fps),
    '-fps_mode',
    'cfr',
    '-g',
    String(gop),
    '-keyint_min',
    String(gop),
    '-b:v',
    `${vKbps}k`,
    '-maxrate',
    `${vKbps}k`,
    '-bufsize',
    `${vKbps * 2}k`,
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-b:a',
    `${aKbps}k`,
    '-progress',
    'pipe:1',
    '-f',
    'flv',
    opts.rtmpUrl,
  ];
}

export function getStreamEncoderChain(preferred?: string): string[] {
  const platformEncoders =
    process.platform === 'darwin'
      ? ['h264_videotoolbox', 'libopenh264']
      : ['h264_qsv', 'h264_nvenc', 'h264_amf', 'h264_mf', 'libopenh264'];
  return Array.from(
    new Set([...(preferred ? [preferred] : []), ...platformEncoders])
  );
}
