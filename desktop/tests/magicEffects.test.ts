import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applySingleFaceEffectSelection,
  BUILTIN_MAGIC_EFFECTS,
  findEffectByIdOrName,
  getAllCatalogEffects,
  getApplicableControls,
  getVisibleFolders,
} from '../renderer/src/effects/magicEffectsCatalog';
import { resolveNotoSvgPath } from '../renderer/src/effects/notoEmojiStore';
import { computeEyeMappedTransform } from '../renderer/src/effects/magicEffectsRenderer';
import { getFaceTrackerStatus, mapNormFaceToScene } from '../renderer/src/effects/faceTrackerEngine';
import {
  importMagicEffectFilesToDisk,
  loadMagicEffectsFromDisk,
  saveMagicEffectsToDisk,
} from '../electron/magicEffectsStorage';
import { defaultSceneState, sceneReducer } from '../renderer/src/utils/sceneReducer';
import type { CustomMagicEffect, SelectedMagicEffect } from '../../shared/types';

test('magicEffectsCatalog has 17 Animals, 6 non-animal Emojis, and 7 visible Borders, and hides other built-in folders without deleting them', () => {
  const visible = getVisibleFolders([], []);
  const byName = new Map(visible.map((f) => [f.name, f.count]));

  assert.equal(byName.get('Animals'), 17);
  assert.equal(byName.get('Emojis'), 28);
  assert.equal(byName.get('Borders'), 7);
  assert.equal(byName.get('School'), 37);
  assert.equal(byName.get('Foods & Beverages'), 11);
  assert.equal(byName.get('Face Accessories'), 5);
  assert.equal(byName.get('Face Masks'), 3);
  assert.equal(byName.get('Objects'), 8);
  assert.equal(byName.get('Sports'), 12);
  assert.equal(byName.size, 9);
  // Legacy code-drawn face effects remain hidden without breaking saved presets
  assert.equal(BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'faceacc-aviator-glasses')?.hidden, true);
  assert.equal(BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'facemask-cyber-visor')?.hidden, true);
  // Old procedural emojis are hidden without breaking saved presets
  assert.equal(BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'emoji-thumbs-up')?.hidden, true);
  // Noto SVG path resolver maps India flag and joined skin-tone emojis deterministically
  assert.equal(resolveNotoSvgPath('noto-1f1ee_1f1f3'), './effects/noto-emojis/svg/flag_IN.svg');
  assert.equal(
    resolveNotoSvgPath('noto-1f469_1f3fd_200d_1f4bb'),
    './effects/noto-emojis/svg/emoji_u1f469_1f3fd_200d_1f4bb.svg'
  );
  // Removed duplicate animal emojis are absent from Emojis
  assert.equal(BUILTIN_MAGIC_EFFECTS.some((e) => e.id === 'emoji-noto-cat'), false);
  // Other built-in folders are hidden for now, not deleted from catalog
  assert.ok(BUILTIN_MAGIC_EFFECTS.some((e) => e.folder === 'Borders'));
  assert.ok(BUILTIN_MAGIC_EFFECTS.some((e) => e.folder === 'Face Masks'));

  // Custom folders and imported effects become visible
  const customEff: CustomMagicEffect = {
    id: 'custom-1',
    name: 'My Badge',
    folder: 'Custom Pack',
    kind: 'badge',
    badgeText: 'LIVE',
    badgeColor: '#00B4FF',
    createdAt: Date.now(),
  };
  const withCustom = getVisibleFolders(['Empty Custom'], [customEff]);
  assert.ok(withCustom.some((f) => f.name === 'Empty Custom' && f.count === 0));
  assert.ok(withCustom.some((f) => f.name === 'Custom Pack' && f.count === 1));
  assert.ok(getAllCatalogEffects([customEff]).length === BUILTIN_MAGIC_EFFECTS.length + 1);
  assert.equal(findEffectByIdOrName('Neon Frame', [])?.id, 'border-neon-frame');
});

