import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  buildExportPlan,
  buildFfmpegEffectFilter,
  CLIP_EFFECT_IDS,
  createEmptyProject,
  createProjectHistory,
  EFFECT_CATALOG,
  getBlurSigmaPx,
  getCanvasEffectSpec,
  getSharpenAmount,
  loadProject,
  saveProject,
  setClipEffect,
  splitClip,
  US_PER_SECOND,
  validateProject,
  type ClipEffectId,
} from '../../shared/editor';

function findBundledFfmpeg(): string {
  const candidates = [
    path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Bundled LGPL FFmpeg not found in: ${candidates.join(', ')}`);
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function makeBaseProject(filePath = 'C:/videos/src.mp4') {
  let p = createEmptyProject({
    id: 'p-fx',
    name: 'Effects Test',
    settings: { width: 640, height: 360, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'src.mp4',
    filePath,
    kind: 'video',
    durationUs: 4 * US_PER_SECOND,
    width: 640,
    height: 360,
    fps: { num: 30, den: 1 },
    hasAudio: false,
  });
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 4 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Clip Effects: schema, operations, split & backward compatibility', () => {
  it('validates all 7 effect ids and integer strengthBp 0..10000, rejecting bad inputs', () => {
    const base = makeBaseProject();
    assert.equal(EFFECT_CATALOG.length, 7);
    for (const id of CLIP_EFFECT_IDS) {
      const ok = setClipEffect(base, 'c1', { id, strengthBp: 5000 });
      assert.equal(validateProject(ok).valid, true);
    }

    assert.throws(() => setClipEffect(base, 'c1', { id: 'nope' as ClipEffectId, strengthBp: 5000 }));
    assert.throws(() => setClipEffect(base, 'c1', { id: 'bw', strengthBp: -1 }));
    assert.throws(() => setClipEffect(base, 'c1', { id: 'bw', strengthBp: 10001 }));
    assert.throws(() => setClipEffect(base, 'c1', { id: 'bw', strengthBp: 50.5 }));

    const bad = structuredClone(base);
    bad.clips[0].effect = { id: 'blur', strengthBp: 12000 };
    assert.equal(validateProject(bad).valid, false);
  });

  it('loads and saves legacy projects without effect field unchanged (schemaVersion 1)', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-fx-legacy-'));
    try {
      const p = makeBaseProject();
      assert.equal(p.schemaVersion, 1);
      assert.equal(p.clips[0].effect, undefined);
      const file = path.join(tmpDir, 'legacy.mystudio.json');
      saveProject(file, p);
      const loaded = loadProject(file);
      assert.equal(loaded.schemaVersion, 1);
      assert.equal(loaded.clips[0].effect, undefined);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('supports one-step undo/redo and preserves effect on both halves when splitting a clip', () => {
    const h = createProjectHistory(makeBaseProject());
    const withFx = setClipEffect(h.current(), 'c1', { id: 'warm', strengthBp: 7500 });
    h.apply(withFx);
    assert.deepEqual(h.current().clips[0].effect, { id: 'warm', strengthBp: 7500 });

    const undone = h.undo();
    assert.equal(undone.clips[0].effect, undefined);
    const redone = h.redo();
    assert.deepEqual(redone.clips[0].effect, { id: 'warm', strengthBp: 7500 });

    // Split clip keeps effect & exact strength on both halves
    const afterSplit = splitClip(redone, 'c1', 2 * US_PER_SECOND, 'c1-right');
    assert.equal(afterSplit.clips.length, 2);
    assert.deepEqual(afterSplit.clips[0].effect, { id: 'warm', strengthBp: 7500 });
    assert.deepEqual(afterSplit.clips[1].effect, { id: 'warm', strengthBp: 7500 });

    // Remove effect cleanly
    const removed = setClipEffect(afterSplit, 'c1', null);
    assert.equal(removed.clips[0].effect, undefined);
    assert.deepEqual(removed.clips[1].effect, { id: 'warm', strengthBp: 7500 });
  });

  it('adds NO filter at all when strengthBp is 0 and scales blur/sharpen by resolution', () => {
    for (const id of CLIP_EFFECT_IDS) {
      assert.equal(buildFfmpegEffectFilter({ id, strengthBp: 0 }, 1920), '');
      const spec = getCanvasEffectSpec({ id, strengthBp: 0 }, 1920);
      assert.equal(spec.cssFilter, 'none');
      assert.equal(spec.svgFilter, null);
      assert.equal(spec.vignetteAlpha, 0);
    }

    assert.ok(getBlurSigmaPx(1, 640) < getBlurSigmaPx(1, 1920));
    assert.ok(getBlurSigmaPx(1, 1920) < getBlurSigmaPx(1, 3840));
    assert.ok(getSharpenAmount(1, 640) < getSharpenAmount(1, 1920));
    assert.ok(getSharpenAmount(1, 1920) < getSharpenAmount(1, 3840));
  });

  it('emits only LGPL-safe filters for MP4 and GIF, before captions/titles', () => {
    for (const id of CLIP_EFFECT_IDS) {
      const p = setClipEffect(makeBaseProject(), 'c1', { id, strengthBp: 8000 });
      for (const format of ['mp4', 'gif'] as const) {
        const plan = buildExportPlan(p, {
          outputPath: `C:/out/fx.${format}`,
          width: 640,
          height: 360,
          fps: { num: format === 'gif' ? 15 : 30, den: 1 },
          videoBitrateKbps: 2000,
          audioBitrateKbps: 128,
          format,
          subtitleAssPath: 'C:/tmp/captions.ass',
          graphicsAssPath: 'C:/tmp/titles.ass',
        });
        assert.ok(!/\beq=/.test(plan.filterScript), `GPL filter eq found for ${id}`);
        assert.ok(!/\bboxblur=/.test(plan.filterScript), `GPL filter boxblur found for ${id}`);
        assert.ok(!/\bsmartblur=/.test(plan.filterScript), `GPL filter smartblur found for ${id}`);

        const assIdx = plan.filterScript.indexOf("ass='");
        const vclipIdx = plan.filterScript.indexOf('[vclip_1]');
        assert.ok(vclipIdx > 0 && assIdx > vclipIdx, 'Clip effect must appear before ASS captions/titles');
      }
    }
  });
});

describe('Clip Effects: real bundled LGPL FFmpeg exports', () => {
  it('exports all 7 effects in MP4 and GIF without modifying source or adding filter at 0%', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-fx-ffmpeg-'));
    try {
      const srcPath = path.join(tmpDir, 'src.mp4');
      execFileSync(
        ffmpeg,
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-y',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=1:size=320x180:rate=15',
          '-c:v',
          (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
          '-pix_fmt',
          'yuv420p',
          srcPath,
        ],
        { windowsHide: true }
      );
      const srcHash = sha256File(srcPath);

      const base = makeBaseProject(srcPath);
      base.clips[0].sourceOutUs = US_PER_SECOND;
      base.media[0].durationUs = US_PER_SECOND;

      for (const id of CLIP_EFFECT_IDS) {
        const p = setClipEffect(base, 'c1', { id, strengthBp: 10000 });
        const mp4Out = path.join(tmpDir, `${id}.mp4`);
        const mp4Script = path.join(tmpDir, `${id}_mp4.ffscript`);
        const mp4Plan = buildExportPlan(p, {
          outputPath: mp4Out,
          width: 320,
          height: 180,
          fps: { num: 15, den: 1 },
          videoBitrateKbps: 1500,
          audioBitrateKbps: 128,
        });
        fs.writeFileSync(mp4Script, mp4Plan.filterScript, 'utf8');
        execFileSync(
          ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-y', ...mp4Plan.inputArgs, '-/filter_complex', mp4Script, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', '-c:a', 'aac', mp4Out],
          { windowsHide: true }
        );
        assert.ok(fs.existsSync(mp4Out) && fs.statSync(mp4Out).size > 0);
      }

      // GIF smoke check with Blur effect
      const gifProj = setClipEffect(base, 'c1', { id: 'blur', strengthBp: 6000 });
      const gifOut = path.join(tmpDir, 'blur.gif');
      const palPng = path.join(tmpDir, 'pal.png');
      const p1s = path.join(tmpDir, 'p1.ffscript');
      const p2s = path.join(tmpDir, 'p2.ffscript');
      const gifPlan = buildExportPlan(gifProj, {
        outputPath: gifOut,
        width: 320,
        height: 180,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 0,
        audioBitrateKbps: 0,
        format: 'gif',
      });
      fs.writeFileSync(p1s, gifPlan.gifPaletteFilterScript!, 'utf8');
      fs.writeFileSync(p2s, gifPlan.filterScript, 'utf8');
      execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...gifPlan.inputArgs, '-/filter_complex', p1s, '-map', '[pout]', '-frames:v', '1', palPng], { windowsHide: true });
      execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...gifPlan.inputArgs, '-i', palPng, '-/filter_complex', p2s, '-map', '[vout]', '-r', '15/1', '-loop', '0', '-f', 'gif', gifOut], { windowsHide: true });
      assert.ok(fs.existsSync(gifOut) && fs.statSync(gifOut).size > 0);

      // 0% strength emits no effect filter at all
      const zeroProj = setClipEffect(base, 'c1', { id: 'bw', strengthBp: 0 });
      const zeroPlan = buildExportPlan(zeroProj, {
        outputPath: path.join(tmpDir, 'zero.mp4'),
        width: 320,
        height: 180,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 1500,
        audioBitrateKbps: 128,
      });
      assert.ok(!zeroPlan.filterScript.includes('hue='));

      assert.equal(sha256File(srcPath), srcHash, 'Source recording must never be modified');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
