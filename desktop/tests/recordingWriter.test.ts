import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  createStreamingRecordingWriter,
  discardRecoverableRecording,
  formatDiskError,
  listRecoverableRecordings,
} from '../electron/recordingWriter';

test('streaming writer writes chunks strictly in order and cleans up on finalize', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-rec-order-'));
  try {
    const recoveryDir = path.join(root, 'recovery');
    const targetPath = path.join(root, 'take1.mp4');
    const writer = createStreamingRecordingWriter({ id: 'rec-order', targetPath, recoveryDir });

    const r1 = writer.writeChunk(Buffer.from('AAA-'));
    const r2 = writer.writeChunk(Buffer.from('BBB-'));
    const r3 = writer.writeChunk(Buffer.from('CCC'));
    const results = await Promise.all([r1, r2, r3]);
    assert.ok(results.every((r) => r.ok));
    await writer.close();

    assert.equal(fs.readFileSync(writer.partialPath, 'utf8'), 'AAA-BBB-CCC');
    assert.equal(writer.getBytesWritten(), 11);
    writer.cleanupMeta();
    assert.equal(listRecoverableRecordings(recoveryDir).length, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('simulated forced close leaves recoverable partial file detectable on restart', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-rec-crash-'));
  try {
    const recoveryDir = path.join(root, 'recovery');
    const targetPath = path.join(root, 'crashed.mp4');
    const writer = createStreamingRecordingWriter({ id: 'rec-crash', targetPath, recoveryDir });

    await writer.writeChunk(Buffer.from('PARTIAL-WEBM-DATA'));
    // Simulate force-close: do NOT call cleanupMeta(); just close fd for Windows cleanup
    await writer.close();

    const recoverable = listRecoverableRecordings(recoveryDir);
    assert.equal(recoverable.length, 1);
    assert.equal(recoverable[0].id, 'rec-crash');
    assert.equal(recoverable[0].bytesWritten, 17);
    assert.equal(fs.existsSync(recoverable[0].partialPath), true);

    discardRecoverableRecording(recoveryDir, 'rec-crash');
    assert.equal(listRecoverableRecordings(recoveryDir).length, 0);
    assert.equal(fs.existsSync(recoverable[0].partialPath), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('formatDiskError produces clear human-readable ENOSPC and permission messages', () => {
  const fullErr = Object.assign(new Error('no space'), { code: 'ENOSPC' });
  assert.ok(formatDiskError(fullErr).toLowerCase().includes('disk is full'));

  const permErr = Object.assign(new Error('denied'), { code: 'EACCES' });
  assert.ok(formatDiskError(permErr).toLowerCase().includes('permission denied'));
});

test('60-minute simulated chunk stream (3600 chunks) keeps memory flat', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-rec-60m-'));
  try {
    const recoveryDir = path.join(root, 'recovery');
    const targetPath = path.join(root, 'hour_long.mp4');
    const writer = createStreamingRecordingWriter({ id: 'rec-60m', targetPath, recoveryDir });

    const chunk = Buffer.alloc(16 * 1024, 0x41); // 16 KB per simulated 1-sec chunk
    const heapBeforeMb = process.memoryUsage().heapUsed / (1024 * 1024);

    for (let i = 0; i < 3600; i++) {
      const res = await writer.writeChunk(chunk);
      assert.equal(res.ok, true);
    }
    await writer.close();

    const heapAfterMb = process.memoryUsage().heapUsed / (1024 * 1024);
    const heapDeltaMb = heapAfterMb - heapBeforeMb;
    const totalMb = writer.getBytesWritten() / (1024 * 1024);
    console.log(
      `[60-Min Chunk Stream] wrote ${totalMb.toFixed(1)} MB (3600 chunks) | heap delta=${heapDeltaMb.toFixed(2)} MB`
    );

    assert.equal(writer.getBytesWritten(), 3600 * 16 * 1024);
    assert.ok(heapDeltaMb < 25, `Expected flat JS heap (<25 MB growth), got ${heapDeltaMb.toFixed(2)} MB`);
    writer.cleanupMeta();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
