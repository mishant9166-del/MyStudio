import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (rel: string) =>
  fs.readFileSync(path.resolve(__dirname, '../../../../renderer/src', rel), 'utf8');

describe('Perf #2: Pause hidden Studio preview unless recording, streaming, or virtual camera is active', () => {
  it('PreviewArea checks isVisible, isRecording, isStreaming, and isVCamActive before running rafLoop', () => {
    const code = readSrc('components/preview/PreviewArea.tsx');
    assert.match(code, /isVisible\s*\?\s*:\s*boolean/);
    assert.match(code, /useRecording\(\)/);
    assert.match(code, /useStreaming\(\)/);
    assert.match(code, /useVirtualCamera\(\)/);
    assert.match(code, /const shouldKeepPreviewRunning\s*=\s*isVisible \|\| isRecording \|\| isStreaming \|\| isVCamActive/);
    assert.match(code, /if\s*\(!shouldKeepPreviewRunning\)\s*return;/);
    assert.match(code, /lastThumbTickRef\.current\s*=\s*0/);
  });

  it('App passes isVisible={appMode === \'studio\'} to PreviewArea', () => {
    const appCode = readSrc('App.tsx');
    assert.match(appCode, /<PreviewArea[^>]*isVisible=\{appMode === 'studio'\}/);
  });
});
