import { execFile, type ChildProcess } from 'child_process';
import fs from 'fs';

export interface FrameExtractRequest {
  filePath: string;
  sourceTimeUs: number;
  heightPx?: number;
  widthPx?: number;
  requestId?: string;
}

export interface FrameExtractResult {
  ok: boolean;
  dataUrl?: string;
  byteSize?: number;
  durationMs?: number;
  denied?: boolean;
  paused?: boolean;
  canceled?: boolean;
  failed?: boolean;
  placeholder?: boolean;
  error?: string;
}

export interface FrameExtractorDeps {
  getFfmpegPath: () => string;
  isAllowedPath: (filePath: string) => boolean;
  logWarn?: (scope: string, message: string) => void;
  maxConcurrent?: number;
  timeoutMs?: number;
}

interface PendingJob {
  req: FrameExtractRequest;
  requestId: string;
  resolve: (result: FrameExtractResult) => void;
}

export interface FrameExtractorController {
  extract(req: FrameExtractRequest): Promise<FrameExtractResult>;
  setPaused(paused: boolean): void;
  isPaused(): boolean;
  cancel(requestIdPrefix?: string): number;
  resetFailed(filePath?: string): void;
  getActiveCount(): number;
  getQueueLength(): number;
}

/**
 * Memory-only FFmpeg frame extractor with:
 * - Strict media allowlist check on every request
 * - Max concurrency (default 2)
 * - Immediate pause + kill of active child processes (Studio record/stream, voiceover, export)
 * - Cancellation by requestId prefix
 * - Once-only failure memoization & logging (returns placeholder immediately on repeat requests)
 * - Zero disk caching
 */
