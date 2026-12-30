import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { getExportEncoderChain, LGPL_H264_ENCODER_CHAIN } from '../../shared/editor';
import { checkFfmpegAvailable } from '../electron/editorExportIpc';

function findRepoRoot(): string {
  const candidates = [process.cwd(), path.resolve(process.cwd(), '..')];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'desktop/scripts/setup-ffmpeg.mjs'))) return c;
  }
  throw new Error('Could not locate repository root.');
}

describe('FFmpeg fresh-clone setup, missing check & encoder fallback', () => {
  it('returns a clear actionable error message when FFmpeg binary is missing', () => {
    const missingPath = path.join(os.tmpdir(), 'mystudio-nonexistent-ffmpeg-dir', 'ffmpeg.exe');
    const res = checkFfmpegAvailable(missingPath);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.error, /setup:ffmpeg/);
      assert.match(res.error, /FFmpeg is not installed/i);
    }

    const missingCmd = checkFfmpegAvailable('mystudio-definitely-no-such-ffmpeg-binary-12345');
    assert.equal(missingCmd.ok, false);
  });

  it('passes checkFfmpegAvailable for the bundled LGPL FFmpeg binary', () => {
    const root = findRepoRoot();
    const binName = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const bundled = path.join(root, 'desktop/resources/ffmpeg/bin', binName);
    if (fs.existsSync(bundled)) {
      assert.equal(checkFfmpegAvailable(bundled).ok, true);
    }
  });

  it('falls back through allowed LGPL H.264 encoders ending in libopenh264 (never GPL libx264)', () => {
    const chain = getExportEncoderChain('h264_nvenc');
    assert.equal(chain[0], 'h264_nvenc');
    assert.equal(chain[chain.length - 1], 'libopenh264');
    assert.ok(chain.includes('h264_mf'));
    assert.ok(!chain.includes('libx264'));
    assert.deepEqual(
      [...LGPL_H264_ENCODER_CHAIN],
      ['h264_qsv', 'h264_nvenc', 'h264_amf', 'h264_mf', 'libopenh264']
    );
  });

  it('rejects a tampered/mismatched archive in setup-ffmpeg.mjs without installing anything', () => {
    const root = findRepoRoot();
    const script = path.join(root, 'desktop/scripts/setup-ffmpeg.mjs');
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-ff-bad-'));
    try {
      const fakeZip = path.join(tmpDir, 'bad.zip');
      const targetDir = path.join(tmpDir, 'ffmpeg-out');
      fs.writeFileSync(fakeZip, Buffer.from('not-a-valid-zip-checksum-test'));

      assert.throws(() => {
        execFileSync(process.execPath, [script, '--archive', fakeZip, '--dest', targetDir], {
          stdio: 'pipe',
          windowsHide: true,
        });
      });
      assert.equal(fs.existsSync(path.join(targetDir, 'bin', 'ffmpeg.exe')), false);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
