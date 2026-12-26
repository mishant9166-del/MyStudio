const test = require('node:test');
const assert = require('node:assert/strict');
const { createVideoFrameFreezeMonitor } = require('./freezeMonitor');

function makeMockPlayer(id) {
  let nextHandle = 1;
  const callbacks = new Map();
  return {
    id,
    paused: false,
    hidden: false,
    dataset: { stageVisible: 'true' },
    requestVideoFrameCallback(cb) {
      const h = nextHandle++;
      callbacks.set(h, cb);
      return h;
    },
    cancelVideoFrameCallback(h) {
      callbacks.delete(h);
    },
    presentFrame(ts) {
      const entries = Array.from(callbacks.entries());
      callbacks.clear();
      for (const [, cb] of entries) cb(ts);
    },
    pendingCount() {
      return callbacks.size;
    },
  };
}

test('flags a >500 ms freeze on Player A', () => {
  const vidA = makeMockPlayer('vidA');
  const monitor = createVideoFrameFreezeMonitor({ maxFreezeMs: 500 });
  monitor.start(vidA);

  vidA.presentFrame(1000);
  vidA.presentFrame(1033);
  assert.equal(monitor.getState().flagged, false);

  // Force 600 ms freeze on vidA
  vidA.presentFrame(1633);
  const state = monitor.getState();
  assert.equal(state.flagged, true);
  assert.equal(state.maxGapMs, 600);
  assert.equal(state.maxGapSource, 'vidA');
});

test('flags a >500 ms freeze on Player B after switching from Player A', () => {
  const vidA = makeMockPlayer('vidA');
  const vidB = makeMockPlayer('vidB');
  const monitor = createVideoFrameFreezeMonitor({ maxFreezeMs: 500 });
  monitor.start(vidA);

  vidA.presentFrame(1000);
  monitor.setActivePlayer(vidB);
  // Smooth switch (35 ms)
  vidB.presentFrame(1035);
  assert.equal(monitor.getState().flagged, false);
  assert.equal(monitor.getState().switchCount, 1);

  // Force 620 ms freeze on vidB
  vidB.presentFrame(1655);
  const state = monitor.getState();
  assert.equal(state.flagged, true);
  assert.equal(state.maxGapMs, 620);
  assert.equal(state.maxGapSource, 'vidB');
});

test('flags a >500 ms freeze across the Player A -> Player B switch gap', () => {
  const vidA = makeMockPlayer('vidA');
  const vidB = makeMockPlayer('vidB');
  const monitor = createVideoFrameFreezeMonitor({ maxFreezeMs: 500 });
  monitor.start(vidA);

  vidA.presentFrame(2000);
  // Switch to vidB, whose first frame arrives 580 ms after vidA's last frame
  monitor.setActivePlayer(vidB);
  assert.equal(vidA.pendingCount(), 0); // old callback cancelled
  vidB.presentFrame(2580);

  const state = monitor.getState();
  assert.equal(state.flagged, true);
  assert.equal(state.maxGapMs, 580);
  assert.equal(state.maxGapSource, 'vidA -> vidB');
});

test('ignores paused or hidden players even if their callbacks fire late', () => {
  const vidA = makeMockPlayer('vidA');
  const vidB = makeMockPlayer('vidB');
  const monitor = createVideoFrameFreezeMonitor({ maxFreezeMs: 500 });
  monitor.start(vidA);
  vidA.presentFrame(1000);

  // Pause vidA before a late frame arrives
  vidA.paused = true;
  vidA.presentFrame(2500);
  assert.equal(monitor.getState().flagged, false);
  assert.equal(monitor.getState().ignoredCount, 1);

  // Resume on vidA, switch to hidden vidB
  vidA.paused = false;
  vidB.dataset.stageVisible = 'false';
  monitor.setActivePlayer(vidB);
  vidB.presentFrame(3500);
  assert.equal(monitor.getState().flagged, false);
  assert.equal(monitor.getState().ignoredCount, 2);
});
