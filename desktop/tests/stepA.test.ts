import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  addTextOverlay,
  applySilenceCuts,
  buildGraphicsAssFromProject,
  clampMoveStartNoOverlap,
  clampTrimNoOverlap,
  computeOverlayPlacement,
  createDefaultTextOverlay,
  createEmptyProject,
  createProjectHistory,
  findNextAvailableSlotUs,
  findOverlappingClipPairs,
  loadProject,
  moveClip,
  removeClip,
  removeMedia,
  rippleDeleteClip,
  saveProject,
  setTransition,
  trimClip,
  updateTextOverlay,
  US_PER_SECOND,
  validateProject,
  writeAutosave,
} from '../../shared/editor';

function makeTwoClipProject() {
  let p = createEmptyProject({
    id: 'p-step-a',
    name: 'Step A Test',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'a.mp4',
    filePath: 'C:/videos/a.mp4',
    kind: 'video',
    durationUs: 12 * US_PER_SECOND,
    width: 1920,
    height: 1080,
    fps: { num: 30, den: 1 },
    hasAudio: false,
  });
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 4 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  p = addClip(p, {
    id: 'c2',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 4 * US_PER_SECOND,
    sourceInUs: 4 * US_PER_SECOND,
    sourceOutUs: 8 * US_PER_SECOND,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Step A: Library retention, single-step undo removeMedia & overlap prevention', () => {
  it('removeClip keeps media in library; removeMedia prunes referencing clips & transitions and undoes in 1 step', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepa-rm-'));
    try {
      let p = makeTwoClipProject();
      p = setTransition(p, {
        id: 'tr-1',
        trackId: 'track-v1',
        fromClipId: 'c1',
        toClipId: 'c2',
        type: 'cross-dissolve',
        durationUs: 400_000,
      });

      const afterClipDel = removeClip(p, 'c1');
      assert.equal(afterClipDel.media.length, 1);
      assert.equal(afterClipDel.clips.length, 1);

      const history = createProjectHistory(p);
      history.apply(removeMedia(history.current(), 'm1'));
      assert.equal(history.current().media.length, 0);
      assert.equal(history.current().clips.length, 0);
      assert.equal(history.current().transitions?.length ?? 0, 0);
      // Autosave succeeds after removeMedia
      writeAutosave(tmpDir, history.current());

      // Single Ctrl+Z restores media, clips, AND transitions together!
      const undone = history.undo();
      assert.equal(undone.media.length, 1);
      assert.equal(undone.clips.length, 2);
      assert.equal(undone.transitions?.length ?? 0, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('prevents same-track overlaps on moveClip, trimClip, and addClip/drop', () => {
    const p = makeTwoClipProject();

    // moveClip clamps c2 forward to touching edge of c1 (4s), never overlapping at 2s
    const movedStart = clampMoveStartNoOverlap(p.clips, 'c2', 'track-v1', 2 * US_PER_SECOND);
    assert.equal(movedStart, 4 * US_PER_SECOND);
    const moved = moveClip(p, 'c2', 2 * US_PER_SECOND);
    assert.equal(findOverlappingClipPairs(moved.clips).length, 0);
    assert.equal(moved.clips.find((c) => c.id === 'c2')!.timelineStartUs, 4 * US_PER_SECOND);

    // trimClip clamps c1 out-point to c2 start (4s), never extending to 7s
    const clampedTrim = clampTrimNoOverlap(p.clips, 'c1', 0, 7 * US_PER_SECOND);
    assert.equal(clampedTrim.sourceOutUs, 4 * US_PER_SECOND);
    const trimmed = trimClip(p, 'c1', 0, 7 * US_PER_SECOND);
    assert.equal(findOverlappingClipPairs(trimmed.clips).length, 0);

    // findNextAvailableSlotUs avoids overlap when dropping at 1s
    const slot = findNextAvailableSlotUs(p.clips, 'track-v1', 3 * US_PER_SECOND, 1 * US_PER_SECOND);
    assert.equal(slot, 8 * US_PER_SECOND);
  });

  it('ripple delete, silence cuts, and transitions create zero overlaps', () => {
    let p = makeTwoClipProject();
    p = addClip(p, {
      id: 'c3',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 8 * US_PER_SECOND,
      sourceInUs: 8 * US_PER_SECOND,
      sourceOutUs: 12 * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
    p = setTransition(p, {
      id: 'tr-1-2',
      trackId: 'track-v1',
      fromClipId: 'c1',
      toClipId: 'c2',
      type: 'cross-dissolve',
      durationUs: 400_000,
    });

    const afterRipple = rippleDeleteClip(p, 'c2');
    assert.equal(findOverlappingClipPairs(afterRipple.clips).length, 0);

    const afterSilence = applySilenceCuts(
      p,
      [
        {
          id: 's1',
          startUs: 2 * US_PER_SECOND,
          endUs: 3 * US_PER_SECOND,
          durationUs: US_PER_SECOND,
          hasSpeechConflict: false,
          conflictTrackNames: [],
          remove: true,
        },
      ],
      'track-v1'
    );
    assert.equal(findOverlappingClipPairs(afterSilence.clips).length, 0);
  });

  it('opens, saves, and warns on legacy projects with overlapping clips without moving them silently', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepa-legacy-'));
    try {
      const p = makeTwoClipProject();
      // Force legacy overlapping state directly
      p.clips[1] = { ...p.clips[1], timelineStartUs: 2 * US_PER_SECOND };
      assert.equal(validateProject(p).valid, true);
      assert.equal(findOverlappingClipPairs(p.clips).length, 1);

      const filePath = path.join(tmpDir, 'legacy-overlap.mystudio.json');
      saveProject(filePath, p);
      const loaded = loadProject(filePath);
      // Clips must NOT be silently moved!
      assert.equal(loaded.clips[1].timelineStartUs, 2 * US_PER_SECOND);
      assert.equal(findOverlappingClipPairs(loaded.clips).length, 1);

      // Nudging c2 slightly while already overlapping c1 must NOT jump abruptly to 4s
      const nudged = moveClip(loaded, 'c2', 2_200_000);
      assert.equal(nudged.clips.find((c) => c.id === 'c2')!.timelineStartUs, 2 * US_PER_SECOND);

      // Dragging c2 to a genuinely clear spot (5s) works cleanly
      const cleared = moveClip(loaded, 'c2', 5 * US_PER_SECOND);
      assert.equal(cleared.clips.find((c) => c.id === 'c2')!.timelineStartUs, 5 * US_PER_SECOND);
      assert.equal(findOverlappingClipPairs(cleared.clips).length, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('removeMedia never deletes the source file on disk', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepa-disk-'));
    try {
      const diskFile = path.join(tmpDir, 'source.mp4');
      fs.writeFileSync(diskFile, Buffer.from('test-media-bytes'));
      let p = createEmptyProject({ id: 'p-disk', name: 'Disk Safety' });
      p = addMedia(p, {
        id: 'm-disk',
        name: 'source.mp4',
        filePath: diskFile,
        kind: 'video',
        durationUs: 2 * US_PER_SECOND,
      });
      const after = removeMedia(p, 'm-disk');
      assert.equal(after.media.length, 0);
      assert.equal(fs.existsSync(diskFile), true);
      assert.equal(fs.readFileSync(diskFile, 'utf8'), 'test-media-bytes');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

describe('Step A: Titles default locked, custom X/Y parity (16:9 & 9:16), no outline in export', () => {
  it('starts new titles locked by default and keeps old titles with no locked field locked', () => {
    const title = createDefaultTextOverlay({ id: 'ov1', template: 'title', timelineStartUs: 0 });
    assert.equal(title.locked, true);

    const legacyTitle = { ...title };
    delete legacyTitle.locked;
    const p = addTextOverlay(createEmptyProject({ id: 'p-old-ov', name: 'Legacy Title' }), legacyTitle);
    assert.equal(validateProject(p).valid, true);
    // Both EditorPreview and TitlesPanel treat `ov.locked !== false` as locked
    assert.equal(p.textOverlays![0].locked !== false, true);
  });

  it('treats one full title drag as a single undo step', () => {
    const base = addTextOverlay(
      createEmptyProject({ id: 'p-drag-undo', name: 'Drag Undo' }),
      { ...createDefaultTextOverlay({ id: 'ov1', template: 'title', timelineStartUs: 0 }), locked: false }
    );
    const history = createProjectHistory(base);
    history.beginGesture();
    history.updateGesture(updateTextOverlay(history.current(), 'ov1', { position: 'custom', customXbp: 3000, customYbp: 4000 }));
    history.updateGesture(updateTextOverlay(history.current(), 'ov1', { position: 'custom', customXbp: 3500, customYbp: 4200 }));
    history.updateGesture(updateTextOverlay(history.current(), 'ov1', { position: 'custom', customXbp: 4000, customYbp: 4500 }));
    history.commitGesture();

    assert.equal(history.current().textOverlays![0].customXbp, 4000);
    assert.equal(history.current().textOverlays![0].customYbp, 4500);

    // A single Ctrl+Z reverts the entire drag back to initial position
    const undone = history.undo();
    assert.equal(undone.textOverlays![0].position, 'center');
    assert.equal(undone.textOverlays![0].customXbp, undefined);
    assert.equal(history.canUndo(), false);
  });

  it('persists custom X/Y and locked state across save and reopen', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stepa-xy-'));
    try {
      const ov = {
        ...createDefaultTextOverlay({ id: 'ov-xy', template: 'title', timelineStartUs: 0 }),
        position: 'custom' as const,
        customXbp: 2750,
        customYbp: 6250,
        locked: false,
      };
      const p = addTextOverlay(createEmptyProject({ id: 'p-xy', name: 'XY Save' }), ov);
      const filePath = path.join(tmpDir, 'xy.mystudio.json');
      saveProject(filePath, p);
      const loaded = loadProject(filePath);
      const loadedOv = loaded.textOverlays![0];
      assert.equal(loadedOv.position, 'custom');
      assert.equal(loadedOv.customXbp, 2750);
      assert.equal(loadedOv.customYbp, 6250);
      assert.equal(loadedOv.locked, false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates customXbp/customYbp and matches preview placement & ASS export in both 16:9 and 9:16 without outline', () => {
    for (const [w, h] of [
      [1920, 1080],
      [1080, 1920],
    ] as const) {
      let p = createEmptyProject({ id: `p-ov-${w}`, name: 'Title Custom', settings: { width: w, height: h, fps: { num: 30, den: 1 } } });
      const ov = {
        ...createDefaultTextOverlay({ id: 'ov1', template: 'title', timelineStartUs: 0 }),
        text: 'Custom Title',
        position: 'custom' as const,
        customXbp: 2500,
        customYbp: 3000,
      };
      p = addTextOverlay(p, ov);
      assert.equal(validateProject(p).valid, true);

      const placement = computeOverlayPlacement(ov, w, h, false);
      const expectedX = Math.round((2500 / 10000) * w);
      const expectedY = Math.round((3000 / 10000) * h);
      assert.equal(placement.x, expectedX);
      assert.equal(placement.y, expectedY);

      const ass = buildGraphicsAssFromProject(p, w, h, { captionsActive: false });
      assert.ok(ass.includes(`\\pos(${expectedX},${expectedY})`), `ASS missing matching pos for ${w}x${h}:\n${ass}`);
      assert.ok(!ass.toLowerCase().includes('outline-box'));
      assert.ok(!ass.includes('#1D5FE0'));
    }
  });
});
