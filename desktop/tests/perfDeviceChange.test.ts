import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Perf #5: Event-driven audio device refresh & disconnect notice', () => {
  it('removes 2-second setInterval polling while keeping devicechange and focus listeners with cleanup', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/context/AudioContext.tsx'),
      'utf8'
    );
    assert.doesNotMatch(code, /setInterval\s*\(\s*refreshDevices/);
    assert.match(code, /addEventListener\(\s*'devicechange',\s*refreshDevices\s*\)/);
    assert.match(code, /removeEventListener\(\s*'devicechange',\s*refreshDevices\s*\)/);
    assert.match(code, /addEventListener\(\s*'focus',\s*refreshDevices\s*\)/);
    assert.match(code, /removeEventListener\(\s*'focus',\s*refreshDevices\s*\)/);
  });

  it('shows a clear non-silent alert message when a connected audio device disconnects', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/context/AudioContext.tsx'),
      'utf8'
    );
    assert.match(code, /mystudio-device-error/);
    assert.match(code, /role="alert"/);
    assert.match(code, /disconnected/);
  });
});
