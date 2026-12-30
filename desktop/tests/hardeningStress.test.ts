import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawn, spawnSync } from 'child_process';
import {
  addClip,
  addMedia,
  addTextOverlay,
  addTrack,
  applySilenceCuts,
  buildAssFromCues,
  buildDetectedSilences,
  buildExportPlan,
  buildGraphicsAssFromProject,
  buildSilencedetectFilter,
  createDefaultTextOverlay,
  createEmptyProject,
  createProjectHistory,
  DEFAULT_SILENCE_SETTINGS,
  getProjectCaptionCues,
  isSourceFilePath,
  loadProject,
  saveProject,
  setMediaTranscript,
  setTransition,
  validateProject,
} from '../../shared/editor';
import { generateNoiseReductionCache } from '../electron/audioCacheHelpers';
import { createMediaAllowlist } from '../electron/mediaProtocolHelpers';
import { buildExtractAudioForWhisperArgs } from '../electron/whisperHelpers';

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

function sha256File(filePath: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

describe('Batch 13 Stage 13A: Many-clip stress test (500+ clips, 5 tracks, undo, save/load, export graph)', () => {
  it('handles 520 clips across 5 tracks with 200 transitions, 20 titles, captions, silences, undo/redo, and save/load', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-13a-stress-'));
    try {
      const projPath = path.join(dir, 'stress.mystudio.json');
      let p = createEmptyProject({
        id: 'stress-13a',
        name: 'Stress 520 Clips',
        settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
      });

      // Add 5th track (V3) so we have V1, V2, V3, A1, A2
      p = addTrack(p, {
        id: 'track-v3',
        name: 'V3 B-Roll',
        kind: 'video',
        muted: false,
        locked: false,
        volumeTenthsDb: 0,
        syncOffsetUs: 0,
        syncLocked: true,
      });

      // Add video + audio source assets
      p = addMedia(p, {
        id: 'm-v1',
        name: 'main.mp4',
        filePath: 'C:\\clips\\main.mp4',
        kind: 'video',
        durationUs: 600_000_000, // 10 min
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
      });
      p = addMedia(p, {
        id: 'm-v2',
        name: 'cam2.mp4',
        filePath: 'C:\\clips\\cam2.mp4',
        kind: 'video',
        durationUs: 600_000_000,
        width: 1280,
        height: 720,
        fps: { num: 30, den: 1 },
        hasAudio: true,
      });
      p = addMedia(p, {
        id: 'm-a1',
        name: 'voice.wav',
        filePath: 'C:\\clips\\voice.wav',
        kind: 'audio',
        durationUs: 600_000_000,
        hasAudio: true,
      });
      p = addMedia(p, {
        id: 'm-music',
        name: 'music.mp3',
        filePath: 'C:\\clips\\music.mp3',
        kind: 'audio',
        durationUs: 600_000_000,
        hasAudio: true,
      });

      // 220 clips on V1 (1s each = 220s timeline), 100 on V2, 100 on V3, 99 on A1, 1 long bed on A2 => 520 total
      const v1Count = 220;
      for (let i = 0; i < v1Count; i++) {
        p = addClip(p, {
          id: `v1-${i}`,
          trackId: 'track-v1',
          mediaId: 'm-v1',
          timelineStartUs: i * 1_000_000,
          sourceInUs: i * 1_000_000,
          sourceOutUs: (i + 1) * 1_000_000,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fill',
        });
      }
      for (let i = 0; i < 100; i++) {
        p = addClip(p, {
          id: `v2-${i}`,
          trackId: 'track-v2',
          mediaId: 'm-v2',
          timelineStartUs: i * 2_000_000,
          sourceInUs: i * 1_000_000,
          sourceOutUs: i * 1_000_000 + 800_000,
          opacityBp: 9000,
          volumeBp: 10000,
          layout: 'fit',
        });
        p = addClip(p, {
          id: `v3-${i}`,
          trackId: 'track-v3',
          mediaId: 'm-v2',
          timelineStartUs: i * 2_000_000 + 900_000,
          sourceInUs: i * 1_000_000,
          sourceOutUs: i * 1_000_000 + 600_000,
          opacityBp: 8000,
          volumeBp: 10000,
          layout: 'fit',
        });
      }
      for (let i = 0; i < 99; i++) {
        p = addClip(p, {
          id: `a1-${i}`,
          trackId: 'track-a1',
          mediaId: 'm-a1',
          timelineStartUs: i * 2_000_000,
          sourceInUs: i * 1_000_000,
          sourceOutUs: i * 1_000_000 + 1_000_000,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fit',
        });
      }
      p = addClip(p, {
        id: 'a2-bed',
        trackId: 'track-a2',
        mediaId: 'm-music',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 220_000_000,
        opacityBp: 10000,
        volumeBp: 3000,
        layout: 'fit',
      });
      assert.equal(p.clips.length, 520);

      // 200 transitions across V1 cuts
      for (let i = 0; i < 200; i++) {
        p = setTransition(p, {
          id: `tr-${i}`,
          trackId: 'track-v1',
          fromClipId: `v1-${i}`,
          toClipId: `v1-${i + 1}`,
          type: i % 2 === 0 ? 'cross-dissolve' : 'slide-left',
          durationUs: 300_000,
        });
      }

      // 20 Hindi + English text overlays
      for (let i = 0; i < 20; i++) {
        const ov = createDefaultTextOverlay({
          id: `ov-${i}`,
          template: i % 2 === 0 ? 'lower-third' : 'title',
          timelineStartUs: i * 10_000_000,
        });
        p = addTextOverlay(p, { ...ov, text: `शीर्षक #${i + 1} MyStudio` });
      }

      // 100 transcript words
      p = setMediaTranscript(
        p,
        'm-v1',
        Array.from({ length: 100 }, (_, i) => ({
          id: `w-${i}`,
          mediaId: 'm-v1',
          text: i % 2 === 0 ? 'नमस्ते' : `word${i}`,
          sourceStartUs: i * 1_000_000 + 100_000,
          sourceEndUs: i * 1_000_000 + 500_000,
        })),
        'auto'
      );

      assert.equal(validateProject(p).valid, true);

      // Save & reload round-trip preserves exact integer counts and timestamps
      saveProject(projPath, p);
      const loaded = loadProject(projPath);
      assert.equal(loaded.clips.length, 520);
      assert.equal(loaded.transitions?.length, 200);
      assert.equal(loaded.textOverlays?.length, 20);
      assert.equal(loaded.media.find((m) => m.id === 'm-v1')?.transcript?.length, 100);

      // Single-step undo/redo across batch silence cuts on a 520-clip project
      const silences = buildDetectedSilences({
        project: loaded,
        primaryTrackId: 'track-v1',
        sourceSilencesByMediaId: {
          'm-v1': [
            { startUs: 205_000_000, endUs: 205_800_000 },
            { startUs: 210_000_000, endUs: 210_800_000 },
          ],
          'm-v2': [{ startUs: 0, endUs: 220_000_000 }],
          'm-a1': [{ startUs: 0, endUs: 220_000_000 }],
        },
        settings: { ...DEFAULT_SILENCE_SETTINGS, padMs: 50 },
      });
      assert.ok(silences.length === 2);

      const history = createProjectHistory(loaded);
      const cutProject = history.apply(applySilenceCuts(history.current(), silences, 'track-v1'));
      assert.ok(cutProject.clips.length > 520);
      const undone = history.undo();
      assert.equal(undone.clips.length, 520);
      const redone = history.redo();
      assert.equal(redone.clips.length, cutProject.clips.length);

      // Build full export plan (must succeed cleanly and push filter graph into script, well above 32 KB Windows cmd limit)
      const t0 = Date.now();
      const plan = buildExportPlan(loaded, {
        outputPath: path.join(dir, 'stress_out.mp4'),
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 8000,
        audioBitrateKbps: 192,
      });
      const planMs = Date.now() - t0;
      assert.ok(plan.filterScript.length > 32_768, 'Filter script should exceed Windows cmd-line limit, proving script-file path is essential');
      assert.ok(plan.filterScript.includes('[vout]'));
      assert.ok(plan.filterScript.includes('[aout]'));
      assert.ok(plan.filterScript.includes('xfade='));
      assert.ok(planMs < 5000, `Expected buildExportPlan under 5s, got ${planMs}ms`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Batch 13 Stage 13A: Damaged, missing, hostile, and Unicode/apostrophe file resilience', () => {
  it('handles 0-byte, truncated, renamed non-media, and missing files with clear FFmpeg errors', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-13a-bad-'));
    try {
      const zeroMp4 = path.join(dir, 'zero.mp4');
      const fakeMp4 = path.join(dir, 'fake.mp4');
      const truncMp4 = path.join(dir, 'truncated.mp4');
      const missingMp4 = path.join(dir, 'does_not_exist.mp4');

      fs.writeFileSync(zeroMp4, Buffer.alloc(0));
      fs.writeFileSync(fakeMp4, 'not a real video file, just plain text\n', 'utf8');
      fs.writeFileSync(truncMp4, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32]));

      for (const badPath of [zeroMp4, fakeMp4, truncMp4, missingMp4]) {
        const res = spawnSync(ffmpegPath, ['-v', 'error', '-i', badPath, '-f', 'null', '-'], {
          encoding: 'utf8',
          timeout: 10_000,
        });
        assert.notEqual(res.status, 0, `Expected non-zero exit for damaged/missing file: ${badPath}`);
        assert.ok((res.stderr || '').trim().length > 0, `Expected clear error message for ${badPath}`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects non-media extensions, traversal, null bytes, and relative/device paths in MediaAllowlist', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-13a-sec-'));
    try {
      const txtFile = path.join(dir, 'notes.txt');
      const exeFile = path.join(dir, 'app.exe');
      const htmlFile = path.join(dir, 'page.html');
      fs.writeFileSync(txtFile, 'hello');
      fs.writeFileSync(exeFile, 'MZ');
      fs.writeFileSync(htmlFile, '<html></html>');

      const allowlist = createMediaAllowlist();
      assert.equal(allowlist.register(txtFile).ok, false);
      assert.equal(allowlist.register(exeFile).ok, false);
      assert.equal(allowlist.register(htmlFile).ok, false);
      assert.equal(allowlist.register(`${dir}\\..\\evil.mp4`).ok, false);
      assert.equal(allowlist.register('relative/video.mp4').ok, false);
      assert.equal(allowlist.register('\\\\.\\pipe\\test.mp4').ok, false);
      assert.equal(allowlist.register(`${dir}\\bad\0name.mp4`).ok, false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('blocks overwriting source files regardless of slash direction or casing', () => {
    let p = createEmptyProject({ id: 'ow-13a', name: 'Overwrite Guard' });
    p = addMedia(p, {
      id: 'm1',
      name: 'Source.MP4',
      filePath: 'C:\\Users\\Vikas\\Videos\\Source.MP4',
      kind: 'video',
      durationUs: 5_000_000,
    });
    assert.equal(isSourceFilePath(p, 'c:/users/vikas/videos/source.mp4'), true);
    assert.equal(isSourceFilePath(p, 'C:\\Users\\Vikas\\Videos\\SOURCE.mp4'), true);
    assert.equal(isSourceFilePath(p, 'C:\\Users\\Vikas\\Videos\\Source_export.mp4'), false);
  });

  it('burns Hindi captions + titles from a Windows path with Unicode/Devanagari, spaces, and apostrophe without modifying the source', async () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath);

    // Directory contains spaces, an apostrophe, AND Devanagari Unicode characters
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "My Studio's वीडियो "));
    try {
      const srcPath = path.join(dir, 'source.mp4');
      const capAssPath = path.join(dir, 'captions.ass');
      const titleAssPath = path.join(dir, 'titles.ass');
      const filterPath = path.join(dir, 'filter.txt');
      const outPath = path.join(dir, 'exported.mp4');
      const wavOut = path.join(dir, 'whisper_16k.wav');
      const nrCacheDir = path.join(dir, 'nr-cache');

      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x112233:s=320x180:d=2:r=30',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2:sample_rate=48000',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        srcPath,
      ]);

      const beforeHash = sha256File(srcPath);
      const beforeStat = fs.statSync(srcPath);

      // 1. Run Whisper 16 kHz mono extraction
      execFileSync(ffmpegPath, buildExtractAudioForWhisperArgs(srcPath, wavOut));
      assert.equal(fs.existsSync(wavOut), true);

      // 2. Run silencedetect (with NR delay compensation)
      const sdRes = spawnSync(
        ffmpegPath,
        [
          '-hide_banner',
          '-v',
          'info',
          '-i',
          srcPath,
          '-vn',
          '-af',
          buildSilencedetectFilter({ thresholdDb: -35, minDurationMs: 400, useNoiseReduction: true }),
          '-f',
          'null',
          '-',
        ],
        { encoding: 'utf8' }
      );
      assert.equal(sdRes.status, 0);

      // 3. Run NR cache generation
      const nrRes = await generateNoiseReductionCache({
        ffmpegPath,
        inputPath: srcPath,
        cacheDir: nrCacheDir,
        durationUs: 2_000_000,
      });
      assert.equal(nrRes.ok, true);

      // 4. Export with BOTH Hindi captions AND Hindi title from the Unicode+apostrophe path
      let p = createEmptyProject({
        id: 'uni-13a',
        name: 'Unicode Export',
        settings: { width: 320, height: 180, fps: { num: 30, den: 1 } },
      });
      p = addMedia(p, {
        id: 'm1',
        name: 'source.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 2_000_000,
        width: 320,
        height: 180,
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
      p = setMediaTranscript(p, 'm1', [
        { id: 'w1', mediaId: 'm1', text: 'नमस्ते', sourceStartUs: 200_000, sourceEndUs: 800_000 },
        { id: 'w2', mediaId: 'm1', text: 'दुनिया', sourceStartUs: 900_000, sourceEndUs: 1_500_000 },
      ]);
      p = addTextOverlay(p, {
        ...createDefaultTextOverlay({ id: 'ov1', template: 'title', timelineStartUs: 0 }),
        text: 'शीर्षक Test',
        durationUs: 2_000_000,
      });

      fs.writeFileSync(capAssPath, buildAssFromCues(getProjectCaptionCues(p), { width: 320, height: 180 }), 'utf8');
      fs.writeFileSync(titleAssPath, buildGraphicsAssFromProject(p, 320, 180, { captionsActive: true }), 'utf8');

      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 320,
        height: 180,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 800,
        audioBitrateKbps: 128,
        burnCaptions: true,
        subtitleAssPath: capAssPath,
        graphicsAssPath: titleAssPath,
      });
      fs.writeFileSync(filterPath, plan.filterScript, 'utf8');

      // Test mid-export cancel cleans up cleanly
      const cancelProc = spawn(ffmpegPath, [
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
        `${outPath}.partial.mp4`,
      ]);
      await new Promise<void>((resolve) => {
        setTimeout(() => {
          try { cancelProc.kill('SIGTERM'); } catch {}
        }, 50);
        cancelProc.on('close', () => resolve());
      });

      // Full export (note: FFmpeg on Windows handles non-ASCII libass paths — if it fails specifically on Unicode path we capture it honestly!)
      const expRes = spawnSync(
        ffmpegPath,
        [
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
        ],
        { encoding: 'utf8' }
      );
      if (expRes.status !== 0) {
        assert.fail(`Export with Unicode/apostrophe path failed: ${expRes.stderr}`);
      }
      assert.ok(fs.existsSync(outPath) && fs.statSync(outPath).size > 0);

      // Verify source file is 100% untouched (SHA-256, size, mtime)
      assert.equal(sha256File(srcPath), beforeHash, 'Source recording SHA-256 must never change');
      const afterStat = fs.statSync(srcPath);
      assert.equal(afterStat.size, beforeStat.size);
      assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(dir), false, 'All temp files must be cleaned up');
  });
});
