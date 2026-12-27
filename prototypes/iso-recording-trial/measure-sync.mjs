/**
 * Standalone ISO Trial Video-to-Mic Sync Measurement Script (NOT part of production app).
 *
 * Measures WHEN a visual flash appears in camera/desktop VIDEO FRAMES using real
 * container presentation timestamps (`pts_time` via FFmpeg `showinfo`), and compares
 * that against the microphone AUDIO transient onset (`pcm_s16le` @ 48 kHz).
 *
 * Pass limit: |startOffset|, |endOffset|, and |drift| <= 40 ms.
 *
 * Note on camera audio:
 *   In prototypes/iso-recording-trial/trial.js, stage1_camera.webm is recorded with
 *   a CLONED copy of the standalone mic track (getUserMedia uses audio: false).
 *   Therefore comparing camera audio vs mic audio does NOT test video-to-mic sync;
 *   this script compares real VIDEO frame timestamps against mic audio onset.
 *
 * Usage:
 *   node prototypes/iso-recording-trial/measure-sync.mjs --cam=stage1_camera.webm --mic=stage1_microphone.webm [--desktop=stage1_desktop.webm] [--window-sec=10] [--limit-ms=40] [--min-jump=25]
 */
import { execFileSync, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

const SAMPLE_RATE = 48000;
const PROBE_W = 160;
const PROBE_H = 90;

function findFfmpeg() {
  const candidates = [
    path.join(repoRoot, 'desktop', 'resources', 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(repoRoot, 'desktop', 'resources', 'ffmpeg', 'ffmpeg.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return 'ffmpeg';
}

function findFfprobe(ffmpegPath) {
  const sibling = path.join(path.dirname(ffmpegPath), 'ffprobe.exe');
  if (fs.existsSync(sibling)) return sibling;
  return 'ffprobe';
}

function parseArgs(argv) {
  const opts = { cam: '', mic: '', desktop: '', windowSec: 10, limitMs: 40, minJump: 25 };
  for (const arg of argv) {
    if (arg.startsWith('--cam=')) opts.cam = path.resolve(arg.slice(6));
    else if (arg.startsWith('--mic=')) opts.mic = path.resolve(arg.slice(6));
    else if (arg.startsWith('--desktop=')) opts.desktop = path.resolve(arg.slice(10));
    else if (arg.startsWith('--window-sec=')) opts.windowSec = Math.max(1, Number(arg.slice(13)) || 10);
    else if (arg.startsWith('--limit-ms=')) opts.limitMs = Math.max(1, Number(arg.slice(11)) || 40);
    else if (arg.startsWith('--min-jump=')) opts.minJump = Math.max(5, Number(arg.slice(11)) || 25);
  }
  return opts;
}

function probeMedia(ffprobePath, filePath) {
  const out = execFileSync(
    ffprobePath,
    [
      '-v',
      'error',
      '-show_entries',
      'format=duration:stream=codec_type,codec_name,avg_frame_rate,r_frame_rate',
      '-of',
      'json',
      filePath,
    ],
    { encoding: 'utf8' }
  );
  const data = JSON.parse(out);
  const durationSec = Number(data.format?.duration ?? 0);
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const hasAudio = streams.some((s) => s.codec_type === 'audio');
  const videoStream = streams.find((s) => s.codec_type === 'video') || null;
  return { durationSec, hasAudio, hasVideo: Boolean(videoStream), videoStream };
}

function decodeWindowPcm(ffmpegPath, filePath, startSec, durSec) {
  const args = ['-v', 'error'];
  if (startSec > 0) args.push('-ss', startSec.toFixed(6));
  args.push(
    '-t',
    durSec.toFixed(6),
    '-i',
    filePath,
    '-vn',
    '-ac',
    '1',
    '-ar',
    String(SAMPLE_RATE),
    '-f',
    's16le',
    'pipe:1'
  );
  return execFileSync(ffmpegPath, args, { maxBuffer: 64 * 1024 * 1024 });
}

function findAudioTransientOnsetMs(pcm) {
  const sampleCount = Math.floor(pcm.length / 2);
  let maxAmp = 0;
  for (let i = 0; i < sampleCount; i++) {
    const a = Math.abs(pcm.readInt16LE(i * 2));
    if (a > maxAmp) maxAmp = a;
  }
  if (maxAmp < 500) {
    return { found: false, peakAmp: maxAmp, onsetMs: null };
  }
  const threshold = Math.max(500, Math.floor(maxAmp * 0.6));
  for (let i = 0; i < sampleCount; i++) {
    if (Math.abs(pcm.readInt16LE(i * 2)) >= threshold) {
      return { found: true, peakAmp: maxAmp, onsetMs: (i / SAMPLE_RATE) * 1000 };
    }
  }
  return { found: false, peakAmp: maxAmp, onsetMs: null };
}

/**
 * Extracts real per-frame presentation timestamps (`pts_time` from FFmpeg `showinfo`)
 * and mean frame luma (`gray` rawvideo) over [startSec, startSec + durSec].
 */
function scanVideoFlashMs(ffmpegPath, filePath, startSec, durSec, minJump) {
  const args = ['-hide_banner', '-copyts'];
  if (startSec > 0) args.push('-ss', startSec.toFixed(6));
  args.push(
    '-t',
    durSec.toFixed(6),
    '-i',
    filePath,
    '-vf',
    `scale=${PROBE_W}:${PROBE_H},showinfo`,
    '-vsync',
    '0',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'gray',
    'pipe:1'
  );

  const res = spawnSync(ffmpegPath, args, { maxBuffer: 128 * 1024 * 1024 });
  if (res.status !== 0) {
    const errText = (res.stderr || '').toString('utf8').trim();
    throw new Error(`FFmpeg video scan failed on ${filePath}: ${errText.slice(-300)}`);
  }

  const stderr = (res.stderr || '').toString('utf8');
  const raw = res.stdout || Buffer.alloc(0);

  // Extract real pts_time values in presentation order from showinfo output
  const ptsList = [];
  const re = /pts_time:([0-9.+-]+)/g;
  let m;
  while ((m = re.exec(stderr)) !== null) {
    ptsList.push(Number(m[1]));
  }

  const frameSize = PROBE_W * PROBE_H;
  const rawFrames = Math.floor(raw.length / frameSize);
  const frameCount = Math.min(ptsList.length, rawFrames);

  if (frameCount < 3) {
    return { found: false, reason: `too few frames decoded (${frameCount})` };
  }

  const frames = [];
  for (let i = 0; i < frameCount; i++) {
    const base = i * frameSize;
    let sum = 0;
    for (let j = 0; j < frameSize; j++) {
      sum += raw[base + j];
    }
    frames.push({ ptsMs: ptsList[i] * 1000, luma: sum / frameSize });
  }

  // Median luma is a robust baseline even if a bright flash occupies several frames
  const sortedLuma = frames.map((f) => f.luma).sort((a, b) => a - b);
  const baseline = sortedLuma[Math.floor(sortedLuma.length / 2)];
  const peakFrame = frames.reduce((best, f) => (f.luma > best.luma ? f : best), frames[0]);
  const jump = peakFrame.luma - baseline;

  if (jump < minJump) {
    return {
      found: false,
      baseline: Number(baseline.toFixed(1)),
      peakLuma: Number(peakFrame.luma.toFixed(1)),
      jump: Number(jump.toFixed(1)),
      reason: `no bright flash detected (luma jump ${jump.toFixed(1)} < ${minJump})`,
    };
  }

  // First frame crossing 50% of the jump above baseline = flash onset
  const threshold = baseline + jump * 0.5;
  const onsetFrame = frames.find((f) => f.luma >= threshold) || peakFrame;
  return {
    found: true,
    onsetMs: onsetFrame.ptsMs,
    baseline: Number(baseline.toFixed(1)),
    peakLuma: Number(peakFrame.luma.toFixed(1)),
    jump: Number(jump.toFixed(1)),
    frameCount,
  };
}

function measureMic(ffmpegPath, ffprobePath, filePath, windowSec) {
  if (!fs.existsSync(filePath)) throw new Error(`mic file not found: ${filePath}`);
  const info = probeMedia(ffprobePath, filePath);
  if (!info.hasAudio) throw new Error(`mic file has no audio track: ${filePath}`);

  const win = Math.min(windowSec, Math.max(0.5, info.durationSec));
  const startPcm = decodeWindowPcm(ffmpegPath, filePath, 0, win);
  const startRes = findAudioTransientOnsetMs(startPcm);

  const endWinStartSec = Math.max(0, info.durationSec - win);
  const endPcm = decodeWindowPcm(ffmpegPath, filePath, endWinStartSec, win);
  const endRes = findAudioTransientOnsetMs(endPcm);

  return {
    info,
    startMs: startRes.found ? startRes.onsetMs : null,
    endMs: endRes.found ? endWinStartSec * 1000 + endRes.onsetMs : null,
  };
}

function measureVideo(ffmpegPath, ffprobePath, filePath, label, windowSec, minJump) {
  if (!fs.existsSync(filePath)) throw new Error(`${label} file not found: ${filePath}`);
  const info = probeMedia(ffprobePath, filePath);
  if (!info.hasVideo) throw new Error(`${label} file has no video track: ${filePath}`);

  const win = Math.min(windowSec, Math.max(0.5, info.durationSec));
  const startFlash = scanVideoFlashMs(ffmpegPath, filePath, 0, win, minJump);

  const endWinStartSec = Math.max(0, info.durationSec - win);
  const endFlash = scanVideoFlashMs(ffmpegPath, filePath, endWinStartSec, win, minJump);

  return { label, info, startFlash, endFlash };
}

function reportComparison(label, vid, mic, limitMs) {
  console.log(`\n=== ${label} VIDEO (real pts_time) vs MIC audio (limit ±${limitMs} ms) ===`);
  console.log(
    `  Track check: hasVideo=${vid.info.hasVideo}, hasAudio=${vid.info.hasAudio}${
      label === 'camera' && vid.info.hasAudio
        ? ' (NOTE: in trial.js this is a CLONED copy of the mic stream, not camera hardware audio)'
        : ''
    }`
  );

  if (!vid.startFlash.found || !vid.endFlash.found) {
    if (!vid.startFlash.found) console.log(`  Start flash: NOT FOUND (${vid.startFlash.reason})`);
    if (!vid.endFlash.found) console.log(`  End flash:   NOT FOUND (${vid.endFlash.reason})`);
    console.log('  Result: MANUAL CHECK REQUIRED (use frame-by-frame inspection for non-flash claps)');
    return false;
  }
  if (mic.startMs === null || mic.endMs === null) {
    console.log('  Mic onset: NOT FOUND in start or end window.');
    console.log('  Result: FAIL');
    return false;
  }

  const startOffsetMs = vid.startFlash.onsetMs - mic.startMs;
  const endOffsetMs = vid.endFlash.onsetMs - mic.endMs;
  const driftMs = endOffsetMs - startOffsetMs;
  const pass =
    Math.abs(startOffsetMs) <= limitMs &&
    Math.abs(endOffsetMs) <= limitMs &&
    Math.abs(driftMs) <= limitMs;

  console.log(
    `  Start: video=${vid.startFlash.onsetMs.toFixed(2)} ms (luma jump +${vid.startFlash.jump}), mic=${mic.startMs.toFixed(2)} ms -> offset=${startOffsetMs >= 0 ? '+' : ''}${startOffsetMs.toFixed(2)} ms`
  );
  console.log(
    `  End:   video=${vid.endFlash.onsetMs.toFixed(2)} ms (luma jump +${vid.endFlash.jump}), mic=${mic.endMs.toFixed(2)} ms -> offset=${endOffsetMs >= 0 ? '+' : ''}${endOffsetMs.toFixed(2)} ms`
  );
  console.log(`  Drift: ${driftMs >= 0 ? '+' : ''}${driftMs.toFixed(2)} ms`);
  console.log(`  Result: ${pass ? 'PASS' : 'FAIL'}`);
  return pass;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.cam || !opts.mic) {
    console.error(
      'Usage: node prototypes/iso-recording-trial/measure-sync.mjs --cam=<path> --mic=<path> [--desktop=<path>] [--window-sec=10] [--limit-ms=40] [--min-jump=25]'
    );
    process.exit(1);
  }
  const ffmpegPath = findFfmpeg();
  const ffprobePath = findFfprobe(ffmpegPath);

  const mic = measureMic(ffmpegPath, ffprobePath, opts.mic, opts.windowSec);
  const cam = measureVideo(ffmpegPath, ffprobePath, opts.cam, 'camera', opts.windowSec, opts.minJump);
  const results = [reportComparison('camera', cam, mic, opts.limitMs)];

  if (opts.desktop) {
    const desktop = measureVideo(ffmpegPath, ffprobePath, opts.desktop, 'desktop', opts.windowSec, opts.minJump);
    results.push(reportComparison('desktop', desktop, mic, opts.limitMs));
  }

  process.exit(results.every(Boolean) ? 0 : 1);
}

main();
