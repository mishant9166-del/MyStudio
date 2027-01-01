import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AppState, SceneSource } from '../../shared/types';
import { sceneReducer } from '../renderer/src/utils/sceneReducer';
import {
  computeSplitScreenLayout,
  type SplitScreenLayoutType,
} from '../renderer/src/utils/splitScreen';

function makeSource(
  id: string,
  zIndex: number,
  opts: { w?: number; h?: number; x?: number; y?: number; locked?: boolean; visible?: boolean } = {}
): SceneSource {
  return {
    id,
    type: 'camera',
    name: `Source ${id}`,
    deviceId: `dev-${id}`,
    visible: opts.visible ?? true,
    locked: opts.locked ?? false,
    zIndex,
    opacity: 1,
    transform: {
      x: opts.x ?? 0,
      y: opts.y ?? 0,
      width: opts.w ?? 1920,
      height: opts.h ?? 1080,
      rotation: 0,
    },
    crop: { left: 12, right: 8, top: 4, bottom: 0 },
  } as SceneSource;
}

function approxEqual(a: number, b: number, eps = 0.01) {
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b} (diff ${Math.abs(a - b)})`);
}

describe('Studio Stage 2 — Split screen layouts', () => {
  it('computes all 5 layouts without stretching (preserves source aspect ratio inside each slot)', () => {
    const s1 = makeSource('a', 3, { w: 1920, h: 1080 }); // 16:9
    const s2 = makeSource('b', 2, { w: 1080, h: 1920 }); // 9:16 portrait
    const s3 = makeSource('c', 1, { w: 1200, h: 1200 }); // 1:1 square
    const s4 = makeSource('d', 0, { w: 1600, h: 900 });  // 16:9

    const layouts: SplitScreenLayoutType[] = [
      'side-by-side',
      'top-bottom',
      'pip',
      'main-sidebar',
      'grid',
    ];

    for (const layout of layouts) {
      const result = computeSplitScreenLayout([s1, s2, s3, s4], layout);
      assert.ok(result.patches.length >= 2, `expected at least 2 patches for ${layout}`);
      for (const patch of result.patches) {
        const orig = [s1, s2, s3, s4].find((s) => s.id === patch.sourceId)!;
        const origAr = orig.transform.width / orig.transform.height;
        const newAr = patch.transform.width / patch.transform.height;
        approxEqual(newAr, origAr, 0.02);
        assert.ok(patch.transform.x >= -0.01 && patch.transform.y >= -0.01);
        assert.ok(patch.transform.x + patch.transform.width <= 1920.01);
        assert.ok(patch.transform.y + patch.transform.height <= 1080.01);
      }
    }
  });

  it('main-sidebar uses 70/30 split and grid arranges up to 4 items', () => {
    const sources = [
      makeSource('1', 4),
      makeSource('2', 3),
      makeSource('3', 2),
      makeSource('4', 1),
      makeSource('5', 0),
    ];

    const ms = computeSplitScreenLayout(sources, 'main-sidebar');
    assert.equal(ms.patches.length, 2);
    // Main slot is left 70% (0..1344), sidebar is right 30% (1344..1920)
    assert.ok(ms.patches[0].transform.width <= 1344.01);
    assert.ok(ms.patches[1].transform.x >= 1344 - 0.01);
    assert.ok(ms.warnings.some((w) => /extra/i.test(w)), 'must warn about extra items left unchanged');

    const grid = computeSplitScreenLayout(sources, 'grid');
    assert.equal(grid.patches.length, 4);
    assert.ok(
      grid.warnings.some((w) => /4/.test(w) && /extra|unchanged|more than/i.test(w)),
      'must warn when more than 4 items exist for Grid'
    );
  });

  it('leaves locked layers untouched and reports them clearly', () => {
    const locked = makeSource('lock', 2, { x: 100, y: 200, w: 640, h: 360, locked: true });
    const a = makeSource('a', 1);
    const b = makeSource('b', 0);

    const res = computeSplitScreenLayout([locked, a, b], 'side-by-side');
    assert.equal(res.patches.some((p) => p.sourceId === 'lock'), false);
    assert.equal(res.patches.length, 2);
    assert.equal(res.skippedLockedCount, 1);
    assert.ok(res.warnings.some((w) => /locked/i.test(w)));
  });

  it('swaps slots between a 16:9 and 9:16 source while preserving each source\'s own crop and aspect ratio (no stretching)', () => {
    const landscape = makeSource('a', 1, { x: 0, y: 0, w: 960, h: 540 }); // 16:9
    landscape.crop = { left: 10, right: 0, top: 0, bottom: 0 };
    const portrait = makeSource('b', 0, { x: 1100, y: 120, w: 360, h: 640 }); // 9:16
    portrait.crop = { left: 0, right: 20, top: 5, bottom: 0 };

    const res = computeSplitScreenLayout([landscape, portrait], 'swap');
    assert.equal(res.patches.length, 2);

    const pA = res.patches.find((p) => p.sourceId === 'a')!;
    const pB = res.patches.find((p) => p.sourceId === 'b')!;

    // Each source must keep its own aspect ratio (no stretching)
    approxEqual(pA.transform.width / pA.transform.height, 960 / 540, 0.01);
    approxEqual(pB.transform.width / pB.transform.height, 360 / 640, 0.01);

    // Each source must be fitted inside the OTHER source's slot bounds
    assert.ok(pA.transform.x >= portrait.transform.x - 0.01);
    assert.ok(pA.transform.y >= portrait.transform.y - 0.01);
    assert.ok(pA.transform.x + pA.transform.width <= portrait.transform.x + portrait.transform.width + 0.01);
    assert.ok(pA.transform.y + pA.transform.height <= portrait.transform.y + portrait.transform.height + 0.01);

    assert.ok(pB.transform.x >= landscape.transform.x - 0.01);
    assert.ok(pB.transform.y >= landscape.transform.y - 0.01);
    assert.ok(pB.transform.x + pB.transform.width <= landscape.transform.x + landscape.transform.width + 0.01);
    assert.ok(pB.transform.y + pB.transform.height <= landscape.transform.y + landscape.transform.height + 0.01);

    // Each source must keep its own crop (either omitted from patch or equal to original)
    assert.deepEqual(pA.crop ?? landscape.crop, landscape.crop);
    assert.deepEqual(pB.crop ?? portrait.crop, portrait.crop);

    // Undo restores both exact previous transforms and crops
    const state: AppState = {
      scenes: [{ id: 'sc-1', name: 'Preset 1', sources: [landscape, portrait] }],
      activeSceneId: 'sc-1',
      resolution: '1080p',
      fps: 30,
    };
    const prevPatches = [landscape, portrait].map((s) => ({
      sourceId: s.id,
      transform: { ...s.transform },
      crop: { ...s.crop },
    }));
    const afterSwap = sceneReducer(state, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: res.patches },
    });
    const afterUndo = sceneReducer(afterSwap, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: prevPatches },
    });
    assert.deepEqual(afterUndo.scenes[0].sources[0].transform, landscape.transform);
    assert.deepEqual(afterUndo.scenes[0].sources[0].crop, landscape.crop);
    assert.deepEqual(afterUndo.scenes[0].sources[1].transform, portrait.transform);
    assert.deepEqual(afterUndo.scenes[0].sources[1].crop, portrait.crop);
  });

  it('APPLY_SOURCE_PATCHES applies atomically and restores exact previous position and crop on Undo', () => {
    const a = makeSource('a', 1, { x: 40, y: 60, w: 800, h: 450 });
    const b = makeSource('b', 0, { x: 900, y: 100, w: 640, h: 360 });
    const state: AppState = {
      scenes: [{ id: 'sc-1', name: 'Preset 1', sources: [a, b] }],
      activeSceneId: 'sc-1',
      resolution: '1080p',
      fps: 30,
    };

    const layout = computeSplitScreenLayout([a, b], 'side-by-side');
    const prevPatches = [a, b].map((s) => ({
      sourceId: s.id,
      transform: { ...s.transform },
      crop: { ...s.crop },
    }));

    const afterSplit = sceneReducer(state, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: layout.patches },
    });

    const afterUndo = sceneReducer(afterSplit, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: prevPatches },
    });

    assert.deepEqual(afterUndo.scenes[0].sources[0].transform, a.transform);
    assert.deepEqual(afterUndo.scenes[0].sources[0].crop, a.crop);
    assert.deepEqual(afterUndo.scenes[0].sources[1].transform, b.transform);
    assert.deepEqual(afterUndo.scenes[0].sources[1].crop, b.crop);
  });

  it('double swap restores exact starting size (no shrinking) for 16:9 and 9:16 sources', () => {
    const landscape = makeSource('a', 1, { x: 0, y: 0, w: 960, h: 540 }); // 16:9
    landscape.crop = { left: 10, right: 0, top: 0, bottom: 0 };
    const portrait = makeSource('b', 0, { x: 1100, y: 120, w: 360, h: 640 }); // 9:16
    portrait.crop = { left: 0, right: 20, top: 5, bottom: 0 };

    const state0: AppState = {
      scenes: [{ id: 'sc-1', name: 'Preset 1', sources: [landscape, portrait] }],
      activeSceneId: 'sc-1',
      resolution: '1080p',
      fps: 30,
    };

    // Swap 1
    const swap1 = computeSplitScreenLayout(state0.scenes[0].sources, 'swap');
    const state1 = sceneReducer(state0, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: swap1.patches },
    });

    // Swap 2
    const swap2 = computeSplitScreenLayout(state1.scenes[0].sources, 'swap');
    const state2 = sceneReducer(state1, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: swap2.patches },
    });

    const a2 = state2.scenes[0].sources.find((s) => s.id === 'a')!;
    const b2 = state2.scenes[0].sources.find((s) => s.id === 'b')!;

    approxEqual(a2.transform.width, 960, 0.01);
    approxEqual(a2.transform.height, 540, 0.01);
    approxEqual(a2.transform.x, 0, 0.01);
    approxEqual(a2.transform.y, 0, 0.01);
    approxEqual(b2.transform.width, 360, 0.01);
    approxEqual(b2.transform.height, 640, 0.01);
    approxEqual(b2.transform.x, 1100, 0.01);
    approxEqual(b2.transform.y, 120, 0.01);
    assert.deepEqual(a2.crop, landscape.crop);
    assert.deepEqual(b2.crop, portrait.crop);
  });

  it('uses updated box after a source is manually moved or resized after a split-screen layout', () => {
    const a = makeSource('a', 1, { x: 0, y: 0, w: 1920, h: 1080 });
    const b = makeSource('b', 0, { x: 0, y: 0, w: 1080, h: 1920 });

    const state0: AppState = {
      scenes: [{ id: 'sc-1', name: 'Preset 1', sources: [a, b] }],
      activeSceneId: 'sc-1',
      resolution: '1080p',
      fps: 30,
    };

    // Apply Side by side (sets layoutSlot for both)
    const layout = computeSplitScreenLayout(state0.scenes[0].sources, 'side-by-side');
    const state1 = sceneReducer(state0, {
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: 'sc-1', patches: layout.patches },
    });

    // Manually move & resize source 'a' after layout
    const manualTransform = { x: 100, y: 150, width: 640, height: 360, rotation: 0 };
    const state2 = sceneReducer(state1, {
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: 'sc-1',
        sourceId: 'a',
        updates: { transform: manualTransform },
      },
    });

    // Old layoutSlot must be cleared so subsequent swaps use the new manual box
    const movedA = state2.scenes[0].sources.find((s) => s.id === 'a')!;
    assert.equal(movedA.layoutSlot, undefined);

    // Swap once: 'b' should now be fitted inside 'a's manual box (100,150,640,360)
    const swap = computeSplitScreenLayout(state2.scenes[0].sources, 'swap');
    const pB = swap.patches.find((p) => p.sourceId === 'b')!;
    assert.ok(pB.transform.x >= manualTransform.x - 0.01);
    assert.ok(pB.transform.y >= manualTransform.y - 0.01);
    assert.ok(pB.transform.x + pB.transform.width <= manualTransform.x + manualTransform.width + 0.01);
    assert.ok(pB.transform.y + pB.transform.height <= manualTransform.y + manualTransform.height + 0.01);
  });

  it('SourcePanel exposes Split screen submenu with all 6 actions', () => {
    const sourcePanelPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/SourcePanel.tsx');
    const code = fs.readFileSync(sourcePanelPath, 'utf8');

    assert.match(code, /id:\s*'split-screen'/);
    assert.match(code, /split-side-by-side/);
    assert.match(code, /split-top-bottom/);
    assert.match(code, /split-pip/);
    assert.match(code, /split-main-sidebar/);
    assert.match(code, /split-grid/);
    assert.match(code, /split-swap/);
  });
});
