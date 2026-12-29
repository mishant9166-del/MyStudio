import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  VIDEO_EXTENSIONS,
  classifyMediaFile,
  clearAutosave,
  computeWaveformPeaks,
  getFileBaseName,
  listRecoverableProjects,
  loadProject,
  parseFfmpegMediaInfo,
  readAutosave,
  saveProject,
  writeAutosave,
} from './loadSharedEditor';
import type { EditorProject, MediaAsset, MediaStatus } from '../../shared/editor/dist';
import type { FileLogger } from './logger';
import { globalMediaAllowlist } from './mediaProtocolHelpers';
import { createFrameExtractor, type FrameExtractRequest } from './editorThumbs';
import { loadUserPresets, saveUserPresetsAtomic } from './exportPresetsStore';
import { createProxyManager, type ProxyRequest } from './editorProxy';

export interface ProbedMediaResult {
  filePath: string;
  name: string;
  status: MediaStatus;
  error?: string;
  kind?: MediaAsset['kind'];
  durationUs: number;
  width?: number;
  height?: number;
  rotationDeg?: number;
  fps?: { num: number; den: number };
  hasAudio?: boolean;
  thumbnailDataUrl?: string | null;
  waveformPeaks?: number[];
  fileSizeBytes?: number;
  quickHash?: string;
}

const QUICK_HASH_EDGE_BYTES = 64 * 1024; // 64 KB start + 64 KB end (never reads middle of large files)

