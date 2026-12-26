// Tracks presented video frame gaps across whichever video player is currently visible.
// Works both in browser/Electron (globalThis.MyStudioFreezeMonitor) and Node.js (module.exports).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MyStudioFreezeMonitor = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function createVideoFrameFreezeMonitor(options) {
    const opts = options || {};
    const maxFreezeMs = typeof opts.maxFreezeMs === 'number' ? opts.maxFreezeMs : 500;
    const onUpdate = typeof opts.onUpdate === 'function' ? opts.onUpdate : () => {};

    let running = false;
    let activePlayer = null;
    let activeHandle = null;
    let lastPresentedTs = null;
    let lastGapMs = 0;
    let maxGapMs = 0;
    let maxGapSource = null;
    let flagged = false;
    let switchCount = 0;
    let ignoredCount = 0;
    let lastFramePlayer = null;
    let unavailable = false;

    function getPlayerLabel(player) {
      if (!player) return 'none';
      return player.id || 'video';
    }

    function cancelActiveCallback() {
      if (
        activePlayer &&
        activeHandle !== null &&
        typeof activePlayer.cancelVideoFrameCallback === 'function'
      ) {
        activePlayer.cancelVideoFrameCallback(activeHandle);
      }
      activeHandle = null;
    }

    function emit() {
      onUpdate(getState());
    }

    function isPlayerEligible(player) {
      if (!running || !player || player !== activePlayer) return false;
      if (player.paused === true) return false;
      if (player.dataset && player.dataset.stageVisible === 'false') return false;
      if (player.hidden === true && (!player.dataset || player.dataset.stageVisible !== 'true')) {
        return false;
      }
      return true;
    }

    function scheduleOn(player) {
      if (!player || typeof player.requestVideoFrameCallback !== 'function') {
        unavailable = true;
        emit();
        return;
      }
      unavailable = false;
      const handle = player.requestVideoFrameCallback((now) => {
        if (!isPlayerEligible(player)) {
          ignoredCount += 1;
          return;
        }
        // Only clear handle if this callback is still the active one
        if (player === activePlayer) {
          activeHandle = null;
        }

        if (lastPresentedTs !== null) {
          const gapMs = Math.max(0, now - lastPresentedTs);
          lastGapMs = gapMs;
          const isSwitchGap = lastFramePlayer !== null && lastFramePlayer !== player;
          if (gapMs > maxGapMs) {
            maxGapMs = gapMs;
            maxGapSource = isSwitchGap
              ? `${getPlayerLabel(lastFramePlayer)} -> ${getPlayerLabel(player)}`
              : getPlayerLabel(player);
          }
          if (gapMs > maxFreezeMs) {
            flagged = true;
          }
        }

        lastPresentedTs = now;
        lastFramePlayer = player;
        emit();

        if (isPlayerEligible(player)) {
          scheduleOn(player);
        }
      });

      if (player === activePlayer) {
        activeHandle = handle;
      }
    }

    function start(player) {
      running = true;
      activePlayer = player || null;
      if (activePlayer) {
        scheduleOn(activePlayer);
      }
      emit();
    }

    function setActivePlayer(nextPlayer) {
      if (nextPlayer === activePlayer) {
        if (running && activePlayer && activeHandle === null) {
          scheduleOn(activePlayer);
        }
        return;
      }
      cancelActiveCallback();
      if (activePlayer && nextPlayer) {
        switchCount += 1;
      }
      activePlayer = nextPlayer || null;
      // Intentionally KEEP lastPresentedTs and lastFramePlayer so the gap
      // across the player switch is measured when the new player presents its first frame.
      if (running && activePlayer) {
        scheduleOn(activePlayer);
      }
      emit();
    }

    function stop() {
      running = false;
      cancelActiveCallback();
      // Reset frame anchor when user explicitly stops playback
      lastPresentedTs = null;
      lastFramePlayer = null;
      emit();
    }

    function reset() {
      cancelActiveCallback();
      lastPresentedTs = null;
      lastFramePlayer = null;
      lastGapMs = 0;
      maxGapMs = 0;
      maxGapSource = null;
      flagged = false;
      switchCount = 0;
      ignoredCount = 0;
      unavailable = false;
      emit();
    }

    function getState() {
      return {
        running,
        unavailable,
        activePlayerId: getPlayerLabel(activePlayer),
        lastGapMs,
        maxGapMs,
        maxGapSource,
        flagged,
        switchCount,
        ignoredCount,
      };
    }

    return {
      start,
      setActivePlayer,
      stop,
      reset,
      getState,
    };
  }

  return { createVideoFrameFreezeMonitor };
});
