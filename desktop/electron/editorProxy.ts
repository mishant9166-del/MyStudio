import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { ProxyProgressEvent } from '../../shared/editor/dist';

export interface ProxyRequest {
  mediaId: string;
  filePath: string;
  durationUs: number;
  hasAudio?: boolean;
}

export interface ProxyResult {
  ok: boolean;
  proxyPath?: string;
  cached?: boolean;
  paused?: boolean;
  canceled?: boolean;
  error?: string;
}

export interface ProxyManagerDeps {
  getFfmpegPath: () => string;
  getCacheDir: () => string;
  registerAllowedPath: (filePath: string) => void;
  onProgress: (event: ProxyProgressEvent) => void;
  logWarn: (scope: string, message: string) => void;
}

function loadProxyHelpers() {
  const primary = path.join(__dirname, '../shared-editor');
  const resolved = fs.existsSync(primary) ? primary : path.join(__dirname, '../../../shared-editor');
  return require(resolved) as {
    buildProxyCacheKey: (mediaId: string, size: number, mtimeMs: number) => string;
    buildProxyFfmpegArgs: (input: string, outputPartial: string, opts?: { hasAudio?: boolean }) => string[];
    checkProxyDiskSpace: (freeBytes: number | null, estimatedBytes: number) => { ok: boolean; reason?: string };
    estimateProxySizeBytes: (durationUs: number) => number;
  };
}

