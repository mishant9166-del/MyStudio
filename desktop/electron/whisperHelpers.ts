import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import path from 'path';

export interface Sha256CheckResult {
  ok: boolean;
  actualSha256?: string;
  error?: string;
}

export function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

export async function verifyFileSha256(
  filePath: string,
  expectedSha256: string
): Promise<Sha256CheckResult> {
  if (!fs.existsSync(filePath)) {
    return { ok: false, error: `File not found: ${filePath}` };
  }
  try {
    const actual = await computeFileSha256(filePath);
    const expected = expectedSha256.trim().toLowerCase();
    if (actual !== expected) {
      return {
        ok: false,
        actualSha256: actual,
        error: `SHA-256 mismatch (expected ${expected.slice(0, 12)}…, got ${actual.slice(0, 12)}…).`,
      };
    }
    return { ok: true, actualSha256: actual };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export interface BinaryManifest {
  releaseTag: string;
  zipSha256: string;
  files: Record<string, string>; // relative path -> sha256
}

function collectExecutableFiles(rootDir: string, currentDir = rootDir): string[] {
  if (!fs.existsSync(currentDir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(currentDir, { withFileTypes: true })) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectExecutableFiles(rootDir, full));
    } else if (/\.(exe|dll)$/i.test(entry.name)) {
      results.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}

export async function writeExtractedBinaryManifest(
  extractDir: string,
  manifestPath: string,
  releaseTag: string,
  zipSha256: string
): Promise<BinaryManifest> {
  const relFiles = collectExecutableFiles(extractDir);
  const files: Record<string, string> = {};
  for (const rel of relFiles) {
    files[rel] = await computeFileSha256(path.join(extractDir, rel));
  }
  const manifest: BinaryManifest = { releaseTag, zipSha256: zipSha256.toLowerCase(), files };
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const tmp = `${manifestPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2), 'utf8');
  fs.renameSync(tmp, manifestPath);
  return manifest;
}

export async function verifyExtractedBinaries(
  extractDir: string,
  manifestPath: string,
  expectedZipSha256: string
): Promise<{ ok: boolean; error?: string; exePath?: string }> {
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, error: 'Whisper binary manifest is missing. Re-download whisper.cpp.' };
  }
  let manifest: BinaryManifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BinaryManifest;
  } catch {
    return { ok: false, error: 'Whisper binary manifest is corrupted. Re-download whisper.cpp.' };
  }
  if (manifest.zipSha256 !== expectedZipSha256.toLowerCase()) {
    return { ok: false, error: 'Whisper binary version does not match the pinned checksum.' };
  }

  const entries = Object.entries(manifest.files || {});
  if (entries.length === 0) {
    return { ok: false, error: 'Whisper binary manifest contains no executable files.' };
  }

  let exePath: string | undefined;
  for (const [rel, expectedHash] of entries) {
    const full = path.join(extractDir, rel);
    const check = await verifyFileSha256(full, expectedHash);
    if (!check.ok) {
      return { ok: false, error: `Integrity check failed for "${rel}": ${check.error}` };
    }
    if (/whisper-cli\.exe$/i.test(rel) || (!exePath && /main\.exe$/i.test(rel))) {
      exePath = full;
    }
  }

  if (!exePath) {
    return { ok: false, error: 'Could not find whisper-cli.exe in verified runtime folder.' };
  }
  return { ok: true, exePath };
}

export function isHttpsUrl(rawUrl: string): boolean {
  try {
    return new URL(rawUrl).protocol === 'https:';
  } catch {
    return false;
  }
}

export interface DownloadResult {
  ok: boolean;
  filePath?: string;
  canceled?: boolean;
  error?: string;
}

/**
 * Downloads a file strictly over HTTPS to a temp .part file, verifies SHA-256 (and optional byte size)
 * before atomic rename, and removes .part immediately on mismatch, error, or cancel.
 */
export function downloadFileWithChecksum(params: {
  url: string;
  destPath: string;
  expectedSha256: string;
  expectedBytes?: number;
  signal?: AbortSignal;
  onProgress?: (percent: number, receivedBytes: number, totalBytes: number) => void;
  maxRedirects?: number;
}): Promise<DownloadResult> {
  const { url, destPath, expectedSha256, expectedBytes, signal, onProgress, maxRedirects = 5 } = params;

  if (!isHttpsUrl(url)) {
    return Promise.resolve({ ok: false, error: 'Refusing non-HTTPS download URL.' });
  }

  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  const partPath = `${destPath}.part`;

  const cleanupPart = () => {
    try {
      if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
    } catch {}
  };

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: DownloadResult) => {
      if (settled) return;
      settled = true;
      if (!res.ok) cleanupPart();
      resolve(res);
    };

    const doRequest = (currentUrl: string, redirectsLeft: number) => {
      if (!isHttpsUrl(currentUrl)) {
        finish({ ok: false, error: 'Redirect to non-HTTPS URL refused.' });
        return;
      }
      if (signal?.aborted) {
        finish({ ok: false, canceled: true, error: 'Download canceled.' });
        return;
      }

      const req = https.get(
        currentUrl,
        { headers: { 'User-Agent': 'MyStudio-Desktop' } },
        (res) => {
          const status = res.statusCode ?? 0;
          if (status >= 300 && status < 400 && res.headers.location) {
            res.resume();
            if (redirectsLeft <= 0) {
              finish({ ok: false, error: 'Too many redirects while downloading.' });
              return;
            }
            const nextUrl = new URL(res.headers.location, currentUrl).toString();
            doRequest(nextUrl, redirectsLeft - 1);
            return;
          }

          if (status < 200 || status >= 300) {
            res.resume();
            finish({ ok: false, error: `Download failed with HTTP ${status}.` });
            return;
          }

          const totalBytes = Number(res.headers['content-length'] || expectedBytes || 0);
          let receivedBytes = 0;
          const out = fs.createWriteStream(partPath);

          const onAbort = () => {
            req.destroy();
            res.destroy();
            out.destroy();
            finish({ ok: false, canceled: true, error: 'Download canceled.' });
          };
          signal?.addEventListener('abort', onAbort, { once: true });

          res.on('data', (chunk: Buffer) => {
            receivedBytes += chunk.length;
            if (totalBytes > 0) {
              onProgress?.(Math.min(99, Math.round((receivedBytes / totalBytes) * 100)), receivedBytes, totalBytes);
            }
          });

          res.on('error', (err) => {
            signal?.removeEventListener('abort', onAbort);
            out.destroy();
            finish({ ok: false, error: `Download error: ${err.message}` });
          });

          out.on('error', (err) => {
            signal?.removeEventListener('abort', onAbort);
            finish({ ok: false, error: `Disk write error: ${err.message}` });
          });

          out.on('finish', async () => {
            signal?.removeEventListener('abort', onAbort);
            if (settled) return;

            if (expectedBytes && receivedBytes !== expectedBytes) {
              finish({
                ok: false,
                error: `Size mismatch (expected ${expectedBytes} bytes, got ${receivedBytes} bytes).`,
              });
              return;
            }

            const check = await verifyFileSha256(partPath, expectedSha256);
            if (!check.ok) {
              finish({ ok: false, error: check.error || 'Checksum verification failed.' });
              return;
            }

            try {
              fs.renameSync(partPath, destPath);
              onProgress?.(100, receivedBytes, totalBytes || receivedBytes);
              finish({ ok: true, filePath: destPath });
            } catch (err) {
              finish({
                ok: false,
                error: `Could not finalize download: ${err instanceof Error ? err.message : String(err)}`,
              });
            }
          });

          res.pipe(out);
        }
      );

      req.on('error', (err) => {
        finish({ ok: false, error: `Network error: ${err.message}` });
      });
    };

    doRequest(url, maxRedirects);
  });
}

export const VC_REDIST_X64_URL = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';
export const VC_REDIST_DOCS_URL = 'https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist';
export const WINDOWS_STATUS_DLL_NOT_FOUND_UNSIGNED = 3221225781; // 0xC0000135
export const WINDOWS_STATUS_DLL_NOT_FOUND_SIGNED = -1073741515;  // 0xC0000135

/**
 * Formats a whisper-cli.exe failure into a clear user-facing error.
 * Detects missing Visual C++ 2015-2022 Redistributable (x64) DLLs (0xC0000135)
 * and includes Microsoft's official download link without bundling the runtime.
 */
export function formatWhisperProcessError(exitCode: number | null, stderr: string): string {
  if (
    exitCode === WINDOWS_STATUS_DLL_NOT_FOUND_UNSIGNED ||
    exitCode === WINDOWS_STATUS_DLL_NOT_FOUND_SIGNED
  ) {
    return (
      'Transcription requires the Microsoft Visual C++ 2015–2022 Redistributable (x64), which appears to be missing on this PC (error 0xC0000135). ' +
      `Download and install it from Microsoft: ${VC_REDIST_X64_URL} (info: ${VC_REDIST_DOCS_URL}), then try transcribing again.`
    );
  }
  const clean = (stderr || '').trim();
  return clean ? `whisper.cpp failed: ${clean}` : `whisper.cpp failed with exit code ${exitCode ?? 'unknown'}.`;
}

export function buildExtractAudioForWhisperArgs(inputPath: string, wavPath: string): string[] {
  return [
    '-y',
    '-v',
    'error',
    '-i',
    inputPath,
    '-vn',
    '-ar',
    '16000',
    '-ac',
    '1',
    '-c:a',
    'pcm_s16le',
    wavPath,
  ];
}

export function buildWhisperCliArgs(params: {
  modelPath: string;
  wavPath: string;
  outBasePath: string;
  language?: string;
}): string[] {
  const lang = params.language && params.language !== 'auto' ? params.language : 'auto';
  return [
    '-m',
    params.modelPath,
    '-f',
    params.wavPath,
    '-l',
    lang,
    '-ojf', // full JSON output with token timestamps
    '-of',
    params.outBasePath,
  ];
}

export interface SourceTranscriptWord {
  id: string;
  mediaId: string;
  text: string;
  /** Exact integer microseconds relative to the start of the source file. */
  sourceStartUs: number;
  /** Exact integer microseconds relative to the start of the source file. */
  sourceEndUs: number;
}

export interface RawWhisperToken {
  text?: string;
  offsets?: { from?: number; to?: number };
}

export interface RawWhisperSegment {
  offsets?: { from?: number; to?: number };
  text?: string;
  tokens?: RawWhisperToken[];
}

/**
 * Parses whisper.cpp -ojf JSON output into source-relative word entries with exact integer
 * microseconds, cleanly merging sub-word UTF-8 / Devanagari tokens (never splitting matras).
 */
export function parseWhisperJsonOutput(jsonText: string, mediaId: string): SourceTranscriptWord[] {
  const parsed = JSON.parse(jsonText) as { transcription?: RawWhisperSegment[] };
  const segments = Array.isArray(parsed.transcription) ? parsed.transcription : [];
  const words: SourceTranscriptWord[] = [];
  let counter = 0;

  for (const seg of segments) {
    const tokens = Array.isArray(seg.tokens) ? seg.tokens : [];
    if (tokens.length > 0) {
      let curText = '';
      let curStartMs = 0;
      let curEndMs = 0;
      let hasWord = false;

      const flush = () => {
        const clean = curText.trim();
        if (clean.length > 0 && hasWord) {
          const startUs = Math.max(0, Math.round(curStartMs * 1000));
          const endUs = Math.max(startUs + 1_000, Math.round(curEndMs * 1000));
          words.push({
            id: `w-${mediaId}-${++counter}`,
            mediaId,
            text: clean,
            sourceStartUs: startUs,
            sourceEndUs: endUs,
          });
        }
        curText = '';
        hasWord = false;
      };

      for (const tok of tokens) {
        const raw = typeof tok.text === 'string' ? tok.text : '';
        if (!raw || raw.startsWith('[_') || raw.startsWith('<|')) continue;

        const fromMs = Number(tok.offsets?.from ?? seg.offsets?.from ?? 0);
        const toMs = Number(tok.offsets?.to ?? seg.offsets?.to ?? fromMs);

        // Leading ASCII whitespace starts a new word; Devanagari combining marks/matras stay attached.
        if (/^\s+/.test(raw) && curText.length > 0) {
          flush();
        }

        if (!hasWord) {
          curStartMs = fromMs;
          curEndMs = toMs;
          hasWord = true;
        } else {
          curEndMs = Math.max(curEndMs, toMs);
        }
        curText += raw;
      }
      flush();
    } else if (typeof seg.text === 'string' && seg.text.trim()) {
      const startUs = Math.max(0, Math.round(Number(seg.offsets?.from ?? 0) * 1000));
      const endUs = Math.max(startUs + 1_000, Math.round(Number(seg.offsets?.to ?? 0) * 1000));
      words.push({
        id: `w-${mediaId}-${++counter}`,
        mediaId,
        text: seg.text.trim(),
        sourceStartUs: startUs,
        sourceEndUs: endUs,
      });
    }
  }

  return words;
}
