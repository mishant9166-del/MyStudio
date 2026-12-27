# FFmpeg License & Build Record (LGPL v3)

**Updated:** 26 December 2026

## 1. Pinned Release Details
- **Source:** BtbN/FFmpeg-Builds (stable release branch **`n8.1`**)
- **Pinned Tag:** `autobuild-2026-12-25-12-42`
- **FFmpeg Version:** `n8.1.4-49-gaa9f7a5289-20261225`
- **Archive:** `ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip` (163.4 MB)
- **SHA-256:** `0961b84d1fc7d641b657b072184504d3c73ee19bc60560ce7fbfe278a5b1e875`
- **Download URL:** https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-12-25-12-42/ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip
- **Local Archived Copy:** `.cache/ffmpeg-lgpl/ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip` + `.cache/ffmpeg-lgpl/SHA256SUMS.txt`
- **Runtime Files (Bundled via `extraResources`):**
  - `desktop/resources/ffmpeg/bin/ffmpeg.exe`
  - `desktop/resources/ffmpeg/bin/ffprobe.exe`
  - `desktop/resources/ffmpeg/LICENSE.txt`

## 2. License Summary
- **License:** **LGPL v3** (`--enable-version3`, **NO** `--enable-gpl`)
- Explicitly disabled GPL encoders: `--disable-libx264`, `--disable-libx265`, `--disable-libxavs2`, `--disable-libxvid`, `--disable-libvidstab`, `--disable-librubberband`, `--disable-frei0r`.
- Enabled LGPL H.264 encoders: `h264_nvenc`, `h264_qsv`, `h264_amf`, `h264_mf` (Windows Media Foundation), `libopenh264`.

## 3. Matching Source Reference
- **FFmpeg source commit:** `aa9f7a5289` on branch `release/8.1` — https://github.com/FFmpeg/FFmpeg/tree/aa9f7a5289
- **Build scripts:** https://github.com/BtbN/FFmpeg-Builds/tree/autobuild-2026-12-25-12-42

## 4. Real 1-Second H.264 Encode Verification (This Windows PC)
Tested by encoding a 1-second 640×360 30 fps `testsrc` + 440 Hz `sine` audio clip into `.mp4` with AAC audio:

| Encoder | Result | Output Size |
| :--- | :--- | :--- |
| `h264_nvenc` | FAIL (`Invalid argument` — no compatible NVidia GPU/driver) | — |
| `h264_qsv` | **PASS** (Intel Quick Sync hardware) | 22,833 bytes |
| `h264_amf` | FAIL (`Invalid argument` — no compatible AMD GPU/driver) | — |
| `h264_mf` | **PASS** (Windows Media Foundation H.264) | 35,894 bytes |
| `libopenh264` | **PASS** (LGPL software H.264) | 50,736 bytes |

If **no** H.264 encoder works, `recording:save-frontend` logs and returns an error (`false`) — it does **not** fall back to `mpeg4` and does **not** rename `.temp.webm` to `.mp4`.

## 5. `engine/third_party/ffmpeg` Confirmation
- Left untouched as requested (contains headers/libs/GPLv3 `LICENSE.txt` only, no `bin/ffmpeg.exe`).
- **Confirmed NOT shipped in the Windows installer:** `desktop/package.json` `build.files` includes only `dist/**/*`, `node_modules/**/*`, and `package.json`; `build.extraResources` includes only `VideoStudioEngine.node` and `desktop/resources/ffmpeg`. Neither references `engine/third_party/ffmpeg`.
