import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as mp from '../electron/mediaProtocolHelpers';

describe('mystudio-media:// security hardening', () => {
  it('allows only exact MyStudio origins (no *, no YouTube/web/iframe/null)', () => {
    assert.equal(typeof (mp as any).isAllowedMediaOrigin, 'function', 'Missing isAllowedMediaOrigin helper');
    const isAllowed = (mp as any).isAllowedMediaOrigin as (
      origin: string | null,
      fetchDest: string | null,
      isDev: boolean
    ) => boolean;

    // Allowed exact origins
    assert.equal(isAllowed('http://localhost:3000', 'video', true), true);
    assert.equal(isAllowed('app://mystudio', 'video', false), true);
    assert.equal(isAllowed('app://mystudio', 'audio', false), true);

    // Refused origins & iframe/webview contexts
    assert.equal(isAllowed('https://www.youtube.com', 'video', true), false);
    assert.equal(isAllowed('https://evil.example', 'video', false), false);
    assert.equal(isAllowed('http://localhost:3000.evil.com', 'video', true), false);
    assert.equal(isAllowed('null', 'video', false), false);
    assert.equal(isAllowed('null', 'video', true), false);
    assert.equal(isAllowed(null, 'video', false), false);
    assert.equal(isAllowed('http://localhost:3000', 'iframe', true), false);
    assert.equal(isAllowed('app://mystudio', 'iframe', false), false);
    assert.equal(isAllowed('app://mystudio', 'document', false), false);
  });

  it('rejects path tricks, non-media files, and unlisted files via allowlist', () => {
    assert.equal(typeof (mp as any).createMediaAllowlist, 'function', 'Missing createMediaAllowlist helper');
    assert.equal(typeof (mp as any).validateMediaPath, 'function', 'Missing validateMediaPath helper');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-sec-'));
    try {
      const goodVideo = path.join(dir, 'clip.mp4');
      const goodAudio = path.join(dir, 'cache.nr.wav');
      const secretTxt = path.join(dir, '.env');
      fs.writeFileSync(goodVideo, 'fake-mp4');
      fs.writeFileSync(goodAudio, 'fake-wav');
      fs.writeFileSync(secretTxt, 'SECRET=123');

      const allowlist = (mp as any).createMediaAllowlist();

      // Verified media files register cleanly
      assert.equal(allowlist.register(goodVideo).ok, true);
      assert.equal(allowlist.register(goodAudio).ok, true);
      assert.equal(allowlist.isAllowed(goodVideo), true);
      assert.equal(allowlist.isAllowed(goodAudio), true);

      // Non-media / secret file must be refused even when someone tries to register it
      const badReg = allowlist.register(secretTxt);
      assert.equal(badReg.ok, false);
      assert.equal(allowlist.isAllowed(secretTxt), false);

      // Path tricks must be rejected
      const validate = (mp as any).validateMediaPath as (p: string) => { ok: boolean; reason?: string };
      assert.equal(validate('relative/clip.mp4').ok, false);
      assert.equal(validate(`${dir}\\..\\other.mp4`).ok, false);
      assert.equal(validate(`${goodVideo}\0.txt`).ok, false);
      assert.equal(validate('\\\\?\\C:\\Windows\\System32\\drivers\\etc\\hosts').ok, false);
      assert.equal(validate('\\\\server\\share\\video.mp4').ok, false);

      // Unlisted valid media file is still refused until allowlisted
      const unlistedVideo = path.join(dir, 'unlisted.mp4');
      fs.writeFileSync(unlistedVideo, 'unlisted');
      assert.equal(allowlist.isAllowed(unlistedVideo), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resolves app://mystudio assets strictly inside renderer directory', () => {
    assert.equal(typeof (mp as any).resolveRendererAssetPath, 'function', 'Missing resolveRendererAssetPath helper');
    const resolve = (mp as any).resolveRendererAssetPath as (root: string, url: string) => string | null;
    const root = path.resolve(os.tmpdir(), 'mystudio-renderer');

    const okIndex = resolve(root, 'app://mystudio/index.html');
    assert.equal(okIndex, path.join(root, 'index.html'));

    const okJs = resolve(root, 'app://mystudio/assets/app.js');
    assert.equal(okJs, path.join(root, 'assets', 'app.js'));

    // Traversal must return null
    assert.equal(resolve(root, 'app://mystudio/../../Windows/win.ini'), null);
    assert.equal(resolve(root, 'app://mystudio/%2e%2e/%2e%2e/secret.txt'), null);
  });

  it('mediaProtocol.ts must never emit Access-Control-Allow-Origin: * and enforces frame guard', () => {
    const protoPath = path.resolve(process.cwd(), 'electron/mediaProtocol.ts');
    const altPath = path.resolve(__dirname, '../../../electron/mediaProtocol.ts');
    const src = fs.readFileSync(fs.existsSync(protoPath) ? protoPath : altPath, 'utf8');
    assert.ok(!src.includes("'*'"), 'mediaProtocol.ts must not use wildcard CORS origin *');
    assert.ok(src.includes('webRequest.onBeforeRequest'), 'mediaProtocol.ts must enforce main-window frame guard');

    const isAllowedFrameUrl = (mp as any).isAllowedFrameUrl as (u: string | null, isDev: boolean) => boolean;
    assert.equal(isAllowedFrameUrl('http://localhost:3000/', true), true);
    assert.equal(isAllowedFrameUrl('app://mystudio/index.html', false), true);
    assert.equal(isAllowedFrameUrl('https://www.youtube.com/watch?v=abc', true), false);
    assert.equal(isAllowedFrameUrl('https://evil.example/', false), false);
    assert.equal(isAllowedFrameUrl(null, false), false);
  });
});
