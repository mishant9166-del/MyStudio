import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  addClip,
  addMedia,
  buildCaptionCues,
  createEmptyProject,
  createProjectHistory,
  cutWordFromTimeline,
  deriveVisibleWords,
  editTranscriptWordText,
  getActiveCaptionCueAtTime,
  getFrameDurationUs,
  hasEditedTranscriptWords,
  mergeTranscriptKeepingEdits,
  setClipFades,
  setMediaTranscript,
  setProjectCaptionsEnabled,
  splitClip,
  TRANSCRIPT_CUT_MICRO_FADE_US,
  trimClip,
  validateProject,
  type EditorProject,
  type SourceTranscriptWord,
} from '../../shared/editor';

function makeProjectWithTranscript(): EditorProject {
  let p = createEmptyProject({
    id: 'proj-9b',
    name: 'Transcript Test',
    settings: { width: 1920, height: 1080, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'talk.mp4',
    filePath: 'C:\\clips\\talk.mp4',
    kind: 'video',
    durationUs: 10_000_000,
    hasAudio: true,
  });
  const words: SourceTranscriptWord[] = [
    { id: 'w1', mediaId: 'm1', text: 'तुम्हारी', sourceStartUs: 1_000_000, sourceEndUs: 1_500_000 },
    { id: 'w2', mediaId: 'm1', text: 'स्माइल', sourceStartUs: 1_600_000, sourceEndUs: 2_000_000 },
    { id: 'w3', mediaId: 'm1', text: 'मेरी', sourceStartUs: 2_100_000, sourceEndUs: 2_400_000 },
    { id: 'w4', mediaId: 'm1', text: 'फेवरेट', sourceStartUs: 2_500_000, sourceEndUs: 3_000_000 },
    { id: 'w5', mediaId: 'm1', text: 'है', sourceStartUs: 3_100_000, sourceEndUs: 3_400_000 },
  ];
  p = setMediaTranscript(p, 'm1', words, 'auto');
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 5_000_000,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Batch 9 Stage 9B: Source-range visibility & reused media', () => {
  it('derives visibility from each clip source range so cutting a word in clip A keeps it in clip B', () => {
    let p = makeProjectWithTranscript();
    // Reuse the same media in a second clip starting at 6s
    p = addClip(p, {
      id: 'c2',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 6_000_000,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    // Cut word w2 ('स्माइल') from clip c1 only
    p = cutWordFromTimeline(p, { clipId: 'c1', wordId: 'w2' });

    const visible = deriveVisibleWords(p);
    const w2InC1 = visible.filter((w) => w.clipId.startsWith('c1') && w.wordId === 'w2');
    const w2InC2 = visible.filter((w) => w.clipId === 'c2' && w.wordId === 'w2');
    assert.equal(w2InC1.length, 0, 'w2 must be gone from clip c1');
    assert.equal(w2InC2.length, 1, 'w2 must remain visible in clip c2');

    // Source media still has all 5 words with no deleted flag
    const m1 = p.media.find((m) => m.id === 'm1')!;
    assert.equal(m1.transcript?.length, 5);
    assert.equal('deleted' in (m1.transcript![1] as object), false);
    assert.equal(validateProject(p).valid, true);
  });

  it('clamps partly cut words on trim and split and marks isPartial=true', () => {
    let p = makeProjectWithTranscript();
    // Trim clip start into the middle of w1 (source 1.0s..1.5s -> trim sourceInUs to 1.25s)
    p = trimClip(p, 'c1', 1_250_000, 5_000_000);
    let visible = deriveVisibleWords(p);
    const trimmedW1 = visible.find((w) => w.wordId === 'w1');
    assert.ok(trimmedW1);
    assert.equal(trimmedW1.isPartial, true);
    assert.equal(trimmedW1.timelineStartUs, 0);
    assert.equal(trimmedW1.timelineEndUs, 250_000);

    // Split inside w4 (source 2.5s..3.0s -> timeline 1.25s..1.75s) at timeline 1.5s
    p = splitClip(p, 'c1', 1_500_000, 'c1-split-r');
    visible = deriveVisibleWords(p);
    const w4Parts = visible.filter((w) => w.wordId === 'w4');
    assert.equal(w4Parts.length, 2);
    assert.equal(w4Parts[0].isPartial, true);
    assert.equal(w4Parts[0].timelineEndUs, 1_500_000);
    assert.equal(w4Parts[1].isPartial, true);
    assert.equal(w4Parts[1].timelineStartUs, 1_500_000);
  });
});

describe('Batch 9 Stage 9B: Frame-snapped word cuts, micro-fades & single-step undo', () => {
  it('snaps word cuts to exact frame boundaries with adjustable padding and preserves sync', () => {
    let p = makeProjectWithTranscript();
    // Add a sync-locked audio clip on track-a1 spanning the same range
    p = addMedia(p, {
      id: 'a1',
      name: 'mic.wav',
      filePath: 'C:\\clips\\mic.wav',
      kind: 'audio',
      durationUs: 10_000_000,
      hasAudio: true,
    });
    p = addClip(p, {
      id: 'ca1',
      trackId: 'track-a1',
      mediaId: 'a1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 5_000_000,
      opacityBp: 10000,
      volumeBp: 10000,
      layout: 'fit',
    });

    const frameUs = getFrameDurationUs(p.settings.fps); // 33333 us at 30fps
    const padUs = 20_000;
    const after = cutWordFromTimeline(p, { clipId: 'c1', wordId: 'w2', padUs });

    const leftV = after.clips.find((c) => c.id === 'c1')!;
    const rightV = after.clips.find((c) => c.id === 'c1-r')!;
    const leftA = after.clips.find((c) => c.id === 'ca1')!;
    const rightA = after.clips.find((c) => c.id === 'ca1-r')!;

    assert.equal(leftV.sourceOutUs % frameUs, 0, 'cut start must align to frame boundary');
    assert.equal(rightV.sourceInUs % frameUs, 0, 'cut end must align to frame boundary');
    assert.equal(leftV.sourceOutUs, leftA.sourceOutUs, 'sync-locked A1 stays aligned with V1');
    assert.equal(rightV.sourceInUs, rightA.sourceInUs, 'right edge stays aligned across synced tracks');
    assert.equal(rightV.timelineStartUs, leftV.sourceOutUs, 'gap closed cleanly');
  });

  it('applies 15 ms micro-fades without overwriting longer user fades', () => {
    let p = makeProjectWithTranscript();
    // Set longer fades (250 ms fadeIn, 300 ms fadeOut) on c1
    p = setClipFades(p, 'c1', 250_000, 300_000);
    const afterLong = cutWordFromTimeline(p, { clipId: 'c1', wordId: 'w3' });
    const leftLong = afterLong.clips.find((c) => c.id === 'c1')!;
    const rightLong = afterLong.clips.find((c) => c.id === 'c1-r')!;

    assert.equal(leftLong.fadeInUs, 250_000, 'existing longer fadeIn must stay untouched');
    assert.equal(leftLong.fadeOutUs, 300_000, 'existing longer fadeOut must NOT be overwritten by 15ms micro-fade');
    assert.equal(rightLong.fadeInUs, 250_000, 'existing longer fadeIn on right piece must NOT be overwritten by 15ms micro-fade');
    assert.equal(rightLong.fadeOutUs, 300_000, 'existing longer fadeOut must stay untouched');

    // Now test with zero fades -> 15 ms micro-fades applied at cut edges
    const pZero = makeProjectWithTranscript();
    const afterZero = cutWordFromTimeline(pZero, { clipId: 'c1', wordId: 'w3' });
    const leftZero = afterZero.clips.find((c) => c.id === 'c1')!;
    const rightZero = afterZero.clips.find((c) => c.id === 'c1-r')!;
    assert.equal(leftZero.fadeOutUs, TRANSCRIPT_CUT_MICRO_FADE_US);
    assert.equal(rightZero.fadeInUs, TRANSCRIPT_CUT_MICRO_FADE_US);
  });

  it('undoes a word cut in exactly one step', () => {
    const history = createProjectHistory(makeProjectWithTranscript());
    const afterCut = history.apply(cutWordFromTimeline(history.current(), { clipId: 'c1', wordId: 'w2' }));
    assert.equal(deriveVisibleWords(afterCut).some((w) => w.wordId === 'w2'), false);

    const undone = history.undo();
    assert.equal(deriveVisibleWords(undone).some((w) => w.wordId === 'w2'), true);
    assert.equal(history.canUndo(), false);
  });
});

describe('Batch 9 Stage 9B: Word text correction, re-transcription safety & preview captions', () => {
  it('lets user replace a Devanagari word with Latin script without changing timing and supports 1-step undo', () => {
    const history = createProjectHistory(makeProjectWithTranscript());
    const before = history.current().media[0].transcript!.find((w) => w.id === 'w2')!;
    const edited = history.apply(editTranscriptWordText(history.current(), 'm1', 'w2', 'smile'));
    const after = edited.media[0].transcript!.find((w) => w.id === 'w2')!;

    assert.equal(after.text, 'smile');
    assert.equal(after.edited, true);
    assert.equal(after.sourceStartUs, before.sourceStartUs);
    assert.equal(after.sourceEndUs, before.sourceEndUs);

    const undone = history.undo();
    assert.equal(undone.media[0].transcript!.find((w) => w.id === 'w2')!.text, 'स्माइल');
    assert.equal(undone.media[0].transcript!.find((w) => w.id === 'w2')!.edited, undefined);
  });

  it('detects manual edits and preserves them when merging re-transcription results', () => {
    let p = makeProjectWithTranscript();
    assert.equal(hasEditedTranscriptWords(p, 'm1'), false);
    p = editTranscriptWordText(p, 'm1', 'w2', 'smile');
    assert.equal(hasEditedTranscriptWords(p, 'm1'), true);

    const incoming: SourceTranscriptWord[] = [
      { id: 'n1', mediaId: 'm1', text: 'तुम्हारी', sourceStartUs: 1_000_000, sourceEndUs: 1_500_000 },
      { id: 'n2', mediaId: 'm1', text: 'स्माईल', sourceStartUs: 1_590_000, sourceEndUs: 2_010_000 },
      { id: 'n3', mediaId: 'm1', text: 'मेरी', sourceStartUs: 2_100_000, sourceEndUs: 2_400_000 },
    ];
    const merged = mergeTranscriptKeepingEdits(p.media[0].transcript!, incoming);
    assert.equal(merged[0].text, 'तुम्हारी');
    assert.equal(merged[1].text, 'smile', 'manual Latin correction must survive re-transcription');
    assert.equal(merged[1].edited, true);
    assert.equal(merged[1].sourceStartUs, 1_590_000, 'new timing preserved');
    assert.equal(merged[2].text, 'मेरी');
  });

  it('builds active preview caption cues and keeps older schemaVersion: 1 files valid', () => {
    let p = makeProjectWithTranscript();
    p = setProjectCaptionsEnabled(p, true);
    assert.equal(p.schemaVersion, 1);
    assert.equal(validateProject(p).valid, true);

    const cues = buildCaptionCues(deriveVisibleWords(p), 3);
    assert.equal(cues.length, 2);
    assert.equal(getActiveCaptionCueAtTime(cues, 1_700_000)?.text, 'तुम्हारी स्माइल मेरी');
    assert.equal(getActiveCaptionCueAtTime(cues, 2_600_000)?.text, 'फेवरेट है');
    assert.equal(getActiveCaptionCueAtTime(cues, 500_000), null);

    // Older project without transcript / transcriptLanguage / captions still validates
    const legacy = createEmptyProject({ id: 'legacy', name: 'Legacy' });
    delete legacy.captions;
    assert.equal(validateProject(legacy).valid, true);
  });
});
