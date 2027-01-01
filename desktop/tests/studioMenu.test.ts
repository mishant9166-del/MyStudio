import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sceneReducer } from '../renderer/src/utils/sceneReducer';
import type { AppState, SceneSource } from '../../shared/types';

function makeStateWithSources(): { state: AppState; camera: SceneSource; pdf: SceneSource; image: SceneSource; tmpFile: string } {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage1-'));
  const tmpFile = path.join(tmpDir, 'sample.png');
  fs.writeFileSync(tmpFile, Buffer.from('not-a-real-png'));

  const camera = {
    id: 'cam-1',
    type: 'camera',
    name: 'Studio Webcam',
    deviceId: 'dev-cam-1',
    visible: true,
    locked: false,
    zIndex: 2,
    opacity: 0.9,
    flipX: true,
    cornerRadius: 24,
    transform: { x: 120, y: 80, width: 640, height: 360, rotation: 5 },
    crop: { left: 10, right: 10, top: 0, bottom: 0 },
  } as SceneSource;

  const pdf = {
    id: 'pdf-1',
    type: 'pdf',
    name: 'Notes.pdf',
    file: tmpFile,
    currentPage: 4,
    totalPages: 12,
    visible: true,
    locked: true,
    zIndex: 1,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  } as SceneSource;

  const image = {
    id: 'img-1',
    type: 'image',
    name: 'sample.png',
    filePath: tmpFile,
    visible: true,
    locked: false,
    zIndex: 0,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  } as SceneSource;

  const state: AppState = {
    scenes: [{ id: 'scene-1', name: 'Preset 1', sources: [image, pdf, camera] }],
    activeSceneId: 'scene-1',
    resolution: '1080p',
    fps: 30,
  };

  return { state, camera, pdf, image, tmpFile };
}

describe('Studio Stage 1 — Right-click menu & undoable removal', () => {
  it('removes a source without deleting its file on disk, and RESTORE_SOURCES restores exact position, zIndex, and settings', () => {
    const { state, pdf, tmpFile } = makeStateWithSources();
    const snapshot = JSON.parse(JSON.stringify(pdf)) as SceneSource;

    const afterRemove = sceneReducer(state, {
      type: 'REMOVE_SOURCE',
      payload: { sceneId: 'scene-1', sourceId: 'pdf-1' },
    });

    assert.equal(afterRemove.scenes[0].sources.length, 2);
    assert.equal(afterRemove.scenes[0].sources.some((s) => s.id === 'pdf-1'), false);
    assert.equal(fs.existsSync(tmpFile), true, 'removing a layer must never delete the source file from disk');

    const afterUndo = sceneReducer(afterRemove, {
      type: 'RESTORE_SOURCES',
      payload: { sceneId: 'scene-1', sources: [snapshot] },
    });

    assert.equal(afterUndo.scenes[0].sources.length, 3);
    const restored = afterUndo.scenes[0].sources.find((s) => s.id === 'pdf-1') as any;
    assert.ok(restored);
    assert.equal(restored.zIndex, 1, 'layer order must be preserved (not bumped to maxZ + 1)');
    assert.deepEqual(restored.transform, snapshot.transform);
    assert.equal(restored.locked, true);
    assert.equal(restored.currentPage, 4);
    assert.equal(restored.totalPages, 12);
    assert.equal(restored.file, tmpFile);

    // Cleanup temp directory
    fs.rmSync(path.dirname(tmpFile), { recursive: true, force: true });
  });

  it('restores a camera source with exact flipX, cornerRadius, opacity, crop, and deviceId, without duplicating on repeat', () => {
    const { state, camera, tmpFile } = makeStateWithSources();
    const snapshot = JSON.parse(JSON.stringify(camera)) as SceneSource;

    const removed = sceneReducer(state, {
      type: 'REMOVE_SOURCE',
      payload: { sceneId: 'scene-1', sourceId: 'cam-1' },
    });
    const restoredOnce = sceneReducer(removed, {
      type: 'RESTORE_SOURCES',
      payload: { sceneId: 'scene-1', sources: [snapshot] },
    });
    const restoredTwice = sceneReducer(restoredOnce, {
      type: 'RESTORE_SOURCES',
      payload: { sceneId: 'scene-1', sources: [snapshot] },
    });

    assert.equal(restoredTwice.scenes[0].sources.length, 3);
    const cam = restoredTwice.scenes[0].sources.find((s) => s.id === 'cam-1') as any;
    assert.equal(cam.deviceId, 'dev-cam-1');
    assert.equal(cam.flipX, true);
    assert.equal(cam.cornerRadius, 24);
    assert.equal(cam.opacity, 0.9);
    assert.equal(cam.zIndex, 2);
    assert.deepEqual(cam.crop, { left: 10, right: 10, top: 0, bottom: 0 });

    fs.rmSync(path.dirname(tmpFile), { recursive: true, force: true });
  });

  it('SourcePanel menu has Add, Remove, Manage Layers, and Properties with confirmed Remove all', () => {
    const sourcePanelPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/SourcePanel.tsx');
    const code = fs.readFileSync(sourcePanelPath, 'utf8');

    assert.match(code, /id:\s*'add'/);
    assert.match(code, /id:\s*'remove'/);
    assert.match(code, /id:\s*'manage'/);
    assert.match(code, /id:\s*'props'/);
    assert.match(code, /id:\s*'remove-all'/);
    assert.match(code, /mystudio-open-properties/);
    assert.match(code, /Files on disk will not be deleted/);
  });

  it('uses legacy flat menu for Presets panel and new menu only on preview canvas right-click', () => {
    const sourcePanelCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/sources/SourcePanel.tsx'),
      'utf8'
    );
    const presetsPanelCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/sidebar/PresetsPanel.tsx'),
      'utf8'
    );
    const previewCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx'),
      'utf8'
    );

    // Presets panel opens legacy flat menu
    assert.match(presetsPanelCode, /open-source-menu.*variant:\s*'legacy'/);
    // Preview canvas right-click opens new preview menu
    assert.match(previewCode, /open-source-menu.*variant:\s*'preview'/);
    // SourcePanel defaults unknown callers to legacy and separates both menu lists cleanly
    assert.match(sourcePanelCode, /variant === 'preview' \? 'preview' : 'legacy'/);
    assert.match(sourcePanelCode, /const legacyMenuItems: ContextMenuItem\[\]/);
    assert.match(sourcePanelCode, /const previewMenuItems: ContextMenuItem\[\]/);
    assert.match(sourcePanelCode, /mystudio-open-sidebar-tab.*'effects'/);
    assert.match(sourcePanelCode, /mystudio-open-properties/);
  });

  it('PreviewArea releases removed camera/audio devices without stopping recording or streaming', () => {
    const previewPath = path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx');
    const code = fs.readFileSync(previewPath, 'utf8');

    const cleanupStart = code.indexOf('audioEngine.removeExternalInput(sourceId);');
    assert.ok(cleanupStart > 0, 'expected source cleanup block to detach external audio');
    const cleanupBlock = code.slice(cleanupStart, cleanupStart + 700);

    assert.match(cleanupBlock, /sharedCamReleaseRef\.current\[sourceId\]\(\)/);
    assert.match(cleanupBlock, /stream\.getTracks\(\)\.forEach\(track => track\.stop\(\)\)/);
    assert.doesNotMatch(cleanupBlock, /mediaRecorder\.stop\(\)/);
    assert.doesNotMatch(cleanupBlock, /streamRecorder\.stop\(\)/);
  });
});
