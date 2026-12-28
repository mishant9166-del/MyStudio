import { app, dialog, ipcMain, type BrowserWindow } from 'electron';
import { spawn, spawnSync, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildAssFromCues,
  buildExportPlan,
  buildGraphicsAssFromProject,
  buildSrtFromProject,
  buildVttFromProject,
  getProjectCaptionCues,
  isSourceFilePath,
  parseFfmpegProgressLine,
} from './loadSharedEditor';
import type { EditorProject, ExportOptions } from '../../shared/editor/dist';
import type { FileLogger } from './logger';

let activeExportProcess: ChildProcess | null = null;
let activeCancelRequested = false;
let activeTempFiles: string[] = [];
let activeTempDirs: string[] = [];

function cleanupTempFiles(files: string[]): void {
  for (const f of files) {
    try {
      if (f && fs.existsSync(f)) fs.unlinkSync(f);
    } catch {}
  }
}

function cleanupTempDirs(dirs: string[]): void {
  for (const d of dirs) {
    try {
      if (d && fs.existsSync(d)) fs.rmSync(d, { recursive: true, force: true });
    } catch {}
  }
}

function cleanupAllActiveTemps(): void {
  cleanupTempFiles(activeTempFiles);
  activeTempFiles = [];
  cleanupTempDirs(activeTempDirs);
  activeTempDirs = [];
}

