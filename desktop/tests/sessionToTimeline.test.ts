import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  buildProjectFromSession,
  SESSION_MANIFEST_VERSION,
  type LiveSessionManifest,
} from '../../shared/editor/sessionToTimeline';
import {
  buildRemuxWebmArgs,
  DEFAULT_ISO_MIN_FREE_BYTES,
  loadSessionManifest,
  registerMarkerHotkey,
  remuxIsoWebm,
  saveSessionManifestAtomic,
  shouldStopIsoForDiskSpace,
} from '../electron/sessionHelpers';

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

describe('buildProjectFromSession (Batch 7)', () => {
  it('turns scene switches into real editable cuts, keeps signed sync offsets and markers, and protects against failed ISO sources', () => {
    const manifest: LiveSessionManifest = {
      version: SESSION_MANIFEST_VERSION,
      sessionId: 'sess-1',
      name: 'Live Stream #1',
      startedAt: '2026-12-26T10:00:00.000Z',
      durationUs: 30_000_000,
      mainRecording: {
        filePath: 'C:\\rec\\main.mp4',
        durationUs: 30_000_000,
        width: 1920,
        height: 1080,
        fps: { num: 30, den: 1 },
        hasAudio: true,
      },
      isoSources: [
        {
          sourceId: 'cam-1',
          name: 'Facecam',
          kind: 'video',
          filePath: 'C:\\rec\\iso\\cam-1.webm',
          durationUs: 30_000_000,
          startOffsetUs: 25_000, // +25 ms
          width: 1280,
          height: 720,
          fps: { num: 30, den: 1 },
          hasAudio: false,
        },
        {
          sourceId: 'cam-2',
          name: 'Broken Cam',
          kind: 'video',
          filePath: 'C:\\rec\\iso\\cam-2.webm',
          durationUs: 0,
          startOffsetUs: 0,
          failed: true,
          error: 'Device disconnected',
        },
        {
          sourceId: 'mic-1',
          name: 'USB Mic',
          kind: 'audio',
          filePath: 'C:\\rec\\iso\\mic-1.webm',
          durationUs: 30_000_000,
          startOffsetUs: -12_000, // -12 ms
        },
      ],
      sceneSwitches: [
        { id: 'sw-1', timeUs: 0, sceneId: 'sc-1', sceneName: 'Intro (ISO)', isoSourceIds: ['cam-1'] },
        { id: 'sw-2', timeUs: 10_000_000, sceneId: 'sc-2', sceneName: 'Screen Share (no ISO)', isoSourceIds: [] },
        { id: 'sw-3', timeUs: 20_000_000, sceneId: 'sc-3', sceneName: 'Outro (ISO)', isoSourceIds: ['cam-1'] },
      ],
      markers: [
        { id: 'mk-2', timeUs: 22_000_000, label: 'Good quote' },
        { id: 'mk-1', timeUs: 5_000_000, label: 'Great moment' },
      ],
    };

    const { project, warnings } = buildProjectFromSession(manifest, 'proj-1');

    // Failed ISO produces a warning without losing the session.
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /Broken Cam/);
    assert.match(warnings[0], /Device disconnected/);

    // Main recording is always in Media Library; failed ISO is skipped.
    assert.ok(project.media.some((m) => m.filePath === 'C:\\rec\\main.mp4'));
    assert.ok(project.media.some((m) => m.filePath === 'C:\\rec\\iso\\cam-1.webm'));
    assert.ok(project.media.some((m) => m.filePath === 'C:\\rec\\iso\\mic-1.webm'));
    assert.ok(!project.media.some((m) => m.filePath === 'C:\\rec\\iso\\cam-2.webm'));

    // Sync offsets and syncLocked preserved on ISO tracks.
    const camTrack = project.tracks.find((t) => t.id === 'track-iso-cam-1');
    const micTrack = project.tracks.find((t) => t.id === 'track-iso-mic-1');
    assert.equal(camTrack?.syncOffsetUs, 25_000);
    assert.equal(camTrack?.syncLocked, true);
    assert.equal(micTrack?.syncOffsetUs, -12_000);
    assert.equal(micTrack?.syncLocked, true);

    // Scene switches produced real editable cuts on cam-1 AND fallback main recording on V1 for the middle scene.
    const camClips = project.clips.filter((c) => c.trackId === 'track-iso-cam-1');
    assert.equal(camClips.length, 2);
    assert.equal(camClips[0].sourceInUs, 0);
    assert.equal(camClips[0].sourceOutUs, 10_000_000);
    assert.equal(camClips[1].sourceInUs, 20_000_000);
    assert.equal(camClips[1].sourceOutUs, 30_000_000);

    const v1FallbackClips = project.clips.filter((c) => c.trackId === 'track-v1');
    assert.equal(v1FallbackClips.length, 1);
    assert.equal(v1FallbackClips[0].timelineStartUs, 10_000_000);
    assert.equal(v1FallbackClips[0].sourceInUs, 10_000_000);
    assert.equal(v1FallbackClips[0].sourceOutUs, 20_000_000);

    // Markers sorted by exact integer microseconds.
    assert.deepEqual(
      project.markers.map((m) => m.timeUs),
      [5_000_000, 22_000_000]
    );
    assert.equal(project.sceneSwitches.length, 3);
  });

  it('places main recording on V1 when no ISO sources were recorded so timeline is never blank', () => {
    const manifest: LiveSessionManifest = {
      version: SESSION_MANIFEST_VERSION,
      sessionId: 'sess-no-iso',
      name: 'Main Only',
      startedAt: '2026-12-26T10:00:00.000Z',
      durationUs: 12_000_000,
      mainRecording: {
        filePath: 'C:\\rec\\main_only.mp4',
        durationUs: 12_000_000,
        hasAudio: true,
      },
      isoSources: [],
      sceneSwitches: [],
      markers: [],
    };

    const { project, warnings } = buildProjectFromSession(manifest, 'proj-2');
    assert.deepEqual(warnings, []);
    assert.equal(project.clips.length, 1);
    assert.equal(project.clips[0].trackId, 'track-v1');
    assert.equal(project.clips[0].sourceInUs, 0);
    assert.equal(project.clips[0].sourceOutUs, 12_000_000);
  });
});

