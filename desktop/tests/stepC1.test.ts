import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  analyzeWavPcm16,
  createEmptyProject,
  createPreviewStallState,
  createProjectHistory,
  DEFAULT_VOICEOVER_CONSTRAINTS,
  findOverlappingClipPairs,
  placeVoiceoverRecording,
  PREVIEW_BUFFER_STALL_LIMIT_MS,
  shouldReuseVoiceoverStream,
  shouldStopForPreviewStall,
  updatePreviewStallState,
  US_PER_SECOND,
  validateProject,
} from '../../shared/editor';
import {
  convertOrRecoverWebmToWav,
  guardRecoverableAction,
  listRecoverableVoiceovers,
} from '../electron/voiceoverIpc';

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

describe('Step C1: Voice recording placement, defaults, buffer guard & undo safety', () => {
  it('defaults echoCancellation, noiseSuppression, and autoGainControl to false', () => {
    assert.deepEqual(DEFAULT_VOICEOVER_CONSTRAINTS, {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    });
  });

  it('never moves a recording in time; uses another audio track or creates one at the exact start point', () => {
    let p = createEmptyProject({ id: 'p-vo', name: 'VO Test' });
    p = addMedia(p, {
      id: 'm-existing',
      name: 'existing.wav',
      filePath: 'C:/audio/existing.wav',
      kind: 'audio',
      durationUs: 10 * US_PER_SECOND,
      hasAudio: true,
    });
    // Occupy track-a1 at 2s..12s
    p = addClip(p, {
      id: 'c-a1',
      trackId: 'track-a1',
      mediaId: 'm-existing',
      timelineStartUs: 2 * US_PER_SECOND,
      sourceInUs: 0,
      sourceOutUs: 10 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    // Place a 4s voiceover starting at 5s (track-a1 is busy there)
    const r1 = placeVoiceoverRecording(p, {
      mediaId: 'm-vo1',
      clipId: 'c-vo1',
      name: 'VO 1',
      filePath: 'C:/vo/vo1.wav',
      durationUs: 4 * US_PER_SECOND,
      startUs: 5 * US_PER_SECOND,
      syncOffsetUs: -15_000,
    });
    const placed1 = r1.project.clips.find((c) => c.id === 'c-vo1')!;
    assert.equal(placed1.timelineStartUs, 5 * US_PER_SECOND);
    assert.notEqual(placed1.trackId, 'track-a1');
    assert.equal(findOverlappingClipPairs(r1.project.clips).length, 0);
    assert.equal(r1.project.media.find((m) => m.id === 'm-vo1')!.syncOffsetUs, -15_000);

    // Occupy track-a2 at 5s..9s too -> should create a brand new audio track at exact 5s
    const r2 = placeVoiceoverRecording(r1.project, {
      mediaId: 'm-vo2',
      clipId: 'c-vo2',
      name: 'VO 2',
      filePath: 'C:/vo/vo2.wav',
      durationUs: 4 * US_PER_SECOND,
      startUs: 5 * US_PER_SECOND,
      syncOffsetUs: 20_000,
    });
    const placed2 = r2.project.clips.find((c) => c.id === 'c-vo2')!;
    assert.equal(placed2.timelineStartUs, 5 * US_PER_SECOND);
    assert.notEqual(placed2.trackId, 'track-a1');
    assert.notEqual(placed2.trackId, placed1.trackId);
    assert.equal(findOverlappingClipPairs(r2.project.clips).length, 0);
    assert.equal(validateProject(r2.project).valid, true);
  });

  it('one undo removes the recorded clip and media entry while keeping the file on disk', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-c1-undo-'));
    try {
      const wavFile = path.join(tmpDir, 'voiceover.wav');
      fs.writeFileSync(wavFile, Buffer.from('RIFF-fake-wav'));
      const history = createProjectHistory(createEmptyProject({ id: 'p-vo-undo', name: 'VO Undo' }));
      const placed = placeVoiceoverRecording(history.current(), {
        mediaId: 'm-vo',
        clipId: 'c-vo',
        name: 'voiceover.wav',
        filePath: wavFile,
        durationUs: 3 * US_PER_SECOND,
        startUs: 1 * US_PER_SECOND,
        syncOffsetUs: 0,
      });
      history.apply(placed.project);
      assert.equal(history.current().clips.length, 1);
      assert.equal(history.current().media.length, 1);

      const undone = history.undo();
      assert.equal(undone.clips.length, 0);
      assert.equal(undone.media.length, 0);
      assert.equal(fs.existsSync(wavFile), true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('waits for playback start, ignores timer jitter, warns > 40ms without stopping, and stops only on > 500ms freeze', () => {
    // 1. Before video actually starts advancing (hasStarted === false), accumulate 0 ms even across 300 ms startup delay
    let s = createPreviewStallState(0, 0);
    s = updatePreviewStallState(s, 150, 0);
    s = updatePreviewStallState(s, 300, 0);
    assert.equal(s.hasStarted, false);
    assert.equal(s.totalStallMs, 0);
    assert.equal(s.shouldStop, false);
    assert.equal(s.shouldWarn, false);

    // 2. Playback begins advancing -> clock starts now!
    s = updatePreviewStallState(s, 350, 33_000);
    assert.equal(s.hasStarted, true);
    assert.equal(s.totalStallMs, 0);

    // 3. Small timer jitter (<= 25 ms behind wall time) is NOT counted as a stall
    s = updatePreviewStallState(s, 400, 68_000); // 15 ms jitter
    assert.equal(s.totalStallMs, 0);
    assert.equal(s.stallEvents.length, 0);

    // 4. Short stall (60 ms) warns (total > 40 ms) and logs reason, but does NOT stop recording!
    s = updatePreviewStallState(s, 460, 68_000);
    assert.equal(s.totalStallMs, 60);
    assert.equal(s.consecutiveFreezeMs, 60);
    assert.equal(s.shouldWarn, true);
    assert.equal(s.shouldStop, false);
    assert.ok(s.stallEvents.length === 1 && s.stallEvents[0].durationMs === 60);

    // 5. Playback resumes -> consecutiveFreezeMs resets, totalStallMs stays 60 ms
    s = updatePreviewStallState(s, 560, 168_000);
    assert.equal(s.consecutiveFreezeMs, 0);
    assert.equal(s.totalStallMs, 60);
    assert.equal(s.shouldStop, false);

    // 6. Continuous picture freeze > 500 ms triggers STOP
    s = updatePreviewStallState(s, 1100, 168_000);
    assert.equal(s.consecutiveFreezeMs, 540);
    assert.equal(s.shouldStop, true);
  });

  it('catches many small lags (< 25 ms each) adding up to > 40 ms using total drift from take start', () => {
    let s = createPreviewStallState(0, 0);
    // Start advancing
    s = updatePreviewStallState(s, 100, 10_000);
    assert.equal(s.hasStarted, true);
    assert.equal(s.totalDriftMs, 0);

    // 10 consecutive ticks, each 50 ms wall time with only 40 ms playhead progress (10 ms lag each < 25 ms jitter threshold)
    let wall = 100;
    let ph = 10_000;
    for (let i = 0; i < 10; i++) {
      wall += 50;
      ph += 40_000;
      s = updatePreviewStallState(s, wall, ph);
    }
    assert.equal(s.totalDriftMs, 100);
    assert.equal(s.shouldWarn, true);
    assert.equal(s.shouldStop, false);
  });

  it('never changes track mute or solo flags when placing a voiceover recording', () => {
    let p = createEmptyProject({ id: 'p-vo-mutesolo', name: 'VO Mute/Solo' });
    p = {
      ...p,
      tracks: p.tracks.map((t) =>
        t.id === 'track-a1' ? { ...t, muted: true } : t.id === 'track-v1' ? { ...t, solo: true } : t
      ),
    };
    const r = placeVoiceoverRecording(p, {
      mediaId: 'm-vo',
      clipId: 'c-vo',
      name: 'vo.wav',
      filePath: 'C:/vo/vo.wav',
      durationUs: 3 * US_PER_SECOND,
      startUs: 0,
    });
    assert.equal(r.project.tracks.find((t) => t.id === 'track-a1')!.muted, true);
    assert.equal(r.project.tracks.find((t) => t.id === 'track-v1')!.solo, true);
    assert.equal(r.project.tracks.find((t) => t.id === 'track-a2')!.muted, false);
  });

  it('reuses the live input meter stream only when device and processing settings match', () => {
    const base = {
      deviceId: 'mic-1',
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    };
    assert.equal(shouldReuseVoiceoverStream(null, base), false);
    assert.equal(shouldReuseVoiceoverStream({ config: base, hasLiveAudioTrack: false }, base), false);
    assert.equal(shouldReuseVoiceoverStream({ config: base, hasLiveAudioTrack: true }, base), true);
    assert.equal(
      shouldReuseVoiceoverStream({ config: base, hasLiveAudioTrack: true }, { ...base, deviceId: 'mic-2' }),
      false
    );
    assert.equal(
      shouldReuseVoiceoverStream({ config: base, hasLiveAudioTrack: true }, { ...base, noiseSuppression: true }),
      false
    );
  });
});

describe('Step C1: Real FFmpeg crash recovery & silent/empty/active-take protection', () => {
  it('excludes active takes from recoverable list and blocks Recover/Discard on active sessions', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-c1-active-'));
    try {
      const recoveryDir = path.join(tmpDir, 'recovery');
      fs.mkdirSync(recoveryDir, { recursive: true });
      const activeWebm = path.join(tmpDir, 'active.part.webm');
      const crashedWebm = path.join(tmpDir, 'crashed.part.webm');
      const emptyWebm = path.join(tmpDir, 'empty.part.webm');
      fs.writeFileSync(activeWebm, Buffer.alloc(2048, 1));
      fs.writeFileSync(crashedWebm, Buffer.alloc(2048, 2));
      fs.writeFileSync(emptyWebm, Buffer.alloc(0));

      fs.writeFileSync(
        path.join(recoveryDir, 'active123.json'),
        JSON.stringify({ id: 'active123', tempWebmPath: activeWebm, finalWavPath: path.join(tmpDir, 'active.wav'), startUs: 0, createdAtIso: '' })
      );
      fs.writeFileSync(
        path.join(recoveryDir, 'crashed456.json'),
        JSON.stringify({ id: 'crashed456', tempWebmPath: crashedWebm, finalWavPath: path.join(tmpDir, 'crashed.wav'), startUs: 5_000_000, createdAtIso: '' })
      );
      fs.writeFileSync(
        path.join(recoveryDir, 'empty789.json'),
        JSON.stringify({ id: 'empty789', tempWebmPath: emptyWebm, finalWavPath: path.join(tmpDir, 'empty.wav'), startUs: 0, createdAtIso: '' })
      );

      const activeIds = new Set(['active123']);
      const items = listRecoverableVoiceovers(recoveryDir, activeIds);
      assert.deepEqual(items.map((i) => i.id), ['crashed456']);

      const recoverActive = guardRecoverableAction('active123', activeIds, 'recover');
      assert.equal(recoverActive.ok, false);
      const discardActive = guardRecoverableAction('active123', activeIds, 'discard');
      assert.equal(discardActive.ok, false);
      assert.equal(guardRecoverableAction('crashed456', activeIds, 'recover').ok, true);
      assert.equal(guardRecoverableAction('crashed456', activeIds, 'discard').ok, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rejects silent takes with a clear warning and deletes the silent WAV file', async () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-c1-silent-'));
    try {
      const silentWebm = path.join(tmpDir, 'silent.webm');
      const silentWav = path.join(tmpDir, 'silent.wav');
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono:d=2',
          '-c:a', 'libopus', '-b:a', '64k',
          silentWebm,
        ],
        { stdio: 'pipe' }
      );
      const res = await convertOrRecoverWebmToWav(ffmpeg, silentWebm, silentWav, { rejectSilence: true });
      assert.equal(res.ok, false);
      assert.equal(res.silent, true);
      assert.ok(res.error && /silent/i.test(res.error), `Expected silence warning, got: ${res.error}`);
      assert.equal(fs.existsSync(silentWav), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('parses the real WAV data chunk (skipping LIST/INFO headers) and computes exact duration', async () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-c1-hdr-'));
    try {
      const webmPath = path.join(tmpDir, 'tone.webm');
      const outWav = path.join(tmpDir, 'tone.wav');
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2',
          '-c:a', 'libopus', '-b:a', '64k',
          webmPath,
        ],
        { stdio: 'pipe' }
      );
      const res = await convertOrRecoverWebmToWav(ffmpeg, webmPath, outWav, { rejectSilence: true });
      assert.equal(res.ok, true, res.error);
      assert.equal(res.silent, false);
      const wavBuf = fs.readFileSync(outWav);
      const stats = analyzeWavPcm16(wavBuf);
      // Confirm header offset is > 44 (FFmpeg adds LIST/INFO chunk) and durationUs matches real dataSize
      assert.ok(stats.dataOffset >= 44);
      const expectedUs = Math.round((stats.dataSize / (48000 * 2)) * 1_000_000);
      assert.equal(res.durationUs, expectedUs);
      assert.ok(stats.maxAbs > 1000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('recovers a cut-off .webm recording into a usable 48 kHz WAV with valid duration', async () => {
    const ffmpeg = findBundledFfmpeg();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-c1-crash-'));
    try {
      const webmPath = path.join(tmpDir, 'partial.webm');
      // Generate a real 4s opus WebM file, then truncate its last 10% to simulate a sudden crash
      execFileSync(
        ffmpeg,
        [
          '-y', '-hide_banner', '-loglevel', 'error',
          '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=4',
          '-c:a', 'libopus', '-b:a', '64k',
          webmPath,
        ],
        { stdio: 'pipe' }
      );
      const origSize = fs.statSync(webmPath).size;
      const buf = fs.readFileSync(webmPath);
      fs.writeFileSync(webmPath, buf.subarray(0, Math.floor(origSize * 0.85)));

      const outWav = path.join(tmpDir, 'recovered.wav');
      const res = await convertOrRecoverWebmToWav(ffmpeg, webmPath, outWav);
      assert.equal(res.ok, true, res.error);
      assert.ok(fs.existsSync(outWav) && fs.statSync(outWav).size > 10_000);
      assert.ok(res.durationUs >= 2_500_000 && res.durationUs <= 4_200_000, `Unexpected recovered durationUs: ${res.durationUs}`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
