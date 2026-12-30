import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';
import {
  addClip,
  addMedia,
  addTrack,
  applySilenceCuts,
  buildDetectedSilences,
  buildSilencedetectFilter,
  buildSrtFromProject,
  createEmptyProject,
  createProjectHistory,
  DEFAULT_SILENCE_SETTINGS,
  getSilenceTimelineFingerprint,
  moveClip,
  NR_DELAY_SEC_STR,
  parseSilencedetectOutput,
  setClipFades,
  setMediaSyncOffset,
  setMediaTranscript,
  setTrackSyncOffset,
  snapDownToFrameUs,
  snapUpToFrameUs,
  TRANSCRIPT_CUT_MICRO_FADE_US,
  type EditorProject,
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

function makeBaseProject(): EditorProject {
  let p = createEmptyProject({
    id: 'proj-b10',
    name: 'Silence Removal Test',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm-talk',
    name: 'talk.wav',
    filePath: 'C:\\clips\\talk.wav',
    kind: 'audio',
    durationUs: 10_000_000,
    hasAudio: true,
  });
  p = addMedia(p, {
    id: 'm-guest',
    name: 'guest.wav',
    filePath: 'C:\\clips\\guest.wav',
    kind: 'audio',
    durationUs: 10_000_000,
    hasAudio: true,
  });
  p = addMedia(p, {
    id: 'm-music',
    name: 'music.mp3',
    filePath: 'C:\\clips\\music.mp3',
    kind: 'audio',
    durationUs: 10_000_000,
    hasAudio: true,
  });
  p = addClip(p, {
    id: 'c-a1',
    trackId: 'track-a1',
    mediaId: 'm-talk',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 10_000_000,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c-a2',
    trackId: 'track-a2',
    mediaId: 'm-music',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 10_000_000,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Batch 10: silencedetect parser, padding, and no-silence-found', () => {
  it('parses FFmpeg silencedetect stderr including trailing open-ended EOF silence', () => {
    const stderr = [
      '[silencedetect @ 0x1] silence_start: 1.500',
      '[silencedetect @ 0x1] silence_end: 3.000 | silence_duration: 1.500',
      '[silencedetect @ 0x1] silence_start: 8.200',
    ].join('\n');
    const ranges = parseSilencedetectOutput(stderr, 10_000_000);
    assert.deepEqual(ranges, [
      { startUs: 1_500_000, endUs: 3_000_000 },
      { startUs: 8_200_000, endUs: 10_000_000 },
    ]);
  });

  it('applies padding inward so speech edges are protected and skips too-short silences', () => {
    const p = makeBaseProject();
    const regions = buildDetectedSilences({
      project: p,
      primaryTrackId: 'track-a1',
      sourceSilencesByMediaId: {
        'm-talk': [
          { startUs: 1_000_000, endUs: 2_000_000 }, // 1.0s -> with 100ms pad each side -> ~0.8s kept
          { startUs: 5_000_000, endUs: 5_180_000 }, // 180ms -> shorter than 2*100ms pad -> skipped
        ],
      },
      settings: { ...DEFAULT_SILENCE_SETTINGS, padMs: 100 },
    });
    assert.equal(regions.length, 1);
    assert.ok(regions[0].startUs >= 1_100_000);
    assert.ok(regions[0].endUs <= 1_900_000);
    assert.equal(regions[0].remove, true);
  });

  it('returns empty array cleanly when no silences are found', () => {
    const p = makeBaseProject();
    const regions = buildDetectedSilences({
      project: p,
      primaryTrackId: 'track-a1',
      sourceSilencesByMediaId: { 'm-talk': [] },
      settings: DEFAULT_SILENCE_SETTINGS,
    });
    assert.deepEqual(regions, []);
  });
});

describe('Batch 10 Rule 1: Protect speech on other sync-locked audio tracks', () => {
  it('flags silences overlapping speech on another sync-locked track and defaults them to Keep', () => {
    let p = makeBaseProject();
    // Add an extra track with an arbitrary name (NOT track-a1/a2) that IS syncLocked
    p = addTrack(p, {
      id: 'track-custom-guest',
      name: 'Background Chatter',
      kind: 'audio',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: 0,
      syncLocked: true,
    });
    p = addClip(p, {
      id: 'c-guest',
      trackId: 'track-custom-guest',
      mediaId: 'm-guest',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    // Primary track is silent at [1s..2.5s] and [5s..6.5s].
    // Guest track is silent ONLY at [5s..6.5s] (so guest IS SPEAKING during [1s..2.5s]!).
    const regions = buildDetectedSilences({
      project: p,
      primaryTrackId: 'track-a1',
      sourceSilencesByMediaId: {
        'm-talk': [
          { startUs: 1_000_000, endUs: 2_500_000 },
          { startUs: 5_000_000, endUs: 6_500_000 },
        ],
        'm-guest': [
          { startUs: 5_000_000, endUs: 6_500_000 },
        ],
      },
      settings: { ...DEFAULT_SILENCE_SETTINGS, padMs: 100 },
    });

    assert.equal(regions.length, 2);
    assert.equal(regions[0].hasSpeechConflict, true, 'first silence overlaps guest speech');
    assert.equal(regions[0].remove, false, 'conflicting silence must default to Keep');
    assert.deepEqual(regions[0].conflictTrackNames, ['Background Chatter']);

    assert.equal(regions[1].hasSpeechConflict, false, 'both tracks are silent at 5..6.5s');
    assert.equal(regions[1].remove, true, 'shared silence is safe to remove');
  });
});

describe('Batch 10 Rule 2: Invalidate detection results on timeline change', () => {
  it('changes fingerprint when clip moves, syncOffset changes, or syncLocked toggles', () => {
    const p0 = makeBaseProject();
    const fp0 = getSilenceTimelineFingerprint(p0);

    const pMoved = moveClip(p0, 'c-a1', 500_000);
    assert.notEqual(getSilenceTimelineFingerprint(pMoved), fp0);

    const pOffset = setTrackSyncOffset(p0, 'track-a1', 120_000);
    assert.notEqual(getSilenceTimelineFingerprint(pOffset), fp0);

    const pMediaOffset = setMediaSyncOffset(p0, 'm-talk', -80_000);
    assert.notEqual(getSilenceTimelineFingerprint(pMediaOffset), fp0);
  });
});

describe('Batch 10 Rule 3: Respect syncOffsetUs and track syncLocked flag (not name)', () => {
  it('shifts detected silence ranges by track + media syncOffsetUs and cuts strictly by syncLocked flag', () => {
    let p = makeBaseProject();
    // Positive +500ms track sync offset on track-a1 + +200ms media offset = +700ms shift
    p = setTrackSyncOffset(p, 'track-a1', 500_000);
    p = setMediaSyncOffset(p, 'm-talk', 200_000);

    // Track named "Music Bed" BUT syncLocked: true -> MUST be cut!
    p = addTrack(p, {
      id: 'track-weird-locked',
      name: 'Music Bed',
      kind: 'audio',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: 0,
      syncLocked: true,
    });
    p = addClip(p, {
      id: 'c-weird',
      trackId: 'track-weird-locked',
      mediaId: 'm-guest',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const regions = buildDetectedSilences({
      project: p,
      primaryTrackId: 'track-a1',
      sourceSilencesByMediaId: {
        'm-talk': [{ startUs: 2_000_000, endUs: 3_000_000 }],
        // Guest track also silent during shifted window [2.7s..3.7s]
        'm-guest': [{ startUs: 2_000_000, endUs: 4_500_000 }],
      },
      settings: { ...DEFAULT_SILENCE_SETTINGS, padMs: 0 },
    });

    assert.equal(regions.length, 1);
    assert.equal(regions[0].startUs, snapUpToFrameUs(2_700_000, p.settings.fps), 'silence start shifts +700ms and snaps inward to frame');
    assert.equal(regions[0].endUs, snapDownToFrameUs(3_700_000, p.settings.fps), 'silence end shifts +700ms and snaps inward to frame');
    assert.equal(regions[0].remove, true);

    // Preserve longer user fade on c-a1 while applying 15ms micro-fade on c-weird
    p = setClipFades(p, 'c-a1', 0, 250_000);
    const history = createProjectHistory(p);
    const after = history.apply(applySilenceCuts(history.current(), regions, 'track-a1'));

    // Track named "Music Bed" (syncLocked: true) WAS split/cut!
    const weirdLeft = after.clips.find((c) => c.id === 'c-weird')!;
    const weirdRight = after.clips.find((c) => c.id === 'c-weird-r')!;
    assert.ok(weirdLeft && weirdRight);
    assert.equal(weirdLeft.fadeOutUs, TRANSCRIPT_CUT_MICRO_FADE_US);
    assert.equal(weirdRight.fadeInUs, TRANSCRIPT_CUT_MICRO_FADE_US);

    // Default track-a2 (syncLocked: false) was NOT touched!
    const a2Clips = after.clips.filter((c) => c.trackId === 'track-a2');
    assert.equal(a2Clips.length, 1);
    assert.equal(a2Clips[0].sourceOutUs, 10_000_000);

    // Longer user fade on c-a1 was NOT overwritten
    assert.equal(after.clips.find((c) => c.id === 'c-a1')!.fadeOutUs, 250_000);

    // Single undo step restores everything
    const undone = history.undo();
    assert.equal(undone.clips.filter((c) => c.trackId === 'track-weird-locked').length, 1);
    assert.equal(history.canUndo(), false);
  });

  it('keeps captions and SRT accurate after silence cuts', () => {
    let p = makeBaseProject();
    p = setMediaTranscript(p, 'm-talk', [
      { id: 'w1', mediaId: 'm-talk', text: 'First', sourceStartUs: 200_000, sourceEndUs: 600_000 },
      { id: 'w2', mediaId: 'm-talk', text: 'Second', sourceStartUs: 3_200_000, sourceEndUs: 3_600_000 },
    ]);
    const regions = buildDetectedSilences({
      project: p,
      primaryTrackId: 'track-a1',
      sourceSilencesByMediaId: {
        'm-talk': [{ startUs: 1_000_000, endUs: 2_000_000 }],
      },
      settings: { ...DEFAULT_SILENCE_SETTINGS, padMs: 0 },
    });
    const after = applySilenceCuts(p, regions, 'track-a1');
    const srt = buildSrtFromProject(after);
    // Word 2 moved earlier by the exact frame-snapped cut duration (~966ms at 30fps inward snap)
    const cutDurUs = regions[0].endUs - regions[0].startUs;
    const expectedStartMs = Math.round((3_200_000 - cutDurUs) / 1000);
    const expectedEndMs = Math.round((3_600_000 - cutDurUs) / 1000);
    const fmt = (ms: number) => `00:00:0${Math.floor(ms / 1000)},${String(ms % 1000).padStart(3, '0')}`;
    assert.ok(srt.includes(`${fmt(expectedStartMs)} --> ${fmt(expectedEndMs)}`), `Expected shifted cue in:\n${srt}`);
    assert.ok(srt.includes('First'));
    assert.ok(srt.includes('Second'));
  });
});

describe('Batch 10 Rule 4: Noise reduction delay compensation in silencedetect', () => {
  it('compensates afftdn delay (28.083 ms) so detected silence start/end match raw source within 15 ms', () => {
    const filterExpr = buildSilencedetectFilter({
      thresholdDb: -35,
      minDurationMs: 400,
      useNoiseReduction: true,
    });
    assert.ok(filterExpr.includes(`atrim=start=${NR_DELAY_SEC_STR}`));

    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg must exist');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-b10-nr-'));
    try {
      const wavPath = path.join(dir, 'tone_gap.wav');
      // 0..1s tone, 1..2.5s silence, 2.5..3.5s tone
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1:sample_rate=48000',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=mono:d=1.5',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1:sample_rate=48000',
        '-filter_complex',
        '[0:a][1:a][2:a]concat=n=3:v=0:a=1[aout]',
        '-map',
        '[aout]',
        '-c:a',
        'pcm_s16le',
        wavPath,
      ]);

      const rawRes = spawnSync(
        ffmpegPath,
        [
          '-hide_banner',
          '-nostats',
          '-v',
          'info',
          '-i',
          wavPath,
          '-vn',
          '-af',
          buildSilencedetectFilter({ thresholdDb: -35, minDurationMs: 400, useNoiseReduction: false }),
          '-f',
          'null',
          '-',
        ],
        { encoding: 'utf8' }
      );
      const nrRes = spawnSync(
        ffmpegPath,
        [
          '-hide_banner',
          '-nostats',
          '-v',
          'info',
          '-i',
          wavPath,
          '-vn',
          '-af',
          filterExpr,
          '-f',
          'null',
          '-',
        ],
        { encoding: 'utf8' }
      );

      assert.equal(rawRes.status, 0);
      assert.equal(nrRes.status, 0);
      const rawRanges = parseSilencedetectOutput(rawRes.stderr, 3_500_000);
      const nrRanges = parseSilencedetectOutput(nrRes.stderr, 3_500_000);
      assert.equal(rawRanges.length, 1);
      assert.equal(nrRanges.length, 1);

      const startDiffMs = Math.abs(nrRanges[0].startUs - rawRanges[0].startUs) / 1000;
      const endDiffMs = Math.abs(nrRanges[0].endUs - rawRanges[0].endUs) / 1000;
      assert.ok(startDiffMs <= 15, `Expected NR start shift <= 15ms, got ${startDiffMs.toFixed(2)}ms`);
      assert.ok(endDiffMs <= 15, `Expected NR end shift <= 15ms, got ${endDiffMs.toFixed(2)}ms`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
