// Isolated Stage 1 ISO Recording Trial Harness (does NOT modify app recording flow).
// Supports real camera, desktop, and microphone streams + synthetic ISOs,
// with monotonic integer microseconds from performance.now() and clap spike detection.
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const flashBeepBtn = document.getElementById('flashBeepBtn');
const markerBtn = document.getElementById('markerBtn');
const downloadReportBtn = document.getElementById('downloadReportBtn');
const flashOverlay = document.getElementById('flashOverlay');
const useCameraEl = document.getElementById('useCamera');
const useDesktopEl = document.getElementById('useDesktop');
const useMicEl = document.getElementById('useMic');
const saveFilesEl = document.getElementById('saveFiles');
const isoCountEl = document.getElementById('isoCount');
const isoMbpsEl = document.getElementById('isoMbps');
const durationMinEl = document.getElementById('durationMin');
const mainCanvas = document.getElementById('mainCanvas');
const mainCtx = mainCanvas.getContext('2d');
const micMeter = document.getElementById('micMeter');

const elapsedVal = document.getElementById('elapsedVal');
const codecVal = document.getElementById('codecVal');
const audioCodecVal = document.getElementById('audioCodecVal');
const recCountVal = document.getElementById('recCountVal');
const bytesVal = document.getElementById('bytesVal');
const rateVal = document.getElementById('rateVal');
const heapVal = document.getElementById('heapVal');
const offsetVal = document.getElementById('offsetVal');
const clapVal = document.getElementById('clapVal');
const markerVal = document.getElementById('markerVal');
const errVal = document.getElementById('errVal');
const logBox = document.getElementById('logBox');

const CLAP_THRESHOLD = 0.65;
const CLAP_COOLDOWN_MS = 1200;

let running = false;
let sessionStartUs = 0;
let rafId = 0;
let uiTimer = 0;
let autoStopTimer = 0;
let audioCtx = null;
let micAnalyser = null;
let micData = null;
let lastClapMs = -10000;
let activeStreams = [];
let recorders = [];
let totalBytes = 0;
let errorCount = 0;
let markers = [];
let claps = [];
let syncFlashes = [];
let maxOffsetMs = 0;
let lastReport = null;

function pickVideoMimeType() {
  const candidates = [
    'video/webm;codecs=h264,opus',
    'video/webm;codecs=h264',
    'video/x-matroska;codecs=avc1',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

function pickAudioMimeType() {
  const candidates = ['audio/webm;codecs=opus', 'audio/webm'];
  for (const m of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) return m;
  }
  return '';
}

function nowUs() {
  return Math.round(performance.now() * 1000);
}

function log(msg) {
  const relMs = running ? Math.round((nowUs() - sessionStartUs) / 1000) : 0;
  logBox.textContent += `\n[${(relMs / 1000).toFixed(3)}s] ${msg}`;
  logBox.scrollTop = logBox.scrollHeight;
}

function formatMs(ms) {
  const totalSec = Math.floor(ms / 1000);
  const remMs = Math.floor(ms % 1000);
  const s = totalSec % 60;
  const m = Math.floor(totalSec / 60) % 60;
  const h = Math.floor(totalSec / 3600);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(remMs).padStart(3, '0')}`;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function makeSyntheticCanvas(label, color) {
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 720;
  const ctx = c.getContext('2d');
  return { canvas: c, ctx, label, color };
}

function drawScene(entry, nowMs) {
  const { canvas, ctx, label, color } = entry;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Flash white for 120 ms every 60 s so visual start/end sync can be inspected
  const relMs = running ? nowMs - sessionStartUs / 1000 : 0;
  const inFlash = running && (relMs % 60000) < 120;
  if (inFlash) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px Consolas, monospace';
    ctx.fillText(label, 48, 96);
    ctx.font = 'bold 64px Consolas, monospace';
    ctx.fillText(formatMs(Math.max(0, relMs)), 48, 200);
    if (claps.length > 0) {
      const last = claps[claps.length - 1];
      ctx.font = '28px Consolas, monospace';
      ctx.fillText(`Last clap: ${(last.timeUs / 1_000_000).toFixed(3)}s`, 48, 270);
    }
  }
}

function triggerFlashAndBeep() {
  if (!running) return;
  const timeUs = nowUs() - sessionStartUs;
  syncFlashes.push({ timeUs });
  log(`FLASH + BEEP triggered #${syncFlashes.length} @ ${(timeUs / 1_000_000).toFixed(3)}s`);

  // Full-screen white flash for 150 ms (clearly visible in desktop capture and camera reflections)
  if (flashOverlay) {
    flashOverlay.style.display = 'block';
    setTimeout(() => {
      flashOverlay.style.display = 'none';
    }, 150);
  }

  // Simultaneous 1000 Hz beep for 150 ms (audible to desktop loopback and microphone via speakers)
  try {
    const ctx = audioCtx || new AudioContext();
    if (!audioCtx) audioCtx = ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1000;
    gain.gain.value = 0.8;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const t0 = ctx.currentTime;
    osc.start(t0);
    osc.stop(t0 + 0.15);
  } catch (err) {
    log(`WARNING: Could not play sync beep: ${err.message}`);
  }
}

