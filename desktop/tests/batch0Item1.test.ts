import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function findEditorDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'desktop/renderer/src/editor'),
    path.resolve(process.cwd(), 'renderer/src/editor'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate desktop/renderer/src/editor');
}

function findIndexCss(): string {
  const candidates = [
    path.resolve(process.cwd(), 'desktop/renderer/src/index.css'),
    path.resolve(process.cwd(), 'renderer/src/index.css'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error('Could not locate desktop/renderer/src/index.css');
}

describe('Batch 0 — Item 1: shared button style & remove Sparkles icon', () => {
  const editorDir = findEditorDir();
  const tsxFiles = fs.readdirSync(editorDir).filter((f) => f.endsWith('.tsx'));

  it('contains no Sparkles icon imports or usages in any editor TSX file', () => {
    const hits: string[] = [];
    for (const file of tsxFiles) {
      const content = fs.readFileSync(path.join(editorDir, file), 'utf8');
      if (/\bSparkles\b/.test(content)) {
        hits.push(file);
      }
    }
    assert.deepEqual(hits, [], `Found Sparkles icon in: ${hits.join(', ')}`);
  });

  it('uses shared .ed-btn style without bright blue-600/700 or #1D5FE0 buttons in editor panels', () => {
    const hits: string[] = [];
    const pattern = /\b(bg-blue-600|hover:bg-blue-700|text-blue-600|text-blue-500|accent-blue-600|bg-\[#1D5FE0\])\b/;
    for (const file of tsxFiles) {
      const lines = fs.readFileSync(path.join(editorDir, file), 'utf8').split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (pattern.test(line)) {
          hits.push(`${file}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    assert.deepEqual(hits, [], `Found non-standard blue classes:\n${hits.join('\n')}`);
  });

  it('keeps dark-mode .editor-light-shell accent aligned to #1F5AA6 (not #1D5FE0)', () => {
    const css = fs.readFileSync(findIndexCss(), 'utf8');
    const darkAccentMatch = css.match(/\.dark\s+\.editor-light-shell\s+\.bg-\\\[\\#1D5FE0\\\]\s*\{[^}]*background-color:\s*(#[0-9a-fA-F]+)/);
    assert.ok(darkAccentMatch, 'Expected .dark .editor-light-shell .bg-[#1D5FE0] rule in index.css');
    assert.equal(darkAccentMatch[1].toUpperCase(), '#1F5AA6');
  });

  it('keeps Record button neutral (.ed-btn) when idle and solid red (.ed-btn-recording) only while recording', () => {
    const vo = fs.readFileSync(path.join(editorDir, 'VoiceoverPanel.tsx'), 'utf8');
    assert.match(vo, /className="ed-btn flex-1"/);
    assert.match(vo, /className="ed-btn ed-btn-recording flex-1"/);
  });
});
