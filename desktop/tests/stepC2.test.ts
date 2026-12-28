import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  computeVisibleWaveformBars,
  sourceOffsetToTimelineUs,
  US_PER_SECOND,
} from '../../shared/editor';

describe('Step C2: Timeline audio waveform visible-only slicing', () => {
  it('returns empty array when peaks or clip dimensions are empty', () => {
    const clip = { timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 4 * US_PER_SECOND };
    assert.deepEqual(
      computeVisibleWaveformBars({
        peaks: [],
        mediaDurationUs: 4 * US_PER_SECOND,
        clip,
        clipWidthPx: 200,
        visibleStartPx: 0,
        visibleEndPx: 200,
      }),
      []
    );
    assert.deepEqual(
      computeVisibleWaveformBars({
        peaks: [10, 20, 30],
        mediaDurationUs: 4 * US_PER_SECOND,
        clip,
        clipWidthPx: 0,
        visibleStartPx: 0,
        visibleEndPx: 200,
      }),
      []
    );
  });

  it('follows trim (sourceInUs..sourceOutUs) and split accurately', () => {
    // 10-second source, 100 peaks (10/sec). Loud spike ONLY at 6.0..6.5s (indices 60..64)
    const peaks = new Array(100).fill(5);
    for (let i = 60; i < 65; i++) peaks[i] = 95;
    const mediaDur = 10 * US_PER_SECOND;

    // First half (0..5s) has NO spike
    const leftBars = computeVisibleWaveformBars({
      peaks,
      mediaDurationUs: mediaDur,
      clip: { timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 5 * US_PER_SECOND },
      clipWidthPx: 150,
      visibleStartPx: 0,
      visibleEndPx: 150,
      barStridePx: 3,
    });
    assert.ok(leftBars.every((b) => b.amp < 0.1));

    // Second half (5..10s) has the spike near 20%..30% of its width
    const rightBars = computeVisibleWaveformBars({
      peaks,
      mediaDurationUs: mediaDur,
      clip: { timelineStartUs: 5 * US_PER_SECOND, sourceInUs: 5 * US_PER_SECOND, sourceOutUs: 10 * US_PER_SECOND },
      clipWidthPx: 150,
      visibleStartPx: 0,
      visibleEndPx: 150,
      barStridePx: 3,
    });
    const peakBar = rightBars.find((b) => b.amp >= 0.9);
    assert.ok(peakBar, 'Expected spike peak in trimmed second half');
    assert.ok(peakBar!.x >= 24 && peakBar!.x <= 48, `Expected spike near x=30..45, got ${peakBar!.x}`);
  });

  it('follows clip speed (0.25x, 1x, 2x, 4x) and zoom by mapping timeline X via timelineOffsetToSourceUs', () => {
    // 8s source, spike at 4.0..4.2s (50% through source)
    const peaks = new Array(160).fill(0);
    for (let i = 80; i < 84; i++) peaks[i] = 100;
    const mediaDur = 8 * US_PER_SECOND;

    for (const speedBp of [2500, 10000, 20000, 40000]) {
      const clip = { timelineStartUs: 0, sourceInUs: 0, sourceOutUs: mediaDur, speedBp };
      const durSec = sourceOffsetToTimelineUs(clip, mediaDur) / US_PER_SECOND;
      const pxPerSec = 30; // zoom level
      const clipWidthPx = Math.round(durSec * pxPerSec);
      const bars = computeVisibleWaveformBars({
        peaks,
        mediaDurationUs: mediaDur,
        clip,
        clipWidthPx,
        visibleStartPx: 0,
        visibleEndPx: clipWidthPx,
        barStridePx: 3,
      });
      const spike = bars.find((b) => b.amp >= 0.95);
      assert.ok(spike, `Missing spike at speedBp=${speedBp}`);
      // Regardless of speed, the 50% source spike sits right at ~50% of the resized clipWidthPx (bar center)
      const ratio = (spike!.x + 1.5) / clipWidthPx;
      assert.ok(ratio >= 0.45 && ratio <= 0.55, `Speed ${speedBp}: spike ratio ${ratio.toFixed(3)} not near 0.5`);
    }
  });

  it('draws ONLY the visible viewport slice on a 30-minute clip', () => {
    const peaks = new Array(36_000).fill(40); // 30 min @ 20 peaks/sec
    const clip = { timelineStartUs: 0, sourceInUs: 0, sourceOutUs: 1800 * US_PER_SECOND };
    const clipWidthPx = 200_000;
    const bars = computeVisibleWaveformBars({
      peaks,
      mediaDurationUs: 1800 * US_PER_SECOND,
      clip,
      clipWidthPx,
      visibleStartPx: 50_000,
      visibleEndPx: 50_900,
      barStridePx: 3,
    });
    assert.ok(bars.length > 0 && bars.length <= 302, `Expected ~300 visible bars, got ${bars.length}`);
    // Snaps start to barStridePx (3 px) grid so bars never jitter horizontally while scrolling
    assert.ok(bars[0].x >= 50_000 - 3 && bars[bars.length - 1].x < 50_900);
  });
});
