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
  createEmptyProject,
  formatFpsLabel,
  getProjectCaptionCues,
  isSaneExportFps,
  resolveExportSourceFps,
  rippleDeleteRange,
  setMediaTranscript,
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

function probeVideoFpsAndDuration(ffprobePath: string, filePath: string): { rFrameRate: string; durationSec: number } {
  const out = execFileSync(
    ffprobePath,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=r_frame_rate:format=duration',
      '-of',
      'json',
      filePath,
    ],
    { encoding: 'utf8' }
  );
  const data = JSON.parse(out);
  return {
    rFrameRate: String(data.streams?.[0]?.r_frame_rate ?? ''),
    durationSec: Number(data.format?.duration ?? 0),
  };
}

function measureFlashOnsetMs(ffmpegPath: string, filePath: string, searchFromSec: number, durationSec: number): number {
  const fps = 50;
  const w = 160;
  const h = 90;
  const raw = execFileSync(
    ffmpegPath,
    [
      '-v',
      'error',
      '-ss',
      String(searchFromSec),
      '-t',
      String(durationSec),
      '-i',
      filePath,
      '-vf',
      `scale=${w}:${h}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { maxBuffer: 16 * 1024 * 1024 }
  );
  const frameSize = w * h * 3;
  const frames = Math.floor(raw.length / frameSize);
  for (let f = 0; f < frames; f++) {
    const base = f * frameSize;
    // Sample top-left area (away from bottom captions)
    let sum = 0;
    let count = 0;
    for (let y = 5; y < 30; y++) {
      for (let x = 5; x < 60; x++) {
        const i = base + (y * w + x) * 3;
        sum += (raw[i] + raw[i + 1] + raw[i + 2]) / 3;
        count++;
      }
    }
    if (sum / count > 180) {
      return searchFromSec * 1000 + (f / fps) * 1000;
    }
  }
  throw new Error(`No flash found in ${filePath} between ${searchFromSec}s and ${searchFromSec + durationSec}s`);
}

function measureBeepOnsetMs(ffmpegPath: string, filePath: string, searchFromSec: number, durationSec: number): number {
  const sr = 48000;
  const pcm = execFileSync(ffmpegPath, [
    '-v',
    'error',
    '-ss',
    String(searchFromSec),
    '-t',
    String(durationSec),
    '-i',
    filePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(sr),
    '-f',
    's16le',
    'pipe:1',
  ]);
  const samples = Math.floor(pcm.length / 2);
  for (let i = 0; i < samples; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) > 2000) {
      return searchFromSec * 1000 + (i / sr) * 1000;
    }
  }
  throw new Error(`No beep found in ${filePath} between ${searchFromSec}s and ${searchFromSec + durationSec}s`);
}

describe('Batch 6: Match Source FPS & nonsense-rate rejection', () => {
  it('prefers earliest V1 video clip real fps, falls back to project settings, then 30/1', () => {
    let p = createEmptyProject({
      id: 'fps-test',
      name: 'FPS Test',
      settings: { width: 1920, height: 1080, fps: { num: 24, den: 1 } },
    });
    // No V1 clips -> project settings (24/1)
    assert.deepEqual(resolveExportSourceFps(p), { num: 24, den: 1 });

    // Add V2 clip at 60 fps (must NOT override V1)
    p = addMedia(p, {
      id: 'v2m',
      name: 'overlay.mp4',
      filePath: 'C:\\overlay.mp4',
      kind: 'video',
      durationUs: 5_000_000,
      fps: { num: 60, den: 1 },
    });
    p = addClip(p, {
      id: 'cv2',
      trackId: 'track-v2',
      mediaId: 'v2m',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    assert.deepEqual(resolveExportSourceFps(p), { num: 24, den: 1 });

    // Add V1 video clip at 50 fps -> wins over project settings (24/1) and V2 (60/1)
    p = addMedia(p, {
      id: 'v1m',
      name: 'main50.mp4',
      filePath: 'C:\\main50.mp4',
      kind: 'video',
      durationUs: 5_000_000,
      fps: { num: 50, den: 1 },
    });
    p = addClip(p, {
      id: 'cv1',
      trackId: 'track-v1',
      mediaId: 'v1m',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    assert.deepEqual(resolveExportSourceFps(p), { num: 50, den: 1 });
    assert.equal(formatFpsLabel({ num: 50, den: 1 }), '50 fps');
    assert.equal(formatFpsLabel({ num: 30000, den: 1001 }), '29.97 fps');
  });

  it('rejects nonsense container rates such as WebM 1000/1 and 90000/1', () => {
    assert.equal(isSaneExportFps({ num: 1000, den: 1 }), false);
    assert.equal(isSaneExportFps({ num: 90000, den: 1 }), false);
    assert.equal(isSaneExportFps({ num: 0, den: 1 }), false);
    assert.equal(isSaneExportFps({ num: 300, den: 1 }), false);
    assert.equal(isSaneExportFps({ num: 50, den: 1 }), true);
    assert.equal(isSaneExportFps({ num: 30000, den: 1001 }), true);

    let p = createEmptyProject({
      id: 'fps-bad',
      name: 'Bad FPS',
      settings: { width: 1920, height: 1080, fps: { num: 1000, den: 1 } },
    });
    p = addMedia(p, {
      id: 'webm',
      name: 'rec.webm',
      filePath: 'C:\\rec.webm',
      kind: 'video',
      durationUs: 5_000_000,
      fps: { num: 1000, den: 1 },
    });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'webm',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    // Both V1 clip and project settings are nonsense 1000/1 -> fallback to 30/1
    assert.deepEqual(resolveExportSourceFps(p), { num: 30, den: 1 });
  });
});

describe('Batch 6: 50 fps export with cuts, burned captions, and VFR WebM', () => {
  it('exports 50 fps with a middle cut and burned captions while keeping flash/beep sync within 40 ms', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg must exist');
    const ffprobePath = getBundledFfprobePath(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b6-50fps-'));
    try {
      const srcPath = path.join(dir, 'src50.mp4');
      const assPath = path.join(dir, 'captions.ass');
      const filterPath = path.join(dir, 'filter.txt');
      const outPath = path.join(dir, 'out50.mp4');

      // 4-second 50 fps source with flash+beep at 0.6s and 3.0s
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=320x180:d=4:r=50',
        '-f',
        'lavfi',
        '-i',
        'color=c=white:s=320x180:d=0.2:r=50',
        '-f',
        'lavfi',
        '-i',
        'color=c=white:s=320x180:d=0.2:r=50',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=stereo:d=4',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.15:sample_rate=48000',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.15:sample_rate=48000',
        '-filter_complex',
        "[1:v]setpts=PTS+0.6/TB[f1];[2:v]setpts=PTS+3.0/TB[f2];[0:v][f1]overlay=eof_action=pass:enable='between(t,0.6,0.8)'[v1];[v1][f2]overlay=eof_action=pass:enable='between(t,3.0,3.2)'[vout];[4:a]volume=0.8,adelay=600:all=1[b1];[5:a]volume=0.8,adelay=3000:all=1[b2];[3:a][b1][b2]amix=inputs=3:duration=first:normalize=0[aout]",
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-r',
        '50',
        '-c:a',
        'aac',
        srcPath,
      ]);

      let p = createEmptyProject({
        id: 'b6-50',
        name: '50fps Cut + Captions',
        settings: { width: 320, height: 180, fps: { num: 50, den: 1 } },
      });
      p = addMedia(p, {
        id: 'm1',
        name: 'src50.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 4_000_000,
        fps: { num: 50, den: 1 },
        hasAudio: true,
      });
      p = setMediaTranscript(
        p,
        'm1',
        [
          { id: 'w1', mediaId: 'm1', text: 'नमस्ते', sourceStartUs: 200_000, sourceEndUs: 900_000 },
          { id: 'w2', mediaId: 'm1', text: 'Hello', sourceStartUs: 2_600_000, sourceEndUs: 3_400_000 },
        ],
        'auto'
      );
      p = addClip(p, {
        id: 'c1',
        trackId: 'track-v1',
        mediaId: 'm1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 4_000_000,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      // Ripple-cut 1.0s out of the middle (1.5s..2.5s) -> second flash/beep moves from 3.0s to 2.0s
      p = rippleDeleteRange(p, {
        rangeStartUs: 1_500_000,
        rangeEndUs: 2_500_000,
        syncAcrossAllLocked: true,
        microFadeUs: 15_000,
      });

      const resolvedFps = resolveExportSourceFps(p);
      assert.deepEqual(resolvedFps, { num: 50, den: 1 });

      const cues = getProjectCaptionCues(p);
      fs.writeFileSync(assPath, buildAssFromCues(cues, { width: 320, height: 180 }), 'utf8');

      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 320,
        height: 180,
        fps: resolvedFps,
        videoBitrateKbps: 1000,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        burnCaptions: true,
        subtitleAssPath: assPath,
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
        '-r',
        '50/1',
        '-c:a',
        'aac',
        outPath,
      ]);

      const info = probeVideoFpsAndDuration(ffprobePath, outPath);
      assert.equal(info.rFrameRate, '50/1');
      assert.ok(Math.abs(info.durationSec - 3.0) < 0.08, `Expected ~3.0s output, got ${info.durationSec}s`);

      const flash1 = measureFlashOnsetMs(ffmpegPath, outPath, 0.4, 0.5);
      const beep1 = measureBeepOnsetMs(ffmpegPath, outPath, 0.4, 0.5);
      const flash2 = measureFlashOnsetMs(ffmpegPath, outPath, 1.8, 0.5);
      const beep2 = measureBeepOnsetMs(ffmpegPath, outPath, 1.8, 0.5);

      const diff1 = Math.abs(flash1 - beep1);
      const diff2 = Math.abs(flash2 - beep2);
      assert.ok(diff1 <= 40, `Expected first flash/beep sync <= 40ms, got ${diff1.toFixed(1)}ms`);
      assert.ok(diff2 <= 40, `Expected post-cut flash/beep sync <= 40ms, got ${diff2.toFixed(1)}ms`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('normalizes a WebM source with 1000/1 container timebase cleanly to 50 fps CFR MP4', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);
    const ffprobePath = getBundledFfprobePath(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b6-vfr-'));
    try {
      const webmPath = path.join(dir, 'vfr.webm');
      const filterPath = path.join(dir, 'filter.txt');
      const outPath = path.join(dir, 'out_cfr50.mp4');

      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x224466:s=320x180:d=2:r=25',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=stereo:d=2',
        '-c:v',
        'libvpx',
        '-c:a',
        'libopus',
        webmPath,
      ]);

      let p = createEmptyProject({
        id: 'b6-vfr',
        name: 'VFR WebM',
        settings: { width: 320, height: 180, fps: { num: 30, den: 1 } },
      });
      p = addMedia(p, {
        id: 'm1',
        name: 'vfr.webm',
        filePath: webmPath,
        kind: 'video',
        durationUs: 2_000_000,
        fps: { num: 1000, den: 1 }, // Simulated nonsense WebM timebase
        hasAudio: true,
      });
      p = addClip(p, {
        id: 'c1',
        trackId: 'track-v1',
        mediaId: 'm1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 2_000_000,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      // Match Source rejects 1000/1 and falls back to project settings (30/1)
      assert.deepEqual(resolveExportSourceFps(p), { num: 30, den: 1 });

      // Explicit 50 fps export normalizes to exact CFR 50/1
      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 320,
        height: 180,
        fps: { num: 50, den: 1 },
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
        '-r',
        '50/1',
        '-c:a',
        'aac',
        outPath,
      ]);

      const info = probeVideoFpsAndDuration(ffprobePath, outPath);
      assert.equal(info.rFrameRate, '50/1');
      assert.ok(Math.abs(info.durationSec - 2.0) < 0.08);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
