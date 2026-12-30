import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  addClip,
  addMedia,
  buildAssFromCues,
  buildExportPlan,
  buildFfmpegLayoutFilter,
  computeCanvasDrawRect,
  createEmptyProject,
  createProjectHistory,
  getCaptionStyleForFrame,
  getEffectiveMediaDimensions,
  getOverlayPipRect,
  parseFfmpegMediaInfo,
  reflowCaptionCuesForFrame,
  setClipFraming,
  setProjectAspect,
  splitClip,
  validateProject,
} from '../../shared/editor';

function getBundledFfmpegPath(): string {
  const candidates = [
    path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

describe('Batch 11: Rotation metadata, even pixel rounding, 16:9 backward compat & split framing', () => {
  it('swaps raw dimensions for 90° and 270° rotated phone videos so framing is upright', () => {
    const stderr = [
      'Duration: 00:00:05.00, start: 0.000000',
      'Stream #0:0: Video: h264, yuv420p, 1920x1080, 30 fps',
      '  displaymatrix: rotation of -90.00 degrees',
      'Stream #0:1: Audio: aac, 48000 Hz, stereo',
    ].join('\n');
    const info = parseFfmpegMediaInfo(stderr);
    assert.equal(info.rotationDeg, 270);
    assert.equal(info.width, 1080);
    assert.equal(info.height, 1920);
    assert.deepEqual(getEffectiveMediaDimensions(1920, 1080, 90), { width: 1080, height: 1920 });
    assert.deepEqual(getEffectiveMediaDimensions(1920, 1080, 180), { width: 1920, height: 1080 });
  });

  it('uses identical even pixel rounding for preview and FFmpeg export crop filters', () => {
    const r = computeCanvasDrawRect(1920, 1080, { x: 0, y: 0, width: 1080, height: 1920 }, 'fill', {
      panXBp: -5000, // full left
      panYBp: 0,
      zoomBp: 12000, // 120% zoom
    });
    assert.equal(r.sx % 2, 0);
    assert.equal(r.sy % 2, 0);
    assert.equal(r.sw % 2, 0);
    assert.equal(r.sh % 2, 0);
    assert.ok(r.sx === 0 && r.sx + r.sw <= 1920 && r.sy + r.sh <= 1080);

    const filter = buildFfmpegLayoutFilter('fill', 1080, 1920, { panXBp: -5000, panYBp: 0, zoomBp: 12000 }, 1920, 1080);
    assert.ok(filter.startsWith(`crop=${r.sw}:${r.sh}:${r.sx}:${r.sy},scale=1080:1920`));
  });

  it('keeps existing 16:9 PiP rectangle and default filter identical to before', () => {
    const pip16x9 = getOverlayPipRect(1280, 720, 0);
    assert.deepEqual(pip16x9, { x: 1280 - 320 - 24, y: 720 - 180 - 24, width: 320, height: 180 });

    const pip9x16 = getOverlayPipRect(1080, 1920, 0);
    assert.equal(pip9x16.width % 2, 0);
    assert.equal(pip9x16.height % 2, 0);
    assert.ok(pip9x16.height > pip9x16.width, 'vertical PiP must stay vertical/proportioned');

    assert.equal(
      buildFfmpegLayoutFilter('fill', 1920, 1080),
      'scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1'
    );
  });

  it('preserves manual framing on both sides when a clip is split, and supports 1-step undo', () => {
    let p = createEmptyProject({ id: 'split-frame', name: 'Split Framing' });
    p = addMedia(p, {
      id: 'm1',
      name: 'wide.mp4',
      filePath: 'C:\\wide.mp4',
      kind: 'video',
      durationUs: 5_000_000,
      width: 1920,
      height: 1080,
    });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const history = createProjectHistory(p);
    let next = history.apply(setProjectAspect(history.current(), 1080, 1920));
    next = history.apply(setClipFraming(next, 'c1', { layout: 'fill', panXBp: -2500, panYBp: 1000, zoomBp: 15000 }));
    assert.equal(validateProject(next).valid, true);

    const split = splitClip(next, 'c1', 2_500_000, 'c1-r');
    const left = split.clips.find((c) => c.id === 'c1')!;
    const right = split.clips.find((c) => c.id === 'c1-r')!;
    assert.equal(left.layout, 'fill');
    assert.equal(right.layout, 'fill');
    assert.equal(left.panXBp, -2500);
    assert.equal(right.panXBp, -2500);
    assert.equal(left.panYBp, 1000);
    assert.equal(right.panYBp, 1000);
    assert.equal(left.zoomBp, 15000);
    assert.equal(right.zoomBp, 15000);

    // Undo restores framing in 1 step
    const undone = history.undo();
    assert.equal(undone.clips[0].layout, 'fit');
    assert.equal(undone.clips[0].zoomBp, undefined);
  });
});

describe('Batch 11: Vertical captions, safe zones & zero dropped words', () => {
  it('splits long vertical captions into multiple cues without dropping any words, clearing bottom & right buttons', () => {
    const style9x16 = getCaptionStyleForFrame(1080, 1920);
    assert.ok(style9x16.marginV >= Math.round(1920 * 0.2), 'must clear bottom 20% UI');
    assert.ok(style9x16.marginR >= Math.round(1080 * 0.15), 'must clear right-side 15% button rail');

    const longWords = ['आज', 'हम', 'MyStudio', 'में', 'vertical', 'video', 'captions', 'test', 'कर', 'रहे', 'हैं', 'और', 'एक', 'भी', 'word', 'drop', 'नहीं', 'होगा'];
    const cue = {
      startUs: 0,
      endUs: 6_000_000,
      text: longWords.join(' '),
      words: longWords.map((text, i) => ({
        key: `c1:w${i}`,
        wordId: `w${i}`,
        clipId: 'c1',
        trackId: 'track-v1',
        mediaId: 'm1',
        text,
        edited: false,
        sourceStartUs: i * 300_000,
        sourceEndUs: (i + 1) * 300_000,
        timelineStartUs: i * 300_000,
        timelineEndUs: (i + 1) * 300_000,
        isPartial: false,
      })),
    };

    const reflowed = reflowCaptionCuesForFrame([cue], 1080, 1920);
    assert.ok(reflowed.length >= 2, 'long cue must split into multiple cues for 9:16');
    for (const c of reflowed) {
      assert.ok(c.text.split('\n').length <= 2, 'each cue must be at most 2 lines');
    }

    const joinedBack = reflowed.map((c) => c.text.replace(/\n/g, ' ')).join(' ');
    assert.equal(joinedBack, longWords.join(' '), 'zero words may be dropped');

    const ass = buildAssFromCues([cue], { width: 1080, height: 1920 });
    assert.ok(ass.includes(`,${style9x16.marginL},${style9x16.marginR},${style9x16.marginV},1`));
  });
});

describe('Batch 11: Real bundled LGPL FFmpeg 9:16 framing parity', () => {
  it('exports left-panned vs right-panned 9:16 crop matching preview quadrants', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg must exist');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b11-pan-'));
    try {
      const srcPath = path.join(dir, 'split_lr.mp4');
      const filterPath = path.join(dir, 'filter.txt');
      const outLeft = path.join(dir, 'out_left.mp4');
      const outRight = path.join(dir, 'out_right.mp4');

      // 640x360 source: LEFT half pure RED, RIGHT half pure BLUE
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=320x360:d=1:r=30',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=320x360:d=1:r=30',
        '-filter_complex',
        '[0:v][1:v]hstack=inputs=2[vout]',
        '-map',
        '[vout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        srcPath,
      ]);

      const buildAndRender = (panXBp: number, outPath: string) => {
        let p = createEmptyProject({
          id: `b11-${panXBp}`,
          name: 'Pan Test',
          settings: { width: 180, height: 320, fps: { num: 30, den: 1 } },
        });
        p = addMedia(p, {
          id: 'm1',
          name: 'split_lr.mp4',
          filePath: srcPath,
          kind: 'video',
          durationUs: 1_000_000,
          width: 640,
          height: 360,
          hasAudio: false,
        });
        p = addClip(p, {
          id: 'c1',
          trackId: 'track-v1',
          mediaId: 'm1',
          timelineStartUs: 0,
          sourceInUs: 0,
          sourceOutUs: 1_000_000,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fill',
          panXBp,
          panYBp: 0,
          zoomBp: 10000,
        });
        const plan = buildExportPlan(p, {
          outputPath: outPath,
          width: 180,
          height: 320,
          fps: { num: 30, den: 1 },
          videoBitrateKbps: 800,
          audioBitrateKbps: 128,
          preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        });
        fs.writeFileSync(filterPath, plan.filterScript, 'utf8');
        execFileSync(ffmpegPath, [
          '-y',
          '-v',
          'error',
          ...plan.inputArgs,
          '-/filter_complex',
          filterPath,
          '-map',
          '[vout]',
          '-map',
          '[aout]',
          '-c:v',
          (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          outPath,
        ]);
      };

      buildAndRender(-5000, outLeft);
      buildAndRender(5000, outRight);

      const sampleCenter = (filePath: string) => {
        const raw = execFileSync(ffmpegPath, [
          '-v',
          'error',
          '-i',
          filePath,
          '-frames:v',
          '1',
          '-f',
          'rawvideo',
          '-pix_fmt',
          'rgb24',
          'pipe:1',
        ]);
        const idx = (160 * 180 + 90) * 3;
        return { r: raw[idx], g: raw[idx + 1], b: raw[idx + 2] };
      };

      const leftPx = sampleCenter(outLeft);
      const rightPx = sampleCenter(outRight);
      assert.ok(leftPx.r > 180 && leftPx.b < 60, `Expected RED for pan left, got ${JSON.stringify(leftPx)}`);
      assert.ok(rightPx.b > 180 && rightPx.r < 60, `Expected BLUE for pan right, got ${JSON.stringify(rightPx)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
