import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  bpToDbTenths,
  bpToLinearGain,
  computeClipFadeGain,
  computeEffectiveClipGain,
  dbTenthsToBp,
  getTrackVolumeBp,
  isTrackAudible,
  NOISE_REDUCTION_FILTER,
  VOLUME_BP_UNITY,
} from '../../shared/editor/audio';
import { createEmptyProject, validateProject } from '../../shared/editor/schema';
import {
  addClip,
  addMedia,
  setClipFades,
  setClipVolumeBp,
  setTrackMuted,
  setTrackNoiseReduction,
  setTrackSolo,
  setTrackVolumeBp,
  splitClip,
  trimClip,
} from '../../shared/editor/operations';
import { createProjectHistory } from '../../shared/editor/history';
import { buildExportPlan } from '../../shared/editor/exportGraph';
import {
  buildNoiseReductionFfmpegArgs,
  generateNoiseReductionCache,
  NR_FFMPEG_FILTER,
} from '../electron/audioCacheHelpers';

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

function measureFlashOnsetMs(ffmpegPath: string, filePath: string): number {
  const raw = execFileSync(ffmpegPath, [
    '-v',
    'error',
    '-i',
    filePath,
    '-vf',
    'scale=16:16,format=gray',
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
  const frameSize = 16 * 16;
  const fps = 30;
  for (let f = 0; f + frameSize <= raw.length; f += frameSize) {
    let sum = 0;
    for (let i = 0; i < frameSize; i++) sum += raw[f + i];
    const avg = sum / frameSize;
    if (avg > 120) {
      return Math.round(((f / frameSize) / fps) * 1000);
    }
  }
  throw new Error(`No flash detected in ${filePath}`);
}

function measureBeepOnsetMs(ffmpegPath: string, filePath: string): number {
  const sr = 48000;
  const pcm = execFileSync(ffmpegPath, [
    '-v',
    'error',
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
  const threshold = 2000;
  for (let i = 0; i + 2 <= pcm.length; i += 2) {
    if (Math.abs(pcm.readInt16LE(i)) > threshold) {
      return Math.round(((i / 2) / sr) * 1000);
    }
  }
  throw new Error(`No beep detected in ${filePath}`);
}

function measureSegmentRms(ffmpegPath: string, filePath: string, startSec: number, durSec: number): number {
  const pcm = execFileSync(ffmpegPath, [
    '-v',
    'error',
    '-ss',
    String(startSec),
    '-t',
    String(durSec),
    '-i',
    filePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    '48000',
    '-f',
    's16le',
    'pipe:1',
  ]);
  const n = Math.floor(pcm.length / 2);
  if (n === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const s = pcm.readInt16LE(i * 2);
    sumSq += s * s;
  }
  return Math.sqrt(sumSq / n);
}

describe('Batch 8 audio helpers, schema & operations', () => {
  it('uses unified integer basis-point volume and loads older v1 files without new audio fields', () => {
    assert.equal(NOISE_REDUCTION_FILTER, 'highpass=f=80,afftdn=nf=-25');
    assert.equal(NR_FFMPEG_FILTER, NOISE_REDUCTION_FILTER);
    assert.equal(dbTenthsToBp(0), VOLUME_BP_UNITY);
    assert.equal(bpToDbTenths(VOLUME_BP_UNITY), 0);
    assert.equal(bpToLinearGain(5000), 0.5);

    const legacy = createEmptyProject({ id: 'p-old', name: 'Old Project' });
    assert.equal(validateProject(legacy).valid, true);
    assert.equal(getTrackVolumeBp(legacy.tracks[0]), VOLUME_BP_UNITY);
  });

  it('applies mute and solo across ALL tracks including video track audio', () => {
    let p = createEmptyProject({ id: 'p-solo', name: 'Solo Test' });
    const v1 = p.tracks.find((t) => t.id === 'track-v1')!;
    const a1 = p.tracks.find((t) => t.id === 'track-a1')!;
    assert.equal(isTrackAudible(p.tracks, v1), true);
    assert.equal(isTrackAudible(p.tracks, a1), true);

    // Soloing V1 must silence A1
    p = setTrackSolo(p, 'track-v1', true);
    assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-v1')!), true);
    assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-a1')!), false);

    // Soloing A1 instead must silence V1
    p = setTrackSolo(p, 'track-v1', false);
    p = setTrackSolo(p, 'track-a1', true);
    assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-v1')!), false);
    assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-a1')!), true);

    // Mute overrides solo
    p = setTrackMuted(p, 'track-a1', true);
    assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-a1')!), false);
  });

  it('computes stateless fades accurately and preserves/clamps them on trim and split', () => {
    assert.equal(computeClipFadeGain(0, 4_000_000, 1_000_000, 1_000_000), 0);
    assert.equal(computeClipFadeGain(500_000, 4_000_000, 1_000_000, 1_000_000), 0.5);
    assert.equal(computeClipFadeGain(2_000_000, 4_000_000, 1_000_000, 1_000_000), 1);
    assert.equal(computeClipFadeGain(3_500_000, 4_000_000, 1_000_000, 1_000_000), 0.5);
    assert.equal(computeClipFadeGain(4_000_000, 4_000_000, 1_000_000, 1_000_000), 0);

    let p = createEmptyProject({ id: 'p-fade', name: 'Fade Test' });
    p = addMedia(p, {
      id: 'm1',
      name: 'clip.mp4',
      filePath: 'C:\\clip.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      hasAudio: true,
    });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 2_000_000,
      sourceInUs: 0,
      sourceOutUs: 8_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    p = setClipFades(p, 'c1', 2_000_000, 2_000_000);

    const v1 = p.tracks.find((t) => t.id === 'track-v1')!;
    const clip = p.clips[0];
    // Seek directly to midpoint of fade-in -> 0.5
    assert.equal(computeEffectiveClipGain(p.tracks, v1, clip, 3_000_000), 0.5);
    // Split at 6_000_000 (4s into clip) -> left keeps fadeIn=2s, fadeOut=0; right gets fadeIn=0, fadeOut=2s
    const splitP = splitClip(p, 'c1', 6_000_000, 'c1-r');
    assert.equal(splitP.clips[0].fadeInUs, 2_000_000);
    assert.equal(splitP.clips[0].fadeOutUs, 0);
    assert.equal(splitP.clips[1].fadeInUs, 0);
    assert.equal(splitP.clips[1].fadeOutUs, 2_000_000);

    // Trim shorter than fade -> clamped to new duration
    const trimmedP = trimClip(p, 'c1', 0, 1_000_000);
    assert.equal(trimmedP.clips[0].fadeInUs, 1_000_000);
    assert.equal(trimmedP.clips[0].fadeOutUs, 1_000_000);
  });

  it('supports undo/redo for track mute, solo, volume, NR, clip volume, and fades', () => {
    const hist = createProjectHistory(createEmptyProject({ id: 'p-hist', name: 'History' }));
    let p = hist.current();
    p = addMedia(p, { id: 'm1', name: 'a.wav', filePath: 'C:\\a.wav', kind: 'audio', durationUs: 5_000_000, hasAudio: true });
    p = addClip(p, {
      id: 'c1',
      trackId: 'track-a1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    hist.apply(p);
    hist.apply(setTrackVolumeBp(hist.current(), 'track-a1', 5000));
    hist.apply(setTrackSolo(hist.current(), 'track-a1', true));
    hist.apply(setTrackNoiseReduction(hist.current(), 'track-a1', true));
    hist.apply(setClipVolumeBp(hist.current(), 'c1', 8000));
    hist.apply(setClipFades(hist.current(), 'c1', 500_000, 500_000));

    assert.equal(hist.current().tracks.find((t) => t.id === 'track-a1')?.noiseReduction, true);
    assert.equal(hist.current().clips[0].fadeInUs, 500_000);

    hist.undo();
    assert.equal(hist.current().clips[0].fadeInUs, undefined);
    hist.undo();
    assert.equal(hist.current().clips[0].volumeBp, 10000);
    hist.undo();
    assert.equal(hist.current().tracks.find((t) => t.id === 'track-a1')?.noiseReduction, undefined);
  });
});

describe('Batch 8 real FFmpeg noise reduction cache & flash/beep sync', () => {
  it('generates and reuses NR cache WAV without modifying source, and exports NR + fades in sync within 40 ms', async () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg not found');

    const args = buildNoiseReductionFfmpegArgs('in.mp4', 'out.wav');
    assert.ok(args.some((a) => a.includes(NR_FFMPEG_FILTER)));

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b8-'));
    try {
      const srcPath = path.join(dir, 'flash_beep.mp4');
      const cacheDir = path.join(dir, 'nr-cache');
      const outPath = path.join(dir, 'export_nr.mp4');

      // 3-second clip with white flash + 1kHz beep starting at exactly t = 1.0 s
      execFileSync(ffmpegPath, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=black:s=320x180:d=3:r=30',
        '-f',
        'lavfi',
        '-i',
        'color=c=white:s=320x180:d=0.2:r=30',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=1000:duration=0.2:sample_rate=48000',
        '-filter_complex',
        "[0:v][1:v]overlay=enable='between(t,1.0,1.2)'[v];[2:a]volume=0.8,adelay=1000:all=1,apad=pad_dur=3,atrim=0:3[a]",
        '-map',
        '[v]',
        '-map',
        '[a]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-b:v',
        '800k',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        srcPath,
      ]);

      const srcSizeBefore = fs.statSync(srcPath).size;

      // 1) Noise-reduction cache generation + reuse
      const first = await generateNoiseReductionCache({
        ffmpegPath,
        inputPath: srcPath,
        cacheDir,
        durationUs: 3_000_000,
      });
      assert.equal(first.ok, true, first.error);
      assert.equal(first.cached, false);
      assert.ok(first.cachePath && fs.existsSync(first.cachePath));
      assert.equal(fs.statSync(srcPath).size, srcSizeBefore);

      const second = await generateNoiseReductionCache({
        ffmpegPath,
        inputPath: srcPath,
        cacheDir,
        durationUs: 3_000_000,
      });
      assert.equal(second.ok, true);
      assert.equal(second.cached, true);
      assert.equal(second.cachePath, first.cachePath);

      // 2) Export with noise reduction ON + flash/beep sync check (must be <= 40 ms drift change)
      let p = createEmptyProject({ id: 'p-nr', name: 'NR Sync' });
      p = addMedia(p, {
        id: 'm1',
        name: 'flash_beep.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 3_000_000,
        hasAudio: true,
      });
      p = addClip(p, {
        id: 'c1',
        trackId: 'track-v1',
        mediaId: 'm1',
        timelineStartUs: 0,
        sourceInUs: 500_000,
        sourceOutUs: 2_500_000,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
      p = setTrackNoiseReduction(p, 'track-v1', true);

      const plan = buildExportPlan(p, {
        outputPath: outPath,
        width: 320,
        height: 180,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 800,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
      });
      assert.ok(plan.filterScript.includes(NOISE_REDUCTION_FILTER));

      const scriptPath = path.join(dir, 'filter.txt');
      fs.writeFileSync(scriptPath, plan.filterScript, 'utf8');
      execFileSync(ffmpegPath, [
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
        '-b:v',
        '800k',
        '-c:a',
        'aac',
        '-b:a',
        '128k',
        outPath,
      ]);

      const srcFlash = measureFlashOnsetMs(ffmpegPath, srcPath);
      const srcBeep = measureBeepOnsetMs(ffmpegPath, srcPath);
      const expFlash = measureFlashOnsetMs(ffmpegPath, outPath);
      const expBeep = measureBeepOnsetMs(ffmpegPath, outPath);
      const srcDiff = srcBeep - srcFlash;
      const expDiff = expBeep - expFlash;
      const driftChange = Math.abs(expDiff - srcDiff);

      console.log(
        `[NR Sync] source: flash=${srcFlash}ms beep=${srcBeep}ms (diff=${srcDiff}ms) | export: flash=${expFlash}ms beep=${expBeep}ms (diff=${expDiff}ms) | driftChange=${driftChange}ms`
      );
      assert.ok(driftChange <= 40, `NR sync drift changed by ${driftChange} ms (> 40 ms limit)`);

      // 3) Export with fade-in on a continuous tone -> start RMS must be significantly lower than middle RMS
      const tonePath = path.join(dir, 'tone.wav');
      const fadeOutPath = path.join(dir, 'fade_export.mp4');
      execFileSync(ffmpegPath, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=2:sample_rate=48000',
        tonePath,
      ]);
      let pf = createEmptyProject({ id: 'p-f', name: 'Fade Export' });
      pf = addMedia(pf, { id: 'mt', name: 'tone.wav', filePath: tonePath, kind: 'audio', durationUs: 2_000_000, hasAudio: true });
      pf = addClip(pf, {
        id: 'ct',
        trackId: 'track-a1',
        mediaId: 'mt',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 2_000_000,
        opacityBp: 10000,
        volumeBp: 10000,
        fadeInUs: 800_000,
        fadeOutUs: 800_000,
        layout: 'fit',
      });
      const fadePlan = buildExportPlan(pf, {
        outputPath: fadeOutPath,
        width: 320,
        height: 180,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 500,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
      });
      const fadeScript = path.join(dir, 'fade_filter.txt');
      fs.writeFileSync(fadeScript, fadePlan.filterScript, 'utf8');
      execFileSync(ffmpegPath, [
        '-y',
        ...fadePlan.inputArgs,
        '-/filter_complex',
        fadeScript,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-c:a',
        'aac',
        fadeOutPath,
      ]);
      const startRms = measureSegmentRms(ffmpegPath, fadeOutPath, 0.0, 0.2);
      const midRms = measureSegmentRms(ffmpegPath, fadeOutPath, 0.9, 0.2);
      const endRms = measureSegmentRms(ffmpegPath, fadeOutPath, 1.8, 0.2);
      assert.ok(startRms < midRms * 0.4, `Expected fade-in quiet start (${startRms} vs mid ${midRms})`);
      assert.ok(endRms < midRms * 0.4, `Expected fade-out quiet end (${endRms} vs mid ${midRms})`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
