import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultTimelineHeightPx,
  getMaxTimelineHeightPx,
  parseSavedTimelineHeight,
  resolveRenderedTimelineHeightPx,
  TIMELINE_FOUR_TRACKS_HEIGHT_PX,
  TIMELINE_MIN_HEIGHT_PX,
  TIMELINE_MIN_PREVIEW_PICTURE_PX,
  TIMELINE_PREVIEW_CHROME_PX,
  TIMELINE_TOP_BARS_PX,
} from '../../shared/editor';

describe('Stage U1 — Timeline height sizing & clamping', () => {
  it('defaults to ~36% of window height and never less than all 4 default tracks', () => {
    const h1080 = getDefaultTimelineHeightPx(1080);
    assert.equal(h1080, Math.round(1080 * 0.36)); // 389px
    assert.ok(h1080 >= TIMELINE_FOUR_TRACKS_HEIGHT_PX);

    const h768 = getDefaultTimelineHeightPx(768);
    assert.equal(h768, Math.round(768 * 0.36)); // 276px
    assert.ok(h768 >= TIMELINE_FOUR_TRACKS_HEIGHT_PX);

    // Shorter window where 36% < 4 tracks -> bumps up to 4 tracks height
    const h600 = getDefaultTimelineHeightPx(600);
    assert.ok(h600 >= TIMELINE_FOUR_TRACKS_HEIGHT_PX || h600 === getMaxTimelineHeightPx(600));
  });

  it('keeps toolbar, ruler and 2 tracks as minimum and >= 200px preview picture at maximum', () => {
    assert.ok(TIMELINE_MIN_HEIGHT_PX >= 130);
    for (const winH of [614, 768, 900, 1080]) {
      const maxH = getMaxTimelineHeightPx(winH);
      const remainingPreviewPicture =
        winH - TIMELINE_TOP_BARS_PX - TIMELINE_PREVIEW_CHROME_PX - maxH;
      assert.ok(
        remainingPreviewPicture >= TIMELINE_MIN_PREVIEW_PICTURE_PX,
        `At window height ${winH}, maxH=${maxH} leaves only ${remainingPreviewPicture}px for preview picture`
      );
    }
  });

  it('clamps saved height on smaller windows without mutating the saved value', () => {
    const saved = 520;
    // On 1080p, 520px fits
    assert.equal(resolveRenderedTimelineHeightPx(1080, saved), 520);
    // On 768px, clamped down to maxH (leaves >= 200px preview + transport)
    const maxAt768 = getMaxTimelineHeightPx(768);
    assert.equal(resolveRenderedTimelineHeightPx(768, saved), maxAt768);
    // Returning to 1080p still honors the untouched saved value 520
    assert.equal(resolveRenderedTimelineHeightPx(1080, saved), 520);
  });

  it('clamps below minimum and parses invalid saved values to null', () => {
    assert.equal(resolveRenderedTimelineHeightPx(1080, 20), TIMELINE_MIN_HEIGHT_PX);
    assert.equal(parseSavedTimelineHeight(null), null);
    assert.equal(parseSavedTimelineHeight(''), null);
    assert.equal(parseSavedTimelineHeight('abc'), null);
    assert.equal(parseSavedTimelineHeight('-50'), null);
    assert.equal(parseSavedTimelineHeight('340.6'), 341);
  });
});
