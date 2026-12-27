import fs from 'fs';
import path from 'path';

export const MEDIA_PROTOCOL_SCHEME = 'mystudio-media';
export const APP_PROTOCOL_SCHEME = 'app';
export const APP_ORIGIN = 'app://mystudio';
export const DEV_ORIGIN = 'http://localhost:3000';

export const ALLOWED_MEDIA_EXTENSIONS = new Set([
  // video
  '.mp4',
  '.webm',
  '.mkv',
  '.mov',
  '.avi',
  '.m4v',
  '.flv',
  // audio
  '.mp3',
  '.wav',
  '.m4a',
  '.ogg',
  '.aac',
  '.flac',
  // image
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.bmp',
  '.gif',
]);

export function encodeMediaProtocolUrl(filePath: string): string {
  return `${MEDIA_PROTOCOL_SCHEME}://local?path=${encodeURIComponent(filePath)}`;
}

export function decodeMediaProtocolUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== `${MEDIA_PROTOCOL_SCHEME}:`) return null;
    const filePath = parsed.searchParams.get('path');
    return filePath && filePath.length > 0 ? filePath : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a webRequest frame URL belongs strictly to MyStudio's own top-level editor window.
 * Unspoofable by page JS, YouTube, external web sources, webviews, or iframes.
 */
export function isAllowedFrameUrl(frameUrl: string | null | undefined, isDev: boolean): boolean {
  if (!frameUrl) return false;
  try {
    const parsed = new URL(frameUrl);
    if (isDev) return parsed.origin === DEV_ORIGIN;
    // Node/WHATWG URL.origin returns "null" for custom schemes like app://, so match protocol + host.
    return `${parsed.protocol}//${parsed.host}` === APP_ORIGIN;
  } catch {
    return false;
  }
}

/**
 * Only allows MyStudio's exact renderer origin (dev: http://localhost:3000, packaged: app://mystudio).
 * Rejects wildcard, null (sandboxed/file://), YouTube, external web origins, iframes, and documents.
 */
export function isAllowedMediaOrigin(
  origin: string | null | undefined,
  fetchDest: string | null | undefined,
  isDev: boolean
): boolean {
  if (!origin || origin === 'null') return false;
  const expected = isDev ? DEV_ORIGIN : APP_ORIGIN;
  if (origin !== expected) return false;
  if (fetchDest) {
    const dest = fetchDest.toLowerCase();
    if (dest === 'iframe' || dest === 'document' || dest === 'frame' || dest === 'embed' || dest === 'object') {
      return false;
    }
  }
  return true;
}

export interface PathValidationResult {
  ok: boolean;
  reason?: string;
}

/**
 * Rejects null bytes, control chars, relative paths, .. traversal, Windows device/UNC paths,
 * and unsupported/non-media extensions.
 */
export function validateMediaPath(filePath: string): PathValidationResult {
  if (!filePath || typeof filePath !== 'string') {
    return { ok: false, reason: 'Empty or invalid media path.' };
  }
  if (/[\0-\x1f]/.test(filePath)) {
    return { ok: false, reason: 'Path contains forbidden control or null characters.' };
  }
  // Reject Windows extended-length/device paths (\\?\ , \\.\) and UNC paths (\\server\share)
  if (filePath.startsWith('\\\\') || filePath.startsWith('//')) {
    return { ok: false, reason: 'Device and UNC network paths are not permitted.' };
  }
  if (!path.isAbsolute(filePath)) {
    return { ok: false, reason: 'Only absolute media paths are permitted.' };
  }
  const rawSegments = filePath.split(/[\\/]+/);
  if (rawSegments.some((seg) => seg === '..')) {
    return { ok: false, reason: 'Path traversal segments ("..") are not permitted.' };
  }
  const ext = path.extname(filePath).toLowerCase();
  if (!ALLOWED_MEDIA_EXTENSIONS.has(ext)) {
    return { ok: false, reason: `Unsupported or non-media file extension: "${ext || '(none)'}"` };
  }
  return { ok: true };
}

function normalizeCanonicalPath(filePath: string): string {
  let canonical = path.resolve(filePath);
  try {
    canonical = fs.realpathSync(canonical);
  } catch {}
  return process.platform === 'win32' ? canonical.toLowerCase() : canonical;
}

export interface MediaAllowlist {
  register: (filePath: string) => { ok: boolean; canonicalPath?: string; reason?: string };
  isAllowed: (filePath: string) => boolean;
  clear: () => void;
}

