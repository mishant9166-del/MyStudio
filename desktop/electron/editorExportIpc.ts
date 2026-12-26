import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { spawn, type ChildProcess } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildExportPlan,
  isSourceFilePath,
  parseFfmpegProgressLine,
} from './loadSharedEditor';
import type { EditorProject, ExportOptions } from '../../shared/editor/dist';
import type { FileLogger } from './logger';

let activeExportProcess: ChildProcess | null = null;
let activeCancelRequested = false;
let activeTempFiles: string[] = [];

function cleanupTempFiles(files: string[]): void {
  for (const f of files) {
    try {
      if (f && fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
}

export function stopActiveExportOnQuit(): void {
  activeCancelRequested = true;
  if (activeExportProcess) {
    try {
      activeExportProcess.kill('SIGTERM');
    } catch {}
    activeExportProcess = null;
  }
  cleanupTempFiles(activeTempFiles);
  activeTempFiles = [];
}

function getFreeDiskBytes(targetFolder: string): number | null {
  try {
    let checkPath = targetFolder;
    while (!fs.existsSync(checkPath)) {
      const parent = path.dirname(checkPath);
      if (parent === checkPath) break;
      checkPath = parent;
    }
    const stat = fs.statfsSync(checkPath);
    return Number(stat.bavail) * Number(stat.bsize);
  } catch {
    return null;
  }
}

export function registerEditorExportIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  app.on('before-quit', () => {
    stopActiveExportOnQuit();
  });

  ipcMain.handle('editor:select-export-folder', async () => {
    const parent = getMainWindow();
    const res = await dialog.showOpenDialog(parent ?? undefined!, {
      title: 'Select Export Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  ipcMain.handle('editor:check-disk-space', async (_event, folderPath: string, requiredBytes: number) => {
    const freeBytes = getFreeDiskBytes(String(folderPath || os.tmpdir()));
    if (freeBytes === null) {
      return { ok: true, freeBytes: null, warning: 'Could not verify free disk space.' };
    }
    const neededWithMargin = Math.ceil(Number(requiredBytes || 0) * 1.25);
    return {
      ok: freeBytes >= neededWithMargin,
      freeBytes,
      requiredBytes: neededWithMargin,
    };
  });

  ipcMain.handle('editor:cancel-export', async () => {
    activeCancelRequested = true;
    if (activeExportProcess) {
      try {
        activeExportProcess.kill('SIGTERM');
      } catch {}
    }
    cleanupTempFiles(activeTempFiles);
    activeTempFiles = [];
    return { ok: true };
  });

  ipcMain.handle('editor:start-export', async (_event, projectRaw: EditorProject, options: ExportOptions) => {
    if (activeExportProcess) {
      return { ok: false, error: 'An export is already running. Cancel it first.' };
    }

    // Take an immutable deep snapshot so later edits cannot corrupt an active export
    const snapshot = JSON.parse(JSON.stringify(projectRaw)) as EditorProject;

    if (isSourceFilePath(snapshot, options.outputPath)) {
      const msg = 'Export blocked: output file cannot overwrite one of your source recordings.';
      logger.warn('editor:export', msg, { outputPath: options.outputPath });
      return { ok: false, error: msg };
    }

    // Confirm before replacing any other existing file
    if (fs.existsSync(options.outputPath)) {
      const parent = getMainWindow();
      const choice = await dialog.showMessageBox(parent ?? undefined!, {
        type: 'warning',
        buttons: ['Cancel', 'Replace File'],
        defaultId: 0,
        cancelId: 0,
        title: 'Overwrite Existing File?',
        message: `"${path.basename(options.outputPath)}" already exists.`,
        detail: 'Do you want to replace it?',
      });
      if (choice.response !== 1) {
        return { ok: false, canceled: true };
      }
    }

    // Check missing source files before launching FFmpeg
    const missingFiles = snapshot.media
      .filter((m) => snapshot.clips.some((c) => c.mediaId === m.id))
      .filter((m) => !fs.existsSync(m.filePath))
      .map((m) => m.filePath);
    if (missingFiles.length > 0) {
      const msg = `Cannot export — missing source file(s): ${missingFiles.join(', ')}`;
      logger.error('editor:export', msg);
      return { ok: false, error: msg };
    }

    let plan;
    try {
      plan = buildExportPlan(snapshot, options);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:export', msg, err);
      return { ok: false, error: msg };
    }

    const outDir = path.dirname(options.outputPath);
    fs.mkdirSync(outDir, { recursive: true });

    const freeBytes = getFreeDiskBytes(outDir);
    const requiredWithMargin = Math.ceil(plan.estimatedBytes * 1.25);
    if (freeBytes !== null && freeBytes < requiredWithMargin) {
      const freeMb = (freeBytes / (1024 * 1024)).toFixed(0);
      const reqMb = (requiredWithMargin / (1024 * 1024)).toFixed(0);
      const msg = `Not enough disk space (${freeMb} MB free, need at least ${reqMb} MB including safety margin).`;
      logger.warn('editor:export', msg);
      return { ok: false, error: msg };
    }

    const ffmpegPath = getFfmpegPath();
    const filterScriptPath = path.join(os.tmpdir(), `mystudio-export-${Date.now()}-${process.pid}.ffscript.txt`);
    const partialOutPath = `${options.outputPath}.partial.mp4`;
    fs.writeFileSync(filterScriptPath, plan.filterScript, 'utf8');
    activeTempFiles = [filterScriptPath, partialOutPath];
    activeCancelRequested = false;

    const sendProgress = (payload: Record<string, unknown>) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('editor:export-progress', payload);
      }
    };

    const encoderErrors: string[] = [];

    for (const codec of plan.encoderChain) {
      if (activeCancelRequested) {
        cleanupTempFiles(activeTempFiles);
        activeTempFiles = [];
        return { ok: false, canceled: true };
      }

      if (fs.existsSync(partialOutPath)) {
        try { fs.unlinkSync(partialOutPath); } catch {}
      }

      sendProgress({ status: 'encoding', encoder: codec, percent: 0, outTimeUs: 0 });

      const args = [
        '-hide_banner',
        '-nostats',
        '-y',
        ...plan.inputArgs,
        '-/filter_complex',
        filterScriptPath,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        codec,
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        `${options.videoBitrateKbps}k`,
        '-r',
        `${options.fps.num}/${options.fps.den}`,
        '-c:a',
        'aac',
        '-b:a',
        `${options.audioBitrateKbps}k`,
        '-movflags',
        '+faststart',
        '-progress',
        'pipe:1',
        partialOutPath,
      ];

      const result = await new Promise<{ ok: boolean; stderrTail: string }>((resolve) => {
        let stderrBuf = '';
        let stdoutBuf = '';

        const child = spawn(ffmpegPath, args, { windowsHide: true });
        activeExportProcess = child;

        child.stdout?.on('data', (chunk: Buffer) => {
          stdoutBuf += chunk.toString('utf8');
          const lines = stdoutBuf.split(/\r?\n/);
          stdoutBuf = lines.pop() ?? '';
          for (const line of lines) {
            const parsed = parseFfmpegProgressLine(line, plan.totalDurationUs);
            if (parsed) {
              sendProgress({ status: 'encoding', encoder: codec, ...parsed });
            }
          }
        });

        child.stderr?.on('data', (chunk: Buffer) => {
          stderrBuf += chunk.toString('utf8');
          if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-4000);
        });

        child.on('error', (err) => {
          activeExportProcess = null;
          resolve({ ok: false, stderrTail: err.message });
        });

        child.on('close', (code) => {
          activeExportProcess = null;
          if (code === 0 && fs.existsSync(partialOutPath) && fs.statSync(partialOutPath).size > 0) {
            resolve({ ok: true, stderrTail: '' });
          } else {
            const tail = stderrBuf.trim().split(/\r?\n/).slice(-2).join(' | ');
            resolve({ ok: false, stderrTail: tail || `Exited with code ${String(code)}` });
          }
        });
      });

      if (activeCancelRequested) {
        cleanupTempFiles(activeTempFiles);
        activeTempFiles = [];
        sendProgress({ status: 'canceled', percent: 0 });
        return { ok: false, canceled: true };
      }

      if (result.ok) {
        try {
          fs.renameSync(partialOutPath, options.outputPath);
          cleanupTempFiles([filterScriptPath]);
          activeTempFiles = [];
          sendProgress({ status: 'done', encoder: codec, percent: 100, outTimeUs: plan.totalDurationUs });
          logger.info('editor:export', `Exported successfully using ${codec}`, { outputPath: options.outputPath });
          return { ok: true, outputPath: options.outputPath, encoder: codec };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          cleanupTempFiles(activeTempFiles);
          activeTempFiles = [];
          logger.error('editor:export', `Failed to finalize output file: ${msg}`, err);
          return { ok: false, error: msg };
        }
      }

      encoderErrors.push(`${codec}: ${result.stderrTail}`);
      logger.warn('editor:export', `Encoder ${codec} failed, trying next`, result.stderrTail);
    }

    cleanupTempFiles(activeTempFiles);
    activeTempFiles = [];
    const summary = `Export failed with all H.264 encoders: ${encoderErrors.join(' || ')}`;
    logger.error('editor:export', summary);
    sendProgress({ status: 'error', error: summary });
    return { ok: false, error: summary };
  });
}
