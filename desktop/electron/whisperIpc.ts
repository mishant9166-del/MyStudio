import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app, BrowserWindow, ipcMain } from 'electron';
import type { FileLogger } from './logger';
import { WHISPER_BINARY_CONFIG, WHISPER_LICENSE, WHISPER_MODEL_CONFIG } from './whisperConfig';
import {
  buildExtractAudioForWhisperArgs,
  buildWhisperCliArgs,
  downloadFileWithChecksum,
  formatWhisperProcessError,
  parseWhisperJsonOutput,
  verifyExtractedBinaries,
  verifyFileSha256,
  writeExtractedBinaryManifest,
  type SourceTranscriptWord,
} from './whisperHelpers';

export interface WhisperProgressPayload {
  job: 'runtime' | 'model' | 'transcribe';
  mediaId?: string;
  stage: 'downloading' | 'verifying' | 'extracting' | 'extracting-audio' | 'transcribing' | 'done' | 'error' | 'canceled';
  percent: number;
  receivedBytes?: number;
  totalBytes?: number;
  message?: string;
  error?: string;
}

export interface WhisperStatus {
  license: string;
  releaseTag: string;
  modelName: string;
  modelRevision: string;
  runtimeDir: string;
  modelPath: string;
  runtimeReady: boolean;
  runtimeError?: string;
  modelReady: boolean;
  modelError?: string;
  activeJob: 'runtime' | 'model' | 'transcribe' | null;
}

export interface WhisperTranscribeResult {
  ok: boolean;
  words?: SourceTranscriptWord[];
  language?: string;
  canceled?: boolean;
  error?: string;
}

function safeRmDir(dirPath: string): void {
  try {
    if (dirPath && fs.existsSync(dirPath)) {
      fs.rmSync(dirPath, { recursive: true, force: true });
    }
  } catch {}
}

function safeUnlink(filePath: string): void {
  try {
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch {}
}

function runProcess(
  command: string,
  args: string[],
  signal?: AbortSignal,
  onStderr?: (line: string) => void
): Promise<{ ok: boolean; code: number | null; stderr: string; canceled?: boolean; error?: string }> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve({ ok: false, code: null, stderr: '', canceled: true, error: 'Canceled.' });
      return;
    }

    let stderr = '';
    let settled = false;
    const finish = (res: { ok: boolean; code: number | null; stderr: string; canceled?: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      resolve(res);
    };

    const child = spawn(command, args, { windowsHide: true });

    const onAbort = () => {
      try {
        child.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          if (!child.killed) child.kill('SIGKILL');
        } catch {}
      }, 1000).unref();
      finish({ ok: false, code: null, stderr, canceled: true, error: 'Operation canceled.' });
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stderr?.on('data', (chunk: Buffer) => {
      const text = chunk.toString('utf8');
      if (stderr.length < 16_000) stderr += text;
      onStderr?.(text);
    });

    child.on('error', (err) => {
      signal?.removeEventListener('abort', onAbort);
      finish({ ok: false, code: null, stderr, error: err.message });
    });

    child.on('close', (code) => {
      signal?.removeEventListener('abort', onAbort);
      if (code === 0) {
        finish({ ok: true, code, stderr });
      } else {
        finish({
          ok: false,
          code,
          stderr,
          error: stderr.trim() || `Process exited with code ${code ?? 'unknown'}.`,
        });
      }
    });
  });
}