export function createMediaAllowlist(): MediaAllowlist {
  const allowed = new Set<string>();

  return {
    register(filePath: string) {
      const check = validateMediaPath(filePath);
      if (!check.ok) {
        return { ok: false, reason: check.reason };
      }
      let canonical: string;
      try {
        const resolved = path.resolve(filePath);
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) {
          return { ok: false, reason: 'Media path is not a regular file.' };
        }
        canonical = fs.realpathSync(resolved);
        const realCheck = validateMediaPath(canonical);
        if (!realCheck.ok) {
          return { ok: false, reason: `Resolved target refused: ${realCheck.reason}` };
        }
      } catch (err) {
        return { ok: false, reason: err instanceof Error ? err.message : String(err) };
      }
      const key = process.platform === 'win32' ? canonical.toLowerCase() : canonical;
      allowed.add(key);
      return { ok: true, canonicalPath: canonical };
    },

    isAllowed(filePath: string) {
      const check = validateMediaPath(filePath);
      if (!check.ok) return false;
      const key = normalizeCanonicalPath(filePath);
      return allowed.has(key);
    },

    clear() {
      allowed.clear();
    },
  };
}

export const globalMediaAllowlist = createMediaAllowlist();

/**
 * Resolves an app://mystudio/<asset> URL strictly inside rendererRoot, refusing traversal.
 */
export function resolveRendererAssetPath(rendererRoot: string, rawUrl: string): string | null {
  try {
    if (!rawUrl || rawUrl.includes('..') || /%2e%2e/i.test(rawUrl)) {
      return null;
    }
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== `${APP_PROTOCOL_SCHEME}:` || parsed.host !== 'mystudio') {
      return null;
    }
    const decodedPath = decodeURIComponent(parsed.pathname);
    if (decodedPath.includes('\0') || decodedPath.includes('\\')) return null;
    const relative = decodedPath.replace(/^\/+/, '') || 'index.html';
    const rootResolved = path.resolve(rendererRoot);
    const targetResolved = path.resolve(rootResolved, relative);
    const rel = path.relative(rootResolved, targetResolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return targetResolved;
  } catch {
    return null;
  }
}

export function getMediaMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html':
      return 'text/html; charset=utf-8';
    case '.js':
    case '.mjs':
      return 'application/javascript; charset=utf-8';
    case '.css':
      return 'text/css; charset=utf-8';
    case '.json':
      return 'application/json; charset=utf-8';
    case '.svg':
      return 'image/svg+xml';
    case '.mp4':
    case '.m4v':
      return 'video/mp4';
    case '.webm':
      return 'video/webm';
    case '.mkv':
      return 'video/x-matroska';
    case '.mov':
      return 'video/quicktime';
    case '.avi':
      return 'video/x-msvideo';
    case '.flv':
      return 'video/x-flv';
    case '.mp3':
      return 'audio/mpeg';
    case '.wav':
      return 'audio/wav';
    case '.m4a':
      return 'audio/mp4';
    case '.ogg':
      return 'audio/ogg';
    case '.aac':
      return 'audio/aac';
    case '.flac':
      return 'audio/flac';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.bmp':
      return 'image/bmp';
    default:
      return 'application/octet-stream';
  }
}

export interface ByteRangeResult {
  status: 200 | 206 | 416;
  start: number;
  end: number;
  contentLength: number;
}

/**
 * Parses an HTTP Range header (bytes=start-end, bytes=start-, bytes=-suffix)
 * for streaming local media without loading the entire file into memory.
 */
export function parseByteRangeHeader(rangeHeader: string | null, fileSize: number): ByteRangeResult {
  if (fileSize <= 0) {
    return { status: 200, start: 0, end: 0, contentLength: 0 };
  }
  if (!rangeHeader || !rangeHeader.toLowerCase().startsWith('bytes=')) {
    return { status: 200, start: 0, end: fileSize - 1, contentLength: fileSize };
  }

  const spec = rangeHeader.slice('bytes='.length).split(',')[0].trim();
  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) {
    return { status: 416, start: 0, end: 0, contentLength: 0 };
  }

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  if (startStr === '' && endStr === '') {
    return { status: 416, start: 0, end: 0, contentLength: 0 };
  }

  let start: number;
  let end: number;

  if (startStr === '') {
    const suffix = Number.parseInt(endStr, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return { status: 416, start: 0, end: 0, contentLength: 0 };
    }
    start = Math.max(0, fileSize - suffix);
    end = fileSize - 1;
  } else {
    start = Number.parseInt(startStr, 10);
    end = endStr === '' ? fileSize - 1 : Number.parseInt(endStr, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= fileSize || end < start) {
      return { status: 416, start: 0, end: 0, contentLength: 0 };
    }
    end = Math.min(end, fileSize - 1);
  }

  return { status: 206, start, end, contentLength: end - start + 1 };
}
