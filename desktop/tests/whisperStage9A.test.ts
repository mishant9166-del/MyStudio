import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import {
  WHISPER_BINARY_CONFIG,
  WHISPER_LICENSE,
  WHISPER_MODEL_CONFIG,
} from '../electron/whisperConfig';
import {
  buildExtractAudioForWhisperArgs,
  buildWhisperCliArgs,
  computeFileSha256,
  downloadFileWithChecksum,
  formatWhisperProcessError,
  isHttpsUrl,
  parseWhisperJsonOutput,
  VC_REDIST_X64_URL,
  verifyExtractedBinaries,
  verifyFileSha256,
  writeExtractedBinaryManifest,
} from '../electron/whisperHelpers';

function getBundledFfmpegPath(): string {
  const candidates = [
    path.resolve(__dirname, `../../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(__dirname, `../../../resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
    path.resolve(process.cwd(), `desktop/resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Batch 9 Stage 9A: Whisper config & license pins', () => {
  it('pins official MIT whisper.cpp binary and ggml-small model over HTTPS with SHA-256 checksums', () => {
    assert.equal(WHISPER_LICENSE, 'MIT');
    assert.equal(WHISPER_BINARY_CONFIG.releaseTag, 'b5907');
    assert.equal(isHttpsUrl(WHISPER_BINARY_CONFIG.url), true);
    assert.match(WHISPER_BINARY_CONFIG.sha256, /^[0-9a-f]{64}$/);
    assert.ok(WHISPER_BINARY_CONFIG.sizeBytes > 1_000_000);

    assert.equal(WHISPER_MODEL_CONFIG.name, 'ggml-small');
    assert.equal(WHISPER_MODEL_CONFIG.fileName, 'ggml-small.bin');
    assert.match(WHISPER_MODEL_CONFIG.revision, /^[0-9a-f]{40}$/);
    assert.equal(isHttpsUrl(WHISPER_MODEL_CONFIG.url), true);
    assert.match(WHISPER_MODEL_CONFIG.sha256, /^[0-9a-f]{64}$/);
    assert.ok(WHISPER_MODEL_CONFIG.sizeBytes > 100_000_000);
  });

  it('rejects non-HTTPS download URLs immediately', async () => {
    assert.equal(isHttpsUrl('http://example.com/file.bin'), false);
    assert.equal(isHttpsUrl('file:///C:/temp/file.bin'), false);
    assert.equal(isHttpsUrl('https://github.com/ggml-org/whisper.cpp'), true);

    const dir = makeTempDir('mystudio-whisper-http-');
    try {
      const dest = path.join(dir, 'file.bin');
      const res = await downloadFileWithChecksum({
        url: 'http://example.com/file.bin',
        destPath: dest,
        expectedSha256: '0'.repeat(64),
      });
      assert.equal(res.ok, false);
      assert.match(res.error || '', /HTTPS/i);
      assert.equal(fs.existsSync(dest), false);
      assert.equal(fs.existsSync(`${dest}.part`), false);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Batch 9 Stage 9A: Checksum & extracted binary manifest verification', () => {
  it('passes valid SHA-256 and rejects mismatched or missing files', async () => {
    const dir = makeTempDir('mystudio-whisper-sha-');
    try {
      const filePath = path.join(dir, 'sample.bin');
      const content = Buffer.from('mystudio-whisper-checksum-test', 'utf8');
      fs.writeFileSync(filePath, content);
      const expected = crypto.createHash('sha256').update(content).digest('hex');

      assert.equal(await computeFileSha256(filePath), expected);
      const ok = await verifyFileSha256(filePath, expected);
      assert.equal(ok.ok, true);

      const bad = await verifyFileSha256(filePath, 'a'.repeat(64));
      assert.equal(bad.ok, false);
      assert.match(bad.error || '', /mismatch/i);

      const missing = await verifyFileSha256(path.join(dir, 'missing.bin'), expected);
      assert.equal(missing.ok, false);
      assert.match(missing.error || '', /not found/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('writes and verifies extracted .exe/.dll manifest, and fails if a DLL is tampered with', async () => {
    const dir = makeTempDir('mystudio-whisper-bin-');
    try {
      const binDir = path.join(dir, 'bin');
      const manifestPath = path.join(dir, 'bin-manifest.json');
      const fakeZipSha = 'b'.repeat(64);
      fs.mkdirSync(binDir, { recursive: true });
      fs.writeFileSync(path.join(binDir, 'whisper-cli.exe'), Buffer.from('MZ-FAKE-EXE'));
      fs.writeFileSync(path.join(binDir, 'ggml.dll'), Buffer.from('MZ-FAKE-DLL-ORIGINAL'));

      const manifest = await writeExtractedBinaryManifest(binDir, manifestPath, 'b5907', fakeZipSha);
      assert.ok(manifest.files['whisper-cli.exe']);
      assert.ok(manifest.files['ggml.dll']);

      const ok = await verifyExtractedBinaries(binDir, manifestPath, fakeZipSha);
      assert.equal(ok.ok, true);
      assert.ok(ok.exePath?.endsWith('whisper-cli.exe'));

      // Tamper with a DLL after extraction
      fs.writeFileSync(path.join(binDir, 'ggml.dll'), Buffer.from('MZ-TAMPERED-DLL'));
      const tampered = await verifyExtractedBinaries(binDir, manifestPath, fakeZipSha);
      assert.equal(tampered.ok, false);
      assert.match(tampered.error || '', /ggml\.dll/i);

      // Mismatched zip pin
      const wrongPin = await verifyExtractedBinaries(binDir, manifestPath, 'c'.repeat(64));
      assert.equal(wrongPin.ok, false);
      assert.match(wrongPin.error || '', /pinned checksum/i);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Batch 9 Stage 9A: Whisper CLI args & UTF-8 / Hindi / Hinglish parsing', () => {
  it('returns a clear message with Microsoft official download link on missing VC++ DLL (0xC0000135)', () => {
    const unsignedMsg = formatWhisperProcessError(3221225781, '');
    assert.ok(unsignedMsg.includes('Visual C++'));
    assert.ok(unsignedMsg.includes('0xC0000135'));
    assert.ok(unsignedMsg.includes(VC_REDIST_X64_URL));

    const signedMsg = formatWhisperProcessError(-1073741515, '');
    assert.equal(signedMsg, unsignedMsg);

    const otherMsg = formatWhisperProcessError(1, 'invalid audio format');
    assert.equal(otherMsg, 'whisper.cpp failed: invalid audio format');
  });

  it('builds whisper-cli args using -ojf and exact language setting', () => {
    const args = buildWhisperCliArgs({
      modelPath: 'C:\\models\\ggml-small.bin',
      wavPath: 'C:\\tmp\\audio.wav',
      outBasePath: 'C:\\tmp\\transcript',
      language: 'hi',
    });
    assert.deepEqual(args, [
      '-m',
      'C:\\models\\ggml-small.bin',
      '-f',
      'C:\\tmp\\audio.wav',
      '-l',
      'hi',
      '-ojf',
      '-of',
      'C:\\tmp\\transcript',
    ]);
  });

  it('parses English words into exact integer microsecond source-relative timestamps', () => {
    const json = JSON.stringify({
      transcription: [
        {
          offsets: { from: 0, to: 1200 },
          text: ' Hello world',
          tokens: [
            { text: '[_BEG_]', offsets: { from: 0, to: 0 } },
            { text: ' Hel', offsets: { from: 100, to: 300 } },
            { text: 'lo', offsets: { from: 300, to: 520 } },
            { text: ' world', offsets: { from: 540, to: 1180 } },
          ],
        },
      ],
    });
    const words = parseWhisperJsonOutput(json, 'media-1');
    assert.equal(words.length, 2);
    assert.equal(words[0].text, 'Hello');
    assert.equal(words[0].mediaId, 'media-1');
    assert.equal(words[0].sourceStartUs, 100_000);
    assert.equal(words[0].sourceEndUs, 520_000);
    assert.equal(Number.isInteger(words[0].sourceStartUs), true);
    assert.equal(Number.isInteger(words[0].sourceEndUs), true);
    assert.equal(words[1].text, 'world');
    assert.equal(words[1].sourceStartUs, 540_000);
    assert.equal(words[1].sourceEndUs, 1_180_000);
  });

  it('joins Hindi Devanagari sub-word tokens without breaking matras or producing U+FFFD', () => {
    const json = JSON.stringify({
      transcription: [
        {
          offsets: { from: 0, to: 2000 },
          text: ' नमस्ते दुनिया, कैसे हो?',
          tokens: [
            { text: ' नम', offsets: { from: 0, to: 200 } },
            { text: 'स्ते', offsets: { from: 200, to: 450 } },
            { text: ' दु', offsets: { from: 500, to: 700 } },
            { text: 'नि', offsets: { from: 700, to: 850 } },
            { text: 'या,', offsets: { from: 850, to: 1050 } },
            { text: ' कै', offsets: { from: 1100, to: 1300 } },
            { text: 'से', offsets: { from: 1300, to: 1500 } },
            { text: ' हो?', offsets: { from: 1520, to: 1850 } },
          ],
        },
      ],
    });
    const words = parseWhisperJsonOutput(json, 'media-hi');
    assert.deepEqual(
      words.map((w) => w.text),
      ['नमस्ते', 'दुनिया,', 'कैसे', 'हो?']
    );
    for (const w of words) {
      assert.equal(w.text.includes('\uFFFD'), false);
      assert.equal(Number.isInteger(w.sourceStartUs), true);
      assert.equal(Number.isInteger(w.sourceEndUs), true);
      assert.ok(w.sourceEndUs > w.sourceStartUs);
    }
    assert.equal(words.map((w) => w.text).join(' '), 'नमस्ते दुनिया, कैसे हो?');
  });

  it('joins mixed Hinglish tokens cleanly with exact source-relative times', () => {
    const json = JSON.stringify({
      transcription: [
        {
          offsets: { from: 500, to: 2400 },
          text: ' Aaj hum MyStudio test kar रहे हैं',
          tokens: [
            { text: ' Aaj', offsets: { from: 500, to: 700 } },
            { text: ' hum', offsets: { from: 720, to: 900 } },
            { text: ' My', offsets: { from: 920, to: 1100 } },
            { text: 'Studio', offsets: { from: 1100, to: 1400 } },
            { text: ' test', offsets: { from: 1420, to: 1650 } },
            { text: ' kar', offsets: { from: 1670, to: 1850 } },
            { text: ' र', offsets: { from: 1870, to: 2000 } },
            { text: 'हे', offsets: { from: 2000, to: 2150 } },
            { text: ' हैं', offsets: { from: 2160, to: 2400 } },
          ],
        },
      ],
    });
    const words = parseWhisperJsonOutput(json, 'media-mix');
    assert.deepEqual(
      words.map((w) => w.text),
      ['Aaj', 'hum', 'MyStudio', 'test', 'kar', 'रहे', 'हैं']
    );
    assert.equal(words[2].sourceStartUs, 920_000);
    assert.equal(words[2].sourceEndUs, 1_400_000);
    assert.equal(words[5].text, 'रहे');
    assert.equal(words[6].text, 'हैं');
  });
});

describe('Batch 9 Stage 9A: FFmpeg 16 kHz mono WAV extraction', () => {
  it('extracts a 16 kHz mono pcm_s16le WAV without modifying the source file', () => {
    const ffmpegPath = getBundledFfmpegPath();
    assert.ok(ffmpegPath, 'Bundled FFmpeg binary must exist for audio extraction test');

    const dir = makeTempDir('mystudio-whisper-ff-');
    try {
      const srcPath = path.join(dir, 'source.wav');
      const outPath = path.join(dir, 'extracted.wav');

      // Generate a 1-second 48 kHz stereo sine source file
      execFileSync(ffmpegPath, [
        '-y',
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:duration=1:sample_rate=48000',
        '-ac',
        '2',
        '-c:a',
        'pcm_s16le',
        srcPath,
      ]);
      const srcStatBefore = fs.statSync(srcPath);
      const args = buildExtractAudioForWhisperArgs(srcPath, outPath);
      execFileSync(ffmpegPath, args);

      assert.equal(fs.existsSync(outPath), true);
      const outBuf = fs.readFileSync(outPath);
      assert.equal(outBuf.subarray(0, 4).toString('ascii'), 'RIFF');
      const channels = outBuf.readUInt16LE(22);
      const sampleRate = outBuf.readUInt32LE(24);
      const bitsPerSample = outBuf.readUInt16LE(34);
      assert.equal(channels, 1);
      assert.equal(sampleRate, 16000);
      assert.equal(bitsPerSample, 16);

      const srcStatAfter = fs.statSync(srcPath);
      assert.equal(srcStatAfter.size, srcStatBefore.size);
      assert.equal(srcStatAfter.mtimeMs, srcStatBefore.mtimeMs);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
    assert.equal(fs.existsSync(dir), false);
  });
});
