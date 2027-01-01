import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sceneReducer, defaultSceneState } from '../renderer/src/utils/sceneReducer';

const readSrc = (rel: string) =>
  fs.readFileSync(path.resolve(process.cwd(), 'renderer/src', rel), 'utf8');

describe('Studio bottom bar layout & preset cards', () => {
  it('places bottom bar full width below Properties and AI bars, removing bottom thumbnail strip', () => {
    const layout = readSrc('components/layout/MainLayout.tsx');
    assert.match(layout, /data-testid="studio-bottom-bar"/);
    assert.doesNotMatch(layout, /h-\[100px\][^"]*\{scenes\}|scenes:\s*React\.ReactNode/);

    const bottomBarIdx = layout.indexOf('data-testid="studio-bottom-bar"');
    const propsIdx = layout.indexOf('data-testid="studio-properties-aside"');
    const rightPanelIdx = layout.indexOf('{rightPanel}');
    assert.ok(bottomBarIdx > propsIdx, 'Bottom bar must render after Properties aside');
    assert.ok(bottomBarIdx > rightPanelIdx, 'Bottom bar must render after AI rightPanel aside');
  });

  it('removes ScenePanel from App and keeps no stale ScenePanel file', () => {
    const app = readSrc('App.tsx');
    assert.doesNotMatch(app, /ScenePanel/);
    const scenePanelPath = path.resolve(process.cwd(), 'renderer/src/components/scenes/ScenePanel.tsx');
    assert.equal(fs.existsSync(scenePanelPath), false, 'ScenePanel.tsx should be removed');
  });

  it('renders live thumbnail cards in PresetsPanel with rename, menu, and delete guards', () => {
    const presets = readSrc('components/sidebar/PresetsPanel.tsx');
    assert.match(presets, /data-preset-canvas=\{scene\.id\}/);
    assert.match(presets, /TvStaticCanvas/);
    assert.match(presets, /Rename Preset/);
    assert.match(presets, /More options/);
    assert.match(presets, /variant:\s*'legacy'/);
    assert.match(presets, /state\.scenes\.length\s*<=\s*1/);
    assert.match(presets, /sceneId === activeScene\?\.id && \(isRecording \|\| isStreaming\)/);
    assert.match(presets, /data-testid="confirm-delete-active-preset"/);
  });

  it('keeps numbered preset buttons, overflow popover, and add button in Controls', () => {
    const controls = readSrc('components/controls/Controls.tsx');
    assert.match(controls, /data-testid="bottom-bar-presets"/);
    assert.match(controls, /data-preset-btn=\{index \+ 1\}/);
    assert.match(controls, /data-testid="preset-overflow-btn"/);
    assert.match(controls, /data-testid="preset-overflow-popover"/);
    assert.match(controls, /data-control="add-preset"/);
    assert.match(controls, /data-control="record"/);
    assert.match(controls, /data-control="go-live"/);
    assert.match(controls, /ResizeObserver/);
  });

  it('switching presets via SELECT_SCENE preserves all scene sources and only changes activeSceneId', () => {
    let state = sceneReducer(defaultSceneState, { type: 'ADD_SCENE', payload: { name: 'Preset 1' } });
    const firstId = state.scenes[0].id;
    state = sceneReducer(state, {
      type: 'ADD_SOURCE',
      payload: {
        sceneId: firstId,
        source: {
          id: 'cam-1',
          type: 'camera',
          name: 'Cam A',
          deviceId: 'dev-1',
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 },
        },
      },
    });
    state = sceneReducer(state, { type: 'ADD_SCENE', payload: { name: 'Preset 2' } });
    const secondId = state.scenes[1].id;
    state = sceneReducer(state, {
      type: 'ADD_SOURCE',
      payload: {
        sceneId: secondId,
        source: {
          id: 'cam-2',
          type: 'camera',
          name: 'Cam B',
          deviceId: 'dev-2',
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 },
        },
      },
    });

    const beforeScenes = JSON.stringify(state.scenes);
    const switched = sceneReducer(state, { type: 'SELECT_SCENE', payload: { id: firstId } });
    assert.equal(switched.activeSceneId, firstId);
    assert.equal(JSON.stringify(switched.scenes), beforeScenes);
  });
});
