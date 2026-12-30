import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getSceneStoragePaths,
  loadSceneStateFromDisk,
  stripUneditedDefaultLiveLayers,
} from '../electron/sceneStorage';
import { getThumbnailIntervalMs } from '../renderer/src/utils/thumbnailStreamPool';
import {
  resolveTargetPreset,
  requiresUserConfirmation,
  isDisallowedAiTool,
} from '../renderer/src/ai/studioActionGuards';

describe('Studio Part 2 & Part 3: LIVE Layer Cleanup, Live Thumbnails & AI Guards', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-complete-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('backs up and removes unedited default LIVE layer, while keeping user-edited LIVE layer', () => {
    const state = {
      scenes: [
        {
          id: 'p1',
          name: 'Preset 1',
          sources: [
            { id: 'scr', type: 'screen', name: 'Screen Capture', transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 } },
            {
              id: 'live-unedited',
              type: 'text',
              name: 'LIVE',
              text: 'LIVE',
              color: '#ff0000',
              fontSize: 72,
              transform: { x: 50, y: 950, width: 200, height: 100, rotation: 0 },
            },
          ],
        },
        {
          id: 'p2',
          name: 'Preset 2',
          sources: [
            {
              id: 'live-edited',
              type: 'text',
              name: 'LIVE',
              text: 'LIVE NOW',
              color: '#00ff00',
              fontSize: 48,
              transform: { x: 100, y: 900, width: 240, height: 100, rotation: 0 },
            },
          ],
        },
      ],
      activeSceneId: 'p1',
    };

    const paths = getSceneStoragePaths(tmpDir);
    fs.writeFileSync(paths.primary, JSON.stringify(state), 'utf-8');

    const loaded = loadSceneStateFromDisk(tmpDir);
    assert.equal(loaded.state.scenes[0].sources.length, 1);
    assert.equal(loaded.state.scenes[0].sources[0].id, 'scr');
    // User-edited LIVE layer in Preset 2 must be preserved
    assert.equal(loaded.state.scenes[1].sources.length, 1);
    assert.equal(loaded.state.scenes[1].sources[0].id, 'live-edited');
    // Backup must exist before removal
    assert.equal(fs.existsSync(paths.liveCleanupBackup), true);

    // Also test pure helper
    const pure = stripUneditedDefaultLiveLayers(state);
    assert.equal(pure.removedCount, 1);
  });

  it('throttles live preset thumbnails to ~10 fps normally and ~4 fps when recording or busy', () => {
    assert.equal(getThumbnailIntervalMs(false, 4), 100);
    assert.equal(getThumbnailIntervalMs(true, 4), 250);
    assert.equal(getThumbnailIntervalMs(false, 20), 250);
  });

  it('AI never falls back to another preset when requested preset does not exist', () => {
    const scenes: any[] = [
      { id: '1', name: 'Preset 1', sources: [] },
      { id: '2', name: 'Preset 2', sources: [] },
      { id: '3', name: 'Preset 3', sources: [] },
    ];
    const missing = resolveTargetPreset(scenes, scenes[0], 'Preset 5');
    assert.equal(missing.preset, null);
    assert.match(missing.error || '', /Preset "Preset 5" was not found/);

    const found = resolveTargetPreset(scenes, scenes[0], 'Preset 2');
    assert.equal(found.preset?.id, '2');
    assert.equal(found.error, null);
  });

  it('AI requires confirmation before Go Live, stopping recording/stream, or deleting', () => {
    assert.equal(requiresUserConfirmation('control_capture', { action: 'start_stream' }).required, true);
    assert.equal(requiresUserConfirmation('control_capture', { action: 'stop_stream' }).required, true);
    assert.equal(requiresUserConfirmation('control_capture', { action: 'stop_recording' }).required, true);
    assert.equal(requiresUserConfirmation('manage_preset', { action: 'delete', presetNameOrId: 'Preset 2' }).required, true);
    assert.equal(requiresUserConfirmation('manage_preset', { action: 'clear_layers' }).required, true);
    assert.equal(requiresUserConfirmation('remove_layer', { target: 'Camera' }).required, true);

    // Allowed when confirmed: true
    assert.equal(requiresUserConfirmation('control_capture', { action: 'start_stream', confirmed: true }).required, false);
    assert.equal(requiresUserConfirmation('remove_layer', { target: 'Camera', confirmed: true }).required, false);
    // Allowed without confirmation for safe non-destructive actions
    assert.equal(requiresUserConfirmation('control_capture', { action: 'start_recording' }).required, false);
  });

  it('AI blocks free file browsing, shell, camera/screen viewing, and billing tools', () => {
    assert.equal(isDisallowedAiTool('list_user_files'), true);
    assert.equal(isDisallowedAiTool('run_shell'), true);
    assert.equal(isDisallowedAiTool('capture_screen_for_ai'), true);
    assert.equal(isDisallowedAiTool('view_camera'), true);
    assert.equal(isDisallowedAiTool('billing_change'), true);
    assert.equal(isDisallowedAiTool('add_source'), false);
  });
});
