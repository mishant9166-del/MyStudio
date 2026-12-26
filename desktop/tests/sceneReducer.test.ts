import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultSceneState, generateDefaultScene, sceneReducer } from '../renderer/src/utils/sceneReducer';
import type { SceneSource } from '../../shared/types';

function makeTextSource(id: string, name: string, zIndex = 0): SceneSource {
  return {
    id,
    type: 'text',
    name,
    visible: true,
    locked: false,
    zIndex,
    opacity: 1,
    text: name,
    fontSize: 32,
    fontFamily: 'Arial',
    color: '#ffffff',
    fontWeight: 'bold',
    transform: { x: 0, y: 0, width: 200, height: 100, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
  } as SceneSource;
}

test('sceneReducer supports adding, renaming, selecting, and deleting scenes', () => {
  let state = sceneReducer(defaultSceneState, { type: 'ADD_SCENE', payload: { name: 'Scene A' } });
  assert.equal(state.scenes.length, 1);
  const sceneAId = state.scenes[0].id;
  assert.equal(state.activeSceneId, sceneAId);

  state = sceneReducer(state, { type: 'ADD_SCENE', payload: { name: 'Scene B' } });
  const sceneBId = state.scenes[1].id;
  assert.equal(state.activeSceneId, sceneBId);

  state = sceneReducer(state, { type: 'RENAME_SCENE', payload: { id: sceneAId, name: 'Main Cam' } });
  assert.equal(state.scenes[0].name, 'Main Cam');

  state = sceneReducer(state, { type: 'SELECT_SCENE', payload: { id: sceneAId } });
  assert.equal(state.activeSceneId, sceneAId);

  state = sceneReducer(state, { type: 'DELETE_SCENE', payload: { id: sceneAId } });
  assert.equal(state.scenes.length, 1);
  assert.equal(state.activeSceneId, sceneBId);
});

test('sceneReducer adds, updates, reorders without mutation, and removes sources', () => {
  const initialScene = generateDefaultScene();
  let state = sceneReducer(defaultSceneState, {
    type: 'INIT_STATE',
    payload: { ...defaultSceneState, scenes: [initialScene], activeSceneId: initialScene.id },
  });

  const sceneId = initialScene.id;
  state = sceneReducer(state, {
    type: 'ADD_SOURCE',
    payload: { sceneId, source: makeTextSource('src-1', 'Title 1') },
  });
  state = sceneReducer(state, {
    type: 'ADD_SOURCE',
    payload: { sceneId, source: makeTextSource('src-2', 'Title 2') },
  });

  const added1 = state.scenes[0].sources.find((s) => s.id === 'src-1')!;
  const added2 = state.scenes[0].sources.find((s) => s.id === 'src-2')!;
  assert.ok(added2.zIndex > added1.zIndex);

  state = sceneReducer(state, {
    type: 'UPDATE_SOURCE',
    payload: { sceneId, sourceId: 'src-1', updates: { visible: false, opacity: 0.5 } },
  });
  assert.equal(state.scenes[0].sources.find((s) => s.id === 'src-1')?.visible, false);
  assert.equal(state.scenes[0].sources.find((s) => s.id === 'src-1')?.opacity, 0.5);

  const beforeReorder = state.scenes[0].sources.find((s) => s.id === 'src-1')!.zIndex;
  const reordered = sceneReducer(state, {
    type: 'REORDER_SOURCE',
    payload: { sceneId, sourceId: 'src-1', direction: 'top' },
  });
  // Original state was not mutated in place
  assert.equal(state.scenes[0].sources.find((s) => s.id === 'src-1')!.zIndex, beforeReorder);
  assert.ok(
    reordered.scenes[0].sources.find((s) => s.id === 'src-1')!.zIndex >
      reordered.scenes[0].sources.find((s) => s.id === 'src-2')!.zIndex
  );

  const removed = sceneReducer(reordered, { type: 'REMOVE_SOURCE', payload: { sceneId, sourceId: 'src-1' } });
  assert.equal(removed.scenes[0].sources.find((s) => s.id === 'src-1'), undefined);
});

test('sceneReducer updates resolution and fps', () => {
  let state = sceneReducer(defaultSceneState, { type: 'SET_RESOLUTION', payload: { resolution: '1080p' } });
  state = sceneReducer(state, { type: 'SET_FPS', payload: { fps: 60 } });
  assert.equal(state.resolution, '1080p');
  assert.equal(state.fps, 60);
});
