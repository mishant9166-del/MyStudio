import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppState, SceneSource } from '../../shared/types';
import { sceneReducer } from '../renderer/src/utils/sceneReducer';
import { saveSceneStateToDisk, loadSceneStateFromDisk } from '../electron/sceneStorage';
import {
  DEFAULT_APPEARANCE_RESET,
  computeFitTransform,
  shouldUsePropertiesTabs,
} from '../renderer/src/utils/studioProperties';

function makeSource(overrides: Partial<SceneSource> = {}): SceneSource {
  return {
    id: 'src-1',
    type: 'camera',
    name: 'Main Cam',
    deviceId: 'cam-dev-1',
    visible: true,
    locked: false,
    zIndex: 0,
    opacity: 1,
    transform: { x: 100, y: 80, width: 640, height: 360, rotation: 0 },
    layoutSlot: { x: 0, y: 0, width: 960, height: 1080 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    ...overrides,
  } as SceneSource;
}

describe('Studio Stage 3 — Docked Properties bar & common sections', () => {
  it('saves optional borderWidth, borderColor, and shadowEnabled with presets, and old presets still open', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage3-'));
    try {
      // Old preset without new optional fields
      const oldState: AppState = {
        scenes: [{
          id: 'sc-old',
          name: 'Old Preset',
          sources: [makeSource({ id: 'old-1' })],
        }],
        activeSceneId: 'sc-old',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, oldState).ok, true);
      const loadedOld = loadSceneStateFromDisk(tmpDir);
      assert.ok(loadedOld.state);
      assert.equal(loadedOld.state.scenes[0].sources[0].borderWidth, undefined);
      assert.equal(loadedOld.state.scenes[0].sources[0].shadowEnabled, undefined);

      // New preset with optional appearance fields
      const newState: AppState = {
        scenes: [{
          id: 'sc-new',
          name: 'Styled Preset',
          sources: [makeSource({
            id: 'new-1',
            cornerRadius: 24,
            borderWidth: 6,
            borderColor: '#00C4CC',
            shadowEnabled: true,
          })],
        }],
        activeSceneId: 'sc-new',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, newState).ok, true);
      const loadedNew = loadSceneStateFromDisk(tmpDir);
      assert.ok(loadedNew.state);
      const src = loadedNew.state.scenes[0].sources[0];
      assert.equal(src.cornerRadius, 24);
      assert.equal(src.borderWidth, 6);
      assert.equal(src.borderColor, '#00C4CC');
      assert.equal(src.shadowEnabled, true);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('manual position/size UPDATE_SOURCE clears layoutSlot and Fit/Fill/Centre preserve aspect ratio', () => {
    const src = makeSource();
    const state: AppState = {
      scenes: [{ id: 'sc-1', name: 'Preset 1', sources: [src] }],
      activeSceneId: 'sc-1',
      resolution: '1080p',
      fps: 30,
    };

    const moved = sceneReducer(state, {
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: 'sc-1',
        sourceId: 'src-1',
        updates: { transform: { ...src.transform, x: 240 } },
      },
    });
    assert.equal(moved.scenes[0].sources[0].layoutSlot, undefined);

    const portrait = makeSource({ transform: { x: 0, y: 0, width: 360, height: 640, rotation: 0 } });
    const fitted = computeFitTransform(portrait, 'fit');
    assert.ok(Math.abs((fitted.width / fitted.height) - (360 / 640)) < 0.01);
    assert.ok(fitted.height <= 1080.01 && fitted.width <= 1920.01);

    const filled = computeFitTransform(portrait, 'fill');
    assert.ok(Math.abs((filled.width / filled.height) - (360 / 640)) < 0.01);
    assert.ok(filled.width >= 1919.99 || filled.height >= 1079.99);

    const centred = computeFitTransform(portrait, 'centre');
    assert.equal(centred.width, 360);
    assert.equal(centred.height, 640);
    assert.equal(centred.x, (1920 - 360) / 2);
    assert.equal(centred.y, (1080 - 640) / 2);
  });

  it('decides tabs vs accordion from actual available height and resets appearance defaults cleanly', () => {
    // 100% scale: ~628px body height with ~260px content -> fits accordion (needs 3*36 + 260 + 16 = 384px)
    assert.equal(shouldUsePropertiesTabs(628, 260, 3), false);
    // 125% scale: ~474px body height with ~260px content -> fits accordion
    assert.equal(shouldUsePropertiesTabs(474, 260, 3), false);
    // 150% scale: ~372px body height with ~260px content -> switches to tabs (no clipping/scrolling)
    assert.equal(shouldUsePropertiesTabs(372, 260, 3), true);
    // Taller content automatically triggers tabs even on larger body height
    assert.equal(shouldUsePropertiesTabs(420, 320, 3), true);
    assert.equal(DEFAULT_APPEARANCE_RESET.borderWidth, 0);
    assert.equal(DEFAULT_APPEARANCE_RESET.shadowEnabled, false);
    assert.equal(DEFAULT_APPEARANCE_RESET.cornerRadius, 0);
    assert.equal(DEFAULT_APPEARANCE_RESET.opacity, 1);
  });

  it('PreviewArea draws border and drop shadow onto the main canvas (recording/stream parity)', () => {
    const previewPath = path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx');
    const code = fs.readFileSync(previewPath, 'utf8');

    assert.match(code, /source\.shadowEnabled/);
    assert.match(code, /source\.borderWidth/);
    assert.match(code, /source\.borderColor/);
  });

  it('StudioPropertiesBar has common sections only, locked guard, tab fallback, slider single-step undo, and no dead controls', () => {
    const barPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx');
    const code = fs.readFileSync(barPath, 'utf8');

    assert.match(code, /Position and size/);
    assert.match(code, /Appearance/);
    assert.match(code, /Layer/);
    assert.match(code, /shouldUsePropertiesTabs/);
    assert.match(code, /source\.locked/);
    assert.match(code, /onPointerDown/);
    assert.match(code, /onPointerUp/);
    assert.match(code, /Reset/);
    assert.match(code, /Remove/);
    // Must NOT add unsupported PPTX controls
    assert.doesNotMatch(code, /Go to slide/);
  });

  it('MainLayout docks StudioPropertiesBar beside #main-preview-area only, with full-width bottom bar below', () => {
    const layoutPath = path.resolve(__dirname, '../../../../renderer/src/components/layout/MainLayout.tsx');
    const code = fs.readFileSync(layoutPath, 'utf8');

    const propsAsideIdx = code.indexOf('data-testid="studio-properties-aside"');
    const previewIdx = code.indexOf('id="main-preview-area"');
    const controlsIdx = code.indexOf('{controls}');
    const rightPanelIdx = code.indexOf('{rightPanel}');

    assert.ok(previewIdx > 0 && propsAsideIdx > previewIdx, 'Properties aside must sit right after preview');
    assert.ok(propsAsideIdx < controlsIdx, 'Bottom bar must span full width below the Properties bar');
    assert.ok(rightPanelIdx < controlsIdx, 'Bottom bar must span full width below the AI bar');
    assert.equal(code.indexOf('{scenes}'), -1, 'Bottom thumbnail strip must be removed');
  });

  it('StudioPropertiesBar has no bare checkboxes, visible slider tracks, non-overlapping Appearance rows, and border-box width', () => {
    const barCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx'),
      'utf8'
    );
    const cssCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/index.css'),
      'utf8'
    );
    const layoutCode = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/layout/MainLayout.tsx'),
      'utf8'
    );

    // Every toggle must use PropToggle pill switch (no bare checkboxes)
    assert.doesNotMatch(barCode, /type="checkbox"/);
    assert.match(barCode, /const PropToggle/);

    // Every range slider must use .studio-prop-slider with explicit light + dark track styling
    assert.match(cssCode, /\.studio-prop-slider::-webkit-slider-runnable-track/);
    assert.match(cssCode, /\.dark \.studio-prop-slider::-webkit-slider-runnable-track/);
    const rangeCount = (barCode.match(/type="range"/g) || []).length;
    const styledSliderCount = (barCode.match(/studio-prop-slider/g) || []).length;
    assert.ok(rangeCount > 0 && styledSliderCount >= rangeCount, `expected all ${rangeCount} sliders to use studio-prop-slider (found ${styledSliderCount})`);

    // Appearance section must NOT use grid-cols-2 (so border color never overlaps Drop shadow)
    const appStart = barCode.indexOf('const renderAppearanceContent');
    const appEnd = barCode.indexOf('const renderLayerContent');
    const appBlock = barCode.slice(appStart, appEnd);
    assert.doesNotMatch(appBlock, /grid-cols-2/);

    // Inner Properties wrapper in MainLayout must not hardcode width: '272px' inside border-l aside
    const asideIdx = layoutCode.indexOf('data-testid="studio-properties-aside"');
    const asideSnippet = layoutCode.slice(asideIdx, asideIdx + 500);
    assert.match(asideSnippet, /className="relative z-10 h-full w-full flex flex-col min-h-0 overflow-hidden"/);
  });
});
