import test from 'node:test';
import assert from 'node:assert/strict';
import {
  US_PER_SECOND,
  addClip,
  addMarker,
  addMedia,
  addSceneSwitch,
  createEmptyProject,
  createProjectHistory,
  framesToTimeUs,
  isTrackSyncLocked,
  moveClip,
  removeClip,
  rippleDeleteClip,
  snapTimeUs,
  splitClip,
  trimClip,
  validateProject,
} from '../../shared/editor';

function makeSeedProject() {
  let proj = createEmptyProject({
    id: 'proj-tl',
    name: 'Timeline Test',
    nowIso: '2026-12-26T11:00:00.000Z',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
  });
  proj = addMedia(proj, {
    id: 'm-1',
    name: 'Main.mp4',
    filePath: 'C:\\Videos\\Main.mp4',
    kind: 'video',
    durationUs: 30 * US_PER_SECOND,
    fps: { num: 30, den: 1 },
    hasAudio: true,
  });
  proj = addClip(proj, {
    id: 'c-1',
    trackId: 'track-v1',
    mediaId: 'm-1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 10 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  proj = addClip(proj, {
    id: 'c-2',
    trackId: 'track-v1',
    mediaId: 'm-1',
    timelineStartUs: 10 * US_PER_SECOND,
    sourceInUs: 10 * US_PER_SECOND,
    sourceOutUs: 20 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  proj = addClip(proj, {
    id: 'c-3',
    trackId: 'track-v2',
    mediaId: 'm-1',
    timelineStartUs: 10 * US_PER_SECOND,
    sourceInUs: 0,
    sourceOutUs: 5 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return proj;
}

test('snapTimeUs snaps within threshold and ignores distant candidates', () => {
  const candidates = [0, 5_000_000, 10_000_000];
  assert.deepEqual(snapTimeUs(5_120_000, candidates, 250_000), { timeUs: 5_000_000, snapped: true });
  assert.deepEqual(snapTimeUs(4_900_000, candidates, 250_000), { timeUs: 5_000_000, snapped: true });
  assert.deepEqual(snapTimeUs(7_000_000, candidates, 250_000), { timeUs: 7_000_000, snapped: false });
});

test('rippleDeleteClip syncs all syncLocked tracks, splits long clips, updates markers/scenes, and leaves music untouched', () => {
  let proj = makeSeedProject();

  // Verify defaults: V1/V2/A1 syncLocked=true, A2 Music syncLocked=false
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-v1')!), true);
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-v2')!), true);
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-a1')!), true);
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-a2')!), false);

  // Add a target clip on V1 from 5s..10s (replace c-1 with 0..5 + target 5..10)
  proj = trimClip(proj, 'c-1', 0, 5 * US_PER_SECOND);
  proj = addClip(proj, {
    id: 'c-del',
    trackId: 'track-v1',
    mediaId: 'm-1',
    timelineStartUs: 5 * US_PER_SECOND,
    sourceInUs: 5 * US_PER_SECOND,
    sourceOutUs: 10 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Replace c-3 on V2 with a LONG clip spanning 2s..18s (crosses deleted range 5s..10s!)
  proj = removeClip(proj, 'c-3');
  proj = addClip(proj, {
    id: 'c-long-v2',
    trackId: 'track-v2',
    mediaId: 'm-1',
    timelineStartUs: 2 * US_PER_SECOND,
    sourceInUs: 1 * US_PER_SECOND, // offset source in-point
    sourceOutUs: 17 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Clip on A1 crossing only the START (3s..7s -> trimmed to 3s..5s)
  proj = addClip(proj, {
    id: 'c-cross-start',
    trackId: 'track-a1',
    mediaId: 'm-1',
    timelineStartUs: 3 * US_PER_SECOND,
    sourceInUs: 0,
    sourceOutUs: 4 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Clip on A1 crossing only the END (8s..14s -> trimmed left & moved to 5s..9s)
  proj = addClip(proj, {
    id: 'c-cross-end',
    trackId: 'track-a1',
    mediaId: 'm-1',
    timelineStartUs: 8 * US_PER_SECOND,
    sourceInUs: 2 * US_PER_SECOND,
    sourceOutUs: 8 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Unsynced background music on A2 (0s..20s -> must NOT be split or shifted!)
  proj = addClip(proj, {
    id: 'c-bgm',
    trackId: 'track-a2',
    mediaId: 'm-1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 20 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });

  // Markers: before (2s), inside (7s -> removed), after (15s -> shifted to 10s)
  proj = addMarker(proj, { id: 'mk-before', timeUs: 2 * US_PER_SECOND, label: 'Keep' });
  proj = addMarker(proj, { id: 'mk-in', timeUs: 7 * US_PER_SECOND, label: 'Drop' });
  proj = addMarker(proj, { id: 'mk-after', timeUs: 15 * US_PER_SECOND, label: 'Shift' });

  // Scene switches: scene-1 at 0s, scene-2 at 7s (inside deleted range -> moves to cut point 5s!), scene-3 at 15s (shifts to 10s)
  proj = addSceneSwitch(proj, { id: 'sw-1', timeUs: 0, sceneId: 'scene-1', sceneName: 'Cam 1' });
  proj = addSceneSwitch(proj, { id: 'sw-2', timeUs: 7 * US_PER_SECOND, sceneId: 'scene-2', sceneName: 'Cam 2' });
  proj = addSceneSwitch(proj, { id: 'sw-3', timeUs: 15 * US_PER_SECOND, sceneId: 'scene-3', sceneName: 'Screen' });

  // Wrap in history to verify it is ONE undo step
  const history = createProjectHistory(proj);
  const beforeSnap = JSON.stringify(history.current());
  const after = history.apply(rippleDeleteClip(history.current(), 'c-del'));

  assert.equal(after.clips.find((c) => c.id === 'c-del'), undefined);
  // V1 c-2 shifts left from 10s -> 5s
  assert.equal(after.clips.find((c) => c.id === 'c-2')?.timelineStartUs, 5 * US_PER_SECOND);

  // V2 long clip split cleanly around 5s..10s
  const longLeft = after.clips.find((c) => c.id === 'c-long-v2')!;
  const longRight = after.clips.find((c) => c.id === 'c-long-v2-r')!;
  assert.equal(longLeft.timelineStartUs, 2 * US_PER_SECOND);
  assert.equal(longLeft.sourceInUs, 1 * US_PER_SECOND);
  assert.equal(longLeft.sourceOutUs, 4 * US_PER_SECOND); // kept 3s (2..5)
  assert.equal(longRight.timelineStartUs, 5 * US_PER_SECOND);
  assert.equal(longRight.sourceInUs, 9 * US_PER_SECOND); // skipped 5s (5..10) -> 1 + 8 = 9s
  assert.equal(longRight.sourceOutUs, 17 * US_PER_SECOND);

  // A1 crossing clips trimmed accurately
  const crossStart = after.clips.find((c) => c.id === 'c-cross-start')!;
  assert.equal(crossStart.sourceInUs, 0);
  assert.equal(crossStart.sourceOutUs, 2 * US_PER_SECOND);
  const crossEnd = after.clips.find((c) => c.id === 'c-cross-end')!;
  assert.equal(crossEnd.timelineStartUs, 5 * US_PER_SECOND);
  assert.equal(crossEnd.sourceInUs, 4 * US_PER_SECOND); // skipped 2s (8..10) -> 2 + 2 = 4s
  assert.equal(crossEnd.sourceOutUs, 8 * US_PER_SECOND);

  // A2 background music completely untouched
  const bgm = after.clips.find((c) => c.id === 'c-bgm')!;
  assert.equal(bgm.timelineStartUs, 0);
  assert.equal(bgm.sourceInUs, 0);
  assert.equal(bgm.sourceOutUs, 20 * US_PER_SECOND);

  // Markers updated
  assert.deepEqual(
    after.markers.map((m) => ({ id: m.id, timeUs: m.timeUs })),
    [
      { id: 'mk-before', timeUs: 2 * US_PER_SECOND },
      { id: 'mk-after', timeUs: 10 * US_PER_SECOND },
    ]
  );

  // Scene switches preserve correct active scene (scene-2) at cut point 5s
  assert.deepEqual(
    after.sceneSwitches.map((s) => ({ sceneId: s.sceneId, timeUs: s.timeUs })),
    [
      { sceneId: 'scene-1', timeUs: 0 },
      { sceneId: 'scene-2', timeUs: 5 * US_PER_SECOND },
      { sceneId: 'scene-3', timeUs: 10 * US_PER_SECOND },
    ]
  );

  assert.equal(validateProject(after).valid, true);

  // Single undo step restores exact prior state
  assert.equal(history.depth().past, 1);
  assert.equal(JSON.stringify(history.undo()), beforeSnap);
});

test('older project files without syncLocked still validate and apply default sync behavior', () => {
  const proj = makeSeedProject();
  for (const track of proj.tracks) {
    delete (track as Partial<typeof track>).syncLocked;
  }
  assert.equal(validateProject(proj).valid, true);
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-v1')!), true);
  assert.equal(isTrackSyncLocked(proj.tracks.find((t) => t.id === 'track-a2')!), false);
});

test('splitClip supports cuts at the exact first and last frame and rejects out-of-bounds edges', () => {
  const proj = makeSeedProject();
  const fps30 = { num: 30, den: 1 };
  const oneFrameUs = framesToTimeUs(1, fps30); // 33333 us
  const lastFrameUs = 10 * US_PER_SECOND - oneFrameUs;

  // Reject split exactly at clip start (0) and clip end (10s)
  assert.throws(() => splitClip(proj, 'c-1', 0, 'c-bad-start'), /strictly inside/);
  assert.throws(() => splitClip(proj, 'c-1', 10 * US_PER_SECOND, 'c-bad-end'), /strictly inside/);

  // First frame cut (at frame 1)
  const splitFirst = splitClip(proj, 'c-1', oneFrameUs, 'c-after-first');
  const firstLeft = splitFirst.clips.find((c) => c.id === 'c-1')!;
  const firstRight = splitFirst.clips.find((c) => c.id === 'c-after-first')!;
  assert.equal(firstLeft.sourceOutUs - firstLeft.sourceInUs, oneFrameUs);
  assert.equal(firstRight.timelineStartUs, oneFrameUs);
  assert.equal(validateProject(splitFirst).valid, true);

  // Last frame cut (1 frame before end)
  const splitLast = splitClip(proj, 'c-1', lastFrameUs, 'c-last-frame');
  const lastLeft = splitLast.clips.find((c) => c.id === 'c-1')!;
  const lastRight = splitLast.clips.find((c) => c.id === 'c-last-frame')!;
  assert.equal(lastLeft.sourceOutUs, lastFrameUs);
  assert.equal(lastRight.sourceOutUs - lastRight.sourceInUs, oneFrameUs);
  assert.equal(validateProject(splitLast).valid, true);
});

test('undo and redo preserve exact project state across split, trim, move, delete, and ripple delete', () => {
  const initial = makeSeedProject();
  const history = createProjectHistory(initial);
  const s0 = JSON.stringify(history.current());

  const s1Proj = splitClip(history.current(), 'c-1', 5 * US_PER_SECOND, 'c-1b', '2026-12-26T11:00:01.000Z');
  history.apply(s1Proj);
  const s1 = JSON.stringify(history.current());

  const s2Proj = trimClip(history.current(), 'c-1b', 6 * US_PER_SECOND, 10 * US_PER_SECOND, '2026-12-26T11:00:02.000Z');
  history.apply(s2Proj);
  const s2 = JSON.stringify(history.current());

  const s3Proj = moveClip(history.current(), 'c-3', 12 * US_PER_SECOND, undefined, '2026-12-26T11:00:03.000Z');
  history.apply(s3Proj);
  const s3 = JSON.stringify(history.current());

  const s4Proj = rippleDeleteClip(history.current(), 'c-1', '2026-12-26T11:00:04.000Z');
  history.apply(s4Proj);
  const s4 = JSON.stringify(history.current());

  const s5Proj = removeClip(history.current(), 'c-3', '2026-12-26T11:00:05.000Z');
  history.apply(s5Proj);
  const s5 = JSON.stringify(history.current());

  assert.equal(JSON.stringify(history.undo()), s4);
  assert.equal(JSON.stringify(history.undo()), s3);
  assert.equal(JSON.stringify(history.undo()), s2);
  assert.equal(JSON.stringify(history.undo()), s1);
  assert.equal(JSON.stringify(history.undo()), s0);

  assert.equal(JSON.stringify(history.redo()), s1);
  assert.equal(JSON.stringify(history.redo()), s2);
  assert.equal(JSON.stringify(history.redo()), s3);
  assert.equal(JSON.stringify(history.redo()), s4);
  assert.equal(JSON.stringify(history.redo()), s5);
});

test('multiple drag or trim updates inside one gesture collapse into a single undo step', () => {
  const initial = makeSeedProject();
  const history = createProjectHistory(initial);
  const beforeSnap = JSON.stringify(history.current());

  // Simulate dragging clip c-3 across 5 mousemove ticks
  history.beginGesture();
  for (let i = 1; i <= 5; i++) {
    history.updateGesture(moveClip(history.current(), 'c-3', 10 * US_PER_SECOND + i * 200_000));
  }
  const afterDrag = history.commitGesture();
  assert.equal(history.depth().past, 1);
  assert.equal(afterDrag.clips.find((c) => c.id === 'c-3')?.timelineStartUs, 11 * US_PER_SECOND);

  // Simulate trimming clip c-1 across 4 mousemove ticks
  history.beginGesture();
  for (let i = 1; i <= 4; i++) {
    history.updateGesture(trimClip(history.current(), 'c-1', i * 100_000, 10 * US_PER_SECOND));
  }
  const afterTrim = history.commitGesture();
  assert.equal(history.depth().past, 2);
  assert.equal(afterTrim.clips.find((c) => c.id === 'c-1')?.sourceInUs, 400_000);

  // One undo reverts the entire trim gesture; second undo reverts the entire drag gesture
  assert.equal(JSON.stringify(history.undo()), JSON.stringify(afterDrag));
  assert.equal(JSON.stringify(history.undo()), beforeSnap);
  assert.equal(history.canUndo(), false);
});
