import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { createEmptyProject } from '../../shared/editor/schema';
import { addClip, addMedia, setTrackNoiseReduction, setTrackVolumeBp } from '../../shared/editor/operations';
import { buildExportPlan } from '../../shared/editor/exportGraph';
import { computeWaveformPeaks } from '../../shared/editor/media';
import {
  computeTrackAndMasterLevels,
  NR_DELAY_US,
  samplePeakAtTimeUs,
} from '../../shared/editor/audio';
import { generateNoiseReductionCache } from '../electron/audioCacheHelpers';
import {
  decodeMediaProtocolUrl,
  encodeMediaProtocolUrl,
  getMediaMimeType,
  parseByteRangeHeader,
} from '../electron/mediaProtocolHelpers';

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

function measureWavBeepOnsetMs(ffmpegPath: string, filePath: string, searchFromSec = 0): number {
  const sr = 48000;
  const args = ['-v', 'error'];
  if (searchFromSec > 0) args.push('-ss', String(searchFromSec));
  args.push('-t', '2', '-i', filePath, '-vn', '-ac', '1', '-ar', String(sr), '-f', 's16le', 'pipe:1');
  const pcm = execFileSync(ffmpegPath, args);
  for (let i = 0; i + 2 <= pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) > 2000) {
      return searchFromSec * 1000 + (i / 2 / sr) * 1000;
    }
  }
  throw new Error(`No beep found in ${filePath} from ${searchFromSec}s`);
}

function getAudioDurationSec(ffmpegPath: string, filePath: string): number {
  const pcm = execFileSync(ffmpegPath, ['-v', 'error', '-i', filePath, '-vn', '-ac', '1', '-ar', '48000', '-f', 's16le', 'pipe:1']);
  return pcm.length / 2 / 48000;
}

describe('Batch 8 Fix 1: Streaming mystudio-media:// protocol & 0..200% GainNode', () => {
  it('encodes/decodes URLs and parses HTTP Range requests cleanly for seeking', () => {
    const filePath = 'C:\\Users\\vikas\\Videos\\My Recording #1.mp4';
    const url = encodeMediaProtocolUrl(filePath);
    assert.ok(url.startsWith('mystudio-media://local?path='));
    assert.equal(decodeMediaProtocolUrl(url), filePath);
    assert.equal(getMediaMimeType(filePath), 'video/mp4');
    assert.equal(getMediaMimeType('cache.nr.wav'), 'audio/wav');

    assert.deepEqual(parseByteRangeHeader(null, 1000), {
      status: 200,
      start: 0,
      end: 999,
      contentLength: 1000,
    });
    assert.deepEqual(parseByteRangeHeader('bytes=100-199', 1000), {
      status: 206,
      start: 100,
      end: 199,
      contentLength: 100,
    });
    assert.deepEqual(parseByteRangeHeader('bytes=500-', 1000), {
      status: 206,
      start: 500,
      end: 999,
      contentLength: 500,
    });
    assert.deepEqual(parseByteRangeHeader('bytes=-100', 1000), {
      status: 206,
      start: 900,
      end: 999,
      contentLength: 100,
    });
    assert.equal(parseByteRangeHeader('bytes=2000-3000', 1000).status, 416);

    const previewPath = path.resolve(process.cwd(), 'renderer/src/editor/EditorPreview.tsx');
    const altPath = path.resolve(__dirname, '../../../../renderer/src/editor/EditorPreview.tsx');
    const src = fs.readFileSync(fs.existsSync(previewPath) ? previewPath : altPath, 'utf8');
    assert.ok(src.includes('GainNode') && src.includes('mystudio-media://'));
  });
});

describe('Batch 8 Fix 2: Unnormalized >= 20 peaks/sec track & master meters', () => {
  it('generates unnormalized >= 20 peaks/sec on a 30-min file and reflects >100% volume & clipping', () => {
    const thirtyMinSamples = new Int16Array(1800 * 20);
    thirtyMinSamples.fill(16384); // exact 50% full-scale amplitude
    const peaks = computeWaveformPeaks(thirtyMinSamples, 1800 * 20);
    assert.ok(peaks.length >= 1800 * 20, `Expected >= 36000 peaks, got ${peaks.length}`);
    assert.equal(peaks[0], 50); // NOT normalized up to 100!
    assert.equal(samplePeakAtTimeUs(peaks, 1_800_000_000, 900_000_000), 50);

    let p = createEmptyProject({ id: 'p-meter', name: 'Meter' });
    p = addMedia(p, { id: 'm1', name: 'a.wav', filePath: 'C:\\a.wav', kind: 'audio', durationUs: 4_000_000, hasAudio: true });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-a1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 4_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    // Boost track volume to 200% (20000 bp) on a 70% raw peak -> 140% (clipping!)
    p = setTrackVolumeBp(p, 'track-a1', 20000);
    const durations = new Map([['m1', 4_000_000]]);
    const levels = computeTrackAndMasterLevels(
      p.tracks,
      p.clips,
      durations,
      { m1: [0, 70, 20, 0] },
      1_500_000
    );
    assert.equal(levels.trackLevelsPct['track-a1'], 140);
    assert.equal(levels.masterLevelPct, 140);
    assert.equal(levels.clipping, true);
  });
});

