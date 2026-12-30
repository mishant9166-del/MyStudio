import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  addTextOverlay,
  buildExportPlan,
  buildGraphicsAssFromProject,
  computeContentEndUs,
  computeEndScreenLayout,
  createDefaultEndScreen,
  createDefaultTextOverlay,
  createEmptyProject,
  findMissingEndScreenAssets,
  getProjectTotalDurationUs,
  setClipSpeed,
  setProjectEndScreen,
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

function makeEndScreenProject(videoDurUs = 4 * US_PER_SECOND, musicDurUs = 12 * US_PER_SECOND) {
  let p = createEmptyProject({
    id: 'p-step-e',
    name: 'Step E Test',
    settings: { width: 320, height: 180, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm-vid',
    name: 'main.mp4',
    filePath: 'C:/v/main.mp4',
    kind: 'video',
    durationUs: videoDurUs,
    width: 320,
    height: 180,
    fps: { num: 30, den: 1 },
    hasAudio: false,
  });
  p = addMedia(p, {
    id: 'm-mus',
    name: 'music.wav',
    filePath: 'C:/v/music.wav',
    kind: 'audio',
    durationUs: musicDurUs,
    hasAudio: true,
  });
  p = addClip(p, {
    id: 'c-vid',
    trackId: 'track-v1',
    mediaId: 'm-vid',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: videoDurUs,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  // Longer background music on track-a2 (syncLocked: false)
  p = addClip(p, {
    id: 'c-mus',
    trackId: 'track-a2',
    mediaId: 'm-mus',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: musicDurUs,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Step E: End screen placement, wrapping, backward compat & missing-asset check', () => {
  it('leaves old projects without endScreen unchanged and ignores longer music track when placing end screen', () => {
    const base = makeEndScreenProject(4 * US_PER_SECOND, 12 * US_PER_SECOND);
    assert.equal(validateProject(base).valid, true);
    assert.equal(computeContentEndUs(base), 4 * US_PER_SECOND);

    // Enable 4s end screen -> starts at 4s (after video), ends at 8s (NOT pushed to 12s by music!)
    const withEnd = setProjectEndScreen(base, createDefaultEndScreen({ enabled: true }));
    assert.equal(validateProject(withEnd).valid, true);
    assert.equal(computeContentEndUs(withEnd), 4 * US_PER_SECOND);
    assert.equal(getProjectTotalDurationUs(withEnd), 8 * US_PER_SECOND);

    // Speed up video to 2x -> contentEnd moves to 2s, end screen automatically follows to 2s..6s!
    const sped = setClipSpeed(withEnd, 'c-vid', 20000);
    assert.equal(computeContentEndUs(sped), 2 * US_PER_SECOND);
    assert.equal(getProjectTotalDurationUs(sped), 6 * US_PER_SECOND);
  });

  it('wraps long English & Hindi text inside frame bounds in 16:9, 9:16, and 1:1', () => {
    const es = {
      ...createDefaultEndScreen({ enabled: true }),
      heading: 'देखने के लिए बहुत-बहुत धन्यवाद, कृपया चैनल को Subscribe करें और Like दबाएं!',
      subtext: 'Thank you so much for watching this complete tutorial video on MyStudio!',
    };
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1920],
      [1080, 1080],
    ] as const) {
      const layout = computeEndScreenLayout(es, w, h);
      assert.ok(layout.headingLines.length >= 2, `Expected wrapped heading lines in ${w}x${h}`);
      assert.ok(layout.maxTextWidthPx <= Math.round(w * 0.9), `Text too wide in ${w}x${h}`);
      assert.ok(layout.headingFontSizePx > 0 && layout.subtextFontSizePx > 0);
    }
  });

  it('detects missing background/logo images and blocks export silently omitting them', () => {
    let p = makeEndScreenProject();
    p = setProjectEndScreen(p, {
      ...createDefaultEndScreen({ enabled: true }),
      bgImagePath: 'C:/nonexistent/missing_bg.png',
      logoPath: 'C:/nonexistent/missing_logo.png',
    });
    const missing = findMissingEndScreenAssets(p.endScreen, () => false);
    assert.equal(missing.length, 2);
    assert.throws(
      () =>
        buildExportPlan(p, {
          outputPath: 'C:/tmp/e.mp4',
          width: 320,
          height: 180,
          fps: { num: 30, den: 1 },
          videoBitrateKbps: 600,
          audioBitrateKbps: 128,
          assetExists: () => false,
        }),
      /missing/i
    );
  });

  it('keeps titles that extend past the last clip visible on top of the end screen in ASS export', () => {
    let p = makeEndScreenProject(4 * US_PER_SECOND, 4 * US_PER_SECOND);
    p = setProjectEndScreen(p, createDefaultEndScreen({ enabled: true, heading: 'धन्यवाद' }));
    p = addTextOverlay(p, {
      ...createDefaultTextOverlay({ id: 'ov-long', template: 'title', timelineStartUs: 2 * US_PER_SECOND }),
      durationUs: 5 * US_PER_SECOND, // runs until 7s (past 4s content end!)
      text: 'Still Visible',
    });
    const ass = buildGraphicsAssFromProject(p, 1920, 1080, { captionsActive: false });
    assert.ok(ass.includes('Still Visible'));
    assert.ok(ass.includes('धन्यवाद'));
  });
});

describe('Step E: Real bundled LGPL FFmpeg end screen MP4/GIF video & music fade-out', () => {
  it('exports 9:16 MP4 with fade-in, transparent PNG logo, Hindi text, and smooth music fade-out under end screen', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-step-e-'));
    try {
      const vidPath = path.join(tmpDir, 'vid.mp4');
      const musPath = path.join(tmpDir, 'mus.wav');
      const logoPath = path.join(tmpDir, 'logo.png');

      // 2s solid blue video
      execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=#1D5FE0:s=180x320:r=30:d=2', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), vidPath], { stdio: 'pipe' });
      // 10s steady 440Hz tone music (longer than 2s video!)
      execFileSync(ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=10', '-ac', '2', musPath], { stdio: 'pipe' });
      // Transparent PNG with a bright red square in the center
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=black@0.0:s=80x80:d=1,format=rgba,drawbox=x=20:y=20:w=40:h=40:color=red@1.0:t=fill',
          '-frames:v', '1', logoPath,
        ],
        { stdio: 'pipe' }
      );

      let p = createEmptyProject({ id: 'p-e-ff', name: 'E FF', settings: { width: 180, height: 320, fps: { num: 30, den: 1 } } });
      p = addMedia(p, { id: 'mv', name: 'vid.mp4', filePath: vidPath, kind: 'video', durationUs: 2 * US_PER_SECOND, width: 180, height: 320, fps: { num: 30, den: 1 }, hasAudio: false });
      p = addMedia(p, { id: 'mm', name: 'mus.wav', filePath: musPath, kind: 'audio', durationUs: 10 * US_PER_SECOND, hasAudio: true });
      p = addClip(p, { id: 'cv', trackId: 'track-v1', mediaId: 'mv', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
      p = addClip(p, { id: 'cm', trackId: 'track-a2', mediaId: 'mm', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 10 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
      p = setProjectEndScreen(p, {
        ...createDefaultEndScreen({ enabled: true, heading: 'धन्यवाद दोस्तों', subtext: 'Subscribe करें' }),
        durationUs: 4 * US_PER_SECOND,
        fadeInUs: 500_000,
        bgColor: '#0F172A',
        logoPath,
      });

      const assPath = path.join(tmpDir, 'graphics.ass');
      fs.writeFileSync(assPath, buildGraphicsAssFromProject(p, 180, 320, { captionsActive: false }), 'utf8');

      const outMp4 = path.join(tmpDir, 'end_916.mp4');
      const plan = buildExportPlan(p, {
        outputPath: outMp4,
        width: 180,
        height: 320,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 800,
        audioBitrateKbps: 128,
        graphicsAssPath: assPath,
      });
      assert.equal(plan.totalDurationUs, 6 * US_PER_SECOND);
      const scPath = path.join(tmpDir, 'e.ffscript');
      fs.writeFileSync(scPath, plan.filterScript, 'utf8');
      execFileSync(
        ffmpeg,
        ['-y', '-hide_banner', '-loglevel', 'error', ...plan.inputArgs, '-/filter_complex', scPath, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-t', '6', outMp4],
        { stdio: 'pipe' }
      );
      assert.ok(fs.statSync(outMp4).size > 2000);

      // Verify music RMS continues at t=3.0s (under end screen) and fades toward silence near t=5.7s
      const measureRms = (fromSec: number, durSec: number): number => {
        const raw = execFileSync(
          ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-ss', String(fromSec), '-t', String(durSec), '-i', outMp4, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'],
          { maxBuffer: 4 * 1024 * 1024 }
        );
        const s = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
        let sumSq = 0;
        for (let i = 0; i < s.length; i++) sumSq += s[i] * s[i];
        return Math.sqrt(sumSq / Math.max(1, s.length));
      };
      const rmsMid = measureRms(3.0, 0.4);
      const rmsEnd = measureRms(5.6, 0.3);
      console.log(`[Step E Audio] midEndScreenRMS=${rmsMid.toFixed(1)} nearEndRMS=${rmsEnd.toFixed(1)}`);
      assert.ok(rmsMid > 500, `Expected music continuing under end screen at t=3.0s, got RMS=${rmsMid.toFixed(1)}`);
      assert.ok(rmsEnd < rmsMid * 0.35, `Expected music fading out near end (mid=${rmsMid.toFixed(1)}, end=${rmsEnd.toFixed(1)})`);

      // Verify GIF export also includes the full 6s end screen
      const gifPlan = buildExportPlan(p, {
        outputPath: path.join(tmpDir, 'end_916.gif'),
        format: 'gif',
        width: 180,
        height: 320,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 0,
        audioBitrateKbps: 0,
        graphicsAssPath: assPath,
      });
      assert.equal(gifPlan.totalDurationUs, 6 * US_PER_SECOND);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
