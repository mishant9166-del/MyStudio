import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  PROJECT_SCHEMA_VERSION,
  US_PER_SECOND,
  addClip,
  addMarker,
  addMedia,
  addSceneSwitch,
  addTrack,
  assertTimeUs,
  clearAutosave,
  createEmptyProject,
  createProjectHistory,
  formatTimeUs,
  framesToTimeUs,
  listRecoverableProjects,
  loadProject,
  moveClip,
  readAutosave,
  removeClip,
  removeMarker,
  removeMedia,
  removeSceneSwitch,
  removeTrack,
  saveProject,
  setMediaSyncOffset,
  setTrackSyncOffset,
  splitClip,
  timeUsToFrames,
  trimClip,
  validateProject,
  writeAutosave,
} from '../../shared/editor';

test('exact integer microsecond math converts frames accurately without float drift', () => {
  assert.equal(framesToTimeUs(30, { num: 30, den: 1 }), US_PER_SECOND);
  assert.equal(timeUsToFrames(US_PER_SECOND, { num: 30, den: 1 }), 30);

  // NTSC 29.97 fps (30000/1001) exact round-trip for 1000 frames
  const ntsc = { num: 30000, den: 1001 };
  const us = framesToTimeUs(1000, ntsc);
  assert.equal(Number.isInteger(us), true);
  assert.equal(timeUsToFrames(us, ntsc), 1000);

  assert.equal(formatTimeUs(3_661_250_000), '01:01:01.250');
  assert.equal(formatTimeUs(65_005_000), '01:05.005');

  assert.throws(() => assertTimeUs(1.5), /safe integer/);
  assert.throws(() => assertTimeUs(-1), /negative/);
  assert.throws(() => assertTimeUs(Number.NaN), /safe integer/);
});

