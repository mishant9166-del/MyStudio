import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  MediaPlaybackController,
  PAUSED_SEEK_THRESHOLD_SEC,
  PLAYING_HARD_SEEK_SEC,
  advancePlayheadFromVideo,
  choosePlayheadClockMode,
  computePlaybackSync,
  isAbortError,
  shouldClearCanvas,
  shouldEmitUiPlayhead,
  shouldMuteDuringScrub,
} from '../renderer/src/editor/playbackSync';

function createMockMediaElement(initialTimeSec = 0) {
  let paused = true;
  let pendingReject: ((err: Error) => void) | null = null;
  let pendingResolve: (() => void) | null = null;

  const el = {
    currentTime: initialTimeSec,
    playbackRate: 1,
    muted: false,
    volume: 1,
    duration: 60,
    readyState: 4,
    get paused() {
      return paused;
    },
    playCalls: 0,
    pauseCalls: 0,
    play(): Promise<void> {
      el.playCalls++;
      if (pendingReject) {
        const abort = new Error('The play() request was interrupted by a new load/play request.');
        abort.name = 'AbortError';
        pendingReject(abort);
      }
      return new Promise<void>((resolve, reject) => {
        paused = false;
        pendingResolve = resolve;
        pendingReject = reject;
      });
    },
    pause(): void {
      el.pauseCalls++;
      paused = true;
      if (pendingReject) {
        const abort = new Error('The play() request was interrupted by a call to pause(). https://goo.gl/LdLk22');
        abort.name = 'AbortError';
        const rej = pendingReject;
        pendingReject = null;
        pendingResolve = null;
        rej(abort);
      }
    },
    resolvePlay(): void {
      if (pendingResolve) {
        const res = pendingResolve;
        pendingResolve = null;
        pendingReject = null;
        res();
      }
    },
    rejectPlay(err: Error): void {
      if (pendingReject) {
        const rej = pendingReject;
        pendingResolve = null;
        pendingReject = null;
        paused = true;
        rej(err);
      }
    },
  };

  return el;
}

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
}

describe('MediaPlaybackController (play/pause race fix)', () => {
  it('defers pause() until in-flight play() settles so AbortError never occurs', async () => {
    const el = createMockMediaElement();
    const errors: string[] = [];
    const logs: Array<{ level: string; message: string }> = [];
    const ctrl = new MediaPlaybackController({
      onError: (msg) => errors.push(msg),
      onLog: (level, message) => logs.push({ level, message }),
    });

    ctrl.requestPlay(el, 'VID_test.mp4');
    // Calling requestPlay repeatedly while pending must NOT invoke el.play() again.
    ctrl.requestPlay(el, 'VID_test.mp4');
    ctrl.requestPlay(el, 'VID_test.mp4');
    assert.equal(el.playCalls, 1);

    // Calling requestPause while play() is still pending must wait instead of aborting play().
    ctrl.requestPause(el);
    assert.equal(el.pauseCalls, 0);

    el.resolvePlay();
    await flushMicrotasks();

    assert.equal(el.pauseCalls, 1);
    assert.equal(el.paused, true);
    assert.deepEqual(errors, []);
    assert.deepEqual(logs, []);
  });

  it('if play() resumes before settling after a pause request, stays playing', async () => {
    const el = createMockMediaElement();
    const errors: string[] = [];
    const ctrl = new MediaPlaybackController({
      onError: (msg) => errors.push(msg),
      onLog: () => {},
    });

    ctrl.requestPlay(el, 'VID_test.mp4');
    ctrl.requestPause(el);
    ctrl.requestPlay(el, 'VID_test.mp4'); // user hit play again before promise settled
    el.resolvePlay();
    await flushMicrotasks();

    assert.equal(el.playCalls, 1);
    assert.equal(el.pauseCalls, 0);
    assert.equal(el.paused, false);
    assert.deepEqual(errors, []);
  });

  it('ignores only errors named AbortError and still logs them', async () => {
    const el = createMockMediaElement();
    const errors: string[] = [];
    const logs: Array<{ level: string; message: string }> = [];
    const ctrl = new MediaPlaybackController({
      onError: (msg) => errors.push(msg),
      onLog: (level, message) => logs.push({ level, message }),
    });

    const abortErr = new Error('The play() request was interrupted by a call to pause().');
    abortErr.name = 'AbortError';
    ctrl.requestPlay(el, 'VID_test.mp4');
    el.rejectPlay(abortErr);
    await flushMicrotasks();

    assert.equal(isAbortError(abortErr), true);
    assert.deepEqual(errors, []);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].level, 'warn');
    assert.match(logs[0].message, /AbortError/);

    // Non-AbortError with similar text MUST still be surfaced to onError.
    const decodeErr = new Error('Failed to decode media stream');
    decodeErr.name = 'NotSupportedError';
    ctrl.requestPlay(el, 'VID_test.mp4');
    el.rejectPlay(decodeErr);
    await flushMicrotasks();

    assert.equal(isAbortError(decodeErr), false);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /Failed to decode media stream/);
    assert.equal(logs.length, 2);
    assert.equal(logs[1].level, 'error');

    // Subsequent per-frame requestPlay calls must NOT spam play()/onError/onLog after fatal error.
    const playCallsBefore = el.playCalls;
    ctrl.requestPlay(el, 'VID_test.mp4');
    ctrl.requestPlay(el, 'VID_test.mp4');
    ctrl.requestPlay(el, 'VID_test.mp4');
    assert.equal(el.playCalls, playCallsBefore);
    assert.equal(errors.length, 1);
    assert.equal(logs.length, 2);

    // Pausing explicitly resets the error state so the user can retry.
    ctrl.requestPause(el);
    ctrl.requestPlay(el, 'VID_test.mp4');
    assert.equal(el.playCalls, playCallsBefore + 1);
    el.resolvePlay();
    await flushMicrotasks();
  });
});

