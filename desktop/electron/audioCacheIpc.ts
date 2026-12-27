import path from 'path';
import { app, BrowserWindow, ipcMain } from 'electron';
import { generateNoiseReductionCache } from './audioCacheHelpers';
import type { FileLogger } from './logger';
import { globalMediaAllowlist } from './mediaProtocolHelpers';

export function registerAudioCacheIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  const cacheDir = path.join(app.getPath('userData'), 'nr-cache');
  const activeControllers = new Map<string, AbortController>();

  app.on('will-quit', () => {
    for (const ctrl of activeControllers.values()) ctrl.abort();
    activeControllers.clear();
  });

  ipcMain.handle(
    'editor:prepare-nr-cache',
    async (_event, params: { mediaId: string; filePath: string; durationUs: number }) => {
      const prev = activeControllers.get(params.mediaId);
      if (prev) prev.abort();

      const controller = new AbortController();
      activeControllers.set(params.mediaId, controller);

      const sendProgress = (percent: number, status: 'processing' | 'done' | 'error' | 'canceled', error?: string) => {
        const win = getMainWindow();
        if (win && !win.isDestroyed()) {
          win.webContents.send('editor:nr-progress', {
            mediaId: params.mediaId,
            percent,
            status,
            error,
          });
        }
      };

      try {
        sendProgress(0, 'processing');
        const res = await generateNoiseReductionCache({
          ffmpegPath: getFfmpegPath(),
          inputPath: params.filePath,
          cacheDir,
          durationUs: params.durationUs,
          signal: controller.signal,
          onProgress: (percent) => sendProgress(percent, 'processing'),
        });
        if (res.ok) {
          if (res.cachePath) {
            const reg = globalMediaAllowlist.register(res.cachePath);
            if (!reg.ok) {
              logger.warn('editor-nr', `Refused to allowlist NR cache "${res.cachePath}": ${reg.reason}`);
            }
          }
          sendProgress(100, 'done');
        } else if (res.canceled) {
          sendProgress(0, 'canceled');
        } else {
          logger.warn('editor-nr', res.error || `NR cache failed for ${params.filePath}`);
          sendProgress(0, 'error', res.error);
        }
        return res;
      } finally {
        if (activeControllers.get(params.mediaId) === controller) {
          activeControllers.delete(params.mediaId);
        }
      }
    }
  );

  ipcMain.handle('editor:cancel-nr-cache', async (_event, mediaId?: string) => {
    if (mediaId) {
      const ctrl = activeControllers.get(mediaId);
      if (ctrl) {
        ctrl.abort();
        activeControllers.delete(mediaId);
        return { ok: true };
      }
      return { ok: false };
    }
    for (const ctrl of activeControllers.values()) ctrl.abort();
    activeControllers.clear();
    return { ok: true };
  });
}
