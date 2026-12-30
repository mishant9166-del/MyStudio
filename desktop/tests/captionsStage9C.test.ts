import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  addClip,
  addMedia,
  buildAssFromCues,
  buildExportPlan,
  buildSrtFromProject,
  buildVttFromProject,
  createEmptyProject,
  cutWordFromTimeline,
  DEFAULT_CAPTION_FONT,
  editTranscriptWordText,
  escapeAssText,
  escapeFfmpegFilterPath,
  formatAssTimestamp,
  formatSrtTimestamp,
  formatVttTimestamp,
  getProjectCaptionCues,
  moveClip,
  setMediaTranscript,
  type EditorProject,
  type SourceTranscriptWord,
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

function makeProject(): EditorProject {
  let p = createEmptyProject({
    id: 'proj-9c',
    name: 'Captions Export Test',
    settings: { width: 640, height: 360, fps: { num: 30, den: 1 } },
  });
  p = addMedia(p, {
    id: 'm1',
    name: 'clip.mp4',
    filePath: 'C:\\clips\\clip.mp4',
    kind: 'video',
    durationUs: 10_000_000,
    hasAudio: true,
  });
  const words: SourceTranscriptWord[] = [
    { id: 'w1', mediaId: 'm1', text: 'नमस्ते', sourceStartUs: 200_000, sourceEndUs: 700_000 },
    { id: 'w2', mediaId: 'm1', text: 'दुनिया!', sourceStartUs: 750_000, sourceEndUs: 1_250_000 },
    { id: 'w3', mediaId: 'm1', text: 'Hello', sourceStartUs: 1_300_000, sourceEndUs: 1_800_000 },
    { id: 'w4', mediaId: 'm1', text: 'स्माइल', sourceStartUs: 1_850_000, sourceEndUs: 2_300_000 },
  ];
  p = setMediaTranscript(p, 'm1', words, 'auto');
  p = addClip(p, {
    id: 'c1',
    trackId: 'track-v1',
    mediaId: 'm1',
    timelineStartUs: 0,
    sourceInUs: 0,
    sourceOutUs: 3_000_000,
    opacityBp: 10000,
    volumeBp: 10000,
    layout: 'fit',
  });
  return p;
}

describe('Batch 9 Stage 9C: SRT / VTT / ASS formatting & timeline accuracy', () => {
  it('formats exact integer microsecond timestamps for SRT, VTT, and ASS', () => {
    assert.equal(formatSrtTimestamp(3_723_456_000), '01:02:03,456');
    assert.equal(formatVttTimestamp(3_723_456_000), '01:02:03.456');
    assert.equal(formatAssTimestamp(3_723_456_000), '1:02:03.46');
  });

  it('escapes Windows paths with spaces and apostrophes for FFmpeg ass= filter', () => {
    const raw = "C:\\Users\\Vikas\\My Studio's Captions\\sub.ass";
    const escaped = escapeFfmpegFilterPath(raw);
    assert.equal(escaped, "C\\:/Users/Vikas/My Studio'\\\\\\''s Captions/sub.ass");
  });

  it('escapes ASS control braces and preserves explicit newlines', () => {
    assert.equal(escapeAssText('a {b}\\c\nd'), 'a \\{b\\}\\\\c\\Nd');
  });

  it('reflects word cuts, clip moves, and manual Latin edits accurately in UTF-8 SRT and VTT', () => {
    let p = makeProject();
    // Manually edit Devanagari 'स्माइल' -> Latin 'smile'
    p = editTranscriptWordText(p, 'm1', 'w4', 'smile');
    // Cut 'Hello' (w3)
    p = cutWordFromTimeline(p, { clipId: 'c1', wordId: 'w3' });
    // Move the remaining clips forward by 1 second on timeline
    p = moveClip(p, 'c1-r', p.clips.find((c) => c.id === 'c1-r')!.timelineStartUs + 1_000_000);
    p = moveClip(p, 'c1', 1_000_000);

    const srt = buildSrtFromProject(p);
    const vtt = buildVttFromProject(p);

    assert.ok(srt.includes('नमस्ते दुनिया!'));
    assert.ok(srt.includes('smile'));
    assert.equal(srt.includes('Hello'), false, 'cut word must NOT appear in SRT');
    assert.equal(srt.includes('स्माइल'), false, 'edited word old text must NOT appear in SRT');
    assert.ok(srt.includes('00:00:01,200 --> 00:00:02,250'), 'moved clip timestamp must shift by +1s');

    assert.ok(vtt.startsWith('WEBVTT\n\n'));
    assert.ok(vtt.includes('00:00:01.200 --> 00:00:02.250'));
    assert.ok(vtt.includes('smile'));
    assert.equal(vtt.includes('\uFFFD'), false);
  });

  it('generates ASS matching preview font, bottom-center alignment, and translucent black box', () => {
    const p = makeProject();
    const cues = getProjectCaptionCues(p);
    const ass = buildAssFromCues(cues, { width: 1920, height: 1080 });
    assert.ok(ass.includes('PlayResX: 1920'));
    assert.ok(ass.includes('PlayResY: 1080'));
    assert.ok(ass.includes(DEFAULT_CAPTION_FONT));
    assert.ok(ass.includes('&H40000000')); // 75% opaque black matching bg-black/75
    assert.ok(ass.includes(',3,')); // BorderStyle=3 opaque/translucent box
    assert.ok(ass.includes(',2,')); // Alignment=2 bottom-center
    assert.ok(ass.includes('नमस्ते दुनिया!'));
    assert.ok(ass.includes('Hello स्माइल'));
  });
});

