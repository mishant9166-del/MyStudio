import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  US_PER_SECOND,
  addClip,
  addMedia,
  buildExportPlan,
  computeCanvasDrawRect,
  createEmptyProject,
  estimateExportSizeBytes,
  getOverlayPipRect,
  isSourceFilePath,
  parseFfmpegProgressLine,
} from '../../shared/editor';

const FFMPEG_BIN = path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`);
const FFPROBE_BIN = path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'}`);

function hasBundledFfmpeg(): boolean {
  return fs.existsSync(FFMPEG_BIN) && fs.existsSync(FFPROBE_BIN);
}

function runExportWithPlan(plan: ReturnType<typeof buildExportPlan>, outPath: string, fpsExpr = '30/1'): void {
  const scriptPath = `${outPath}.ffscript.txt`;
  fs.writeFileSync(scriptPath, plan.filterScript, 'utf8');
  try {
    execFileSync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        ...plan.inputArgs,
        '-/filter_complex',
        scriptPath,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-b:v',
        '1500k',
        '-r',
        fpsExpr,
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        outPath,
      ],
      { stdio: 'pipe', timeout: 60_000 }
    );
  } finally {
    try { fs.unlinkSync(scriptPath); } catch {}
  }
}

function probeDurationSec(filePath: string): number {
  const out = execFileSync(
    FFPROBE_BIN,
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' }
  );
  return Number(out.trim());
}

function sampleFrameLuma(filePath: string, timeSec: number): number {
  const buf = execFileSync(
    FFMPEG_BIN,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      timeSec.toFixed(3),
      '-i',
      filePath,
      '-vframes',
      '1',
      '-vf',
      'scale=16:16',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-',
    ],
    { maxBuffer: 1024 * 1024 }
  );
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  return buf.length > 0 ? sum / buf.length : 0;
}

function sampleAudioPeak(filePath: string, startSec: number, durSec: number): number {
  const buf = execFileSync(
    FFMPEG_BIN,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      startSec.toFixed(3),
      '-t',
      durSec.toFixed(3),
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      '16000',
      '-f',
      's16le',
      '-',
    ],
    { maxBuffer: 2 * 1024 * 1024 }
  );
  const count = Math.floor(buf.length / 2);
  let maxAbs = 0;
  for (let i = 0; i < count; i++) {
    const sample = Math.abs(buf.readInt16LE(i * 2));
    if (sample > maxAbs) maxAbs = sample;
  }
  return maxAbs;
}

test('shared layout scales PiP proportionally and handles Fit vs Fill', () => {
  const pip720 = getOverlayPipRect(1280, 720, 0);
  const pip1080 = getOverlayPipRect(1920, 1080, 0);
  assert.deepEqual(pip720, { x: 936, y: 516, width: 320, height: 180 });
  assert.deepEqual(pip1080, { x: 1404, y: 774, width: 480, height: 270 });

  const fit = computeCanvasDrawRect(1080, 1920, { x: 0, y: 0, width: 1280, height: 720 }, 'fit');
  assert.equal(Math.round(fit.dh), 720);
  assert.ok(fit.dw < 1280);

  const fill = computeCanvasDrawRect(1080, 1920, { x: 0, y: 0, width: 1280, height: 720 }, 'fill');
  assert.equal(Math.round(fill.dw), 1280);
  assert.equal(Math.round(fill.dh), 720);
});

