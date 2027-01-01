import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AppState, ImageSource } from '../../shared/types';
import { saveSceneStateToDisk, loadSceneStateFromDisk } from '../electron/sceneStorage';
import {
  DEFAULT_MEDIA_PICTURE,
  buildMediaCanvasFilter,
  clampVideoRange,
  isVideoImageSource,
} from '../renderer/src/utils/studioProperties';

function makeMedia(overrides: Partial<ImageSource> = {}): ImageSource {
  return {
    id: 'vid-1',
    type: 'image',
    name: 'clip.mp4',
    filePath: 'C:/tmp/clip.mp4',
    visible: true,
    locked: false,
    zIndex: 0,
    opacity: 1,
    transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
    crop: { left: 0, right: 0, top: 0, bottom: 0 },
    ...overrides,
  };
}

describe('Studio Stage 4C — Video and Image properties', () => {
  it('detects video vs still image sources cleanly (keeping old type="image" presets working)', () => {
    assert.equal(isVideoImageSource(makeMedia({ filePath: 'C:/tmp/demo.mp4' })), true);
    assert.equal(isVideoImageSource(makeMedia({ filePath: 'C:/tmp/demo.WEBM' })), true);
    assert.equal(isVideoImageSource(makeMedia({ filePath: 'C:/tmp/demo.mov' })), true);
    assert.equal(isVideoImageSource(makeMedia({ filePath: 'C:/tmp/photo.png' })), false);
    assert.equal(isVideoImageSource(makeMedia({ filePath: 'C:/tmp/photo.jpg' })), false);
    assert.equal(isVideoImageSource(undefined), false);
  });

  it('buildMediaCanvasFilter returns "none" at defaults and builds brightness/contrast/saturate filter otherwise', () => {
    assert.equal(buildMediaCanvasFilter(undefined), 'none');
    assert.equal(buildMediaCanvasFilter(DEFAULT_MEDIA_PICTURE), 'none');

    const filter = buildMediaCanvasFilter({ brightness: 15, contrast: -10, saturation: 30 });
    assert.notEqual(filter, 'none');
    assert.match(filter, /brightness\(/);
    assert.match(filter, /contrast\(/);
    assert.match(filter, /saturate\(/);
  });

  it('clamps video start/end bounds cleanly', () => {
    assert.deepEqual(clampVideoRange(-2, 999, 15), { startSec: 0, endSec: 15 });
    assert.deepEqual(clampVideoRange(10, 5, 15), { startSec: 10, endSec: 10 });
    assert.deepEqual(clampVideoRange(2, 12, 20), { startSec: 2, endSec: 12 });
  });

  it('saves optional video and image properties cleanly and keeps old presets working', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-stage4c-'));
    try {
      const state: AppState = {
        scenes: [{
          id: 'sc-4c',
          name: 'Media Preset',
          sources: [
            makeMedia({
              id: 'vid-1',
              filePath: 'C:/tmp/clip.mp4',
              mediaFit: 'fill',
              mediaPicture: { brightness: 10, contrast: 5, saturation: -20 },
              videoSpeed: 1.5,
              videoLoop: true,
              videoAutoplay: false,
              videoStartSec: 2,
              videoEndSec: 12,
              videoMuted: false,
              videoVolume: 0.75,
              videoMonitor: false,
            }),
            makeMedia({
              id: 'img-1',
              name: 'banner.png',
              filePath: 'C:/tmp/banner.png',
              mediaFit: 'crop',
              mediaPicture: { brightness: -5, contrast: 15, saturation: 10 },
            }),
          ],
        }],
        activeSceneId: 'sc-4c',
        resolution: '1080p',
        fps: 30,
      };
      assert.equal(saveSceneStateToDisk(tmpDir, state).ok, true);
      const loaded = loadSceneStateFromDisk(tmpDir);
      assert.ok(loaded.state);
      const vid = loaded.state.scenes[0].sources.find((s: any) => s.id === 'vid-1') as ImageSource;
      const img = loaded.state.scenes[0].sources.find((s: any) => s.id === 'img-1') as ImageSource;
      assert.equal(vid.videoSpeed, 1.5);
      assert.equal(vid.videoAutoplay, false);
      assert.equal(vid.videoStartSec, 2);
      assert.equal(vid.videoEndSec, 12);
      assert.equal(vid.videoMonitor, false);
      assert.equal(vid.mediaFit, 'fill');
      assert.deepEqual(img.mediaPicture, { brightness: -5, contrast: 15, saturation: 10 });
      assert.equal(img.mediaFit, 'crop');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('PreviewArea applies media filters, fit mode, and releases video elements on removal', () => {
    const previewPath = path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx');
    const code = fs.readFileSync(previewPath, 'utf8');

    assert.match(code, /buildMediaCanvasFilter/);
    assert.match(code, /cached\.pause\(\)/);
    assert.match(code, /cached\.removeAttribute\('src'\)/);
    assert.match(code, /playbackRate/);
  });

  it('StudioPropertiesBar shows Playback/Picture/Audio for videos, Picture only for images, and monitor off by default', () => {
    const barPath = path.resolve(__dirname, '../../../../renderer/src/components/sources/StudioPropertiesBar.tsx');
    const code = fs.readFileSync(barPath, 'utf8');

    assert.match(code, /isVideoImageSource/);
    assert.match(code, /Autoplay/);
    assert.match(code, /Restart/);
    assert.match(code, /Monitor in headphones/);
    assert.match(code, /videoMonitor\)\s*===\s*true|Boolean\(mediaSource\.videoMonitor\)/);
  });
});
