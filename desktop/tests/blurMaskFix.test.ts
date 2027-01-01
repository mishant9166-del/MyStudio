import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (rel: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../../../renderer/src', rel), 'utf8');

describe('Blur full-frame fix & no-person detection message', () => {
  it('never freezes segmentation on currentVideoTime === 0 and retries when no person was detected', () => {
    const code = readSrc('ai/virtualBgBlurEngine.ts');
    assert.match(code, /export function shouldSkipSegmentationFrame/);
    assert.match(code, /currentVideoTime\s*>\s*0\s*&&\s*state\.lastVideoTime\s*===\s*currentVideoTime/);
    assert.match(code, /personRatio/);
    assert.match(code, /personDetected/);
    assert.match(code, /No person detected/);
  });

  it('logs segmentation errors instead of swallowing them silently', () => {
    const code = readSrc('ai/virtualBgBlurEngine.ts');
    assert.match(code, /console\.warn\(\s*['"]\[VBG\]/);
  });

  it('keeps background hidden with clear message when no person is detected in blur or replace mode', () => {
    const faceCode = readSrc('ai/faceAutoFrame.ts');
    assert.match(faceCode, /vbgStatus\.ready && vbgStatus\.personDetected === false/);
    assert.match(faceCode, /No person detected/);
  });

  it('warms up segmenter when selecting Blur, Colour, or Image in Camera properties', () => {
    const propsCode = readSrc('components/sources/StudioPropertiesBar.tsx');
    assert.match(propsCode, /warmupVirtualBgSegmenter/);
  });

  it('renders VBG / no-person error message wrapped cleanly without truncation', () => {
    const propsCode = readSrc('components/sources/StudioPropertiesBar.tsx');
    assert.match(propsCode, /className="min-w-0 break-words">\{vbgError\}/);
    assert.doesNotMatch(propsCode, /className="truncate">\{vbgError\}/);
  });

  it('restores camera exposureMode to continuous if driver was left stuck in manual mode', () => {
    const poolCode = readSrc('utils/thumbnailStreamPool.ts');
    assert.match(poolCode, /exposureMode === 'manual'/);
    assert.match(poolCode, /exposureMode: 'continuous'/);
  });
});
