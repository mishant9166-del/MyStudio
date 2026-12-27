/**
 * Dev-only smoke test for Batch 9 Stage 9A (NOT shipped in the app).
 * Uses the real compiled Stage 9A modules from desktop/dist/electron/.
 *
 * Usage:
 *   node desktop/scripts/whisper-smoke-test.mjs [options] <audio-or-video-file> [...]
 *
 * Options:
 *   --lang=auto|en|hi                 Language hint passed to whisper-cli (default: auto)
 *   --model=small|large-v3-turbo-q5_0 Model to test (default: app default ggml-small)
 *   --prompt=<text>                   Optional initial prompt passed to whisper-cli (--prompt)
 *   --test-cancel                     Abort the runtime zip download partway, verify cleanup, then retry
 *   --data-dir=<path>                 Where to store runtime/model (default: %APPDATA%/desktop/whisper)
 *   --skip-model                      Only download/verify runtime & DLL check
 */
import { spawn, execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const desktopDir = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);

const { WHISPER_BINARY_CONFIG, WHISPER_LICENSE, WHISPER_MODEL_CONFIG } = require(
  path.join(desktopDir, 'dist', 'electron', 'whisperConfig.js')
);
const {
  buildExtractAudioForWhisperArgs,
  buildWhisperCliArgs,
  downloadFileWithChecksum,
  parseWhisperJsonOutput,
  verifyExtractedBinaries,
  verifyFileSha256,
  writeExtractedBinaryManifest,
} = require(path.join(desktopDir, 'dist', 'electron', 'whisperHelpers.js'));

// Extra comparison model pinned strictly in this dev-only smoke script (does NOT change app default).
const EXTRA_MODELS = {
  'large-v3-turbo-q5_0': {
    name: 'ggml-large-v3-turbo-q5_0',
    fileName: 'ggml-large-v3-turbo-q5_0.bin',
    repo: 'ggerganov/whisper.cpp',
    revision: '5359861c739e955e79d9a303bcbc70fb988958b1',
    url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin',
    sizeBytes: 574_041_195,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
  },
};

function resolveModelConfig(modelKey) {
  if (!modelKey || modelKey === 'small' || modelKey === 'ggml-small') {
    return WHISPER_MODEL_CONFIG;
  }
  const extra = EXTRA_MODELS[modelKey] || EXTRA_MODELS[modelKey.replace(/^ggml-/, '')];
  if (!extra) {
    throw new Error(`Unknown --model value "${modelKey}". Supported: small, large-v3-turbo-q5_0`);
  }
  return extra;
}

function parseArgs(argv) {
  const files = [];
  let lang = 'auto';
  let modelKey = 'small';
  let prompt = '';
  let testCancel = false;
  let skipModel = false;
  let dataDir = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'desktop',
    'whisper'
  );

  for (const arg of argv) {
    if (arg.startsWith('--lang=')) lang = arg.slice('--lang='.length) || 'auto';
    else if (arg.startsWith('--model=')) modelKey = arg.slice('--model='.length) || 'small';
    else if (arg.startsWith('--prompt=')) prompt = arg.slice('--prompt='.length);
    else if (arg === '--test-cancel') testCancel = true;
    else if (arg === '--skip-model') skipModel = true;
    else if (arg.startsWith('--data-dir=')) dataDir = path.resolve(arg.slice('--data-dir='.length));
    else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node desktop/scripts/whisper-smoke-test.mjs [--lang=auto|en|hi] [--model=small|large-v3-turbo-q5_0] [--prompt=<text>] [--test-cancel] [--skip-model] [--data-dir=<path>] <file1> [file2 ...]'
      );
      process.exit(0);
    } else {
      files.push(path.resolve(arg));
    }
  }
  return { files, lang, modelKey, prompt, testCancel, skipModel, dataDir };
}