export function stopActiveExportOnQuit(): void {
  activeCancelRequested = true;
  if (activeExportProcess) {
    try {
      activeExportProcess.kill('SIGTERM');
    } catch {}
    activeExportProcess = null;
  }
  cleanupAllActiveTemps();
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

export const FFMPEG_MISSING_ERROR_MESSAGE =
  'FFmpeg is not installed yet, so MyStudio cannot export video. From the project folder, run: npm --prefix desktop run setup:ffmpeg (or reinstall MyStudio if using the packaged app).';

/**
 * Checks whether the resolved FFmpeg executable is actually available before
 * creating temporary export files or iterating through encoders.
 */
export function checkFfmpegAvailable(ffmpegPath: string): { ok: true } | { ok: false; error: string } {
  const looksLikePath = path.isAbsolute(ffmpegPath) || ffmpegPath.includes('/') || ffmpegPath.includes('\\');
  if (looksLikePath) {
    if (!fs.existsSync(ffmpegPath)) {
      return { ok: false, error: FFMPEG_MISSING_ERROR_MESSAGE };
    }
    return { ok: true };
  }
  const probe = spawnSync(ffmpegPath, ['-version'], { windowsHide: true, timeout: 5000 });
  if (probe.error || probe.status !== 0) {
    return { ok: false, error: FFMPEG_MISSING_ERROR_MESSAGE };
  }
  return { ok: true };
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
    cleanupAllActiveTemps();
    return { ok: true };
  });

  ipcMain.handle(
    'editor:export-subtitles',
    async (_event, projectRaw: EditorProject, format: 'srt' | 'vtt', defaultName?: string) => {
      const snapshot = JSON.parse(JSON.stringify(projectRaw)) as EditorProject;
      const ext = format === 'vtt' ? 'vtt' : 'srt';
      const cues = getProjectCaptionCues(snapshot);
      if (cues.length === 0) {
        return { ok: false, error: 'No visible transcript captions on the current timeline to export.' };
      }

      const content = ext === 'vtt' ? buildVttFromProject(snapshot) : buildSrtFromProject(snapshot);
      const baseName = (defaultName || snapshot.name || 'captions').replace(/[^\w\- ]+/g, '_') || 'captions';
      const parent = getMainWindow();
      const saveRes = await dialog.showSaveDialog(parent ?? undefined!, {
        title: `Export ${ext.toUpperCase()} Captions (UTF-8)`,
        defaultPath: `${baseName}.${ext}`,
        filters: [{ name: `${ext.toUpperCase()} Subtitles`, extensions: [ext] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return { ok: false, canceled: true };
      }
      if (isSourceFilePath(snapshot, saveRes.filePath)) {
        const msg = 'Subtitle export blocked: cannot overwrite one of your source recordings.';
        logger.warn('editor:export', msg, { outputPath: saveRes.filePath });
        return { ok: false, error: msg };
      }
      try {
        fs.writeFileSync(saveRes.filePath, content, 'utf8');
        logger.info('editor:export', `Exported ${ext.toUpperCase()} captions`, { outputPath: saveRes.filePath, cueCount: cues.length });
        return { ok: true, outputPath: saveRes.filePath, cueCount: cues.length };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.error('editor:export', `Failed to write ${ext.toUpperCase()}: ${msg}`, err);
        return { ok: false, error: msg };
      }
    }
  );

  ipcMain.handle('editor:start-export', async (_event, projectRaw: EditorProject, options: ExportOptions) => {
    if (activeExportProcess) {
      return { ok: false, error: 'An export is already running. Cancel it first.' };
    }

    // Take an immutable deep snapshot so later edits cannot corrupt an active export
    const snapshot = JSON.parse(JSON.stringify(projectRaw)) as EditorProject;

    const ffmpegPath = getFfmpegPath();
    const ffmpegCheck = checkFfmpegAvailable(ffmpegPath);
    if (!ffmpegCheck.ok) {
      logger.error('editor:export', `${ffmpegCheck.error} (resolved=${ffmpegPath})`);
      return { ok: false, error: ffmpegCheck.error };
    }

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

    let subtitleTempDir: string | null = null;
    let subtitleAssPath: string | undefined;
    let graphicsAssPath: string | undefined;

    const ensureTempAssDir = (): string => {
      if (!subtitleTempDir) {
        subtitleTempDir = path.join(os.tmpdir(), `mystudio-export-subs-${crypto.randomUUID()}`);
        fs.mkdirSync(subtitleTempDir, { recursive: true });
        activeTempDirs = [subtitleTempDir];
      }
      return subtitleTempDir;
    };

    let hasCaptionsWritten = false;
    if (options.burnCaptions) {
      const cues = getProjectCaptionCues(snapshot);
      if (cues.length > 0) {
        subtitleAssPath = path.join(ensureTempAssDir(), 'captions.ass');
        fs.writeFileSync(
          subtitleAssPath,
          buildAssFromCues(cues, { width: options.width, height: options.height }),
          'utf8'
        );
        hasCaptionsWritten = true;
      }
    }

    // Titles & lower thirds ALWAYS export even when captions are OFF!
    if (snapshot.textOverlays && snapshot.textOverlays.length > 0) {
      const graphicsAss = buildGraphicsAssFromProject(snapshot, options.width, options.height, {
        captionsActive: hasCaptionsWritten || Boolean(snapshot.captions?.enabled),
      });
      if (graphicsAss) {
        graphicsAssPath = path.join(ensureTempAssDir(), 'titles.ass');
        fs.writeFileSync(graphicsAssPath, graphicsAss, 'utf8');
      }
    }

    let plan;
    try {
      plan = buildExportPlan(snapshot, {
        ...options,
        platform: process.platform,
        subtitleAssPath,
        graphicsAssPath,
        assetExists: (filePath) => fs.existsSync(filePath),
      });
    } catch (err) {
      cleanupAllActiveTemps();
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:export', msg, err);
      return { ok: false, error: msg };
    }

    const outDir = path.dirname(options.outputPath);
    fs.mkdirSync(outDir, { recursive: true });

    const freeBytes = getFreeDiskBytes(outDir);
    const requiredWithMargin = Math.ceil(plan.estimatedBytes * 1.25);
    if (freeBytes !== null && freeBytes < requiredWithMargin) {
      cleanupAllActiveTemps();
      const freeMb = (freeBytes / (1024 * 1024)).toFixed(0);
      const reqMb = (requiredWithMargin / (1024 * 1024)).toFixed(0);
      const msg = `Not enough disk space (${freeMb} MB free, need at least ${reqMb} MB including safety margin).`;
      logger.warn('editor:export', msg);
      return { ok: false, error: msg };
    }

    const isGif = options.format === 'gif';
    const tempPaletteDir = isGif ? ensureTempAssDir() : null;
    const tempPalettePath = tempPaletteDir ? path.join(tempPaletteDir, 'palette.png') : null;
    const filterScriptPath = path.join(os.tmpdir(), `mystudio-export-${Date.now()}-${process.pid}.ffscript.txt`);
    const paletteScriptPath = isGif
      ? path.join(os.tmpdir(), `mystudio-export-palette-${Date.now()}-${process.pid}.ffscript.txt`)
      : null;
    const partialOutPath = `${options.outputPath}.partial.${isGif ? 'gif' : 'mp4'}`;
    fs.writeFileSync(filterScriptPath, plan.filterScript, 'utf8');
    activeTempFiles = [filterScriptPath, partialOutPath];
    if (paletteScriptPath && plan.gifPaletteFilterScript) {
      fs.writeFileSync(paletteScriptPath, plan.gifPaletteFilterScript, 'utf8');
      activeTempFiles.push(paletteScriptPath);
    }
    activeCancelRequested = false;

    const sendProgress = (payload: Record<string, unknown>) => {
      const win = getMainWindow();
      if (win && !win.isDestroyed()) {
        win.webContents.send('editor:export-progress', payload);
      }
    };

    if (isGif && plan.gifPaletteFilterScript && paletteScriptPath && tempPalettePath) {
      const runFfmpegStep = (args: string[], pctStart: number, pctSpan: number, label: string) =>
        new Promise<{ ok: boolean; stderrTail: string }>((resolve) => {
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
                const rawPct = typeof parsed.percent === 'number' ? parsed.percent : 0;
                const mappedPct = Math.min(99, Math.round(pctStart + (rawPct / 100) * pctSpan));
                sendProgress({ status: 'encoding', encoder: label, ...parsed, percent: mappedPct });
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
            if (code === 0) {
              resolve({ ok: true, stderrTail: '' });
            } else {
              const tail = stderrBuf.trim().split(/\r?\n/).slice(-2).join(' | ');
              resolve({ ok: false, stderrTail: tail || `Exited with code ${String(code)}` });
            }
          });
        });

      // Pass 1: generate color palette to a temp PNG on disk (avoids buffering all frames in RAM)
      sendProgress({ status: 'encoding', encoder: 'GIF palette (1/2)', percent: 0, outTimeUs: 0 });
      const pass1Args = [
        '-hide_banner',
        '-nostats',
        '-y',
        ...plan.inputArgs,
        '-/filter_complex',
        paletteScriptPath,
        '-map',
        '[pout]',
        '-frames:v',
        '1',
        '-progress',
        'pipe:1',
        tempPalettePath,
      ];
      const pass1 = await runFfmpegStep(pass1Args, 0, 45, 'GIF palette (1/2)');
      if (activeCancelRequested) {
        cleanupAllActiveTemps();
        sendProgress({ status: 'canceled', percent: 0 });
        return { ok: false, canceled: true };
      }
      if (!pass1.ok || !fs.existsSync(tempPalettePath) || fs.statSync(tempPalettePath).size === 0) {
        cleanupAllActiveTemps();
        const msg = `GIF palette generation failed: ${pass1.stderrTail}`;
        logger.error('editor:export', msg);
        sendProgress({ status: 'error', error: msg });
        return { ok: false, error: msg };
      }

      // Pass 2: stream frames against the precomputed palette PNG to encode the final GIF
      sendProgress({ status: 'encoding', encoder: 'GIF encode (2/2)', percent: 45, outTimeUs: 0 });
      const pass2Args = [
        '-hide_banner',
        '-nostats',
        '-y',
        ...plan.inputArgs,
        '-i',
        tempPalettePath,
        '-/filter_complex',
        filterScriptPath,
        '-map',
        '[vout]',
        '-r',
        `${options.fps.num}/${options.fps.den}`,
        '-loop',
        '0',
        '-f',
        'gif',
        '-progress',
        'pipe:1',
        partialOutPath,
      ];
      const pass2 = await runFfmpegStep(pass2Args, 45, 54, 'GIF encode (2/2)');
      if (activeCancelRequested) {
        cleanupAllActiveTemps();
        sendProgress({ status: 'canceled', percent: 0 });
        return { ok: false, canceled: true };
      }
      if (!pass2.ok || !fs.existsSync(partialOutPath) || fs.statSync(partialOutPath).size === 0) {
        cleanupAllActiveTemps();
        const msg = `GIF encoding failed: ${pass2.stderrTail}`;
        logger.error('editor:export', msg);
        sendProgress({ status: 'error', error: msg });
        return { ok: false, error: msg };
      }

      try {
        fs.renameSync(partialOutPath, options.outputPath);
        cleanupAllActiveTemps();
        sendProgress({ status: 'done', encoder: 'GIF', percent: 100, outTimeUs: plan.totalDurationUs });
        logger.info('editor:export', 'Exported GIF successfully (2-pass palette)', {
          outputPath: options.outputPath,
          delayCs: plan.gifDelayCs,
        });
        return { ok: true, outputPath: options.outputPath, encoder: 'GIF' };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        cleanupAllActiveTemps();
        logger.error('editor:export', `Failed to finalize GIF output file: ${msg}`, err);
        return { ok: false, error: msg };
      }
    }

    const encoderErrors: string[] = [];

    for (const codec of plan.encoderChain) {
      if (activeCancelRequested) {
        cleanupAllActiveTemps();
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
        cleanupAllActiveTemps();
        sendProgress({ status: 'canceled', percent: 0 });
        return { ok: false, canceled: true };
      }

      if (result.ok) {
        try {
          fs.renameSync(partialOutPath, options.outputPath);
          cleanupTempFiles([filterScriptPath]);
          cleanupTempDirs(activeTempDirs);
          activeTempFiles = [];
          activeTempDirs = [];
          sendProgress({ status: 'done', encoder: codec, percent: 100, outTimeUs: plan.totalDurationUs });
          logger.info('editor:export', `Exported successfully using ${codec}`, {
            outputPath: options.outputPath,
            ffmpegPath,
            platform: process.platform,
          });
          return { ok: true, outputPath: options.outputPath, encoder: codec };
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          cleanupAllActiveTemps();
          logger.error('editor:export', `Failed to finalize output file: ${msg}`, err);
          return { ok: false, error: msg };
        }
      }

      encoderErrors.push(`${codec}: ${result.stderrTail}`);
      logger.warn('editor:export', `Encoder ${codec} failed, trying next`, result.stderrTail);
    }

    cleanupAllActiveTemps();
    const summary = `Export failed with all H.264 encoders (ffmpeg: ${ffmpegPath}): ${encoderErrors.join(' || ')}`;
    logger.error('editor:export', summary);
    sendProgress({ status: 'error', error: summary });
    return { ok: false, error: summary };
  });
}
