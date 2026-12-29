import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addClip,
  addMedia,
  createEmptyProject,
  createProjectHistory,
  createTrackForType,
  removeTrack,
  renameTrack,
  validateProject,
} from '../../shared/editor/index';

function findTimelineTsx(): string {
  const candidates = [
    path.resolve(process.cwd(), 'desktop/renderer/src/editor/EditorTimeline.tsx'),
    path.resolve(process.cwd(), 'renderer/src/editor/EditorTimeline.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate EditorTimeline.tsx');
}

describe('Batch 0 — Item 3: protect all four default tracks from deletion', () => {
  it('blocks removing track-v1, track-v2, track-a1 and track-a2 in removeTrack(), even after renaming', () => {
    let proj = createEmptyProject({ id: 'p-protect', name: 'Protect Default Tracks' });
    const defaults = ['track-v2', 'track-v1', 'track-a1', 'track-a2'];

    for (const trackId of defaults) {
      assert.throws(() => removeTrack(proj, trackId), /cannot be removed/i);
    }

    // Renaming a default track must NOT remove protection (protected by ID)
    proj = renameTrack(proj, 'track-v2', 'Custom Overlay');
    proj = renameTrack(proj, 'track-v1', 'Camera A');
    proj = renameTrack(proj, 'track-a1', 'Host Mic');
    proj = renameTrack(proj, 'track-a2', 'BG Bed');

    for (const trackId of defaults) {
      assert.throws(() => removeTrack(proj, trackId), /cannot be removed/i);
    }
  });

  it('allows deleting an added track with clips and restores both track and clips in one Undo step', () => {
    let proj = createEmptyProject({ id: 'p-added', name: 'Added Track Undo' });
    proj = addMedia(proj, {
      id: 'm-a',
      name: 'extra.wav',
      filePath: 'C:/audio/extra.wav',
      kind: 'audio',
      durationUs: 5_000_000,
      hasAudio: true,
    });
    const { project: withAdded, track: added } = createTrackForType(proj, 'voice', { id: 'track-extra-v1' });
    proj = addClip(withAdded, {
      id: 'c-extra',
      trackId: added.id,
      mediaId: 'm-a',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 3_000_000,
      layout: 'fit',
      volumeBp: 10000,
      opacityBp: 10000,
    });

    const hist = createProjectHistory(proj);
    const afterDelete = hist.apply(removeTrack(hist.current(), added.id));
    assert.ok(!afterDelete.tracks.some((t) => t.id === added.id));
    assert.ok(!afterDelete.clips.some((c) => c.id === 'c-extra'));

    const afterUndo = hist.undo();
    assert.ok(afterUndo.tracks.some((t) => t.id === added.id));
    assert.ok(afterUndo.clips.some((c) => c.id === 'c-extra'));
    assert.ok(validateProject(afterUndo));
  });

  it('hides delete buttons for all four default tracks in EditorTimeline.tsx', () => {
    const src = fs.readFileSync(findTimelineTsx(), 'utf8');
    assert.match(
      src,
      /const\s+canRemove\s*=\s*!isProtectedDefaultTrack\(track\.id\)\s*&&\s*Boolean\(onRemoveTrack\)/,
      'Expected EditorTimeline.tsx to guard canRemove with !isProtectedDefaultTrack(track.id)'
    );
  });
});
