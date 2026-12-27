import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createFileLogger, formatLogLine, serializeLogDetail } from '../electron/logger';

test('serializeLogDetail formats Error objects with name, message, and stack', () => {
  const err = new Error('Disk full');
  const serialized = serializeLogDetail(err);
  assert.ok(serialized.includes('"message":"Disk full"'));
  assert.ok(serialized.includes('"name":"Error"'));
});

test('formatLogLine produces single-line structured log output', () => {
  const line = formatLogLine('2026-12-26T10:00:00.000Z', 'ERROR', 'recorder\nmain', 'Write failed\nhere', { code: 'ENOSPC' });
  assert.equal(line.endsWith('\n'), true);
  assert.equal(line.trimEnd().includes('\n'), false);
  assert.ok(line.startsWith('[2026-12-26T10:00:00.000Z] [ERROR] [recorder main] Write failed here -- {"code":"ENOSPC"}'));
});

test('createFileLogger creates directory, writes entries, and rotates when exceeding maxBytes', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-logger-test-'));
  try {
    const logDir = path.join(tempRoot, 'logs');
    const logger = createFileLogger(logDir, {
      fileName: 'test.log',
      maxBytes: 120,
      now: () => new Date('2026-12-26T10:00:00.000Z'),
    });

    const first = logger.info('app', 'First entry ' + 'A'.repeat(60));
    assert.equal(first.ok, true);
    assert.equal(fs.existsSync(logger.logFilePath), true);

    const second = logger.error('app', 'Second entry ' + 'B'.repeat(60));
    assert.equal(second.ok, true);
    assert.equal(fs.existsSync(`${logger.logFilePath}.1`), true);

    const currentContent = fs.readFileSync(logger.logFilePath, 'utf8');
    const backupContent = fs.readFileSync(`${logger.logFilePath}.1`, 'utf8');
    assert.ok(currentContent.includes('Second entry'));
    assert.ok(backupContent.includes('First entry'));
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('createFileLogger returns ok=false with error message when path is invalid', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-logger-err-'));
  try {
    const blockerFile = path.join(tempRoot, 'not-a-dir');
    fs.writeFileSync(blockerFile, 'blocker', 'utf8');
    const logger = createFileLogger(blockerFile, { fileName: 'test.log' });

    const res = logger.error('app', 'Should not crash');
    assert.equal(res.ok, false);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
