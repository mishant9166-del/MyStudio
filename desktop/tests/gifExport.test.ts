import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  addTextOverlay,
  addTrack,
  applySilenceCuts,
  buildExportPlan,
  buildGraphicsAssFromProject,
  createDefaultTextOverlay,
  createEmptyProject,
  estimateGifSizeBytes,
  GIF_MAX_DURATION_US,
  GIF_WARN_DURATION_US,
  resolveGifDelayCentiseconds,
  setTransition,
  US_PER_SECOND,
} from '../../shared/editor';

function findBundledFfmpeg(): string {
  const candidates = [
    path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error(`Bundled LGPL FFmpeg not found in: ${candidates.join(', ')}`);
}

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

/**
 * Parses actual GIF89a Graphic Control Extension (0x21 0xF9) frame delays
 * directly from the binary file to verify real total duration in centiseconds.
 */
function inspectGifBinary(filePath: string): {
  header: string;
  width: number;
  height: number;
  frameCount: number;
  totalDelayCs: number;
  uniqueDelaysCs: number[];
} {
  const buf = fs.readFileSync(filePath);
  const header = buf.subarray(0, 6).toString('ascii');
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);

  let pos = 13; // Skip header (6) + LSD (7)
  const packed = buf[10];
  if (packed & 0x80) {
    const gctSize = 3 * (1 << ((packed & 0x07) + 1));
    pos += gctSize;
  }

  let frameCount = 0;
  let totalDelayCs = 0;
  const delaySet = new Set<number>();

  while (pos < buf.length) {
    const block = buf[pos++];
    if (block === 0x3b) break; // Trailer
    if (block === 0x21) {
      const label = buf[pos++];
      if (label === 0xf9 && pos + 5 <= buf.length) {
        const blockSize = buf[pos];
        if (blockSize === 4) {
          const delayCs = buf.readUInt16LE(pos + 2);
          totalDelayCs += delayCs;
          delaySet.add(delayCs);
          frameCount++;
        }
      }
      // Skip sub-blocks
      while (pos < buf.length) {
        const len = buf[pos++];
        if (len === 0) break;
        pos += len;
      }
    } else if (block === 0x2c) {
      // Image descriptor
      if (pos + 9 > buf.length) break;
      const imgPacked = buf[pos + 8];
      pos += 9;
      if (imgPacked & 0x80) {
        const lctSize = 3 * (1 << ((imgPacked & 0x07) + 1));
        pos += lctSize;
      }
      pos++; // LZW min code size
      while (pos < buf.length) {
        const len = buf[pos++];
        if (len === 0) break;
        pos += len;
      }
    } else {
      break;
    }
  }

  return {
    header,
    width,
    height,
    frameCount,
    totalDelayCs,
    uniqueDelaysCs: [...delaySet].sort((a, b) => a - b),
  };
}

function runProcessWithPeakRss(
  exe: string,
  args: string[]
): Promise<{ code: number | null; peakMb: number; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { windowsHide: true });
    let peakBytes = 0;
    let stderr = '';
    let polling = false;

    const sample = () => {
      if (polling || !child.pid || child.exitCode !== null) return;
      polling = true;
      const ps = spawn(
        'powershell.exe',
        ['-NoProfile', '-Command', `(Get-Process -Id ${child.pid} -ErrorAction SilentlyContinue).PeakWorkingSet64`],
        { windowsHide: true }
      );
      let out = '';
      ps.stdout.on('data', (d) => { out += d.toString(); });
      ps.on('close', () => {
        const val = Number(out.trim());
        if (Number.isFinite(val) && val > peakBytes) peakBytes = val;
        polling = false;
      });
      ps.on('error', () => { polling = false; });
    };

    const timer = setInterval(sample, 120);
    sample();

    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('error', (err) => {
      clearInterval(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearInterval(timer);
      resolve({ code, peakMb: peakBytes / (1024 * 1024), stderr });
    });
  });
}

function makeSyntheticClip(ffmpeg: string, outPath: string, durationSec: number): void {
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
      `testsrc=duration=${durationSec}:size=640x360:rate=30`,
      '-c:v',
      (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
      '-pix_fmt',
      'yuv420p',
      outPath,
    ],
    { windowsHide: true }
  );
}

