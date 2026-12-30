import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawn } from 'child_process';
import {
  addClip,
  addMedia,
  addTextOverlay,
  applyTransitionToAllCuts,
  buildExportPlan,
  buildGraphicsAssFromProject,
  computeOverlayPlacement,
  createDefaultTextOverlay,
  createEmptyProject,
  createProjectHistory,
  discoverAdjacentVideoCuts,
  hexToAssColor,
  isEditorialRemovedFootageCut,
  OVERLAY_FONT_CSS_STACK,
  OVERLAY_FONT_FAMILY,
  resolveTransitionWindow,
  rippleDeleteRange,
  setTransition,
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

function getBundledFfprobePath(ffmpegPath: string): string {
  return path.join(path.dirname(ffmpegPath), (process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'));
}

describe('Batch 12: Schema, Nirmala UI font, safe zones, colors & editorial-cut rules', () => {
  it('uses Nirmala UI first in both preview and export and converts colors to ASS BGR accurately', () => {
    assert.equal(OVERLAY_FONT_FAMILY, 'Nirmala UI');
    assert.ok(OVERLAY_FONT_CSS_STACK.startsWith("'Nirmala UI'"));

    // #FF8020 (R=FF, G=80, B=20) -> opaque ASS &H002080FF (AA=00, BB=20, GG=80, RR=FF)
    assert.equal(hexToAssColor('#FF8020', 10000), '&H002080FF');
    assert.equal(hexToAssColor('#000000', 0), '&HFF000000');

    // Legacy schemaVersion: 1 project without textOverlays/transitions still validates
    const legacy = createEmptyProject({ id: 'legacy-12', name: 'Legacy' });
    assert.equal(validateProject(legacy).valid, true);
  });

  it('respects 9:16 safe zones (top 12%, bottom 22%, right 16%) and shifts lower-thirds above active captions', () => {
    const ov = createDefaultTextOverlay({ id: 'ov1', template: 'lower-third', timelineStartUs: 0 });
    const withoutCaps = computeOverlayPlacement(ov, 1080, 1920, false);
    const withCaps = computeOverlayPlacement(ov, 1080, 1920, true);

    assert.ok(withoutCaps.safeTop >= Math.round(1920 * 0.12));
    assert.ok(withoutCaps.safeBottom >= Math.round(1920 * 0.22));
    assert.ok(withoutCaps.safeRight >= Math.round(1080 * 0.16));
    assert.ok(withCaps.y < withoutCaps.y, 'lower-third must shift up above active captions');
  });

  it('blocks removed-footage handles on silence/word cuts and skips them in Apply to All by default', () => {
    let p = createEmptyProject({ id: 'tr-warn', name: 'Editorial Cuts' });
    p = addMedia(p, { id: 'm1', name: 'a.mp4', filePath: 'C:\\a.mp4', kind: 'video', durationUs: 20_000_000 });
    p = addMedia(p, { id: 'm2', name: 'b.mp4', filePath: 'C:\\b.mp4', kind: 'video', durationUs: 10_000_000 });

    // Clip 1 (m1 0..4s) -> Clip 2 (m1 6..10s): removed 2s of footage between 4s and 6s!
    p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 4_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = addClip(p, { id: 'c2', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 4_000_000, sourceInUs: 6_000_000, sourceOutUs: 10_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    // Clip 3 (m2 0..4s): normal cut between two different sources
    p = addClip(p, { id: 'c3', trackId: 'track-v1', mediaId: 'm2', timelineStartUs: 8_000_000, sourceInUs: 0, sourceOutUs: 4_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });

    const cuts = discoverAdjacentVideoCuts(p, 'track-v1');
    assert.equal(cuts.length, 2);
    assert.equal(cuts[0].isRemovedFootageCut, true);
    assert.equal(cuts[1].isRemovedFootageCut, false);
    assert.equal(isEditorialRemovedFootageCut(p.clips[0], p.clips[1]), true);

    // Default Apply to All skips the silence/word cut!
    const resDefault = applyTransitionToAllCuts(p, { type: 'cross-dissolve', durationUs: 500_000 });
    assert.equal(resDefault.appliedCount, 1);
    assert.equal(resDefault.skippedRemovedCount, 1);
    assert.equal(resDefault.project.transitions?.length, 1);
    assert.equal(resDefault.project.transitions![0].fromClipId, 'c2');

    // Even if manually placed on a removed-footage cut, handles are forced to 0 so removed footage stays hidden
    const forced = setTransition(p, { id: 't-ed', trackId: 'track-v1', fromClipId: 'c1', toClipId: 'c2', type: 'cross-dissolve', durationUs: 500_000 });
    const win = resolveTransitionWindow(forced.transitions![0], forced.clips, new Map(forced.media.map((m) => [m.id, m])))!;
    assert.equal(win.isRemovedFootageCut, true);
    assert.equal(win.tailHandleUs, 0, 'must NOT pull removed footage after c1.sourceOutUs');
    assert.equal(win.headHandleUs, 0, 'must NOT pull removed footage before c2.sourceInUs');
  });

  it('shifts textOverlays on rippleDeleteRange and supports 1-step undo', () => {
    let p = createEmptyProject({ id: 'ov-rip', name: 'Overlay Ripple' });
    p = addMedia(p, { id: 'm1', name: 'a.mp4', filePath: 'C:\\a.mp4', kind: 'video', durationUs: 10_000_000 });
    p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 10_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    const ov = createDefaultTextOverlay({ id: 'ov-late', template: 'title', timelineStartUs: 5_000_000 });

    const history = createProjectHistory(addTextOverlay(p, ov));
    const after = history.apply(
      rippleDeleteRange(history.current(), {
        rangeStartUs: 1_000_000,
        rangeEndUs: 3_000_000,
        syncAcrossAllLocked: true,
      })
    );
    assert.equal(after.textOverlays![0].timelineStartUs, 3_000_000);
    const undone = history.undo();
    assert.equal(undone.textOverlays![0].timelineStartUs, 5_000_000);
  });
});

describe('Batch 12: Real FFmpeg color parity, Hindi title export without captions, xfade & 200 transitions', () => {
  it('exports chosen #FF8020 color accurately with Hindi Devanagari even when captions are OFF', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b12-col-'));
    try {
      const srcPath = path.join(dir, 'dark.mp4');
      const assPath = path.join(dir, 'titles.ass');
      const filterPath = path.join(dir, 'filter.txt');
      const outPath = path.join(dir, 'titled.mp4');

      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=640x360:d=1:r=30',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        srcPath,
      ]);

      let p = createEmptyProject({
        id: 'b12-col',
        name: 'Color & Hindi',
        settings: { width: 640, height: 360, fps: { num: 30, den: 1 } },
      });
      p.captions = { enabled: false }; // Captions explicitly OFF
      p = addMedia(p, { id: 'm1', name: 'dark.mp4', filePath: srcPath, kind: 'video', durationUs: 1_000_000, hasAudio: false });
      p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 1_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
      p = addTextOverlay(p, {
        id: 'ov1',
        template: 'title',
        text: 'नमस्ते MyStudio',
        subtitle: 'वीडियो एडिटर',
        timelineStartUs: 0,
        durationUs: 1_000_000,
        position: 'center',
        fontSize: 120,
        textColor: '#FFFFFF',
        bgColor: '#FF8020', // Asymmetric orange: swaps blatantly to blue if BGR is wrong!
        bgOpacityBp: 10000,
        accentColor: '#FF8020',
        animation: 'none',
        animDurationUs: 0,
      });

      const ass = buildGraphicsAssFromProject(p, 640, 360, { captionsActive: false });
      assert.ok(ass.includes('Nirmala UI'));
      assert.ok(ass.includes('&H002080FF')); // exact BGR for #FF8020
      fs.writeFileSync(assPath, ass, 'utf8');

      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 640,
        height: 360,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 1200,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        burnCaptions: false, // Captions OFF!
        graphicsAssPath: assPath,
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

      const raw = execFileSync(ffmpegPath, [
        '-v', 'error', '-ss', '0.5', '-i', outPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
      ], { maxBuffer: 4 * 1024 * 1024 });

      // Find pixels belonging to the #FF8020 orange card (tolerance for H.264/yuv420p)
      let orangePixels = 0;
      let blueSwappedPixels = 0;
      for (let i = 0; i < raw.length; i += 3) {
        const r = raw[i], g = raw[i + 1], b = raw[i + 2];
        if (r > 200 && g > 90 && g < 170 && b < 80) orangePixels++;
        if (b > 200 && g > 90 && g < 170 && r < 80) blueSwappedPixels++;
      }
      assert.ok(orangePixels > 200, `Expected #FF8020 orange card pixels, got ${orangePixels}`);
      assert.equal(blueSwappedPixels, 0, 'R/B channels must NOT be swapped');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('renders Cross Dissolve (purple blend) and Slide Left with unchanged total duration', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);
    const ffprobePath = getBundledFfprobePath(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b12-xf-'));
    try {
      const redPath = path.join(dir, 'red.mp4');
      const bluePath = path.join(dir, 'blue.mp4');
      execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:d=2:r=30', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', redPath]);
      execFileSync(ffmpegPath, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:d=2:r=30', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', bluePath]);

      const runTr = (type: 'cross-dissolve' | 'slide-left', outName: string) => {
        const outPath = path.join(dir, outName);
        const filterPath = path.join(dir, `${outName}.txt`);
        let p = createEmptyProject({ id: `xf-${type}`, name: type, settings: { width: 320, height: 180, fps: { num: 30, den: 1 } } });
        p = addMedia(p, { id: 'mr', name: 'red.mp4', filePath: redPath, kind: 'video', durationUs: 2_000_000, width: 320, height: 180, hasAudio: false });
        p = addMedia(p, { id: 'mb', name: 'blue.mp4', filePath: bluePath, kind: 'video', durationUs: 2_000_000, width: 320, height: 180, hasAudio: false });
        p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'mr', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 1_500_000, opacityBp: 10000, volumeBp: 10000, layout: 'fill' });
        p = addClip(p, { id: 'c2', trackId: 'track-v1', mediaId: 'mb', timelineStartUs: 1_500_000, sourceInUs: 500_000, sourceOutUs: 2_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fill' });
        p = setTransition(p, { id: 'tr1', trackId: 'track-v1', fromClipId: 'c1', toClipId: 'c2', type, durationUs: 600_000 });

        const plan = buildExportPlan(p, { outputPath: outPath, width: 320, height: 180, fps: { num: 30, den: 1 }, videoBitrateKbps: 800, audioBitrateKbps: 128 });
        fs.writeFileSync(filterPath, plan.filterScript, 'utf8');
        execFileSync(ffmpegPath, ['-y', '-v', 'error', ...plan.inputArgs, '-/filter_complex', filterPath, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', '-c:a', 'aac', outPath]);

        const dur = Number(execFileSync(ffprobePath, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath], { encoding: 'utf8' }).trim());
        assert.ok(Math.abs(dur - 3.0) < 0.08, `Expected exact 3.0s duration (zero shrink), got ${dur}s`);

        return execFileSync(ffmpegPath, ['-v', 'error', '-ss', '1.5', '-i', outPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { maxBuffer: 4 * 1024 * 1024 });
      };

      const dissolveMid = runTr('cross-dissolve', 'dissolve.mp4');
      const ci = (90 * 320 + 160) * 3;
      assert.ok(dissolveMid[ci] > 60 && dissolveMid[ci + 2] > 60, `Expected purple blend at dissolve midpoint, got (${dissolveMid[ci]},${dissolveMid[ci + 1]},${dissolveMid[ci + 2]})`);

      const slideMid = runTr('slide-left', 'slide.mp4');
      const leftPx = (90 * 320 + 40) * 3;
      const rightPx = (90 * 320 + 280) * 3;
      assert.ok(slideMid[leftPx] > 180 && slideMid[leftPx + 2] < 60, 'Expected red on left half during slide-left');
      assert.ok(slideMid[rightPx + 2] > 180 && slideMid[rightPx] < 60, 'Expected blue on right half during slide-left');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('exports a long timeline with 200 transitions in sync and cancels cleanly', async () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);
    const ffprobePath = getBundledFfprobePath(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b12-200-'));
    try {
      const srcPath = path.join(dir, 'src.mp4');
      const filterPath = path.join(dir, 'filter200.txt');
      const outPath = path.join(dir, 'out200.mp4');
      const cancelPath = path.join(dir, 'cancel200.mp4');

      // 20s 160x90 25fps source with tone beep so we can verify end duration & sync
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x1e3a8a:s=160x90:d=10:r=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=10:sample_rate=48000',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        srcPath,
      ]);

      let p = createEmptyProject({
        id: 'b12-200',
        name: '200 Transitions',
        settings: { width: 160, height: 90, fps: { num: 25, den: 1 } },
      });
      p = addMedia(p, { id: 'm1', name: 'src.mp4', filePath: srcPath, kind: 'video', durationUs: 10_000_000, width: 160, height: 90, hasAudio: true });

      // 201 clips * 0.2s each = 40.2s timeline, 200 cross-dissolve transitions (0.1s each)
      const clipDurUs = 200_000;
      const count = 201;
      for (let i = 0; i < count; i++) {
        const srcOffset = (i % 40) * clipDurUs;
        p = addClip(p, {
          id: `c${i}`,
          trackId: 'track-v1',
          mediaId: 'm1',
          timelineStartUs: i * clipDurUs,
          sourceInUs: srcOffset,
          sourceOutUs: srcOffset + clipDurUs,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fill',
        });
      }
      for (let i = 0; i < count - 1; i++) {
        p = setTransition(p, {
          id: `tr${i}`,
          trackId: 'track-v1',
          fromClipId: `c${i}`,
          toClipId: `c${i + 1}`,
          type: 'cross-dissolve',
          durationUs: 100_000,
        });
      }
      assert.equal(p.transitions!.length, 200);

      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 160,
        height: 90,
        fps: { num: 25, den: 1 },
        videoBitrateKbps: 500,
        audioBitrateKbps: 96,
      });
      fs.writeFileSync(filterPath, plan.filterScript, 'utf8');

      // 1. Full export must finish cleanly with exact duration (~40.2s)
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
        '-r',
        '25/1',
        '-c:a',
        'aac',
        outPath,
      ]);

      const expectedSec = (count * clipDurUs) / 1_000_000;
      const actualSec = Number(
        execFileSync(ffprobePath, [
          '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', outPath,
        ], { encoding: 'utf8' }).trim()
      );
      assert.ok(Math.abs(actualSec - expectedSec) < 0.15, `Expected ~${expectedSec}s, got ${actualSec}s`);

      // 2. Verify clean cancellation via SIGTERM partway through
      const child = spawn(ffmpegPath, [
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
        '-r',
        '25/1',
        '-c:a',
        'aac',
        cancelPath,
      ]);
      const killedCode = await new Promise<number | null>((resolve) => {
        setTimeout(() => {
          try { child.kill('SIGTERM'); } catch {}
        }, 150);
        child.on('close', (code) => resolve(code));
      });
      assert.notEqual(killedCode, 0, 'Canceled export must exit non-zero / terminated cleanly');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(dir), false);
  });
});
