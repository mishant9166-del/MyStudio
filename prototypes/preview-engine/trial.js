// Batch 2 Extended Preview Engine Trial — Option A (Dual HTML5 <video> + <canvas>)
// Uses integer microseconds as the single consistent timeline unit.
const US_PER_SEC = 1_000_000;

// Pass / Fail Limits (stated before testing)
const LIMITS = {
  maxDriftMs: 40,          // <= +/- 40 ms overlay audio/video drift at 1, 10, 30 min
  maxAvgCutErrorFrames: 1, // <= 1.0 frame average cut error across 50 cuts
  maxMaxCutErrorFrames: 2, // <= 2.0 frames worst-case cut error
  maxAvgCutLatencyMs: 50,  // <= 50 ms average switch/seek latency per cut
  maxMaxCutLatencyMs: 100, // <= 100 ms maximum switch/seek latency per cut
  maxDroppedFramePct: 1,   // < 1% dropped frames
  maxFreezeMs: 500,        // no playback freeze over 0.5 s (500 ms)
  maxAvgSeekMs: 250,       // <= 250 ms average seek across 10 positions
  maxHeapMb: 500,          // <= 500 MB JS heap
  minFps30: 28,            // >= 28 fps for 30 fps source
  minFps60: 55,            // >= 55 fps for 60 fps source
};

const APP_RECORDED_FORMATS = [
  {
    stage: 'Live Capture (MediaRecorder)',
    format: 'video/x-matroska;codecs=avc1',
    where: 'PreviewArea.tsx:833 (1st choice)',
  },
  {
    stage: 'Live Capture (MediaRecorder)',
    format: 'video/webm;codecs=h264',
    where: 'PreviewArea.tsx:835 (2nd choice)',
  },
  {
    stage: 'Live Capture (MediaRecorder)',
    format: 'video/webm;codecs=vp9',
    where: 'PreviewArea.tsx:832 (fallback)',
  },
  {
    stage: 'Saved Output (FFmpeg)',
    format: 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"',
    where: 'main.ts:2187 (.mp4 H.264 + AAC)',
  },
  {
    stage: 'Saved Output (FFmpeg)',
    format: 'video/x-matroska',
    where: 'RecordingSettings.tsx (.mkv — disabled in UI)',
  },
  {
    stage: 'Saved Output (FFmpeg)',
    format: 'video/quicktime',
    where: 'main.ts:2192 (.mov H.264 + AAC)',
  },
  {
    stage: 'Saved Output (FFmpeg)',
    format: 'video/x-flv',
    where: 'main.ts:2192 (.flv H.264 + AAC)',
  },
];

const stage = document.getElementById('stage');
const ctx = stage.getContext('2d');
const vidA = document.getElementById('vidA');
const vidB = document.getElementById('vidB');
const vidOvl = document.getElementById('vidOvl');

const playBtn = document.getElementById('playBtn');
const switchPlayerBtn = document.getElementById('switchPlayerBtn');
const activePlayerVal = document.getElementById('activePlayerVal');
const jump1Btn = document.getElementById('jump1Btn');
const jump10Btn = document.getElementById('jump10Btn');
const jump30Btn = document.getElementById('jump30Btn');
const toggleOvlAudioBtn = document.getElementById('toggleOvlAudioBtn');
const fpsSelect = document.getElementById('fpsSelect');
const gen50CutsBtn = document.getElementById('gen50CutsBtn');
const run50CutsBtn = document.getElementById('run50CutsBtn');
const recordDriftBtn = document.getElementById('recordDriftBtn');
const benchSeekBtn = document.getElementById('benchSeekBtn');
const scrubber = document.getElementById('scrubber');
const timeLabel = document.getElementById('timeLabel');

