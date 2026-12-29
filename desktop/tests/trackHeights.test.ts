import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTrackHeightPx,
  computeFilmstripTileWidthPx,
  computeWaveformHeightPx,
  DEFAULT_TRACK_HEIGHT_PX,
  findTrackIndexAtY,
  getTrackHeightPx,
  MAX_TRACK_HEIGHT_PX,
  MIN_TRACK_HEIGHT_PX,
  parseSavedTrackHeights,
} from '../../shared/editor';

describe('Adjustable track heights', () => {
  it('enforces unclipped minimum (36px), maximum (120px), and safe default', () => {
    assert.ok(MIN_TRACK_HEIGHT_PX >= 36);
    assert.equal(clampTrackHeightPx(10), MIN_TRACK_HEIGHT_PX);
    assert.equal(clampTrackHeightPx(250), MAX_TRACK_HEIGHT_PX);
    assert.equal(clampTrackHeightPx(72.6), 73);
    assert.equal(clampTrackHeightPx(Number.NaN), DEFAULT_TRACK_HEIGHT_PX);
    assert.equal(getTrackHeightPx(undefined, 'track-v1'), DEFAULT_TRACK_HEIGHT_PX);
    assert.equal(getTrackHeightPx({ 'track-v1': 84 }, 'track-v1'), 84);
  });

  it('parses and clamps persisted JSON safely', () => {
    assert.deepEqual(parseSavedTrackHeights(null), {});
    assert.deepEqual(parseSavedTrackHeights('not-json'), {});
    assert.deepEqual(parseSavedTrackHeights('[]'), {});
    assert.deepEqual(
      parseSavedTrackHeights(JSON.stringify({ 'track-v1': 12, 'track-a1': 90, 'track-a2': 400, bad: 'x' })),
      { 'track-v1': MIN_TRACK_HEIGHT_PX, 'track-a1': 90, 'track-a2': MAX_TRACK_HEIGHT_PX }
    );
  });

  it('scales filmstrip tile width proportionally (~16:9) and waveform height on tall tracks', () => {
    const tile36 = computeFilmstripTileWidthPx(36);
    const tile100 = computeFilmstripTileWidthPx(100);
    assert.ok(tile100 > tile36, `Expected taller track tile width (${tile100}) > default (${tile36})`);
    const ratio100 = tile100 / (100 - 8);
    assert.ok(ratio100 >= 1.6 && ratio100 <= 1.95, `Expected ~16:9 aspect ratio, got ${ratio100.toFixed(2)}`);

    assert.ok(computeWaveformHeightPx(100) > computeWaveformHeightPx(36));
    assert.ok(computeWaveformHeightPx(36) >= 20);
  });

  it('maps vertical coordinates accurately across mixed custom track heights', () => {
    const tracks = [{ id: 'v2' }, { id: 'v1' }, { id: 'a1' }, { id: 'a2' }];
    const heights = { v2: 40, v1: 100, a1: 60, a2: 36 };
    assert.equal(findTrackIndexAtY(-5, tracks, heights), -1);
    assert.equal(findTrackIndexAtY(0, tracks, heights), 0);
    assert.equal(findTrackIndexAtY(39, tracks, heights), 0);
    assert.equal(findTrackIndexAtY(40, tracks, heights), 1);
    assert.equal(findTrackIndexAtY(139, tracks, heights), 1);
    assert.equal(findTrackIndexAtY(140, tracks, heights), 2);
    assert.equal(findTrackIndexAtY(199, tracks, heights), 2);
    assert.equal(findTrackIndexAtY(200, tracks, heights), 3);
    assert.equal(findTrackIndexAtY(236, tracks, heights), -1);
  });
});
