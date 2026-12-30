import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import {
  buildRtmpFfmpegArgs,
  redactStreamKey,
} from '../electron/streamingHelpers';

const FFMPEG_BIN = path.resolve(process.cwd(), `resources/ffmpeg/bin/${process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'}`);

test('redactStreamKey removes raw, URL-encoded, and RTMP path stream keys from text', () => {
  const secret = 'live_998877_SuperSecret+Key';
  const sample = `Failed connecting to rtmp://a.rtmp.youtube.com/live2/${secret} (encoded=${encodeURIComponent(secret)})`;
  const redacted = redactStreamKey(sample, secret);
  assert.equal(redacted.includes(secret), false);
  assert.equal(redacted.includes(encodeURIComponent(secret)), false);
  assert.ok(redacted.includes('***REDACTED***'));
});

test('buildRtmpFfmpegArgs enforces CFR, 2-second keyframe interval, controlled bitrate, and FLV output', () => {
  const args = buildRtmpFfmpegArgs({
    codec: 'h264_mf',
    fps: 30,
    videoBitrateKbps: 4000,
    audioBitrateKbps: 128,
    rtmpUrl: 'rtmp://127.0.0.1:1935/live/mykey',
  });
  assert.ok(args.includes('-fps_mode') && args[args.indexOf('-fps_mode') + 1] === 'cfr');
  assert.ok(args.includes('-g') && args[args.indexOf('-g') + 1] === '60');
  assert.ok(args.includes('-keyint_min') && args[args.indexOf('-keyint_min') + 1] === '60');
  assert.ok(args.includes('-b:v') && args[args.indexOf('-b:v') + 1] === '4000k');
  assert.ok(args.includes('-maxrate') && args[args.indexOf('-maxrate') + 1] === '4000k');
  assert.ok(args.includes('-bufsize') && args[args.indexOf('-bufsize') + 1] === '8000k');
  assert.ok(args.includes('-f') && args[args.indexOf('-f') + 1] === 'flv');
});

test('local RTMP receiver test: forced disconnect is detected and stream key never leaks in logs', { skip: !fs.existsSync(FFMPEG_BIN) }, async () => {
  const secretKey = 'test_secret_stream_key_XYZ123';
  let bytesReceived = 0;

  // Minimal local TCP server implementing initial RTMP C0/C1 -> S0/S1/S2 handshake then forcibly disconnecting
  const server = net.createServer((socket) => {
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      bytesReceived += chunk.length;
      if (bytesReceived >= 1537 && !socket.destroyed) {
        // Send S0 (0x03) + S1 (1536 bytes) + S2 (1536 bytes) to complete RTMP handshake
        const s0s1s2 = Buffer.alloc(1 + 1536 + 1536, 0);
        s0s1s2[0] = 0x03;
        socket.write(s0s1s2);
        // Forcibly drop connection right after handshake to simulate network drop
        setTimeout(() => socket.destroy(), 250);
      }
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address() as net.AddressInfo;
  const rtmpUrl = `rtmp://127.0.0.1:${address.port}/live/${secretKey}`;

  let capturedStderr = '';
  try {
    const exitCode = await new Promise<number | null>((resolve) => {
      const child = spawn(
        FFMPEG_BIN,
        [
          '-hide_banner',
          '-nostats',
          '-re',
          '-f',
          'lavfi',
          '-i',
          'testsrc=duration=5:size=320x180:rate=30',
          '-f',
          'lavfi',
          '-i',
          'sine=frequency=440:duration=5',
          '-c:v',
          (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libopenh264'),
          '-pix_fmt',
          'yuv420p',
          '-g',
          '60',
          '-b:v',
          '800k',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-f',
          'flv',
          rtmpUrl,
        ],
        { windowsHide: true }
      );
      child.stderr?.on('data', (d: Buffer) => {
        capturedStderr += redactStreamKey(d.toString('utf8'), secretKey);
      });
      child.on('close', resolve);
      setTimeout(() => { try { child.kill('SIGTERM'); } catch {} }, 6000);
    });

    assert.ok(bytesReceived > 0, `Expected RTMP receiver to receive bytes, got ${bytesReceived}`);
    assert.notEqual(exitCode, 0, 'Expected non-zero exit code after forced disconnect');
    assert.equal(capturedStderr.includes(secretKey), false, 'Stream key MUST NEVER appear in redacted logs');
  } finally {
    server.close();
  }
});
