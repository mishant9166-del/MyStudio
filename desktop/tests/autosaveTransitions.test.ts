import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  addClip,
  addMedia,
  applySilenceCuts,
  createEmptyProject,
  cutWordFromTimeline,
  loadProject,
  moveClip,
  readAutosave,
  removeClip,
  rippleDeleteClip,
  saveProject,
  setMediaTranscript,
  setTransition,
  splitClip,
  trimClip,
  US_PER_SECOND,
  writeAutosave,
  type EditorProject,
} from '../../shared/editor';

function makeThreeClipProject(): EditorProject {
  let p = createEmptyProject({
    id: 'proj-tr-autosave',
    name: 'Transition Autosave Test',
    settings: { width: 1280, height: 720, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'talk.mp4',
    filePath: 'C:/videos/talk.mp4',
    kind: 'video',
    durationUs: 12 * US_PER_SECOND,
    width: 1280,
    height: 720,
    fps: { num: 30, den: 1 },
    hasAudio: true,
  });
  p = setMediaTranscript(p, 'm1', [
    { id: 'w1', mediaId: 'm1', text: 'hello', sourceStartUs: 1_000_000, sourceEndUs: 1_500_000 },
    { id: 'w2', mediaId: 'm1', text: 'remove', sourceStartUs: 3_000_000, sourceEndUs: 6_000_000 },
    { id: 'w3', mediaId: 'm1', text: 'world', sourceStartUs: 7_000_000, sourceEndUs: 7_500_000 },
  ], 'en');
  for (const [id, startSec] of [
    ['c1', 0],
    ['c2', 3],
    ['c3', 6],
  ] as const) {
    p = addClip(p, {
      id,
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: startSec * US_PER_SECOND,
      sourceInUs: startSec * US_PER_SECOND,
      sourceOutUs: (startSec + 3) * US_PER_SECOND,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });
  }
  p = setTransition(p, {
    id: 'tr-1-2',
    trackId: 'track-v1',
    fromClipId: 'c1',
    toClipId: 'c2',
    type: 'cross-dissolve',
    durationUs: 400_000,
  });
  p = setTransition(p, {
    id: 'tr-2-3',
    trackId: 'track-v1',
    fromClipId: 'c2',
    toClipId: 'c3',
    type: 'slide-left',
    durationUs: 400_000,
  });
  return p;
}

describe('Autosave & transition integrity', () => {
  it('removeClip prunes transitions referencing the deleted clip and autosaves cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-autosave-rm-'));
    try {
      const next = removeClip(makeThreeClipProject(), 'c2');
      assert.equal(next.transitions?.length ?? 0, 0);
      const saved = writeAutosave(tmpDir, next);
      assert.ok(fs.existsSync(saved));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('rippleDeleteClip prunes transitions referencing removed or separated clips', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-autosave-rd-'));
    try {
      const next = rippleDeleteClip(makeThreeClipProject(), 'c2');
      assert.equal(next.transitions?.length ?? 0, 0);
      const saved = writeAutosave(tmpDir, next);
      assert.ok(fs.existsSync(saved));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('applySilenceCuts prunes transitions when middle clip is removed or separated', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-autosave-sil-'));
    try {
      const next = applySilenceCuts(
        makeThreeClipProject(),
        [
          {
            id: 'sil-mid',
            startUs: 3_000_000,
            endUs: 6_000_000,
            durationUs: 3_000_000,
            hasSpeechConflict: false,
            conflictTrackNames: [],
            remove: true,
          },
        ],
        'track-v1'
      );
      assert.equal(next.transitions?.length ?? 0, 0);
      const saved = writeAutosave(tmpDir, next);
      assert.ok(fs.existsSync(saved));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('cutWordFromTimeline prunes transitions when a full clip is removed by a word cut', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-autosave-word-'));
    try {
      const next = cutWordFromTimeline(makeThreeClipProject(), {
        clipId: 'c2',
        wordId: 'w2',
      });
      assert.equal(next.transitions?.length ?? 0, 0);
      const saved = writeAutosave(tmpDir, next);
      assert.ok(fs.existsSync(saved));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('trimClip prunes transitions whose clips become separated beyond 1 frame, and keeps adjacent ones', () => {
    const base = makeThreeClipProject();
    // Shorten c1 end from 3.0s to 2.0s -> 1.0s gap between c1 and c2
    const trimmedGap = trimClip(base, 'c1', 0, 2 * US_PER_SECOND);
    assert.deepEqual(
      (trimmedGap.transitions ?? []).map((t) => t.id),
      ['tr-2-3']
    );

    // Trim c1 start (in-point) while keeping end at 3.0s? No, duration shrinks by 500ms -> gap opens
    // Instead trim c3 end (trailing edge) -> c2 and c3 stay touching!
    const trimmedTail = trimClip(base, 'c3', 6 * US_PER_SECOND, 8 * US_PER_SECOND);
    assert.deepEqual(
      (trimmedTail.transitions ?? []).map((t) => t.id).sort(),
      ['tr-1-2', 'tr-2-3']
    );
  });

  it('moveClip prunes transitions when clips are separated, reordered, or moved to another track', () => {
    const base = makeThreeClipProject();
    const separated = moveClip(base, 'c3', 8 * US_PER_SECOND);
    assert.deepEqual(
      (separated.transitions ?? []).map((t) => t.id),
      ['tr-1-2']
    );

    // Attempting to move c2 onto c1 (0s) is clamped to stay at 3s so clips never overlap.
    const blockedOverlap = moveClip(base, 'c2', 0);
    assert.equal(blockedOverlap.clips.find((c) => c.id === 'c2')?.timelineStartUs, 3 * US_PER_SECOND);
    assert.equal(blockedOverlap.transitions?.length ?? 0, 2);

    // Moving c1 past c3 (9s, no overlap) reorders the timeline and prunes tr-1-2.
    const reordered = moveClip(base, 'c1', 9 * US_PER_SECOND);
    assert.deepEqual(
      (reordered.transitions ?? []).map((t) => t.id),
      ['tr-2-3']
    );

    const otherTrack = moveClip(base, 'c2', 3 * US_PER_SECOND, 'track-v2');
    assert.equal(otherTrack.transitions?.length ?? 0, 0);
  });

  it('splitClip prunes a transition whose fromClip was split so it is no longer adjacent to toClip', () => {
    const base = makeThreeClipProject();
    const afterSplit = splitClip(base, 'c1', 1_500_000, 'c1-right');
    assert.deepEqual(
      (afterSplit.transitions ?? []).map((t) => t.id),
      ['tr-2-3']
    );
  });

  it('opens and saves an already-broken project file containing dangling and separated transitions', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-autosave-corrupt-'));
    try {
      const broken = makeThreeClipProject();
      broken.clips = broken.clips.filter((c) => c.id !== 'c2');
      // Add a transition between c1 (0..3) and c3 (6..9) which are separated by 3s
      broken.transitions = [
        ...(broken.transitions ?? []),
        {
          id: 'tr-gap-1-3',
          trackId: 'track-v1',
          fromClipId: 'c1',
          toClipId: 'c3',
          type: 'cross-dissolve',
          durationUs: 400_000,
        },
      ];
      const filePath = path.join(tmpDir, 'broken.mystudio.json');
      fs.writeFileSync(filePath, JSON.stringify(broken, null, 2), 'utf8');

      // Must still OPEN cleanly with invalid transitions pruned
      const loaded = loadProject(filePath);
      assert.equal(loaded.transitions?.length ?? 0, 0);

      // Must still SAVE cleanly (even if caller passes the broken object directly)
      saveProject(filePath, broken);
      const reloaded = loadProject(filePath);
      assert.equal(reloaded.transitions?.length ?? 0, 0);

      // Autosave write & read must also succeed
      writeAutosave(tmpDir, broken);
      const recovered = readAutosave(tmpDir, broken.id);
      assert.ok(recovered);
      assert.equal(recovered?.transitions?.length ?? 0, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
