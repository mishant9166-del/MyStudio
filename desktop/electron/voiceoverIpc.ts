import { app, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import {
  analyzeWavPcm16,
  VOICEOVER_EMPTY_ERROR_MESSAGE,
  VOICEOVER_SILENT_ERROR_MESSAGE,
} from './loadSharedEditor';
import type { FileLogger } from './logger';
import { globalMediaAllowlist } from './mediaProtocolHelpers';

interface ActiveVoiceoverSession {
  id: string;
  tempWebmPath: string;
  finalWavPath: string;
  sidecarPath: string;
  startUs: number;
  fd: number;
  bytesWritten: number;
}

export interface RecoverableVoiceoverItem {
  id: string;
  tempWebmPath: string;
  finalWavPath: string;
  startUs: number;
  createdAtIso: string;
  sizeBytes: number;
}

function getDefaultVoiceoverDir(): string {
  return path.join(app.getPath('documents'), 'MyStudio Recordings', 'Voiceovers');
}

function getRecoveryMetaDir(): string {
  return path.join(app.getPath('userData'), 'voiceover-recovery');
}

export interface ConvertVoiceoverResult {
  ok: boolean;
  durationUs: number;
  silent?: boolean;
  maxAbs?: number;
  peakDb?: number;
  rmsDb?: number;
  error?: string;
}

/**
 * Lists interrupted voiceover recordings, strictly excluding any session ID that is
 * currently active so an in-progress take never appears in the recovery banner.
 */
export function listRecoverableVoiceovers(
  recoveryDir: string,
  activeSessionIds: ReadonlySet<string>
): RecoverableVoiceoverItem[] {
  if (!fs.existsSync(recoveryDir)) return [];
  const items: RecoverableVoiceoverItem[] = [];
  for (const file of fs.readdirSync(recoveryDir)) {
    if (!file.endsWith('.json')) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(recoveryDir, file), 'utf8'));
      const id = String(meta?.id || '');
      if (!id || activeSessionIds.has(id)) continue;
      if (meta?.tempWebmPath && fs.existsSync(meta.tempWebmPath)) {
        const stat = fs.statSync(meta.tempWebmPath);
        if (stat.size >= 64) {
          items.push({
            id,
            tempWebmPath: String(meta.tempWebmPath),
            finalWavPath: String(meta.finalWavPath),
            startUs: Math.max(0, Math.trunc(Number(meta.startUs) || 0)),
            createdAtIso: String(meta.createdAtIso || ''),
            sizeBytes: stat.size,
          });
        }
      }
    } catch {}
  }
  return items;
}

/**
 * Blocks Recover and Discard actions from ever touching an active recording session.
 */
export function guardRecoverableAction(
  id: string,
  activeSessionIds: ReadonlySet<string>,
  action: 'recover' | 'discard'
): { ok: true } | { ok: false; error: string } {
  if (activeSessionIds.has(id)) {
    return {
      ok: false,
      error: `Cannot ${action} a recording that is currently in progress.`,
    };
  }
  return { ok: true };
}

/**
 * Converts a finished or truncated (crash-interrupted) WebM audio file into a seekable
 * 48 kHz mono pcm_s16le WAV using the bundled LGPL FFmpeg.
 * Computes exact integer microsecond duration from the real WAV `data` chunk and optionally
 * rejects silent takes with a clear warning.
 */
