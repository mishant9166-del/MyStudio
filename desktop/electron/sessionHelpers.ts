import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';

/** Default free-space reserve (2 GB): stop ISO recorders before low disk can threaten main recording. */
export const DEFAULT_ISO_MIN_FREE_BYTES = 2 * 1024 * 1024 * 1024;

export interface IsoDiskCheckResult {
  stopIso: boolean;
  freeBytes: number;
  minFreeBytes: number;
  warning?: string;
}

export function shouldStopIsoForDiskSpace(
  freeBytes: number,
  minFreeBytes = DEFAULT_ISO_MIN_FREE_BYTES
): IsoDiskCheckResult {
  if (!Number.isFinite(freeBytes) || freeBytes < 0) {
    return {
      stopIso: false,
      freeBytes: 0,
      minFreeBytes,
    };
  }
  if (freeBytes < minFreeBytes) {
    const freeGb = (freeBytes / (1024 * 1024 * 1024)).toFixed(2);
    const minGb = (minFreeBytes / (1024 * 1024 * 1024)).toFixed(2);
    return {
      stopIso: true,
      freeBytes,
      minFreeBytes,
      warning: `Low disk space (${freeGb} GB free, minimum ${minGb} GB reserved). ISO recording stopped to protect the main recording.`,
    };
  }
  return {
    stopIso: false,
    freeBytes,
    minFreeBytes,
  };
}

export function getFreeDiskBytes(targetPath: string): number {
  const dir = fs.existsSync(targetPath) ? targetPath : path.dirname(targetPath);
  const stats = fs.statfsSync(dir);
  return Number(stats.bavail) * Number(stats.bsize);
}

/**
 * Builds FFmpeg stream-copy arguments to remux recorded WebM files so duration/seek cues are written.
 */
export function buildRemuxWebmArgs(inputPath: string, outputPath: string): string[] {
  return ['-y', '-i', inputPath, '-c', 'copy', '-map', '0', outputPath];
}

export interface RemuxResult {
  ok: boolean;
  inputPath: string;
  outputPath: string;
  error?: string;
  canceled?: boolean;
}

/**
 * Remuxes a recorded ISO WebM file in the background using stream copy (-c copy).
 * Never deletes or overwrites the raw source file on failure.
 */
export function remuxIsoWebm(
  ffmpegPath: string,
  inputPath: string,
  outputPath: string,
  signal?: AbortSignal
): Promise<RemuxResult> {
  return new Promise((resolve) => {
    if (!fs.existsSync(inputPath)) {
      resolve({ ok: false, inputPath, outputPath, error: `Input ISO file not found: ${inputPath}` });
      return;
    }
    if (path.resolve(inputPath) === path.resolve(outputPath)) {
      resolve({ ok: false, inputPath, outputPath, error: 'Remux output path must differ from input file.' });
      return;
    }

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    const args = buildRemuxWebmArgs(inputPath, outputPath);
    const child = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = '';
    let canceled = false;

    const onAbort = () => {
      canceled = true;
      try {
        child.kill('SIGTERM');
      } catch {}
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    child.stderr?.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 8192) stderr = stderr.slice(-8192);
    });

    child.on('error', (err) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve({ ok: false, inputPath, outputPath, error: `Failed to start FFmpeg remux: ${err.message}` });
    });

    child.on('close', (code) => {
      if (signal) signal.removeEventListener('abort', onAbort);
      if (canceled) {
        try {
          if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath);
        } catch {}
        resolve({ ok: false, inputPath, outputPath, canceled: true, error: 'Remux canceled by user.' });
        return;
      }
      if (code !== 0) {
        resolve({
          ok: false,
          inputPath,
          outputPath,
          error: `FFmpeg remux failed (exit ${code}): ${stderr.trim() || 'unknown error'}`,
        });
        return;
      }
      resolve({ ok: true, inputPath, outputPath });
    });
  });
}

export function saveSessionManifestAtomic(manifestPath: string, manifest: unknown): void {
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tmpPath = `${manifestPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tmpPath, manifestPath);
}

export function loadSessionManifest<T = unknown>(manifestPath: string): T {
  const raw = fs.readFileSync(manifestPath, 'utf8');
  return JSON.parse(raw) as T;
}

export interface GlobalHotkeyRegistrar {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
}

export interface HotkeyRegistrationResult {
  ok: boolean;
  accelerator: string;
  error?: string;
}

/**
 * Registers the global Mark Moment shortcut (works even when the app window isn't focused).
 * Returns a clear warning/error message if registration fails (e.g., conflict with another app).
 */
export function registerMarkerHotkey(
  registrar: GlobalHotkeyRegistrar,
  accelerator: string,
  onTrigger: () => void
): HotkeyRegistrationResult {
  const clean = accelerator.trim();
  if (!clean) {
    return { ok: false, accelerator: clean, error: 'Marker hotkey cannot be empty.' };
  }
  try {
    const ok = registrar.register(clean, onTrigger);
    if (!ok) {
      return {
        ok: false,
        accelerator: clean,
        error: `Could not register global hotkey "${clean}". Another app may already be using it — choose a different shortcut.`,
      };
    }
    return { ok: true, accelerator: clean };
  } catch (err) {
    return {
      ok: false,
      accelerator: clean,
      error: `Failed to register global hotkey "${clean}": ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
