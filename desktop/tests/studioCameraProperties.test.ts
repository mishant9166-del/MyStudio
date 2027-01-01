import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppState, CameraSource } from '../../shared/types';
import { saveSceneStateToDisk, loadSceneStateFromDisk } from '../electron/sceneStorage';
import {
  DEFAULT_CAMERA_PICTURE,
  buildCameraCanvasFilter,
  resolveCameraAiSettings,
  shouldDisableCameraFormatControls,
} from '../renderer/src/utils/studioProperties';
import { DEFAULT_AI_VISUAL_SETTINGS } from '../renderer/src/ai/aiVisualState';

function makeCamera(overrides: Partial<CameraSource> = {}): CameraSource {
  return {
    id: 'cam-1',
    type: 'camera',
    name: 'Studio Webcam',
    deviceId: 'dev-1',
    visible: true,
    locked: false,
    zIndex: 0,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    ...overrides,
  };
}

describe('Studio Stage 4A — Camera properties', () => {
  it('buildCameraCanvasFilter returns "none" for defaults and valid CSS filter string for picture adjustments', () => {
    assert.equal(buildCameraCanvasFilter(undefined), 'none');
    assert.equal(buildCameraCanvasFilter(DEFAULT_CAMERA_PICTURE), 'none');

    const adjusted = buildCameraCanvasFilter({
      exposure: 0.4,
      brightness: 10,
      contrast: 20,
      saturation: -30,
      warmth: 25,
    });
    assert.notEqual(adjusted, 'none');
    assert.match(adjusted, /brightness\(/);
    assert.match(adjusted, /contrast\(/);
    assert.match(adjusted, /saturate\(/);
    assert.match(adjusted, /sepia\(/);
  });

  it('disables camera resolution and frame rate controls while recording or streaming', () => {
    assert.equal(shouldDisableCameraFormatControls(false, false), false);
    assert.equal(shouldDisableCameraFormatControls(true, false), true);
    assert.equal(shouldDisableCameraFormatControls(false, true), true);
    assert.equal(shouldDisableCameraFormatControls(true, true), true);
  });

  it('saves optional camera properties per camera without breaking old presets', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage4a-'));
    try {
      const oldState: AppState = {
        scenes: [{ id: 'sc-1', name: 'Old Cam Preset', sources: [makeCamera({ id: 'old-cam' })] }],
        activeSceneId: 'sc-1',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, oldState).ok, true);
      const loadedOld = loadSceneStateFromDisk(tmpDir);
      assert.ok(loadedOld.state);
      assert.equal((loadedOld.state.scenes[0].sources[0] as CameraSource).cameraPicture, undefined);

      const state: AppState = {
        scenes: [{
          id: 'sc-2',
          name: 'Styled Cam Preset',
          sources: [
            makeCamera({
              id: 'cam-a',
              cameraResolution: '720p',
              cameraFps: 60,
              backdropMode: 'color',
              backdropColor: '#1D5FE0',
              cameraPicture: { exposure: 0.2, brightness: 5, contrast: 10, saturation: 15, warmth: -10 },
            }),
            makeCamera({ id: 'cam-b', cameraResolution: '1080p', cameraFps: 30 }),
          ],
        }],
        activeSceneId: 'sc-2',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, state).ok, true);
      const loaded = loadSceneStateFromDisk(tmpDir);
      assert.ok(loaded.state);
      const camA = loaded.state.scenes[0].sources.find((s: any) => s.id === 'cam-a') as CameraSource;
      const camB = loaded.state.scenes[0].sources.find((s: any) => s.id === 'cam-b') as CameraSource;
      assert.equal(camA.cameraResolution, '720p');
      assert.equal(camA.cameraFps, 60);
      assert.equal(camA.backdropMode, 'color');
      assert.equal(camA.backdropColor, '#1D5FE0');
      assert.deepEqual(camA.cameraPicture, { exposure: 0.2, brightness: 5, contrast: 10, saturation: 15, warmth: -10 });
      assert.equal(camB.cameraResolution, '1080p');
      assert.equal(camB.cameraFps, 30);
      assert.equal(camB.cameraPicture, undefined);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('PreviewArea applies per-camera picture filter and resolves per-camera backdrop through segmented cutout', () => {
    const previewPath = path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx');
    const previewCode = fs.readFileSync(previewPath, 'utf8');
    const autoFramePath = path.resolve(__dirname, '../../../../renderer/src/ai/faceAutoFrame.ts');
    const autoFrameCode = fs.readFileSync(autoFramePath, 'utf8');

    assert.match(previewCode, /buildCameraCanvasFilter/);
    assert.match(previewCode, /resolveCameraAiSettings/);
    assert.match(previewCode, /ctx\.filter\s*=/);
    assert.match(autoFrameCode, /solidBackdropColor/);
    assert.match(autoFrameCode, /renderSegmentedPersonCutout/);
  });

  it('keeps Backdrop choices isolated between two cameras in the same preset without mutating scene defaults', () => {
    const baseSceneAi = {
      ...DEFAULT_AI_VISUAL_SETTINGS,
      virtualBgEnabled: false,
      virtualBgMode: 'blur' as const,
      virtualBgBlurAmount: 35,
    };
    const camColor = makeCamera({ id: 'cam-a', backdropMode: 'color', backdropColor: '#00AA55' });
    const camBlur = makeCamera({ id: 'cam-b', backdropMode: 'blur', backdropBlurAmount: 75 });
    const camLegacy = makeCamera({ id: 'cam-c' });

    const resA = resolveCameraAiSettings(baseSceneAi, camColor);
    const resB = resolveCameraAiSettings(baseSceneAi, camBlur);
    const resC = resolveCameraAiSettings(baseSceneAi, camLegacy);

    // Camera A uses segmented replace mode with solid green backdrop
    assert.equal(resA.ai.virtualBgEnabled, true);
    assert.equal(resA.ai.virtualBgMode, 'replace');
    assert.equal(resA.solidBackdropColor, '#00AA55');

    // Camera B independently uses blur at 75% (unaffected by Camera A)
    assert.equal(resB.ai.virtualBgEnabled, true);
    assert.equal(resB.ai.virtualBgMode, 'blur');
    assert.equal(resB.ai.virtualBgBlurAmount, 75);
    assert.equal(resB.solidBackdropColor, undefined);

    // Legacy camera C without backdropMode keeps scene default unchanged
    assert.equal(resC.ai.virtualBgEnabled, false);
    assert.equal(resC.ai.virtualBgBlurAmount, 35);
    assert.equal(resC.solidBackdropColor, undefined);

    // Original sceneAi object was never mutated
    assert.equal(baseSceneAi.virtualBgEnabled, false);
    assert.equal(baseSceneAi.virtualBgBlurAmount, 35);
  });

  it('StudioPropertiesBar uses icon tabs with full tooltips instead of abbreviated labels and never mutates scene backdrop', () => {
    const barPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx');
    const code = fs.readFileSync(barPath, 'utf8');

    assert.match(code, /Backdrop/);
    assert.match(code, /Auto-framing/);
    assert.match(code, /Background blur/);
    assert.match(code, /Mirror/);
    assert.match(code, /Exposure/);
    assert.match(code, /Warmth/);
    assert.match(code, /Noise cancel/);
    assert.match(code, /Audio delay/);
    assert.match(code, /shouldDisableCameraFormatControls/);
    assert.match(code, /title=\{sec\.label\}/);
    assert.match(code, /aria-label=\{sec\.label\}/);
    assert.doesNotMatch(code, /shortLabel:\s*t\('BG'\)/);
    assert.doesNotMatch(code, /shortLabel:\s*t\('Cam'\)/);
    assert.doesNotMatch(code, /shortLabel:\s*t\('Pic'\)/);
    assert.doesNotMatch(code, /shortLabel:\s*t\('Look'\)/);
    // Backdrop buttons must NOT mutate shared scene virtualBg settings
    assert.doesNotMatch(code, /updateAiVisualSettings\(\{\s*virtualBgEnabled/);
  });
});
