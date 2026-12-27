import { spawn } from 'child_process';
import fs from 'fs';
import { app, ipcMain, type BrowserWindow } from 'electron';
import { buildSilencedetectFilter, isTrackSyncLocked, parseSilencedetectOutput } from './loadSharedEditor';
import type { EditorProject, SilenceDetectionSettings, TimeRangeUs } from '../../shared/editor/dist';
import type { FileLogger } from './logger';

export interface SilenceProgressPayload {
  stage: 'analyzing' | 'done' | 'canceled' | 'error';
  percent: number;
  message?: string;
  error?: string;
}

function runSilencedetectOnFile(params: {
  ffmpegPath: string;
  filePath: string;
  durationUs: number;
  filterExpr: string;
  signal: AbortSignal;
}): Promise<{ ok: boolean; ranges?: TimeRangeUs[]; canceled?: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (params.signal.aborted) {
      resolve({ ok: false, canceled: true, error: 'Silence detection canceled.' });
      return;
    }

    let stderr = '';
    let settled = false;
    const finish = (res: { ok: boolean; ranges?: TimeRangeUs[]; canceled?: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const child = spawn(
      params.ffmpegPath,
      [
        '-hide_banner',
        '-nostats',
        '-v',
        'info',
        '-i',
        params.filePath,
        '-vn',
        '-af',
        params.filterExpr,
        '-f',
        'null',
        '-',
      ],
      { windowsHide: true }
    );

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          if (!child.killed) child.kill('SIGKILL');
        } catch {}
      }, 1000).unref();
      finish({ ok: false, canceled: true, error: 'Silence detection canceled.' });
    };
    params.signal.addEventListener('abort', onAbort, { once: true });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 512_000) stderr = stderr.slice(-512_000);
    });

    child.on('error', (err) => {
      params.signal.removeEventListener('abort', onAbort);
      finish({ ok: false, error: err.message });
    });

    child.on('close', (code) => {
      params.signal.removeEventListener('abort', onAbort);
      if (code !== 0) {
        const tail = stderr.trim().split(/\r?\n/).slice(-3).join(' | ');
        finish({ ok: false, error: tail || `FFmpeg silencedetect exited with code ${code}.` });
        return;
      }
      const ranges = parseSilencedetectOutput(stderr, params.durationUs);
      finish({ ok: true, ranges });
    });
  });
}

export function registerSilenceIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  let activeController: AbortController | null = null;

  app.on('will-quit', () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
  });

  const sendProgress = (payload: SilenceProgressPayload) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('editor:silence-progress', payload);
    }
  };

  ipcMain.handle('editor:cancel-silence-detect', async () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle(
    'editor:detect-silences',
    async (
      _event,
      params: {
        project: EditorProject;
        primaryTrackId: string;
        settings: SilenceDetectionSettings;
      }
    ) => {
      if (activeController) {
        activeController.abort();
      }
      const controller = new AbortController();
      activeController = controller;

      try {
        const { project, primaryTrackId, settings } = params;
        const primaryTrack = project.tracks.find((t) => t.id === primaryTrackId);
        if (!primaryTrack) {
          return { ok: false, error: `Track "${primaryTrackId}" not found.` };
        }

        // Collect ALL unique audio-bearing media across primary track AND every sync-locked track
        // (using syncLocked flag, never track name/id!) so we can detect cross-track speech conflicts.
        const relevantTrackIds = new Set<string>([primaryTrackId]);
        if (isTrackSyncLocked(primaryTrack)) {
          for (const t of project.tracks) {
            if (isTrackSyncLocked(t)) relevantTrackIds.add(t.id);
          }
        }

        const mediaMap = new Map(project.media.map((m) => [m.id, m]));
        const mediaIdsToScan = new Set<string>();
        for (const c of project.clips) {
          if (!relevantTrackIds.has(c.trackId)) continue;
          const m = mediaMap.get(c.mediaId);
          if (!m || m.kind === 'image') continue;
          if (m.kind === 'video' && m.hasAudio === false) continue;
          mediaIdsToScan.add(m.id);
        }

        if (mediaIdsToScan.size === 0) {
          sendProgress({ stage: 'done', percent: 100, message: 'No audio clips to analyze.' });
          return { ok: true, sourceSilencesByMediaId: {} as Record<string, TimeRangeUs[]> };
        }

        const filterExpr = buildSilencedetectFilter({
          thresholdDb: settings.thresholdDb,
          minDurationMs: settings.minDurationMs,
          useNoiseReduction: settings.useNoiseReduction,
        });

        const ffmpegPath = getFfmpegPath();
        const ids = Array.from(mediaIdsToScan);
        const sourceSilencesByMediaId: Record<string, TimeRangeUs[]> = {};

        for (let i = 0; i < ids.length; i++) {
          const media = mediaMap.get(ids[i])!;
          if (!fs.existsSync(media.filePath)) {
            const msg = `Source file not found for silence detection: ${media.filePath}`;
            sendProgress({ stage: 'error', percent: 0, error: msg });
            return { ok: false, error: msg };
          }

          sendProgress({
            stage: 'analyzing',
            percent: Math.round((i / ids.length) * 95),
            message: `Analyzing ${media.name} (${i + 1}/${ids.length})…`,
          });

          const res = await runSilencedetectOnFile({
            ffmpegPath,
            filePath: media.filePath,
            durationUs: media.durationUs,
            filterExpr,
            signal: controller.signal,
          });
          if (!res.ok) {
            if (res.canceled) {
              sendProgress({ stage: 'canceled', percent: 0, message: 'Silence detection canceled.' });
              return { ok: false, canceled: true };
            }
            const msg = res.error || `Failed to analyze ${media.name}.`;
            logger.warn('editor:silence', msg);
            sendProgress({ stage: 'error', percent: 0, error: msg });
            return { ok: false, error: msg };
          }
          sourceSilencesByMediaId[media.id] = res.ranges ?? [];
        }

        sendProgress({ stage: 'done', percent: 100, message: 'Silence detection complete.' });
        return { ok: true, sourceSilencesByMediaId };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('editor:silence', `Unexpected silence detection error: ${msg}`);
        sendProgress({ stage: 'error', percent: 0, error: msg });
        return { ok: false, error: msg };
      } finally {
        if (activeController === controller) {
          activeController = null;
        }
      }
    }
  );
}
