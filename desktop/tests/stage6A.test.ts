import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addClip,
  addMedia,
  applyRelinkToProject,
  backfillMediaFingerprint,
  createEmptyProject,
  createProjectHistory,
  evaluateRelinkCandidate,
  hasPendingFolderTranscriptChoices,
  loadProject,
  matchFolderCandidatesForMissingMedia,
  saveProject,
  type MediaAsset,
} from '../../shared/editor/index';

describe('Stage 6A — Relink missing media', () => {
  function makeBaseProject() {
    let proj = createEmptyProject({ id: 'p-6a', name: 'Relink Test' });
    const video: MediaAsset = {
      id: 'm-vid',
      name: 'interview.mp4',
      filePath: 'C:/missing/interview.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      transcript: [
        { id: 'w1', mediaId: 'm-vid', text: 'Hello', sourceStartUs: 100_000, sourceEndUs: 500_000 },
      ],
      transcriptLanguage: 'en',
    };
    proj = addMedia(proj, video);
    proj = addClip(proj, {
      id: 'c-1',
      trackId: 'track-v1',
      mediaId: 'm-vid',
      timelineStartUs: 0,
      sourceInUs: 1_000_000,
      sourceOutUs: 8_000_000, // requires >= 8s
      layout: 'fit',
      volumeBp: 10000,
      opacityBp: 10000,
    });
    return { proj, video };
  }

  it('blocks replacements that are too short, wrong type, or unreadable without touching clips', () => {
    const { proj, video } = makeBaseProject();

    // Too short (5s < 8s required by c-1)
    const tooShort = evaluateRelinkCandidate(proj, video, {
      filePath: 'D:/found/interview.mp4',
      name: 'interview.mp4',
      kind: 'video',
      durationUs: 5_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      status: 'ok',
    });
    assert.equal(tooShort.ok, false);
    assert.match(tooShort.blockedReasons.join(' '), /too short/i);
    assert.throws(() =>
      applyRelinkToProject(proj, 'm-vid', {
        filePath: 'D:/found/interview.mp4',
        name: 'interview.mp4',
        kind: 'video',
        durationUs: 5_000_000,
        status: 'ok',
      })
    );

    // Wrong type (audio instead of video)
    const wrongType = evaluateRelinkCandidate(proj, video, {
      filePath: 'D:/found/interview.wav',
      name: 'interview.wav',
      kind: 'audio',
      durationUs: 15_000_000,
      status: 'ok',
    });
    assert.equal(wrongType.ok, false);
    assert.match(wrongType.blockedReasons.join(' '), /wrong.*type|kind/i);

    // Damaged / missing
    const damaged = evaluateRelinkCandidate(proj, video, {
      filePath: 'D:/found/interview.mp4',
      name: 'interview.mp4',
      kind: 'video',
      durationUs: 0,
      status: 'damaged',
    });
    assert.equal(damaged.ok, false);
  });

  it('warns when duration, resolution, frame rate, or file identity differ and clears stale transcript', () => {
    const { proj, video } = makeBaseProject();
    const res = evaluateRelinkCandidate(proj, video, {
      filePath: 'D:/alt/interview_v2.mp4',
      name: 'interview_v2.mp4',
      kind: 'video',
      durationUs: 12_000_000,
      width: 1280,
      height: 720,
      fps: { num: 25, den: 1 },
      hasAudio: true,
      status: 'ok',
    });
    assert.equal(res.ok, true);
    assert.equal(res.isDifferentFile, true);
    assert.match(res.warnings.join(' '), /duration/i);
    assert.match(res.warnings.join(' '), /resolution/i);
    assert.match(res.warnings.join(' '), /frame rate/i);
    assert.match(res.warnings.join(' '), /transcript/i);

    const relinked = applyRelinkToProject(proj, 'm-vid', {
      filePath: 'D:/alt/interview_v2.mp4',
      name: 'interview_v2.mp4',
      kind: 'video',
      durationUs: 12_000_000,
      width: 1280,
      height: 720,
      fps: { num: 25, den: 1 },
      hasAudio: true,
      status: 'ok',
    });
    const updated = relinked.media.find((m) => m.id === 'm-vid')!;
    assert.equal(updated.filePath, 'D:/alt/interview_v2.mp4');
    assert.equal(updated.transcript, undefined);
    assert.equal(updated.transcriptLanguage, undefined);
    // Clip timing untouched (0 µs drift)
    assert.equal(relinked.clips[0].sourceInUs, 1_000_000);
    assert.equal(relinked.clips[0].sourceOutUs, 8_000_000);
  });

  it('matches folder candidates and supports 1-step undo/redo plus save/reopen', () => {
    const { proj } = makeBaseProject();
    const matches = matchFolderCandidatesForMissingMedia(proj, ['m-vid'], [
      {
        filePath: 'D:/recovered/other.mp4',
        name: 'other.mp4',
        kind: 'video',
        durationUs: 10_000_000,
        status: 'ok',
      },
      {
        filePath: 'D:/recovered/interview.mp4',
        name: 'interview.mp4',
        kind: 'video',
        durationUs: 10_000_000,
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
        status: 'ok',
      },
    ]);
    assert.equal(matches.length, 1);
    assert.equal(matches[0].confidence, 'exact-name');
    assert.equal(matches[0].candidatePath, 'D:/recovered/interview.mp4');
    assert.equal(matches[0].validation.ok, true);

    const hist = createProjectHistory(proj);
    const afterRelink = hist.apply(
      applyRelinkToProject(hist.current(), 'm-vid', {
        filePath: matches[0].candidatePath,
        name: matches[0].candidateName,
        kind: 'video',
        durationUs: 10_000_000,
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
        status: 'ok',
      })
    );
    assert.equal(afterRelink.media[0].filePath, 'D:/recovered/interview.mp4');

    const undone = hist.undo();
    assert.equal(undone.media[0].filePath, 'C:/missing/interview.mp4');
    assert.equal(undone.media[0].transcript?.length, 1);

    const redone = hist.redo();
    assert.equal(redone.media[0].filePath, 'D:/recovered/interview.mp4');

    // Save & reopen round-trip
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-6a-'));
    try {
      const pFile = path.join(tmpDir, 'relinked.mystudio.json');
      saveProject(pFile, redone);
      const loaded = loadProject(pFile);
      assert.equal(loaded.media[0].filePath, 'D:/recovered/interview.mp4');
      assert.equal(loaded.clips[0].sourceOutUs, 8_000_000);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('keeps transcripts and manual caption edits when the same file is moved or renamed', () => {
    let { proj, video } = makeBaseProject();
    // Mark a word as manually edited and store original fingerprint
    proj = {
      ...proj,
      media: [
        {
          ...video,
          fileSizeBytes: 2_048_000,
          quickHash: 'same-fp-hash',
          transcript: [
            { id: 'w1', mediaId: 'm-vid', text: 'Namaste', sourceStartUs: 100_000, sourceEndUs: 500_000, edited: true },
          ],
        },
      ],
    };

    const movedRenamedCandidate = {
      filePath: 'E:/archive/renamed_interview_final.mp4',
      name: 'renamed_interview_final.mp4',
      kind: 'video' as const,
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      fileSizeBytes: 2_048_000,
      quickHash: 'same-fp-hash',
      status: 'ok' as const,
    };

    const check = evaluateRelinkCandidate(proj, proj.media[0], movedRenamedCandidate);
    assert.equal(check.ok, true);
    assert.equal(check.isDifferentFile, false, 'Moving or renaming a file with identical metadata must not be treated as a different file');

    const relinked = applyRelinkToProject(proj, 'm-vid', movedRenamedCandidate);
    const updated = relinked.media.find((m) => m.id === 'm-vid')!;
    assert.equal(updated.filePath, 'E:/archive/renamed_interview_final.mp4');
    assert.equal(updated.transcript?.length, 1);
    assert.equal(updated.transcript?.[0].text, 'Namaste');
    assert.equal(updated.transcript?.[0].edited, true);
    assert.equal(updated.transcriptLanguage, 'en');
  });

  it('restores cleared transcripts and manual caption edits on Undo after relinking a different file', () => {
    let { proj, video } = makeBaseProject();
    proj = {
      ...proj,
      media: [
        {
          ...video,
          transcript: [
            { id: 'w1', mediaId: 'm-vid', text: 'Custom Edit', sourceStartUs: 100_000, sourceEndUs: 500_000, edited: true },
          ],
        },
      ],
    };

    const hist = createProjectHistory(proj);
    const afterRelink = hist.apply(
      applyRelinkToProject(hist.current(), 'm-vid', {
        filePath: 'D:/alt/different_clip.mp4',
        name: 'different_clip.mp4',
        kind: 'video',
        durationUs: 14_000_000, // different duration -> treated as different file
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
        status: 'ok',
      })
    );
    assert.equal(afterRelink.media[0].transcript, undefined);

    const undone = hist.undo();
    assert.equal(undone.media[0].filePath, 'C:/missing/interview.mp4');
    assert.equal(undone.media[0].transcript?.length, 1);
    assert.equal(undone.media[0].transcript?.[0].text, 'Custom Edit');
    assert.equal(undone.media[0].transcript?.[0].edited, true);
    assert.equal(undone.media[0].transcriptLanguage, 'en');
  });

  it('detects a different file via fileSizeBytes / quickHash even when metadata matches identically', () => {
    const { proj, video } = makeBaseProject();
    const withFp: typeof proj = {
      ...proj,
      media: [{ ...video, fileSizeBytes: 1_000_000, quickHash: 'aaa111' }],
    };

    // Identical duration/resolution/fps, DIFFERENT quickHash -> MUST detect as different
    const diffHash = evaluateRelinkCandidate(withFp, withFp.media[0], {
      filePath: 'D:/alt/interview.mp4',
      name: 'interview.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      status: 'ok',
      fileSizeBytes: 1_000_000,
      quickHash: 'bbb222',
    });
    assert.equal(diffHash.ok, true);
    assert.equal(diffHash.identity, 'different');
    assert.equal(diffHash.isDifferentFile, true);
    assert.equal(diffHash.needsTranscriptChoice, false);

    // Identical metadata AND matching fileSizeBytes + quickHash -> SAME (even if renamed)
    const sameFp = evaluateRelinkCandidate(withFp, withFp.media[0], {
      filePath: 'E:/moved/renamed_copy.mp4',
      name: 'renamed_copy.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      status: 'ok',
      fileSizeBytes: 1_000_000,
      quickHash: 'aaa111',
    });
    assert.equal(sameFp.ok, true);
    assert.equal(sameFp.identity, 'same');
    assert.equal(sameFp.isDifferentFile, false);
    assert.equal(sameFp.needsTranscriptChoice, false);

    // No stored fingerprint (old project) with matching metadata -> UNKNOWN, ask user keep or clear
    const legacy = evaluateRelinkCandidate(proj, video, {
      filePath: 'E:/moved/interview.mp4',
      name: 'interview.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
      status: 'ok',
      fileSizeBytes: 999_999,
      quickHash: 'ccc333',
    });
    assert.equal(legacy.ok, true);
    assert.equal(legacy.identity, 'unknown');
    assert.equal(legacy.needsTranscriptChoice, true);
  });

  it('blocks folder relink until each selected unknown file with a transcript has an explicit keep/clear choice', () => {
    const { proj, video } = makeBaseProject();
    const matches = matchFolderCandidatesForMissingMedia(proj, ['m-vid'], [
      {
        filePath: 'E:/moved/interview.mp4',
        name: 'interview.mp4',
        kind: 'video',
        durationUs: 10_000_000,
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
        status: 'ok',
        fileSizeBytes: 999_999,
        quickHash: 'ccc333',
      },
    ]);
    assert.equal(matches[0].validation.identity, 'unknown');
    // Selected with NO choice yet -> MUST block
    assert.equal(
      hasPendingFolderTranscriptChoices(proj, matches, { 'm-vid': true }, {}),
      true
    );
    // Unselected -> does NOT block
    assert.equal(
      hasPendingFolderTranscriptChoices(proj, matches, { 'm-vid': false }, {}),
      false
    );
    // Selected with explicit 'keep' or 'clear' -> unblocked
    assert.equal(
      hasPendingFolderTranscriptChoices(proj, matches, { 'm-vid': true }, { 'm-vid': 'keep' }),
      false
    );
    assert.equal(
      hasPendingFolderTranscriptChoices(proj, matches, { 'm-vid': true }, { 'm-vid': 'clear' }),
      false
    );
  });

  it('backfills missing fingerprint on open without changing history or other fields', () => {
    const { proj } = makeBaseProject();
    assert.equal(proj.media[0].fileSizeBytes, undefined);
    assert.equal(proj.media[0].quickHash, undefined);

    const updated = backfillMediaFingerprint(proj, 'm-vid', {
      fileSizeBytes: 5_000_000,
      quickHash: 'hash-abc',
    });
    assert.notEqual(updated, proj);
    assert.equal(updated.media[0].fileSizeBytes, 5_000_000);
    assert.equal(updated.media[0].quickHash, 'hash-abc');
    assert.equal(updated.media[0].transcript?.length, 1);

    // Calling again when already stored is a no-op (returns same reference)
    const noop = backfillMediaFingerprint(updated, 'm-vid', {
      fileSizeBytes: 9_999_999,
      quickHash: 'other-hash',
    });
    assert.equal(noop, updated);
  });
});
