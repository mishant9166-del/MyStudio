import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Perf #1: MicAudioMeter avoids per-frame React setState re-renders', () => {
  it('updates bar width directly via ref instead of calling setLevel inside requestAnimationFrame', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/audio/AudioMixer.tsx'),
      'utf8'
    );
    const start = code.indexOf('const MicAudioMeter');
    const end = code.indexOf('const cleanTrackName');
    assert.ok(start > 0 && end > start, 'MicAudioMeter must exist');
    const meterCode = code.slice(start, end);

    assert.doesNotMatch(meterCode, /setLevel\s*\(/, 'MicAudioMeter must not call setLevel inside rAF');
    assert.match(meterCode, /useRef<HTMLDivElement>/, 'MicAudioMeter must hold a DOM ref for the bar');
    assert.match(meterCode, /barRef\.current\.style\.width\s*=/, 'MicAudioMeter must mutate style.width directly');
  });
});
