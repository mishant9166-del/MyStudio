import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const TIMELINE_SRC = [
  path.resolve(process.cwd(), 'renderer/src/editor/EditorTimeline.tsx'),
  path.resolve(process.cwd(), 'desktop/renderer/src/editor/EditorTimeline.tsx'),
  path.resolve(__dirname, '../../../../renderer/src/editor/EditorTimeline.tsx'),
].find((p) => fs.existsSync(p))!;

describe('Bugfix: "+ Add track" dropdown must not be clipped by toolbar overflow', () => {
  it('renders the Add track dropdown menu with fixed positioning so overflow-x-auto cannot clip it', () => {
    const src = fs.readFileSync(TIMELINE_SRC, 'utf8');
    const menuBlockIdx = src.indexOf('addMenuOpen &&');
    assert.ok(menuBlockIdx > 0, 'Expected addMenuOpen dropdown block in EditorTimeline.tsx');
    const menuSnippet = src.slice(menuBlockIdx, menuBlockIdx + 700);
    assert.equal(
      /\bfixed\b/.test(menuSnippet) && !/absolute left-0 top-full/.test(menuSnippet),
      true,
      'Add track dropdown menu uses `absolute left-0 top-full` inside an `overflow-x-auto` toolbar, which clips it to the 45px toolbar height.'
    );
  });
});