export function convertOrRecoverWebmToWav(
  ffmpegPath: string,
  webmPath: string,
  wavPath: string,
  options?: { rejectSilence?: boolean }
): Promise<ConvertVoiceoverResult> {
  return new Promise((resolve) => {
    try {
      if (!fs.existsSync(webmPath) || fs.statSync(webmPath).size < 64) {
        resolve({ ok: false, durationUs: 0, error: VOICEOVER_EMPTY_ERROR_MESSAGE });
        return;
      }
      fs.mkdirSync(path.dirname(wavPath), { recursive: true });
    } catch (err) {
      resolve({ ok: false, durationUs: 0, error: err instanceof Error ? err.message : String(err) });
      return;
    }

    execFile(
      ffmpegPath,
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-err_detect',
        'ignore_err',
        '-i',
        webmPath,
        '-vn',
        '-ac',
        '1',
        '-ar',
        '48000',
        '-c:a',
        'pcm_s16le',
        wavPath,
      ],
      { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 },
      (err, _stdout, stderr) => {
        if (!fs.existsSync(wavPath)) {
          resolve({
            ok: false,
            durationUs: 0,
            error: `Could not convert recording to WAV: ${(stderr || err?.message || 'unknown error').trim()}`,
          });
          return;
        }
        try {
          const wavBytes = fs.readFileSync(wavPath);
          const stats = analyzeWavPcm16(wavBytes);
          // 48 kHz mono s16le = 96,000 bytes/sec
          if (stats.dataSize < 960) {
            safeUnlink(wavPath);
            resolve({
              ok: false,
              durationUs: 0,
              error: 'Recording contained too little usable audio (< 10 ms).',
            });
            return;
          }
          const durationUs = Math.round((stats.dataSize / (48000 * 2)) * 1_000_000);
          if (options?.rejectSilence && stats.isSilent) {
            safeUnlink(wavPath);
            resolve({
              ok: false,
              durationUs,
              silent: true,
              maxAbs: stats.maxAbs,
              peakDb: stats.peakDb,
              rmsDb: stats.rmsDb,
              error: VOICEOVER_SILENT_ERROR_MESSAGE,
            });
            return;
          }
          resolve({
            ok: true,
            durationUs,
            silent: stats.isSilent,
            maxAbs: stats.maxAbs,
            peakDb: stats.peakDb,
            rmsDb: stats.rmsDb,
          });
        } catch (readErr) {
          resolve({ ok: false, durationUs: 0, error: readErr instanceof Error ? readErr.message : String(readErr) });
        }
      }
    );
  });
}

function safeCloseFd(fd: number): void {
  try {
    fs.closeSync(fd);
  } catch {}
}

function safeUnlink(filePath: string): void {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch {}
}