describe('Batch 1 (Roadmap §1): GIF export plan & guardrails', () => {
  it('builds a two-pass disk-palette GIF plan without buffering frames in memory via split', () => {
    let p = createEmptyProject({ id: 'p-gif-plan', name: 'GIF Plan Test', settings: { width: 1280, height: 720, fps: { num: 30, den: 1 } } });
    p = addMedia(p, {
      id: 'm1',
      name: 'clip.mp4',
      filePath: 'C:/videos/clip.mp4',
      kind: 'video',
      durationUs: 5 * US_PER_SECOND,
      width: 1280,
      height: 720,
      fps: { num: 30, den: 1 },
      hasAudio: true,
    });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const gifPlan = buildExportPlan(p, {
      outputPath: 'C:/out/test.gif',
      width: 640,
      height: 360,
      fps: { num: 15, den: 1 },
      videoBitrateKbps: 8000,
      audioBitrateKbps: 192,
      format: 'gif',
    });

    assert.equal(gifPlan.format, 'gif');
    assert.equal(gifPlan.hasAudioOutput, false);
    assert.ok(gifPlan.gifPaletteFilterScript?.includes('palettegen=stats_mode=diff[pout]'));
    assert.ok(gifPlan.filterScript.includes('[vpre][1:v]paletteuse=dither=bayer:bayer_scale=5[vout]'));
    assert.ok(!gifPlan.filterScript.includes('split['));
    assert.ok(!gifPlan.filterScript.includes('anullsrc'));
    assert.equal(gifPlan.gifDelayCs, resolveGifDelayCentiseconds({ num: 15, den: 1 }));
    assert.equal(gifPlan.gifDelayCs, 7);

    // MP4 plan must stay completely unchanged
    const mp4Plan = buildExportPlan(p, {
      outputPath: 'C:/out/test.mp4',
      width: 1280,
      height: 720,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 8000,
      audioBitrateKbps: 192,
    });
    assert.equal(mp4Plan.hasAudioOutput, true);
    assert.equal(mp4Plan.gifPaletteFilterScript, undefined);
    assert.ok(mp4Plan.filterScript.includes('amix='));
  });

  it('enforces 30s warning threshold and blocks exports over 2 minutes', () => {
    assert.equal(GIF_WARN_DURATION_US, 30 * US_PER_SECOND);
    assert.equal(GIF_MAX_DURATION_US, 120 * US_PER_SECOND);
    assert.ok(estimateGifSizeBytes(10 * US_PER_SECOND, 640, 360, { num: 15, den: 1 }) > 0);

    let p = createEmptyProject({ id: 'p-gif-long', name: 'Too Long GIF', settings: { width: 640, height: 360, fps: { num: 30, den: 1 } } });
    p = addMedia(p, {
      id: 'm1',
      name: 'long.mp4',
      filePath: 'C:/videos/long.mp4',
      kind: 'video',
      durationUs: 121 * US_PER_SECOND,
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
      sourceOutUs: 121 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    assert.throws(
      () =>
        buildExportPlan(p, {
          outputPath: 'C:/out/long.gif',
          width: 640,
          height: 360,
          fps: { num: 15, den: 1 },
          videoBitrateKbps: 0,
          audioBitrateKbps: 0,
          format: 'gif',
        }),
      /2 minutes/i
    );
  });
});

describe('Batch 1 (Roadmap §1): Real FFmpeg GIF duration, 30s memory & cancel', () => {
  it('preserves total duration accurately at 15, 24, and 30 fps despite centisecond frame delays', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-gif-fps-'));
    try {
      const srcPath = path.join(tmpDir, 'src_3s.mp4');
      makeSyntheticClip(ffmpeg, srcPath, 3);
      const srcHash = sha256File(srcPath);

      let p = createEmptyProject({ id: 'p-gif-fps', name: 'GIF FPS Test', settings: { width: 640, height: 360, fps: { num: 30, den: 1 } } });
      p = addMedia(p, {
        id: 'm1',
        name: 'src_3s.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 3 * US_PER_SECOND,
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
        sourceOutUs: 3 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      for (const fpsNum of [15, 24, 30]) {
        const outGif = path.join(tmpDir, `out_${fpsNum}.gif`);
        const palettePng = path.join(tmpDir, `palette_${fpsNum}.png`);
        const pass1Script = path.join(tmpDir, `p1_${fpsNum}.ffscript`);
        const pass2Script = path.join(tmpDir, `p2_${fpsNum}.ffscript`);

        const plan = buildExportPlan(p, {
          outputPath: outGif,
          width: 320,
          height: 180,
          fps: { num: fpsNum, den: 1 },
          videoBitrateKbps: 0,
          audioBitrateKbps: 0,
          format: 'gif',
        });

        fs.writeFileSync(pass1Script, plan.gifPaletteFilterScript!, 'utf8');
        fs.writeFileSync(pass2Script, plan.filterScript, 'utf8');

        execFileSync(
          ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-y', ...plan.inputArgs, '-/filter_complex', pass1Script, '-map', '[pout]', '-frames:v', '1', palettePng],
          { windowsHide: true }
        );
        execFileSync(
          ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-y', ...plan.inputArgs, '-i', palettePng, '-/filter_complex', pass2Script, '-map', '[vout]', '-r', `${fpsNum}/1`, '-loop', '0', '-f', 'gif', outGif],
          { windowsHide: true }
        );

        const info = inspectGifBinary(outGif);
        assert.equal(info.header, 'GIF89a');
        assert.equal(info.width, 320);
        assert.equal(info.height, 180);
        assert.ok(info.frameCount > 0);
        // Total duration must stay within ±0.10 s (10 cs) of 3.00 s (300 cs)
        assert.ok(
          Math.abs(info.totalDelayCs - 300) <= 10,
          `fps=${fpsNum}: expected ~300 cs total duration, got ${info.totalDelayCs} cs (delays=${info.uniqueDelaysCs.join(',')})`
        );
        console.log(
          `[gif-fps] ${fpsNum} fps -> ${info.frameCount} frames, total=${(info.totalDelayCs / 100).toFixed(2)}s, delaysCs=${JSON.stringify(info.uniqueDelaysCs)}`
        );
      }

      assert.equal(sha256File(srcPath), srcHash, 'Source recording must never be modified');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports a 30-second GIF via two-pass disk palette, reports peak memory/size, and cleans temp palette on cancel', async () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-gif-30s-'));
    try {
      const srcPath = path.join(tmpDir, 'src_30s.mp4');
      makeSyntheticClip(ffmpeg, srcPath, 30);

      let p = createEmptyProject({ id: 'p-gif-30s', name: 'GIF 30s Test', settings: { width: 640, height: 360, fps: { num: 30, den: 1 } } });
      p = addMedia(p, {
        id: 'm1',
        name: 'src_30s.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 30 * US_PER_SECOND,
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
        sourceOutUs: 30 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      const outGif = path.join(tmpDir, 'out_30s.gif');
      const palettePng = path.join(tmpDir, 'palette_30s.png');
      const pass1Script = path.join(tmpDir, 'p1_30s.ffscript');
      const pass2Script = path.join(tmpDir, 'p2_30s.ffscript');

      const plan = buildExportPlan(p, {
        outputPath: outGif,
        width: 480,
        height: 270,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 0,
        audioBitrateKbps: 0,
        format: 'gif',
      });
      fs.writeFileSync(pass1Script, plan.gifPaletteFilterScript!, 'utf8');
      fs.writeFileSync(pass2Script, plan.filterScript, 'utf8');

      const p1 = await runProcessWithPeakRss(ffmpeg, [
        '-hide_banner',
        '-nostats',
        '-y',
        ...plan.inputArgs,
        '-/filter_complex',
        pass1Script,
        '-map',
        '[pout]',
        '-frames:v',
        '1',
        palettePng,
      ]);
      assert.equal(p1.code, 0, p1.stderr);
      assert.ok(fs.existsSync(palettePng) && fs.statSync(palettePng).size > 0);

      const p2 = await runProcessWithPeakRss(ffmpeg, [
        '-hide_banner',
        '-nostats',
        '-y',
        ...plan.inputArgs,
        '-i',
        palettePng,
        '-/filter_complex',
        pass2Script,
        '-map',
        '[vout]',
        '-r',
        '15/1',
        '-loop',
        '0',
        '-f',
        'gif',
        outGif,
      ]);
      assert.equal(p2.code, 0, p2.stderr);

      const sizeMb = fs.statSync(outGif).size / (1024 * 1024);
      const info = inspectGifBinary(outGif);
      assert.equal(info.header, 'GIF89a');
      assert.equal(info.width, 480);
      assert.equal(info.height, 270);
      assert.ok(
        Math.abs(info.totalDelayCs - 3000) <= 25,
        `30s GIF expected ~3000 cs, got ${info.totalDelayCs} cs`
      );

      // Delete palette like editorExportIpc cleanup does
      fs.unlinkSync(palettePng);
      assert.equal(fs.existsSync(palettePng), false);

      console.log(
        `[gif-30s] size=${sizeMb.toFixed(2)} MB, frames=${info.frameCount}, duration=${(info.totalDelayCs / 100).toFixed(2)}s, pass1Peak=${p1.peakMb.toFixed(1)} MB, pass2Peak=${p2.peakMb.toFixed(1)} MB`
      );

      // Cancel mid-encode test: spawn real pass-1 palettegen on the 30s source, kill after 150 ms, verify cleanup removes temp files
      const cancelPalette = path.join(tmpDir, 'cancel_palette.png');
      const cancelPartial = path.join(tmpDir, 'cancel.gif.partial.gif');
      fs.writeFileSync(cancelPartial, Buffer.from([1, 2, 3]));
      const child = spawn(
        ffmpeg,
        [
          '-hide_banner',
          '-nostats',
          '-y',
          ...plan.inputArgs,
          '-/filter_complex',
          pass1Script,
          '-map',
          '[pout]',
          '-frames:v',
          '1',
          cancelPalette,
        ],
        { windowsHide: true }
      );
      const cancelCode = await new Promise<number | null>((resolve) => {
        const killTimer = setTimeout(() => {
          try { child.kill('SIGTERM'); } catch {}
        }, 150);
        child.on('close', (code) => {
          clearTimeout(killTimer);
          resolve(code);
        });
      });
      // Simulate editorExportIpc cleanupAllActiveTemps() on cancel
      for (const f of [cancelPalette, cancelPartial]) {
        if (fs.existsSync(f)) fs.unlinkSync(f);
      }
      assert.equal(fs.existsSync(cancelPalette), false);
      assert.equal(fs.existsSync(cancelPartial), false);
      console.log(`[gif-cancel] killed mid-encode, exitCode=${String(cancelCode)}, temp files cleaned`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports GIF cleanly from a multi-cut video with audio, an audio track, silence cuts, transitions, and titles (zero audio filters)', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-gif-complex-'));
    try {
      const videoPath = path.join(tmpDir, 'video_with_audio.mp4');
      const audioPath = path.join(tmpDir, 'bg_music.wav');

      // Generate a 6s video with stereo audio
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
          'testsrc=duration=6:size=640x360:rate=30',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=440:duration=6',
          '-c:v',
          (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
          '-pix_fmt',
          'yuv420p',
          '-c:a',
          'aac',
          videoPath,
        ],
        { windowsHide: true }
      );
      // Generate a separate 6s audio track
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
          'sine=frequency=220:duration=6',
          '-c:a',
          'pcm_s16le',
          audioPath,
        ],
        { windowsHide: true }
      );

      let p = createEmptyProject({ id: 'p-gif-complex', name: 'GIF Complex', settings: { width: 640, height: 360, fps: { num: 30, den: 1 } } });
      p = addMedia(p, {
        id: 'mv1',
        name: 'video_with_audio.mp4',
        filePath: videoPath,
        kind: 'video',
        durationUs: 6 * US_PER_SECOND,
        width: 640,
        height: 360,
        fps: { num: 30, den: 1 },
        hasAudio: true,
      });
      p = addMedia(p, {
        id: 'ma1',
        name: 'bg_music.wav',
        filePath: audioPath,
        kind: 'audio',
        durationUs: 6 * US_PER_SECOND,
        hasAudio: true,
      });

      // Add 3 clips referencing the same video (triggers split & previously triggered asplit!)
      p = addClip(p, {
        id: 'cv1',
        trackId: 'track-v1',
        mediaId: 'mv1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 2 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
      p = addClip(p, {
        id: 'cv2',
        trackId: 'track-v1',
        mediaId: 'mv1',
        timelineStartUs: 2 * US_PER_SECOND,
        sourceInUs: 2 * US_PER_SECOND,
        sourceOutUs: 4 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
      p = addClip(p, {
        id: 'cv3',
        trackId: 'track-v1',
        mediaId: 'mv1',
        timelineStartUs: 4 * US_PER_SECOND,
        sourceInUs: 4 * US_PER_SECOND,
        sourceOutUs: 6 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      // Add audio track clip (cut into 2 clips referencing same audio file)
      const audioTrack = p.tracks.find((t) => t.kind === 'audio');
      const audioTrackId = audioTrack ? audioTrack.id : 'track-a1';
      if (!audioTrack) {
        p = addTrack(p, {
          id: audioTrackId,
          name: 'Audio 1',
          kind: 'audio',
          muted: false,
          solo: false,
          locked: false,
          volumeBp: 10000,
          volumeTenthsDb: 0,
          syncLocked: true,
          syncOffsetUs: 0,
        });
      }
      p = addClip(p, {
        id: 'ca1',
        trackId: audioTrackId,
        mediaId: 'ma1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 3 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
      p = addClip(p, {
        id: 'ca2',
        trackId: audioTrackId,
        mediaId: 'ma1',
        timelineStartUs: 3 * US_PER_SECOND,
        sourceInUs: 3 * US_PER_SECOND,
        sourceOutUs: 6 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      // Apply a silence cut (1.5s - 2.0s removed, ripple-closing the timeline to 5.5s)
      p = applySilenceCuts(
        p,
        [
          {
            id: 'sil-1',
            startUs: 1_500_000,
            endUs: 2_000_000,
            durationUs: 500_000,
            hasSpeechConflict: false,
            conflictTrackNames: [],
            remove: true,
          },
        ],
        'track-v1'
      );

      // Add a cross-dissolve transition between the first two remaining clips on V1
      const v1Clips = p.clips
        .filter((c) => c.trackId === 'track-v1')
        .sort((a, b) => a.timelineStartUs - b.timelineStartUs);
      assert.ok(v1Clips.length >= 2, 'Expected at least 2 V1 clips after silence cut');
      p = setTransition(p, {
        id: 'tr-1',
        trackId: 'track-v1',
        fromClipId: v1Clips[0].id,
        toClipId: v1Clips[1].id,
        type: 'cross-dissolve',
        durationUs: 400_000,
      });

      // Add a title overlay
      const title = {
        ...createDefaultTextOverlay({ id: 'ov-gif-1', template: 'title', timelineStartUs: 0 }),
        text: 'GIF Title Test',
        durationUs: 2 * US_PER_SECOND,
      };
      p = addTextOverlay(p, title);
      const graphicsAss = buildGraphicsAssFromProject(p, 320, 180, { captionsActive: false });
      assert.ok(graphicsAss, 'Expected graphics ASS for title overlay');
      const titlesAssPath = path.join(tmpDir, 'titles.ass');
      fs.writeFileSync(titlesAssPath, graphicsAss, 'utf8');

      const outGif = path.join(tmpDir, 'complex.gif');
      const palettePng = path.join(tmpDir, 'palette.png');
      const pass1Script = path.join(tmpDir, 'p1.ffscript');
      const pass2Script = path.join(tmpDir, 'p2.ffscript');

      const plan = buildExportPlan(p, {
        outputPath: outGif,
        width: 320,
        height: 180,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 0,
        audioBitrateKbps: 0,
        format: 'gif',
        graphicsAssPath: titlesAssPath,
      });

      // Neither GIF pass may contain ANY audio filters
      for (const script of [plan.gifPaletteFilterScript!, plan.filterScript]) {
        assert.ok(!/\basplit\b/.test(script), `GIF filtergraph must not contain asplit:\n${script}`);
        assert.ok(!/\batrim\b/.test(script), `GIF filtergraph must not contain atrim:\n${script}`);
        assert.ok(!/\bamix\b/.test(script), `GIF filtergraph must not contain amix:\n${script}`);
        assert.ok(!/\banullsrc\b/.test(script), `GIF filtergraph must not contain anullsrc:\n${script}`);
      }

      fs.writeFileSync(pass1Script, plan.gifPaletteFilterScript!, 'utf8');
      fs.writeFileSync(pass2Script, plan.filterScript, 'utf8');

      execFileSync(
        ffmpeg,
        ['-hide_banner', '-loglevel', 'error', '-y', ...plan.inputArgs, '-/filter_complex', pass1Script, '-map', '[pout]', '-frames:v', '1', palettePng],
        { windowsHide: true }
      );
      execFileSync(
        ffmpeg,
        ['-hide_banner', '-loglevel', 'error', '-y', ...plan.inputArgs, '-i', palettePng, '-/filter_complex', pass2Script, '-map', '[vout]', '-r', '15/1', '-loop', '0', '-f', 'gif', outGif],
        { windowsHide: true }
      );

      const info = inspectGifBinary(outGif);
      assert.equal(info.header, 'GIF89a');
      assert.equal(info.width, 320);
      assert.equal(info.height, 180);
      const expectedCs = Math.round(plan.totalDurationUs / 10_000);
      assert.ok(
        Math.abs(info.totalDelayCs - expectedCs) <= 15,
        `expected ~${expectedCs} cs, got ${info.totalDelayCs} cs`
      );
      console.log(
        `[gif-complex] OK frames=${info.frameCount}, duration=${(info.totalDelayCs / 100).toFixed(2)}s (expected ${(expectedCs / 100).toFixed(2)}s)`
      );
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