const wcStatus = document.getElementById('wcStatus');
const fpsVal = document.getElementById('fpsVal');
const dropVal = document.getElementById('dropVal');
const videoFreezeVal = document.getElementById('videoFreezeVal');
const freezeVal = document.getElementById('freezeVal');
const memVal = document.getElementById('memVal');
const memTrendVal = document.getElementById('memTrendVal');
const avgSeekVal = document.getElementById('avgSeekVal');
const drift1Val = document.getElementById('drift1Val');
const drift10Val = document.getElementById('drift10Val');
const drift30Val = document.getElementById('drift30Val');
const cutAvgErrVal = document.getElementById('cutAvgErrVal');
const cutMaxErrVal = document.getElementById('cutMaxErrVal');
const cutAvgLatVal = document.getElementById('cutAvgLatVal');
const cutMaxLatVal = document.getElementById('cutMaxLatVal');
const formatsPassVal = document.getElementById('formatsPassVal');
const formatTestFiles = document.getElementById('formatTestFiles');
const formatTestStatus = document.getElementById('formatTestStatus');
const errVal = document.getElementById('errVal');
const ovlVal = document.getElementById('ovlVal');
const ovlAudioVal = document.getElementById('ovlAudioVal');
const liveDriftVal = document.getElementById('liveDriftVal');
const mainTimeVal = document.getElementById('mainTimeVal');
const ovlTimeVal = document.getElementById('ovlTimeVal');
const cutsTableBody = document.getElementById('cutsTableBody');
const driftLogBody = document.getElementById('driftLogBody');
const codecTableBody = document.getElementById('codecTableBody');
const logBox = document.getElementById('logBox');

let mainUrl = null;
let cutUrl = null;
let overlayUrl = null;
let mainDurationUs = 0;
let cutDurationUs = 0;
let overlayDurationUs = 0;
let cutPlan = [];
let isPlaying = false;
let rafId = 0;
let frameCounter = 0;
let fpsWindowStart = performance.now();
let lastRafTs = 0;
let maxFreezeMs = 0;
let activeMainEl = vidA;
let heapStartMb = null;
let driftCaptured = { 1: false, 10: false, 30: false };

const freezeMonitor = globalThis.MyStudioFreezeMonitor.createVideoFrameFreezeMonitor({
  maxFreezeMs: LIMITS.maxFreezeMs,
  onUpdate: (st) => {
    if (activePlayerVal) {
      activePlayerVal.textContent = st.activePlayerId;
    }
    if (st.unavailable) {
      setBadge(videoFreezeVal, 'rVFC unavailable', 'pending');
      return;
    }
    const sourceSuffix = st.maxGapSource ? ` (${st.maxGapSource})` : '';
    setBadge(
      videoFreezeVal,
      `${st.maxGapMs.toFixed(0)} ms${sourceSuffix}`,
      st.flagged ? 'fail' : 'ok'
    );
  },
});

function setVisibleMainPlayer(nextEl) {
  const prevEl = activeMainEl;
  vidA.dataset.stageVisible = nextEl === vidA ? 'true' : 'false';
  vidB.dataset.stageVisible = nextEl === vidB ? 'true' : 'false';
  if (prevEl && prevEl !== nextEl) {
    prevEl.pause();
  }
  activeMainEl = nextEl;
  if (switchPlayerBtn) {
    switchPlayerBtn.textContent = `Active: ${nextEl.id} (switch)`;
  }
  freezeMonitor.setActivePlayer(nextEl);
}
let driftSamples = [];

function getFrameUs() {
  const fps = Number(fpsSelect.value) || 30;
  return Math.round(US_PER_SEC / fps);
}

function setBadge(el, text, state) {
  el.textContent = text;
  el.className = `badge ${state}`;
}

