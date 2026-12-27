import type { MediaKind } from './schema';
import type { RationalFps, TimeUs } from './time';
import { US_PER_SECOND } from './time';

export const VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mkv', '.mov', '.avi', '.m4v', '.flv'] as const;
export const AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'] as const;
export const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'] as const;

export type MediaStatus = 'ok' | 'missing' | 'damaged' | 'unsupported';

export function getFileExtension(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const base = normalized.slice(normalized.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return '';
  return base.slice(dot).toLowerCase();
}

export function classifyMediaFile(filePath: string): MediaKind | null {
  const ext = getFileExtension(filePath);
  if ((VIDEO_EXTENSIONS as readonly string[]).includes(ext)) return 'video';
  if ((AUDIO_EXTENSIONS as readonly string[]).includes(ext)) return 'audio';
  if ((IMAGE_EXTENSIONS as readonly string[]).includes(ext)) return 'image';
  return null;
}

export function getFileBaseName(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.slice(normalized.lastIndexOf('/') + 1) || filePath;
}

/**
 * Parses FFmpeg stderr output to extract exact integer microsecond duration,
 * video resolution, rational fps, and audio stream presence.
 */
export function parseFfmpegMediaInfo(stderrText: string): {
  durationUs: TimeUs;
  width?: number;
  height?: number;
  rotationDeg?: 0 | 90 | 180 | 270;
  fps?: RationalFps;
  hasAudio: boolean;
} {
  let durationUs = 0;
  const durMatch = stderrText.match(/Duration:\s*(\d+):(\d+):(\d+)(?:\.(\d+))?/);
  if (durMatch) {
    const hours = Number(durMatch[1]);
    const mins = Number(durMatch[2]);
    const secs = Number(durMatch[3]);
    const fracRaw = (durMatch[4] || '').padEnd(6, '0').slice(0, 6);
    const micros = Number(fracRaw);
    durationUs = (hours * 3600 + mins * 60 + secs) * US_PER_SECOND + micros;
  }

  let width: number | undefined;
  let height: number | undefined;
  const resMatch = stderrText.match(/Video:.*?\s(\d{2,5})x(\d{2,5})(?:[\s,]|$)/);
  if (resMatch) {
    width = Number(resMatch[1]);
    height = Number(resMatch[2]);
  }

  let fps: RationalFps | undefined;
  const fpsMatch = stderrText.match(/(\d+(?:\.\d+)?)\s*fps/);
  if (fpsMatch) {
    const raw = Number(fpsMatch[1]);
    if (Math.abs(raw - 29.97) < 0.02) fps = { num: 30000, den: 1001 };
    else if (Math.abs(raw - 59.94) < 0.02) fps = { num: 60000, den: 1001 };
    else if (Math.abs(raw - 23.976) < 0.02) fps = { num: 24000, den: 1001 };
    else if (Number.isFinite(raw) && raw > 0) fps = { num: Math.round(raw), den: 1 };
  }

  let rotationDeg: 0 | 90 | 180 | 270 | undefined;
  const dmMatch = stderrText.match(/displaymatrix:\s*rotation of\s*(-?\d+(?:\.\d+)?)\s*degrees/i);
  const tagMatch = stderrText.match(/\brotate\s*:\s*(-?\d+(?:\.\d+)?)/i);
  const rawRot = dmMatch ? Number(dmMatch[1]) : tagMatch ? Number(tagMatch[1]) : NaN;
  if (Number.isFinite(rawRot)) {
    const norm = ((Math.round(rawRot / 90) * 90) % 360 + 360) % 360;
    if (norm === 0 || norm === 90 || norm === 180 || norm === 270) {
      rotationDeg = norm;
      // Swap stored raw dimensions to upright display dimensions (matching FFmpeg auto-rotate)
      if ((norm === 90 || norm === 270) && width && height) {
        const tmp = width;
        width = height;
        height = tmp;
      }
    }
  }

  const hasAudio = /Stream\s+#\d+:\d+.*Audio:/i.test(stderrText);

  return { durationUs, width, height, rotationDeg, fps, hasAudio };
}

/**
 * Downsamples signed 16-bit PCM mono samples into absolute (unnormalized) integer percentage peaks (0..100).
 * Supports up to 200,000 buckets so 30-minute+ files easily achieve >= 20 peaks/sec.
 */
export function computeWaveformPeaks(pcmSamples: Int16Array, bucketCount = 64): number[] {
  const safeBuckets = Math.max(1, Math.min(200_000, Math.trunc(bucketCount)));
  if (pcmSamples.length === 0) {
    return Array.from({ length: safeBuckets }, () => 0);
  }
  const peaks: number[] = [];
  const step = pcmSamples.length / safeBuckets;
  for (let i = 0; i < safeBuckets; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.min(pcmSamples.length, Math.floor((i + 1) * step)));
    let maxAbs = 0;
    for (let j = start; j < end; j++) {
      const abs = Math.abs(pcmSamples[j]);
      if (abs > maxAbs) maxAbs = abs;
    }
    peaks.push(Math.min(100, Math.round((maxAbs / 32768) * 100)));
  }
  return peaks;
}
