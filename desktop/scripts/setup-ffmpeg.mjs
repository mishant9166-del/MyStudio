#!/usr/bin/env node
/**
 * Downloads and verifies the pinned LGPL v3 FFmpeg build used by MyStudio on Windows.
 * Does NOT commit binaries to Git (desktop/resources/ffmpeg/bin/ is gitignored).
 *
 * Usage:
 *   npm --prefix desktop run setup:ffmpeg
 *   node desktop/scripts/setup-ffmpeg.mjs --force
 *   node desktop/scripts/setup-ffmpeg.mjs --archive <path-to-local-zip> --dest <target-dir>
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FFMPEG_PIN = {
  repo: 'BtbN/FFmpeg-Builds',
  tag: 'autobuild-2026-12-25-12-42',
  archiveName: 'ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip',
  url: 'https://github.com/BtbN/FFmpeg-Builds/releases/download/autobuild-2026-12-25-12-42/ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip',
  sha256: '0961b84d1fc7d641b657b072184504d3c73ee19bc60560ce7fbfe278a5b1e875',
  expectedVersionSubstring: 'n8.1.4-49-gaa9f7a5289',
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultDest = path.resolve(__dirname, '../resources/ffmpeg');

function parseArgs(argv) {
  let force = false;
  let dest = defaultDest;
  let archive = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--force') force = true;
    else if (a === '--dest' && argv[i + 1]) dest = path.resolve(argv[++i]);
    else if (a.startsWith('--dest=')) dest = path.resolve(a.slice('--dest='.length));
    else if (a === '--archive' && argv[i + 1]) archive = path.resolve(argv[++i]);
    else if (a.startsWith('--archive=')) archive = path.resolve(a.slice('--archive='.length));
  }
  return { force, dest, archive };
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
  });
}

function downloadHttps(url, destPath, redirects = 0) {
  if (!url.startsWith('https://')) {
    return Promise.reject(new Error(`Refusing non-HTTPS download URL: ${url}`));
  }
  if (redirects > 10) {
    return Promise.reject(new Error('Too many HTTP redirects while downloading FFmpeg.'));
  }
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'MyStudio-Setup' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, url).toString();
        resolve(downloadHttps(nextUrl, destPath, redirects + 1));
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`FFmpeg download failed with HTTP ${res.statusCode} from ${url}`));
        return;
      }
      const total = Number(res.headers['content-length'] || 0);
      let received = 0;
      let lastPct = -1;
      const out = fs.createWriteStream(destPath);
      res.on('data', (chunk) => {
        received += chunk.length;
        if (total > 0) {
          const pct = Math.floor((received / total) * 100);
          if (pct >= lastPct + 10 || pct === 100) {
            lastPct = pct;
            process.stdout.write(`  Downloading FFmpeg LGPL: ${pct}% (${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)\n`);
          }
        }
      });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve()));
      out.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

function findNestedFile(rootDir, targetFileName) {
  const lower = targetFileName.toLowerCase();
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.name.toLowerCase() === lower) return full;
    }
  }
  return null;
}

function checkExistingInstall(dest) {
  const ffmpegExe = path.join(dest, 'bin', 'ffmpeg.exe');
  const ffprobeExe = path.join(dest, 'bin', 'ffprobe.exe');
  const licenseTxt = path.join(dest, 'LICENSE.txt');
  if (!fs.existsSync(ffmpegExe) || !fs.existsSync(ffprobeExe) || !fs.existsSync(licenseTxt)) {
    return false;
  }
  try {
    const versionOut = execFileSync(ffmpegExe, ['-version'], { encoding: 'utf8', windowsHide: true });
    return (
      versionOut.includes(FFMPEG_PIN.expectedVersionSubstring) &&
      !versionOut.includes('--enable-gpl')
    );
  } catch {
    return false;
  }
}

async function main() {
  const { force, dest, archive } = parseArgs(process.argv.slice(2));
  if (process.platform !== 'win32') {
    console.error('setup-ffmpeg currently targets Windows (win64-lgpl build).');
    process.exit(1);
  }

  if (!force && checkExistingInstall(dest)) {
    console.log(`FFmpeg LGPL (${FFMPEG_PIN.expectedVersionSubstring}) is already installed in ${dest}`);
    return;
  }

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mystudio-ffmpeg-setup-'));
  const cleanup = () => {
    try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
  };
  process.on('SIGINT', () => { cleanup(); process.exit(130); });

  try {
    const zipPath = archive ?? path.join(tmpRoot, FFMPEG_PIN.archiveName);
    if (!archive) {
      console.log(`Downloading pinned LGPL FFmpeg build: ${FFMPEG_PIN.archiveName}`);
      console.log(`  Source: ${FFMPEG_PIN.url}`);
      await downloadHttps(FFMPEG_PIN.url, zipPath);
    } else {
      if (!fs.existsSync(archive)) {
        throw new Error(`Provided archive does not exist: ${archive}`);
      }
      console.log(`Using local FFmpeg archive: ${archive}`);
    }

    console.log('Verifying SHA-256 checksum...');
    const actualSha = await sha256File(zipPath);
    if (actualSha !== FFMPEG_PIN.sha256) {
      throw new Error(
        `SHA-256 mismatch for ${path.basename(zipPath)}!\n  Expected: ${FFMPEG_PIN.sha256}\n  Actual:   ${actualSha}`
      );
    }
    console.log(`  Checksum OK: ${actualSha}`);

    const extractDir = path.join(tmpRoot, 'extracted');
    fs.mkdirSync(extractDir, { recursive: true });
    console.log('Extracting archive...');
    execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: 'pipe', windowsHide: true }
    );

    const srcFfmpeg = findNestedFile(extractDir, 'ffmpeg.exe');
    const srcFfprobe = findNestedFile(extractDir, 'ffprobe.exe');
    const srcLicense = findNestedFile(extractDir, 'LICENSE.txt');
    if (!srcFfmpeg || !srcFfprobe || !srcLicense) {
      throw new Error('Archive is missing ffmpeg.exe, ffprobe.exe, or LICENSE.txt.');
    }

    const versionOut = execFileSync(srcFfmpeg, ['-version'], { encoding: 'utf8', windowsHide: true });
    if (versionOut.includes('--enable-gpl')) {
      throw new Error('Refusing FFmpeg binary built with --enable-gpl.');
    }

    const binDir = path.join(dest, 'bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(srcFfmpeg, path.join(binDir, 'ffmpeg.exe'));
    fs.copyFileSync(srcFfprobe, path.join(binDir, 'ffprobe.exe'));
    fs.copyFileSync(srcLicense, path.join(dest, 'LICENSE.txt'));

    console.log(`Installed pinned LGPL FFmpeg into ${dest}`);
    console.log(`  ${versionOut.split(/\r?\n/)[0]}`);
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error(`\n[setup-ffmpeg] ERROR: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
