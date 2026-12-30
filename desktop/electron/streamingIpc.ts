import { app, ipcMain, type BrowserWindow } from 'electron';
import { spawn, type ChildProcess } from 'child_process';
import type { FileLogger } from './logger';
import {
  MAX_STREAM_BACKPRESSURE_BYTES,
  STREAM_RECONNECT_DELAYS_MS,
  STREAM_STALL_TIMEOUT_MS,
  buildRtmpFfmpegArgs,
  getStreamEncoderChain,
  redactStreamKey,
} from './streamingHelpers';

export interface ActiveStreamConfig {
  serverUrl: string;
  streamKey: string;
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
  preferredEncoder?: string;
}

let activeProc: ChildProcess | null = null;
let activeConfig: ActiveStreamConfig | null = null;
let isStopping = false;
let isStreamingFlag = false;
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let stallTimer: ReturnType<typeof setInterval> | null = null;
let lastProgressAtMs = 0;
let lastProgressValue = '';
let pendingStdinBytes = 0;
let droppedChunks = 0;

export function isFfmpegStreamingActive(): boolean {
  return isStreamingFlag;
}

function clearTimers(): void {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (stallTimer) {
    clearInterval(stallTimer);
    stallTimer = null;
  }
}

export function stopActiveFfmpegStream(): void {
  isStopping = true;
  isStreamingFlag = false;
  clearTimers();
  pendingStdinBytes = 0;
  if (activeProc) {
    try {
      activeProc.stdin?.end();
    } catch {}
    try {
      activeProc.kill('SIGTERM');
    } catch {}
    activeProc = null;
  }
}