function addMarker() {
  if (!running) return;
  const timeUs = nowUs() - sessionStartUs;
  markers.push({ id: `mk-${markers.length + 1}`, timeUs, label: `Moment ${markers.length + 1}` });
  markerVal.textContent = String(markers.length);
  log(`Marker added: Moment ${markers.length} @ ${timeUs} us`);
}

function registerStreamRecorder(label, stream, mimeType, bps, isAudioOnly, keepBlobs) {
  const options = isAudioOnly
    ? { mimeType, audioBitsPerSecond: bps }
    : { mimeType, videoBitsPerSecond: bps };
  const rec = new MediaRecorder(stream, options);
  const chunks = [];
  let bytes = 0;
  let startOffsetMs = null;

  rec.onstart = () => {
    startOffsetMs = (nowUs() - sessionStartUs) / 1000;
    if (startOffsetMs > maxOffsetMs) maxOffsetMs = startOffsetMs;
    offsetVal.textContent = `${maxOffsetMs.toFixed(1)} ms`;
    log(`${label} started (offset=${startOffsetMs.toFixed(2)} ms, mime=${mimeType})`);
  };

  rec.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      bytes += ev.data.size;
      totalBytes += ev.data.size;
      if (keepBlobs) chunks.push(ev.data);
    }
  };

  rec.onerror = (ev) => {
    errorCount += 1;
    errVal.textContent = String(errorCount);
    log(`ERROR on ${label}: ${ev.error?.message || 'unknown error'}`);
  };

  rec.onstop = () => {
    if (keepBlobs && chunks.length > 0) {
      const ext = mimeType.includes('matroska') ? 'mkv' : 'webm';
      const blob = new Blob(chunks, { type: mimeType });
      downloadBlob(blob, `stage1_${label}.${ext}`);
      log(`Saved stage1_${label}.${ext} (${(blob.size / (1024 * 1024)).toFixed(2)} MB)`);
    }
  };

  rec.start(1000);
  recorders.push({ label, rec, mimeType, isAudioOnly, getBytes: () => bytes, getStartOffsetMs: () => startOffsetMs });
}

function setupMicAnalyser(micStream) {
  try {
    audioCtx = new AudioContext();
    const src = audioCtx.createMediaStreamSource(micStream);
    micAnalyser = audioCtx.createAnalyser();
    micAnalyser.fftSize = 1024;
    src.connect(micAnalyser);
    micData = new Uint8Array(micAnalyser.fftSize);
  } catch (err) {
    log(`WARNING: Could not initialize mic clap detector: ${err.message}`);
  }
}

function sampleMicPeak() {
  if (!micAnalyser || !micData) return;
  micAnalyser.getByteTimeDomainData(micData);
  let peak = 0;
  for (let i = 0; i < micData.length; i++) {
    const v = Math.abs(micData[i] - 128) / 128;
    if (v > peak) peak = v;
  }
  micMeter.style.width = `${Math.min(100, Math.round(peak * 100))}%`;
  micMeter.style.background = peak >= CLAP_THRESHOLD ? '#ef4444' : '#10b981';

  const nowMs = performance.now();
  if (peak >= CLAP_THRESHOLD && nowMs - lastClapMs >= CLAP_COOLDOWN_MS) {
    lastClapMs = nowMs;
    const timeUs = nowUs() - sessionStartUs;
    claps.push({ timeUs, peak: Number(peak.toFixed(3)) });
    clapVal.textContent = String(claps.length);
    log(`CLAP detected #${claps.length} @ ${(timeUs / 1_000_000).toFixed(3)}s (peak=${peak.toFixed(2)})`);
  }
}