function computeQuickFileHash(filePath: string, fileSizeBytes: number): string | undefined {
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const hash = crypto.createHash('sha256');
    hash.update(String(fileSizeBytes));
    hash.update(':');
    const headLen = Math.min(QUICK_HASH_EDGE_BYTES, fileSizeBytes);
    if (headLen > 0) {
      const head = Buffer.allocUnsafe(headLen);
      const readHead = fs.readSync(fd, head, 0, headLen, 0);
      hash.update(head.subarray(0, readHead));
    }
    if (fileSizeBytes > QUICK_HASH_EDGE_BYTES) {
      const tailLen = Math.min(QUICK_HASH_EDGE_BYTES, fileSizeBytes - QUICK_HASH_EDGE_BYTES);
      if (tailLen > 0) {
        const tail = Buffer.allocUnsafe(tailLen);
        const readTail = fs.readSync(fd, tail, 0, tailLen, fileSizeBytes - tailLen);
        hash.update(tail.subarray(0, readTail));
      }
    }
    return hash.digest('hex');
  } catch {
    return undefined;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function getRecoveryDir(): string {
  return path.join(app.getPath('userData'), 'editor-recovery');
}

function getExportPresetsPath(): string {
  return path.join(app.getPath('userData'), 'export-presets.json');
}

function runExecFile(
  bin: string,
  args: string[],
  options: { encoding: 'buffer' | 'utf8'; maxBuffer?: number; timeout?: number }
): Promise<{ stdout: Buffer | string; stderr: string; error: Error | null }> {
  return new Promise((resolve) => {
    execFile(
      bin,
      args,
      {
        encoding: options.encoding,
        maxBuffer: options.maxBuffer ?? 10 * 1024 * 1024,
        timeout: options.timeout ?? 20_000,
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        const stderrText = Buffer.isBuffer(stderr) ? stderr.toString('utf8') : String(stderr || '');
        resolve({ stdout, stderr: stderrText, error: error ?? null });
      }
    );
  });
}

async function probeAndAnalyzeMedia(
  filePath: string,
  ffmpegPath: string,
  logger: FileLogger
): Promise<ProbedMediaResult> {
  const name = getFileBaseName(filePath);

  if (!filePath || !fs.existsSync(filePath)) {
    const error = `Source file is missing: "${filePath}"`;
    logger.warn('editor:probe-media', error);
    return { filePath, name, status: 'missing', error, durationUs: 0 };
  }

  let stats: fs.Stats;
  try {
    stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size === 0) {
      const error = `File is empty or damaged: "${name}"`;
      logger.warn('editor:probe-media', error);
      return { filePath, name, status: 'damaged', error, durationUs: 0 };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    logger.error('editor:probe-media', `Failed to read "${filePath}"`, err);
    return { filePath, name, status: 'damaged', error: msg, durationUs: 0 };
  }

  const kind = classifyMediaFile(filePath);
  if (!kind) {
    const error = `Unsupported file format: "${name}"`;
    logger.warn('editor:probe-media', error);
    return { filePath, name, status: 'unsupported', error, durationUs: 0 };
  }

  if (kind === 'image') {
    try {
      const ext = path.extname(filePath).toLowerCase().replace('.', '');
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      const bytes = fs.readFileSync(filePath);
      const dataUrl = `data:image/${mime};base64,${bytes.toString('base64')}`;
      globalMediaAllowlist.register(filePath);
      return {
        filePath,
        name,
        status: 'ok',
        kind: 'image',
        durationUs: 5_000_000, // default 5s display duration for still images
        hasAudio: false,
        thumbnailDataUrl: dataUrl,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:probe-media', `Failed to read image "${filePath}"`, err);
      return { filePath, name, status: 'damaged', kind, error: msg, durationUs: 0 };
    }
  }

  // Probe video/audio metadata via FFmpeg safely (no shell interpolation)
  const probe = await runExecFile(ffmpegPath, ['-hide_banner', '-i', filePath], {
    encoding: 'utf8',
    timeout: 15_000,
  });
  const info = parseFfmpegMediaInfo(probe.stderr);

  if (info.durationUs <= 0 && !info.width && !info.hasAudio) {
    const error = `Could not decode "${name}". File may be damaged or unsupported.`;
    logger.warn('editor:probe-media', error, { stderrSnippet: probe.stderr.slice(0, 300) });
    return { filePath, name, status: 'damaged', kind, error, durationUs: 0 };
  }

  let thumbnailDataUrl: string | null = null;
  if (kind === 'video') {
    const thumb = await runExecFile(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-ss',
        '0',
        '-i',
        filePath,
        '-vframes',
        '1',
        '-vf',
        'scale=320:-1',
        '-f',
        'image2pipe',
        '-vcodec',
        'png',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 5 * 1024 * 1024, timeout: 15_000 }
    );
    if (!thumb.error && Buffer.isBuffer(thumb.stdout) && thumb.stdout.length > 0) {
      thumbnailDataUrl = `data:image/png;base64,${thumb.stdout.toString('base64')}`;
    } else if (thumb.error) {
      logger.warn('editor:thumbnail', `Thumbnail generation failed for "${name}"`, thumb.stderr);
    }
  }

  let waveformPeaks: number[] | undefined;
  if (kind === 'audio' || info.hasAudio) {
    // Full-file unnormalized extraction at 20 peaks/sec (using 1 kHz mono s16le = ~3.6 MB per 30 min).
    const wave = await runExecFile(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        filePath,
        '-ac',
        '1',
        '-ar',
        '1000',
        '-f',
        's16le',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 32 * 1024 * 1024, timeout: 45_000 }
    );
    if (!wave.error && Buffer.isBuffer(wave.stdout) && wave.stdout.length >= 2) {
      const sampleCount = Math.floor(wave.stdout.length / 2);
      const samples = new Int16Array(wave.stdout.buffer, wave.stdout.byteOffset, sampleCount);
      const durationSec = Math.max(1, info.durationUs / 1_000_000);
      const bucketCount = Math.max(64, Math.ceil(durationSec * 20));
      waveformPeaks = computeWaveformPeaks(samples, bucketCount);
    } else if (wave.error) {
      logger.warn('editor:waveform', `Waveform extraction failed for "${name}"`, wave.stderr);
    }
  }

  const reg = globalMediaAllowlist.register(filePath);
  if (!reg.ok) {
    logger.warn('editor:probe-media', `Refused to allowlist "${filePath}": ${reg.reason}`);
  }

  const fileSizeBytes = stats.size;
  const quickHash = computeQuickFileHash(filePath, fileSizeBytes);

  return {
    filePath,
    name,
    status: 'ok',
    kind,
    durationUs: info.durationUs,
    width: info.width,
    height: info.height,
    rotationDeg: info.rotationDeg,
    fps: info.fps,
    hasAudio: info.hasAudio,
    thumbnailDataUrl,
    waveformPeaks,
    fileSizeBytes,
    quickHash,
  };
}

