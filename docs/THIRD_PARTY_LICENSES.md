# MyStudio — Third-Party Licenses, Source Offer & Compliance Audit (Batch 13, Stage 13D)

**Updated:** 27 December 2026  
**Scope:** Desktop app (`desktop/`), bundled FFmpeg 8.1, Electron/Chromium, on-demand `whisper.cpp` + `ggml-small`, VC++ runtime assessment, and H.264 patent licensing check.  
*No application code was changed during this audit. This document is engineering compliance documentation, not legal advice.*

---

## 1. Actionable Red Flags (Fix Before Building a Public Installer)

1. **Stale GPLv3 `@ffmpeg-installer/*` in root `package-lock.json` & `node_modules/`:**
   - `desktop/package.json` no longer lists `@ffmpeg-installer/ffmpeg`, **but** root `package-lock.json` still has `desktop -> @ffmpeg-installer/ffmpeg` (pulling `@ffmpeg-installer/win32-x64@4.1.0`, **`GPLv3`**), and `node_modules/@ffmpeg-installer/win32-x64` is still present on disk.
   - **Action:** Run `npm install` cleanly / prune stale `@ffmpeg-installer` packages before packaging so zero GPLv3 binaries enter the installer.
2. **Bundled FFmpeg `libopenh264` is self-compiled (NOT Cisco's binary):**
   - Cisco's Via LA (MPEG LA) H.264 royalty coverage applies **only** to Cisco's official runtime-downloaded binary, **not** to `libopenh264` compiled inside BtbN's FFmpeg. See Section 7.
3. **Matching FFmpeg source tarball not yet archived locally:**
   - `.cache/ffmpeg-lgpl/` contains the pinned **binary** zip (`ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip`), not the corresponding FFmpeg source tarball. See Section 4.
4. **13 npm packages in `package-lock.json` report `MISSING` license metadata** (mostly workspace packages + 4 old transitive `passport-*`/`pause`/`xtraverse` packages from `backend/`). See Section 2.

---

## 2. npm Dependencies (Direct + All 759 Transitive Packages in `package-lock.json`)

**Direct `desktop/` runtime dependencies (`desktop/package.json`):**
| Package | Version | Declared License |
|---|---|---|
| `lucide-react` | `^1.31.0` | ISC |
| `pdfjs-dist` | `^6.2.108` | Apache-2.0 |
| `react` | `^19.2.8` | MIT |
| `react-dom` | `^19.2.8` | MIT |
| `uuid` | `^14.0.1` | MIT |

**All 759 packages across root `package-lock.json` (summary by SPDX/metadata):**
- `MIT`: 591
- `ISC`: 57
- `MPL-2.0`: 24
- `BSD-3-Clause`: 17
- `Apache-2.0`: 17
- `BSD-2-Clause`: 9
- `BlueOak-1.0.0`: 8
- `GPLv3`: 6 (`@ffmpeg-installer/linux-arm`, `linux-arm64`, `linux-ia32`, `linux-x64`, `win32-ia32`, `win32-x64` — **stale lockfile entry; must prune before release!**)
- `LGPL-2.1`: 2 (`@ffmpeg-installer/ffmpeg@1.1.0`, `@ffmpeg-installer/darwin-x64@4.1.0` — stale lockfile entry)
- `(LGPL-2.0 or MIT)`: 1 (`xmldom@0.1.31`, pulled by `xtraverse` — transitive)
- `Python-2.0`: 1, `CC-BY-4.0`: 1, `0BSD`: 1, `WTFPL`: 1, dual/compound MIT/ISC/BSD/MPL/Apache/CC0/WTFPL: 7
- `https://git.ffmpeg.org/gitweb/ffmpeg.git/blob_plain/HEAD:/LICENSE.md`: 1
- `MISSING`: 13 (internal workspace links: `backend`, `client`, `desktop`, `shared`, `website`, `@video-studio/backend`, `@video-studio/shared`, `mystudioadmin-admin`; plus 4 transitive packages: `passport-strategy@1.0.0`, `passport-twitch-new@0.0.3`, `pause@0.0.1`, `xtraverse@0.1.0` — **not confirmed in lockfile metadata**).

> Note: `engine/third_party/ffmpeg` contains GPLv3 headers/libs only and is **confirmed NOT shipped** by `desktop/package.json` (`build.files` / `build.extraResources`).

---

## 3. Electron & Chromium Notices

- **Electron version:** `43.4.0`
- **Local license files verified present:**
  - `node_modules/electron/LICENSE` (`1,096` bytes, MIT)
  - `node_modules/electron/dist/LICENSE` (`1,096` bytes, MIT)
  - `node_modules/electron/dist/LICENSES.chromium.html` (`20,313,957` bytes — full third-party Chromium, V8, BoringSSL, Skia, ICU, and bundled OSS notices)
- **Compliance requirement:** Ship `LICENSE` and `LICENSES.chromium.html` (electron-builder includes Electron's runtime notices in `dist/win-unpacked/`, verify they remain in the final NSIS install folder during Stage 13C).

---

## 4. Bundled FFmpeg 8.1 (LGPL v3) — Build Flags, Libraries & Matching Source Recipe

- **Source:** BtbN/FFmpeg-Builds, stable branch **`n8.1`**, tag **`autobuild-2026-12-25-12-42`**
- **Version:** `n8.1.4-49-gaa9f7a5289-20261225`
- **License:** **LGPL v3** (`--enable-version3`, **NO** `--enable-gpl`; `desktop/resources/ffmpeg/LICENSE.txt` = `7,651` bytes)
- **Binary Archive (archived locally in `.cache/ffmpeg-lgpl/`):**
  - `ffmpeg-n8.1.4-49-gaa9f7a5289-win64-lgpl-8.1.zip` (`163.4 MB`)
  - SHA-256: `0961b84d1fc7d641b657b072184504d3c73ee19bc60560ce7fbfe278a5b1e875`
- **Explicitly DISABLED GPL libraries:**
  `--disable-libx264`, `--disable-libx265`, `--disable-libxavs2`, `--disable-libxvid`, `--disable-libvidstab`, `--disable-librubberband`, `--disable-frei0r`, `--disable-avisynth`, `--disable-libdavs2`, `--disable-libfdk-aac`, `--disable-libzvbi`, `--disable-whisper`.
- **Every `--enable-lib*` / external library compiled into `ffmpeg.exe` (extracted from `-version`):**
  - **Text / Subtitles / Shaping:** `libass`, `libharfbuzz`, `libfribidi`, `libfreetype`, `fontconfig`, `libxml2`, `iconv`
  - **Video Codecs / Acceleration:** `libopenh264`, `libaom`, `libdav1d`, `librav1e`, `libsvtav1`, `libvpx`, `libtheora`, `libwebp`, `libjxl`, `libopenjpeg`, `libkvazaar`, `libvvenc`, `liboapv`, `libuavs3d`, `liblcevc-dec`, `amf`, `ffnvcodec`, `cuda-llvm`, `libvpl`, `vulkan`, `libplacebo`, `libshaderc`, `opencl`
  - **Audio Codecs / Resampling:** `libopus`, `libvorbis`, `libmp3lame`, `libtwolame`, `libopencore-amrnb`, `libopencore-amrwb`, `libsoxr`, `libopenmpt`, `libgme`, `openal`
  - **Image / Color / Filters / Network / System:** `libzimg`, `libvmaf`, `lcms2`, `librsvg`, `libbluray`, `libaribb24`, `libaribcaption`, `chromaprint`, `gmp`, `lzma`, `zlib`, `libsnappy`, `librist`, `libsrt`, `libssh`, `libzmq`, `lv2`, `sdl2`, `schannel`
- **Matching Source Code & Build Recipe (LGPL v3 requirement):**
  - **FFmpeg source commit:** `aa9f7a5289` on branch `release/8.1` — https://github.com/FFmpeg/FFmpeg/tree/aa9f7a5289
  - **Exact build scripts:** https://github.com/BtbN/FFmpeg-Builds/tree/autobuild-2026-12-25-12-42
  - **Reproduce on Linux/Docker:**
    ```bash
    git clone --branch autobuild-2026-12-25-12-42 https://github.com/BtbN/FFmpeg-Builds.git
    cd FFmpeg-Builds
    ./build.sh win64 lgpl 8.1
    ```
  - **Action required before public release:** Download and archive the exact `release/8.1` (`aa9f7a5289`) source snapshot + the `autobuild-2026-12-25-12-42` scripts (and SHA-256 checksums) so you can fulfill LGPL v3 corresponding-source obligations for at least 3 years (or provide them directly alongside releases).
  - **Not individually confirmed here:** Exact upstream license text of every single minor library inside BtbN's static build (e.g. exact patch versions pinned in BtbN's `scripts.d/` for `libaribb24`, `liboapv`, `libuavs3d`, `libvvenc`, etc.) — verify BtbN's `autobuild-2026-12-25-12-42` release notes/scripts before commercial distribution.

---

## 5. On-Demand `whisper.cpp` & `ggml-small` Model

*Downloaded on demand to `userData/whisper/`; NEVER bundled in the installer or committed to Git.*

- **`whisper.cpp` (`b5907`):**
  - License: **MIT** (`https://github.com/ggml-org/whisper.cpp/releases/tag/b5907`)
  - Archive: `whisper-bin-x64.zip` (`9,168,428` bytes), SHA-256 `ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b`
  - Contains `whisper-cli.exe` plus `ggml*.dll`, `llama.dll`, `parakeet.dll`, `SDL2.dll` (zlib license), `whisper.dll` — all hashed into `userData/whisper/bin-manifest.json`.
- **`ggml-small.bin` model:**
  - Repo: `ggerganov/whisper.cpp`, revision `5359861c739e955e79d9a303bcbc70fb988958b1`
  - Size: `487,601,967` bytes, SHA-256 `1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b`
  - Upstream OpenAI Whisper weights license: **MIT** (converted to GGML format by `ggerganov/whisper.cpp`).
- **Not confirmed:** Exact third-party license text inside `whisper-bin-x64.zip` for optional bundled tools we do not invoke (`parakeet.dll`, `llama.dll`).

---

## 6. VC++ Runtime: App-Local DLL Deployment Assessment (Not Added Yet)

For `whisper-cli.exe` on clean Windows PCs that lack the Visual C++ 2015–2022 Redistributable (x64):

### Which DLLs Are Needed (x64)
- `vcruntime140.dll`
- `vcruntime140_1.dll` *(required for 64-bit MSVC builds since VS 2019 16.3+)*
- `msvcp140.dll` *(and `msvcp140_1.dll` / `concrt140.dll` only if imported by `whisper-cli.exe` — confirm with `dumpbin /dependents` before adding)*
- Universal CRT (`ucrtbase.dll` / `api-ms-win-crt-*.dll`) is already built into supported Windows 10 and Windows 11.

### License Situation (Official Microsoft Rules)
- **Redistribution rights** for app-local MSVC DLLs are granted **only to licensed users of Visual Studio** (Community, Professional, or Enterprise qualifying under Microsoft's Visual Studio *Distributable Code* terms).
- DLLs **must be copied unmodified** straight from your Visual Studio `VC\redist\MSVC\<ver>\x64\Microsoft.VC14x.CRT\` folder (never renamed, never pulled from pre-release/preview toolsets, never scraped from random DLL sites).
- **Servicing trade-off:** Microsoft **recommends central deployment** (`vc_redist.x64.exe`, ~13.9–25 MB, requires admin/UAC) because Windows Update automatically patches security fixes. With **app-local deployment**, **MyStudio assumes full responsibility** for tracking and shipping patched DLL updates.
- **If you do not hold a qualifying Visual Studio license:** do **not** redistribute either the DLLs or `vc_redist.x64.exe` — instead detect exit code `0xC0000135` (`STATUS_DLL_NOT_FOUND`) and show a clear button opening Microsoft's official download page.

### Impact on `userData/whisper/bin-manifest.json`
- Today, `writeExtractedBinaryManifest()` hashes **every `.exe` and `.dll`** inside `userData/whisper/bin/`, and `verifyExtractedBinaries()` fails if any listed file is missing or altered.
- If app-local VC++ DLLs are added next to `whisper-cli.exe`:
  1. **Option 1 (Recommended if adopted):** Record the pinned VC++ DLL SHA-256 hashes in `bin-manifest.json` (or a separate pinned `vc-runtime-manifest.json`) so integrity checking stays strict and tamper-evident.
  2. **Do not** copy them *untracked* into `bin/Release/` before `writeExtractedBinaryManifest()` runs unless their exact source hashes are pinned and verified first.

---

## 7. H.264 Patent Licensing Check (For Legal Review Before Commercial Release)

| Encoder Path | Patent / Royalty Status | Key Risk / Rule |
|---|---|---|
| **`libopenh264` (compiled inside BtbN FFmpeg)** | **NOT covered by Cisco's royalty-free grant.** | Source license is BSD-2, **but** Cisco pays Via LA (MPEG LA) royalties *only* for Cisco's official runtime-downloaded binary module (with separate download + user toggle + AVC notice). Static/bundled self-compiled OpenH264 carries full H.264/AVC patent exposure. |
| **`h264_mf` (Windows Media Foundation)** | Relies on Microsoft Windows OS built-in encoder. | Generally covered on licensed Windows systems, though legal counsel should verify commercial app obligations if H.264 encoding is a core marketed feature. |
| **`h264_qsv` / `h264_nvenc` / `h264_amf`** | Hardware encoders exposed via Intel/NVIDIA/AMD GPU drivers. | Hardware vendors typically license patents for their silicon/drivers; verify terms for your commercial distribution scale. |
| **Via LA (formerly MPEG LA) H.264/AVC Pool** | Patent pool covering commercial H.264 encoder/decoder distribution. | **Confirm with an IP lawyer** before paid/public distribution whether MyStudio's volume exceeds free-tier thresholds or should switch to Cisco's separate OpenH264 binary download / VP9 / AV1 fallback. |

---

## 8. Items Not Confirmed in This Audit
- Exact upstream license files/versions for every individual static sub-library inside BtbN's `autobuild-2026-12-25-12-42` archive.
- License texts of the 4 old transitive `backend/` packages flagged `MISSING` in `package-lock.json` (`passport-strategy`, `passport-twitch-new`, `pause`, `xtraverse`).
- Whether `whisper-cli.exe` imports `msvcp140_1.dll` / `concrt140.dll` in addition to `vcruntime140.dll`, `vcruntime140_1.dll`, and `msvcp140.dll` (requires `dumpbin /dependents` on the extracted exe).
- Commercial H.264/AVC patent obligations (requires legal counsel, not engineering verification).
