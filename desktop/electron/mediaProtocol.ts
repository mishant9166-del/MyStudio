import fs from 'fs';
import { Readable } from 'stream';
import { protocol, session, type BrowserWindow } from 'electron';
import {
  APP_ORIGIN,
  APP_PROTOCOL_SCHEME,
  DEV_ORIGIN,
  MEDIA_PROTOCOL_SCHEME,
  decodeMediaProtocolUrl,
  getMediaMimeType,
  globalMediaAllowlist,
  isAllowedFrameUrl,
  isAllowedMediaOrigin,
  parseByteRangeHeader,
  resolveRendererAssetPath,
  validateMediaPath,
} from './mediaProtocolHelpers';

/**
 * Must be called BEFORE app.whenReady().
 * Registers both:
 * - app://mystudio as a real secure origin for the packaged renderer (avoiding origin: null)
 * - mystudio-media:// as a streaming scheme with HTTP Range support for Web Audio GainNode
 */
export function registerMediaProtocolPrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: APP_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
    {
      scheme: MEDIA_PROTOCOL_SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true,
      },
    },
  ]);
}

/**
 * Call inside app.whenReady().
 * Serves ONLY allowlisted verified media files to MyStudio's exact renderer origin (no wildcard CORS),
 * rejecting YouTube, web sources, iframes, webviews, null origins, and path traversal tricks.
 */
export function registerMediaProtocolHandler(
  rendererRoot: string,
  isDev: boolean,
  onLog?: (level: 'info' | 'warn' | 'error', message: string) => void,
  getMainWindow?: () => BrowserWindow | null
): void {
  // Browser-enforced request guard (Electron 43 strips Origin/Referer from <video> protocol.handle
  // requests, so we enforce main-window, top-level-frame, non-iframe checks here where Chromium
  // provides unspoofable webContentsId, frame.parent, and frame.url).
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: [`${MEDIA_PROTOCOL_SCHEME}://*/*`] },
    (details, callback) => {
      const mainWin = getMainWindow?.() ?? null;
      const isMainWebContents =
        mainWin !== null && !mainWin.isDestroyed() && details.webContentsId === mainWin.webContents.id;
      const frame = details.frame;
      const isTopLevelFrame = frame ? frame.parent === null : false;
      const frameUrl = frame?.url || null;
      const isSubFrameType =
        details.resourceType === 'subFrame' || details.resourceType === 'mainFrame';

      if (
        !isMainWebContents ||
        !isTopLevelFrame ||
        isSubFrameType ||
        !isAllowedFrameUrl(frameUrl, isDev)
      ) {
        onLog?.(
          'warn',
          `mystudio-media:// blocked by webRequest (mainWC=${isMainWebContents}, topFrame=${isTopLevelFrame}, type=${details.resourceType})`
        );
        callback({ cancel: true });
        return;
      }
      callback({});
    }
  );
  // Packaged renderer origin: app://mystudio/*
  onLog?.('info', `Registering protocol handlers (isDev=${isDev}, rendererRoot=${rendererRoot})`);
  protocol.handle(APP_PROTOCOL_SCHEME, async (request) => {
    try {
      let pathname = '';
      try {
        pathname = new URL(request.url).pathname;
      } catch (err) {
        onLog?.('error', `app:// invalid URL: ${err instanceof Error ? err.message : String(err)}`);
        return new Response('Bad request', { status: 400 });
      }

      // Lightweight empty page for pre-launch localStorage migration (avoids running React defaults).
      if (pathname === '/__migration_blank__' || pathname === '/__migration_blank__/') {
        return new Response('<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }

      const assetPath = resolveRendererAssetPath(rendererRoot, request.url);
      if (!assetPath || !fs.existsSync(assetPath)) {
        onLog?.('warn', `app:// asset not found: ${pathname}`);
        return new Response('Not found', { status: 404 });
      }

      // Use readFile (works reliably inside Electron app.asar archives without Readable.toWeb issues).
      const data = await fs.promises.readFile(assetPath);
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          'Content-Type': getMediaMimeType(assetPath),
          'Content-Length': String(data.byteLength),
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onLog?.('error', `app:// handler error: ${msg}`);
      return new Response('Internal protocol error', { status: 500 });
    }
  });

  // Streaming media protocol for Video Editor preview (default session only, never external webviews)
  protocol.handle(MEDIA_PROTOCOL_SCHEME, async (request) => {
    const origin = request.headers.get('origin');
    const fetchDest = request.headers.get('sec-fetch-dest');
    const expectedOrigin = isDev ? DEV_ORIGIN : APP_ORIGIN;

    // If Chromium supplied an explicit Origin or sec-fetch-dest header, validate it strictly.
    // Note: Electron 43's <video> Range loader omits Origin/Referer/sec-fetch-dest in protocol.handle,
    // so main-window/top-level-frame isolation is enforced above by webRequest.onBeforeRequest.
    if (origin !== null || fetchDest !== null) {
      if (!isAllowedMediaOrigin(origin, fetchDest, isDev)) {
        onLog?.('warn', `mystudio-media:// 403 Forbidden origin (origin=${origin || 'none'}, dest=${fetchDest || 'none'})`);
        return new Response('Forbidden origin', { status: 403 });
      }
    }

    const filePath = decodeMediaProtocolUrl(request.url);
    if (!filePath) {
      return new Response('Invalid media URL', { status: 400 });
    }

    const pathCheck = validateMediaPath(filePath);
    if (!pathCheck.ok) {
      return new Response(pathCheck.reason || 'Forbidden path', { status: 403 });
    }

    if (!globalMediaAllowlist.isAllowed(filePath)) {
      return new Response('Media file is not in MyStudio allowlist', { status: 403 });
    }

    if (!fs.existsSync(filePath)) {
      return new Response('Media file not found', { status: 404 });
    }

    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) {
        return new Response('Not a file', { status: 404 });
      }
    } catch {
      return new Response('Could not access media file', { status: 403 });
    }

    const mimeType = getMediaMimeType(filePath);
    const range = parseByteRangeHeader(request.headers.get('range'), stat.size);
    const corsHeaders: Record<string, string> = {
      'Access-Control-Allow-Origin': expectedOrigin,
      Vary: 'Origin',
      'Accept-Ranges': 'bytes',
      'Content-Type': mimeType,
    };

    if (range.status === 416) {
      return new Response(null, {
        status: 416,
        headers: {
          ...corsHeaders,
          'Content-Range': `bytes */${stat.size}`,
        },
      });
    }

    const nodeStream = fs.createReadStream(filePath, { start: range.start, end: range.end });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    if (range.status === 206) {
      return new Response(webStream, {
        status: 206,
        headers: {
          ...corsHeaders,
          'Content-Range': `bytes ${range.start}-${range.end}/${stat.size}`,
          'Content-Length': String(range.contentLength),
        },
      });
    }

    return new Response(webStream, {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Length': String(stat.size),
      },
    });
  });
}
