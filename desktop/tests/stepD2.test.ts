import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  buildExportPlan,
  createDefaultBlurRegion,
  createEmptyProject,
  createProjectHistory,
  DEFAULT_BLUR_STRENGTH_BP,
  setClipBlurRegions,
  setClipFraming,
  setClipSpeed,
  setProjectAspect,
  setTransition,
  splitClip,
  US_PER_SECOND,
  validateProject,
} from '../../shared/editor';

function findBundledFfmpeg(): string {
  const candidates = [
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Bundled LGPL FFmpeg not found.');
}

function makeBaseProject(filePath = 'C:/v/src.mp4') {
  let p = createEmptyProject({
    id: 'p-d2',
    name: 'D2 Area Blur',
    settings: { width: 320, height: 180, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'src.mp4',
    filePath,
    kind: 'video',
    durationUs: 6 * US_PER_SECOND,
    width: 320,
    height: 180,
    fps: { num: 30, den: 1 },
    hasAudio: false,
  });
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 3 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c2',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 3 * US_PER_SECOND,
    sourceInUs: 3 * US_PER_SECOND,
    sourceOutUs: 6 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Step D2: Area blur schema, strong default, split inheritance & undo', () => {
  it('defaults to strong blur (8000 bp) and validates source-normalized bounds', () => {
    assert.ok(DEFAULT_BLUR_STRENGTH_BP >= 7500, `Expected strong default blur, got ${DEFAULT_BLUR_STRENGTH_BP}`);
    const region = createDefaultBlurRegion('br1');
    const p = setClipBlurRegions(makeBaseProject(), 'c1', [region]);
    assert.equal(validateProject(p).valid, true);

    const outOfBounds = structuredClone(p);
    outOfBounds.clips[0].blurRegions![0] = { ...region, xBp: 8000, wBp: 4000 };
    assert.equal(validateProject(outOfBounds).valid, false);
  });

  it('copies blurRegions independently to both halves on split and undoes in one step', () => {
    const history = createProjectHistory(makeBaseProject());
    const region = createDefaultBlurRegion('br1');
    history.apply(setClipBlurRegions(history.current(), 'c1', [region]));
    assert.equal(history.current().clips[0].blurRegions!.length, 1);

    const afterSplit = splitClip(history.current(), 'c1', 1_500_000, 'c1-right');
    const left = afterSplit.clips.find((c) => c.id === 'c1')!;
    const right = afterSplit.clips.find((c) => c.id === 'c1-right')!;
    assert.equal(left.blurRegions!.length, 1);
    assert.equal(right.blurRegions!.length, 1);
    assert.notEqual(left.blurRegions, right.blurRegions);

    const undone = history.undo();
    assert.equal(undone.clips[0].blurRegions?.length ?? 0, 0);
  });

  it('applies area blur BEFORE layout/framing in MP4, GIF, and transition export graphs', () => {
    let p = makeBaseProject();
    p = setClipBlurRegions(p, 'c1', [{ id: 'b1', xBp: 2500, yBp: 2500, wBp: 5000, hBp: 5000, strengthBp: 8000 }]);
    p = setClipSpeed(p, 'c1', 20000);
    p = setProjectAspect(p, 180, 320); // 9:16
    p = setClipFraming(p, 'c1', { layout: 'fill', panXBp: 2000 });
    p = setTransition(p, {
      id: 'tr1',
      trackId: 'track-v1',
      fromClipId: 'c1',
      toClipId: 'c2',
      type: 'cross-dissolve',
      durationUs: 500_000,
    });

    const mp4Plan = buildExportPlan(p, {
      outputPath: 'C:/tmp/d2.mp4',
      width: 180,
      height: 320,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 600,
      audioBitrateKbps: 128,
    });
    assert.ok(mp4Plan.filterScript.includes('gblur='), 'MP4 graph missing gblur=');
    // gblur must appear inside the clip graph BEFORE the clip layout/vclip_ pad AND inside xfA_0 transition
    const gblurIdx = mp4Plan.filterScript.indexOf('gblur=');
    const vclipIdx = mp4Plan.filterScript.indexOf('[vclip_1]');
    assert.ok(gblurIdx > 0 && gblurIdx < vclipIdx, 'Expected gblur before [vclip_1]');
    assert.ok(mp4Plan.filterScript.includes('xbra_0_g0'), 'Expected area blur inside transition segment xfA_0');

    const gifPlan = buildExportPlan(p, {
      outputPath: 'C:/tmp/d2.gif',
      format: 'gif',
      width: 180,
      height: 320,
      fps: { num: 15, den: 1 },
      videoBitrateKbps: 0,
      audioBitrateKbps: 0,
    });
    assert.ok(gifPlan.filterScript.includes('gblur='), 'GIF graph missing gblur=');
  });
});

describe('Step D2: Real bundled LGPL FFmpeg area blur verification', () => {
  it('blurs high-contrast stripes inside the box (including edges) while keeping corners sharp in MP4', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-d2-ff-'));
    try {
      const srcPath = path.join(tmpDir, 'stripes.mp4');
      // High-contrast vertical black/white stripes across entire 320x180 frame
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', "color=c=black:s=320x180:r=30:d=2,geq=lum='if(lt(mod(X,8),4),255,0)':cb=128:cr=128",
          '-t', '2', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), srcPath,
        ],
        { stdio: 'pipe' }
      );

      const measureEdgeEnergy = (filePath: string, x0: number, y0: number, w: number, h: number): number => {
        const raw = execFileSync(
          ffmpeg,
          [
            '-hide_banner', '-loglevel', 'error',
            '-ss', '0.5', '-i', filePath,
            '-vf', `crop=${w}:${h}:${x0}:${y0},format=gray`,
            '-frames:v', '1', '-f', 'rawvideo', '-',
          ],
          { maxBuffer: 2 * 1024 * 1024 }
        );
        let diffSum = 0;
        let count = 0;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w - 1; x++) {
            diffSum += Math.abs(raw[y * w + x + 1] - raw[y * w + x]);
            count++;
          }
        }
        return diffSum / count;
      };

      let p = createEmptyProject({ id: 'p-d2-ff', name: 'D2 FF', settings: { width: 320, height: 180, fps: { num: 30, den: 1 } } });
      p = addMedia(p, { id: 'm1', name: 'stripes.mp4', filePath: srcPath, kind: 'video', durationUs: 2 * US_PER_SECOND, width: 320, height: 180, fps: { num: 30, den: 1 }, hasAudio: false });
      p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
      // Blur box covers x=96..224 (30%..70%), y=45..135 (25%..75%)
      p = setClipBlurRegions(p, 'c1', [{ id: 'b1', xBp: 3000, yBp: 2500, wBp: 4000, hBp: 5000, strengthBp: DEFAULT_BLUR_STRENGTH_BP }]);

      const outPath = path.join(tmpDir, 'blurred.mp4');
      const plan = buildExportPlan(p, { outputPath: outPath, width: 320, height: 180, fps: { num: 30, den: 1 }, videoBitrateKbps: 1200, audioBitrateKbps: 0 });
      const scPath = path.join(tmpDir, 'd2.ffscript');
      fs.writeFileSync(scPath, plan.filterScript, 'utf8');
      execFileSync(
        ffmpeg,
        ['-y', '-hide_banner', '-loglevel', 'error', ...plan.inputArgs, '-/filter_complex', scPath, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-t', '2', outPath],
        { stdio: 'pipe' }
      );

      const cornerEnergy = measureEdgeEnergy(outPath, 8, 8, 60, 40);       // outside box -> sharp stripes
      const centerEnergy = measureEdgeEnergy(outPath, 128, 70, 64, 40);   // inside box -> strongly blurred
      const edgeEnergy = measureEdgeEnergy(outPath, 100, 50, 20, 40);     // inner border edge -> no readable edge!
      console.log(`[D2 Blur] corner=${cornerEnergy.toFixed(1)} center=${centerEnergy.toFixed(1)} innerEdge=${edgeEnergy.toFixed(1)}`);
      assert.ok(cornerEnergy > 25, `Corner should stay sharp (got ${cornerEnergy.toFixed(1)})`);
      assert.ok(centerEnergy < 6, `Center should be strongly blurred (got ${centerEnergy.toFixed(1)})`);
      assert.ok(edgeEnergy < 8, `Inner edge must not remain readable (got ${edgeEnergy.toFixed(1)})`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