function getFreeDiskBytes(dirPath: string): number | null {
  try {
    fs.mkdirSync(dirPath, { recursive: true });
    if (typeof (fs as any).statfsSync === 'function') {
      const s = (fs as any).statfsSync(dirPath);
      if (s && typeof s.bavail === 'number' && typeof s.bsize === 'number') {
        return s.bavail * s.bsize;
      }
    }
  } catch {}
  return null;
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

export function createProxyManager(deps: ProxyManagerDeps) {
  let paused = false;
  let activeMediaId: string | null = null;
  let activeProc: ChildProcess | null = null;
  let activePartialPath: string | null = null;
  let canceledIds = new Set<string>();
  const proxyPaths: Record<string, string> = {};

  function setPaused(nextPaused: boolean): void {
    paused = nextPaused;
    if (paused && activeProc) {
      if (activeMediaId) canceledIds.add(activeMediaId);
      try { activeProc.kill('SIGKILL'); } catch {}
      if (activePartialPath) safeUnlink(activePartialPath);
      if (activeMediaId) {
        deps.onProgress({ mediaId: activeMediaId, status: 'paused', percent: 0 });
      }
    }
  }

  function cancelProxy(mediaId: string): void {
    canceledIds.add(mediaId);
    if (activeMediaId === mediaId && activeProc) {
      try { activeProc.kill('SIGKILL'); } catch {}
      if (activePartialPath) safeUnlink(activePartialPath);
    }
  }

  function cancelAll(): void {
    if (activeMediaId) cancelProxy(activeMediaId);
  }

  function getStatus(): { paused: boolean; activeMediaId: string | null; proxyPaths: Record<string, string> } {
    return {
      paused,
      activeMediaId,
      proxyPaths: { ...proxyPaths },
    };
  }

  function clearAll(): void {
    cancelAll();
    const cacheDir = deps.getCacheDir();
    try {
      if (fs.existsSync(cacheDir)) {
        for (const entry of fs.readdirSync(cacheDir)) {
          if (entry.endsWith('.mp4')) safeUnlink(path.join(cacheDir, entry));
        }
      }
    } catch {}
    for (const k of Object.keys(proxyPaths)) delete proxyPaths[k];
  }

  async function generateProxyNow(req: ProxyRequest): Promise<ProxyResult> {
    if (paused) {
      deps.onProgress({ mediaId: req.mediaId, status: 'paused', percent: 0 });
      return { ok: false, paused: true, error: 'Proxy generation is paused while recording, streaming, or exporting.' };
    }

    if (!req.filePath || !fs.existsSync(req.filePath)) {
      const error = `Original file not found: "${req.filePath}"`;
      deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error });
      return { ok: false, error };
    }

    const ffmpeg = deps.getFfmpegPath();
    if (!ffmpeg || !fs.existsSync(ffmpeg)) {
      const error = 'Bundled FFmpeg is missing. Cannot generate proxy.';
      deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error });
      return { ok: false, error };
    }

    const helpers = loadProxyHelpers();
    const stats = fs.statSync(req.filePath);
    const cacheDir = deps.getCacheDir();
    fs.mkdirSync(cacheDir, { recursive: true });

    const cacheFileName = helpers.buildProxyCacheKey(req.mediaId, stats.size, stats.mtimeMs);
    const finalPath = path.join(cacheDir, cacheFileName);

    // Reuse existing cached proxy if valid and non-empty
    if (fs.existsSync(finalPath) && fs.statSync(finalPath).size > 0) {
      deps.registerAllowedPath(finalPath);
      proxyPaths[req.mediaId] = finalPath;
      deps.onProgress({ mediaId: req.mediaId, status: 'ready', percent: 100, proxyPath: finalPath });
      return { ok: true, proxyPath: finalPath, cached: true };
    }

    // Disk space check before starting
    const estimatedBytes = helpers.estimateProxySizeBytes(req.durationUs);
    const freeBytes = getFreeDiskBytes(cacheDir);
    const diskCheck = helpers.checkProxyDiskSpace(freeBytes, estimatedBytes);
    if (!diskCheck.ok) {
      deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error: diskCheck.reason });
      return { ok: false, error: diskCheck.reason };
    }

    const partialPath = `${finalPath}.partial.mp4`;
    safeUnlink(partialPath);
    canceledIds.delete(req.mediaId);

    const args = helpers.buildProxyFfmpegArgs(req.filePath, partialPath, {
      hasAudio: req.hasAudio,
    });

    activeMediaId = req.mediaId;
    activePartialPath = partialPath;
    deps.onProgress({ mediaId: req.mediaId, status: 'processing', percent: 0 });

    return new Promise<ProxyResult>((resolve) => {
      let stderrBuf = '';
      const proc = spawn(ffmpeg, args, { windowsHide: true });
      activeProc = proc;

      proc.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        const m = text.match(/out_time_us=(\d+)/);
        if (m && req.durationUs > 0) {
          const outUs = Number(m[1]);
          const pct = Math.max(0, Math.min(99, Math.round((outUs / req.durationUs) * 100)));
          deps.onProgress({ mediaId: req.mediaId, status: 'processing', percent: pct });
        }
      });

      proc.stderr?.on('data', (chunk: Buffer) => {
        stderrBuf = (stderrBuf + chunk.toString('utf8')).slice(-4000);
      });

      const finish = (res: ProxyResult) => {
        activeProc = null;
        activeMediaId = null;
        activePartialPath = null;
        resolve(res);
      };

      proc.on('error', (err) => {
        safeUnlink(partialPath);
        const error = `Proxy FFmpeg failed to start: ${err.message}`;
        deps.logWarn('editor:proxy', error);
        deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error });
        finish({ ok: false, error });
      });

      proc.on('close', (code) => {
        if (canceledIds.has(req.mediaId) || paused) {
          canceledIds.delete(req.mediaId);
          safeUnlink(partialPath);
          const status = paused ? 'paused' : 'canceled';
          deps.onProgress({ mediaId: req.mediaId, status, percent: 0 });
          finish({ ok: false, canceled: !paused, paused });
          return;
        }
        if (code !== 0 || !fs.existsSync(partialPath) || fs.statSync(partialPath).size === 0) {
          safeUnlink(partialPath);
          const error = `Proxy generation failed (exit ${code}): ${stderrBuf.trim().slice(-300)}`;
          deps.logWarn('editor:proxy', error);
          deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error });
          finish({ ok: false, error });
          return;
        }
        try {
          fs.renameSync(partialPath, finalPath);
          deps.registerAllowedPath(finalPath);
          proxyPaths[req.mediaId] = finalPath;
          deps.onProgress({ mediaId: req.mediaId, status: 'ready', percent: 100, proxyPath: finalPath });
          finish({ ok: true, proxyPath: finalPath });
        } catch (err) {
          safeUnlink(partialPath);
          const error = err instanceof Error ? err.message : String(err);
          deps.onProgress({ mediaId: req.mediaId, status: 'error', percent: 0, error });
          finish({ ok: false, error });
        }
      });
    });
  }

  return {
    generateProxyNow,
    cancelProxy,
    cancelAll,
    setPaused,
    getStatus,
    clearAll,
  };
}
