import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampSegmentOnLeave,
  hmsSegmentsToMs,
  msToHmsSegments,
  parsePastedTimeToMs,
  pushDigitFromRight,
  stepSegmentValue,
} from '../renderer/src/components/time/timeInputUtils.js';

test('TimeInputUtils: typing fills from right and advances after 2 digits', () => {
  const first = pushDigitFromRight('00', '5', 0);
  assert.equal(first.nextText, '05');
  assert.equal(first.nextValue, 5);
  assert.equal(first.shouldAdvance, false);

  const second = pushDigitFromRight(first.nextText, '0', first.nextTypedCount);
  assert.equal(second.nextText, '50');
  assert.equal(second.nextValue, 50);
  assert.equal(second.shouldAdvance, true);
});

test('TimeInputUtils: stepSegmentValue wraps 59->00 for mm/ss and 99->00 for hh', () => {
  assert.equal(stepSegmentValue('mm', 59, 1), 0);
  assert.equal(stepSegmentValue('mm', 0, -1), 59);
  assert.equal(stepSegmentValue('ss', 59, 1), 0);
  assert.equal(stepSegmentValue('hh', 99, 1), 0);
  assert.equal(stepSegmentValue('hh', 0, -1), 99);
});

test('TimeInputUtils: clampSegmentOnLeave clamps mm/ss > 59 to 59', () => {
  assert.equal(clampSegmentOnLeave('mm', 75), 59);
  assert.equal(clampSegmentOnLeave('ss', 99), 59);
  assert.equal(clampSegmentOnLeave('hh', 99), 99);
});

test('TimeInputUtils: parsePastedTimeToMs handles 5:00 and 1:30:00', () => {
  assert.equal(parsePastedTimeToMs('5:00'), 5 * 60 * 1000);
  assert.equal(parsePastedTimeToMs('1:30:00'), (1 * 3600 + 30 * 60) * 1000);
  assert.deepEqual(msToHmsSegments(hmsSegmentsToMs({ hh: 1, mm: 30, ss: 0 })), { hh: 1, mm: 30, ss: 0 });
});
