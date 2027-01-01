import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { CameraSource } from '../../shared/types';
import { DEFAULT_AI_VISUAL_SETTINGS } from '../renderer/src/ai/aiVisualState';
import {
  BUILTIN_BACKGROUNDS,
  SAVED_BG_STORAGE_KEY,
  paginateBackgrounds,
} from '../renderer/src/utils/virtualBackgrounds';
import {
  resolveCameraAiSettings,
  seedCameraBackdropFromScene,
} from '../renderer/src/utils/studioProperties';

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

describe('Studio Camera Consolidation — Stage 1', () => {
  it('uses the existing mystudio_saved_virtual_bgs_v1 key and paginates backgrounds cleanly', () => {
    assert.equal(SAVED_BG_STORAGE_KEY, 'mystudio_saved_virtual_bgs_v1');
    assert.ok(BUILTIN_BACKGROUNDS.length >= 13);

    const page1 = paginateBackgrounds(BUILTIN_BACKGROUNDS, 1, 6);
    assert.equal(page1.items.length, 6);
    assert.equal(page1.page, 1);
    assert.equal(page1.totalPages, Math.ceil(BUILTIN_BACKGROUNDS.length / 6));

    const last = paginateBackgrounds(BUILTIN_BACKGROUNDS, 99, 6);
    assert.equal(last.page, last.totalPages);
    assert.ok(last.items.length >= 1 && last.items.length <= 6);
  });

  it('first change to a camera in an old preset copies ALL inherited settings so nothing resets', () => {
    const legacySceneAi = {
      ...DEFAULT_AI_VISUAL_SETTINGS,
      virtualBgEnabled: true,
      virtualBgMode: 'blur' as const,
      virtualBgBlurAmount: 72,
      virtualBgEdgeFeather: 55,
      virtualBgEdgeRefinement: true,
      virtualBgCustomImage: 'data:image/png;base64,abc',
      chromaColor: '#00AA44',
      chromaSimilarity: 61,
    };

    const legacyCam = makeCamera({ id: 'old-cam' }); // no backdropMode set yet
    const patch = seedCameraBackdropFromScene(legacySceneAi, legacyCam, { backdropBlurAmount: 80 });

    assert.equal(patch.backdropMode, 'blur', 'must copy inherited blur mode instead of resetting to none');
    assert.equal(patch.backdropBlurAmount, 80, 'must apply the requested change');
    assert.equal(patch.backdropImage, 'data:image/png;base64,abc', 'must preserve inherited custom image');
    assert.equal(patch.backdropEdgeFeather, 55, 'must preserve inherited edge feather');
    assert.equal(patch.backdropEdgeRefinement, true, 'must preserve inherited edge refinement');
  });

  it('resolveCameraAiSettings supports chroma mode and custom per-camera image', () => {
    const camChroma = makeCamera({ id: 'cam-ch', backdropMode: 'chroma' });
    const resChroma = resolveCameraAiSettings(DEFAULT_AI_VISUAL_SETTINGS, camChroma);
    assert.equal(resChroma.ai.virtualBgEnabled, true);
    assert.equal(resChroma.ai.virtualBgMode, 'chroma');

    const camImg = makeCamera({
      id: 'cam-img',
      backdropMode: 'image',
      backdropImage: './backgrounds/library.jpg',
    });
    const resImg = resolveCameraAiSettings(DEFAULT_AI_VISUAL_SETTINGS, camImg);
    assert.equal(resImg.ai.virtualBgEnabled, true);
    assert.equal(resImg.ai.virtualBgMode, 'replace');
    assert.equal(resImg.ai.virtualBgCustomImage, './backgrounds/library.jpg');
  });

  it('Stage 2: removes Virtual Background rail icon and panel while keeping MagicEffectsPanel code and Effects icon', () => {
    const layoutCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/layout/MainLayout.tsx'),
      'utf8'
    );
    const appCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/App.tsx'),
      'utf8'
    );
    const magicExists = fs.existsSync(
      path.resolve(__dirname, '../../../../renderer/src/components/effects/MagicEffectsPanel.tsx')
    );
    const bgPanelExists = fs.existsSync(
      path.resolve(__dirname, '../../../../renderer/src/components/effects/BackgroundPanel.tsx')
    );

    assert.equal(magicExists, true, 'MagicEffectsPanel.tsx code must be kept');
    assert.equal(bgPanelExists, false, 'BackgroundPanel.tsx must be removed in Stage 2');
    assert.doesNotMatch(appCode, /BackgroundPanel/);
    assert.doesNotMatch(layoutCode, /onTabChange\(activeTab === 'magic'/);
    assert.doesNotMatch(layoutCode, /onTabChange\(activeTab === 'background'/);
    assert.match(layoutCode, /onTabChange\(activeTab === 'effects'/);
  });

  it('StudioPropertiesBar includes Chroma Key sub-view (Back, Colour, Adjust, Brush), Escape handler, and paged backgrounds', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx'),
      'utf8'
    );
    assert.match(code, /Chroma Key/);
    assert.match(code, /paginateBackgrounds/);
    assert.match(code, /retryVirtualBgSegmenter/);
    assert.match(code, /Escape/);
    assert.match(code, /chromaEyedropperActive/);
    assert.match(code, /chromaBrushActive/);
    assert.match(code, /seedCameraBackdropFromScene/);
  });
});
