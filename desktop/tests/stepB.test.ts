import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMarker,
  addMedia,
  addTextOverlay,
  buildAtempoChain,
  buildCaptionCues,
  buildExportPlan,
  buildSrtFromCues,
  buildVttFromCues,
  createDefaultTextOverlay,
  createEmptyProject,
  createProjectHistory,
  cutWordFromTimeline,
  deriveVisibleWords,
  findOverlappingClipPairs,
  getClipDurationUs,
  loadProject,
  mapClipSilencesToTimeline,
  saveProject,
  setClipFades,
  setClipSpeed,
  setMediaTranscript,
  setTransition,
  sourceOffsetToTimelineUs,
  splitClip,
  timelineOffsetToSourceUs,
  US_PER_SECOND,
  validateProject,
} from '../../shared/editor';
import {
  advancePlayheadFromVideo,
  computePlaybackSync,
} from '../renderer/src/editor/playbackSync';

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

function makeSpeedProject() {
  let p = createEmptyProject({
    id: 'p-step-b',
    name: 'Step B Speed Test',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'vid.mp4',
    filePath: 'C:/videos/vid.mp4',
    kind: 'video',
    durationUs: 20 * US_PER_SECOND,
    width: 1920,
    height: 1080,
    fps: { num: 30, den: 1 },
    hasAudio: true,
  });
  p = addMedia(p, {
    id: 'm-img',
    name: 'still.png',
    filePath: 'C:/videos/still.png',
    kind: 'image',
    durationUs: 5 * US_PER_SECOND,
    width: 1920,
    height: 1080,
  });
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 10 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c2',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 10 * US_PER_SECOND,
    sourceInUs: 10 * US_PER_SECOND,
    sourceOutUs: 16 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Step B: Clip speed schema, exact integer math & atempo chaining', () => {
  it('defaults old projects without speedBp to 1x and validates 2500..40000 in steps of 100', () => {
    const p = makeSpeedProject();
    assert.equal(validateProject(p).valid, true);
    assert.equal(getClipDurationUs(p.clips[0]), 10 * US_PER_SECOND);

    const invalidLow = structuredClone(p);
    invalidLow.clips[0].speedBp = 2400;
    assert.equal(validateProject(invalidLow).valid, false);

    const invalidHigh = structuredClone(p);
    invalidHigh.clips[0].speedBp = 41000;
    assert.equal(validateProject(invalidHigh).valid, false);

    const invalidStep = structuredClone(p);
    invalidStep.clips[0].speedBp = 1250; // not multiple of 100 (1%)
    assert.equal(validateProject(invalidStep).valid, false);
  });

  it('computes exact BigInt duration & source<->timeline offsets at 0.25x..4x', () => {
    const baseClip = makeSpeedProject().clips[0];
    for (const [speedBp, expectedDurUs] of [
      [2500, 40 * US_PER_SECOND],
      [5000, 20 * US_PER_SECOND],
      [10000, 10 * US_PER_SECOND],
      [15000, 6_666_667],
      [20000, 5 * US_PER_SECOND],
      [30000, 3_333_333],
      [40000, 2_500_000],
    ] as const) {
      const clip = { ...baseClip, speedBp };
      assert.equal(getClipDurationUs(clip), expectedDurUs);
      const midSrc = timelineOffsetToSourceUs(clip, Math.floor(expectedDurUs / 2));
      assert.ok(Math.abs(midSrc - 5 * US_PER_SECOND) <= 3);
      const midTl = sourceOffsetToTimelineUs(clip, 5 * US_PER_SECOND);
      assert.ok(Math.abs(midTl - Math.floor(expectedDurUs / 2)) <= 3);
    }
  });

  it('builds exact LGPL atempo filter chains for 0.25x..4x (empty at 1x)', () => {
    assert.equal(buildAtempoChain(10000), '');
    assert.equal(buildAtempoChain(5000), 'atempo=0.5');
    assert.equal(buildAtempoChain(2500), 'atempo=0.5,atempo=0.5');
    assert.equal(buildAtempoChain(20000), 'atempo=2');
    assert.equal(buildAtempoChain(40000), 'atempo=2,atempo=2');
    assert.equal(buildAtempoChain(15000), 'atempo=1.5');
  });
});

