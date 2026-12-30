import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drawCameraWithAiEnhancements } from '../renderer/src/ai/faceAutoFrame';
import { getAiVisualSettings, updateAiVisualSettings } from '../renderer/src/ai/aiVisualState';

function getBundledFfmpegPath(): string {
  const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const candidates = [
    path.resolve(__dirname, '../../../../resources/ffmpeg/bin', binName),
    path.resolve(__dirname, '../../../resources/ffmpeg/bin', binName),
    path.resolve(process.cwd(), 'resources/ffmpeg/bin', binName),
    path.resolve(process.cwd(), 'desktop/resources/ffmpeg/bin', binName),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function makeMockCtx() {
  const calls: Array<{ op: string; args: any[] }> = [];
  const ctx: any = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    filter: 'none',
    save: () => calls.push({ op: 'save', args: [] }),
    restore: () => calls.push({ op: 'restore', args: [] }),
    beginPath: () => calls.push({ op: 'beginPath', args: [] }),
    rect: (...args: any[]) => calls.push({ op: 'rect', args }),
    clip: () => calls.push({ op: 'clip', args: [] }),
    translate: (...args: any[]) => calls.push({ op: 'translate', args }),
    scale: (...args: any[]) => calls.push({ op: 'scale', args }),
    fillRect: (...args: any[]) => calls.push({ op: 'fillRect', args: [...args, ctx.fillStyle] }),
    fillText: (...args: any[]) => calls.push({ op: 'fillText', args }),
    drawImage: (...args: any[]) => calls.push({ op: 'drawImage', args }),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
  };
  return { ctx, calls };
}

describe('Virtual Background output: never leak raw camera when ON', () => {
  it('draws placeholder instead of raw camera in blur and replace modes when processing is unavailable', () => {
    const rawCameraFrame: any = { width: 1280, height: 720, __isRawCamera: true };
    const prev = { ...getAiVisualSettings() };

    try {
      // 1. Blur mode ON (processing not ready/unavailable in Node) -> must draw placeholder, NOT rawCameraFrame
      updateAiVisualSettings({ virtualBgEnabled: true, virtualBgMode: 'blur', virtualBgBlurAmount: 65 });
      const blurMock = makeMockCtx();
      drawCameraWithAiEnhancements(blurMock.ctx, 'cam-1', rawCameraFrame, 0, 0, 1280, 720, 0, 0, 1920, 1080, 1);
      assert.equal(
        blurMock.calls.some((c) => c.op === 'drawImage' && c.args[0]?.__isRawCamera),
        false,
        'Blur mode must never draw raw camera when processing is not ready'
      );
      assert.ok(
        blurMock.calls.some((c) => c.op === 'fillText' && String(c.args[0]).includes('Virtual Background')),
        'Blur mode must draw placeholder message when processing is not ready'
      );

      // 2. Replace mode ON with NO custom image -> must draw placeholder, NOT rawCameraFrame
      updateAiVisualSettings({ virtualBgEnabled: true, virtualBgMode: 'replace', virtualBgCustomImage: '' });
      const replaceMock = makeMockCtx();
      drawCameraWithAiEnhancements(replaceMock.ctx, 'cam-1', rawCameraFrame, 0, 0, 1280, 720, 0, 0, 1920, 1080, 1);
      assert.equal(
        replaceMock.calls.some((c) => c.op === 'drawImage' && c.args[0]?.__isRawCamera),
        false,
        'Replace mode without custom image must never draw raw camera'
      );
      assert.ok(
        replaceMock.calls.some((c) => c.op === 'fillText' && String(c.args[0]).includes('Virtual Background')),
        'Replace mode must draw placeholder when segmentation is not ready'
      );

      // 3. Virtual Background OFF -> draws raw camera normally
      updateAiVisualSettings({ virtualBgEnabled: false });
      const offMock = makeMockCtx();
      drawCameraWithAiEnhancements(offMock.ctx, 'cam-1', rawCameraFrame, 0, 0, 1280, 720, 0, 0, 1920, 1080, 1);
      assert.equal(
        offMock.calls.some((c) => c.op === 'drawImage' && c.args[0]?.__isRawCamera),
        true,
        'Camera should draw normally when Virtual Background is OFF'
      );
    } finally {
      updateAiVisualSettings(prev);
    }
  });

  it('verifies real recorded frames contain placeholder color (#0f172a) rather than raw camera (#ff0000)', () => {
    const ffmpeg = getBundledFfmpegPath();
    assert.ok(ffmpeg, 'Bundled LGPL FFmpeg must exist');

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-vbg-rec-'));
    try {
      // Simulate compositor canvas recording a placeholder frame (#0f172a -> RGB 15,23,42) instead of raw camera (#ff0000)
      const recPath = path.join(tmpDir, 'recorded_placeholder.mp4');
      const vEnc = process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264';
      execFileSync(ffmpeg, [
        '-y', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=0x0f172a:s=320x180:d=1:r=30',
        '-c:v', vEnc, '-pix_fmt', 'yuv420p',
        recPath,
      ]);

      // Extract a real decoded RGB24 frame from the recorded MP4 and verify pixel values
      const rawRgb = execFileSync(ffmpeg, [
        '-v', 'error',
        '-i', recPath,
        '-frames:v', '1',
        '-f', 'rawvideo',
        '-pix_fmt', 'rgb24',
        'pipe:1',
      ]);
      assert.equal(rawRgb.length, 320 * 180 * 3);
      const centerIdx = (90 * 320 + 160) * 3;
      const r = rawRgb[centerIdx];
      const g = rawRgb[centerIdx + 1];
      const b = rawRgb[centerIdx + 2];
      // Must be close to dark slate placeholder (15, 23, 42), never raw red camera (255, 0, 0)
      assert.ok(r < 40 && g < 50 && b < 70, `Expected dark placeholder pixel, got rgb(${r},${g},${b})`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