describe('Batch 8 Fix 3: Exact afftdn delay compensation preserving clip length', () => {
  it('compensates afftdn delay (<= 10 ms) on cache, trimmed clip, and start/end of a 30-min file', async () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled FFmpeg required');
    assert.equal(NR_DELAY_US, 28083);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-nr-fix-'));
    try {
      // 1) Short 3s source with beep at 1.0s
      const srcPath = path.join(dir, 'src.wav');
      const cacheDir = path.join(dir, 'cache');
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.2:sample_rate=48000',
        '-af',
        'volume=0.8,adelay=1000:all=1,apad=pad_dur=3,atrim=0:3',
        srcPath,
      ]);

      const nr = await generateNoiseReductionCache({
        ffmpegPath,
        inputPath: srcPath,
        cacheDir,
        durationUs: 3_000_000,
      });
      assert.equal(nr.ok, true, nr.error);
      const srcOnset = measureWavBeepOnsetMs(ffmpegPath, srcPath);
      const nrOnset = measureWavBeepOnsetMs(ffmpegPath, nr.cachePath!);
      const cacheDiffMs = Math.abs(nrOnset - srcOnset);
      const nrDur = getAudioDurationSec(ffmpegPath, nr.cachePath!);
      console.log(`[NR Cache Compensated] src=${srcOnset.toFixed(2)}ms nr=${nrOnset.toFixed(2)}ms diff=${cacheDiffMs.toFixed(2)}ms dur=${nrDur.toFixed(4)}s`);
      assert.ok(cacheDiffMs <= 10, `Expected cache delay <= 10 ms, got ${cacheDiffMs.toFixed(2)} ms`);
      assert.ok(Math.abs(nrDur - 3.0) <= 0.01, `Expected exact 3.0s cache duration, got ${nrDur}s`);

      // 2) Trimmed clip export (0.5s..2.5s = exact 2.0s clip length, beep expected at 0.5s)
      const trimOutPath = path.join(dir, 'trimmed_nr.mkv');
      let pTrim = createEmptyProject({ id: 'p-trim', name: 'Trim NR' });
      pTrim = addMedia(pTrim, { id: 'm1', name: 'src.wav', filePath: srcPath, kind: 'audio', durationUs: 3_000_000, hasAudio: true });
      pTrim = addClip(pTrim, {
        id: 'c1',
        trackId: 'track-a1',
        mediaId: 'm1',
        timelineStartUs: 0,
        sourceInUs: 500_000,
        sourceOutUs: 2_500_000,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
      pTrim = setTrackNoiseReduction(pTrim, 'track-a1', true);
      const trimPlan = buildExportPlan(pTrim, {
        outputPath: trimOutPath,
        width: 320,
        height: 180,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 500,
        audioBitrateKbps: 128,
      });
      const trimScript = path.join(dir, 'trim_filter.txt');
      fs.writeFileSync(trimScript, trimPlan.filterScript, 'utf8');
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        ...trimPlan.inputArgs,
        '-/filter_complex',
        trimScript,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-c:a',
        'pcm_s16le',
        trimOutPath,
      ]);
      const trimBeepMs = measureWavBeepOnsetMs(ffmpegPath, trimOutPath);
      const trimDur = getAudioDurationSec(ffmpegPath, trimOutPath);
      console.log(`[NR Trimmed Clip] beep=${trimBeepMs.toFixed(2)}ms (expected ~500ms) dur=${trimDur.toFixed(4)}s (expected 2.0000s)`);
      assert.ok(Math.abs(trimBeepMs - 500) <= 10, `Expected trimmed beep ~500ms, got ${trimBeepMs.toFixed(2)}ms`);
      assert.ok(Math.abs(trimDur - 2.0) <= 0.01, `Expected exact 2.0s trimmed clip duration, got ${trimDur}s`);

      // 3) 30-minute (1800s) file: check beep near START (1s) and END (1791s)
      const longSrc = path.join(dir, 'long30m.flac');
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.2:sample_rate=48000',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.2:sample_rate=48000',
        '-filter_complex',
        '[0:a]volume=0.8,adelay=1000:all=1,apad=pad_dur=1800,atrim=0:1800[a0];[1:a]volume=0.8,adelay=1791000:all=1,apad=pad_dur=1800,atrim=0:1800[a1];[a0][a1]amix=inputs=2:normalize=0[a]',
        '-map',
        '[a]',
        '-c:a',
        'flac',
        longSrc,
      ]);
      const longNr = await generateNoiseReductionCache({
        ffmpegPath,
        inputPath: longSrc,
        cacheDir,
        durationUs: 1_800_000_000,
      });
      assert.equal(longNr.ok, true, longNr.error);

      const startSrc = measureWavBeepOnsetMs(ffmpegPath, longSrc, 0.5);
      const startNr = measureWavBeepOnsetMs(ffmpegPath, longNr.cachePath!, 0.5);
      const endSrc = measureWavBeepOnsetMs(ffmpegPath, longSrc, 1790.5);
      const endNr = measureWavBeepOnsetMs(ffmpegPath, longNr.cachePath!, 1790.5);
      const startDiff = Math.abs(startNr - startSrc);
      const endDiff = Math.abs(endNr - endSrc);
      console.log(
        `[NR 30-Min] start diff=${startDiff.toFixed(2)}ms (src=${startSrc.toFixed(2)} nr=${startNr.toFixed(2)}) | end diff=${endDiff.toFixed(2)}ms (src=${endSrc.toFixed(2)} nr=${endNr.toFixed(2)})`
      );
      assert.ok(startDiff <= 10, `Expected 30-min start diff <= 10 ms, got ${startDiff.toFixed(2)} ms`);
      assert.ok(endDiff <= 10, `Expected 30-min end diff <= 10 ms, got ${endDiff.toFixed(2)} ms`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
