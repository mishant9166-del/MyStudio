import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyMediaFile,
  computeWaveformPeaks,
  getFileBaseName,
  getFileExtension,
  parseFfmpegMediaInfo,
} from '../../shared/editor';

test('classifyMediaFile identifies supported video, audio, image, and rejects unsupported files', () => {
  assert.equal(classifyMediaFile('C:\\Videos\\cam1.MP4'), 'video');
  assert.equal(classifyMediaFile('/tmp/take.webm'), 'video');
  assert.equal(classifyMediaFile('D:\\Audio\\voiceover.wav'), 'audio');
  assert.equal(classifyMediaFile('track.mp3'), 'audio');
  assert.equal(classifyMediaFile('thumb.PNG'), 'image');
  assert.equal(classifyMediaFile('photo.jpeg'), 'image');
  assert.equal(classifyMediaFile('notes.txt'), null);
  assert.equal(classifyMediaFile('noext'), null);
  assert.equal(getFileExtension('C:\\dir\\clip.final.mkv'), '.mkv');
  assert.equal(getFileBaseName('C:\\dir\\clip.final.mkv'), 'clip.final.mkv');
});

test('parseFfmpegMediaInfo extracts exact integer microsecond duration, size, fps, and audio flag', () => {
  const sampleStderr = `
    Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'demo.mp4':
      Duration: 00:02:14.50, start: 0.000000, bitrate: 3200 kb/s
      Stream #0:0(und): Video: h264 (High), yuv420p, 1920x1080 [SAR 1:1 DAR 16:9], 29.97 fps
      Stream #0:1(und): Audio: aac (LC), 48000 Hz, stereo
  `;
  const info = parseFfmpegMediaInfo(sampleStderr);
  assert.equal(info.durationUs, 134_500_000);
  assert.equal(info.width, 1920);
  assert.equal(info.height, 1080);
  assert.deepEqual(info.fps, { num: 30000, den: 1001 });
  assert.equal(info.hasAudio, true);
});

test('computeWaveformPeaks downsamples PCM samples into 0..100 integer peaks', () => {
  const empty = computeWaveformPeaks(new Int16Array(0), 8);
  assert.deepEqual(empty, [0, 0, 0, 0, 0, 0, 0, 0]);

  const pcm = new Int16Array([0, 16384, -32768, 8192]);
  const peaks = computeWaveformPeaks(pcm, 2);
  assert.equal(peaks.length, 2);
  assert.equal(peaks[0], 50);
  assert.equal(peaks[1], 100);
});