describe('Step B: setClipSpeed ripple, split exactness, fades/transitions, still images & undo', () => {
  it('ripples later clips, sync-locked tracks, titles and markers BOTH ways without overlaps', () => {
    let p = makeSpeedProject();
    p = addClip(p, {
      id: 'a1',
      trackId: 'track-a1', // syncLocked defaults true
      mediaId: 'm1',
      timelineStartUs: 10 * US_PER_SECOND,
      sourceInUs: 0,
      sourceOutUs: 4 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    p = addTextOverlay(p, {
      ...createDefaultTextOverlay({ id: 'ov1', template: 'title', timelineStartUs: 12 * US_PER_SECOND }),
      durationUs: 2 * US_PER_SECOND,
    });
    p = addMarker(p, { id: 'mk1', timeUs: 11 * US_PER_SECOND, label: 'After c1' });

    // Speed up c1 to 2x: 10s -> 5s (delta = -5s)
    const faster = setClipSpeed(p, 'c1', 20000);
    assert.equal(getClipDurationUs(faster.clips.find((c) => c.id === 'c1')!), 5 * US_PER_SECOND);
    assert.equal(faster.clips.find((c) => c.id === 'c2')!.timelineStartUs, 5 * US_PER_SECOND);
    assert.equal(faster.clips.find((c) => c.id === 'a1')!.timelineStartUs, 5 * US_PER_SECOND);
    assert.equal(faster.textOverlays![0].timelineStartUs, 7 * US_PER_SECOND);
    assert.equal(faster.markers[0].timeUs, 6 * US_PER_SECOND);
    assert.equal(findOverlappingClipPairs(faster.clips).length, 0);

    // Slow down c1 to 0.5x from base: 10s -> 20s (delta = +10s)
    const slower = setClipSpeed(p, 'c1', 5000);
    assert.equal(getClipDurationUs(slower.clips.find((c) => c.id === 'c1')!), 20 * US_PER_SECOND);
    assert.equal(slower.clips.find((c) => c.id === 'c2')!.timelineStartUs, 20 * US_PER_SECOND);
    assert.equal(slower.clips.find((c) => c.id === 'a1')!.timelineStartUs, 20 * US_PER_SECOND);
    assert.equal(slower.textOverlays![0].timelineStartUs, 22 * US_PER_SECOND);
    assert.equal(slower.markers[0].timeUs, 21 * US_PER_SECOND);
    assert.equal(findOverlappingClipPairs(slower.clips).length, 0);
  });

  it('disables speed for still images', () => {
    let p = makeSpeedProject();
    p = addClip(p, {
      id: 'c-img',
      trackId: 'track-v2',
      mediaId: 'm-img',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    assert.throws(() => setClipSpeed(p, 'c-img', 20000), /image/i);
  });

  it('whole slider drag computes from starting state and undoes in one step', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepb-save-'));
    try {
      const p = makeSpeedProject();
      const history = createProjectHistory(p);
      const startState = history.current();
      history.beginGesture();
      history.updateGesture(setClipSpeed(startState, 'c1', 15000));
      history.updateGesture(setClipSpeed(startState, 'c1', 12000));
      history.updateGesture(setClipSpeed(startState, 'c1', 20000));
      history.commitGesture();

      assert.equal(history.current().clips.find((c) => c.id === 'c1')!.speedBp, 20000);
      assert.equal(history.current().clips.find((c) => c.id === 'c2')!.timelineStartUs, 5 * US_PER_SECOND);

      // Survives save and reopen
      const fp = path.join(tmpDir, 'speed.mystudio.json');
      saveProject(fp, history.current());
      const loaded = loadProject(fp);
      assert.equal(loaded.clips.find((c) => c.id === 'c1')!.speedBp, 20000);

      // Single undo reverts entire slider drag
      const undone = history.undo();
      assert.equal(undone.clips.find((c) => c.id === 'c1')!.speedBp, undefined);
      assert.equal(undone.clips.find((c) => c.id === 'c2')!.timelineStartUs, 10 * US_PER_SECOND);
      assert.equal(history.canUndo(), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('splits a sped-up clip with ZERO 1 µs overlap or gap even at non-integer ratios (1.33x, 3x)', () => {
    for (const speedBp of [13300, 15000, 30000, 7500, 20000]) {
      const p = setClipSpeed(makeSpeedProject(), 'c1', speedBp);
      const c1 = p.clips.find((c) => c.id === 'c1')!;
      const origDur = getClipDurationUs(c1);
      const splitAt = c1.timelineStartUs + Math.floor(origDur / 3);
      const after = splitClip(p, 'c1', splitAt, 'c1-right');
      const left = after.clips.find((c) => c.id === 'c1')!;
      const right = after.clips.find((c) => c.id === 'c1-right')!;
      assert.equal(left.speedBp, speedBp);
      assert.equal(right.speedBp, speedBp);
      const leftEnd = left.timelineStartUs + getClipDurationUs(left);
      assert.equal(leftEnd, right.timelineStartUs, `Gap/overlap at ${speedBp}: leftEnd=${leftEnd}, rightStart=${right.timelineStartUs}`);
      assert.equal(findOverlappingClipPairs(after.clips).length, 0);
      assert.equal(getClipDurationUs(left) + getClipDurationUs(right), origDur);
    }
  });

  it('shortens fades and clamps/removes transitions when speeding a clip makes it shorter', () => {
    let p = makeSpeedProject();
    p = setClipFades(p, 'c1', 4 * US_PER_SECOND, 3 * US_PER_SECOND);
    p = setTransition(p, {
      id: 'tr-1-2',
      trackId: 'track-v1',
      fromClipId: 'c1',
      toClipId: 'c2',
      type: 'cross-dissolve',
      durationUs: 2_000_000,
    });
    // Speed c1 to 4x: 10s -> 2.5s. Fades clamp to <= 2.5s.
    const fast = setClipSpeed(p, 'c1', 40000);
    const c1 = fast.clips.find((c) => c.id === 'c1')!;
    assert.ok((c1.fadeInUs ?? 0) <= getClipDurationUs(c1));
    assert.ok((c1.fadeOutUs ?? 0) <= getClipDurationUs(c1));
    // Transition clamped to <= clip duration (still valid at 2.0s <= 2.5s)
    assert.ok((fast.transitions?.[0]?.durationUs ?? 0) <= getClipDurationUs(c1));
  });
});

describe('Step B: Captions, SRT/VTT, word cuts, silence mapping & playbackSync', () => {
  it('maps captions, SRT/VTT, word cuts and silences accurately on a 2x clip', () => {
    let p = makeSpeedProject();
    p = setMediaTranscript(p, 'm1', [
      { id: 'w1', mediaId: 'm1', text: 'Hello', sourceStartUs: 2 * US_PER_SECOND, sourceEndUs: 3 * US_PER_SECOND },
      { id: 'w2', mediaId: 'm1', text: 'World', sourceStartUs: 4 * US_PER_SECOND, sourceEndUs: 5 * US_PER_SECOND },
    ]);
    p = setClipSpeed(p, 'c1', 20000); // 2x: source 2..3s -> timeline 1.0..1.5s

    const words = deriveVisibleWords(p);
    assert.equal(words[0].timelineStartUs, 1 * US_PER_SECOND);
    assert.equal(words[0].timelineEndUs, 1_500_000);

    const cues = buildCaptionCues(words);
    const srt = buildSrtFromCues(cues);
    const vtt = buildVttFromCues(cues);
    assert.ok(srt.includes('00:00:01,000'));
    assert.ok(vtt.includes('00:00:01.000'));

    // Silence mapping uses the exact same speed conversion
    const sil = mapClipSilencesToTimeline(
      p.clips.find((c) => c.id === 'c1')!,
      p.tracks.find((t) => t.id === 'track-v1')!,
      0,
      [{ startUs: 6 * US_PER_SECOND, endUs: 8 * US_PER_SECOND }]
    );
    assert.deepEqual(sil.silences, [{ startUs: 3 * US_PER_SECOND, endUs: 4 * US_PER_SECOND }]);

    // Word cut removes exact sped-up range cleanly with zero overlaps
    const cut = cutWordFromTimeline(p, { clipId: 'c1', wordId: 'w1' });
    assert.equal(findOverlappingClipPairs(cut.clips).length, 0);
  });

  it('scales playbackSync drift correction around basePlaybackRate with hysteresis', () => {
    const sync2x = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 10.0,
      targetTimeSec: 10.06, // +60 ms drift -> nudge above 2.0
      currentPlaybackRate: 2.0,
      basePlaybackRate: 2.0,
    });
    assert.equal(sync2x.shouldSeek, false);
    assert.ok(sync2x.playbackRate > 2.0 && sync2x.playbackRate <= 2.06);

    const adv = advancePlayheadFromVideo({
      activeClip: { id: 'c1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 10 * US_PER_SECOND, speedBp: 20000 },
      trackOffsetUs: 0,
      assetOffsetUs: 0,
      videoCurrentTimeSec: 4.0,
      totalDurationUs: 5 * US_PER_SECOND,
    });
    assert.equal(adv.nextPlayheadUs, 2 * US_PER_SECOND);
  });
});

describe('Step B: Real LGPL FFmpeg speed export, NR delay compensation & GIF', () => {
  it('exports 2x and 0.25x/4x NR filter graphs cleanly with valid duration', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepb-ff-'));
    try {
      const srcPath = path.join(tmpDir, 'tone.mp4');
      // 12s synthetic video + 440Hz beep at 2.0s and 10.0s
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=12',
          '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=12',
          '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-shortest',
          srcPath,
        ],
        { stdio: 'pipe' }
      );

      let p = createEmptyProject({ id: 'p-ff', name: 'FF Speed', settings: { width: 320, height: 180, fps: { num: 30, den: 1 } } });
      p = addMedia(p, { id: 'm1', name: 'tone.mp4', filePath: srcPath, kind: 'video', durationUs: 12 * US_PER_SECOND, width: 320, height: 180, fps: { num: 30, den: 1 }, hasAudio: true });
      p = addClip(p, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 12 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
      p = setClipSpeed(p, 'c1', 20000); // 12s -> 6s

      const outMp4 = path.join(tmpDir, 'out-2x.mp4');
      const plan = buildExportPlan(p, {
        outputPath: outMp4,
        width: 320,
        height: 180,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 128,
      });
      assert.equal(plan.totalDurationUs, 6 * US_PER_SECOND);
      assert.ok(plan.filterScript.includes('setpts='));
      assert.ok(plan.filterScript.includes('atempo=2'));

      const fScript = path.join(tmpDir, 'graph.ffscript');
      fs.writeFileSync(fScript, plan.filterScript, 'utf8');
      execFileSync(
        ffmpeg,
        ['-y', '-hide_banner', '-loglevel', 'error', ...plan.inputArgs, '-/filter_complex', fScript, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-t', '6', outMp4],
        { stdio: 'pipe' }
      );
      assert.ok(fs.existsSync(outMp4) && fs.statSync(outMp4).size > 1000);

      // Verify NR delay compensation exists after atempo for 0.25x and 4x
      const nrProj = structuredClone(p);
      nrProj.tracks = nrProj.tracks.map((t) => (t.id === 'track-v1' ? { ...t, noiseReduction: true } : t));
      const plan025 = buildExportPlan(setClipSpeed(nrProj, 'c1', 2500), {
        outputPath: path.join(tmpDir, 'out-025.mp4'),
        width: 320, height: 180, fps: { num: 30, den: 1 }, videoBitrateKbps: 1000, audioBitrateKbps: 128,
      });
      assert.ok(plan025.filterScript.indexOf('atempo=0.5,atempo=0.5') < plan025.filterScript.indexOf('afftdn='));

      const plan4 = buildExportPlan(setClipSpeed(nrProj, 'c1', 40000), {
        outputPath: path.join(tmpDir, 'out-4.mp4'),
        width: 320, height: 180, fps: { num: 30, den: 1 }, videoBitrateKbps: 1000, audioBitrateKbps: 128,
      });
      assert.ok(plan4.filterScript.indexOf('atempo=2,atempo=2') < plan4.filterScript.indexOf('afftdn='));

      // GIF export uses exact sped-up duration (6s)
      const gifPlan = buildExportPlan(p, {
        outputPath: path.join(tmpDir, 'out-2x.gif'),
        format: 'gif',
        width: 320, height: 180, fps: { num: 15, den: 1 }, videoBitrateKbps: 0, audioBitrateKbps: 0,
      });
      assert.equal(gifPlan.totalDurationUs, 6 * US_PER_SECOND);
      assert.ok(gifPlan.filterScript.includes('setpts='));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('keeps linked separate audio clip speed in sync with its video clip (and leaves unrelated tracks untouched)', () => {
    let p = makeSpeedProject();
    // Companion audio clip referencing the same media & exact span as c1 on sync-locked track-a1
    p = addClip(p, {
      id: 'a-linked',
      trackId: 'track-a1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    // Unrelated music on track-a2 (syncLocked defaults false)
    p = addClip(p, {
      id: 'a-music',
      trackId: 'track-a2',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const sped = setClipSpeed(p, 'c1', 20000);
    assert.equal(sped.clips.find((c) => c.id === 'c1')!.speedBp, 20000);
    assert.equal(sped.clips.find((c) => c.id === 'a-linked')!.speedBp, 20000);
    assert.equal(getClipDurationUs(sped.clips.find((c) => c.id === 'a-linked')!), 5 * US_PER_SECOND);
    assert.equal(sped.clips.find((c) => c.id === 'a-music')!.speedBp, undefined);
  });

  it('passes real flash-and-beep A/V sync (<= 40 ms) at start, middle and end for 2x and 0.5x with NR OFF and ON', () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepb-sync-'));

    const measureFlashMs = (filePath: string, fromSec: number, durSec: number): number => {
      const raw = execFileSync(
        ffmpeg,
        [
          '-hide_banner', '-loglevel', 'error',
          '-ss', String(fromSec), '-t', String(durSec),
          '-i', filePath,
          '-vf', 'scale=16:16,format=gray',
          '-f', 'rawvideo', '-',
        ],
        { maxBuffer: 10 * 1024 * 1024 }
      );
      const frameSize = 16 * 16;
      const frameCount = Math.floor(raw.length / frameSize);
      for (let f = 0; f < frameCount; f++) {
        let sum = 0;
        const off = f * frameSize;
        for (let i = 0; i < frameSize; i++) sum += raw[off + i];
        if (sum / frameSize > 180) {
          return fromSec * 1000 + (f / 30) * 1000;
        }
      }
      throw new Error(`No flash found in ${filePath} between ${fromSec}s and ${fromSec + durSec}s`);
    };

    const measureBeepMs = (filePath: string, fromSec: number, durSec: number): number => {
      const raw = execFileSync(
        ffmpeg,
        [
          '-hide_banner', '-loglevel', 'error',
          '-ss', String(fromSec), '-t', String(durSec),
          '-i', filePath,
          '-ac', '1', '-ar', '48000',
          '-f', 's16le', '-',
        ],
        { maxBuffer: 10 * 1024 * 1024 }
      );
      const samples = new Int16Array(raw.buffer, raw.byteOffset, Math.floor(raw.length / 2));
      for (let i = 0; i < samples.length; i++) {
        if (Math.abs(samples[i]) > 6000) {
          return fromSec * 1000 + (i / 48000) * 1000;
        }
      }
      throw new Error(`No beep found in ${filePath} between ${fromSec}s and ${fromSec + durSec}s`);
    };

    try {
      const srcPath = path.join(tmpDir, 'flash_beep_16s.mp4');
      // 16s video with white flash + 1kHz beep at exactly 2.0s, 8.0s, and 14.0s
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i',
          "color=c=black:s=160x90:r=30:d=16,drawbox=x=0:y=0:w=160:h=90:color=white:t=fill:enable='between(t,2,2.15)+between(t,8,8.15)+between(t,14,14.15)'",
          '-f', 'lavfi', '-i',
          "aevalsrc='if(between(t,2,2.15)+between(t,8,8.15)+between(t,14,14.15),0.8*sin(2*PI*1000*t),0)':s=48000:d=16",
          '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-b:a', '128k', '-shortest',
          srcPath,
        ],
        { stdio: 'pipe' }
      );

      let base = createEmptyProject({ id: 'p-sync', name: 'Sync', settings: { width: 160, height: 90, fps: { num: 30, den: 1 } } });
      base = addMedia(base, { id: 'm1', name: 'flash_beep_16s.mp4', filePath: srcPath, kind: 'video', durationUs: 16 * US_PER_SECOND, width: 160, height: 90, fps: { num: 30, den: 1 }, hasAudio: true });
      base = addClip(base, { id: 'c1', trackId: 'track-v1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 16 * US_PER_SECOND, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });

      const cases = [
        { label: '0.25x NR=OFF', speedBp: 2500, nr: false, marks: [8.0, 32.0, 56.0], dur: 64 },
        { label: '0.25x NR=ON', speedBp: 2500, nr: true, marks: [8.0, 32.0, 56.0], dur: 64 },
        { label: '0.5x NR=OFF', speedBp: 5000, nr: false, marks: [4.0, 16.0, 28.0], dur: 32 },
        { label: '0.5x NR=ON', speedBp: 5000, nr: true, marks: [4.0, 16.0, 28.0], dur: 32 },
        { label: '1.5x NR=OFF', speedBp: 15000, nr: false, marks: [2.0 / 1.5, 8.0 / 1.5, 14.0 / 1.5], dur: Math.ceil(16 / 1.5) },
        { label: '1.5x NR=ON', speedBp: 15000, nr: true, marks: [2.0 / 1.5, 8.0 / 1.5, 14.0 / 1.5], dur: Math.ceil(16 / 1.5) },
        { label: '2x NR=OFF', speedBp: 20000, nr: false, marks: [1.0, 4.0, 7.0], dur: 8 },
        { label: '2x NR=ON', speedBp: 20000, nr: true, marks: [1.0, 4.0, 7.0], dur: 8 },
        { label: '4x NR=OFF', speedBp: 40000, nr: false, marks: [0.5, 2.0, 3.5], dur: 4 },
        { label: '4x NR=ON', speedBp: 40000, nr: true, marks: [0.5, 2.0, 3.5], dur: 4 },
      ];

      let allWorstDiff = 0;
      let allWorstLabel = '';
      for (const tc of cases) {
        let p = setClipSpeed(base, 'c1', tc.speedBp);
        p = { ...p, tracks: p.tracks.map((t) => (t.id === 'track-v1' ? { ...t, noiseReduction: tc.nr } : t)) };
        const outPath = path.join(tmpDir, `${tc.label.replace(/[^a-z0-9]+/gi, '_')}.mp4`);
        const plan = buildExportPlan(p, {
          outputPath: outPath,
          width: 160, height: 90, fps: { num: 30, den: 1 }, videoBitrateKbps: 600, audioBitrateKbps: 128,
        });
        const scriptPath = path.join(tmpDir, `${tc.label.replace(/[^a-z0-9]+/gi, '_')}.ffscript`);
        fs.writeFileSync(scriptPath, plan.filterScript, 'utf8');
        execFileSync(
          ffmpeg,
          ['-y', '-hide_banner', '-loglevel', 'error', ...plan.inputArgs, '-/filter_complex', scriptPath, '-map', '[vout]', '-map', '[aout]', '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-b:a', '128k', '-t', String(tc.dur), outPath],
          { stdio: 'pipe' }
        );

        const names = ['start', 'middle', 'end'];
        for (let i = 0; i < tc.marks.length; i++) {
          const expectedSec = tc.marks[i];
          const fromSec = Math.max(0, expectedSec - 0.5);
          const flashMs = measureFlashMs(outPath, fromSec, 1.0);
          const beepMs = measureBeepMs(outPath, fromSec, 1.0);
          const diffMs = beepMs - flashMs;
          console.log(`[Step B Sync ${tc.label} ${names[i]}] flash=${flashMs.toFixed(1)}ms beep=${beepMs.toFixed(1)}ms diff=${diffMs.toFixed(1)}ms`);
          if (Math.abs(diffMs) > Math.abs(allWorstDiff)) {
            allWorstDiff = diffMs;
            allWorstLabel = `${tc.label} ${names[i]}`;
          }
        }
      }
      assert.ok(Math.abs(allWorstDiff) <= 40, `${allWorstLabel} A/V diff ${allWorstDiff.toFixed(1)}ms exceeded 40 ms`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