describe('computePlaybackSync', () => {
  it('uses 0.01s drift threshold when paused so a 50fps frame step (0.02s) always seeks', () => {
    assert.equal(PAUSED_SEEK_THRESHOLD_SEC, 0.01);

    const step50fps = computePlaybackSync({
      isPlaying: false,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 1.0,
      targetTimeSec: 1.02,
    });
    assert.equal(step50fps.shouldSeek, true);
    assert.equal(step50fps.playbackRate, 1.0);

    const tinyDrift = computePlaybackSync({
      isPlaying: false,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 1.0,
      targetTimeSec: 1.005,
    });
    assert.equal(tinyDrift.shouldSeek, false);
  });

  it('corrects playback drift >= 35ms via playbackRate with hysteresis back to 1.0 at <= 15ms', () => {
    // 40 ms behind target (above 35 ms start threshold) -> speed up gently, do NOT seek
    const behind = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.0,
      targetTimeSec: 5.04,
      currentPlaybackRate: 1.0,
    });
    assert.equal(behind.shouldSeek, false);
    assert.ok(behind.playbackRate > 1.0 && behind.playbackRate <= 1.03);

    // 40 ms ahead of target -> slow down gently, do NOT seek
    const ahead = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.04,
      targetTimeSec: 5.0,
      currentPlaybackRate: 1.0,
    });
    assert.equal(ahead.shouldSeek, false);
    assert.ok(ahead.playbackRate < 1.0 && ahead.playbackRate >= 0.97);

    // While already nudging at 1.02, 25 ms drift keeps nudging down toward <= 15 ms
    const stillNudging = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.0,
      targetTimeSec: 5.025,
      currentPlaybackRate: 1.02,
    });
    assert.equal(stillNudging.shouldSeek, false);
    assert.ok(stillNudging.playbackRate > 1.0);

    // Within 15 ms deadzone -> returns cleanly to exact 1.0 rate, no seek
    const inSync = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.0,
      targetTimeSec: 5.01,
      currentPlaybackRate: 1.02,
    });
    assert.equal(inSync.shouldSeek, false);
    assert.equal(inSync.playbackRate, 1.0);
  });

  it('uses hysteresis so 20-30ms frame jitter does not oscillate playbackRate', () => {
    // 25 ms drift (just over 1x 50fps frame) must NOT nudge playbackRate from 1.0
    const jitter = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.0,
      targetTimeSec: 5.025,
    });
    assert.equal(jitter.shouldSeek, false);
    assert.equal(jitter.playbackRate, 1.0);
  });

  it('hard-seeks on large drift (> 0.25s), clip change, or user seek', () => {
    assert.equal(PLAYING_HARD_SEEK_SEC, 0.25);

    const large = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: false,
      currentTimeSec: 5.0,
      targetTimeSec: 5.3,
    });
    assert.equal(large.shouldSeek, true);
    assert.equal(large.playbackRate, 1.0);

    const clipChange = computePlaybackSync({
      isPlaying: true,
      clipChanged: true,
      isUserSeek: false,
      currentTimeSec: 12.0,
      targetTimeSec: 4.0,
    });
    assert.equal(clipChange.shouldSeek, true);

    const userSeek = computePlaybackSync({
      isPlaying: true,
      clipChanged: false,
      isUserSeek: true,
      currentTimeSec: 5.0,
      targetTimeSec: 5.05,
    });
    assert.equal(userSeek.shouldSeek, true);
  });
});