function findBundledFfmpeg() {
  const candidates = [
    path.join(desktopDir, 'resources', 'ffmpeg', 'bin', 'ffmpeg.exe'),
    path.join(desktopDir, 'resources', 'ffmpeg', 'ffmpeg.exe'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return '';
}

/**
 * Runs a command inside a single Windows PowerShell wrapper using System.Diagnostics.Process
 * so PeakWorkingSet64 is reliably captured from start to exit (even for short runs).
 * Arguments are passed via a temporary UTF-8 JSON file so Devanagari prompts are never mangled.
 */
function runWithPeakMemory(command, args) {
  return new Promise((resolve) => {
    const startMs = Date.now();
    const specDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-proc-spec-'));
    const specPath = path.join(specDir, 'spec.json');
    const stdoutPath = path.join(specDir, 'stdout.txt');
    const stderrPath = path.join(specDir, 'stderr.txt');
    fs.writeFileSync(
      specPath,
      JSON.stringify({ command, args, stdoutPath, stderrPath }),
      'utf8'
    );

    const psScript = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$spec = Get-Content -LiteralPath '${specPath.replace(/'/g, "''")}' -Raw -Encoding UTF8 | ConvertFrom-Json
$psi = New-Object System.Diagnostics.ProcessStartInfo
$psi.FileName = $spec.command
$psi.UseShellExecute = $false
$psi.CreateNoWindow = $true
$psi.RedirectStandardOutput = $true
$psi.RedirectStandardError = $true
$psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8
$psi.StandardErrorEncoding = [System.Text.Encoding]::UTF8
function Quote-Arg([string]$a) {
  if ($a -eq '') { return '""' }
  if ($a -match '[\\s"]') {
    return '"' + ($a -replace '(\\\\+)"', '$1$1\\"' -replace '(\\\\+)$', '$1$1' -replace '"', '\\"') + '"'
  }
  return $a
}
$psi.Arguments = ($spec.args | ForEach-Object { Quote-Arg $_ }) -join ' '
$p = New-Object System.Diagnostics.Process
$p.StartInfo = $psi
[void]$p.Start()
$outTask = $p.StandardOutput.ReadToEndAsync()
$errTask = $p.StandardError.ReadToEndAsync()
$peak = 0L
while (-not $p.HasExited) {
  try {
    $p.Refresh()
    if ($p.PeakWorkingSet64 -gt $peak) { $peak = $p.PeakWorkingSet64 }
  } catch {}
  Start-Sleep -Milliseconds 50
}
try {
  $p.Refresh()
  if ($p.PeakWorkingSet64 -gt $peak) { $peak = $p.PeakWorkingSet64 }
} catch {}
$p.WaitForExit()
[System.IO.File]::WriteAllText($spec.stdoutPath, $outTask.Result, [System.Text.Encoding]::UTF8)
[System.IO.File]::WriteAllText($spec.stderrPath, $errTask.Result, [System.Text.Encoding]::UTF8)
Write-Output ("EXIT_CODE=" + $p.ExitCode)
Write-Output ("PEAK_WS=" + $peak)
`.trim();

    let wrapperOut = '';
    let wrapperErr = '';
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', psScript],
      { windowsHide: true }
    );

    child.stdout?.on('data', (c) => {
      wrapperOut += c.toString('utf8');
    });
    child.stderr?.on('data', (c) => {
      wrapperErr += c.toString('utf8');
    });

    child.on('error', (err) => {
      fs.rmSync(specDir, { recursive: true, force: true });
      resolve({
        ok: false,
        code: null,
        stdout: '',
        stderr: wrapperErr,
        error: err.message,
        elapsedMs: Date.now() - startMs,
        peakWorkingSetBytes: 0,
      });
    });

    child.on('close', () => {
      let stdout = '';
      let stderr = '';
      try {
        if (fs.existsSync(stdoutPath)) stdout = fs.readFileSync(stdoutPath, 'utf8');
        if (fs.existsSync(stderrPath)) stderr = fs.readFileSync(stderrPath, 'utf8');
      } finally {
        fs.rmSync(specDir, { recursive: true, force: true });
      }
      const exitMatch = wrapperOut.match(/EXIT_CODE=(-?\d+)/);
      const peakMatch = wrapperOut.match(/PEAK_WS=(\d+)/);
      const code = exitMatch ? Number(exitMatch[1]) : null;
      const peakWorkingSetBytes = peakMatch ? Number(peakMatch[1]) : 0;
      const ok = code === 0;
      resolve({
        ok,
        code,
        stdout,
        stderr: stderr || wrapperErr,
        error: ok ? undefined : (stderr || wrapperErr).trim() || `Exited with code ${code}`,
        elapsedMs: Date.now() - startMs,
        peakWorkingSetBytes,
      });
    });
  });
}

function formatBytes(bytes) {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatUs(us) {
  return `${(us / 1_000_000).toFixed(3)}s (${us} us)`;
}

async function ensureRuntime({ whisperRoot, binDir, manifestPath, testCancel }) {
  const tempZipPath = path.join(whisperRoot, `${WHISPER_BINARY_CONFIG.assetName}.download`);
  const existing = await verifyExtractedBinaries(binDir, manifestPath, WHISPER_BINARY_CONFIG.sha256);

  if (!testCancel && existing.ok && existing.exePath) {
    console.log(`[runtime] Already verified: ${existing.exePath}`);
    return existing.exePath;
  }

  fs.mkdirSync(whisperRoot, { recursive: true });

  if (testCancel) {
    console.log('[cancel-test] Starting runtime download and aborting partway...');
    const ctrl = new AbortController();
    let aborted = false;
    let maxPct = 0;
    const cancelRes = await downloadFileWithChecksum({
      url: WHISPER_BINARY_CONFIG.url,
      destPath: tempZipPath,
      expectedSha256: WHISPER_BINARY_CONFIG.sha256,
      expectedBytes: WHISPER_BINARY_CONFIG.sizeBytes,
      signal: ctrl.signal,
      onProgress: (pct, rec) => {
        if (pct > maxPct) maxPct = pct;
        if (!aborted && (pct >= 15 || rec >= 1_000_000)) {
          aborted = true;
          console.log(`[cancel-test] Aborting at ${pct}% (${formatBytes(rec)})...`);
          ctrl.abort();
        }
      },
    });
    const partExists = fs.existsSync(`${tempZipPath}.part`);
    const destExists = fs.existsSync(tempZipPath);
    console.log(
      `[cancel-test] Result: ok=${cancelRes.ok}, canceled=${cancelRes.canceled}, error="${cancelRes.error}", maxPct=${maxPct}%, partLeftover=${partExists}, destLeftover=${destExists}`
    );
    if (!cancelRes.canceled || partExists || destExists) {
      throw new Error('Cancel test failed: expected canceled=true and zero leftover files.');
    }
    console.log('[cancel-test] Retrying runtime download to completion...');
  }

  let lastPrintedPct = -1;
  const startMs = Date.now();
  const dl = await downloadFileWithChecksum({
    url: WHISPER_BINARY_CONFIG.url,
    destPath: tempZipPath,
    expectedSha256: WHISPER_BINARY_CONFIG.sha256,
    expectedBytes: WHISPER_BINARY_CONFIG.sizeBytes,
    onProgress: (pct, rec, total) => {
      if (pct >= lastPrintedPct + 20 || pct === 100) {
        lastPrintedPct = pct;
        console.log(`[runtime] Download ${pct}% (${formatBytes(rec)} / ${formatBytes(total)})`);
      }
    },
  });
  if (!dl.ok) {
    throw new Error(`Runtime download failed: ${dl.error}`);
  }
  console.log(`[runtime] Downloaded & SHA-256 verified in ${Date.now() - startMs} ms`);

  fs.rmSync(binDir, { recursive: true, force: true });
  fs.mkdirSync(binDir, { recursive: true });
  try {
    execFileSync('tar', ['-xf', tempZipPath, '-C', binDir], { stdio: 'inherit' });
  } finally {
    if (fs.existsSync(tempZipPath)) fs.unlinkSync(tempZipPath);
  }
  console.log(`[runtime] Temp zip deleted: ${!fs.existsSync(tempZipPath)}`);

  await writeExtractedBinaryManifest(
    binDir,
    manifestPath,
    WHISPER_BINARY_CONFIG.releaseTag,
    WHISPER_BINARY_CONFIG.sha256
  );

  const verified = await verifyExtractedBinaries(binDir, manifestPath, WHISPER_BINARY_CONFIG.sha256);
  if (!verified.ok || !verified.exePath) {
    throw new Error(`Runtime manifest verification failed: ${verified.error}`);
  }
  console.log(`[runtime] Manifest verified: ${verified.exePath}`);
  return verified.exePath;
}

async function checkWindowsRuntimeDlls(exePath) {
  const probe = await runWithPeakMemory(exePath, ['--help']);
  if (probe.code === 3221225781 || probe.code === -1073741515) {
    throw new Error(
      `whisper-cli.exe failed to load a Windows DLL (0xC0000135 / STATUS_DLL_NOT_FOUND). Install Visual C++ 2015-2022 Redistributable (x64) or bundle missing runtime DLLs.`
    );
  }
  console.log(`[dll-check] whisper-cli.exe --help exit code: ${probe.code}`);
  if (!probe.ok) {
    console.log(`[dll-check] stderr: ${probe.stderr}`);
  }
}

async function ensureModel({ modelsDir, modelPath, modelCfg }) {
  const existing = await verifyFileSha256(modelPath, modelCfg.sha256);
  if (existing.ok) {
    console.log(`[model] Already verified: ${modelPath}`);
    return modelPath;
  }

  fs.mkdirSync(modelsDir, { recursive: true });
  let lastPrintedPct = -1;
  const startMs = Date.now();
  const dl = await downloadFileWithChecksum({
    url: modelCfg.url,
    destPath: modelPath,
    expectedSha256: modelCfg.sha256,
    expectedBytes: modelCfg.sizeBytes,
    onProgress: (pct, rec, total) => {
      if (pct >= lastPrintedPct + 10 || pct === 100) {
        lastPrintedPct = pct;
        console.log(`[model] Download ${pct}% (${formatBytes(rec)} / ${formatBytes(total)})`);
      }
    },
  });
  if (!dl.ok) {
    throw new Error(`Model download failed: ${dl.error}`);
  }
  console.log(`[model] Downloaded & SHA-256 verified in ${Date.now() - startMs} ms`);
  return modelPath;
}

async function transcribeOne({ filePath, lang, prompt, exePath, modelPath, modelCfg, ffmpegPath }) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Input file not found: ${filePath}`);
  }

  const tempDir = path.join(os.tmpdir(), `mystudio-whisper-smoke-${crypto.randomUUID()}`);
  const wavPath = path.join(tempDir, 'audio.wav');
  const outBasePath = path.join(tempDir, 'transcript');
  const jsonPath = `${outBasePath}.json`;

  console.log(
    `\n=== Transcribing: ${filePath} (model=${modelCfg.name}, lang=${lang}${prompt ? `, prompt="${prompt}"` : ''}) ===`
  );
  const totalStartMs = Date.now();
  try {
    fs.mkdirSync(tempDir, { recursive: true });
    const ffStart = Date.now();
    execFileSync(ffmpegPath, buildExtractAudioForWhisperArgs(filePath, wavPath), { stdio: 'pipe' });
    const ffMs = Date.now() - ffStart;

    const wArgs = buildWhisperCliArgs({ modelPath, wavPath, outBasePath, language: lang });
    if (prompt) {
      wArgs.push('--prompt', prompt);
    }

    const wRes = await runWithPeakMemory(exePath, wArgs);
    if (!wRes.ok) {
      throw new Error(`whisper-cli.exe failed (code=${wRes.code}): ${wRes.error}`);
    }
    if (!fs.existsSync(jsonPath)) {
      throw new Error('whisper-cli.exe completed without writing JSON output.');
    }

    const jsonText = fs.readFileSync(jsonPath, 'utf8');
    const words = parseWhisperJsonOutput(jsonText, path.basename(filePath));
    const totalMs = Date.now() - totalStartMs;

    console.log(`Time: ffmpeg=${ffMs} ms, whisper=${wRes.elapsedMs} ms, total=${totalMs} ms`);
    console.log(
      `Peak memory (whisper-cli PeakWorkingSet64): ${
        wRes.peakWorkingSetBytes > 0 ? formatBytes(wRes.peakWorkingSetBytes) : 'not captured'
      }`
    );
    console.log(`Transcript text: ${words.map((w) => w.text).join(' ')}`);
    console.log(`Word timestamps (${words.length}):`);
    for (const w of words) {
      console.log(`  [${formatUs(w.sourceStartUs)} -> ${formatUs(w.sourceEndUs)}] ${w.text}`);
    }
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
    console.log(`Temp dir deleted (${tempDir}): ${!fs.existsSync(tempDir)}`);
  }
}

