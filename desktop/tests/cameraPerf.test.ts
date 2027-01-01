import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (rel: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../../../renderer/src', rel), 'utf8');

describe('Camera performance & processed thumbnail reuse', () => {
  it('virtualBgBlurEngine deduplicates segmentation when video currentTime has not changed', () => {
    const code = readSrc('ai/virtualBgBlurEngine.ts');
    assert.match(code, /lastVideoTime/, 'must skip re-segmenting the exact same video frame');
    assert.match(code, /export function getLastProcessedBlurCanvas/, 'must expose cached processed canvas for thumbnails');
  });

  it('faceAutoFrame reuses cached processed canvas for thumbnail renders when VBG or Chroma Key is ON', () => {
    const code = readSrc('ai/faceAutoFrame.ts');
    assert.match(code, /isThumbnail\s*=\s*false/, 'drawCameraWithAiEnhancements must accept isThumbnail');
    assert.match(code, /lastProcessedCameraFrames/, 'must cache processed camera canvas per source/frame for thumbnails');
  });

  it('virtualBgChromaEngine logs WebGL2 fallback reason and exposes pipeline mode', () => {
    const code = readSrc('ai/virtualBgChromaEngine.ts');
    assert.match(code, /console\.warn\(\s*['"]\[ChromaKey\]/);
    assert.match(code, /export function getChromaKeyPipelineMode/);
  });

  it('PreviewArea passes isThumbnail to drawCameraWithAiEnhancements', () => {
    const code = readSrc('components/preview/PreviewArea.tsx');
    const matches = code.match(/drawCameraWithAiEnhancements\([^\n]*isThumbnail\);/g) || [];
    assert.ok(matches.length >= 2, `expected both filtered and unfiltered camera paths to pass isThumbnail (found ${matches.length})`);
  });
});
