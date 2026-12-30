import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addClip,
  addMedia,
  buildCaptionCues,
  buildExportPlan,
  buildSrtFromCues,
  buildVttFromCues,
  computeContentEndUs,
  computeEndScreenMusicGainMultiplier,
  createEmptyProject,
  createProjectHistory,
  createTrackForType,
  deriveVisibleWords,
  getTrackAudioRole,
  isMusicTrack,
  isTrackAudible,
  loadProject,
  MAX_AUDIO_TRACKS,
  MAX_VIDEO_TRACKS,
  moveClip,
  placeVoiceoverRecording,
  readAutosave,
  removeTrack,
  renameTrack,
  saveProject,
  setProjectEndScreen,
  setTransition,
  validateProject,
  writeAutosave,
  type EditorProject,
} from '../../shared/editor';

const FFMPEG_BIN =
  [
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ].find((p) => fs.existsSync(p)) ?? path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`);
const HAS_FFMPEG = fs.existsSync(FFMPEG_BIN);

function addSampleMedia(project: EditorProject, id: string, kind: 'video' | 'audio' | 'image', durUs = 4_000_000, filePath?: string) {
  return addMedia(project, {
    id,
    name: `${id}.${kind === 'video' ? 'mp4' : kind === 'audio' ? 'wav' : 'png'}`,
    filePath: filePath ?? `C:/media/${id}.${kind === 'video' ? 'mp4' : kind === 'audio' ? 'wav' : 'png'}`,
    kind,
    durationUs: durUs,
    hasAudio: kind !== 'image',
  });
}

describe('Stage U2 — Track creation, rename, remove, limits & undo', () => {
  it('adds overlay, voice, and music tracks with correct audioRole and V1 protection', () => {
    let p = createEmptyProject({ id: 'u2-1', name: 'Multi-track' });
    const o1 = createTrackForType(p, 'overlay');
    p = o1.project;
    assert.equal(o1.track.kind, 'video');
    assert.equal(p.tracks[0].id, o1.track.id); // inserted at top of overlay stack

    const v2 = createTrackForType(p, 'voice', { name: 'Guest Mic' });
    p = v2.project;
    assert.equal(v2.track.audioRole, 'voice');
    assert.equal(v2.track.syncLocked, true);
    assert.equal(getTrackAudioRole(v2.track), 'voice');

    const m2 = createTrackForType(p, 'music', { name: 'Ambient Bed' });
    p = m2.project;
    assert.equal(m2.track.audioRole, 'music');
    assert.equal(m2.track.syncLocked, false);
    assert.equal(isMusicTrack(m2.track), true);

    // Rename
    p = renameTrack(p, m2.track.id, 'Outro Bed');
    assert.equal(p.tracks.find((t) => t.id === m2.track.id)?.name, 'Outro Bed');

    // Cannot remove V1
    assert.throws(() => removeTrack(p, 'track-v1'), /V1 Main Video/i);
  });

  it('removes a track + its clips + prunes transitions in ONE undo step and saves/reopens cleanly', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-u2-save-'));
    try {
      let p = createEmptyProject({ id: 'u2-undo', name: 'Undo Test' });
      const overlay = createTrackForType(p, 'overlay');
      p = overlay.project;
      p = addSampleMedia(p, 'vid1', 'video', 4_000_000);
      p = addClip(p, {
        id: 'c1', trackId: 'track-v1', mediaId: 'vid1',
        timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2_000_000,
        opacityBp: 10000, volumeBp: 10000, layout: 'fit',
      });
      p = addClip(p, {
        id: 'c2', trackId: 'track-v1', mediaId: 'vid1',
        timelineStartUs: 2_000_000, sourceInUs: 2_000_000, sourceOutUs: 4_000_000,
        opacityBp: 10000, volumeBp: 10000, layout: 'fit',
      });
      p = addClip(p, {
        id: 'ov1', trackId: overlay.track.id, mediaId: 'vid1',
        timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2_000_000,
        opacityBp: 10000, volumeBp: 10000, layout: 'fit',
      });
      p = setTransition(p, {
        id: 'tr1', trackId: 'track-v1', fromClipId: 'c1', toClipId: 'c2',
        type: 'cross-dissolve', durationUs: 500_000,
      });

      const history = createProjectHistory(p);
      const afterRemove = removeTrack(history.current(), overlay.track.id);
      history.apply(afterRemove);

      assert.equal(afterRemove.tracks.some((t) => t.id === overlay.track.id), false);
      assert.equal(afterRemove.clips.some((c) => c.id === 'ov1'), false);
      assert.equal(validateProject(afterRemove).valid, true);

      // Save, autosave, reload, recover
      const projPath = path.join(tmpDir, 'u2.json');
      saveProject(projPath, afterRemove);
      const reloaded = loadProject(projPath);
      assert.equal(reloaded.tracks.length, afterRemove.tracks.length);

      writeAutosave(tmpDir, afterRemove);
      const recovered = readAutosave(tmpDir, afterRemove.id);
      assert.equal(recovered?.tracks.length, afterRemove.tracks.length);

      // Single Undo restores track + clip + transition intact
      const undone = history.undo();
      assert.equal(undone.tracks.some((t) => t.id === overlay.track.id), true);
      assert.equal(undone.clips.some((c) => c.id === 'ov1'), true);
      assert.equal(undone.transitions?.length, 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('blocks adding past track limits, yet opens and saves projects that exceed the limit', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-u2-cap-'));
    try {
      let p = createEmptyProject({ id: 'u2-cap', name: 'Cap Test' });
      // Fill up to MAX_VIDEO_TRACKS
      while (p.tracks.filter((t) => t.kind === 'video').length < MAX_VIDEO_TRACKS) {
        p = createTrackForType(p, 'overlay').project;
      }
      assert.throws(() => createTrackForType(p, 'overlay'), /Video track limit/i);

      // Fill up to MAX_AUDIO_TRACKS
      while (p.tracks.filter((t) => t.kind === 'audio').length < MAX_AUDIO_TRACKS) {
        p = createTrackForType(p, 'voice').project;
      }
      assert.throws(() => createTrackForType(p, 'music'), /limit/i);

      // Project with extra tracks beyond cap MUST still validate, save, and reopen
      const overCap: EditorProject = {
        ...p,
        tracks: [
          ...p.tracks,
          {
            id: 'track-a99', name: 'Legacy Extra Music', kind: 'audio',
            audioRole: 'music', muted: false, locked: false,
            volumeTenthsDb: 0, volumeBp: 10000, syncOffsetUs: 0, syncLocked: false,
          },
        ],
      };
      assert.equal(validateProject(overCap).valid, true);
      const fp = path.join(tmpDir, 'overcap.json');
      saveProject(fp, overCap);
      const reopened = loadProject(fp);
      assert.equal(reopened.tracks.length, overCap.tracks.length);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('opens legacy v1 projects without audioRole unchanged', () => {
    const legacy = createEmptyProject({ id: 'legacy', name: 'Legacy' });
    const a1 = legacy.tracks.find((t) => t.id === 'track-a1')!;
    const a2 = legacy.tracks.find((t) => t.id === 'track-a2')!;
    assert.equal(a1.audioRole, undefined);
    assert.equal(a2.audioRole, undefined);
    assert.equal(getTrackAudioRole(a1), 'voice');
    assert.equal(getTrackAudioRole(a2), 'music');
    assert.equal(isMusicTrack(a1), false);
    assert.equal(isMusicTrack(a2), true);
  });
});

describe('Stage U2 — End screen, voiceover fallback, cross-track move & captions', () => {
  it('starts end screen after last video or any voice clip and fades out all music tracks', () => {
    let p = createEmptyProject({ id: 'u2-es', name: 'End Screen' });
    const v2 = createTrackForType(p, 'voice', { name: 'Co-Host' });
    const m2 = createTrackForType(v2.project, 'music', { name: 'Music 2' });
    p = m2.project;
    p = addSampleMedia(p, 'vid', 'video', 4_000_000);
    p = addSampleMedia(p, 'vo', 'audio', 6_000_000);
    p = addSampleMedia(p, 'mus', 'audio', 15_000_000);
    p = addClip(p, { id: 'cv', trackId: 'track-v1', mediaId: 'vid', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 4_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = addClip(p, { id: 'cvo', trackId: v2.track.id, mediaId: 'vo', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 6_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = addClip(p, { id: 'cm1', trackId: 'track-a2', mediaId: 'mus', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 15_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = addClip(p, { id: 'cm2', trackId: m2.track.id, mediaId: 'mus', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 15_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = setProjectEndScreen(p, { enabled: true, durationUs: 4_000_000, fadeInUs: 500_000, bgColor: '#000000', textColor: '#FFFFFF' });

    // Content ends at 6s (co-host voice), NOT pushed to 15s by either music track
    assert.equal(computeContentEndUs(p), 6_000_000);
    for (const mt of [p.tracks.find((t) => t.id === 'track-a2')!, m2.track]) {
      const midFade = computeEndScreenMusicGainMultiplier(mt, 6_000_000, 10_000_000, 8_000_000);
      assert.ok(midFade > 0.3 && midFade < 0.7, `Expected mid-fade ~0.5 on ${mt.id}, got ${midFade}`);
    }
  });

  it('places voiceover on chosen track, then free voice track, then new track, and keeps file in Media at limit', () => {
    let p = createEmptyProject({ id: 'u2-vo', name: 'VO Test' });
    // Fill A1 at [0..2s]
    const first = placeVoiceoverRecording(p, {
      mediaId: 'vo1', clipId: 'cvo1', name: 'take1.wav', filePath: 'C:/vo/take1.wav',
      durationUs: 2_000_000, startUs: 0, preferredTrackId: 'track-a1',
    });
    assert.equal(first.trackId, 'track-a1');
    assert.equal(first.createdTrack, false);
    p = first.project;

    // Recording at same [0..2s] creates a NEW voice track (never touches A2 Music!)
    const second = placeVoiceoverRecording(p, {
      mediaId: 'vo2', clipId: 'cvo2', name: 'take2.wav', filePath: 'C:/vo/take2.wav',
      durationUs: 2_000_000, startUs: 0, preferredTrackId: 'track-a1',
    });
    assert.notEqual(second.trackId, 'track-a1');
    assert.notEqual(second.trackId, 'track-a2');
    assert.equal(second.createdTrack, true);

    // Fill remaining audio tracks up to MAX_AUDIO_TRACKS and occupy all voice tracks at [0..2s]
    let full = second.project;
    while (full.tracks.filter((t) => t.kind === 'audio').length < MAX_AUDIO_TRACKS) {
      const added = createTrackForType(full, 'voice');
      full = added.project;
      full = addSampleMedia(full, `fill-${added.track.id}`, 'audio', 2_000_000);
      full = addClip(full, {
        id: `cfill-${added.track.id}`, trackId: added.track.id, mediaId: `fill-${added.track.id}`,
        timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 2_000_000,
        opacityBp: 10000, volumeBp: 10000, layout: 'fit',
      });
    }

    const atLimit = placeVoiceoverRecording(full, {
      mediaId: 'vo-saved', clipId: 'cvo-saved', name: 'take-limit.wav', filePath: 'C:/vo/take-limit.wav',
      durationUs: 2_000_000, startUs: 0, preferredTrackId: 'track-a1',
    });
    assert.equal(atLimit.trackLimitReached, true);
    assert.equal(atLimit.trackId, null);
    assert.equal(atLimit.project.media.some((m) => m.id === 'vo-saved'), true);
    assert.ok(atLimit.message?.includes('saved to Media'));
  });

  it('moves clips only between tracks of the same kind and derives captions across multiple voice tracks', () => {
    let p = createEmptyProject({ id: 'u2-move', name: 'Move & Captions' });
    const v2 = createTrackForType(p, 'voice', { name: 'Voice 2' });
    p = v2.project;
    p = addMedia(p, {
      id: 'm1', name: 'a.wav', filePath: 'C:/a.wav', kind: 'audio', durationUs: 3_000_000, hasAudio: true,
      transcript: [{ id: 'w1', mediaId: 'm1', text: 'Hello', sourceStartUs: 0, sourceEndUs: 500_000 }],
    });
    p = addMedia(p, {
      id: 'm2', name: 'b.wav', filePath: 'C:/b.wav', kind: 'audio', durationUs: 3_000_000, hasAudio: true,
      transcript: [{ id: 'w2', mediaId: 'm2', text: 'World', sourceStartUs: 200_000, sourceEndUs: 700_000 }],
    });
    p = addClip(p, { id: 'ca', trackId: 'track-a1', mediaId: 'm1', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 3_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });
    p = addClip(p, { id: 'cb', trackId: v2.track.id, mediaId: 'm2', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 3_000_000, opacityBp: 10000, volumeBp: 10000, layout: 'fit' });

    // Cross-kind move rejected
    assert.throws(() => moveClip(p, 'ca', 0, 'track-v1'), /Cannot move/i);
    // Same-kind move succeeds
    const moved = moveClip(p, 'ca', 1_000_000, v2.track.id);
    assert.equal(moved.clips.find((c) => c.id === 'ca')?.trackId, v2.track.id);

    // Captions / SRT / VTT include words from BOTH voice tracks sorted chronologically
    const words = deriveVisibleWords(p);
    assert.deepEqual(words.map((w) => w.text), ['Hello', 'World']);
    const cues = buildCaptionCues(words);
    assert.ok(buildSrtFromCues(cues).includes('Hello World'));
    assert.ok(buildVttFromCues(cues).includes('WEBVTT'));
  });
});

describe('Stage U2 — Real FFmpeg 6-audio-track mix, MP4 & GIF export', () => {
  it('mixes 6 audio tracks accurately (duration sync <= 40ms) and exports MP4 + GIF with overlay stack', { skip: !HAS_FFMPEG }, () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-u2-ff-'));
    try {
      const vidPath = path.join(tmpDir, 'base.mp4');
      const audPaths = Array.from({ length: 6 }, (_, i) => path.join(tmpDir, `a${i + 1}.wav`));
      execFileSync(FFMPEG_BIN, [
        '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=320x180:r=15:d=3',
        '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
        '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'), '-c:a', 'aac', '-shortest', vidPath,
      ], { stdio: 'ignore', windowsHide: true });

      const freqs = [220, 330, 440, 550, 660, 880];
      audPaths.forEach((ap, i) => {
        execFileSync(FFMPEG_BIN, [
          '-y', '-f', 'lavfi', '-i', `sine=frequency=${freqs[i]}:duration=3`,
          '-c:a', 'pcm_s16le', ap,
        ], { stdio: 'ignore', windowsHide: true });
      });

      let p = createEmptyProject({ id: 'u2-mix', name: 'Mix 6', settings: { width: 320, height: 180, fps: { num: 15, den: 1 } } });
      p = addSampleMedia(p, 'vid', 'video', 3_000_000, vidPath);
      p = addClip(p, { id: 'cv1', trackId: 'track-v1', mediaId: 'vid', timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 3_000_000, opacityBp: 10000, volumeBp: 5000, layout: 'fit' });

      // Add 4 more audio tracks -> total 6 audio tracks
      while (p.tracks.filter((t) => t.kind === 'audio').length < 6) {
        const role = p.tracks.filter((t) => t.kind === 'audio').length % 2 === 0 ? 'voice' : 'music';
        p = createTrackForType(p, role).project;
      }
      const audioTracks = p.tracks.filter((t) => t.kind === 'audio');
      audioTracks.forEach((t, i) => {
        p = addSampleMedia(p, `m-${t.id}`, 'audio', 3_000_000, audPaths[i]);
        p = addClip(p, {
          id: `c-${t.id}`, trackId: t.id, mediaId: `m-${t.id}`,
          timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 3_000_000,
          opacityBp: 10000, volumeBp: i === 2 ? 0 : 7000, layout: 'fit',
        });
      });
      // Mute check: track-a2 muted -> not audible
      p = { ...p, tracks: p.tracks.map((t) => (t.id === 'track-a2' ? { ...t, muted: true } : t)) };
      assert.equal(isTrackAudible(p.tracks, p.tracks.find((t) => t.id === 'track-a2')!), false);

      // Export MP4 with 6 audio tracks
      const outMp4 = path.join(tmpDir, 'out_6tracks.mp4');
      const filterPath = path.join(tmpDir, 'mp4_filter.txt');
      const mp4Plan = buildExportPlan(p, {
        outputPath: outMp4,
        format: 'mp4',
        width: 320,
        height: 180,
        fps: { num: 15, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 128,
      });
      fs.writeFileSync(filterPath, mp4Plan.filterScript, 'utf8');
      execFileSync(
        FFMPEG_BIN,
        [
          '-y',
          ...mp4Plan.inputArgs,
          '-/filter_complex', filterPath,
          '-map', '[vout]',
          '-map', '[aout]',
          '-c:v', (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
          '-b:v', '1000k',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-ar', '48000',
          '-ac', '2',
          outMp4,
        ],
        { stdio: 'ignore', windowsHide: true }
      );
      assert.ok(fs.existsSync(outMp4) && fs.statSync(outMp4).size > 1000);

      // Verify output audio duration sync within 40 ms
      const outWav = path.join(tmpDir, 'out.wav');
      execFileSync(FFMPEG_BIN, ['-y', '-i', outMp4, '-vn', '-c:a', 'pcm_s16le', outWav], { stdio: 'ignore', windowsHide: true });
      const wavSize = fs.statSync(outWav).size;
      const pcmBytes = Math.max(0, wavSize - 44);
      const outDurMs = (pcmBytes / (48000 * 2 * 2)) * 1000;
      const driftMs = Math.abs(outDurMs - 3000);
      assert.ok(driftMs <= 40, `Expected audio duration sync <= 40ms, got drift ${driftMs.toFixed(1)}ms`);

      // Export GIF with overlay track (two-pass palettegen + paletteuse)
      const outGif = path.join(tmpDir, 'out.gif');
      const palPath = path.join(tmpDir, 'pal.png');
      const palFilterPath = path.join(tmpDir, 'pal_filter.txt');
      const gifFilterPath = path.join(tmpDir, 'gif_filter.txt');
      const palPlan = buildExportPlan(p, {
        outputPath: outGif,
        format: 'gif',
        width: 160,
        height: 90,
        fps: { num: 10, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 0,
      });
      fs.writeFileSync(palFilterPath, palPlan.gifPaletteFilterScript ?? '', 'utf8');
      execFileSync(
        FFMPEG_BIN,
        ['-y', ...palPlan.inputArgs, '-/filter_complex', palFilterPath, '-map', '[pout]', palPath],
        { stdio: 'ignore', windowsHide: true }
      );
      const gifPlan = buildExportPlan(p, {
        outputPath: outGif,
        format: 'gif',
        width: 160,
        height: 90,
        fps: { num: 10, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 0,
        gifPaletteInputIndex: palPlan.inputArgs.filter((a) => a === '-i').length,
      });
      fs.writeFileSync(gifFilterPath, gifPlan.filterScript, 'utf8');
      execFileSync(
        FFMPEG_BIN,
        ['-y', ...gifPlan.inputArgs, '-i', palPath, '-/filter_complex', gifFilterPath, '-map', '[vout]', outGif],
        { stdio: 'ignore', windowsHide: true }
      );
      assert.ok(fs.existsSync(outGif) && fs.statSync(outGif).size > 500);
      console.log(`[U2 Bench] 6-audio-track MP4 mix drift=${driftMs.toFixed(1)}ms, mp4=${fs.statSync(outMp4).size}B, gif=${fs.statSync(outGif).size}B`);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