async function main() {
  const { files, lang, modelKey, prompt, testCancel, skipModel, dataDir } = parseArgs(process.argv.slice(2));
  const modelCfg = resolveModelConfig(modelKey);
  const binDir = path.join(dataDir, 'bin');
  const manifestPath = path.join(dataDir, 'bin-manifest.json');
  const modelsDir = path.join(dataDir, 'models');
  const modelPath = path.join(modelsDir, modelCfg.fileName);
  const ffmpegPath = findBundledFfmpeg();

  console.log(`Whisper License: ${WHISPER_LICENSE}`);
  console.log(`Pinned Binary:   ${WHISPER_BINARY_CONFIG.releaseTag} (${WHISPER_BINARY_CONFIG.assetName})`);
  console.log(`Selected Model:  ${modelCfg.name} @ ${modelCfg.revision}`);
  console.log(`Model SHA-256:   ${modelCfg.sha256}`);
  console.log(`Data Dir:        ${dataDir}`);
  console.log(`Bundled FFmpeg:  ${ffmpegPath || '(not found)'}`);

  const exePath = await ensureRuntime({ whisperRoot: dataDir, binDir, manifestPath, testCancel });
  await checkWindowsRuntimeDlls(exePath);

  if (skipModel) {
    console.log('[done] Skipping model download (--skip-model).');
    return;
  }

  await ensureModel({ modelsDir, modelPath, modelCfg });

  if (files.length === 0) {
    console.log('\nNo input files provided. Runtime & model are ready.');
    return;
  }

  if (!ffmpegPath) {
    throw new Error('Bundled FFmpeg not found in desktop/resources/ffmpeg/bin/ffmpeg.exe');
  }

  for (const filePath of files) {
    await transcribeOne({ filePath, lang, prompt, exePath, modelPath, modelCfg, ffmpegPath });
  }
}

main().catch((err) => {
  console.error('\n[ERROR]', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
