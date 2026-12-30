import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeImage, safeStorage, session } from 'electron';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import { GoogleGenAI, Modality } from '@google/genai';

const AI_CONFIG_FILE = path.join(app.getPath('userData'), 'ai-config.json');
const AI_CHAT_STORE_FILE = path.join(app.getPath('userData'), 'ai-conversations.json');
const AI_GENERATED_MEDIA_DIR = path.join(app.getPath('userData'), 'generated-media');
const DEFAULT_CHAT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_LIVE_TRANSCRIBE_MODEL = 'gemini-transcribe-live-1';
const DEFAULT_ANALYSIS_MODEL = 'gemini-helium';
const DEFAULT_TTS_MODEL = 'gemini-3.8-flash-lite-tts';

const activeInteractionControllers = new Map<string, AbortController>();
let liveTranscribeSession: any = null;
let liveCallSession: any = null;

let cachedKey: string | null = null;
let cachedClient: GoogleGenAI | null = null;
let cachedBetaKey: string | null = null;
let cachedBetaClient: GoogleGenAI | null = null;

function getGenAiClient(apiKey: string, beta = false): GoogleGenAI {
  if (beta) {
    if (cachedBetaKey !== apiKey || !cachedBetaClient) {
      cachedBetaKey = apiKey;
      cachedBetaClient = new GoogleGenAI({
        apiKey,
        httpOptions: { apiVersion: 'v1beta', timeout: 15_000 },
      });
    }
    return cachedBetaClient;
  }
  if (cachedKey !== apiKey || !cachedClient) {
    cachedKey = apiKey;
    cachedClient = new GoogleGenAI({ apiKey });
  }
  return cachedClient;
}

interface PersistedAiConfig {
  encryptedApiKey?: string;
  plainApiKey?: string;
  model?: string;
}

function readAiConfig(): PersistedAiConfig {
  try {
    if (fs.existsSync(AI_CONFIG_FILE)) {
      return JSON.parse(fs.readFileSync(AI_CONFIG_FILE, 'utf8')) || {};
    }
  } catch {}
  return {};
}

function writeAiConfig(cfg: PersistedAiConfig): void {
  try {
    fs.mkdirSync(path.dirname(AI_CONFIG_FILE), { recursive: true });
    fs.writeFileSync(AI_CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
  } catch {}
}

function redactDiagnosticText(input: string): string {
  return String(input || '')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_GOOGLE_KEY]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/g, '[REDACTED_API_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b(api_?key|gemini_?key|stream_?key|password|secret|token|authorization)\s*=\s*([^\s&;,]+)/gi, '$1=[REDACTED]')
    .replace(/(rtmps?:\/\/[^/\s]+\/[^/\s]+\/)([^\s"']+)/gi, '$1[REDACTED_STREAM_KEY]');
}

function resolveApiKey(): { apiKey: string | null; source: 'saved' | 'none' } {
  // Server-side AI key stays on the server only; desktop only resolves the customer's own local safeStorage key.
  const cfg = readAiConfig();
  if (cfg.encryptedApiKey) {
    try {
      const buf = Buffer.from(cfg.encryptedApiKey, 'base64');
      if (safeStorage.isEncryptionAvailable()) {
        const decrypted = safeStorage.decryptString(buf).trim();
        if (decrypted) return { apiKey: decrypted, source: 'saved' };
      }
    } catch {}
  }
  if (cfg.plainApiKey && cfg.plainApiKey.trim()) {
    return { apiKey: cfg.plainApiKey.trim(), source: 'saved' };
  }
  return { apiKey: null, source: 'none' };
}

function extractTextAndFunctionCalls(interaction: any): {
  outputText: string | null;
  functionCalls: Array<{ id: string; name: string; arguments: Record<string, any> }>;
} {
  const steps: any[] = Array.isArray(interaction?.steps)
    ? interaction.steps
    : Array.isArray(interaction?.outputs)
      ? interaction.outputs
      : [];

  const functionCalls = steps
    .filter((s: any) => s?.type === 'function_call')
    .map((s: any) => ({
      id: s.id,
      name: s.name,
      arguments: s.arguments || {},
    }));

  let outputText: string | null = interaction?.output_text || null;
  if (!outputText) {
    const collected: string[] = [];
    for (const step of steps) {
      if (step?.type === 'text' && typeof step.text === 'string') {
        collected.push(step.text);
      } else if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === 'text' && typeof item.text === 'string') {
            collected.push(item.text);
          }
        }
      }
    }
    if (collected.length > 0) {
      outputText = collected.join('\n').trim();
    }
  }

  return { outputText, functionCalls };
}

function guessMediaMimeType(filePath: string): { mimeType: string; contentType: 'video' | 'audio' } {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp3') return { mimeType: 'audio/mp3', contentType: 'audio' };
  if (ext === '.wav') return { mimeType: 'audio/wav', contentType: 'audio' };
  if (ext === '.m4a') return { mimeType: 'audio/m4a', contentType: 'audio' };
  if (ext === '.ogg') return { mimeType: 'audio/ogg', contentType: 'audio' };
  if (ext === '.flac') return { mimeType: 'audio/flac', contentType: 'audio' };
  if (ext === '.webm') return { mimeType: 'video/webm', contentType: 'video' };
  if (ext === '.mov') return { mimeType: 'video/quicktime', contentType: 'video' };
  if (ext === '.mkv') return { mimeType: 'video/x-matroska', contentType: 'video' };
  return { mimeType: 'video/mp4', contentType: 'video' };
}

