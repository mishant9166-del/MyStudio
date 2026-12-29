import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  addClip,
  addMedia,
  clampExportBitrateMbps,
  createEmptyProject,
  estimateExportSizeBytes,
  findEarliestVisualClip,
  resolveExportVideoBitrateMbps,
} from '../../shared/editor';

const WORKSPACE_SRC = [
  path.resolve(process.cwd(), 'renderer/src/editor/EditorWorkspace.tsx'),
  path.resolve(process.cwd(), 'desktop/renderer/src/editor/EditorWorkspace.tsx'),
  path.resolve(__dirname, '../../../../renderer/src/editor/EditorWorkspace.tsx'),
].find((p) => fs.existsSync(p))!;

describe('Export Modal UI helpers', () => {
  it('resolves exact video bitrates for Small (4), Recommended (8), High (16), and Custom presets', () => {
    assert.equal(resolveExportVideoBitrateMbps('small', 25), 4);
    assert.equal(resolveExportVideoBitrateMbps('recommended', 25), 8);
    assert.equal(resolveExportVideoBitrateMbps('high', 25), 16);
    assert.equal(resolveExportVideoBitrateMbps('custom', 25), 25);
    assert.equal(resolveExportVideoBitrateMbps('custom', 0), 1);
    assert.equal(resolveExportVideoBitrateMbps('custom', 120), 80);
    assert.equal(clampExportBitrateMbps(Number.NaN), 8);

    const s4 = estimateExportSizeBytes(10_000_000, resolveExportVideoBitrateMbps('small', 0) * 1000, 192);
    const s8 = estimateExportSizeBytes(10_000_000, resolveExportVideoBitrateMbps('recommended', 0) * 1000, 192);
    const s16 = estimateExportSizeBytes(10_000_000, resolveExportVideoBitrateMbps('high', 0) * 1000, 192);
    const s25 = estimateExportSizeBytes(10_000_000, resolveExportVideoBitrateMbps('custom', 25) * 1000, 192);
    assert.ok(s4 < s8 && s8 < s16 && s16 < s25);
  });

  it('selects the earliest visual clip on the timeline using its trim-in point (sourceInUs)', () => {
    let p = createEmptyProject({ id: 'exp-1', name: 'Export Test' });
    p = addMedia(p, { id: 'aud', name: 'voice.wav', filePath: 'C:/a.wav', kind: 'audio', durationUs: 10_000_000, hasAudio: true });
    p = addMedia(p, { id: 'v-late', name: 'late.mp4', filePath: 'C:/late.mp4', kind: 'video', durationUs: 10_000_000, hasAudio: true });
    p = addMedia(p, { id: 'v-early', name: 'early.mp4', filePath: 'C:/early.mp4', kind: 'video', durationUs: 10_000_000, hasAudio: true });

    // Insert audio first, then LATER video, then EARLIER trimmed video
    p = addClip(p, {
      id: 'c-aud', trackId: 'track-a1', mediaId: 'aud',
      timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 5_000_000,
      opacityBp: 10000, volumeBp: 10000, layout: 'fit',
    });
    p = addClip(p, {
      id: 'c-late', trackId: 'track-v1', mediaId: 'v-late',
      timelineStartUs: 5_000_000, sourceInUs: 1_000_000, sourceOutUs: 6_000_000,
      opacityBp: 10000, volumeBp: 10000, layout: 'fit',
    });
    p = addClip(p, {
      id: 'c-early', trackId: 'track-v1', mediaId: 'v-early',
      timelineStartUs: 1_000_000, sourceInUs: 3_500_000, sourceOutUs: 5_000_000,
      opacityBp: 10000, volumeBp: 10000, layout: 'fit',
    });

    const earliest = findEarliestVisualClip(p);
    assert.ok(earliest);
    assert.equal(earliest.clip.id, 'c-early');
    assert.equal(earliest.media.id, 'v-early');
    assert.equal(earliest.sourceTimeUs, 3_500_000);
  });

  it('pauses thumbnails only while exporting (isExportRunning), not just when Export window is open', () => {
    const src = fs.readFileSync(WORKSPACE_SRC, 'utf8');
    assert.equal(/exporting:\s*isExportRunning/.test(src), true);
    assert.equal(/exporting:\s*showExportModal/.test(src), false);
  });
});
