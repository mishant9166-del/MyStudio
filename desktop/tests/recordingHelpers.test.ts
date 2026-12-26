import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRecordingFilePath,
  computeNextRecordingNumber,
  parseResolutionString,
} from '../renderer/src/utils/recordingHelpers';

test('computeNextRecordingNumber increments past highest matching numbered file', () => {
  assert.equal(computeNextRecordingNumber([], 'My Recording'), 1);
  assert.equal(
    computeNextRecordingNumber(
      ['My Recording 1.mp4', 'my recording 4.mkv', 'My Recording notes.mp4', 'Other 99.mp4'],
      'My Recording'
    ),
    5
  );
});

test('buildRecordingFilePath handles Windows and POSIX separators without double slashes', () => {
  assert.equal(
    buildRecordingFilePath('C:\\Videos\\MyStudio\\', 'My Recording', 2, 'MP4'),
    'C:\\Videos\\MyStudio\\My Recording 2.mp4'
  );
  assert.equal(
    buildRecordingFilePath('/Users/demo/Movies/', 'Take', 3, '.mkv'),
    '/Users/demo/Movies/Take 3.mkv'
  );
});

test('parseResolutionString parses valid dimensions and falls back to 1920x1080', () => {
  assert.deepEqual(parseResolutionString('1280x720'), { width: 1280, height: 720 });
  assert.deepEqual(parseResolutionString('invalid'), { width: 1920, height: 1080 });
  assert.deepEqual(parseResolutionString('0x-50'), { width: 1920, height: 1080 });
});
