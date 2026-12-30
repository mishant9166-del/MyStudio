import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  getSceneStoragePaths,
  loadSceneStateFromDisk,
  saveSceneStateToDisk,
  saveMigrationBackupToDisk,
} from '../electron/sceneStorage';
import {
  resolveCameraDevice,
  isPermissionError,
  getFileBaseName,
} from '../renderer/src/utils/sourceRecovery';
import { getStartupAudioMonitoring } from '../renderer/src/utils/audioDefaults';

describe('Stage 2: Scene Storage, Camera Recovery & Startup Audio', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage2-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('saves scenes.json, rotates scenes.backup.json, and recovers from corrupt primary', () => {
    const v1 = { scenes: [{ id: 's1', name: 'Preset 1', sources: [] }], activeSceneId: 's1', resolution: '1080p', fps: 30 };
    const v2 = { scenes: [{ id: 's1', name: 'Preset 1', sources: [] }, { id: 's2', name: 'Preset 2', sources: [] }], activeSceneId: 's2', resolution: '1080p', fps: 30 };

    assert.equal(saveSceneStateToDisk(tmpDir, v1).ok, true);
    assert.equal(saveSceneStateToDisk(tmpDir, v2).ok, true);

    const paths = getSceneStoragePaths(tmpDir);
    assert.equal(fs.existsSync(paths.primary), true);
    assert.equal(fs.existsSync(paths.backup), true);

    const loaded = loadSceneStateFromDisk(tmpDir);
    assert.equal(loaded.fromBackup, false);
    assert.equal(loaded.state.scenes.length, 2);

    // Corrupt primary and verify fallback to backup
    fs.writeFileSync(paths.primary, '{corrupt json', 'utf-8');
    const recovered = loadSceneStateFromDisk(tmpDir);
    assert.equal(recovered.fromBackup, true);
    assert.equal(recovered.state.scenes.length, 1);
    assert.equal(recovered.state.activeSceneId, 's1');
  });

  it('writes migration backup once without overwriting existing backup', () => {
    const legacy = JSON.stringify({ scenes: [{ id: 'old', name: 'Old Preset', sources: [] }], activeSceneId: 'old' });
    const first = saveMigrationBackupToDisk(tmpDir, legacy);
    assert.equal(first.ok, true);

    const paths = getSceneStoragePaths(tmpDir);
    assert.equal(fs.readFileSync(paths.migrationBackup, 'utf-8'), legacy);

    // Subsequent call should not clobber original migration backup
    saveMigrationBackupToDisk(tmpDir, '{"scenes":[]}');
    assert.equal(fs.readFileSync(paths.migrationBackup, 'utf-8'), legacy);
  });

  it('matches camera by name if deviceId changed across restarts', () => {
    const available = [
      { id: 'usb-cam-999', name: 'FaceTime HD Camera' },
      { id: 'usb-cam-888', name: 'Logitech BRIO' },
    ];
    const matched = resolveCameraDevice('old-id-123', 'Logitech BRIO', available);
    assert.equal(matched.deviceId, 'usb-cam-888');
    assert.equal(matched.deviceName, 'Logitech BRIO');
    assert.equal(matched.matchedByName, true);

    const exact = resolveCameraDevice('usb-cam-999', 'Renamed Cam', available);
    assert.equal(exact.deviceId, 'usb-cam-999');
    assert.equal(exact.matchedByName, false);
  });

  it('classifies permission errors and extracts file base names cleanly', () => {
    assert.equal(isPermissionError({ name: 'NotAllowedError', message: '' }), true);
    assert.equal(isPermissionError({ name: 'Error', message: 'Screen Recording permission denied' }), true);
    assert.equal(isPermissionError({ name: 'Error', message: 'Device disconnected' }), false);
    assert.equal(getFileBaseName('/Users/test/Documents/deck.pdf', 'PDF'), 'deck.pdf');
    assert.equal(getFileBaseName('C:\\Slides\\talk.pptx', 'PPT'), 'talk.pptx');
  });

  it('always initializes audioMonitoring as false on startup even if localStorage had true', () => {
    assert.equal(getStartupAudioMonitoring('true'), false);
    assert.equal(getStartupAudioMonitoring('false'), false);
    assert.equal(getStartupAudioMonitoring(null), false);
  });
});