async function startTrial() {
  const videoMime = pickVideoMimeType();
  const audioMime = pickAudioMimeType();
  if (!videoMime) {
    log('ERROR: No supported MediaRecorder video MIME type found.');
    return;
  }

  const videoBps = Math.max(1, Number(isoMbpsEl.value) || 4) * 1_000_000;
  const isoCount = Number(isoCountEl.value) || 0;
  const durationMin = Math.max(0, Number(durationMinEl.value) || 0);
  const keepBlobs = Boolean(saveFilesEl.checked);

  activeStreams = [];
  recorders = [];
  totalBytes = 0;
  errorCount = 0;
  markers = [];
  claps = [];
  syncFlashes = [];
  maxOffsetMs = 0;
  lastReport = null;
  lastClapMs = -10000;

  codecVal.textContent = videoMime;
  audioCodecVal.textContent = audioMime || '—';
  markerVal.textContent = '0';
  clapVal.textContent = '0';
  errVal.textContent = '0';
  downloadReportBtn.disabled = true;
  logBox.textContent = `Requesting selected sources...`;

  let camStream = null;
  let deskStream = null;
  let micStream = null;

  try {
    if (useCameraEl.checked) {
      camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        audio: false,
      });
      activeStreams.push(camStream);
      log('Real camera acquired.');
    }
    if (useDesktopEl.checked) {
      deskStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: true,
      });
      activeStreams.push(deskStream);
      log('Real desktop capture acquired.');
    }
    if (useMicEl.checked) {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        video: false,
      });
      activeStreams.push(micStream);
      setupMicAnalyser(micStream);
      log('Real microphone acquired (raw, echoCancellation=false for clap accuracy).');
    }
  } catch (err) {
    log(`ERROR acquiring real source: ${err.message}`);
    for (const s of activeStreams) s.getTracks().forEach((t) => t.stop());
    activeStreams = [];
    return;
  }

  // Establish single monotonic clock anchor right before starting all recorders
  sessionStartUs = nowUs();
  running = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  flashBeepBtn.disabled = false;
  markerBtn.disabled = false;

  const mainEntry = { canvas: mainCanvas, ctx: mainCtx, label: 'STAGE 1 MAIN', color: '#1e3a8a' };
  const isoColors = ['#0f766e', '#7c2d12', '#581c87', '#334155'];
  const isoEntries = Array.from({ length: isoCount }, (_, i) =>
    makeSyntheticCanvas(`ISO SYNTH ${i + 1}`, isoColors[i % isoColors.length])
  );
  const allEntries = [mainEntry, ...isoEntries];

  const drawLoop = () => {
    if (!running) return;
    const nowMs = performance.now();
    for (const entry of allEntries) drawScene(entry, nowMs);
    sampleMicPeak();
    rafId = requestAnimationFrame(drawLoop);
  };
  rafId = requestAnimationFrame(drawLoop);

  // Record synthetic main canvas (gives a visual timecode reference)
  try {
    registerStreamRecorder('main_ref', mainCanvas.captureStream(30), videoMime, 4_000_000, false, keepBlobs);
  } catch (err) {
    errorCount += 1;
    errVal.textContent = String(errorCount);
    log(`ERROR starting main_ref: ${err.message}`);
  }

  // Record real camera ISO (muxed with mic if available for easy A/V clap check)
  if (camStream) {
    try {
      const tracks = [...camStream.getVideoTracks()];
      if (micStream) tracks.push(...micStream.getAudioTracks().map((t) => t.clone()));
      const camWithAudio = new MediaStream(tracks);
      registerStreamRecorder('camera', camWithAudio, videoMime, videoBps, false, keepBlobs);
    } catch (err) {
      errorCount += 1;
      errVal.textContent = String(errorCount);
      log(`ERROR starting camera: ${err.message}`);
    }
  }

  // Record real desktop ISO
  if (deskStream) {
    try {
      registerStreamRecorder('desktop', deskStream, videoMime, videoBps, false, keepBlobs);
    } catch (err) {
      errorCount += 1;
      errVal.textContent = String(errorCount);
      log(`ERROR starting desktop: ${err.message}`);
    }
  }

  // Record standalone real microphone ISO
  if (micStream && audioMime) {
    try {
      registerStreamRecorder('microphone', micStream, audioMime, 192_000, true, keepBlobs);
    } catch (err) {
      errorCount += 1;
      errVal.textContent = String(errorCount);
      log(`ERROR starting microphone: ${err.message}`);
    }
  }

  // Optional synthetic ISO stress streams
  isoEntries.forEach((entry, idx) => {
    try {
      registerStreamRecorder(`iso_synth_${idx + 1}`, entry.canvas.captureStream(30), videoMime, videoBps, false, keepBlobs);
    } catch (err) {
      errorCount += 1;
      errVal.textContent = String(errorCount);
      log(`ERROR starting iso_synth_${idx + 1}: ${err.message}`);
    }
  });

  recCountVal.textContent = String(recorders.length);

  if (durationMin > 0) {
    log(`Auto-stop armed for ${durationMin} minute(s). Clap now for start sync!`);
    autoStopTimer = setTimeout(() => {
      log(`Auto-stop reached (${durationMin} min).`);
      stopTrial();
    }, durationMin * 60 * 1000);
  }

  uiTimer = setInterval(() => {
    const elapsedMs = (nowUs() - sessionStartUs) / 1000;
    elapsedVal.textContent = formatMs(elapsedMs);
    bytesVal.textContent = `${(totalBytes / (1024 * 1024)).toFixed(2)} MB`;
    if (elapsedMs > 2000) {
      const gbPerHr = ((totalBytes / (elapsedMs / 1000)) * 3600) / 1e9;
      rateVal.textContent = `${gbPerHr.toFixed(2)} GB/hr`;
    }
    if (performance.memory) {
      heapVal.textContent = `${(performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(1)} MB`;
    } else {
      heapVal.textContent = 'N/A';
    }
  }, 500);
}