describe('Batch 7 disk guard, global hotkey, manifest & WebM remux', () => {
  it('stops ISO recorders before free disk space drops below reserve threshold', () => {
    assert.equal(DEFAULT_ISO_MIN_FREE_BYTES, 2 * 1024 * 1024 * 1024);

    const low = shouldStopIsoForDiskSpace(1_000_000_000, DEFAULT_ISO_MIN_FREE_BYTES);
    assert.equal(low.stopIso, true);
    assert.match(low.warning || '', /Low disk space/i);

    const ok = shouldStopIsoForDiskSpace(10 * 1024 * 1024 * 1024, DEFAULT_ISO_MIN_FREE_BYTES);
    assert.equal(ok.stopIso, false);
    assert.equal(ok.warning, undefined);
  });

  it('warns clearly when global Ctrl+Shift+M hotkey cannot be registered', () => {
    const failing = registerMarkerHotkey(
      { register: () => false, unregister: () => {} },
      'CommandOrControl+Shift+M',
      () => {}
    );
    assert.equal(failing.ok, false);
    assert.match(failing.error || '', /Another app may already be using it/i);

    const working = registerMarkerHotkey(
      { register: () => true, unregister: () => {} },
      'CommandOrControl+Shift+M',
      () => {}
    );
    assert.equal(working.ok, true);
    assert.equal(working.error, undefined);
  });

  it('saves and loads session manifest atomically', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-sess-'));
    try {
      const manifestPath = path.join(dir, 'demo.session.json');
      const data = { sessionId: 'abc', markers: [{ id: 'm1', timeUs: 1_234_567, label: 'Mark' }] };
      saveSessionManifestAtomic(manifestPath, data);
      const loaded = loadSessionManifest<typeof data>(manifestPath);
      assert.deepEqual(loaded, data);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('remuxes a recorded WebM via bundled FFmpeg stream copy without modifying raw input', async () => {
    const args = buildRemuxWebmArgs('in.webm', 'out.webm');
    assert.deepEqual(args, ['-y', '-i', 'in.webm', '-c', 'copy', '-map', '0', 'out.webm']);

    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled LGPL FFmpeg not found for remux test');

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-remux-'));
    try {
      const rawPath = path.join(dir, 'raw.webm');
      const remuxedPath = path.join(dir, 'remuxed.webm');

      execFileSync(ffmpegPath, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=320x180:d=1:r=30',
        '-c:v',
        'libvpx',
        '-b:v',
        '300k',
        rawPath,
      ]);
      const rawSizeBefore = fs.statSync(rawPath).size;

      const res = await remuxIsoWebm(ffmpegPath, rawPath, remuxedPath);
      assert.equal(res.ok, true, res.error);
      assert.ok(fs.existsSync(remuxedPath));
      assert.ok(fs.statSync(remuxedPath).size > 0);
      assert.equal(fs.statSync(rawPath).size, rawSizeBefore);

      // Missing input returns clear error without throwing
      const bad = await remuxIsoWebm(ffmpegPath, path.join(dir, 'missing.webm'), path.join(dir, 'bad.webm'));
      assert.equal(bad.ok, false);
      assert.match(bad.error || '', /not found/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
