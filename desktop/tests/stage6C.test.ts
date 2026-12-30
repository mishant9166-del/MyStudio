import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addClip,
  addMedia,
  assertExportUsesOriginalPaths,
  buildExportPlan,
  buildProxyCacheKey,
  buildProxyFfmpegArgs,
  checkProxyDiskSpace,
  createEmptyProject,
  resolvePreviewMediaPath,
  shouldPauseProxies,
} from '../../shared/editor/index';
import { createProxyManager } from '../electron/editorProxy';

function findFfmpegBin(): string | null {
  const candidates = [
    path.resolve(process.cwd(), 'resources/ffmpeg/bin/ffmpeg.exe'),
    path.resolve(process.cwd(), 'desktop/resources/ffmpeg/bin/ffmpeg.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function sha256File(p: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function probeDurationSec(ffmpeg: string, filePath: string): number {
  let out = '';
  try {
    execFileSync(ffmpeg, ['-hide_banner', '-i', filePath], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err: any) {
    out = String(err?.stderr || '');
  }
  const m = out.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  assert.ok(m, `Could not parse duration from FFmpeg output for ${filePath}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

function detectBeepOnsetMs(ffmpeg: string, filePath: string): number {
  const buf = execFileSync(
    ffmpeg,
    ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', '-'],
    { maxBuffer: 20 * 1024 * 1024 }
  );
  const samples = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > 1500) {
      return Math.round((i / 48000) * 1000);
    }
  }
  return -1;
}

describe('Stage 6C — Proxy editing helpers & isolation', () => {
  it('uses -fps_mode passthrough (never -vsync) and LGPL libopenh264', () => {
    const args = buildProxyFfmpegArgs('C:/in/video.mp4', 'C:/cache/proxy.partial.mp4', { hasAudio: true });
    assert.ok(args.includes('-fps_mode'), 'Must use -fps_mode');
    assert.equal(args[args.indexOf('-fps_mode') + 1], 'passthrough');
    assert.ok(!args.includes('-vsync'), 'Must NOT use deprecated -vsync');
    assert.ok(args.includes('libopenh264'), 'Must use LGPL libopenh264');
  });

  it('pauses proxy generation during Studio recording, streaming, voiceover recording, or export', () => {
    assert.equal(shouldPauseProxies({ studioRecording: false, studioStreaming: false, voiceRecording: false, exporting: false }), false);
    assert.equal(shouldPauseProxies({ studioRecording: true, studioStreaming: false, voiceRecording: false, exporting: false }), true);
    assert.equal(shouldPauseProxies({ studioRecording: false, studioStreaming: true, voiceRecording: false, exporting: false }), true);
    assert.equal(shouldPauseProxies({ studioRecording: false, studioStreaming: false, voiceRecording: true, exporting: false }), true);
    assert.equal(shouldPauseProxies({ studioRecording: false, studioStreaming: false, voiceRecording: false, exporting: true }), true);
  });

  it('checks disk space before starting proxy generation', () => {
    assert.equal(checkProxyDiskSpace(500 * 1024 * 1024, 10 * 1024 * 1024).ok, true);
    const low = checkProxyDiskSpace(50 * 1024 * 1024, 100 * 1024 * 1024);
    assert.equal(low.ok, false);
    assert.match(low.reason || '', /disk space/i);
  });

  it('always keeps export on original source paths even when proxy mode is active', () => {
    let proj = createEmptyProject({ id: 'p-6c', name: 'Proxy Export Isolation' });
    proj = addMedia(proj, {
      id: 'm1',
      name: 'orig.mp4',
      filePath: 'C:/originals/orig.mp4',
      kind: 'video',
      durationUs: 5_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
    });
    proj = addClip(proj, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      layout: 'fit',
      volumeBp: 10000,
      opacityBp: 10000,
    });

    const proxyMap = { m1: 'C:/userData/editor-proxies/proxy_m1.mp4' };
    // Preview switches to proxy when enabled
    assert.equal(resolvePreviewMediaPath('C:/originals/orig.mp4', 'm1', proxyMap, true), proxyMap.m1);
    assert.equal(resolvePreviewMediaPath('C:/originals/orig.mp4', 'm1', proxyMap, false), 'C:/originals/orig.mp4');

    // Export ALWAYS uses original source path
    assert.equal(assertExportUsesOriginalPaths(proj, proxyMap), true);
    const plan = buildExportPlan(proj, {
      outputPath: 'C:/out/final.mp4',
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 8000,
      audioBitrateKbps: 192,
      burnCaptions: false,
    });
    assert.ok(!plan.inputArgs.includes(proxyMap.m1));
    assert.ok(plan.inputArgs.includes('C:/originals/orig.mp4'));

    const key1 = buildProxyCacheKey('m1', 12345, 999);
    const key2 = buildProxyCacheKey('m1', 12345, 1000);
    assert.notEqual(key1, key2);
  });
});

describe('Stage 6C — Real bundled LGPL FFmpeg proxy generation, sync & pause', () => {
  it('generates proxy within 1 frame / 40ms audio sync without touching source, handles vertical video, and pauses cleanly', async (t) => {
    const ffmpeg = findFfmpegBin();
    if (!ffmpeg) {
      t.skip('Bundled FFmpeg binary not found');
      return;
    }

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-6c-'));
    const cacheDir = path.join(tmpDir, 'proxies');
    try {
      const srcPath = path.join(tmpDir, 'flash_beep.mp4');
      execFileSync(
        ffmpeg,
        [
          '-y',
          '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:d=2:r=30',
          '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.2:sample_rate=48000',
          '-filter_complex', '[1:a]adelay=800|800,apad=whole_dur=2[aout]',
          '-map', '0:v', '-map', '[aout]',
          '-c:v', 'libopenh264', '-b:v', '1200k', '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '128k', '-shortest',
          srcPath,
        ],
        { stdio: 'ignore' }
      );
      const srcHashBefore = sha256File(srcPath);
      const origDur = probeDurationSec(ffmpeg, srcPath);
      const origBeepMs = detectBeepOnsetMs(ffmpeg, srcPath);

      const allowed: string[] = [];
      const mgr = createProxyManager({
        getFfmpegPath: () => ffmpeg,
        getCacheDir: () => cacheDir,
        registerAllowedPath: (p) => { allowed.push(p); },
        onProgress: () => {},
        logWarn: () => {},
      });

      const res = await mgr.generateProxyNow({
        mediaId: 'm-sync',
        filePath: srcPath,
        durationUs: Math.round(origDur * 1_000_000),
        hasAudio: true,
      });
      assert.equal(res.ok, true, res.error || 'Proxy generation failed');
      assert.ok(res.proxyPath && fs.existsSync(res.proxyPath));
      assert.ok(allowed.includes(res.proxyPath));

      // Source untouched
      assert.equal(sha256File(srcPath), srcHashBefore);

      // Duration within 1 frame (34 ms @ 30fps) & audio onset within 40 ms
      const proxyDur = probeDurationSec(ffmpeg, res.proxyPath);
      const proxyBeepMs = detectBeepOnsetMs(ffmpeg, res.proxyPath);
      assert.ok(Math.abs(proxyDur - origDur) * 1000 <= 40, `Duration drift too large: orig=${origDur}s proxy=${proxyDur}s`);
      assert.ok(origBeepMs >= 0 && proxyBeepMs >= 0);
      assert.ok(Math.abs(proxyBeepMs - origBeepMs) <= 40, `Audio onset drift too large: orig=${origBeepMs}ms proxy=${proxyBeepMs}ms`);

      // Vertical phone-style video (720x1280) generates valid proxy
      const vertPath = path.join(tmpDir, 'vertical.mp4');
      execFileSync(
        ffmpeg,
        [
          '-y',
          '-f', 'lavfi', '-i', 'color=c=blue:s=720x1280:d=1:r=30',
          '-c:v', 'libopenh264', '-b:v', '800k', '-pix_fmt', 'yuv420p',
          vertPath,
        ],
        { stdio: 'ignore' }
      );
      const vRes = await mgr.generateProxyNow({
        mediaId: 'm-vert',
        filePath: vertPath,
        durationUs: 1_000_000,
        hasAudio: false,
      });
      assert.equal(vRes.ok, true, vRes.error || 'Vertical proxy failed');
      assert.ok(vRes.proxyPath && fs.existsSync(vRes.proxyPath));

      // Pausing refuses to start background work until resumed
      mgr.setPaused(true);
      const pausedRes = await mgr.generateProxyNow({
        mediaId: 'm-paused',
        filePath: srcPath,
        durationUs: 2_000_000,
        hasAudio: true,
      });
      assert.equal(pausedRes.ok, false);
      assert.equal(pausedRes.paused, true);
      mgr.setPaused(false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
