import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function findTimelineTsx(): string {
  const candidates = [
    path.resolve(process.cwd(), 'desktop/renderer/src/editor/EditorTimeline.tsx'),
    path.resolve(process.cwd(), 'renderer/src/editor/EditorTimeline.tsx'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate EditorTimeline.tsx');
}

describe('Batch 0 — Item 2: timeline background & ruler fill full visible width', () => {
  it('EditorTimeline lanes container fills remaining width instead of fixed shrink-0 width', () => {
    const src = fs.readFileSync(findTimelineTsx(), 'utf8');
    // Must not lock lanesRef to a fixed shrink-0 width (which leaves a blank gap on wide screens)
    assert.doesNotMatch(
      src,
      /ref=\{lanesRef\}[\s\S]{0,120}style=\{\{\s*width:\s*timelineWidthPx\s*\}\}[\s\S]{0,80}className="shrink-0/,
      'lanesRef still uses fixed width + shrink-0, causing blank space on wide windows'
    );
    // Ruler ticks must extend to cover the rendered viewport width, not stop at displayDurationUs
    assert.match(src, /rulerDurationUs/, 'Expected rulerDurationUs to extend ticks across filled area');
    // Clicking the filled area past the project end must clamp safely
    assert.match(src, /Math\.min\(\s*Math\.max\(\s*0,\s*totalDurationUs\s*\)/, 'Expected ruler click to clamp seek time safely');
  });
});
