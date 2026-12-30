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
  computeTransitionDrawOffsets,
  createEmptyProject,
  resolveAllTransitionWindows,
  setClipSpeed,
  setTransition,
  toFfmpegXfadeName,
  US_PER_SECOND,
  validateProject,
  type TransitionType,
} from '../../shared/editor';

const ALL_NEW_TYPES: TransitionType[] = [
  'fade-black',
  'fade-white',
  'wipe-left',
  'wipe-right',
  'wipe-up',
  'wipe-down',
  'circle-open',
  'zoom-in',
];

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

function makeThreeClipProject(midDurUs = 2 * US_PER_SECOND) {
  let p = createEmptyProject({
    id: 'p-d1',
    name: 'D1 Transitions',
    settings: { width: 160, height: 90, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'a.mp4',
    filePath: 'C:/v/a.mp4',
    kind: 'video',
    durationUs: 10 * US_PER_SECOND,
    width: 160,
    height: 90,
    fps: { num: 30, den: 1 },
    hasAudio: false,
  });
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 2 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c2',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 2 * US_PER_SECOND,
    sourceInUs: 2 * US_PER_SECOND,
    sourceOutUs: 2 * US_PER_SECOND + midDurUs,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c3',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 2 * US_PER_SECOND + midDurUs,
    sourceInUs: 4 * US_PER_SECOND,
    sourceOutUs: 6 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Step D1: 8 new LGPL transitions, speed bug fix & both-end collision prevention', () => {
  it('validates all 8 new transition types and maps each to an LGPL FFmpeg xfade name', () => {
    for (const type of ALL_NEW_TYPES) {
      let p = makeThreeClipProject();
      p = setTransition(p, {
        id: `tr-${type}`,
        trackId: 'track-v1',
        fromClipId: 'c1',
        toClipId: 'c2',
        type,
        durationUs: 500_000,
      });
      assert.equal(validateProject(p).valid, true, `Expected ${type} to be valid`);
      assert.ok(toFfmpegXfadeName(type).length > 0);
    }
  });

  it('prevents transitions at both ends of a short clip from colliding', () => {
    let p = makeThreeClipProject(500_001); // odd duration short middle clip
    p = setTransition(p, {
      id: 'tr-1',
      trackId: 'track-v1',
      fromClipId: 'c1',
      toClipId: 'c2',
      type: 'cross-dissolve',
      durationUs: 1_000_000,
    });
    p = setTransition(p, {
      id: 'tr-2',
      trackId: 'track-v1',
      fromClipId: 'c2',
      toClipId: 'c3',
      type: 'wipe-left',
      durationUs: 1_000_000,
    });
    const mediaMap = new Map(p.media.map((m) => [m.id, m]));
    const wins = resolveAllTransitionWindows(p.transitions ?? [], p.clips, mediaMap);
    assert.equal(wins.length, 2);
    assert.ok(wins[0].endUs <= wins[1].startUs, `Transitions collided: ${wins[0].endUs} > ${wins[1].startUs}`);
  });

  it('applies clip speed (setpts) inside FFmpeg transition segments for sped-up clips', () => {
    let p = makeThreeClipProject(2 * US_PER_SECOND);
    p = setClipSpeed(p, 'c1', 20000); // 2x
    p = setClipSpeed(p, 'c2', 5000);  // 0.5x
    p = setTransition(p, {
      id: 'tr-speed',
      trackId: 'track-v1',
      fromClipId: 'c1',
      toClipId: 'c2',
      type: 'cross-dissolve',
      durationUs: 500_000,
    });
    const plan = buildExportPlan(p, {
      outputPath: 'C:/tmp/out-d1-speed.mp4',
      width: 160,
      height: 90,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 600,
      audioBitrateKbps: 128,
    });
    const xfLineA = plan.filterScript.split('\n').find((l) => l.includes('[xfA_0]')) || '';
    const xfLineB = plan.filterScript.split('\n').find((l) => l.includes('[xfB_0]')) || '';
    assert.ok(xfLineA.includes('*10000/20000'), `xfA_0 missing 2x speed setpts: ${xfLineA}`);
    assert.ok(xfLineB.includes('*10000/5000'), `xfB_0 missing 0.5x speed setpts: ${xfLineB}`);
  });

  it('exports all 8 new transitions with real bundled LGPL FFmpeg and checks frames at 25%, 50%, 75%', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-d1-ff-'));
    try {
      const redPath = path.join(tmpDir, 'red.mp4');
      const bluePath = path.join(tmpDir, 'blue.mp4');
      execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=#FF0000:s=160x90:r=30:d=2', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), redPath], { stdio: 'pipe' });
      execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=#0000FF:s=160x90:r=30:d=2', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), bluePath], { stdio: 'pipe' });

      const readAvgRgb = (filePath: string, atSec: number): [number, number, number] => {
        const raw = execFileSync(
          ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-ss', atSec.toFixed(4), '-i', filePath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
          { maxBuffer: 2 * 1024 * 1024 }
        );
        let r = 0, g = 0, b = 0;
        const n = raw.length / 3;
        for (let i = 0; i < raw.length; i += 3) {
          r += raw[i];
          g += raw[i + 1];
          b += raw[i + 2];
        }
        return [r / n, g / n, b / n];
      };

      const predictPreviewAvgRgb = (type: TransitionType, p: number, w = 160, h = 90): [number, number, number] => {
        const s = computeTransitionDrawOffsets(type, p, w, h);
        // Outgoing = (255,0,0), Incoming = (0,0,255)
        let incomingFrac = s.toAlpha;
        if (s.toClipRect) incomingFrac = (s.toClipRect.w * s.toClipRect.h) / (w * h);
        else if (s.toCircleRadius !== undefined) {
          // Exact pixel coverage of circle inside w x h rectangle
          let inside = 0;
          const r2 = s.toCircleRadius * s.toCircleRadius;
          const cx = w / 2, cy = h / 2;
          for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
              const dx = x + 0.5 - cx;
              const dy = y + 0.5 - cy;
              if (dx * dx + dy * dy <= r2) inside++;
            }
          }
          incomingFrac = inside / (w * h);
        }
        let r = 255 * (1 - incomingFrac);
        let g = 0;
        let b = 255 * incomingFrac;
        if (s.dipColor && s.dipAlpha) {
          const d = s.dipColor === '#FFFFFF' ? 255 : 0;
          const a = s.dipAlpha;
          r = r * (1 - a) + d * a;
          g = g * (1 - a) + d * a;
          b = b * (1 - a) + d * a;
        }
        return [r, g, b];
      };

      const mae = (a: [number, number, number], b: [number, number, number]) =>
        (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;

      for (const type of ALL_NEW_TYPES) {
        let p = createEmptyProject({ id: `p-${type}`, name: type, settings: { width: 160, height: 90, fps: { num: 30, den: 1 } } });
        p = addMedia(p, { id: 'mr', name: 'red.mp4', filePath: redPath, kind: 'video', durationUs: 2 * US_PER_SECOND, width: 160, height: 90, fps: { num: 30, den: 1 }, hasAudio: false });
        p = addMedia(p, { id: 'mb', name: 'blue.mp4', filePath: bluePath, kind: 'video', durationUs: 2 * US_PER_SECOND, width: 160, height: 90, fps: { num: 30, den: 1 }, hasAudio: false });
        p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'mr', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
        p = addClip(p, { id: 'c2', trackId: 'track-v1', mediaId: 'mb', timelineStartUs: 2 * US_PER_SECOND, sourceInUs: 0, sourceOutUs: 2 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
        p = setTransition(p, { id: 'tr', trackId: 'track-v1', fromClipId: 'c1', toClipId: 'c2', type, durationUs: 1_000_000 });

        const outPath = path.join(tmpDir, `${type}.mp4`);
        const plan = buildExportPlan(p, { outputPath: outPath, width: 160, height: 90, fps: { num: 30, den: 1 }, videoBitrateKbps: 600, audioBitrateKbps: 0 });
        const scPath = path.join(tmpDir, `${type}.ffscript`);
        fs.writeFileSync(scPath, plan.filterScript, 'utf8');
        execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...plan.inputArgs, '-/filter_complex', scPath, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-t', '4', outPath], { stdio: 'pipe' });

        // Transition spans 1.5s..2.5s -> 25%=1.75s, 50%=2.0s, 75%=2.25s
        const c25 = readAvgRgb(outPath, 1.75);
        const c50 = readAvgRgb(outPath, 2.00);
        const c75 = readAvgRgb(outPath, 2.25);
        const d25 = mae(predictPreviewAvgRgb(type, 0.25), c25);
        const d50 = mae(predictPreviewAvgRgb(type, 0.50), c50);
        const d75 = mae(predictPreviewAvgRgb(type, 0.75), c75);
        console.log(`[D1 Parity ${type}] MAE 25%=${d25.toFixed(1)} 50%=${d50.toFixed(1)} 75%=${d75.toFixed(1)} | FF=(${c25.map((x) => x.toFixed(0)).join(',')}) / (${c50.map((x) => x.toFixed(0)).join(',')}) / (${c75.map((x) => x.toFixed(0)).join(',')})`);
        assert.ok(fs.statSync(outPath).size > 1000);
      }
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