describe('shouldClearCanvas', () => {
  it('holds the last valid frame during brief readyState dips on an active clip', () => {
    assert.equal(
      shouldClearCanvas({ hasActiveBaseClip: true, readyState: 1, hasDrawnFrameForClip: true }),
      false
    );
    assert.equal(
      shouldClearCanvas({ hasActiveBaseClip: true, readyState: 0, hasDrawnFrameForClip: false }),
      true
    );
    assert.equal(
      shouldClearCanvas({ hasActiveBaseClip: true, readyState: 3, hasDrawnFrameForClip: true }),
      true
    );
    assert.equal(
      shouldClearCanvas({ hasActiveBaseClip: false, readyState: 0, hasDrawnFrameForClip: true }),
      true
    );
  });
});

describe('advancePlayheadFromVideo & UI throttle', () => {
  it('stops at trim-out in integer microseconds and signals clip switch (same-file clips)', () => {
    const clipA = {
      id: 'clip-a',
      timelineStartUs: 0,
      sourceInUs: 2_000_000,
      sourceOutUs: 5_000_000,
    };

    const mid = advancePlayheadFromVideo({
      activeClip: clipA,
      trackOffsetUs: 0,
      assetOffsetUs: 0,
      videoCurrentTimeSec: 3.5,
      totalDurationUs: 8_000_000,
    });
    assert.equal(mid.nextPlayheadUs, 1_500_000);
    assert.equal(Number.isInteger(mid.nextPlayheadUs), true);
    assert.equal(mid.reachedClipEnd, false);
    assert.equal(mid.reachedTimelineEnd, false);

    // Video ran slightly past trim-out of clipA while next clip comes from the same file.
    const pastTrimOut = advancePlayheadFromVideo({
      activeClip: clipA,
      trackOffsetUs: 0,
      assetOffsetUs: 0,
      videoCurrentTimeSec: 5.04,
      totalDurationUs: 8_000_000,
    });
    assert.equal(pastTrimOut.nextPlayheadUs, 3_000_000);
    assert.equal(pastTrimOut.reachedClipEnd, true);
    assert.equal(pastTrimOut.reachedTimelineEnd, false);
  });

  it('throttles only UI playhead updates to ~30 Hz', () => {
    assert.equal(shouldEmitUiPlayhead(100, 100), false);
    assert.equal(shouldEmitUiPlayhead(116, 100), false);
    assert.equal(shouldEmitUiPlayhead(133, 100), true);
    assert.equal(shouldEmitUiPlayhead(105, 100, true), true);
  });

  it('waits for the video while buffering/seeking instead of advancing on wall-clock time', () => {
    // Active video clip buffering (readyState < 2): must wait
    assert.equal(
      choosePlayheadClockMode({
        hasActiveBaseVideoClip: true,
        isClipBound: true,
        videoReadyState: 1,
        videoPaused: false,
        videoSeeking: false,
      }),
      'wait'
    );

    // Active video clip seeking: must wait
    assert.equal(
      choosePlayheadClockMode({
        hasActiveBaseVideoClip: true,
        isClipBound: true,
        videoReadyState: 3,
        videoPaused: false,
        videoSeeking: true,
      }),
      'wait'
    );

    // Active video clip ready and playing: follow video currentTime
    assert.equal(
      choosePlayheadClockMode({
        hasActiveBaseVideoClip: true,
        isClipBound: true,
        videoReadyState: 3,
        videoPaused: false,
        videoSeeking: false,
      }),
      'video'
    );

    // Gap or audio-only timeline (no active base video clip): use wall-clock
    assert.equal(
      choosePlayheadClockMode({
        hasActiveBaseVideoClip: false,
        isClipBound: false,
        videoReadyState: 0,
        videoPaused: true,
        videoSeeking: false,
      }),
      'wall-clock'
    );
  });

  it('treats video.ended slightly before trim-out as reaching trim-out instead of stalling', () => {
    const clip = {
      id: 'clip-1',
      timelineStartUs: 0,
      sourceInUs: 0,
      sourceOutUs: 10_000_000,
    };

    // When video ends, Chromium also sets paused = true. Must return 'video', not 'wait'.
    assert.equal(
      choosePlayheadClockMode({
        hasActiveBaseVideoClip: true,
        isClipBound: true,
        videoReadyState: 4,
        videoPaused: true,
        videoSeeking: false,
        videoEnded: true,
      }),
      'video'
    );

    // Even though currentTime is 9.96s (40ms before 10.0s trim-out), ended = true must complete the clip.
    const res = advancePlayheadFromVideo({
      activeClip: clip,
      trackOffsetUs: 0,
      assetOffsetUs: 0,
      videoCurrentTimeSec: 9.96,
      videoEnded: true,
      totalDurationUs: 15_000_000,
    });
    assert.equal(res.nextPlayheadUs, 10_000_000);
    assert.equal(res.reachedClipEnd, true);
    assert.equal(res.reachedTimelineEnd, false);
  });

  it('mutes audio while actively scrubbing and restores cleanly on release', () => {
    assert.equal(shouldMuteDuringScrub(true), true);
    assert.equal(shouldMuteDuringScrub(false), false);
  });
});
