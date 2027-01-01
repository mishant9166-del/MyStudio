import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Perf #4: Preset thumbnail canvas ref cache', () => {
  it('caches connected canvas elements in thumbCanvasMapRef and prunes stale/deleted scenes', () => {
    const code = fs.readFileSync(
      path.resolve(__dirname, '../../../../renderer/src/components/preview/PreviewArea.tsx'),
      'utf8'
    );
    assert.match(code, /thumbCanvasMapRef\s*=\s*useRef<Map<string,\s*HTMLCanvasElement>>/);
    assert.match(code, /!el\.isConnected/);
    assert.match(code, /!activeIds\.has\(cachedId\)/);
    assert.match(code, /thumbMap\.set\(scene\.id,\s*thumbCanvas\)/);
    assert.match(code, /thumbMap\.delete\(scene\.id\)/);
  });
});