export function registerVoiceoverIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger
): void {
  let currentFolder = getDefaultVoiceoverDir();
  const activeSessions = new Map<string, ActiveVoiceoverSession>();

  ipcMain.handle('editor:vo-get-folder', async () => {
    fs.mkdirSync(currentFolder, { recursive: true });
    return { folderPath: currentFolder };
  });

  ipcMain.handle('editor:vo-open-folder', async () => {
    fs.mkdirSync(currentFolder, { recursive: true });
    const errMsg = await shell.openPath(currentFolder);
    return { ok: !errMsg, error: errMsg || undefined };
  });

  ipcMain.handle('editor:vo-choose-folder', async () => {
    const res = await dialog.showOpenDialog({
      title: 'Choose Voiceover Recording Folder',
      defaultPath: currentFolder,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, folderPath: currentFolder };
    }
    currentFolder = res.filePaths[0];
    return { canceled: false, folderPath: currentFolder };
  });

  ipcMain.handle('editor:vo-start', async (_event, params: { startUs: number; folderPath?: string }) => {
    try {
      const targetDir = params.folderPath || currentFolder;
      fs.mkdirSync(targetDir, { recursive: true });
      const recoveryDir = getRecoveryMetaDir();
      fs.mkdirSync(recoveryDir, { recursive: true });

      const id = uuidv4().slice(0, 8);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const baseName = `voiceover_${stamp}_${id}`;
      const tempWebmPath = path.join(targetDir, `${baseName}.part.webm`);
      const finalWavPath = path.join(targetDir, `${baseName}.wav`);
      const sidecarPath = path.join(recoveryDir, `${id}.json`);
      const fd = fs.openSync(tempWebmPath, 'w');

      const startUs = Math.max(0, Math.trunc(params.startUs || 0));
      fs.writeFileSync(
        sidecarPath,
        JSON.stringify({ id, tempWebmPath, finalWavPath, startUs, createdAtIso: new Date().toISOString() }, null, 2),
        'utf8'
      );

      activeSessions.set(id, {
        id,
        tempWebmPath,
        finalWavPath,
        sidecarPath,
        startUs,
        fd,
        bytesWritten: 0,
      });

      return { ok: true, sessionId: id, tempPath: tempWebmPath, finalWavPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:vo-start', msg, err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:vo-chunk', async (_event, sessionId: string, chunk: Uint8Array) => {
    const sess = activeSessions.get(sessionId);
    if (!sess) return { ok: false, error: 'Recording session not found.' };
    try {
      const buf = Buffer.from(chunk);
      fs.writeSync(sess.fd, buf);
      sess.bytesWritten += buf.length;
      return { ok: true, bytesWritten: sess.bytesWritten };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.error('editor:vo-chunk', msg, err);
      return { ok: false, error: msg };
    }
  });

  ipcMain.handle('editor:vo-finish', async (_event, sessionId: string) => {
    const sess = activeSessions.get(sessionId);
    if (!sess) return { ok: false, error: 'Recording session not found.' };
    activeSessions.delete(sessionId);
    safeCloseFd(sess.fd);

    const conv = await convertOrRecoverWebmToWav(getFfmpegPath(), sess.tempWebmPath, sess.finalWavPath, {
      rejectSilence: true,
    });
    if (!conv.ok) {
      logger.warn(
        'editor:vo-finish',
        `${conv.error || 'Failed to finalize voiceover.'} (session=${sessionId}, bytes=${sess.bytesWritten}, silent=${Boolean(conv.silent)}, peakDb=${conv.peakDb ?? 'n/a'})`
      );
      // Clean up empty (< 64B) or confirmed-silent takes so they don't appear as interrupted recordings.
      if (sess.bytesWritten < 64 || conv.silent) {
        safeUnlink(sess.tempWebmPath);
        safeUnlink(sess.sidecarPath);
      }
      return {
        ok: false,
        silent: conv.silent,
        peakDb: conv.peakDb,
        error: conv.error,
        tempPath: sess.bytesWritten >= 64 && !conv.silent ? sess.tempWebmPath : undefined,
      };
    }

    // Only delete temp .webm & recovery sidecar after WAV succeeded cleanly
    safeUnlink(sess.tempWebmPath);
    safeUnlink(sess.sidecarPath);
    globalMediaAllowlist.register(sess.finalWavPath);
    logger.info(
      'editor:vo-finish',
      `Saved voiceover ${path.basename(sess.finalWavPath)} (session=${sessionId}, bytes=${sess.bytesWritten}, durationUs=${conv.durationUs}, peakDb=${conv.peakDb}, rmsDb=${conv.rmsDb})`
    );

    return {
      ok: true,
      filePath: sess.finalWavPath,
      name: path.basename(sess.finalWavPath),
      durationUs: conv.durationUs,
      startUs: sess.startUs,
      peakDb: conv.peakDb,
      rmsDb: conv.rmsDb,
    };
  });

  ipcMain.handle('editor:vo-cancel', async (_event, sessionId: string) => {
    const sess = activeSessions.get(sessionId);
    if (!sess) return { ok: true };
    activeSessions.delete(sessionId);
    safeCloseFd(sess.fd);
    safeUnlink(sess.tempWebmPath);
    safeUnlink(sess.sidecarPath);
    return { ok: true };
  });

  ipcMain.handle('editor:vo-list-recoverable', async () => {
    return listRecoverableVoiceovers(getRecoveryMetaDir(), new Set(activeSessions.keys()));
  });

  ipcMain.handle('editor:vo-recover', async (_event, id: string) => {
    const guard = guardRecoverableAction(id, new Set(activeSessions.keys()), 'recover');
    if (!guard.ok) return guard;
    const sidecarPath = path.join(getRecoveryMetaDir(), `${id}.json`);
    if (!fs.existsSync(sidecarPath)) return { ok: false, error: 'Recovery entry not found.' };
    try {
      const meta = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
      const conv = await convertOrRecoverWebmToWav(getFfmpegPath(), meta.tempWebmPath, meta.finalWavPath, {
        rejectSilence: true,
      });
      if (!conv.ok) {
        if (conv.silent) {
          safeUnlink(meta.tempWebmPath);
          safeUnlink(sidecarPath);
        }
        return { ok: false, silent: conv.silent, error: conv.error };
      }
      safeUnlink(meta.tempWebmPath);
      safeUnlink(sidecarPath);
      globalMediaAllowlist.register(meta.finalWavPath);
      return {
        ok: true,
        filePath: String(meta.finalWavPath),
        name: path.basename(String(meta.finalWavPath)),
        durationUs: conv.durationUs,
        startUs: Math.max(0, Math.trunc(Number(meta.startUs) || 0)),
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });

  ipcMain.handle('editor:vo-discard-recoverable', async (_event, id: string) => {
    const guard = guardRecoverableAction(id, new Set(activeSessions.keys()), 'discard');
    if (!guard.ok) return guard;
    const sidecarPath = path.join(getRecoveryMetaDir(), `${id}.json`);
    if (fs.existsSync(sidecarPath)) {
      try {
        const meta = JSON.parse(fs.readFileSync(sidecarPath, 'utf8'));
        if (meta?.tempWebmPath) safeUnlink(String(meta.tempWebmPath));
      } catch {}
      safeUnlink(sidecarPath);
    }
    return { ok: true };
  });
}