export function registerWhisperIpcHandlers(
  getFfmpegPath: () => string,
  logger: FileLogger,
  getMainWindow: () => BrowserWindow | null
): void {
  const whisperRoot = path.join(app.getPath('userData'), 'whisper');
  const binDir = path.join(whisperRoot, 'bin');
  const manifestPath = path.join(whisperRoot, 'bin-manifest.json');
  const modelsDir = path.join(whisperRoot, 'models');
  const modelPath = path.join(modelsDir, WHISPER_MODEL_CONFIG.fileName);

  let activeController: AbortController | null = null;
  let activeJob: 'runtime' | 'model' | 'transcribe' | null = null;
  let activeTempDir: string | null = null;
  let activeTempZip: string | null = null;

  const sendProgress = (payload: WhisperProgressPayload) => {
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('whisper:progress', payload);
    }
  };

  app.on('will-quit', () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
    }
    if (activeTempDir) {
      safeRmDir(activeTempDir);
      activeTempDir = null;
    }
    if (activeTempZip) {
      safeUnlink(activeTempZip);
      activeTempZip = null;
    }
  });

  const cancelActive = () => {
    if (activeController) {
      activeController.abort();
      activeController = null;
      return true;
    }
    return false;
  };

  ipcMain.handle('whisper:get-status', async (): Promise<WhisperStatus> => {
    const runtimeCheck = await verifyExtractedBinaries(
      binDir,
      manifestPath,
      WHISPER_BINARY_CONFIG.sha256
    );
    const modelCheck = await verifyFileSha256(modelPath, WHISPER_MODEL_CONFIG.sha256);

    return {
      license: WHISPER_LICENSE,
      releaseTag: WHISPER_BINARY_CONFIG.releaseTag,
      modelName: WHISPER_MODEL_CONFIG.name,
      modelRevision: WHISPER_MODEL_CONFIG.revision,
      runtimeDir: binDir,
      modelPath,
      runtimeReady: runtimeCheck.ok,
      runtimeError: runtimeCheck.ok ? undefined : runtimeCheck.error,
      modelReady: modelCheck.ok,
      modelError: modelCheck.ok ? undefined : modelCheck.error,
      activeJob,
    };
  });

  ipcMain.handle('whisper:download-runtime', async () => {
    if (activeJob) {
      return { ok: false, error: `Another Whisper task is already running (${activeJob}).` };
    }

    const controller = new AbortController();
    activeController = controller;
    activeJob = 'runtime';
    const tempZipPath = path.join(whisperRoot, `${WHISPER_BINARY_CONFIG.assetName}.download`);
    activeTempZip = tempZipPath;

    try {
      fs.mkdirSync(whisperRoot, { recursive: true });
      sendProgress({
        job: 'runtime',
        stage: 'downloading',
        percent: 0,
        totalBytes: WHISPER_BINARY_CONFIG.sizeBytes,
        message: `Downloading whisper.cpp (${WHISPER_BINARY_CONFIG.releaseTag})…`,
      });

      const dl = await downloadFileWithChecksum({
        url: WHISPER_BINARY_CONFIG.url,
        destPath: tempZipPath,
        expectedSha256: WHISPER_BINARY_CONFIG.sha256,
        expectedBytes: WHISPER_BINARY_CONFIG.sizeBytes,
        signal: controller.signal,
        onProgress: (percent, receivedBytes, totalBytes) => {
          sendProgress({
            job: 'runtime',
            stage: 'downloading',
            percent: Math.round(percent * 0.85),
            receivedBytes,
            totalBytes,
            message: `Downloading whisper.cpp (${WHISPER_BINARY_CONFIG.releaseTag})…`,
          });
        },
      });

      if (!dl.ok) {
        if (dl.canceled) {
          sendProgress({ job: 'runtime', stage: 'canceled', percent: 0, message: 'Download canceled.' });
        } else {
          logger.warn('whisper', dl.error || 'Failed to download whisper.cpp runtime.');
          sendProgress({ job: 'runtime', stage: 'error', percent: 0, error: dl.error });
        }
        return dl;
      }

      sendProgress({
        job: 'runtime',
        stage: 'extracting',
        percent: 90,
        message: 'Extracting whisper.cpp binaries…',
      });

      safeRmDir(binDir);
      fs.mkdirSync(binDir, { recursive: true });

      const extract = await runProcess('tar', ['-xf', tempZipPath, '-C', binDir], controller.signal);
      if (!extract.ok) {
        safeRmDir(binDir);
        const msg = extract.canceled
          ? 'Extraction canceled.'
          : `Failed to extract whisper.cpp zip: ${extract.error}`;
        if (!extract.canceled) logger.warn('whisper', msg);
        sendProgress({
          job: 'runtime',
          stage: extract.canceled ? 'canceled' : 'error',
          percent: 0,
          error: extract.canceled ? undefined : msg,
        });
        return { ok: false, canceled: extract.canceled, error: msg };
      }

      sendProgress({
        job: 'runtime',
        stage: 'verifying',
        percent: 96,
        message: 'Recording binary SHA-256 manifest…',
      });

      await writeExtractedBinaryManifest(
        binDir,
        manifestPath,
        WHISPER_BINARY_CONFIG.releaseTag,
        WHISPER_BINARY_CONFIG.sha256
      );

      const verify = await verifyExtractedBinaries(
        binDir,
        manifestPath,
        WHISPER_BINARY_CONFIG.sha256
      );
      if (!verify.ok) {
        safeRmDir(binDir);
        safeUnlink(manifestPath);
        logger.warn('whisper', verify.error || 'Extracted whisper.cpp verification failed.');
        sendProgress({ job: 'runtime', stage: 'error', percent: 0, error: verify.error });
        return { ok: false, error: verify.error };
      }

      sendProgress({ job: 'runtime', stage: 'done', percent: 100, message: 'whisper.cpp ready.' });
      return { ok: true, exePath: verify.exePath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('whisper', `Runtime setup error: ${msg}`);
      sendProgress({ job: 'runtime', stage: 'error', percent: 0, error: msg });
      return { ok: false, error: msg };
    } finally {
      safeUnlink(tempZipPath);
      if (activeTempZip === tempZipPath) activeTempZip = null;
      if (activeController === controller) {
        activeController = null;
        activeJob = null;
      }
    }
  });

  ipcMain.handle('whisper:download-model', async () => {
    if (activeJob) {
      return { ok: false, error: `Another Whisper task is already running (${activeJob}).` };
    }

    const controller = new AbortController();
    activeController = controller;
    activeJob = 'model';

    try {
      fs.mkdirSync(modelsDir, { recursive: true });
      sendProgress({
        job: 'model',
        stage: 'downloading',
        percent: 0,
        totalBytes: WHISPER_MODEL_CONFIG.sizeBytes,
        message: `Downloading ${WHISPER_MODEL_CONFIG.name} model…`,
      });

      const dl = await downloadFileWithChecksum({
        url: WHISPER_MODEL_CONFIG.url,
        destPath: modelPath,
        expectedSha256: WHISPER_MODEL_CONFIG.sha256,
        expectedBytes: WHISPER_MODEL_CONFIG.sizeBytes,
        signal: controller.signal,
        onProgress: (percent, receivedBytes, totalBytes) => {
          sendProgress({
            job: 'model',
            stage: 'downloading',
            percent,
            receivedBytes,
            totalBytes,
            message: `Downloading ${WHISPER_MODEL_CONFIG.name} model…`,
          });
        },
      });

      if (!dl.ok) {
        if (dl.canceled) {
          sendProgress({ job: 'model', stage: 'canceled', percent: 0, message: 'Download canceled.' });
        } else {
          logger.warn('whisper', dl.error || 'Failed to download whisper model.');
          sendProgress({ job: 'model', stage: 'error', percent: 0, error: dl.error });
        }
        return dl;
      }

      sendProgress({ job: 'model', stage: 'done', percent: 100, message: `${WHISPER_MODEL_CONFIG.name} ready.` });
      return { ok: true, modelPath };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      logger.warn('whisper', `Model download error: ${msg}`);
      sendProgress({ job: 'model', stage: 'error', percent: 0, error: msg });
      return { ok: false, error: msg };
    } finally {
      if (activeController === controller) {
        activeController = null;
        activeJob = null;
      }
    }
  });

  ipcMain.handle(
    'whisper:transcribe-media',
    async (
      _event,
      params: { mediaId: string; filePath: string; language?: string }
    ): Promise<WhisperTranscribeResult> => {
      if (activeJob) {
        return { ok: false, error: `Another Whisper task is already running (${activeJob}).` };
      }

      if (!params?.filePath || !fs.existsSync(params.filePath)) {
        return { ok: false, error: `Source media file not found: ${params?.filePath || '(empty)'}` };
      }

      const controller = new AbortController();
      activeController = controller;
      activeJob = 'transcribe';

      const tempDir = path.join(os.tmpdir(), `mystudio-whisper-${crypto.randomUUID()}`);
      activeTempDir = tempDir;

      try {
        sendProgress({
          job: 'transcribe',
          mediaId: params.mediaId,
          stage: 'verifying',
          percent: 2,
          message: 'Verifying whisper.cpp binaries and model…',
        });

        const runtimeCheck = await verifyExtractedBinaries(
          binDir,
          manifestPath,
          WHISPER_BINARY_CONFIG.sha256
        );
        if (!runtimeCheck.ok || !runtimeCheck.exePath) {
          const msg = runtimeCheck.error || 'whisper.cpp runtime is not installed or verified.';
          sendProgress({ job: 'transcribe', mediaId: params.mediaId, stage: 'error', percent: 0, error: msg });
          return { ok: false, error: msg };
        }

        const modelCheck = await verifyFileSha256(modelPath, WHISPER_MODEL_CONFIG.sha256);
        if (!modelCheck.ok) {
          const msg = modelCheck.error || `${WHISPER_MODEL_CONFIG.name} model is not installed or verified.`;
          sendProgress({ job: 'transcribe', mediaId: params.mediaId, stage: 'error', percent: 0, error: msg });
          return { ok: false, error: msg };
        }

        fs.mkdirSync(tempDir, { recursive: true });
        const wavPath = path.join(tempDir, 'audio.wav');
        const outBasePath = path.join(tempDir, 'transcript');
        const jsonPath = `${outBasePath}.json`;

        sendProgress({
          job: 'transcribe',
          mediaId: params.mediaId,
          stage: 'extracting-audio',
          percent: 10,
          message: 'Extracting 16 kHz mono audio…',
        });

        const ffmpegArgs = buildExtractAudioForWhisperArgs(params.filePath, wavPath);
        const ffRes = await runProcess(getFfmpegPath(), ffmpegArgs, controller.signal);
        if (!ffRes.ok) {
          const msg = ffRes.canceled
            ? 'Transcription canceled.'
            : `Could not extract audio for transcription: ${ffRes.error}`;
          if (!ffRes.canceled) logger.warn('whisper', msg);
          sendProgress({
            job: 'transcribe',
            mediaId: params.mediaId,
            stage: ffRes.canceled ? 'canceled' : 'error',
            percent: 0,
            error: ffRes.canceled ? undefined : msg,
          });
          return { ok: false, canceled: ffRes.canceled, error: msg };
        }

        sendProgress({
          job: 'transcribe',
          mediaId: params.mediaId,
          stage: 'transcribing',
          percent: 25,
          message: 'Transcribing locally with whisper.cpp…',
        });

        const language = params.language || 'auto';
        const whisperArgs = buildWhisperCliArgs({
          modelPath,
          wavPath,
          outBasePath,
          language,
        });

        const wRes = await runProcess(runtimeCheck.exePath, whisperArgs, controller.signal);
        if (!wRes.ok) {
          const msg = wRes.canceled
            ? 'Transcription canceled.'
            : formatWhisperProcessError(wRes.code, wRes.stderr);
          if (!wRes.canceled) logger.warn('whisper', msg);
          sendProgress({
            job: 'transcribe',
            mediaId: params.mediaId,
            stage: wRes.canceled ? 'canceled' : 'error',
            percent: 0,
            error: wRes.canceled ? undefined : msg,
          });
          return { ok: false, canceled: wRes.canceled, error: msg };
        }

        if (!fs.existsSync(jsonPath)) {
          const msg = 'whisper.cpp completed without producing transcript JSON output.';
          logger.warn('whisper', msg);
          sendProgress({ job: 'transcribe', mediaId: params.mediaId, stage: 'error', percent: 0, error: msg });
          return { ok: false, error: msg };
        }

        const jsonText = fs.readFileSync(jsonPath, 'utf8');
        const words = parseWhisperJsonOutput(jsonText, params.mediaId);

        sendProgress({
          job: 'transcribe',
          mediaId: params.mediaId,
          stage: 'done',
          percent: 100,
          message: `Transcribed ${words.length} word(s).`,
        });

        return { ok: true, words, language };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        logger.warn('whisper', `Transcription error: ${msg}`);
        sendProgress({ job: 'transcribe', mediaId: params.mediaId, stage: 'error', percent: 0, error: msg });
        return { ok: false, error: msg };
      } finally {
        safeRmDir(tempDir);
        if (activeTempDir === tempDir) activeTempDir = null;
        if (activeController === controller) {
          activeController = null;
          activeJob = null;
        }
      }
    }
  );

  ipcMain.handle('whisper:cancel', async () => {
    const canceled = cancelActive();
    return { ok: canceled };
  });
}