test('all media, track, clip, trim, move, split, marker, and sceneSwitch operations keep project valid', () => {
  let proj = createEmptyProject({
    id: 'proj-1',
    name: 'Demo Edit',
    nowIso: '2026-12-26T10:00:00.000Z',
  });

  proj = addMedia(proj, {
    id: 'm-1',
    name: 'Recording 1.mp4',
    filePath: 'C:\\Videos\\Recording 1.mp4',
    kind: 'video',
    durationUs: 60 * US_PER_SECOND,
    width: 1920,
    height: 1080,
    fps: { num: 30, den: 1 },
    hasAudio: true,
  });

  proj = addTrack(proj, {
    id: 'track-v3',
    name: 'V3 B-Roll',
    kind: 'video',
    muted: false,
    locked: false,
    volumeTenthsDb: 0,
    syncOffsetUs: 0,
  });

  proj = addClip(proj, {
    id: 'c-1',
    trackId: 'track-v1',
    mediaId: 'm-1',
    timelineStartUs: 0,
    sourceInUs: 2 * US_PER_SECOND,
    sourceOutUs: 22 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Trim
  proj = trimClip(proj, 'c-1', 4 * US_PER_SECOND, 20 * US_PER_SECOND);
  assert.equal(proj.clips[0].sourceInUs, 4 * US_PER_SECOND);
  assert.equal(proj.clips[0].sourceOutUs, 20 * US_PER_SECOND);

  // Move to track-v3 at 5s
  proj = moveClip(proj, 'c-1', 5 * US_PER_SECOND, 'track-v3');
  assert.equal(proj.clips[0].timelineStartUs, 5 * US_PER_SECOND);
  assert.equal(proj.clips[0].trackId, 'track-v3');

  // Split at 11s on timeline (6s into clip -> source 10s)
  proj = splitClip(proj, 'c-1', 11 * US_PER_SECOND, 'c-2');
  assert.equal(proj.clips.length, 2);
  assert.equal(proj.clips[0].sourceOutUs, 10 * US_PER_SECOND);
  assert.equal(proj.clips[1].timelineStartUs, 11 * US_PER_SECOND);
  assert.equal(proj.clips[1].sourceInUs, 10 * US_PER_SECOND);

  // Markers & scene switches
  proj = addMarker(proj, { id: 'mk-1', timeUs: 11 * US_PER_SECOND, label: 'Intro cut' });
  proj = addSceneSwitch(proj, {
    id: 'sw-1',
    timeUs: 15 * US_PER_SECOND,
    sceneId: 'scene-2',
    sceneName: 'Screen Share',
  });
  assert.equal(validateProject(proj).valid, true);

  // Remove items
  proj = removeMarker(proj, 'mk-1');
  proj = removeSceneSwitch(proj, 'sw-1');
  proj = removeClip(proj, 'c-2');
  proj = removeTrack(proj, 'track-v3');
  proj = removeMedia(proj, 'm-1');
  assert.equal(proj.clips.length, 0);
  assert.equal(proj.media.length, 0);
  assert.equal(validateProject(proj).valid, true);
});

test('undo and redo restore byte-for-byte identical project snapshots', () => {
  const base = createEmptyProject({
    id: 'proj-undo',
    name: 'Undo Test',
    nowIso: '2026-12-26T10:00:00.000Z',
  });
  const history = createProjectHistory(base);
  const snap0 = JSON.stringify(history.current());

  const step1 = addMedia(
    history.current(),
    { id: 'm-1', name: 'A.mp4', filePath: 'A.mp4', kind: 'video', durationUs: 10 * US_PER_SECOND },
    '2026-12-26T10:00:01.000Z'
  );
  history.apply(step1);
  const snap1 = JSON.stringify(history.current());

  const step2 = addMarker(
    history.current(),
    { id: 'mk-1', timeUs: 3 * US_PER_SECOND, label: 'Best moment' },
    '2026-12-26T10:00:02.000Z'
  );
  history.apply(step2);
  const snap2 = JSON.stringify(history.current());

  assert.equal(history.canUndo(), true);
  assert.equal(JSON.stringify(history.undo()), snap1);
  assert.equal(JSON.stringify(history.undo()), snap0);
  assert.equal(history.canUndo(), false);

  assert.equal(history.canRedo(), true);
  assert.equal(JSON.stringify(history.redo()), snap1);
  assert.equal(JSON.stringify(history.redo()), snap2);
  assert.equal(history.canRedo(), false);
});

test('save, reopen, autosave, and crash recovery keep project identical without touching source file', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-project-test-'));
  try {
    const sourcePath = path.join(tempRoot, 'source.mp4');
    const sourceBytes = Buffer.from('fake-source-recording-bytes');
    fs.writeFileSync(sourcePath, sourceBytes);

    let proj = createEmptyProject({
      id: 'proj-save',
      name: 'Roundtrip Project',
      nowIso: '2026-12-26T10:00:00.000Z',
    });
    proj = addMedia(
      proj,
      { id: 'm-1', name: 'source.mp4', filePath: sourcePath, kind: 'video', durationUs: 30 * US_PER_SECOND },
      '2026-12-26T10:00:01.000Z'
    );
    proj = addClip(
      proj,
      {
        id: 'c-1',
        trackId: 'track-v1',
        mediaId: 'm-1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 15 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      },
      '2026-12-26T10:00:02.000Z'
    );

    const projectFile = path.join(tempRoot, 'edit.mystudio.json');
    const recoveryDir = path.join(tempRoot, 'recovery');

    // Save and reopen
    saveProject(projectFile, proj);
    const reopened = loadProject(projectFile);
    assert.deepEqual(reopened, proj);
    assert.equal(reopened.schemaVersion, PROJECT_SCHEMA_VERSION);

    // Autosave + simulated crash recovery
    const unsavedEdit = addMarker(
      reopened,
      { id: 'mk-crash', timeUs: 5 * US_PER_SECOND, label: 'Recovered marker' },
      '2026-12-26T10:05:00.000Z'
    );
    writeAutosave(recoveryDir, unsavedEdit);
    assert.equal(listRecoverableProjects(recoveryDir).length, 1);

    const recovered = readAutosave(recoveryDir, proj.id);
    assert.deepEqual(recovered, unsavedEdit);

    clearAutosave(recoveryDir, proj.id);
    assert.equal(readAutosave(recoveryDir, proj.id), null);

    // Confirm source recording was never modified or overwritten
    assert.deepEqual(fs.readFileSync(sourcePath), sourceBytes);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('loadProject and validation report clear errors for corrupt, missing, or unsupported files', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-project-err-'));
  try {
    const missing = path.join(tempRoot, 'nope.mystudio.json');
    assert.throws(() => loadProject(missing), /not found/);

    const corrupt = path.join(tempRoot, 'corrupt.mystudio.json');
    fs.writeFileSync(corrupt, '{bad json', 'utf8');
    assert.throws(() => loadProject(corrupt), /corrupted/);

    const future = path.join(tempRoot, 'future.mystudio.json');
    const badProj = { ...createEmptyProject({ id: 'p', name: 'Future' }), schemaVersion: 999 };
    fs.writeFileSync(future, JSON.stringify(badProj), 'utf8');
    assert.throws(() => loadProject(future), /Unsupported project schemaVersion: 999/);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('supports 4+ video source tracks and multiple audio tracks with exact signed sync offsets', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-multicam-test-'));
  try {
    let proj = createEmptyProject({
      id: 'proj-multicam',
      name: '4-Camera Session',
      nowIso: '2026-12-26T10:00:00.000Z',
    });

    // Add 2 extra video tracks (total 4: V1, V2, V3, V4) and 1 extra audio track (total 3: A1, A2, A3)
    proj = addTrack(proj, {
      id: 'track-v3',
      name: 'V3 Cam 3',
      kind: 'video',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: 0,
    });
    proj = addTrack(proj, {
      id: 'track-v4',
      name: 'V4 Screen Capture',
      kind: 'video',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: -45_000, // -45 ms earlier
    });
    proj = addTrack(proj, {
      id: 'track-a3',
      name: 'A3 Guest Mic',
      kind: 'audio',
      muted: false,
      locked: false,
      volumeTenthsDb: 0,
      syncOffsetUs: 120_000, // +120 ms later
    });

    const videoTracks = proj.tracks.filter((t) => t.kind === 'video');
    const audioTracks = proj.tracks.filter((t) => t.kind === 'audio');
    assert.equal(videoTracks.length, 4);
    assert.equal(audioTracks.length, 3);

    // Register 4 video sources with distinct signed sync offsets
    const offsetsUs = [0, 33_000, -16_500, 80_000];
    const trackIds = ['track-v1', 'track-v2', 'track-v3', 'track-v4'];
    for (let i = 0; i < 4; i++) {
      const mediaId = `cam-${i + 1}`;
      proj = addMedia(proj, {
        id: mediaId,
        name: `Camera ${i + 1}.mp4`,
        filePath: `C:\\Videos\\Camera ${i + 1}.mp4`,
        kind: 'video',
        durationUs: 120 * US_PER_SECOND,
        syncOffsetUs: offsetsUs[i],
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
      });
      proj = addClip(proj, {
        id: `clip-${i + 1}`,
        trackId: trackIds[i],
        mediaId,
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 60 * US_PER_SECOND,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });
    }

    // Update offsets dynamically and confirm float offsets are rejected
    proj = setMediaSyncOffset(proj, 'cam-1', -25_000);
    proj = setTrackSyncOffset(proj, 'track-v2', 66_000);
    assert.throws(() => setMediaSyncOffset(proj, 'cam-1', 12.5), /safe integer/);
    assert.throws(() => setTrackSyncOffset(proj, 'track-v2', 1.1), /safe integer/);

    assert.equal(validateProject(proj).valid, true);

    // Save & reopen preserves all 4 video tracks, 3 audio tracks, and every sync offset
    const filePath = path.join(tempRoot, 'multicam.mystudio.json');
    saveProject(filePath, proj);
    const reopened = loadProject(filePath);
    assert.deepEqual(reopened, proj);
    assert.equal(reopened.media.find((m) => m.id === 'cam-1')?.syncOffsetUs, -25_000);
    assert.equal(reopened.media.find((m) => m.id === 'cam-2')?.syncOffsetUs, 33_000);
    assert.equal(reopened.media.find((m) => m.id === 'cam-3')?.syncOffsetUs, -16_500);
    assert.equal(reopened.media.find((m) => m.id === 'cam-4')?.syncOffsetUs, 80_000);
    assert.equal(reopened.tracks.find((t) => t.id === 'track-v2')?.syncOffsetUs, 66_000);
    assert.equal(reopened.tracks.find((t) => t.id === 'track-v4')?.syncOffsetUs, -45_000);
    assert.equal(reopened.tracks.find((t) => t.id === 'track-a3')?.syncOffsetUs, 120_000);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
