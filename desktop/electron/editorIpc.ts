import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { execFile } from 'child_process';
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
}

function getRecoveryDir(): string {
  return path.join(app.getPath('userData'), 'editor-recovery');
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
