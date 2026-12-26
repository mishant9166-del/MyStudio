import fs from 'fs';
import path from 'path';
import { app, BrowserWindow, globalShortcut, ipcMain } from 'electron';
import {
  createStreamingRecordingWriter,
  formatDiskError,
  type StreamingRecordingWriter,
} from './recordingWriter';
import {
  DEFAULT_ISO_MIN_FREE_BYTES,
  getFreeDiskBytes,
  loadSessionManifest,
  registerMarkerHotkey,
  remuxIsoWebm,
  saveSessionManifestAtomic,
  shouldStopIsoForDiskSpace,
} from './sessionHelpers';
import type { FileLogger } from './logger';

interface ActiveIsoEntry {
  id: string;
  sourceId: string;
  name: string;
  writer: StreamingRecordingWriter;
  stoppedForDisk: boolean;
}

export function registerSessionIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  const isoWriters = new Map<string, ActiveIsoEntry>();
  let activeMarkerHotkey: string | null = null;
  let activeRemuxController: AbortController | null = null;

  const recoveryDir = path.join(app.getPath('userData'), 'iso-recording-recovery');

  const sendIsoWarning = (message: string) => {
    logger.warn('session-iso', message);
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('session:iso-warning', { message });
    }
  };

  const stopAllIsoWriters = async (reason: string) => {
    const entries = Array.from(isoWriters.values());
    isoWriters.clear();
    for (const entry of entries) {
      entry.stoppedForDisk = true;
      try {
        await entry.writer.close();
      } catch {}
    }
    sendIsoWarning(reason);
  };

  const unregisterCurrentHotkey = () => {
    if (!activeMarkerHotkey) return;
    try {
      globalShortcut.unregister(activeMarkerHotkey);
    } catch {}
    activeMarkerHotkey = null;
  };

  app.on('will-quit', () => {
    unregisterCurrentHotkey();
    if (activeRemuxController) {
      activeRemuxController.abort();
      activeRemuxController = null;
    }
  });

  ipcMain.handle(
    'session:register-marker-hotkey',
    async (_event, accelerator: string = 'CommandOrControl+Shift+M') => {
      unregisterCurrentHotkey();
      const result = registerMarkerHotkey(globalShortcut, accelerator, () => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('session:marker-hotkey-pressed', {
            accelerator,
            pressedAtIso: new Date().toISOString(),
          });
        }
      });
      if (result.ok) {
        activeMarkerHotkey = result.accelerator;
        logger.info('session-hotkey', `Registered global marker hotkey: ${result.accelerator}`);
      } else {
        logger.warn('session-hotkey', result.error || `Failed to register hotkey: ${accelerator}`);
      }
      return result;
    }
  );

  ipcMain.handle('session:unregister-marker-hotkey', async () => {
    unregisterCurrentHotkey();
    return { ok: true };
  });

  ipcMain.handle(
    'session:check-iso-disk-space',
    async (_event, folderPath: string, minFreeBytes = DEFAULT_ISO_MIN_FREE_BYTES) => {
      try {
        const freeBytes = getFreeDiskBytes(folderPath);
        return { ok: true, ...shouldStopIsoForDiskSpace(freeBytes, minFreeBytes) };
      } catch (err) {
        return { ok: false, stopIso: false, freeBytes: 0, minFreeBytes, error: formatDiskError(err) };
      }
    }
  );

  ipcMain.handle(
    'session:iso-start',
    async (
      _event,
      params: { id: string; sourceId: string; name: string; targetPath: string; minFreeBytes?: number }
    ) => {
      try {
        const minFree = params.minFreeBytes ?? DEFAULT_ISO_MIN_FREE_BYTES;
        const freeBytes = getFreeDiskBytes(params.targetPath);
        const check = shouldStopIsoForDiskSpace(freeBytes, minFree);
        if (check.stopIso) {
          sendIsoWarning(check.warning || 'Low disk space — ISO recording skipped to protect main recording.');
          return { ok: false, stoppedForDisk: true, error: check.warning };
        }

        const writer = createStreamingRecordingWriter({
          id: params.id,
          targetPath: params.targetPath,
          recoveryDir,
          settings: { sourceId: params.sourceId, name: params.name },
        });
        isoWriters.set(params.id, {
          id: params.id,
          sourceId: params.sourceId,
          name: params.name,
          writer,
          stoppedForDisk: false,
        });
        logger.info('session-iso', `Started ISO writer for "${params.name}" -> ${params.targetPath}`);
        return { ok: true, id: params.id, partialPath: writer.partialPath };
      } catch (err) {
        const msg = `Could not start ISO recording for "${params.name}": ${formatDiskError(err)}`;
        sendIsoWarning(msg);
        return { ok: false, error: msg };
      }
    }
  );

  ipcMain.handle(
    'session:iso-chunk',
    async (_event, id: string, chunk: Uint8Array, minFreeBytes = DEFAULT_ISO_MIN_FREE_BYTES) => {
      const entry = isoWriters.get(id);
      if (!entry) return { ok: false, error: 'ISO writer not active.' };
      if (entry.stoppedForDisk) return { ok: false, stoppedForDisk: true, error: 'ISO stopped due to low disk space.' };

      // Check free disk space periodically (~every 2 MB written) and stop all ISOs before main recording is affected.
      const prevBytes = entry.writer.getBytesWritten();
      if (prevBytes === 0 || prevBytes % (2 * 1024 * 1024) < chunk.byteLength) {
        try {
          const freeBytes = getFreeDiskBytes(entry.writer.targetPath);
          const check = shouldStopIsoForDiskSpace(freeBytes, minFreeBytes);
          if (check.stopIso) {
            await stopAllIsoWriters(
              check.warning || 'Low disk space — ISO recorders stopped to protect main recording.'
            );
            return { ok: false, stoppedForDisk: true, error: check.warning };
          }
        } catch {}
      }

      const res = await entry.writer.writeChunk(chunk);
      if (!res.ok) {
        const msg = `ISO write failed for "${entry.name}": ${res.error || 'unknown error'}. Main recording continues.`;
        isoWriters.delete(id);
        try {
          await entry.writer.close();
        } catch {}
        sendIsoWarning(msg);
        return { ok: false, error: msg };
      }
      return res;
    }
  );

  ipcMain.handle('session:iso-stop', async (_event, id: string) => {
    const entry = isoWriters.get(id);
    if (!entry) return { ok: false, error: 'ISO writer not active.' };
    isoWriters.delete(id);
    try {
      await entry.writer.close();
      if (fs.existsSync(entry.writer.partialPath)) {
        fs.renameSync(entry.writer.partialPath, entry.writer.targetPath);
      }
      entry.writer.cleanupMeta();
      const bytesWritten = entry.writer.getBytesWritten();
      logger.info('session-iso', `Stopped ISO writer for "${entry.name}" (${bytesWritten} bytes)`);
      return { ok: true, filePath: entry.writer.targetPath, bytesWritten };
    } catch (err) {
      const msg = `Failed to finalize ISO "${entry.name}": ${formatDiskError(err)}`;
      sendIsoWarning(msg);
      return { ok: false, filePath: entry.writer.partialPath, error: msg };
    }
  });

  ipcMain.handle('session:remux-iso', async (_event, inputPath: string, outputPath: string) => {
    if (activeRemuxController) {
      activeRemuxController.abort();
    }
    const controller = new AbortController();
    activeRemuxController = controller;
    try {
      const result = await remuxIsoWebm(getFfmpegPath(), inputPath, outputPath, controller.signal);
      if (!result.ok && !result.canceled) {
        logger.warn('session-remux', result.error || `Remux failed for ${inputPath}`);
      }
      return result;
    } finally {
      if (activeRemuxController === controller) activeRemuxController = null;
    }
  });

  ipcMain.handle('session:cancel-remux', async () => {
    if (activeRemuxController) {
      activeRemuxController.abort();
      activeRemuxController = null;
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('session:save-manifest', async (_event, manifestPath: string, manifest: unknown) => {
    try {
      saveSessionManifestAtomic(manifestPath, manifest);
      return { ok: true, manifestPath };
    } catch (err) {
      const msg = `Failed to save session manifest: ${formatDiskError(err)}`;
      logger.error('session-manifest', msg);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('session:load-manifest', async (_event, manifestPath: string) => {
    try {
      const manifest = loadSessionManifest(manifestPath);
      return { ok: true, manifest };
    } catch (err) {
      const msg = `Failed to load session manifest: ${formatDiskError(err)}`;
      logger.error('session-manifest', msg);
      return { ok: false, error: msg };
    }
  });
}