function formatTimeUs(us) {
  const safeUs = Math.max(0, Math.round(us));
  const totalMs = Math.floor(safeUs / 1000);
  const ms = totalMs % 1000;
  const totalSec = Math.floor(totalMs / 1000);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function setError(msg) {
  setBadge(errVal, msg, 'fail');
  logBox.textContent = `ERROR: ${msg}`;
}

function clearError() {
  setBadge(errVal, 'None', 'ok');
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function testSingleFileOpenPlaySeek(file) {
  const result = {
    name: file.name,
    sizeRes: formatBytes(file.size),
    open: false,
    play: false,
    seek: false,
    detail: 'OK',
  };

  const url = URL.createObjectURL(file);
  const el = document.createElement('video');
  el.muted = true; // mute during automated batch probe to avoid overlapping audio
  el.playsInline = true;
  el.preload = 'auto';

  const withTimeout = (promise, ms, label) =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out (${ms} ms)`)), ms)),
    ]);

  try {
    // 1. Real OPEN test
    await withTimeout(
      new Promise((resolve, reject) => {
        el.onloadedmetadata = () => resolve();
        el.onerror = () => reject(new Error(el.error?.message || 'Unsupported codec or corrupt file'));
        el.src = url;
        el.load();
      }),
      8000,
      'Open'
    );
    result.open = true;
    const dur = Number.isFinite(el.duration) ? el.duration : 0;
    result.sizeRes = `${formatBytes(file.size)} / ${el.videoWidth}x${el.videoHeight}`;

    // 2. Real PLAY test (confirm playback starts and advances currentTime)
    const startTime = el.currentTime;
    await withTimeout(
      new Promise((resolve, reject) => {
        const checkProgress = () => {
          if (el.currentTime > startTime + 0.05 || el.ended) {
            cleanup();
            resolve();
          }
        };
        const timer = setInterval(checkProgress, 50);
        const onErr = () => {
          cleanup();
          reject(new Error(el.error?.message || 'Playback error'));
        };
        const cleanup = () => {
          clearInterval(timer);
          el.removeEventListener('error', onErr);
        };
        el.addEventListener('error', onErr);
        el.play().catch((err) => {
          cleanup();
          reject(new Error(`play() rejected: ${err.message}`));
        });
      }),
      6000,
      'Play'
    );
    el.pause();
    result.play = true;

    // 3. Real SEEK test (seek to 50% duration and confirm currentTime lands near target)
    if (dur > 0.2) {
      const target = dur * 0.5;
      await withTimeout(
        new Promise((resolve, reject) => {
          const onSeeked = () => {
            el.removeEventListener('seeked', onSeeked);
            el.removeEventListener('error', onErr);
            const diff = Math.abs(el.currentTime - target);
            if (diff <= Math.max(1.5, dur * 0.05)) resolve();
            else reject(new Error(`Seek landed at ${el.currentTime.toFixed(2)}s (expected ${target.toFixed(2)}s)`));
          };
          const onErr = () => {
            el.removeEventListener('seeked', onSeeked);
            el.removeEventListener('error', onErr);
            reject(new Error(el.error?.message || 'Seek failed'));
          };
          el.addEventListener('seeked', onSeeked, { once: true });
          el.addEventListener('error', onErr, { once: true });
          el.currentTime = target;
        }),
        6000,
        'Seek'
      );
      result.seek = true;
    } else {
      result.seek = true;
      result.detail = 'Very short file (<0.2s); seek skipped';
    }
  } catch (err) {
    result.detail = err instanceof Error ? err.message : String(err);
  } finally {
    el.pause();
    el.removeAttribute('src');
    el.load();
    URL.revokeObjectURL(url);
  }

  return result;
}

async function runRealFormatTests(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  formatTestStatus.textContent = `Testing ${files.length} file(s)...`;
  codecTableBody.innerHTML = '';
  let allPassed = true;
  const rows = [];

  for (const file of files) {
    const res = await testSingleFileOpenPlaySeek(file);
    const passed = res.open && res.play && res.seek;
    if (!passed) allPassed = false;
    const badge = (ok) => `<span class="badge ${ok ? 'ok' : 'fail'}">${ok ? 'PASS' : 'FAIL'}</span>`;
    rows.push(`
      <tr>
        <td class="mono">${res.name}</td>
        <td class="mono">${res.sizeRes}</td>
        <td>${badge(res.open)}</td>
        <td>${badge(res.play)}</td>
        <td>${badge(res.seek)}</td>
        <td>${badge(passed)}</td>
        <td class="mono">${res.detail}</td>
      </tr>
    `);
    codecTableBody.innerHTML = rows.join('');
  }

  formatTestStatus.textContent = `Tested ${files.length} file(s): ${allPassed ? 'ALL PASSED' : 'SOME FAILED'}`;
  setBadge(
    formatsPassVal,
    allPassed ? `PASS (${files.length}/${files.length})` : 'FAIL (see table)',
    allPassed ? 'ok' : 'fail'
  );
}

function checkWebCodecsSupport() {
  const hasWC = typeof VideoDecoder === 'function' && typeof AudioDecoder === 'function';
  setBadge(wcStatus, hasWC ? 'Available' : 'Unavailable', hasWC ? 'ok' : 'fail');
}

function enableControls() {
  const hasMain = mainDurationUs > 0;
  playBtn.disabled = !hasMain;
  switchPlayerBtn.disabled = !(hasMain && cutUrl && cutDurationUs > 0);
  scrubber.disabled = !hasMain;
  jump1Btn.disabled = mainDurationUs < 60 * US_PER_SEC;
  jump10Btn.disabled = mainDurationUs < 600 * US_PER_SEC;
  jump30Btn.disabled = mainDurationUs < 1800 * US_PER_SEC;
  gen50CutsBtn.disabled = !hasMain;
  run50CutsBtn.disabled = !hasMain;
  benchSeekBtn.disabled = !hasMain;
  const hasOverlay = hasMain && overlayDurationUs > 0;
  toggleOvlAudioBtn.disabled = !hasOverlay;
  recordDriftBtn.disabled = !hasOverlay;
}

function drawFrame(activeEl) {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, stage.width, stage.height);

  if (activeEl && activeEl.readyState >= 2) {
    ctx.drawImage(activeEl, 0, 0, stage.width, stage.height);
  }

  if (overlayUrl && vidOvl.readyState >= 2) {
    const w = 320;
    const h = 180;
    const x = stage.width - w - 24;
    const y = stage.height - h - 24;
    ctx.save();
    ctx.drawImage(vidOvl, x, y, w, h);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }
}

function computeOverlayDriftMs() {
  if (!overlayUrl || overlayDurationUs <= 0 || mainDurationUs <= 0) return null;
  const mainUs = Math.round(vidA.currentTime * US_PER_SEC);
  const expectedOvlUs = mainUs % overlayDurationUs;
  const actualOvlUs = Math.round(vidOvl.currentTime * US_PER_SEC) % overlayDurationUs;

  // Shortest circular diff across loop boundary
  let diffUs = actualOvlUs - expectedOvlUs;
  if (diffUs > overlayDurationUs / 2) diffUs -= overlayDurationUs;
  if (diffUs < -overlayDurationUs / 2) diffUs += overlayDurationUs;
  return diffUs / 1000;
}

function appendDriftSample(label, driftMs, checkpointMin) {
  const passed = Math.abs(driftMs) <= LIMITS.maxDriftMs;
  const text = `${driftMs >= 0 ? '+' : ''}${driftMs.toFixed(1)} ms (${passed ? 'PASS' : 'FAIL'})`;

  if (checkpointMin === 1) setBadge(drift1Val, text, passed ? 'ok' : 'fail');
  if (checkpointMin === 10) setBadge(drift10Val, text, passed ? 'ok' : 'fail');
  if (checkpointMin === 30) setBadge(drift30Val, text, passed ? 'ok' : 'fail');

  driftSamples.push({ label, mainUs: Math.round(vidA.currentTime * US_PER_SEC), driftMs, passed });
  driftLogBody.innerHTML = driftSamples.map((s) => `
    <tr>
      <td>${s.label}</td>
      <td class="mono">${formatTimeUs(s.mainUs)}</td>
      <td class="mono">${s.driftMs >= 0 ? '+' : ''}${s.driftMs.toFixed(1)} ms</td>
      <td><span class="badge ${s.passed ? 'ok' : 'fail'}">${s.passed ? 'PASS' : 'FAIL'}</span></td>
    </tr>
  `).join('');
}

function updateLiveMetrics() {
  const now = performance.now();
  frameCounter++;
  if (now - fpsWindowStart >= 500) {
    const fps = (frameCounter * 1000) / (now - fpsWindowStart);
    const minFps = Number(fpsSelect.value) >= 60 ? LIMITS.minFps60 : LIMITS.minFps30;
    setBadge(fpsVal, fps.toFixed(1), fps >= minFps ? 'ok' : 'fail');
    frameCounter = 0;
    fpsWindowStart = now;
  }

  if (typeof activeMainEl.getVideoPlaybackQuality === 'function') {
    const q = activeMainEl.getVideoPlaybackQuality();
    const total = q.totalVideoFrames || 0;
    const pct = total > 0 ? (q.droppedVideoFrames / total) * 100 : 0;
    setBadge(dropVal, `${q.droppedVideoFrames} (${pct.toFixed(2)}%)`, pct < LIMITS.maxDroppedFramePct ? 'ok' : 'fail');
  }

  if (performance.memory) {
    const mb = performance.memory.usedJSHeapSize / (1024 * 1024);
    if (heapStartMb === null) heapStartMb = mb;
    setBadge(memVal, `${mb.toFixed(1)} MB`, mb <= LIMITS.maxHeapMb ? 'ok' : 'fail');
    const growthMb = mb - heapStartMb;
    setBadge(
      memTrendVal,
      `JS Δ ${growthMb >= 0 ? '+' : ''}${growthMb.toFixed(1)} MB (check Task Mgr)`,
      growthMb <= 100 ? 'pending' : 'fail'
    );
  } else {
    setBadge(memVal, 'N/A', 'pending');
  }

  const mainUs = Math.round(vidA.currentTime * US_PER_SEC);
  mainTimeVal.textContent = formatTimeUs(mainUs);
  timeLabel.textContent = `${formatTimeUs(mainUs)} / ${formatTimeUs(mainDurationUs)}`;
  if (mainDurationUs > 0) {
    scrubber.value = String(Math.round((mainUs / mainDurationUs) * 1000));
  }

  if (overlayUrl && overlayDurationUs > 0) {
    ovlTimeVal.textContent = formatTimeUs(vidOvl.currentTime * US_PER_SEC);
    const driftMs = computeOverlayDriftMs();
    if (driftMs !== null) {
      liveDriftVal.textContent = `${driftMs >= 0 ? '+' : ''}${driftMs.toFixed(1)} ms`;
      if (isPlaying) {
        if (!driftCaptured[1] && mainUs >= 60 * US_PER_SEC) {
          driftCaptured[1] = true;
          appendDriftSample('1 min (auto)', driftMs, 1);
        }
        if (!driftCaptured[10] && mainUs >= 600 * US_PER_SEC) {
          driftCaptured[10] = true;
          appendDriftSample('10 min (auto)', driftMs, 10);
        }
        if (!driftCaptured[30] && mainUs >= 1800 * US_PER_SEC) {
          driftCaptured[30] = true;
          appendDriftSample('30 min (auto)', driftMs, 30);
        }
      }
    }
  }
}

function tick(ts) {
  if (!isPlaying) return;
  if (lastRafTs > 0) {
    const gapMs = ts - lastRafTs;
    if (gapMs > maxFreezeMs) {
      maxFreezeMs = gapMs;
      setBadge(freezeVal, `${maxFreezeMs.toFixed(0)} ms`, maxFreezeMs <= LIMITS.maxFreezeMs ? 'ok' : 'fail');
    }
  }
  lastRafTs = ts;
  drawFrame(activeMainEl);
  updateLiveMetrics();
  rafId = requestAnimationFrame(tick);
}

function seekVideoElement(el, targetSec) {
  return new Promise((resolve) => {
    const clamped = Math.max(0, Math.min(targetSec, Math.max(0, el.duration - 0.01)));
    const startMs = performance.now();
    const onSeeked = () => {
      el.removeEventListener('seeked', onSeeked);
      resolve({
        latencyMs: performance.now() - startMs,
        actualUs: Math.round(el.currentTime * US_PER_SEC),
      });
    };
    el.addEventListener('seeked', onSeeked, { once: true });
    el.currentTime = clamped;
  });
}

async function seekMainAndOverlay(targetUs) {
  const safeUs = Math.max(0, Math.min(mainDurationUs, Math.round(targetUs)));
  const mainRes = await seekVideoElement(vidA, safeUs / US_PER_SEC);
  if (overlayUrl && overlayDurationUs > 0) {
    const ovlTargetUs = safeUs % overlayDurationUs;
    await seekVideoElement(vidOvl, ovlTargetUs / US_PER_SEC);
  }
  drawFrame(vidA);
  updateLiveMetrics();
  return mainRes;
}

function startPlayback() {
  if (mainDurationUs <= 0) return;
  clearError();
  isPlaying = true;
  playBtn.textContent = 'Pause';
  setVisibleMainPlayer(activeMainEl);
  activeMainEl.play().catch((err) => {
    setError(`Main playback error (${activeMainEl.id}): ${err.message}`);
    stopPlayback();
  });
  if (overlayUrl && overlayDurationUs > 0) {
    vidOvl.currentTime = ((activeMainEl.currentTime * US_PER_SEC) % overlayDurationUs) / US_PER_SEC;
    vidOvl.play().catch((err) => setError(`Overlay audio play blocked: ${err.message}`));
  }
  fpsWindowStart = performance.now();
  frameCounter = 0;
  lastRafTs = 0;
  freezeMonitor.start(activeMainEl);
  rafId = requestAnimationFrame(tick);
}

function stopPlayback() {
  isPlaying = false;
  playBtn.textContent = 'Play';
  cancelAnimationFrame(rafId);
  freezeMonitor.stop();
  vidA.pause();
  vidB.pause();
  vidOvl.pause();
}

function build50CutPlan() {
  if (mainDurationUs <= 0) return [];
  const frameUs = getFrameUs();
  const plan = [];
  const hasSecondClip = Boolean(cutUrl && cutDurationUs > 0);
  let cursorUs = Math.min(mainDurationUs - frameUs * 10, 2 * US_PER_SEC);

  // Mix of very close cuts (2–5 frames), rapid cuts (0.25–0.5s), and spaced cuts across the recording
  const gapsUs = [
    2 * frameUs, 3 * frameUs, 4 * frameUs, 5 * frameUs,
    250_000, 350_000, 500_000, 1_000_000,
    2_000_000, 5_000_000,
  ];

  const avgStepUs = Math.max(frameUs * 6, Math.floor((mainDurationUs * 0.85) / 50));

  for (let i = 0; i < 50; i++) {
    const useB = hasSecondClip && i % 2 === 1;
    const gapUs = i < 20 ? gapsUs[i % gapsUs.length] : (i % 5 === 0 ? 3 * frameUs : avgStepUs);
    cursorUs += gapUs;
    const targetDur = useB ? cutDurationUs : mainDurationUs;
    if (cursorUs >= targetDur - frameUs * 2) {
      cursorUs = Math.max(0, (i * 7 * frameUs) % Math.max(frameUs * 4, targetDur - frameUs * 2));
    }
    // Snap expected cut target to an exact integer frame boundary
    const frameIndex = Math.round(cursorUs / frameUs);
    const snappedTargetUs = frameIndex * frameUs;
    plan.push({
      index: i + 1,
      clip: useB ? 'V2 Cut Clip' : 'V1 Main',
      el: useB ? vidB : vidA,
      gapUs,
      targetUs: Math.min(snappedTargetUs, Math.max(0, targetDur - frameUs)),
    });
  }

  cutPlan = plan;
  logBox.textContent = `Built 50 cuts (including 2–5 frame close cuts) at ${fpsSelect.value} fps. Click "Run 50-Cut Accuracy Test".`;
  return plan;
}

async function run50CutTest() {
  if (mainDurationUs <= 0) return;
  stopPlayback();
  clearError();
  if (cutPlan.length !== 50) build50CutPlan();

  const frameUs = getFrameUs();
  const rows = [];
  let sumErrFrames = 0;
  let maxErrFrames = 0;
  let sumLatencyMs = 0;
  let maxLatencyMs = 0;
  let failures = 0;

  for (const cut of cutPlan) {
    const res = await seekVideoElement(cut.el, cut.targetUs / US_PER_SEC);
    const errUs = Math.abs(res.actualUs - cut.targetUs);
    const errFrames = errUs / frameUs;
    const passed = errFrames <= LIMITS.maxMaxCutErrorFrames && res.latencyMs <= LIMITS.maxMaxCutLatencyMs;
    if (!passed) failures++;

    sumErrFrames += errFrames;
    if (errFrames > maxErrFrames) maxErrFrames = errFrames;
    sumLatencyMs += res.latencyMs;
    if (res.latencyMs > maxLatencyMs) maxLatencyMs = res.latencyMs;

    rows.push(`
      <tr>
        <td>${cut.index}</td>
        <td>${cut.clip}</td>
        <td class="mono">${cut.gapUs < 1_000_000 ? `${(cut.gapUs / frameUs).toFixed(1)} fr` : `${(cut.gapUs / 1_000_000).toFixed(2)}s`}</td>
        <td class="mono">${formatTimeUs(cut.targetUs)}</td>
        <td class="mono">${formatTimeUs(res.actualUs)}</td>
        <td class="mono">${errFrames.toFixed(2)} fr</td>
        <td class="mono">${res.latencyMs.toFixed(1)} ms</td>
        <td><span class="badge ${passed ? 'ok' : 'fail'}">${passed ? 'PASS' : 'FAIL'}</span></td>
      </tr>
    `);
    drawFrame(cut.el);
  }

  cutsTableBody.innerHTML = rows.join('');
  const avgErr = sumErrFrames / cutPlan.length;
  const avgLat = sumLatencyMs / cutPlan.length;

  setBadge(cutAvgErrVal, `${avgErr.toFixed(2)} fr`, avgErr <= LIMITS.maxAvgCutErrorFrames ? 'ok' : 'fail');
  setBadge(cutMaxErrVal, `${maxErrFrames.toFixed(2)} fr`, maxErrFrames <= LIMITS.maxMaxCutErrorFrames ? 'ok' : 'fail');
  setBadge(cutAvgLatVal, `${avgLat.toFixed(1)} ms`, avgLat <= LIMITS.maxAvgCutLatencyMs ? 'ok' : 'fail');
  setBadge(cutMaxLatVal, `${maxLatencyMs.toFixed(1)} ms`, maxLatencyMs <= LIMITS.maxMaxCutLatencyMs ? 'ok' : 'fail');

  logBox.textContent = `50-cut test complete: avg error ${avgErr.toFixed(2)} fr, max error ${maxErrFrames.toFixed(2)} fr, avg latency ${avgLat.toFixed(1)} ms, max latency ${maxLatencyMs.toFixed(1)} ms, ${failures} failed cut(s).`;
}

function loadVideoInto(el, file, onReady) {
  clearError();
  const url = URL.createObjectURL(file);
  el.onloadedmetadata = () => {
    logBox.textContent = `Loaded "${file.name}" (${el.videoWidth}x${el.videoHeight}, ${formatTimeUs(el.duration * US_PER_SEC)})`;
    onReady(url, Math.floor(el.duration * US_PER_SEC));
  };
  el.onerror = () => {
    URL.revokeObjectURL(url);
    setError(`Could not decode "${file.name}". Unsupported codec or damaged file.`);
  };
  el.src = url;
  el.load();
}

document.getElementById('mainFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  stopPlayback();
  if (mainUrl) URL.revokeObjectURL(mainUrl);
  driftCaptured = { 1: false, 10: false, 30: false };
  driftSamples = [];
  loadVideoInto(vidA, file, (url, durUs) => {
    mainUrl = url;
    mainDurationUs = durUs;
    cutPlan = [];
    enableControls();
    seekMainAndOverlay(0);
  });
});

document.getElementById('overlayFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  stopPlayback();
  if (overlayUrl) URL.revokeObjectURL(overlayUrl);
  loadVideoInto(vidOvl, file, (url, durUs) => {
    overlayUrl = url;
    overlayDurationUs = durUs;
    vidOvl.muted = false;
    ovlVal.textContent = 'Yes';
    ovlAudioVal.textContent = 'ON';
    enableControls();
    drawFrame(vidA);
  });
});

document.getElementById('cutFile').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (cutUrl) URL.revokeObjectURL(cutUrl);
  loadVideoInto(vidB, file, (url, durUs) => {
    cutUrl = url;
    cutDurationUs = durUs;
    cutPlan = [];
    logBox.textContent = `Loaded cut target clip (${formatTimeUs(durUs)}). 50-cut test will alternate V1/V2.`;
  });
});

playBtn.addEventListener('click', () => (isPlaying ? stopPlayback() : startPlayback()));
switchPlayerBtn.addEventListener('click', () => {
  if (!(cutUrl && cutDurationUs > 0)) return;
  const nextEl = activeMainEl === vidA ? vidB : vidA;
  setVisibleMainPlayer(nextEl);
  if (isPlaying) {
    nextEl.play().catch((err) => setError(`Switch playback error (${nextEl.id}): ${err.message}`));
  }
  drawFrame(nextEl);
});
jump1Btn.addEventListener('click', async () => {
  await seekMainAndOverlay(60 * US_PER_SEC);
  const d = computeOverlayDriftMs();
  if (d !== null) appendDriftSample('1 min (jump)', d, 1);
});
jump10Btn.addEventListener('click', async () => {
  await seekMainAndOverlay(600 * US_PER_SEC);
  const d = computeOverlayDriftMs();
  if (d !== null) appendDriftSample('10 min (jump)', d, 10);
});
jump30Btn.addEventListener('click', async () => {
  await seekMainAndOverlay(1800 * US_PER_SEC);
  const d = computeOverlayDriftMs();
  if (d !== null) appendDriftSample('30 min (jump)', d, 30);
});
recordDriftBtn.addEventListener('click', () => {
  const d = computeOverlayDriftMs();
  if (d !== null) appendDriftSample('Manual sample', d, null);
});
toggleOvlAudioBtn.addEventListener('click', () => {
  vidOvl.muted = !vidOvl.muted;
  const label = vidOvl.muted ? 'OFF (Muted)' : 'ON';
  ovlAudioVal.textContent = label;
  toggleOvlAudioBtn.textContent = `Overlay Audio: ${vidOvl.muted ? 'OFF' : 'ON'}`;
});
gen50CutsBtn.addEventListener('click', build50CutPlan);
run50CutsBtn.addEventListener('click', run50CutTest);

scrubber.addEventListener('input', () => {
  if (mainDurationUs <= 0) return;
  const targetUs = Math.round((Number(scrubber.value) / 1000) * mainDurationUs);
  seekMainAndOverlay(targetUs);
});

benchSeekBtn.addEventListener('click', async () => {
  if (mainDurationUs <= 0) return;
  stopPlayback();
  const samples = [];
  for (let i = 0; i < 10; i++) {
    const target = Math.floor((mainDurationUs * (i + 1)) / 11);
    const res = await seekMainAndOverlay(target);
    samples.push(res.latencyMs);
  }
  const avg = samples.reduce((a, b) => a + b, 0) / samples.length;
  setBadge(avgSeekVal, `${avg.toFixed(1)} ms`, avg <= LIMITS.maxAvgSeekMs ? 'ok' : 'fail');
  logBox.textContent = `Seek benchmark: avg ${avg.toFixed(1)} ms (min ${Math.min(...samples).toFixed(1)} ms, max ${Math.max(...samples).toFixed(1)} ms).`;
});

formatTestFiles.addEventListener('change', (e) => {
  runRealFormatTests(e.target.files);
});

checkWebCodecsSupport();