export function createFrameExtractor(deps: FrameExtractorDeps): FrameExtractorController {
  const maxConcurrent = Math.max(1, deps.maxConcurrent ?? 2);
  const timeoutMs = Math.max(1000, deps.timeoutMs ?? 12_000);

  let paused = false;
  const queue: PendingJob[] = [];
  const active = new Map<string, { child: ChildProcess; canceled: boolean; resolve: (r: FrameExtractResult) => void }>();
  const failedFiles = new Set<string>();

  const normalizeKey = (filePath: string) =>
    process.platform === 'win32' ? filePath.toLowerCase() : filePath;

  const markFailedOnce = (filePath: string, reason: string) => {
    const key = normalizeKey(filePath);
    if (!failedFiles.has(key)) {
      failedFiles.add(key);
      deps.logWarn?.('editor:get-frame', `Thumbnail failed for "${filePath}" (placeholder shown, won't retry): ${reason}`);
    }
  };

  const pump = () => {
    if (paused) return;
    while (active.size < maxConcurrent && queue.length > 0) {
      const job = queue.shift()!;
      startJob(job);
    }
  };

  const startJob = (job: PendingJob) => {
    const { req, requestId, resolve } = job;
    const ffmpegPath = deps.getFfmpegPath();
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      const msg = 'FFmpeg binary not found.';
      markFailedOnce(req.filePath, msg);
      resolve({ ok: false, failed: true, placeholder: true, error: msg });
      pump();
      return;
    }

    const seekSec = Math.max(0, Math.round(req.sourceTimeUs) / 1_000_000).toFixed(3);
    const scaleFilter =
      req.widthPx && req.widthPx > 0
        ? `scale=${Math.max(16, Math.round(req.widthPx))}:-2`
        : `scale=-2:${Math.max(16, Math.round(req.heightPx ?? 56))}`;

    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      seekSec,
      '-i',
      req.filePath,
      '-frames:v',
      '1',
      '-vf',
      scaleFilter,
      '-q:v',
      '5',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      '-',
    ];

    const startedAt = Date.now();
    const child = execFile(
      ffmpegPath,
      args,
      {
        encoding: 'buffer',
        maxBuffer: 4 * 1024 * 1024,
        timeout: timeoutMs,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const entry = active.get(requestId);
        active.delete(requestId);

        if (entry?.canceled) {
          resolve({ ok: false, canceled: true });
          pump();
          return;
        }

        const durationMs = Date.now() - startedAt;
        const buf = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
        if (error || buf.length === 0) {
          const stderrText = Buffer.isBuffer(stderr) ? stderr.toString('utf8').trim() : String(stderr || '').trim();
          const reason = stderrText || error?.message || 'No frame decoded';
          markFailedOnce(req.filePath, reason);
          resolve({
            ok: false,
            failed: true,
            placeholder: true,
            durationMs,
            error: reason,
          });
          pump();
          return;
        }

        const dataUrl = `data:image/jpeg;base64,${buf.toString('base64')}`;
        resolve({
          ok: true,
          dataUrl,
          byteSize: dataUrl.length,
          durationMs,
        });
        pump();
      }
    );

    active.set(requestId, { child, canceled: false, resolve });
  };

  let seq = 0;

  return {
    extract(req: FrameExtractRequest): Promise<FrameExtractResult> {
      const filePath = String(req?.filePath || '');
      if (!filePath) {
        return Promise.resolve({ ok: false, denied: true, error: 'Missing file path.' });
      }
      // Condition #2: Check every requested file against the existing media allowlist.
      if (!deps.isAllowedPath(filePath)) {
        return Promise.resolve({
          ok: false,
          denied: true,
          error: 'Requested file is not in the media allowlist.',
        });
      }
      // Condition #4: If this file already failed once, show placeholder immediately (no retry, no repeat log).
      if (failedFiles.has(normalizeKey(filePath))) {
        return Promise.resolve({
          ok: false,
          failed: true,
          placeholder: true,
          error: 'Media previously failed to decode.',
        });
      }
      if (!fs.existsSync(filePath)) {
        markFailedOnce(filePath, 'File does not exist.');
        return Promise.resolve({
          ok: false,
          failed: true,
          placeholder: true,
          error: 'File does not exist.',
        });
      }
      // Condition #3: Do not extract while paused.
      if (paused) {
        return Promise.resolve({ ok: false, paused: true });
      }

      const requestId = req.requestId || `thumb-${++seq}`;
      return new Promise<FrameExtractResult>((resolve) => {
        queue.push({
          req: {
            ...req,
            filePath,
            sourceTimeUs: Number.isFinite(req.sourceTimeUs) ? Math.max(0, Math.round(req.sourceTimeUs)) : 0,
          },
          requestId,
          resolve,
        });
        pump();
      });
    },

    setPaused(nextPaused: boolean): void {
      const prev = paused;
      paused = Boolean(nextPaused);
      if (paused && !prev) {
        // Cancel all queued and active extractions immediately when pausing
        this.cancel();
      } else if (!paused && prev) {
        pump();
      }
    },

    isPaused(): boolean {
      return paused;
    },

    cancel(requestIdPrefix?: string): number {
      let canceledCount = 0;

      // Cancel matching queued jobs
      for (let i = queue.length - 1; i >= 0; i--) {
        if (!requestIdPrefix || queue[i].requestId.startsWith(requestIdPrefix)) {
          const [job] = queue.splice(i, 1);
          job.resolve({ ok: false, canceled: true });
          canceledCount++;
        }
      }

      // Kill matching active FFmpeg child processes
      for (const [id, entry] of active.entries()) {
        if (!requestIdPrefix || id.startsWith(requestIdPrefix)) {
          entry.canceled = true;
          try {
            entry.child.kill('SIGKILL');
          } catch {
            // Process may already have exited
          }
          canceledCount++;
        }
      }

      return canceledCount;
    },

    resetFailed(filePath?: string): void {
      if (!filePath) {
        failedFiles.clear();
        return;
      }
      failedFiles.delete(normalizeKey(filePath));
    },

    getActiveCount(): number {
      return active.size;
    },

    getQueueLength(): number {
      return queue.length;
    },
  };
}