export function registerFfmpegStreamingIpc(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null,
  getSavedStreamKey?: () => string
): void {
  app.on('before-quit', () => {
    stopActiveFfmpegStream();
  });

  const emitStatus = (payload: Record<string, unknown>, secret = '') => {
    const safePayload = { ...payload };
    if (typeof safePayload.message === 'string') {
      safePayload.message = redactStreamKey(safePayload.message, secret);
    }
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('streaming:status', safePayload);
    }
  };

  const launchProcess = (cfg: ActiveStreamConfig, isReconnect: boolean) => {
    if (isStopping) return;
    const ffmpegPath = getFfmpegPath();
    const rtmpUrl = `${cfg.serverUrl.replace(/\/$/, '')}/${cfg.streamKey}`;
    const codec = getStreamEncoderChain(cfg.preferredEncoder)[0] || 'h264_mf';
    const args = buildRtmpFfmpegArgs({
      codec,
      fps: cfg.fps,
      videoBitrateKbps: cfg.videoBitrateKbps,
      audioBitrateKbps: cfg.audioBitrateKbps,
      rtmpUrl,
    });

    pendingStdinBytes = 0;
    lastProgressAtMs = Date.now();
    lastProgressValue = '';

    // Never log args containing rtmpUrl/streamKey
    logger.info('streaming:ffmpeg', `${isReconnect ? 'Reconnecting' : 'Starting'} RTMP stream`, {
      codec,
      fps: cfg.fps,
      videoBitrateKbps: cfg.videoBitrateKbps,
      audioBitrateKbps: cfg.audioBitrateKbps,
      attempt: reconnectAttempt,
    });

    const child = spawn(ffmpegPath, args, { windowsHide: true });
    activeProc = child;
    let stderrTail = '';

    const scheduleReconnect = (reason: string) => {
      if (isStopping) return;
      clearTimers();
      if (reconnectAttempt >= STREAM_RECONNECT_DELAYS_MS.length) {
        isStreamingFlag = false;
        const msg = `Streaming failed after ${reconnectAttempt} reconnect attempts: ${redactStreamKey(reason, cfg.streamKey)}`;
        logger.error('streaming:ffmpeg', msg);
        emitStatus({ status: 'error', message: msg }, cfg.streamKey);
        return;
      }
      const delayMs = STREAM_RECONNECT_DELAYS_MS[reconnectAttempt];
      reconnectAttempt += 1;
      const safeReason = redactStreamKey(reason, cfg.streamKey);
      logger.warn('streaming:ffmpeg', `Stream interrupted (${safeReason}); retrying in ${delayMs}ms (attempt ${reconnectAttempt})`);
      emitStatus(
        {
          status: 'reconnecting',
          attempt: reconnectAttempt,
          delayMs,
          restartRecorder: true,
          message: `Connection lost (${safeReason}). Reconnecting in ${Math.round(delayMs / 1000)}s...`,
        },
        cfg.streamKey
      );
      reconnectTimer = setTimeout(() => launchProcess(cfg, true), delayMs);
    };

    // Stall detector: if FFmpeg progress doesn't advance for STREAM_STALL_TIMEOUT_MS, force reconnect
    stallTimer = setInterval(() => {
      if (isStopping || activeProc !== child) return;
      if (Date.now() - lastProgressAtMs > STREAM_STALL_TIMEOUT_MS) {
        logger.warn('streaming:ffmpeg', `Stream stalled (> ${STREAM_STALL_TIMEOUT_MS} ms without progress)`);
        try { child.kill('SIGTERM'); } catch {}
        activeProc = null;
        scheduleReconnect('Connection stalled');
      }
    }, 2000);

    child.stdout?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      const match = text.match(/out_time_us=(\d+)|total_size=(\d+)/);
      if (match && match[0] !== lastProgressValue) {
        lastProgressValue = match[0];
        lastProgressAtMs = Date.now();
        if (reconnectAttempt > 0) reconnectAttempt = 0;
        emitStatus({ status: 'live', codec, droppedChunks }, cfg.streamKey);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      const safe = redactStreamKey(chunk.toString('utf8'), cfg.streamKey);
      stderrTail = (stderrTail + safe).slice(-1500);
    });

    child.stdin?.on('error', () => {
      // Handled via close/stall detector
    });

    child.on('error', (err) => {
      if (activeProc === child) activeProc = null;
      scheduleReconnect(redactStreamKey(err.message, cfg.streamKey));
    });

    child.on('close', (code) => {
      if (activeProc === child) activeProc = null;
      if (isStopping) {
        emitStatus({ status: 'stopped', message: 'Stream stopped.' });
        return;
      }
      const lastLine = redactStreamKey(
        stderrTail.trim().split(/\r?\n/).slice(-1)[0] || `exit code ${String(code)}`,
        cfg.streamKey
      );
      scheduleReconnect(lastLine);
    });

    emitStatus(
      {
        status: isReconnect ? 'reconnected' : 'live',
        codec,
        restartRecorder: isReconnect,
        droppedChunks,
      },
      cfg.streamKey
    );
  };

  ipcMain.handle('streaming:ffmpeg-start', async (_event, cfg: ActiveStreamConfig) => {
    const resolvedKey = (cfg?.streamKey || getSavedStreamKey?.() || '').trim();
    if (!cfg?.serverUrl || !resolvedKey) {
      return { ok: false, error: 'Missing RTMP server URL or stream key.' };
    }
    stopActiveFfmpegStream();
    isStopping = false;
    isStreamingFlag = true;
    reconnectAttempt = 0;
    droppedChunks = 0;
    activeConfig = { ...cfg, streamKey: resolvedKey };
    launchProcess(activeConfig, false);
    return { ok: true };
  });

  let lastBacklogRestartMs = 0;

  ipcMain.handle('streaming:ffmpeg-chunk', async (_event, chunk: Uint8Array) => {
    if (!activeProc?.stdin || activeProc.stdin.destroyed || !activeProc.stdin.writable || !activeConfig) {
      return { ok: false, restarting: true };
    }
    // Never drop arbitrary mid-stream WebM chunks (that corrupts the container).
    // On upload backlog, step down bitrate and restart FFmpeg + MediaRecorder together cleanly.
    if (pendingStdinBytes + chunk.byteLength > MAX_STREAM_BACKPRESSURE_BYTES) {
      const now = Date.now();
      if (now - lastBacklogRestartMs < 3000) {
        return { ok: true, backpressure: true, pendingStdinBytes };
      }
      lastBacklogRestartMs = now;
      droppedChunks += 1;

      const prevKbps = activeConfig.videoBitrateKbps || 3000;
      const nextKbps = Math.max(800, Math.round(prevKbps * 0.75));
      activeConfig = { ...activeConfig, videoBitrateKbps: nextKbps };

      const msg =
        nextKbps < prevKbps
          ? `Slow upload detected (backlog > 2 MB). Lowering bitrate to ${nextKbps} kbps and restarting stream.`
          : `Slow upload detected (backlog > 2 MB). Restarting stream cleanly at ${nextKbps} kbps.`;

      logger.warn('streaming:ffmpeg', msg, { prevKbps, nextKbps, pendingStdinBytes });
      emitStatus(
        {
          status: 'reconnecting',
          restartRecorder: true,
          videoBitrateKbps: nextKbps,
          droppedChunks,
          message: msg,
        },
        activeConfig.streamKey
      );

      pendingStdinBytes = 0;
      const stale = activeProc;
      activeProc = null;
      clearTimers();
      try { stale.stdin?.end(); } catch {}
      try { stale.kill('SIGTERM'); } catch {}
      reconnectTimer = setTimeout(() => {
        if (!isStopping && activeConfig) launchProcess(activeConfig, true);
      }, 400);

      return { ok: true, restarting: true, videoBitrateKbps: nextKbps };
    }

    const buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    pendingStdinBytes += buf.byteLength;
    const ok = activeProc.stdin.write(buf, () => {
      pendingStdinBytes = Math.max(0, pendingStdinBytes - buf.byteLength);
    });
    if (!ok) {
      return { ok: true, backpressure: true, pendingStdinBytes };
    }
    return { ok: true, dropped: false };
  });

  ipcMain.handle('streaming:ffmpeg-stop', async () => {
    stopActiveFfmpegStream();
    activeConfig = null;
    logger.info('streaming:ffmpeg', 'Streaming stopped by user');
    return { ok: true };
  });
}
