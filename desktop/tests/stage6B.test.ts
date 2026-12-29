import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addClip,
  addMedia,
  addUserPreset,
  BUILT_IN_EXPORT_PRESETS,
  buildExportPlan,
  checkPresetAspectCompatibility,
  createEmptyProject,
  deleteUserPreset,
  renameUserPreset,
  resolvePresetToExportParams,
  validateExportPresetSettings,
} from '../../shared/editor/index';
import {
  loadUserPresets,
  saveUserPresetsAtomic,
} from '../electron/exportPresetsStore';

describe('Stage 6B — Export presets (built-in & user-saved)', () => {
  it('protects built-in presets as read-only and supports save/rename/delete for user presets', () => {
    assert.ok(BUILT_IN_EXPORT_PRESETS.length >= 4);
    assert.ok(BUILT_IN_EXPORT_PRESETS.every((p) => p.builtin === true));

    // Built-ins must only use supported settings (including Match Source FPS)
    const match1080 = BUILT_IN_EXPORT_PRESETS.find((p) => p.id === 'youtube-1080p');
    assert.ok(match1080);
    assert.equal(match1080.settings.fps.mode, 'match-source');

    let user: typeof BUILT_IN_EXPORT_PRESETS = [];
    user = addUserPreset(user, 'My Lecture', {
      format: 'mp4',
      resolution: { mode: 'fixed', width: 1920, height: 1080 },
      fps: { mode: 'match-source' },
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: true,
    });
    assert.equal(user.length, 1);
    assert.equal(user[0].builtin, false);

    // Duplicate name rejected
    assert.throws(() => addUserPreset(user, 'my lecture', user[0].settings));

    // Rename works
    user = renameUserPreset(user, user[0].id, 'My Course HD');
    assert.equal(user[0].name, 'My Course HD');

    // Cannot rename or delete built-ins
    assert.throws(() => renameUserPreset(BUILT_IN_EXPORT_PRESETS, match1080.id, 'Hacked'), /read-only|built-in/i);
    assert.throws(() => deleteUserPreset(BUILT_IN_EXPORT_PRESETS, match1080.id), /read-only|built-in/i);

    // Delete works for user presets
    user = deleteUserPreset(user, user[0].id);
    assert.equal(user.length, 0);
  });

  it('rejects unsupported resolution, fps, or bitrate values', () => {
    const badRes = validateExportPresetSettings({
      format: 'mp4',
      resolution: { mode: 'fixed', width: 1234, height: 567 },
      fps: { mode: 'match-source' },
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: false,
    });
    assert.equal(badRes.ok, false);

    const badGifFps = validateExportPresetSettings({
      format: 'gif',
      resolution: { mode: 'fixed', width: 854, height: 480 },
      fps: { mode: 'fixed', num: 60, den: 1 }, // exporter GIF does not support 60 fps
      qualityPreset: 'recommended',
      customBitrateMbps: 8,
      audioBitrateKbps: 192,
      burnCaptions: false,
    });
    assert.equal(badGifFps.ok, false);
  });

  it('writes user presets atomically and backs up corrupt files without overwriting silently', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-6b-'));
    try {
      const file = path.join(tmpDir, 'export-presets.json');

      // Atomic write + reload
      const saved = addUserPreset([], 'Client Export', {
        format: 'mp4',
        resolution: { mode: 'fixed', width: 1280, height: 720 },
        fps: { mode: 'fixed', num: 30, den: 1 },
        qualityPreset: 'custom',
        customBitrateMbps: 12,
        audioBitrateKbps: 256,
        burnCaptions: false,
      });
      saveUserPresetsAtomic(file, saved);
      const loaded = loadUserPresets(file);
      assert.equal(loaded.ok, true);
      assert.equal(loaded.presets.length, 1);
      assert.equal(loaded.presets[0].name, 'Client Export');
      assert.equal(loaded.presets[0].settings.customBitrateMbps, 12);

      // Corrupt file -> warn, create backup, keep original intact, return empty user list
      fs.writeFileSync(file, '{ not valid json!!!', 'utf8');
      const corruptRes = loadUserPresets(file);
      assert.equal(corruptRes.ok, false);
      assert.equal(corruptRes.presets.length, 0);
      assert.ok(corruptRes.warning && corruptRes.warning.length > 0);
      assert.ok(corruptRes.backupPath && fs.existsSync(corruptRes.backupPath));
      assert.equal(fs.readFileSync(corruptRes.backupPath, 'utf8'), '{ not valid json!!!');
      // Original corrupt file must NOT be silently overwritten
      assert.equal(fs.readFileSync(file, 'utf8'), '{ not valid json!!!');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('produces identical export arguments from a preset and the same manual settings without altering project aspect/framing', () => {
    let proj = createEmptyProject({ id: 'p-6b', name: 'Parity Check' });
    proj = addMedia(proj, {
      id: 'm1',
      name: 'demo.mp4',
      filePath: 'C:/in/demo.mp4',
      kind: 'video',
      durationUs: 10_000_000,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      hasAudio: true,
    });
    proj = addClip(proj, {
      id: 'c1',
      trackId: 'track-v1',
      mediaId: 'm1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10_000_000,
      layout: 'fit',
      volumeBp: 10000,
      opacityBp: 10000,
    });
    const origWidth = proj.settings.width;
    const origHeight = proj.settings.height;

    const preset = BUILT_IN_EXPORT_PRESETS.find((p) => p.id === 'youtube-1080p')!;
    const resolved = resolvePresetToExportParams(preset, proj);

    // Project aspect untouched
    assert.equal(proj.settings.width, origWidth);
    assert.equal(proj.settings.height, origHeight);

    const outPath = 'C:/out/test.mp4';
    const planFromPreset = buildExportPlan(proj, {
      outputPath: outPath,
      width: resolved.width,
      height: resolved.height,
      fps: resolved.fps,
      videoBitrateKbps: resolved.videoBitrateMbps * 1000,
      audioBitrateKbps: resolved.audioBitrateKbps,
      burnCaptions: resolved.burnCaptions,
    });
    const planManual = buildExportPlan(proj, {
      outputPath: outPath,
      width: 1920,
      height: 1080,
      fps: { num: 30, den: 1 },
      videoBitrateKbps: 8000,
      audioBitrateKbps: 192,
      burnCaptions: false,
    });

    assert.deepEqual(planFromPreset, planManual);
  });

  it('marks aspect-mismatched presets unavailable with a clear reason for 16:9 and 9:16 projects', () => {
    const proj16x9 = createEmptyProject({ id: 'p-16x9', name: 'Landscape' });
    const proj9x16 = {
      ...createEmptyProject({ id: 'p-9x16', name: 'Vertical' }),
      settings: {
        ...proj16x9.settings,
        width: 1080,
        height: 1920,
      },
    };

    const shorts = BUILT_IN_EXPORT_PRESETS.find((p) => p.id === 'shorts-9x16')!;
    const yt1080 = BUILT_IN_EXPORT_PRESETS.find((p) => p.id === 'youtube-1080p')!;

    // 16:9 project: Shorts 9:16 MUST be blocked with reason; YouTube 16:9 allowed
    const sOn16 = checkPresetAspectCompatibility(shorts, proj16x9);
    assert.equal(sOn16.compatible, false);
    assert.match(sOn16.reason || '', /9:16/);
    assert.match(sOn16.reason || '', /16:9/);
    assert.equal(checkPresetAspectCompatibility(yt1080, proj16x9).compatible, true);

    // 9:16 project: Shorts 9:16 allowed; YouTube 16:9 MUST be blocked with reason
    assert.equal(checkPresetAspectCompatibility(shorts, proj9x16).compatible, true);
    const ytOn9 = checkPresetAspectCompatibility(yt1080, proj9x16);
    assert.equal(ytOn9.compatible, false);
    assert.match(ytOn9.reason || '', /16:9/);
    assert.match(ytOn9.reason || '', /9:16/);
  });
});
