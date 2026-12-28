import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getExportEncoderChain, LGPL_H264_ENCODER_CHAIN } from '../../shared/editor';

function findRepoRoot(): string {
  const candidates = [process.cwd(), path.resolve(process.cwd(), '..')];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'desktop/renderer/src/App.tsx'))) return c;
  }
  throw new Error('Could not locate repository root.');
}

describe('Task 1: Keep Video Editor project alive when switching to Studio and back', () => {
  it('keeps EditorWorkspace mounted (hidden, not unmounted) when switching to Studio', () => {
    const root = findRepoRoot();
    const appSrc = fs.readFileSync(path.join(root, 'desktop/renderer/src/App.tsx'), 'utf8');
    // Must NOT conditionally unmount EditorWorkspace on appMode === 'editor'
    assert.equal(
      /\{appMode\s*===\s*'editor'\s*&&\s*\(\s*<div/.test(appSrc),
      false,
      'App.tsx unmounts EditorWorkspace when switching to Studio, losing media/timeline/undo/unsaved changes.'
    );
    // Must pass isActive={appMode === 'editor'} so EditorWorkspace pauses playback and ignores shortcuts in Studio
    assert.match(appSrc, /<EditorWorkspace[\s\S]*?isActive=\{appMode\s*===\s*'editor'\}/);
  });

  it('pauses editor playback and ignores editor shortcuts while in Studio', () => {
    const root = findRepoRoot();
    const wsSrc = fs.readFileSync(
      path.join(root, 'desktop/renderer/src/editor/EditorWorkspace.tsx'),
      'utf8'
    );
    assert.match(wsSrc, /isActive\??:\s*boolean/);
    assert.match(wsSrc, /if\s*\(\s*!isActive\s*\)\s*\{\s*setIsPlaying\(false\)/);
    assert.match(wsSrc, /if\s*\(\s*!isActive\s*\|\|/);
  });

  it('blocks switching to Studio while a voiceover recording is active with a clear banner', () => {
    const root = findRepoRoot();
    const appSrc = fs.readFileSync(path.join(root, 'desktop/renderer/src/App.tsx'), 'utf8');
    const wsSrc = fs.readFileSync(
      path.join(root, 'desktop/renderer/src/editor/EditorWorkspace.tsx'),
      'utf8'
    );
    assert.match(appSrc, /if\s*\(\s*appMode\s*===\s*'editor'\s*&&\s*nextMode\s*===\s*'studio'\s*&&\s*isEditorRecordingVoice\s*\)/);
    assert.match(wsSrc, /Stop or cancel your voiceover recording before switching to Studio/);
  });
});

describe('Task 2: macOS h264_videotoolbox encoder chain (Windows unchanged)', () => {
  it('uses h264_videotoolbox on darwin only and keeps Windows LGPL chain unchanged', () => {
    const winChain = getExportEncoderChain(undefined, 'win32');
    assert.deepEqual(winChain, [...LGPL_H264_ENCODER_CHAIN]);
    assert.ok(!(winChain as string[]).includes('h264_videotoolbox'));

    const defaultChain = getExportEncoderChain();
    assert.deepEqual(defaultChain, [...LGPL_H264_ENCODER_CHAIN]);

    const macChain = getExportEncoderChain(undefined, 'darwin');
    assert.equal(macChain[0], 'h264_videotoolbox');
    assert.ok(macChain.includes('libopenh264'));
    assert.ok(!macChain.includes('h264_qsv'));
    assert.ok(!macChain.includes('h264_nvenc'));
    assert.ok(!macChain.includes('h264_amf'));
    assert.ok(!macChain.includes('h264_mf'));
    assert.ok(!macChain.includes('libx264'));
  });
});