export function registerAiIpcHandlers(getFfmpegPath?: () => string): void {
  ipcMain.handle('ai:get-status', async () => {
    const { apiKey, source } = resolveApiKey();
    const cfg = readAiConfig();
    return {
      hasKey: Boolean(apiKey),
      source,
      model: cfg.model || DEFAULT_CHAT_MODEL,
      safeStorageAvailable: safeStorage.isEncryptionAvailable(),
    };
  });

  ipcMain.handle('ai:get-readonly-diagnostics', async () => {
    const mem = process.memoryUsage();
    const diag = {
      collectedAt: new Date().toISOString(),
      readOnly: true,
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron,
      nodeVersion: process.versions.node,
      platform: os.platform(),
      arch: os.arch(),
      osRelease: os.release(),
      totalMemMb: Math.round(os.totalmem() / (1024 * 1024)),
      freeMemMb: Math.round(os.freemem() / (1024 * 1024)),
      processRssMb: Math.round(mem.rss / (1024 * 1024)),
      safeStorageAvailable: safeStorage.isEncryptionAvailable(),
      ownKeyConfiguredLocally: resolveApiKey().source === 'saved',
      note: redactDiagnosticText('Safe diagnostics snapshot. No local files or settings were modified.'),
    };
    return diag;
  });

  ipcMain.handle('ai:clear-safe-cache', async () => {
    try {
      // Clears only Chromium HTTP/media cache; preserves localStorage (licenses, locks, user), ai-config.json (safeStorage keys), projects, and recordings.
      await session.defaultSession.clearCache();
      return { ok: true, preserved: ['license', 'lock_state', 'saved_keys', 'projects', 'recordings'] };
    } catch (err: any) {
      return { ok: false, error: err?.message || 'Failed to clear app cache.' };
    }
  });

  ipcMain.handle('ai:relaunch-app', async () => {
    app.relaunch();
    app.exit(0);
    return { ok: true };
  });

  ipcMain.handle('ai:warm-up', async () => {
    try {
      const { apiKey } = resolveApiKey();
      if (apiKey) getGenAiClient(apiKey);
      // Warm TLS/DNS socket silently
      await fetch('https://generativelanguage.googleapis.com/', { method: 'HEAD' }).catch(() => {});
      return { ok: true };
    } catch {
      return { ok: false };
    }
  });

  ipcMain.handle('ai:save-key', async (_event, rawKey: string) => {
    const trimmed = (rawKey || '').trim();
    if (!trimmed) return { success: false, error: 'Empty API key' };

    const cfg = readAiConfig();
    if (safeStorage.isEncryptionAvailable()) {
      cfg.encryptedApiKey = safeStorage.encryptString(trimmed).toString('base64');
      delete cfg.plainApiKey;
    } else {
      cfg.plainApiKey = trimmed;
      delete cfg.encryptedApiKey;
    }
    writeAiConfig(cfg);
    return { success: true };
  });

  ipcMain.handle('ai:clear-key', async () => {
    const cfg = readAiConfig();
    delete cfg.encryptedApiKey;
    delete cfg.plainApiKey;
    writeAiConfig(cfg);
    return { success: true };
  });

  ipcMain.handle('ai:cancel-interaction', async (_event, requestId?: string) => {
    if (requestId) {
      const ctrl = activeInteractionControllers.get(requestId);
      if (ctrl) {
        ctrl.abort();
        activeInteractionControllers.delete(requestId);
        return { cancelled: true };
      }
      return { cancelled: false };
    }
    let count = 0;
    activeInteractionControllers.forEach((ctrl) => {
      ctrl.abort();
      count += 1;
    });
    activeInteractionControllers.clear();
    return { cancelled: count > 0 };
  });

  ipcMain.handle(
    'ai:run-interaction',
    async (
      event,
      payload: {
        requestId?: string;
        text?: string;
        audioBase64?: string;
        audioMimeType?: string;
        attachments?: Array<{
          kind: 'image' | 'document' | 'text' | 'video' | 'audio';
          mimeType: string;
          data: string;
          name?: string;
          filePath?: string;
        }>;
        systemInstruction: string;
        tools: any[];
        previousInteractionId?: string;
        functionResults?: Array<{ callId: string; name: string; result: string; isError?: boolean }>;
        stream?: boolean;
      }
    ) => {
      const { apiKey } = resolveApiKey();
      if (!apiKey) {
        return { success: false, errorCode: 'NO_API_KEY', error: 'AI service key is not configured on the host.' };
      }

      const reqId = payload.requestId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const client = getGenAiClient(apiKey);
        const inputContent: any[] = [];
        let hasVideoAttachment = false;

        if (payload.functionResults && payload.functionResults.length > 0) {
          for (const fr of payload.functionResults) {
            inputContent.push({
              type: 'function_result',
              name: fr.name,
              call_id: fr.callId,
              result: fr.result,
              ...(fr.isError ? { is_error: true } : {}),
            });
          }
        } else {
          if (payload.audioBase64) {
            inputContent.push({
              type: 'audio',
              data: payload.audioBase64,
              mime_type: payload.audioMimeType || 'audio/webm',
            });
          }
          if (payload.attachments && payload.attachments.length > 0) {
            for (const att of payload.attachments) {
              if (att.kind === 'image') {
                const imgData =
                  att.data ||
                  (att.filePath && fs.existsSync(att.filePath)
                    ? fs.readFileSync(att.filePath).toString('base64')
                    : '');
                if (imgData) {
                  inputContent.push({
                    type: 'image',
                    data: imgData,
                    mime_type: att.mimeType || 'image/png',
                  });
                }
              } else if (att.kind === 'video') {
                hasVideoAttachment = true;
                if (att.filePath && fs.existsSync(att.filePath)) {
                  const uploadClient = new GoogleGenAI({ apiKey, httpOptions: { timeout: 180_000 } });
                  const { mimeType } = guessMediaMimeType(att.filePath);
                  const uploaded = await uploadClient.files.upload({
                    file: att.filePath,
                    config: { mimeType: att.mimeType || mimeType },
                  });
                  let fileInfo = await uploadClient.files.get({ name: uploaded.name || '' });
                  let attempts = 0;
                  while (
                    fileInfo.state === 'PROCESSING' &&
                    attempts < 40 &&
                    !controller.signal.aborted
                  ) {
                    await new Promise((r) => setTimeout(r, 2000));
                    fileInfo = await uploadClient.files.get({ name: uploaded.name || '' });
                    attempts += 1;
                  }
                  if (controller.signal.aborted) {
                    return { success: false, cancelled: true };
                  }
                  if (fileInfo.state === 'FAILED') {
                    return { success: false, error: `Failed to process video: ${att.name || 'video'}` };
                  }
                  inputContent.push({
                    type: 'video',
                    uri: fileInfo.uri || uploaded.uri,
                    mime_type: fileInfo.mimeType || att.mimeType || mimeType,
                  });
                } else if (att.data) {
                  inputContent.push({
                    type: 'video',
                    data: att.data,
                    mime_type: att.mimeType || 'video/mp4',
                  });
                }
              } else if (att.kind === 'audio') {
                const audioData =
                  att.data ||
                  (att.filePath && fs.existsSync(att.filePath)
                    ? fs.readFileSync(att.filePath).toString('base64')
                    : '');
                if (audioData) {
                  inputContent.push({
                    type: 'audio',
                    data: audioData,
                    mime_type: att.mimeType || 'audio/mp3',
                  });
                }
              } else if (att.kind === 'document') {
                inputContent.push({
                  type: 'document',
                  data: att.data,
                  mime_type: att.mimeType || 'application/pdf',
                });
              } else if (att.kind === 'text' && att.data) {
                inputContent.push({
                  type: 'text',
                  text: `[Attached file: ${att.name || 'file'}]\n${att.data}`,
                });
              }
            }
          }
          if (payload.text) {
            inputContent.push({
              type: 'text',
              text: payload.text,
            });
          }
        }

        const params: any = {
          model: DEFAULT_CHAT_MODEL,
          system_instruction: payload.systemInstruction,
          input:
            inputContent.length === 1 && inputContent[0].type === 'text'
              ? inputContent[0].text
              : inputContent,
          generation_config: {
            thinking_level: 'minimal',
          },
          ...(payload.tools && payload.tools.length > 0 ? { tools: payload.tools } : {}),
          ...(payload.previousInteractionId
            ? { previous_interaction_id: payload.previousInteractionId }
            : {}),
        };

        const reqOpts = {
          signal: controller.signal,
          timeout_ms: hasVideoAttachment ? 120_000 : 25_000,
          retries: { strategy: 'none' as const },
        };
        const t0 = Date.now();
        console.log(`[AI] ${reqId} start model=${DEFAULT_CHAT_MODEL} tools=${payload.tools?.length || 0}`);

        const shouldStream = payload.stream !== false;
        if (!shouldStream) {
          const interaction: any = await client.interactions.create(params, reqOpts);
          const { outputText, functionCalls } = extractTextAndFunctionCalls(interaction);
          console.log(
            `[AI] ${reqId} unary done in ${Date.now() - t0}ms textLen=${outputText?.length || 0}`
          );
          return {
            success: true,
            interactionId: interaction.id,
            outputText,
            functionCalls,
          };
        }

        const streamResp: any = await client.interactions.create(
          { ...params, stream: true },
          reqOpts
        );

        let interactionId: string | undefined;
        let streamedText = '';
        let firstDeltaLogged = false;
        let completedInteraction: any = null;
        const pendingCalls = new Map<number, { id: string; name: string; argsText: string; rawArgs?: Record<string, any> }>();

        for await (const sse of streamResp) {
          if (controller.signal.aborted) break;

          if (sse?.event_type === 'interaction.created') {
            interactionId = sse?.interaction?.id || interactionId;
          } else if (sse?.event_type === 'step.start') {
            const step = sse?.step;
            if (step?.type === 'function_call') {
              const idx = typeof sse.index === 'number' ? sse.index : pendingCalls.size;
              pendingCalls.set(idx, {
                id: step.id,
                name: step.name,
                argsText: '',
                rawArgs: step.arguments,
              });
            }
          } else if (sse?.event_type === 'step.delta') {
            const delta = sse?.delta;
            if (delta?.type === 'text' && typeof delta.text === 'string') {
              if (!firstDeltaLogged) {
                firstDeltaLogged = true;
                console.log(`[AI] ${reqId} first token in ${Date.now() - t0}ms`);
              }
              streamedText += delta.text;
              if (!event.sender.isDestroyed()) {
                event.sender.send('ai:stream-delta', {
                  requestId: reqId,
                  textDelta: delta.text,
                });
              }
            } else if (delta?.type === 'arguments_delta' && typeof delta.arguments === 'string') {
              const idx = typeof sse.index === 'number' ? sse.index : 0;
              const entry = pendingCalls.get(idx);
              if (entry) entry.argsText += delta.arguments;
            }
          } else if (sse?.event_type === 'interaction.completed') {
            completedInteraction = sse?.interaction || null;
            interactionId = completedInteraction?.id || interactionId;
          }
        }
        console.log(`[AI] ${reqId} stream finished in ${Date.now() - t0}ms`);

        if (controller.signal.aborted) {
          return {
            success: false,
            cancelled: true,
            interactionId,
            outputText: streamedText || null,
            functionCalls: [],
          };
        }

        let functionCalls: Array<{ id: string; name: string; arguments: Record<string, any> }> = [];
        let finalText: string | null = streamedText.trim() || null;

        if (completedInteraction) {
          const parsed = extractTextAndFunctionCalls(completedInteraction);
          if (parsed.functionCalls.length > 0) {
            functionCalls = parsed.functionCalls;
          }
          if (!finalText && parsed.outputText) {
            finalText = parsed.outputText;
          }
        }

        if (functionCalls.length === 0 && pendingCalls.size > 0) {
          pendingCalls.forEach((fc) => {
            let parsedArgs: Record<string, any> = fc.rawArgs || {};
            if (fc.argsText.trim()) {
              try {
                parsedArgs = JSON.parse(fc.argsText);
              } catch {}
            }
            functionCalls.push({ id: fc.id, name: fc.name, arguments: parsedArgs });
          });
        }

        return {
          success: true,
          interactionId,
          outputText: finalText,
          functionCalls,
        };
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          console.log(`[AI] ${reqId} aborted by user`);
          return {
            success: false,
            cancelled: true,
            outputText: null,
            functionCalls: [],
          };
        }
        console.error(`[AI] ${reqId} error:`, err?.message || err);
        return {
          success: false,
          errorCode: 'API_ERROR',
          error: err?.message || 'Gemini interaction failed.',
        };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle('ai:speak', async (_event, text: string, voice = 'Kore') => {
    const { apiKey } = resolveApiKey();
    const cleanText = (text || '').trim();
    if (!apiKey || !cleanText) {
      return { success: false };
    }

    try {
      const client = getGenAiClient(apiKey, true);
      const interaction: any = await client.interactions.create({
        model: DEFAULT_TTS_MODEL,
        input: [
          {
            type: 'user_input',
            content: [
              {
                type: 'text',
                text: cleanText.slice(0, 600),
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [{ voice }],
        },
      } as any);

      const audio = interaction?.output_audio;
      if (audio?.data) {
        return {
          success: true,
          data: audio.data,
          mimeType: audio.mime_type || 'audio/wav',
        };
      }
      return { success: false };
    } catch {
      return { success: false };
    }
  });

  ipcMain.handle(
    'ai:analyze-recording',
    async (
      _event,
      payload: {
        filePath?: string;
        transcriptText?: string;
        targetLanguage?: string;
      }
    ) => {
      const { apiKey } = resolveApiKey();
      if (!apiKey) {
        return { success: false, error: 'MyStudio AI service is unavailable right now.' };
      }

      const targetLang = (payload.targetLanguage || 'Same as spoken language').trim();
      const client = new GoogleGenAI({ apiKey, httpOptions: { timeout: 240_000 } });
      let uploadedFileName: string | null = null;

      try {
        const inputBlocks: any[] = [];

        if (payload.filePath) {
          if (!fs.existsSync(payload.filePath)) {
            return { success: false, error: 'Selected recording file does not exist.' };
          }
          const { mimeType, contentType } = guessMediaMimeType(payload.filePath);
          const uploaded = await client.files.upload({
            file: payload.filePath,
            config: { mimeType },
          });
          uploadedFileName = uploaded.name || null;

          let fileInfo = await client.files.get({ name: uploaded.name || '' });
          let attempts = 0;
          while (fileInfo.state === 'PROCESSING' && attempts < 40) {
            await new Promise((r) => setTimeout(r, 3000));
            fileInfo = await client.files.get({ name: uploaded.name || '' });
            attempts += 1;
          }
          if (fileInfo.state === 'FAILED') {
            return { success: false, error: 'Gemini File API failed to process this recording.' };
          }

          inputBlocks.push({
            type: contentType,
            uri: fileInfo.uri || uploaded.uri,
            mime_type: fileInfo.mimeType || mimeType,
          });
        }

        const promptText = payload.transcriptText
          ? `Analyze this recording transcript/notes and output everything in ${targetLang}:\n\n${payload.transcriptText}`
          : `Analyze this recording carefully and produce chapters, full transcript, structured Markdown lecture/meeting notes, and top 9:16 viral Shorts highlight clips. Write all human-readable output in: ${targetLang}.`;

        inputBlocks.push({ type: 'text', text: promptText });

        const interaction: any = await client.interactions.create({
          model: DEFAULT_ANALYSIS_MODEL,
          system_instruction:
            'You are MyStudio Creator AI. Analyze video/audio recordings accurately. For highlights, pick genuinely engaging 12-45 second self-contained moments with exact startSec and endSec numbers within the media duration. Format markdownNotes cleanly with headings, bullet takeaways, and action items.',
          input: inputBlocks,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                detectedLanguage: { type: 'string' },
                summary: { type: 'string' },
                chapters: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      timestamp: { type: 'string' },
                      startSec: { type: 'number' },
                      title: { type: 'string' },
                      summary: { type: 'string' },
                    },
                    required: ['timestamp', 'startSec', 'title', 'summary'],
                  },
                },
                highlights: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      title: { type: 'string' },
                      startSec: { type: 'number' },
                      endSec: { type: 'number' },
                      score: { type: 'number' },
                      hook: { type: 'string' },
                      caption: { type: 'string' },
                      reason: { type: 'string' },
                    },
                    required: ['title', 'startSec', 'endSec', 'score', 'hook', 'caption', 'reason'],
                  },
                },
                markdownNotes: { type: 'string' },
                transcript: { type: 'string' },
              },
              required: ['title', 'detectedLanguage', 'summary', 'chapters', 'highlights', 'markdownNotes', 'transcript'],
            },
          },
        } as any);

        const { outputText } = extractTextAndFunctionCalls(interaction);
        if (!outputText) {
          return { success: false, error: 'Gemini returned an empty analysis.' };
        }

        const parsed = JSON.parse(outputText);
        return { success: true, analysis: parsed };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Recording analysis failed.' };
      } finally {
        if (uploadedFileName) {
          client.files.delete({ name: uploadedFileName }).catch(() => {});
        }
      }
    }
  );

  ipcMain.handle(
    'ai:export-short-clip',
    async (
      _event,
      payload: {
        sourcePath: string;
        startSec: number;
        endSec: number;
        title?: string;
        vertical916?: boolean;
      }
    ) => {
      try {
        if (!payload.sourcePath || !fs.existsSync(payload.sourcePath)) {
          return { success: false, error: 'Source video file not found.' };
        }
        const start = Math.max(0, Number(payload.startSec) || 0);
        const duration = Math.max(2, (Number(payload.endSec) || start + 15) - start);
        const dir = path.dirname(payload.sourcePath);
        const base = path.basename(payload.sourcePath, path.extname(payload.sourcePath));
        const safeTitle = (payload.title || 'short')
          .replace(/[^a-zA-Z0-9_-]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 32) || 'short';
        const suffix = payload.vertical916 === false ? 'clip' : '9x16_short';
        const outPath = path.join(dir, `${base}_${safeTitle}_${Math.round(start)}s_${suffix}.mp4`);

        const ffmpegPath = getFfmpegPath ? getFfmpegPath() : 'ffmpeg';
        const args = [
          '-y',
          '-ss',
          String(start),
          '-i',
          payload.sourcePath,
          '-t',
          String(duration),
          ...(payload.vertical916 === false
            ? []
            : ['-vf', 'crop=min(iw\\,ih*9/16):ih:(iw-min(iw\\,ih*9/16))/2:0,scale=1080:1920']),
          '-c:v',
          'libx264',
          '-preset',
          'veryfast',
          '-crf',
          '21',
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-movflags',
          '+faststart',
          outPath,
        ];

        await new Promise<void>((resolve, reject) => {
          execFile(ffmpegPath, args, { maxBuffer: 1024 * 1024 * 10 }, (err, _stdout, stderr) => {
            if (err) {
              reject(new Error(stderr || err.message));
            } else {
              resolve();
            }
          });
        });

        return { success: true, outputPath: outPath };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to export 9:16 Short.' };
      }
    }
  );

  ipcMain.handle('ai:live-transcribe-start', async (event) => {
    const { apiKey } = resolveApiKey();
    if (!apiKey) {
      return { success: false, error: 'Missing API key' };
    }

    try {
      if (liveTranscribeSession) {
        try {
          liveTranscribeSession.close();
        } catch {}
        liveTranscribeSession = null;
      }

      const client = getGenAiClient(apiKey, true);
      const t0 = Date.now();
      const session = await client.live.connect({
        model: DEFAULT_LIVE_TRANSCRIBE_MODEL,
        config: {
          responseModalities: [Modality.TEXT],
          inputAudioTranscription: {},
        },
        callbacks: {
          onmessage: (msg: any) => {
            const sc = msg?.serverContent;
            if (!sc || event.sender.isDestroyed()) return;

            if (sc.interimInputTranscription?.text) {
              event.sender.send('ai:live-transcribe-event', {
                type: 'interim',
                text: sc.interimInputTranscription.text,
              });
            }
            if (sc.inputTranscription && sc.inputTranscription.text !== undefined) {
              event.sender.send('ai:live-transcribe-event', {
                type: 'final',
                text: sc.inputTranscription.text || '',
              });
            }
          },
          onerror: (err: any) => {
            console.error('[AI Live Transcribe] error:', err?.message || err);
            if (!event.sender.isDestroyed()) {
              event.sender.send('ai:live-transcribe-event', {
                type: 'error',
                error: err?.message || 'Live transcription error',
              });
            }
          },
          onclose: () => {
            if (liveTranscribeSession === session) {
              liveTranscribeSession = null;
            }
            if (!event.sender.isDestroyed()) {
              event.sender.send('ai:live-transcribe-event', { type: 'closed' });
            }
          },
        },
      });

      liveTranscribeSession = session;
      console.log(`[AI Live Transcribe] connected (${DEFAULT_LIVE_TRANSCRIBE_MODEL}) in ${Date.now() - t0}ms`);
      return { success: true };
    } catch (err: any) {
      console.error('[AI Live Transcribe] failed to connect:', err?.message || err);
      return { success: false, error: err?.message || 'Failed to connect live transcription' };
    }
  });

  ipcMain.on('ai:live-transcribe-chunk', (_event, base64Pcm: string) => {
    if (!liveTranscribeSession || !base64Pcm) return;
    try {
      liveTranscribeSession.sendRealtimeInput({
        audio: {
          data: base64Pcm,
          mimeType: 'audio/pcm;rate=16000',
        },
      });
    } catch {}
  });

  ipcMain.handle('ai:live-transcribe-stop', async () => {
    const session = liveTranscribeSession;
    if (!session) return { success: true };
    try {
      session.sendRealtimeInput({ audioStreamEnd: true });
      // Allow trailing finalized segment to arrive before closing WebSocket
      await new Promise((r) => setTimeout(r, 450));
    } catch {}
    try {
      session.close();
    } catch {}
    if (liveTranscribeSession === session) {
      liveTranscribeSession = null;
    }
    return { success: true };
  });

  ipcMain.handle(
    'ai:transcribe-dictation',
    async (_event, audioBase64: string, audioMimeType = 'audio/webm') => {
      const { apiKey } = resolveApiKey();
      if (!apiKey || !audioBase64) {
        return { success: false, text: '', status: 'error', error: 'Missing API key or audio' };
      }

      const classifyTranscript = (rawText: string) => {
        const raw = (rawText || '').trim();
        const normalized = raw.toLowerCase().replace(/^["'\s]+|["'\s]+$/g, '');
        const isSilence =
          !normalized ||
          normalized.includes('[[no_speech]]') ||
          /^[[(]?(silence|no speech|no audio|silent|quiet|noise|background noise|static|music|applause|breathing)[)\]]?\.?$/.test(
            normalized
          );
        const isUnintelligible =
          normalized.includes('[[unintelligible]]') ||
          /^[[(]?(unintelligible|inaudible|unclear|indistinct|\.\.\.|\.+)[)\]]?\.?$/.test(
            normalized
          );

        if (isSilence) return { success: true, text: '', status: 'no_speech' as const };
        if (isUnintelligible) return { success: true, text: '', status: 'unintelligible' as const };
        return { success: true, text: raw, status: 'ok' as const };
      };

      // Primary: Dedicated high-accuracy Speech-to-Text model (gemini-transcribe-1 on v1beta)
      try {
        const betaClient = getGenAiClient(apiKey, true);
        const interaction: any = await betaClient.interactions.create(
          {
            model: 'gemini-transcribe-1',
            input: [
              {
                type: 'audio',
                data: audioBase64,
                mime_type: audioMimeType,
              },
            ],
            generation_config: {
              transcription_config: {
                mode: 'verbatim',
              },
            },
          },
          { timeout_ms: 25_000, retries: { strategy: 'none' } }
        );
        const { outputText } = extractTextAndFunctionCalls(interaction);
        const parsed = classifyTranscript(outputText || '');
        console.log(
          `[AI] transcribe-dictation (gemini-transcribe-1) status=${parsed.status} len=${parsed.text.length}`
        );
        return parsed;
      } catch (primaryErr: any) {
        console.warn(
          '[AI] gemini-transcribe-1 fallback to gemini-helium:',
          primaryErr?.message || primaryErr
        );
      }

      // Fallback: High-accuracy multimodal Gemini model if dedicated ASR endpoint errors
      try {
        const client = getGenAiClient(apiKey);
        const interaction: any = await client.interactions.create(
          {
            model: DEFAULT_ANALYSIS_MODEL,
            system_instruction:
              'You are a high-accuracy multilingual speech-to-text transcriber (fluent in English, Hindi, Hinglish, and regional languages). Listen carefully to EVERY syllable from start to finish. Transcribe exact spoken words and names accurately (for example: Vikas, Ishant, MyStudio). If there is only silence or noise with no speech, return EXACTLY [[NO_SPEECH]]. If speech is too muffled or unintelligible, return EXACTLY [[UNINTELLIGIBLE]]. Otherwise return ONLY the exact spoken words — no quotes or commentary.',
            input: [
              {
                type: 'audio',
                data: audioBase64,
                mime_type: audioMimeType,
              },
              {
                type: 'text',
                text: 'Transcribe the complete spoken audio accurately word-for-word, or return [[NO_SPEECH]] / [[UNINTELLIGIBLE]].',
              },
            ],
            generation_config: {
              thinking_level: 'low',
            },
          },
          { timeout_ms: 25_000, retries: { strategy: 'none' } }
        );
        const { outputText } = extractTextAndFunctionCalls(interaction);
        const parsed = classifyTranscript(outputText || '');
        console.log(
          `[AI] transcribe-dictation (gemini-helium) status=${parsed.status} len=${parsed.text.length}`
        );
        return parsed;
      } catch (err: any) {
        return {
          success: false,
          text: '',
          status: 'error',
          error: err?.message || 'Transcription failed',
        };
      }
    }
  );

  ipcMain.handle('ai:pick-chat-attachments', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      properties: (
        process.platform === 'darwin'
          ? ['openFile', 'openDirectory', 'multiSelections']
          : ['openFile', 'multiSelections']
      ) as ('openFile' | 'openDirectory' | 'multiSelections')[],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) {
      return { canceled: true, items: [] };
    }

    const IMAGE_EXTS: Record<string, string> = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.webp': 'image/webp',
      '.gif': 'image/gif',
    };
    const VIDEO_EXTS: Record<string, string> = {
      '.mp4': 'video/mp4',
      '.mov': 'video/quicktime',
      '.webm': 'video/webm',
      '.mkv': 'video/x-matroska',
    };
    const TEXT_EXTS = new Set([
      '.txt', '.md', '.json', '.csv', '.js', '.ts', '.tsx', '.jsx', '.py', '.html', '.css', '.xml', '.yaml', '.yml', '.log',
    ]);

    const items: Array<{
      name: string;
      kind: 'image' | 'document' | 'text' | 'video';
      mimeType: string;
      data: string;
      previewUrl?: string;
      filePath?: string;
    }> = [];

    const readSingleFile = (filePath: string) => {
      if (items.length >= 8) return;
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile()) return;
        const ext = path.extname(filePath).toLowerCase();
        const name = path.basename(filePath);

        if (VIDEO_EXTS[ext]) {
          items.push({
            name,
            kind: 'video',
            mimeType: VIDEO_EXTS[ext],
            data: '',
            filePath,
          });
          return;
        }
        if (stat.size > 15 * 1024 * 1024) return;

        if (IMAGE_EXTS[ext]) {
          const b64 = fs.readFileSync(filePath).toString('base64');
          items.push({
            name,
            kind: 'image',
            mimeType: IMAGE_EXTS[ext],
            data: b64,
            previewUrl: `data:${IMAGE_EXTS[ext]};base64,${b64}`,
          });
        } else if (ext === '.pdf') {
          const b64 = fs.readFileSync(filePath).toString('base64');
          items.push({
            name,
            kind: 'document',
            mimeType: 'application/pdf',
            data: b64,
          });
        } else if (TEXT_EXTS.has(ext) || stat.size < 256 * 1024) {
          const txt = fs.readFileSync(filePath, 'utf8').slice(0, 30_000);
          items.push({
            name,
            kind: 'text',
            mimeType: 'text/plain',
            data: txt,
          });
        }
      } catch {}
    };

    for (const p of res.filePaths) {
      if (items.length >= 8) break;
      try {
        const st = fs.statSync(p);
        if (st.isDirectory()) {
          const entries = fs.readdirSync(p);
          for (const entry of entries) {
            if (items.length >= 8) break;
            if (entry.startsWith('.')) continue;
            readSingleFile(path.join(p, entry));
          }
        } else if (st.isFile()) {
          readSingleFile(p);
        }
      } catch {}
    }

    return { canceled: false, items };
  });

  ipcMain.handle('ai:pick-media-file', async () => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      properties: ['openFile'] as ('openFile')[],
      filters: [{ name: 'Media Files', extensions: ['mp4', 'mkv', 'mov', 'webm', 'mp3', 'wav', 'm4a'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return { canceled: true };
    return { canceled: false, filePath: res.filePaths[0], name: path.basename(res.filePaths[0]) };
  });

  ipcMain.handle('ai:save-markdown-file', async (_event, defaultName: string, content: string) => {
    const win = BrowserWindow.getFocusedWindow();
    const opts = {
      defaultPath: defaultName || 'mystudio-notes.md',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    };
    const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
    if (res.canceled || !res.filePath) return { success: false, canceled: true };
    fs.writeFileSync(res.filePath, content, 'utf8');
    return { success: true, filePath: res.filePath };
  });

  ipcMain.handle('ai:copy-image', async (_event, dataUrl: string) => {
    try {
      if (!dataUrl || typeof dataUrl !== 'string') {
        return { success: false, error: 'Missing image data' };
      }
      const img = nativeImage.createFromDataURL(dataUrl);
      if (img.isEmpty()) {
        return { success: false, error: 'Invalid or empty image' };
      }
      clipboard.writeImage(img);
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Clipboard copy failed' };
    }
  });

  ipcMain.handle('ai:copy-file', async (_event, filePath: string) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) {
        return { success: false, error: 'Source file not found' };
      }
      if (process.platform === 'darwin') {
        clipboard.writeBuffer(
          'public.file-url',
          Buffer.from(pathToFileURL(filePath).toString(), 'utf8')
        );
      } else {
        clipboard.writeText(filePath);
      }
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'File copy failed' };
    }
  });

  ipcMain.handle('ai:download-image', async (_event, dataUrl: string, suggestedName?: string) => {
    try {
      if (!dataUrl || typeof dataUrl !== 'string') {
        return { success: false, error: 'Missing image data' };
      }
      const mimeMatch = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s.exec(dataUrl);
      let ext = '.png';
      let buffer: Buffer;

      if (mimeMatch) {
        const mime = mimeMatch[1].toLowerCase();
        if (mime.includes('jpeg') || mime.includes('jpg')) ext = '.jpg';
        else if (mime.includes('webp')) ext = '.webp';
        else if (mime.includes('gif')) ext = '.gif';
        buffer = Buffer.from(mimeMatch[2], 'base64');
      } else {
        const img = nativeImage.createFromDataURL(dataUrl);
        if (img.isEmpty()) {
          return { success: false, error: 'Invalid image data' };
        }
        buffer = img.toPNG();
      }

      const rawBase = path.basename((suggestedName || 'mystudio-image').replace(/[/\\?%*:|"<>]/g, '_'));
      const currentExt = path.extname(rawBase).toLowerCase();
      const validExts = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
      const baseName = validExts.has(currentExt) ? rawBase.slice(0, -currentExt.length) : rawBase;
      const finalExt = validExts.has(currentExt) ? currentExt : ext;
      const defaultPath = path.join(app.getPath('downloads'), `${baseName}${finalExt}`);

      const win = BrowserWindow.getFocusedWindow();
      const saveOpts = {
        title: 'Save Image',
        defaultPath,
        filters: [{ name: 'Image', extensions: [finalExt.slice(1), 'png', 'jpg', 'jpeg', 'webp', 'gif'] }],
      };
      const res = win
        ? await dialog.showSaveDialog(win, saveOpts)
        : await dialog.showSaveDialog(saveOpts);
      if (res.canceled || !res.filePath) {
        return { success: false, canceled: true };
      }

      fs.writeFileSync(res.filePath, buffer);
      return { success: true, filePath: res.filePath, fileName: path.basename(res.filePath) };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save image' };
    }
  });

  ipcMain.handle(
    'ai:download-video',
    async (
      _event,
      payload: { filePath?: string; dataBase64?: string; suggestedName?: string; mimeType?: string }
    ) => {
      try {
        const rawBase = path.basename(
          (payload?.suggestedName || 'mystudio-video').replace(/[/\\?%*:|"<>]/g, '_')
        );
        const currentExt = path.extname(rawBase).toLowerCase();
        const validExts = new Set(['.mp4', '.mov', '.webm', '.mkv']);
        const fallbackExt = payload?.mimeType?.includes('quicktime')
          ? '.mov'
          : payload?.mimeType?.includes('webm')
            ? '.webm'
            : payload?.mimeType?.includes('matroska')
              ? '.mkv'
              : '.mp4';
        const baseName = validExts.has(currentExt) ? rawBase.slice(0, -currentExt.length) : rawBase;
        const finalExt = validExts.has(currentExt) ? currentExt : fallbackExt;
        const defaultPath = path.join(app.getPath('downloads'), `${baseName}${finalExt}`);

        const win = BrowserWindow.getFocusedWindow();
        const saveOpts = {
          title: 'Save Video',
          defaultPath,
          filters: [{ name: 'Video', extensions: [finalExt.slice(1), 'mp4', 'mov', 'webm', 'mkv'] }],
        };
        const res = win
          ? await dialog.showSaveDialog(win, saveOpts)
          : await dialog.showSaveDialog(saveOpts);
        if (res.canceled || !res.filePath) {
          return { success: false, canceled: true };
        }

        if (payload?.filePath && fs.existsSync(payload.filePath)) {
          fs.copyFileSync(payload.filePath, res.filePath);
          return { success: true, filePath: res.filePath, fileName: path.basename(res.filePath) };
        }
        if (payload?.dataBase64) {
          fs.writeFileSync(res.filePath, Buffer.from(payload.dataBase64, 'base64'));
          return { success: true, filePath: res.filePath, fileName: path.basename(res.filePath) };
        }
        return { success: false, error: 'Missing video source' };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save video' };
      }
    }
  );

  ipcMain.handle('ai:load-chat-store', async () => {
    try {
      if (!fs.existsSync(AI_CHAT_STORE_FILE)) {
        return { success: true, store: null };
      }
      const raw = fs.readFileSync(AI_CHAT_STORE_FILE, 'utf8');
      return { success: true, store: JSON.parse(raw) };
    } catch {
      return { success: false, store: null };
    }
  });

  ipcMain.handle('ai:save-chat-store', async (_event, store: any) => {
    try {
      if (!store || typeof store !== 'object') {
        return { success: false };
      }
      fs.writeFileSync(AI_CHAT_STORE_FILE, JSON.stringify(store), 'utf8');
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save chat history' };
    }
  });

  ipcMain.handle('ai:generate-title', async (_event, promptText: string) => {
    const { apiKey } = resolveApiKey();
    const cleanedInput = (promptText || '').trim().slice(0, 400);
    if (!apiKey || !cleanedInput) {
      return { success: false, title: '' };
    }
    try {
      const client = getGenAiClient(apiKey);
      const interaction: any = await client.interactions.create(
        {
          model: DEFAULT_CHAT_MODEL,
          system_instruction:
            'Generate a crisp 3 to 6 word conversation title in the same language as the user message. Return ONLY the plain title text — no quotes, no emojis, no trailing punctuation.',
          input: cleanedInput,
          generation_config: {
            thinking_level: 'minimal',
          },
        },
        { timeout_ms: 8_000, retries: { strategy: 'none' } }
      );
      const { outputText } = extractTextAndFunctionCalls(interaction);
      const title = (outputText || '').replace(/^["'\s]+|["'\s.]+$/g, '').trim();
      return { success: true, title: title.slice(0, 64) };
    } catch {
      return { success: false, title: '' };
    }
  });

  ipcMain.handle(
    'ai:generate-image',
    async (
      _event,
      payload: {
        requestId?: string;
        prompt: string;
        aspectRatio?: string;
        imageSize?: '512' | '1K' | '2K' | '4K';
        transparent?: boolean;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
      }
    ) => {
      const { apiKey } = resolveApiKey();
      if (!apiKey) {
        return { success: false, error: 'Missing Gemini API key.' };
      }

      const reqId = payload.requestId || `img_${Date.now()}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const inputContent: any[] = [];
        if (payload.referenceImages && payload.referenceImages.length > 0) {
          for (const ref of payload.referenceImages.slice(0, 8)) {
            let b64 = ref.data || '';
            if (!b64 && ref.filePath && fs.existsSync(ref.filePath)) {
              b64 = fs.readFileSync(ref.filePath).toString('base64');
            }
            if (b64) {
              inputContent.push({
                type: 'image',
                data: b64,
                mime_type: ref.mimeType || 'image/png',
              });
            }
          }
        }
        inputContent.push({ type: 'text', text: payload.prompt });

        const modelCandidates =
          payload.transparent || payload.imageSize === '4K'
            ? ['gemini-nano-banana-3', 'gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image']
            : ['gemini-nano-banana-2.1', 'gemini-3.1-flash-lite-image', 'gemini-nano-banana-3'];

        const betaClient = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta', timeout: 180_000 },
        });

        let lastErr: any = null;
        for (const modelName of modelCandidates) {
          if (controller.signal.aborted) {
            return { success: false, cancelled: true };
          }
          try {
            const isNb3 = modelName === 'gemini-nano-banana-3';
            const responseFormat: Record<string, any> = {
              type: 'image',
              ...(payload.aspectRatio ? { aspect_ratio: payload.aspectRatio } : {}),
              ...(payload.imageSize ? { image_size: payload.imageSize } : {}),
              ...(isNb3 ? { mime_type: 'image/png' } : {}),
              ...(isNb3 && payload.transparent ? { background: 'transparent' } : {}),
            };

            const params: any = {
              model: modelName,
              input:
                inputContent.length === 1
                  ? payload.prompt
                  : inputContent,
              response_modalities: ['text', 'image'],
              response_format: responseFormat,
              ...(isNb3 ? { generation_config: { thinking_level: 'medium' } } : {}),
            };

            console.log(`[AI] ${reqId} generate-image model=${modelName}`);
            const interaction: any = await betaClient.interactions.create(params, {
              signal: controller.signal,
              timeout_ms: 180_000,
              retries: { strategy: 'none' },
            });

            let imgData: string | undefined = interaction?.output_image?.data;
            let imgMime: string = interaction?.output_image?.mime_type || 'image/png';
            if (!imgData && Array.isArray(interaction?.steps)) {
              for (const step of interaction.steps) {
                if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
                for (const item of step.content) {
                  if (item?.type === 'image' && item?.data) {
                    imgData = item.data;
                    imgMime = item.mime_type || 'image/png';
                  }
                }
              }
            }

            if (!imgData) {
              lastErr = new Error(interaction?.output_text || 'Model returned no image output.');
              continue;
            }

            fs.mkdirSync(AI_GENERATED_MEDIA_DIR, { recursive: true });
            const ext = imgMime.includes('jpeg') ? '.jpg' : imgMime.includes('webp') ? '.webp' : '.png';
            const fileName = `mystudio_img_${Date.now()}${ext}`;
            const filePath = path.join(AI_GENERATED_MEDIA_DIR, fileName);
            fs.writeFileSync(filePath, Buffer.from(imgData, 'base64'));

            return {
              success: true,
              filePath,
              name: fileName,
              mimeType: imgMime,
              data: imgData,
              previewUrl: `data:${imgMime};base64,${imgData}`,
              text: interaction?.output_text || '',
              modelUsed: modelName,
              interactionId: interaction?.id,
            };
          } catch (err: any) {
            if (controller.signal.aborted || err?.name === 'AbortError') {
              return { success: false, cancelled: true };
            }
            lastErr = err;
            console.warn(`[AI] generate-image fallback from ${modelName}:`, err?.message || err);
          }
        }

        return {
          success: false,
          error: lastErr?.message || 'Image generation failed for this API key/tier.',
        };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle(
    'ai:generate-video',
    async (
      _event,
      payload: {
        requestId?: string;
        prompt: string;
        aspectRatio?: '16:9' | '9:16';
        resolution?: '360p' | '720p' | '1080p';
        durationSeconds?: number;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
        sourceVideoPath?: string;
      }
    ) => {
      const { apiKey } = resolveApiKey();
      if (!apiKey) {
        return { success: false, error: 'Missing Gemini API key.' };
      }

      const reqId = payload.requestId || `vid_${Date.now()}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const videoClient = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta', timeout: 480_000 },
        });

        const inputBlocks: any[] = [];

        if (payload.sourceVideoPath && fs.existsSync(payload.sourceVideoPath)) {
          const { mimeType } = guessMediaMimeType(payload.sourceVideoPath);
          const uploaded = await videoClient.files.upload({
            file: payload.sourceVideoPath,
            config: { mimeType },
          });
          let fileInfo = await videoClient.files.get({ name: uploaded.name || '' });
          let attempts = 0;
          while (fileInfo.state === 'PROCESSING' && attempts < 40 && !controller.signal.aborted) {
            await new Promise((r) => setTimeout(r, 2000));
            fileInfo = await videoClient.files.get({ name: uploaded.name || '' });
            attempts += 1;
          }
          if (controller.signal.aborted) return { success: false, cancelled: true };
          if (fileInfo.state === 'FAILED') {
            return { success: false, error: 'Gemini File API failed to process source video.' };
          }
          inputBlocks.push({
            type: 'video',
            uri: fileInfo.uri || uploaded.uri,
            mime_type: fileInfo.mimeType || mimeType,
          });
        }

        if (payload.referenceImages && payload.referenceImages.length > 0) {
          for (const ref of payload.referenceImages.slice(0, 6)) {
            let b64 = ref.data || '';
            if (!b64 && ref.filePath && fs.existsSync(ref.filePath)) {
              b64 = fs.readFileSync(ref.filePath).toString('base64');
            }
            if (b64) {
              inputBlocks.push({
                type: 'image',
                data: b64,
                mime_type: ref.mimeType || 'image/png',
              });
            }
          }
        }

        inputBlocks.push({ type: 'text', text: payload.prompt });

        const clampedDuration = payload.durationSeconds
          ? Math.max(3, Math.min(15, Math.round(payload.durationSeconds)))
          : undefined;

        const responseFormat: Record<string, any> = {
          type: 'video',
          aspect_ratio: payload.aspectRatio === '9:16' ? '9:16' : '16:9',
          resolution:
            payload.resolution === '360p' || payload.resolution === '1080p'
              ? payload.resolution
              : '720p',
          ...(clampedDuration ? { duration: `${clampedDuration}s` } : {}),
        };

        console.log(
          `[AI] ${reqId} generate-video model=gemini-omni-1.2-flash res=${responseFormat.resolution} ar=${responseFormat.aspect_ratio}`
        );

        const interaction: any = await videoClient.interactions.create(
          {
            model: 'gemini-omni-1.2-flash',
            input: inputBlocks.length === 1 ? payload.prompt : inputBlocks,
            response_format: responseFormat,
          },
          {
            signal: controller.signal,
            timeout_ms: 480_000,
            retries: { strategy: 'none' },
          }
        );

        let vidData: string | undefined = interaction?.output_video?.data;
        let vidMime: string = interaction?.output_video?.mime_type || 'video/mp4';
        if (!vidData && Array.isArray(interaction?.steps)) {
          for (const step of interaction.steps) {
            if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
            for (const item of step.content) {
              if (item?.type === 'video' && item?.data) {
                vidData = item.data;
                vidMime = item.mime_type || 'video/mp4';
              }
            }
          }
        }

        if (!vidData) {
          return {
            success: false,
            error:
              interaction?.output_text ||
              'Video generation returned no video output (note: gemini-omni-1.2-flash requires a Paid tier key and is unavailable in restricted regions).',
          };
        }

        fs.mkdirSync(AI_GENERATED_MEDIA_DIR, { recursive: true });
        const fileName = `mystudio_video_${Date.now()}.mp4`;
        const filePath = path.join(AI_GENERATED_MEDIA_DIR, fileName);
        fs.writeFileSync(filePath, Buffer.from(vidData, 'base64'));

        // Extract a preview thumbnail + duration via ffmpeg if available
        let previewUrl: string | undefined;
        let duration: string | undefined = clampedDuration ? `0:${String(clampedDuration).padStart(2, '0')}` : undefined;
        const ffmpegBin = getFfmpegPath?.();
        if (ffmpegBin) {
          await new Promise<void>((resolve) => {
            execFile(
              ffmpegBin,
              ['-y', '-i', filePath, '-ss', '00:00:00.200', '-vframes', '1', '-vf', 'scale=480:-1', '-f', 'image2pipe', '-vcodec', 'png', '-'],
              { encoding: 'buffer', maxBuffer: 10 * 1024 * 1024 },
              (err, stdout) => {
                if (!err && stdout && stdout.length > 0) {
                  previewUrl = `data:image/png;base64,${stdout.toString('base64')}`;
                }
                resolve();
              }
            );
          });
        }

        return {
          success: true,
          filePath,
          name: fileName,
          mimeType: vidMime,
          previewUrl,
          duration,
          text: interaction?.output_text || '',
          modelUsed: 'gemini-omni-1.2-flash',
          interactionId: interaction?.id,
        };
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return { success: false, cancelled: true };
        }
        return {
          success: false,
          error:
            err?.message ||
            'Video generation failed (gemini-omni-1.2-flash requires a Gemini API Paid tier key).',
        };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle(
    'ai:generate-music',
    async (
      _event,
      payload: {
        requestId?: string;
        prompt: string;
        format?: 'mp3' | 'wav';
        clipOnly?: boolean;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
      }
    ) => {
      const { apiKey } = resolveApiKey();
      if (!apiKey) {
        return { success: false, error: 'Missing Gemini API key.' };
      }

      const reqId = payload.requestId || `mus_${Date.now()}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const musicClient = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta', timeout: 300_000 },
        });

        const hasImages = Boolean(payload.referenceImages && payload.referenceImages.length > 0);
        const candidates = hasImages
          ? ['lyria-3.5', 'lyria-3-clip-preview']
          : payload.clipOnly
            ? ['lyria-3-clip-preview', 'lyria-4', 'lyria-3.5']
            : ['lyria-4', 'lyria-3.5', 'lyria-3-clip-preview'];

        let lastErr: any = null;
        for (const modelName of candidates) {
          if (controller.signal.aborted) return { success: false, cancelled: true };
          try {
            const inputBlocks: any[] = [];
            if (hasImages && modelName !== 'lyria-4') {
              for (const ref of (payload.referenceImages || []).slice(0, 4)) {
                let b64 = ref.data || '';
                if (!b64 && ref.filePath && fs.existsSync(ref.filePath)) {
                  b64 = fs.readFileSync(ref.filePath).toString('base64');
                }
                if (b64) {
                  inputBlocks.push({
                    type: 'image',
                    data: b64,
                    mime_type: ref.mimeType || 'image/png',
                  });
                }
              }
            }
            inputBlocks.push({ type: 'text', text: payload.prompt });

            const params: any = {
              model: modelName,
              input: inputBlocks.length === 1 ? payload.prompt : inputBlocks,
              ...(modelName === 'lyria-4' && payload.format === 'wav'
                ? { response_format: { type: 'audio', mime_type: 'audio/wav' } }
                : {}),
            };

            console.log(`[AI] ${reqId} generate-music model=${modelName}`);
            const interaction: any = await musicClient.interactions.create(params, {
              signal: controller.signal,
              timeout_ms: 300_000,
              retries: { strategy: 'none' },
            });

            let audioData: string | undefined = interaction?.output_audio?.data;
            let audioMime: string = interaction?.output_audio?.mime_type || 'audio/mpeg';
            if (!audioData && Array.isArray(interaction?.steps)) {
              for (const step of interaction.steps) {
                if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
                for (const item of step.content) {
                  if (item?.type === 'audio' && item?.data) {
                    audioData = item.data;
                    audioMime = item.mime_type || 'audio/mpeg';
                  }
                }
              }
            }

            if (!audioData) {
              lastErr = new Error(interaction?.output_text || 'Model returned no audio output.');
              continue;
            }

            fs.mkdirSync(AI_GENERATED_MEDIA_DIR, { recursive: true });
            const ext = audioMime.includes('wav') ? '.wav' : '.mp3';
            const fileName = `mystudio_music_${Date.now()}${ext}`;
            const filePath = path.join(AI_GENERATED_MEDIA_DIR, fileName);
            fs.writeFileSync(filePath, Buffer.from(audioData, 'base64'));

            return {
              success: true,
              filePath,
              name: fileName,
              mimeType: audioMime,
              text: interaction?.output_text || '',
              modelUsed: modelName,
              interactionId: interaction?.id,
            };
          } catch (err: any) {
            if (controller.signal.aborted || err?.name === 'AbortError') {
              return { success: false, cancelled: true };
            }
            lastErr = err;
            console.warn(`[AI] generate-music fallback from ${modelName}:`, err?.message || err);
          }
        }

        return {
          success: false,
          error:
            lastErr?.message ||
            'Music generation failed (Lyria models require a Gemini API Paid tier key).',
        };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle(
    'ai:generate-voiceover',
    async (_event, payload: { requestId?: string; text: string; voice?: string }) => {
      const { apiKey } = resolveApiKey();
      const spoken = (payload?.text || '').trim();
      if (!apiKey || !spoken) {
        return { success: false, error: 'Missing API key or voiceover text.' };
      }

      const reqId = payload.requestId || `tts_${Date.now()}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const ttsClient = new GoogleGenAI({
          apiKey,
          httpOptions: { apiVersion: 'v1beta', timeout: 60_000 },
        });
        const voiceName = (payload.voice || 'Fola').trim();
        const candidates = ['gemini-3.8-flash-tts', DEFAULT_TTS_MODEL];

        let lastErr: any = null;
        for (const modelName of candidates) {
          if (controller.signal.aborted) return { success: false, cancelled: true };
          try {
            const interaction: any = await ttsClient.interactions.create(
              {
                model: modelName,
                input: [{ type: 'user_input', content: [{ type: 'text', text: spoken.slice(0, 2000) }] }],
                response_format: { type: 'audio' },
                generation_config: { speech_config: [{ voice: voiceName }] },
              } as any,
              { signal: controller.signal, timeout_ms: 60_000, retries: { strategy: 'none' } }
            );
            const audio = interaction?.output_audio;
            if (!audio?.data) {
              lastErr = new Error('No audio returned by TTS model.');
              continue;
            }
            fs.mkdirSync(AI_GENERATED_MEDIA_DIR, { recursive: true });
            const fileName = `mystudio_voiceover_${Date.now()}.wav`;
            const filePath = path.join(AI_GENERATED_MEDIA_DIR, fileName);
            fs.writeFileSync(filePath, Buffer.from(audio.data, 'base64'));
            return {
              success: true,
              filePath,
              name: fileName,
              mimeType: audio.mime_type || 'audio/wav',
              modelUsed: modelName,
            };
          } catch (err: any) {
            if (controller.signal.aborted || err?.name === 'AbortError') {
              return { success: false, cancelled: true };
            }
            lastErr = err;
          }
        }
        return { success: false, error: lastErr?.message || 'Voiceover generation failed.' };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle(
    'ai:web-search',
    async (_event, payload: { requestId?: string; query: string }) => {
      const { apiKey } = resolveApiKey();
      const q = (payload?.query || '').trim();
      if (!apiKey || !q) {
        return { success: false, error: 'Missing API key or search query.' };
      }
      const reqId = payload.requestId || `web_${Date.now()}`;
      const controller = new AbortController();
      activeInteractionControllers.set(reqId, controller);

      try {
        const client = getGenAiClient(apiKey);
        const interaction: any = await client.interactions.create(
          {
            model: DEFAULT_CHAT_MODEL,
            input: q,
            tools: [{ type: 'google_search' }],
          },
          { signal: controller.signal, timeout_ms: 25_000, retries: { strategy: 'none' } }
        );
        const { outputText } = extractTextAndFunctionCalls(interaction);

        // Extract search URL citations if present in interaction steps
        const sources: Array<{ title: string; url: string }> = [];
        const seenUrls = new Set<string>();
        if (Array.isArray(interaction?.steps)) {
          for (const step of interaction.steps) {
            const results = step?.results || step?.content || [];
            if (Array.isArray(results)) {
              for (const item of results) {
                const url = item?.url || item?.uri || item?.link;
                if (typeof url === 'string' && url.startsWith('http') && !seenUrls.has(url)) {
                  seenUrls.add(url);
                  sources.push({ title: item?.title || url, url });
                }
              }
            }
          }
        }

        return {
          success: true,
          answer: outputText || '',
          sources: sources.slice(0, 6),
        };
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') {
          return { success: false, cancelled: true };
        }
        return { success: false, error: err?.message || 'Web search failed.' };
      } finally {
        activeInteractionControllers.delete(reqId);
      }
    }
  );

  ipcMain.handle(
    'ai:save-text-file',
    async (_event, defaultName: string, content: string) => {
      try {
        const win = BrowserWindow.getFocusedWindow();
        const safeName = path.basename((defaultName || 'snippet.txt').replace(/[/\\?%*:|"<>]/g, '_'));
        const ext = path.extname(safeName).slice(1) || 'txt';
        const opts = {
          title: 'Save File',
          defaultPath: path.join(app.getPath('downloads'), safeName),
          filters: [
            { name: 'Code / Text', extensions: [ext, 'txt', 'md', 'py', 'ts', 'tsx', 'js', 'html', 'css', 'json', 'sh'] },
            { name: 'All Files', extensions: ['*'] },
          ],
        };
        const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
        if (res.canceled || !res.filePath) return { success: false, canceled: true };
        fs.writeFileSync(res.filePath, content ?? '', 'utf8');
        return { success: true, filePath: res.filePath };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save file' };
      }
    }
  );

  ipcMain.handle(
    'ai:download-audio',
    async (_event, payload: { filePath?: string; suggestedName?: string; mimeType?: string }) => {
      try {
        if (!payload?.filePath || !fs.existsSync(payload.filePath)) {
          return { success: false, error: 'Audio file not found' };
        }
        const rawBase = path.basename(
          (payload.suggestedName || 'mystudio-audio.mp3').replace(/[/\\?%*:|"<>]/g, '_')
        );
        const ext = path.extname(rawBase).toLowerCase() || (payload.mimeType?.includes('wav') ? '.wav' : '.mp3');
        const safeName = rawBase.endsWith(ext) ? rawBase : `${rawBase}${ext}`;
        const win = BrowserWindow.getFocusedWindow();
        const opts = {
          title: 'Save Audio',
          defaultPath: path.join(app.getPath('downloads'), safeName),
          filters: [{ name: 'Audio', extensions: [ext.slice(1), 'mp3', 'wav'] }],
        };
        const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
        if (res.canceled || !res.filePath) return { success: false, canceled: true };
        fs.copyFileSync(payload.filePath, res.filePath);
        return { success: true, filePath: res.filePath };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Failed to save audio' };
      }
    }
  );

  // Bidirectional Live Voice Call (gemini-live-1 on v1beta BidiGenerateContent)
  let liveCallWs: WebSocket | null = null;

  ipcMain.handle(
    'ai:live-call-start',
    async (
      event,
      payload?: {
        serverUrl?: string;
        authToken?: string;
        systemInstruction?: string;
        voice?: string;
        tools?: Array<{ name: string; description: string; parameters: any }>;
      }
    ) => {
      if (liveCallSession) {
        try { liveCallSession.close(); } catch {}
        liveCallSession = null;
      }
      if (liveCallWs) {
        try { liveCallWs.close(); } catch {}
        liveCallWs = null;
      }

      const authToken = String(payload?.authToken || '').trim();
      const serverUrl = String(payload?.serverUrl || 'http://localhost:3001').replace(/\/+$/, '');
      if (!authToken) {
        return { success: false, error: 'Sign in required for live voice call (server key & plan limits apply).' };
      }

      const wsUrl = serverUrl.replace(/^http/i, 'ws') + `/ws/ai-live-call?token=${encodeURIComponent(authToken)}`;

      return await new Promise<{ success: boolean; error?: string }>((resolve) => {
        let settled = false;
        const finish = (res: { success: boolean; error?: string }) => {
          if (!settled) {
            settled = true;
            resolve(res);
          }
        };

        try {
          const ws = new WebSocket(wsUrl);
          liveCallWs = ws;

          ws.onopen = () => {
            ws.send(JSON.stringify({
              type: 'start',
              voice: (payload?.voice || 'Fola').trim(),
              systemInstruction: payload?.systemInstruction || 'You are MyStudio AI on a live voice call.',
              tools: payload?.tools || [],
            }));
          };

          ws.onmessage = async (ev: any) => {
            try {
              const raw = typeof ev.data === 'string'
                ? ev.data
                : Buffer.from(await ev.data.arrayBuffer()).toString('utf8');
              const msg = JSON.parse(raw);
              if (msg.type === 'ready') {
                finish({ success: true });
                return;
              }
              if (msg.type === 'error') {
                if (!settled) {
                  finish({ success: false, error: msg.error || 'Live voice call blocked or unavailable.' });
                }
                if (!event.sender.isDestroyed()) {
                  event.sender.send('ai:live-call-event', { type: 'error', error: msg.error });
                }
                return;
              }
              if (!event.sender.isDestroyed()) {
                event.sender.send('ai:live-call-event', msg);
              }
            } catch {}
          };

          ws.onerror = () => {
            finish({ success: false, error: 'Could not connect to server live voice call.' });
            if (!event.sender.isDestroyed()) {
              event.sender.send('ai:live-call-event', { type: 'error', error: 'Live voice call connection error.' });
            }
          };

          ws.onclose = () => {
            if (liveCallWs === ws) liveCallWs = null;
            finish({ success: false, error: 'Live voice call closed.' });
            if (!event.sender.isDestroyed()) {
              event.sender.send('ai:live-call-event', { type: 'closed' });
            }
          };
        } catch (err: any) {
          finish({ success: false, error: err?.message || 'Failed to start live voice call.' });
        }
      });
    }
  );

  ipcMain.on('ai:live-call-chunk', (_event, base64Pcm16k: string) => {
    if (!base64Pcm16k) return;
    if (liveCallWs && liveCallWs.readyState === 1) {
      try {
        liveCallWs.send(JSON.stringify({ type: 'audio-chunk', data: base64Pcm16k }));
      } catch {}
      return;
    }
    if (liveCallSession) {
      try {
        liveCallSession.sendRealtimeInput({
          audio: {
            data: base64Pcm16k,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } catch {}
    }
  });

  ipcMain.handle(
    'ai:live-call-tool-response',
    async (
      _event,
      functionResponses: Array<{ id?: string; name: string; response: Record<string, any> }>
    ) => {
      try {
        if (liveCallWs && liveCallWs.readyState === 1) {
          liveCallWs.send(JSON.stringify({ type: 'tool-response', functionResponses }));
          return { ok: true };
        }
        if (liveCallSession && typeof liveCallSession.sendToolResponse === 'function') {
          liveCallSession.sendToolResponse({ functionResponses });
          return { ok: true };
        }
        return { ok: false, error: 'Live call session not active' };
      } catch (err: any) {
        return { ok: false, error: err?.message || String(err) };
      }
    }
  );

  ipcMain.handle('ai:live-call-stop', async () => {
    const ws = liveCallWs;
    liveCallWs = null;
    if (ws) {
      try { ws.close(); } catch {}
    }
    const session = liveCallSession;
    liveCallSession = null;
    if (session) {
      try {
        session.close();
      } catch {}
    }
    return { success: true };
  });
}