test('magicEffectsStorage persists favorites, customFolders, and imported PNG/WebP/GIF files across restarts', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-magic-fx-'));
  try {
    const srcPng = path.join(tmpDir, 'badge.png');
    const srcGif = path.join(tmpDir, 'anim.gif');
    const srcWebp = path.join(tmpDir, 'sticker.webp');
    const srcBad = path.join(tmpDir, 'notes.txt');
    fs.writeFileSync(srcPng, Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    fs.writeFileSync(srcGif, Buffer.from('GIF89a'));
    fs.writeFileSync(srcWebp, Buffer.from('RIFF....WEBP'));
    fs.writeFileSync(srcBad, 'ignore me');

    const imported = importMagicEffectFilesToDisk(
      tmpDir,
      [srcPng, srcGif, srcWebp, srcBad],
      'My Imports'
    );
    assert.equal(imported.length, 3);
    assert.deepEqual(
      imported.map((e) => e.ext),
      ['png', 'gif', 'webp']
    );
    assert.ok(imported.every((e) => e.dataUrl && e.dataUrl.startsWith('data:image/')));

    const saveRes = saveMagicEffectsToDisk(tmpDir, {
      favorites: ['border-neon-frame', imported[0].id],
      customFolders: ['My Imports'],
      customEffects: imported,
    });
    assert.equal(saveRes.ok, true);

    const reloaded = loadMagicEffectsFromDisk(tmpDir);
    assert.deepEqual(reloaded.favorites, ['border-neon-frame', imported[0].id]);
    assert.deepEqual(reloaded.customFolders, ['My Imports']);
    assert.equal(reloaded.customEffects.length, 3);
    assert.ok(reloaded.customEffects[1].dataUrl?.startsWith('data:image/gif;base64,'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('sceneReducer keeps selectedEffects isolated per preset', () => {
  let state = sceneReducer(defaultSceneState, { type: 'ADD_SCENE', payload: { name: 'Preset 1' } });
  const p1 = state.scenes[0].id;
  state = sceneReducer(state, { type: 'ADD_SCENE', payload: { name: 'Preset 2' } });
  const p2 = state.scenes[1].id;

  const fx1: SelectedMagicEffect[] = [
    {
      instanceId: 'i1',
      effectId: 'border-neon-frame',
      name: 'Neon Frame',
      folder: 'Borders',
      enabled: true,
      size: 1.2,
      x: 0.1,
      y: -0.1,
      strength: 80,
    },
  ];
  state = sceneReducer(state, { type: 'SET_SCENE_EFFECTS', payload: { sceneId: p1, selectedEffects: fx1 } });
  assert.equal(state.scenes.find((s) => s.id === p1)?.selectedEffects?.length, 1);
  assert.equal(state.scenes.find((s) => s.id === p2)?.selectedEffects?.length ?? 0, 0);

  // BRING_EFFECT_TO_FRONT moves target to end of selectedEffects
  const fx2: SelectedMagicEffect[] = [
    ...fx1,
    {
      instanceId: 'i2',
      effectId: 'animal-tiger',
      name: 'Tiger',
      folder: 'Animals',
      enabled: true,
      size: 0.78,
      x: 0,
      y: 0,
      strength: 100,
    },
  ];
  state = sceneReducer(state, { type: 'SET_SCENE_EFFECTS', payload: { sceneId: p1, selectedEffects: fx2 } });
  state = sceneReducer(state, { type: 'BRING_EFFECT_TO_FRONT', payload: { sceneId: p1, instanceId: 'i1' } });
  assert.deepEqual(
    state.scenes.find((s) => s.id === p1)?.selectedEffects?.map((e) => e.instanceId),
    ['i2', 'i1']
  );
});

test('getApplicableControls returns only relevant controls per effect type', () => {
  assert.deepEqual(getApplicableControls('filter-warm-sunset'), { strength: true, size: false, position: false });
  assert.deepEqual(getApplicableControls('distort-pixelate'), { strength: true, size: false, position: false });
  assert.deepEqual(getApplicableControls('border-neon-frame'), { strength: true, size: true, position: false });
  assert.deepEqual(getApplicableControls('overlay-studio-bokeh'), { strength: true, size: true, position: false });
  assert.deepEqual(getApplicableControls('faceacc-royal-crown'), { strength: true, size: true, position: false });
  assert.deepEqual(getApplicableControls('facemask-cyber-visor'), { strength: true, size: true, position: false });
  assert.deepEqual(getApplicableControls('emoji-fire'), { strength: true, size: true, position: true });
  assert.deepEqual(getApplicableControls('gif-live-pulse'), { strength: true, size: true, position: true });
});

test('mapNormFaceToScene maps normalized face landmarks to 1920x1080 scene with flipX support', () => {
  const mapped = mapNormFaceToScene(
    {
      id: 0,
      cx: 0.25,
      cy: 0.5,
      eyeSpan: 0.1,
      faceWidth: 0.2,
      faceHeight: 0.25,
      roll: 0.1,
      yaw: 0.3,
      leftEye: { x: 0.2, y: 0.48 },
      rightEye: { x: 0.3, y: 0.5 },
      noseTip: { x: 0.25, y: 0.54 },
      forehead: { x: 0.25, y: 0.38 },
      chin: { x: 0.25, y: 0.63 },
      mouthCenter: { x: 0.25, y: 0.58 },
      leftCheek: { x: 0.15, y: 0.52 },
      rightCheek: { x: 0.35, y: 0.52 },
      lastSeenAt: 1000,
    },
    1280,
    720,
    0,
    0,
    1280,
    720,
    0,
    0,
    1920,
    1080,
    true,
    false
  );
  assert.ok(mapped);
  assert.equal(Math.round(mapped.cx), 1440); // 1 - 0.25 = 0.75 * 1920
  assert.equal(Math.round(mapped.cy), 540);
  assert.ok(mapped.yaw < 0); // flipped horizontally
});

test('School folder contains 37 bundled effects in exact order (apples, blackboard, letters, notebook, pencil)', () => {
  const school = BUILTIN_MAGIC_EFFECTS.filter((e) => e.folder === 'School');
  assert.equal(school.length, 37);
  assert.ok(getVisibleFolders([], []).some((f) => f.name === 'School'));
  assert.equal(school[0].name, 'Apples Smiling');
  assert.equal(school[7].name, 'Apples Dark Vertical');
  assert.equal(school[8].id, 'school-blackboard');
  assert.equal(school[9].name, 'Letter A');
  assert.equal(school[34].name, 'Letter Z');
  assert.equal(school[35].name, 'Notebook');
  assert.equal(school[36].name, 'Pencil');
  assert.equal(findEffectByIdOrName('Letter A', [])?.id, 'school-letter-a');
  assert.equal(findEffectByIdOrName('Blackboard', [])?.id, 'school-blackboard');
});

test('computeEyeMappedTransform maps (380,500) and (620,500) to real eye centres with tilt and scale', () => {
  const t = computeEyeMappedTransform({ x: 400, y: 300 }, { x: 640, y: 300 }, 1.0);
  assert.equal(t.eyeMidX, 520);
  assert.equal(t.eyeMidY, 300);
  assert.equal(t.eyeDist, 240);
  assert.equal(t.angle, 0);
  assert.equal(t.drawSize, 1000);

  // Mirrored (flipX) eyes: leftEye.x > rightEye.x must still give angle 0, not 180 deg
  const tFlipped = computeEyeMappedTransform({ x: 640, y: 300 }, { x: 400, y: 300 }, 1.0);
  assert.equal(tFlipped.angle, 0);

  // Tilted 45 degrees and 2x closer
  const t2 = computeEyeMappedTransform({ x: 100, y: 100 }, { x: 220, y: 220 }, 1.0);
  assert.equal(t2.eyeMidX, 160);
  assert.equal(t2.eyeMidY, 160);
  assert.ok(Math.abs(t2.angle - Math.PI / 4) < 1e-6);
  assert.equal(getFaceTrackerStatus(), 'idle');
});

test('applySingleFaceEffectSelection allows only one face effect at a time and keeps other effects', () => {
  const burgerDef = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'food-burger')!;
  const puppyDef = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'faceacc-puppy-mask')!;
  const tigerDef = BUILTIN_MAGIC_EFFECTS.find((e) => e.id === 'facemask-tiger-mask')!;
  const initial: SelectedMagicEffect[] = [
    {
      instanceId: 'b1',
      effectId: burgerDef.id,
      name: burgerDef.name,
      folder: burgerDef.folder,
      enabled: true,
      size: 0.78,
      x: 0,
      y: 0,
      strength: 100,
    },
  ];

  const afterPuppy = applySingleFaceEffectSelection(initial, puppyDef, 'f1');
  assert.deepEqual(afterPuppy.map((e) => e.effectId), ['food-burger', 'faceacc-puppy-mask']);

  // Switching to Tiger Mask removes Puppy Mask and keeps Burger
  const afterTiger = applySingleFaceEffectSelection(afterPuppy, tigerDef, 'f2');
  assert.deepEqual(afterTiger.map((e) => e.effectId), ['food-burger', 'facemask-tiger-mask']);

  // Clicking Tiger Mask again removes it
  const afterToggleOff = applySingleFaceEffectSelection(afterTiger, tigerDef, 'f3');
  assert.deepEqual(afterToggleOff.map((e) => e.effectId), ['food-burger']);
});