function stopTrial() {
  if (!running) return;
  running = false;
  cancelAnimationFrame(rafId);
  clearInterval(uiTimer);
  clearTimeout(autoStopTimer);

  const elapsedMs = (nowUs() - sessionStartUs) / 1000;
  for (const r of recorders) {
    try {
      if (r.rec.state !== 'inactive') r.rec.stop();
    } catch {}
  }
  for (const s of activeStreams) {
    s.getTracks().forEach((t) => t.stop());
  }
  activeStreams = [];

  if (audioCtx) {
    audioCtx.close().catch(() => {});
    audioCtx = null;
    micAnalyser = null;
    micData = null;
  }

  lastReport = {
    createdAt: new Date().toISOString(),
    durationMs: Math.round(elapsedMs),
    videoCodec: codecVal.textContent,
    audioCodec: audioCodecVal.textContent,
    totalBytes,
    estGbPerHr: elapsedMs > 0 ? Number((((totalBytes / (elapsedMs / 1000)) * 3600) / 1e9).toFixed(3)) : 0,
    maxStartOffsetMs: Number(maxOffsetMs.toFixed(3)),
    errorCount,
    markers,
    claps,
    syncFlashes,
    recorders: recorders.map((r) => ({
      label: r.label,
      mimeType: r.mimeType,
      isAudioOnly: r.isAudioOnly,
      startOffsetMs: r.getStartOffsetMs(),
      bytes: r.getBytes(),
    })),
  };

  startBtn.disabled = false;
  stopBtn.disabled = true;
  flashBeepBtn.disabled = true;
  markerBtn.disabled = true;
  downloadReportBtn.disabled = false;

  log(
    `Trial stopped. duration=${formatMs(elapsedMs)}, total=${(totalBytes / (1024 * 1024)).toFixed(2)} MB, maxStartOffset=${maxOffsetMs.toFixed(2)} ms, claps=${claps.length}, markers=${markers.length}, errors=${errorCount}.`
  );
}

startBtn.addEventListener('click', startTrial);
stopBtn.addEventListener('click', stopTrial);
flashBeepBtn.addEventListener('click', triggerFlashAndBeep);
markerBtn.addEventListener('click', addMarker);
downloadReportBtn.addEventListener('click', () => {
  if (!lastReport) return;
  downloadBlob(new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' }), 'batch7_stage1_report.json');
});

// Default hotkeys: Ctrl+Shift+M (marker), Ctrl+Shift+F (flash + beep sync pulse)
window.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'm') {
    e.preventDefault();
    addMarker();
  }
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'f') {
    e.preventDefault();
    triggerFlashAndBeep();
  }
});
