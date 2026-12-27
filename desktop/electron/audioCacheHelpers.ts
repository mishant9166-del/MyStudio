import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

/** Must match shared/editor/audio.ts NOISE_REDUCTION_FILTER & NR_DELAY_US exactly. */
export const NR_FFMPEG_FILTER = 'highpass=f=80,afftdn=nf=-25';
export const NR_DELAY_US = 28083;
export const NR_DELAY_SEC_STR = '0.028083';

export function buildNoiseReductionCacheKey(filePath: string, size: number, mtimeMs: number): string {
  const hash = crypto
    .createHash('sha256')
    .update(`${path.resolve(filePath)}|${size}|${Math.trunc(mtimeMs)}|${NR_FFMPEG_FILTER}|delay=${NR_DELAY_US}`)
    .digest('hex')
    .slice(0, 24);
  return `${hash}.nr.wav`;
}

export function buildNoiseReductionFfmpegArgs(
  inputPath: string,
  outputPath: string,
  durationUs?: number
): string[] {
  const durTrim =
    durationUs && durationUs > 0
      ? `:duration=${(Math.max(0, Math.round(durationUs)) / 1_000_000).toFixed(6)}`
      : '';
  return [
    '-y',
    '-i',
    inputPath,
    '-vn',
    '-af',
    `aresample=48000,aformat=sample_rates=48000:channel_layouts=stereo,${NR_FFMPEG_FILTER},apad=pad_dur=0.05,atrim=start=${NR_DELAY_SEC_STR}${durTrim},asetpts=PTS-STARTPTS`,
    '-c:a',
    'pcm_s16le',
    '-progress',
    'pipe:1',
    '-nostats',
    outputPath,
  ];
}

export interface NoiseReductionCacheResult {
  ok: boolean;
  cachePath?: string;
  cached?: boolean;
  canceled?: boolean;
  error?: string;
}

/**
 * Generates (or reuses) a cached 48 kHz stereo PCM WAV processed by highpass=f=80,afftdn=nf=-25.
 * Never modifies or overwrites the user's source file.
 */
export function generateNoiseReductionCache(params: {
  ffmpegPath: string;
  inputPath: string;
  cacheDir: string;
  durationUs: number;
  signal?: AbortSignal;
  onProgress?: (percent: number) => void;
}): Promise<NoiseReductionCacheResult> {
  const { ffmpegPath, inputPath, cacheDir, durationUs, signal, onProgress } = params;

  return new Promise((resolve) => {
    if (!fs.existsSync(inputPath)) {
      resolve({ ok: false, error: `Source file not found: ${inputPath}` });
      return;
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(inputPath);
    } catch (err) {
      resolve({ ok: false, error: `Could not read source file: ${err instanceof Error ? err.message : String(err)}` });
      return;
    }

    fs.mkdirSync(cacheDir, { recursive: true });
    const cachePath = path.join(cacheDir, buildNoiseReductionCacheKey(inputPath, stat.size, stat.mtimeMs));
    if (path.resolve(cachePath) === path.resolve(inputPath)) {
      resolve({ ok: false, error: 'Noise reduction cache path must differ from source file.' });
      return;
    }

    if (fs.existsSync(cachePath) && fs.statSync(cachePath).size > 44) {
      onProgress?.(100);
      resolve({ ok: true, cachePath, cached: true });
      return;
    }

    const tmpPath = `${cachePath}.tmp.wav`;
    const args = buildNoiseReductionFfmpegArgs(inputPath, tmpPath, durationUs);
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    let canceled = false;

    const cleanupTmp = () => {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
    };

    const onAbort = () => {
      canceled = true;
      try {
        child.kill('SIGTERM');
      } catch {}
    };

    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    child.stdout?.on('data', (chunk) => {
      const text = chunk.toString('utf8');
      for (const line of text.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (trimmed.startsWith('out_time_us=')) {
          const outUs = Number(trimmed.slice('out_time_us='.length));
          if (Number.isFinite(outUs) && durationUs > 0) {
            onProgress?.(Math.max(0, Math.min(99, Math.round((outUs / durationUs) * 100))));
          }
        }
      }
    });

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 4096) stderr = stderr.slice(-4096);
    });

    child.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      cleanupTmp();
      resolve({ ok: false, error: `Failed to start FFmpeg noise reduction: ${err.message}` });
    });

    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (canceled) {
        cleanupTmp();
        resolve({ ok: false, canceled: true, error: 'Noise reduction canceled.' });
        return;
      }
      if (code !== 0 || !fs.existsSync(tmpPath)) {
        cleanupTmp();
        resolve({
          ok: false,
          error: `Noise reduction failed (exit ${code}): ${stderr.trim() || 'unknown error'}`,
        });
        return;
      }
      try {
        fs.renameSync(tmpPath, cachePath);
        onProgress?.(100);
        resolve({ ok: true, cachePath, cached: false });
      } catch (err) {
        cleanupTmp();
        resolve({
          ok: false,
          error: `Failed to finalize noise reduction cache: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    });
  });
}