describe('Batch 9 Stage 9C: Real bundled LGPL FFmpeg Hindi & mixed burn-in', () => {
  it('burns Hindi Devanagari and English text from a Windows path with spaces and an apostrophe, and cleans up temp files', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg must exist');

    // Directory name intentionally includes spaces AND an apostrophe
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "My Studio's Captions "));
    try {
      const srcPath = path.join(dir, 'base.mp4');
      const assPath = path.join(dir, 'captions.ass');
      const filterPath = path.join(dir, 'filter.txt');
      const outBurned = path.join(dir, 'burned.mp4');
      const outControl = path.join(dir, 'control.mp4');

      // Generate a 2-second dark-blue test video with silence
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=c=0x112244:s=640x360:d=2:r=30',
        '-f',
        'lavfi',
        '-i',
        'anullsrc=r=48000:cl=stereo:d=2',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        srcPath,
      ]);

      let p = createEmptyProject({
        id: 'proj-burn',
        name: 'Burn Test',
        settings: { width: 640, height: 360, fps: { num: 30, den: 1 } },
      });
      p = addMedia(p, {
        id: 'm1',
        name: 'base.mp4',
        filePath: srcPath,
        kind: 'video',
        durationUs: 2_000_000,
        hasAudio: true,
      });
      p = setMediaTranscript(
        p,
        'm1',
        [
          { id: 'w1', mediaId: 'm1', text: 'नमस्ते', sourceStartUs: 100_000, sourceEndUs: 600_000 },
          { id: 'w2', mediaId: 'm1', text: 'दुनिया!', sourceStartUs: 650_000, sourceEndUs: 1_100_000 },
          { id: 'w3', mediaId: 'm1', text: 'Hello', sourceStartUs: 1_150_000, sourceEndUs: 1_500_000 },
          { id: 'w4', mediaId: 'm1', text: 'MyStudio', sourceStartUs: 1_520_000, sourceEndUs: 1_900_000 },
        ],
        'auto'
      );
      p = addClip(p, {
        id: 'c1',
        trackId: 'track-v1',
        mediaId: 'm1',
        timelineStartUs: 0,
        sourceInUs: 0,
        sourceOutUs: 2_000_000,
        opacityBp: 10000,
        volumeBp: 10000,
        layout: 'fit',
      });

      const cues = getProjectCaptionCues(p);
      fs.writeFileSync(assPath, buildAssFromCues(cues, { width: 640, height: 360 }), 'utf8');

      // Burned export using the exact buildExportPlan filter script pipeline
      const burnedPlan = buildExportPlan(p, {
        outputPath: outBurned,
        width: 640,
        height: 360,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        burnCaptions: true,
        subtitleAssPath: assPath,
      });
      assert.ok(burnedPlan.filterScript.includes("ass='"));
      fs.writeFileSync(filterPath, burnedPlan.filterScript, 'utf8');
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        ...burnedPlan.inputArgs,
        '-/filter_complex',
        filterPath,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        outBurned,
      ]);

      // Control export WITHOUT burn-in
      const controlPlan = buildExportPlan(p, {
        outputPath: outControl,
        width: 640,
        height: 360,
        fps: { num: 30, den: 1 },
        videoBitrateKbps: 1000,
        audioBitrateKbps: 128,
        preferredEncoder: (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
      });
      fs.writeFileSync(filterPath, controlPlan.filterScript, 'utf8');
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        ...controlPlan.inputArgs,
        '-/filter_complex',
        filterPath,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        outControl,
      ]);

      assert.equal(fs.existsSync(outBurned), true);
      assert.ok(fs.statSync(outBurned).size > 0);

      // Extract a frame at t=1.0s from both outputs and confirm caption pixels were actually burned in
      const rawBurned = execFileSync(ffmpegPath, [
        '-v',
        'error',
        '-ss',
        '1.0',
        '-i',
        outBurned,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ]);
      const rawControl = execFileSync(ffmpegPath, [
        '-v',
        'error',
        '-ss',
        '1.0',
        '-i',
        outControl,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        'pipe:1',
      ]);

      assert.equal(rawBurned.length, 640 * 360 * 3);
      assert.equal(rawControl.length, 640 * 360 * 3);

      // Count significantly bright (white caption text) pixels in bottom third (y >= 240)
      let brightDiffPixels = 0;
      for (let y = 240; y < 360; y++) {
        for (let x = 0; x < 640; x++) {
          const i = (y * 640 + x) * 3;
          const bLuma = (rawBurned[i] + rawBurned[i + 1] + rawBurned[i + 2]) / 3;
          const cLuma = (rawControl[i] + rawControl[i + 1] + rawControl[i + 2]) / 3;
          if (bLuma - cLuma > 100) brightDiffPixels++;
        }
      }
      assert.ok(
        brightDiffPixels > 50,
        `Expected burned Hindi+English caption pixels in bottom third, got ${brightDiffPixels}`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(dir), false, 'Temp subtitle directory must be deleted');
  });
});