export function registerEditorIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  let activeImportCancelRequested = false;

  const frameExtractor = createFrameExtractor({
    getFfmpegPath,
    isAllowedPath: (p) => globalMediaAllowlist.isAllowed(p),
    logWarn: (scope, message) => logger.warn(scope, message),
    maxConcurrent: 2,
    timeoutMs: 12_000,
  });

  const proxyManager = createProxyManager({
    getFfmpegPath,
    getCacheDir: () => path.join(app.getPath('userData'), 'editor-proxies'),
    registerAllowedPath: (p) => {
      const reg = globalMediaAllowlist.register(p);
      if (!reg.ok) logger.warn('editor:proxy', `Refused to allowlist proxy "${p}": ${reg.reason}`);
    },
    onProgress: (event) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('editor:proxy-progress', event);
      }
    },
    logWarn: (scope, message) => logger.warn(scope, message),
  });

  ipcMain.handle('editor:proxy-create', async (_event, req: ProxyRequest) => {
    return proxyManager.generateProxyNow(req);
  });

  ipcMain.handle('editor:proxy-cancel', async (_event, mediaId?: string) => {
    if (mediaId) proxyManager.cancelProxy(mediaId);
    else proxyManager.cancelAll();
    return { ok: true };
  });

  ipcMain.handle('editor:proxy-set-paused', async (_event, paused: boolean) => {
    proxyManager.setPaused(Boolean(paused));
    return { ok: true, paused: Boolean(paused) };
  });

  ipcMain.handle('editor:proxy-status', async () => {
    return proxyManager.getStatus();
  });

  ipcMain.handle('editor:proxy-clear', async () => {
    proxyManager.clearAll();
    return { ok: true };
  });

  ipcMain.handle('editor:get-frame', async (_event, req: FrameExtractRequest) => {
    return frameExtractor.extract(req);
  });

  ipcMain.handle('editor:cancel-thumbs', async (_event, payload?: { requestIdPrefix?: string }) => {
    const canceled = frameExtractor.cancel(payload?.requestIdPrefix);
    return { ok: true, canceled };
  });

  ipcMain.handle('editor:set-thumbs-paused', async (_event, paused: boolean) => {
    frameExtractor.setPaused(Boolean(paused));
    return { ok: true, paused: frameExtractor.isPaused() };
  });

  ipcMain.handle('editor:cancel-import', async () => {
    activeImportCancelRequested = true;
    return { ok: true };
  });

  ipcMain.handle('editor:import-media-dialog', async () => {
    try {
      const parent = getMainWindow();
      const allExts = [
        ...VIDEO_EXTENSIONS,
        ...AUDIO_EXTENSIONS,
        ...IMAGE_EXTENSIONS,
      ].map((e) => e.replace(/^\./, ''));
      const result = await dialog.showOpenDialog(parent ?? undefined!, {
        title: 'Import Media into Project Library',
        properties: ['openFile', 'multiSelections'],
        filters: [
          { name: 'Supported Media', extensions: allExts },
          { name: 'Video', extensions: VIDEO_EXTENSIONS.map((e) => e.replace(/^\./, '')) },
          { name: 'Audio', extensions: AUDIO_EXTENSIONS.map((e) => e.replace(/^\./, '')) },
          { name: 'Images', extensions: IMAGE_EXTENSIONS.map((e) => e.replace(/^\./, '')) },
          { name: 'All Files', extensions: ['*'] },
        ],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, items: [] as ProbedMediaResult[] };
      }

      activeImportCancelRequested = false;
      const ffmpegPath = getFfmpegPath();
      const items: ProbedMediaResult[] = [];
      const total = result.filePaths.length;
      const sendImportProgress = (payload: { index: number; total: number; fileName: string; done?: boolean }) => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('editor:import-media-progress', payload);
        }
      };

      for (let i = 0; i < total; i++) {
        if (activeImportCancelRequested) {
          sendImportProgress({ index: i, total, fileName: '', done: true });
          return { canceled: true, items };
        }
        const filePath = result.filePaths[i];
        sendImportProgress({ index: i + 1, total, fileName: path.basename(filePath) });
        items.push(await probeAndAnalyzeMedia(filePath, ffmpegPath, logger));
      }
      sendImportProgress({ index: total, total, fileName: '', done: true });
      return { canceled: false, items };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:import-media-dialog', msg, err);
      return { canceled: false, items: [], error: msg };
    }
  });

  ipcMain.handle('editor:probe-media', async (_event, filePath: string) => {
    const target = String(filePath || '');
    frameExtractor.resetFailed(target);
    return probeAndAnalyzeMedia(target, getFfmpegPath(), logger);
  });

  ipcMain.handle('editor:relink-file-dialog', async (_event, expectedKind?: MediaAsset['kind']) => {
    try {
      const parent = getMainWindow();
      const extsForKind =
        expectedKind === 'video'
          ? VIDEO_EXTENSIONS
          : expectedKind === 'audio'
          ? AUDIO_EXTENSIONS
          : expectedKind === 'image'
          ? IMAGE_EXTENSIONS
          : [...VIDEO_EXTENSIONS, ...AUDIO_EXTENSIONS, ...IMAGE_EXTENSIONS];
      const result = await dialog.showOpenDialog(parent ?? undefined!, {
        title: 'Relink Missing Media File',
        properties: ['openFile'],
        filters: [
          { name: expectedKind ? `${expectedKind} files` : 'Supported Media', extensions: extsForKind.map((e) => e.replace(/^\./, '')) },
          { name: 'All Files', extensions: ['*'] },
        ],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, item: null };
      }
      const selectedPath = result.filePaths[0];
      frameExtractor.resetFailed(selectedPath);
      const item = await probeAndAnalyzeMedia(selectedPath, getFfmpegPath(), logger);
      return { canceled: false, item };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:relink-file-dialog', msg, err);
      return { canceled: false, item: null, error: msg };
    }
  });

  ipcMain.handle('editor:relink-folder-dialog', async (_event, missingNames?: string[]) => {
    try {
      const parent = getMainWindow();
      const result = await dialog.showOpenDialog(parent ?? undefined!, {
        title: 'Select Folder to Search for Missing Media',
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, folderPath: null, items: [] as ProbedMediaResult[] };
      }
      const folderPath = result.filePaths[0];
      const wantNames = new Set((missingNames ?? []).map((n) => n.toLowerCase()));
      const wantStems = new Set(
        (missingNames ?? []).map((n) => {
          const base = n.replace(/^.*[\\/]/, '');
          const dot = base.lastIndexOf('.');
          return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
        })
      );

      const candidatePaths: string[] = [];
      const MAX_DEPTH = 3;
      const MAX_FILES = 500;
      const scanDir = (dir: string, depth: number) => {
        if (depth > MAX_DEPTH || candidatePaths.length >= MAX_FILES) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          if (candidatePaths.length >= MAX_FILES) break;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === '.git') continue;
            scanDir(full, depth + 1);
          } else if (entry.isFile()) {
            const kind = classifyMediaFile(full);
            if (!kind) continue;
            if (wantNames.size > 0) {
              const lower = entry.name.toLowerCase();
              const dot = entry.name.lastIndexOf('.');
              const stem = (dot > 0 ? entry.name.slice(0, dot) : entry.name).toLowerCase();
              if (!wantNames.has(lower) && !wantStems.has(stem)) continue;
            }
            candidatePaths.push(full);
          }
        }
      };
      scanDir(folderPath, 0);

      const ffmpegPath = getFfmpegPath();
      const items: ProbedMediaResult[] = [];
      for (const fp of candidatePaths) {
        frameExtractor.resetFailed(fp);
        items.push(await probeAndAnalyzeMedia(fp, ffmpegPath, logger));
      }
      return { canceled: false, folderPath, items };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:relink-folder-dialog', msg, err);
      return { canceled: false, folderPath: null, items: [] as ProbedMediaResult[], error: msg };
    }
  });

  ipcMain.handle('editor:presets-load', async () => {
    const filePath = getExportPresetsPath();
    const res = loadUserPresets(filePath);
    if (!res.ok && res.warning) {
      logger.warn('editor:presets-load', res.warning);
    }
    return {
      ok: res.ok,
      presets: res.presets,
      warning: res.warning,
      backupPath: res.backupPath,
    };
  });

  ipcMain.handle('editor:presets-save-all', async (_event, presets: unknown) => {
    const filePath = getExportPresetsPath();
    try {
      const existing = loadUserPresets(filePath);
      if (!existing.ok && existing.warning) {
        logger.warn('editor:presets-save-all', existing.warning);
      }
      saveUserPresetsAtomic(filePath, presets as any);
      return { ok: true, warning: existing.warning, backupPath: existing.backupPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:presets-save-all', msg, err);
      return { ok: false, error: msg };
    }
  });


  ipcMain.handle('editor:save-project', async (_event, filePath: string | null, project: EditorProject) => {
    try {
      let targetPath = filePath;
      if (!targetPath) {
        const parent = getMainWindow();
        const res = await dialog.showSaveDialog(parent ?? undefined!, {
          title: 'Save MyStudio Editor Project',
          defaultPath: `${project.name || 'Untitled Project'}.mystudio.json`,
          filters: [{ name: 'MyStudio Project', extensions: ['mystudio.json', 'json'] }],
        });
        if (res.canceled || !res.filePath) {
          return { ok: false, canceled: true };
        }
        targetPath = res.filePath;
      }
      saveProject(targetPath, project);
      clearAutosave(getRecoveryDir(), project.id);
      return { ok: true, filePath: targetPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:save-project', msg, err);
      return { ok: false, error: msg };
    }
  });


  ipcMain.handle('editor:open-project', async () => {
    try {
      const parent = getMainWindow();
      const res = await dialog.showOpenDialog(parent ?? undefined!, {
        title: 'Open MyStudio Editor Project',
        properties: ['openFile'],
        filters: [{ name: 'MyStudio Project', extensions: ['json'] }],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return { ok: false, canceled: true };
      }
      const filePath = res.filePaths[0];
      const project = loadProject(filePath);
      const refusedFiles: Array<{ filePath: string; reason: string }> = [];
      for (const m of project.media) {
        const reg = globalMediaAllowlist.register(m.filePath);
        if (!reg.ok) {
          const reason = reg.reason || 'File refused by media allowlist.';
          logger.warn('editor:open-project', `Refused media "${m.filePath}": ${reason}`);
          refusedFiles.push({ filePath: m.filePath, reason });
        }
      }
      return { ok: true, filePath, project, refusedFiles };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:open-project', msg, err);
      return { ok: false, error: msg };
    }
  });


  ipcMain.handle('editor:autosave', async (_event, project: EditorProject) => {
    try {
      const savedPath = writeAutosave(getRecoveryDir(), project);
      return { ok: true, filePath: savedPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:autosave', msg, err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:audio-pick-folder', async (_event, title?: string) => {
    try {
      const parent = getMainWindow();
      const result = await dialog.showOpenDialog(parent ?? undefined!, {
        title: title || 'Choose Local Audio Folder',
        properties: ['openDirectory'],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, folderPath: null };
      }
      return { canceled: false, folderPath: result.filePaths[0] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:audio-pick-folder', msg, err);
      return { canceled: false, folderPath: null, error: msg };
    }
  });

  ipcMain.handle('editor:audio-scan-folder', async (_event, folderPath: string) => {
    try {
      if (!folderPath || !fs.existsSync(folderPath)) {
        return { ok: false, items: [], error: `Folder not found: "${folderPath}"` };
      }
      const audioExts = new Set(AUDIO_EXTENSIONS.map((e) => e.toLowerCase()));
      const found: Array<{ filePath: string; name: string; sizeBytes: number }> = [];
      const MAX_FILES = 200;
      const scanDir = (dir: string, depth: number) => {
        if (depth > 2 || found.length >= MAX_FILES) return;
        let entries: fs.Dirent[];
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          if (found.length >= MAX_FILES) break;
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === 'node_modules' || entry.name === '.git') continue;
            scanDir(full, depth + 1);
          } else if (entry.isFile()) {
            const ext = path.extname(entry.name).toLowerCase();
            if (!audioExts.has(ext)) continue;
            let sizeBytes = 0;
            try {
              sizeBytes = fs.statSync(full).size;
            } catch {
              continue;
            }
            if (sizeBytes <= 0) continue;
            globalMediaAllowlist.register(full);
            found.push({ filePath: full, name: entry.name, sizeBytes });
          }
        }
      };
      scanDir(folderPath, 0);
      found.sort((a, b) => a.name.localeCompare(b.name));
      return { ok: true, items: found };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:audio-scan-folder', msg, err);
      return { ok: false, items: [], error: msg };
    }
  });

  // Stage 6D: .cube 3D LUT import, read & missing-file verification
  const getLutAssetsDir = () => path.join(app.getPath('userData'), 'LutAssets');

  ipcMain.handle('editor:lut-import-dialog', async () => {
    try {
      const parent = getMainWindow();
      const result = await dialog.showOpenDialog(parent ?? undefined!, {
        title: 'Import 3D LUT (.cube)',
        properties: ['openFile'],
        filters: [{ name: '3D LUT Files', extensions: ['cube'] }],
      });
      if (result.canceled || result.filePaths.length === 0) {
        return { canceled: true, lut: null };
      }
      const srcPath = result.filePaths[0];
      const stats = fs.statSync(srcPath);
      if (stats.size > 16 * 1024 * 1024) {
        return { canceled: false, lut: null, error: 'LUT file is too large (max 16 MB).' };
      }
      const rawText = fs.readFileSync(srcPath, 'utf8');
      const primary = path.join(__dirname, '../shared-editor');
      const resolved = fs.existsSync(primary) ? primary : path.join(__dirname, '../../../shared-editor');
      const { parseCubeLut } = require(resolved);
      const parsed = parseCubeLut(rawText);

      const dir = getLutAssetsDir();
      fs.mkdirSync(dir, { recursive: true });
      const base = path.basename(srcPath);
      const destName = `${Date.now()}_${base}`;
      const destPath = path.join(dir, destName);
      fs.copyFileSync(srcPath, destPath);

      return {
        canceled: false,
        lut: {
          id: `lut-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: parsed.title || base.replace(/\.cube$/i, ''),
          filePath: destPath,
          size: parsed.size,
          fileSizeBytes: stats.size,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:lut-import-dialog', msg, err);
      return { canceled: false, lut: null, error: msg };
    }
  });

  ipcMain.handle('editor:lut-read', async (_event, filePath: string) => {
    try {
      if (!filePath || !path.extname(filePath).toLowerCase().endsWith('.cube')) {
        return { ok: false, error: 'Only .cube LUT files can be read.' };
      }
      if (!fs.existsSync(filePath)) {
        return { ok: false, error: `LUT file is missing: "${filePath}"` };
      }
      return { ok: true, content: fs.readFileSync(filePath, 'utf8') };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:lut-check-files', async (_event, paths: string[]) => {
    const missing = (paths || []).filter((p) => !p || !fs.existsSync(p));
    return { ok: missing.length === 0, missing };
  });

  ipcMain.handle('editor:list-recovery', async () => {
    try {
      const files = listRecoverableProjects(getRecoveryDir());
      return { ok: true, files };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:list-recovery', msg, err);
      return { ok: false, files: [], error: msg };
    }
  });

  ipcMain.handle('editor:read-autosave', async (_event, projectId: string) => {
    try {
      const project = readAutosave(getRecoveryDir(), String(projectId || ''));
      const refusedFiles: Array<{ filePath: string; reason: string }> = [];
      if (project) {
        for (const m of project.media) {
          const reg = globalMediaAllowlist.register(m.filePath);
          if (!reg.ok) {
            const reason = reg.reason || 'File refused by media allowlist.';
            logger.warn('editor:read-autosave', `Refused media "${m.filePath}": ${reason}`);
            refusedFiles.push({ filePath: m.filePath, reason });
          }
        }
      }
      return { ok: true, project, refusedFiles };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:read-autosave', msg, err);
      return { ok: false, project: null, error: msg };
    }
  });
}