test('export helpers block source overwrite, estimate size, and parse progress', () => {
  const proj = createEmptyProject({ id: 'p-1', name: 'Test' });
  let withMedia = addMedia(proj, {
    id: 'm-1',
    name: 'Source.mp4',
    filePath: 'C:\\Videos\\Source.mp4',
    kind: 'video',
    durationUs: 10 * US_PER_SECOND,
  });
  withMedia = addClip(withMedia, {
    id: 'c-1',
    trackId: 'track-v1',
    mediaId: 'm-1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 5 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  assert.equal(isSourceFilePath(withMedia, 'c:/videos/source.mp4'), true);
  assert.equal(isSourceFilePath(withMedia, 'C:\\Videos\\Output.mp4'), false);
  assert.throws(
    () =>
      buildExportPlan(withMedia, {
        outputPath: 'c:/videos/source.mp4',
        width: 1280,
        height: 720,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 4000,
        audioBitrateKbps: 128,
      }),
    /overwrite a source/
  );

  const bytes = estimateExportSizeBytes(10 * US_PER_SECOND, 4000, 128);
  assert.ok(bytes > 5_000_000 && bytes < 6_000_000);

  assert.deepEqual(parseFfmpegProgressLine('out_time_us=5000000', 10_000_000), {
    outTimeUs: 5_000_000,
    percent: 50,
  });
});

function measureFlashOnsetMs(filePath: string, scanStartSec: number, scanDurSec: number, fps = 30): number {
  const buf = execFileSync(
    FFMPEG_BIN,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      scanStartSec.toFixed(3),
      '-t',
      scanDurSec.toFixed(3),
      '-i',
      filePath,
      '-vf',
      'scale=8:8',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'gray',
      '-',
    ],
    { maxBuffer: 5 * 1024 * 1024 }
  );
  const frameBytes = 8 * 8;
  const frameCount = Math.floor(buf.length / frameBytes);
  for (let f = 0; f < frameCount; f++) {
    let sum = 0;
    for (let i = 0; i < frameBytes; i++) sum += buf[f * frameBytes + i];
    const avgLuma = sum / frameBytes;
    if (avgLuma > 180) {
      return Math.round((scanStartSec + f / fps) * 1000);
    }
  }
  return -1;
}

function measureBeepOnsetMs(filePath: string, scanStartSec: number, scanDurSec: number, sampleRate = 48000): number {
  const buf = execFileSync(
    FFMPEG_BIN,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      scanStartSec.toFixed(3),
      '-t',
      scanDurSec.toFixed(3),
      '-i',
      filePath,
      '-ac',
      '1',
      '-ar',
      String(sampleRate),
      '-f',
      's16le',
      '-',
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );
  const sampleCount = Math.floor(buf.length / 2);
  for (let i = 0; i < sampleCount; i++) {
    if (Math.abs(buf.readInt16LE(i * 2)) > 2000) {
      return Math.round((scanStartSec + i / sampleRate) * 1000);
    }
  }
  return -1;
}

test('real FFmpeg export preserves exact flash/beep onset within 40 ms', { skip: !hasBundledFfmpeg() }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-exp-sync-'));
  try {
    const srcPath = path.join(dir, 'flash_beep.mp4');
    // Black background, BRIGHT WHITE flash at t=1.00..1.15s, and 1kHz beep at t=1.00..1.15s
    execFileSync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=320x180:r=30:d=2.0',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=44100:duration=2.0',
        '-vf',
        "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,1.0,1.15)'",
        '-af',
        "volume=enable='not(between(t,1.0,1.15))':volume=0",
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-shortest',
        srcPath,
      ],
      { stdio: 'pipe' }
    );

    const srcFlashMs = measureFlashOnsetMs(srcPath, 0.5, 1.0, 30);
    const srcBeepMs = measureBeepOnsetMs(srcPath, 0.5, 1.0, 48000);
    assert.ok(srcFlashMs >= 0 && srcBeepMs >= 0, `Source flash/beep not found: flash=${srcFlashMs}ms beep=${srcBeepMs}ms`);
    const srcDiffMs = srcBeepMs - srcFlashMs;

    // Cut source 0.5s..1.5s -> timeline 0.0s..1.0s
    let proj = createEmptyProject({
      id: 'proj-sync',
      name: 'Sync Check',
      settings: { width: 320, height: 180, fps: { num: 30, den: 1 } },
    });
    proj = addMedia(proj, {
      id: 'm-fb',
      name: 'flash_beep.mp4',
      filePath: srcPath,
      kind: 'video',
      durationUs: 2 * US_PER_SECOND,
      width: 320,
      height: 180,
      fps: { num: 30, den: 1 },
      hasAudio: true,
    });
    proj = addClip(proj, {
      id: 'c-1',
      trackId: 'track-v1',
      mediaId: 'm-fb',
      timelineStartUs: 0,
      sourceInUs: 500_000,
      sourceOutUs: 1_500_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const outPath = path.join(dir, 'exported_sync.mp4');
    const plan = buildExportPlan(proj, {
      outputPath: outPath,
      width: 320,
      height: 180,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 1500,
      audioBitrateKbps: 128,
    });
    runExportWithPlan(plan, outPath, '30/1');

    const dur = probeDurationSec(outPath);
    assert.ok(Math.abs(dur - 1.0) <= 0.12, `Expected ~1.0s duration, got ${dur}s`);

    const expFlashMs = measureFlashOnsetMs(outPath, 0.0, 1.0, 30);
    const expBeepMs = measureBeepOnsetMs(outPath, 0.0, 1.0, 48000);
    assert.ok(expFlashMs >= 0 && expBeepMs >= 0, `Export flash/beep not found: flash=${expFlashMs}ms beep=${expBeepMs}ms`);
    const expDiffMs = expBeepMs - expFlashMs;
    const driftChangeMs = Math.abs(expDiffMs - srcDiffMs);

    console.log(
      `[Sync Short] source: flash=${srcFlashMs}ms beep=${srcBeepMs}ms (diff=${srcDiffMs}ms) | ` +
      `export: flash=${expFlashMs}ms beep=${expBeepMs}ms (diff=${expDiffMs}ms) | driftChange=${driftChangeMs}ms`
    );
    assert.ok(driftChangeMs <= 40, `A/V sync drift changed by ${driftChangeMs} ms (> 40 ms limit)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real FFmpeg export preserves exact flash/beep onset near end of 30-minute (1800s) source', { skip: !hasBundledFfmpeg() }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-exp-30m-'));
  try {
    const darkSeg = path.join(dir, 'dark_10s.mp4');
    const fbSeg = path.join(dir, 'fb_2s.mp4');
    const concatList = path.join(dir, 'concat.txt');
    const longSrc = path.join(dir, 'source_30min.mp4');

    // Create 10s dark+silent segment and 2s segment with flash+beep at +1.00s
    execFileSync(
      FFMPEG_BIN,
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=10:d=10.0',
        '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=10.0',
        '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', '-g', '10',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-shortest',
        darkSeg,
      ],
      { stdio: 'pipe' }
    );
    execFileSync(
      FFMPEG_BIN,
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'color=c=black:s=160x90:r=10:d=2.0',
        '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2.0',
        '-vf', "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,1.0,1.2)'",
        '-af', "volume=enable='not(between(t,1.0,1.2))':volume=0",
        '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-pix_fmt', 'yuv420p', '-g', '10',
        '-c:a', 'aac', '-ar', '48000', '-ac', '2', '-shortest',
        fbSeg,
      ],
      { stdio: 'pipe' }
    );

    // 179 * 10s = 1790s + 8s (use 1798s total) + 2s flash/beep = 1800s (30 minutes!)
    const lines: string[] = [];
    const darkEsc = darkSeg.replace(/\\/g, '/').replace(/'/g, "'\\''");
    const fbEsc = fbSeg.replace(/\\/g, '/').replace(/'/g, "'\\''");
    for (let i = 0; i < 179; i++) {
      lines.push(`file '${darkEsc}'`);
    }
    lines.push(`file '${fbEsc}'`); // starts at ~1790s -> flash/beep at ~1791s
    lines.push(`file '${darkEsc}'`); // runs to ~1802s (30 min+)
    fs.writeFileSync(concatList, lines.join('\n'), 'utf8');

    execFileSync(
      FFMPEG_BIN,
      ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', longSrc],
      { stdio: 'pipe' }
    );

    const longDurSec = probeDurationSec(longSrc);
    assert.ok(longDurSec >= 1800, `Expected >=1800s 30-min source, got ${longDurSec}s`);

    const srcFlashMs = measureFlashOnsetMs(longSrc, 1790.2, 2.0, 10);
    const srcBeepMs = measureBeepOnsetMs(longSrc, 1790.2, 2.0, 48000);
    assert.ok(srcFlashMs >= 0 && srcBeepMs >= 0, `30m source flash/beep not found: flash=${srcFlashMs}ms beep=${srcBeepMs}ms`);
    const srcDiffMs = srcBeepMs - srcFlashMs;

    // Export a 2s window near minute 30 (1790.0s .. 1792.0s)
    let proj = createEmptyProject({
      id: 'proj-30m',
      name: '30-Min End Sync',
      settings: { width: 160, height: 90, fps: { num: 10, den: 1 } },
    });
    proj = addMedia(proj, {
      id: 'm-30m',
      name: 'source_30min.mp4',
      filePath: longSrc,
      kind: 'video',
      durationUs: Math.round(longDurSec * US_PER_SECOND),
      width: 160,
      height: 90,
      fps: { num: 10, den: 1 },
      hasAudio: true,
    });
    proj = addClip(proj, {
      id: 'c-end',
      trackId: 'track-v1',
      mediaId: 'm-30m',
      timelineStartUs: 0,
      sourceInUs: 1790 * US_PER_SECOND,
      sourceOutUs: 1792 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const outPath = path.join(dir, 'exported_30m_end.mp4');
    const plan = buildExportPlan(proj, {
      outputPath: outPath,
      width: 160,
      height: 90,
      fps: { num: 10, den: 1 },
      videoBitrateKbps: 500,
      audioBitrateKbps: 128,
    });
    runExportWithPlan(plan, outPath, '10/1');

    const expFlashMs = measureFlashOnsetMs(outPath, 0.2, 1.8, 10);
    const expBeepMs = measureBeepOnsetMs(outPath, 0.2, 1.8, 48000);
    assert.ok(expFlashMs >= 0 && expBeepMs >= 0, `30m export flash/beep not found: flash=${expFlashMs}ms beep=${expBeepMs}ms`);
    const expDiffMs = expBeepMs - expFlashMs;
    const driftChangeMs = Math.abs(expDiffMs - srcDiffMs);

    console.log(
      `[Sync 30-Min End] sourceLen=${longDurSec.toFixed(1)}s | ` +
      `source: flash=${srcFlashMs}ms beep=${srcBeepMs}ms (diff=${srcDiffMs}ms) | ` +
      `export: flash=${expFlashMs}ms beep=${expBeepMs}ms (diff=${expDiffMs}ms) | driftChange=${driftChangeMs}ms`
    );
    assert.ok(driftChangeMs <= 40, `30-min A/V sync drift changed by ${driftChangeMs} ms (> 40 ms limit)`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('real FFmpeg export handles 201 cuts via -/filter_complex and preserves flash/beep sync at start, middle, and end', { skip: !hasBundledFfmpeg() }, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-exp-200-'));
  try {
    const srcPath = path.join(dir, 'src_201.mp4');
    // 2.0s source: black/silent except a bright white flash + 1kHz beep at t=1.00..1.15s
    execFileSync(
      FFMPEG_BIN,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=160x90:r=20:d=2.0',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:sample_rate=48000:duration=2.0',
        '-vf',
        "drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='between(t,1.0,1.15)'",
        '-af',
        "volume=enable='not(between(t,1.0,1.15))':volume=0",
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-g',
        '10',
        '-c:a',
        'aac',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-shortest',
        srcPath,
      ],
      { stdio: 'pipe' }
    );

    const srcFlashMs = measureFlashOnsetMs(srcPath, 0.7, 0.8, 20);
    const srcBeepMs = measureBeepOnsetMs(srcPath, 0.7, 0.8, 48000);
    assert.ok(srcFlashMs >= 0 && srcBeepMs >= 0, `201-cut source flash/beep not found`);
    const srcDiffMs = srcBeepMs - srcFlashMs;

    let proj = createEmptyProject({
      id: 'proj-201',
      name: '201 Cuts Sync Test',
      settings: { width: 160, height: 90, fps: { num: 20, den: 1 } },
    });
    proj = addMedia(proj, {
      id: 'm-1',
      name: 'src_201.mp4',
      filePath: srcPath,
      kind: 'video',
      durationUs: 2 * US_PER_SECOND,
      width: 160,
      height: 90,
      fps: { num: 20, den: 1 },
      hasAudio: true,
    });

    // 201 cuts of 50 ms each = 10.05 s total? Make the 3 flash/beep cuts 500 ms each (source 0.75..1.25s)
    // and the other 198 cuts 50 ms each (total = 198 * 0.05 + 3 * 0.50 = 11.40 s)
    const flashCutIndices = new Set([5, 100, 195]);
    const flashExpectedWindows: Array<{ label: string; startSec: number; durSec: number }> = [];
    let cursorUs = 0;

    for (let i = 0; i < 201; i++) {
      if (flashCutIndices.has(i)) {
        const label = i === 5 ? 'start' : i === 100 ? 'middle' : 'end';
        flashExpectedWindows.push({
          label,
          startSec: cursorUs / US_PER_SECOND,
          durSec: 0.5,
        });
        proj = addClip(proj, {
          id: `cut-${i}`,
          trackId: 'track-v1',
          mediaId: 'm-1',
          timelineStartUs: cursorUs,
          sourceInUs: 750_000,
          sourceOutUs: 1_250_000,
          opacityBp: 10000,
          volumeBp: 10000, // audible!
          layout: 'fit',
        });
        cursorUs += 500_000;
      } else {
        proj = addClip(proj, {
          id: `cut-${i}`,
          trackId: 'track-v1',
          mediaId: 'm-1',
          timelineStartUs: cursorUs,
          sourceInUs: (i % 5) * 100_000,
          sourceOutUs: (i % 5) * 100_000 + 50_000,
          opacityBp: 10000,
          volumeBp: 0, // silent filler cuts
          layout: 'fit',
        });
        cursorUs += 50_000;
      }
    }

    const totalExpectedSec = cursorUs / US_PER_SECOND;
    const outPath = path.join(dir, 'exported_201_sync.mp4');
    const plan = buildExportPlan(proj, {
      outputPath: outPath,
      width: 160,
      height: 90,
      fps: { num: 20, den: 1 },
      videoBitrateKbps: 500,
      audioBitrateKbps: 128,
    });
    // Confirm filter graph exceeds Windows' ~32 KB command-line limit
    assert.ok(plan.filterScript.length > 32_000, `Expected >32KB script, got ${plan.filterScript.length}`);

    runExportWithPlan(plan, outPath, '20/1');
    const dur = probeDurationSec(outPath);
    assert.ok(Math.abs(dur - totalExpectedSec) <= 0.25, `Expected ~${totalExpectedSec}s duration, got ${dur}s`);

    for (const win of flashExpectedWindows) {
      const expFlashMs = measureFlashOnsetMs(outPath, win.startSec, win.durSec, 20);
      const expBeepMs = measureBeepOnsetMs(outPath, win.startSec, win.durSec, 48000);
      assert.ok(
        expFlashMs >= 0 && expBeepMs >= 0,
        `201-cut export ${win.label} flash/beep not found: flash=${expFlashMs}ms beep=${expBeepMs}ms`
      );
      const expDiffMs = expBeepMs - expFlashMs;
      const driftChangeMs = Math.abs(expDiffMs - srcDiffMs);
      console.log(
        `[201 Cuts ${win.label}] source: flash=${srcFlashMs}ms beep=${srcBeepMs}ms (diff=${srcDiffMs}ms) | ` +
        `export: flash=${expFlashMs}ms beep=${expBeepMs}ms (diff=${expDiffMs}ms) | driftChange=${driftChangeMs}ms`
      );
      assert.ok(
        driftChangeMs <= 40,
        `201-cut ${win.label} A/V sync drift changed by ${driftChangeMs} ms (> 40 ms limit)`
      );
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
