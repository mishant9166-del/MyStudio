# Batch 2 — Preview Engine Trial (Extended)

**Date:** 26 December 2026  
**Target Platform:** Windows 10/11 (Electron 43.4.0, React 19, TypeScript)  
**Prototype:** [index.html](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/preview-engine/index.html) + [trial.js](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/preview-engine/trial.js)  
**Status:** Waiting for your test results on a 30-minute recording. **Batch 3 has NOT been started.**

---

## 1. Pass / Fail Limits (Defined Before Testing)

| Test Metric | Pass Limit | Fail Condition |
| :--- | :--- | :--- |
| **Playback smoothness** | &ge; 28 fps (30 fps source) / &ge; 55 fps (60 fps source) | Below threshold |
| **Dropped frames** | **&lt; 1%** | &ge; 1% |
| **Playback freezes** | **No freeze &gt; 0.5 s (500 ms)** on **presented video frames (`requestVideoFrameCallback`)** (also tracked via `rAF` UI loop) | Any video frame gap &gt; 500 ms |
| **Memory (JS Heap)** | &le; 500 MB | &gt; 500 MB |
| **Total process memory (30 min)** | **Stable over 30 minutes** (verify in Windows Task Manager) | Steady upward growth / leak |
| **Overlay audio drift @ 1 min** | &le; &plusmn;40 ms | &gt; &plusmn;40 ms |
| **Overlay audio drift @ 10 min** | &le; &plusmn;40 ms | &gt; &plusmn;40 ms |
| **Overlay audio drift @ 30 min** | &le; &plusmn;40 ms | &gt; &plusmn;40 ms |
| **50 quick cuts — avg error** | &le; 1.0 frame | &gt; 1.0 frame |
| **50 quick cuts — worst-case error** | &le; 2.0 frames | &gt; 2.0 frames |
| **50 quick cuts — avg latency** | **&le; 50 ms** | &gt; 50 ms |
| **50 quick cuts — max latency** | **&le; 100 ms** | &gt; 100 ms |
| **Seek benchmark (10x) — avg latency** | &le; 250 ms | &gt; 250 ms |
| **All our recording formats** | **Must open, play, and seek** | Any format fails to open, play, or seek |
| **Decode errors** | 0 errors | Any decode error |

---

## 2. File Formats & Codecs Our App Records

### A. Live capture (`MediaRecorder` in `PreviewArea.tsx:832–837`)
Picks the first supported MIME type in order:
1. `video/x-matroska;codecs=avc1` (MKV / H.264)
2. `video/webm;codecs=h264` (WebM / H.264)
3. `video/webm;codecs=vp9` (WebM / VP9 fallback)

### B. Saved output (FFmpeg in `desktop/electron/main.ts:2145–2220`)
- **Containers:** `.mp4` (default; `.mkv` is `disabled` in `RecordingSettings.tsx`), `.mov`, `.flv`, `.gif`
- **Video codecs:** `h264_nvenc` (NVidia), `h264_qsv` (Intel), `h264_amf` (AMD), `h264_videotoolbox` (macOS), or `libx264` software fallback
- **Audio codec:** `aac` (128 / 160 / 256 kbps presets)
- **Known caveat:** If FFmpeg fails, `main.ts:2196` renames the `.temp.webm` file to the target path (potentially putting WebM/MKV bytes inside a `.mp4` filename).

The prototype runs a **real open, play, and seek test** on files you select via **Select Files to Test (open / play / seek)** (no longer relies on `canPlayType()`).

---

## 3. Where the Existing App Uses Bundled FFmpeg & Whether It Ships

`getFfmpegPath()` in `desktop/electron/main.ts:2114–2134` resolves in order:
1. Windows bundled path: `engine/third_party/ffmpeg/bin/ffmpeg.exe` (dev) or `resources/ffmpeg/bin/ffmpeg.exe` (packaged) — **not present locally**.
2. **`@ffmpeg-installer/ffmpeg`** → `node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe` (2018 build `N-92722-gf22fcd4483`, **`--enable-gpl --enable-version3`**).
3. macOS/Linux system paths (`/opt/homebrew/bin/ffmpeg`, `/usr/local/bin/ffmpeg`, `/usr/bin/ffmpeg`).
4. `ffmpeg` on `PATH`.

**Used in 3 places in `desktop/electron/main.ts`:**
1. **`recording:save-frontend` (L2148, L2199, L2202)** — remuxes/re-encodes the `MediaRecorder` temp file to `.mp4`/`.mkv`/`.mov`/`.flv`/`.gif`.
2. **`streaming:start` (L2327)** — passes `ffmpegPath` to `nativeEngine.startStreaming(...)` when the C++ native engine is present.
3. **`app:get-video-thumbnail` (L2774, L2777)** — extracts a 320px PNG thumbnail and parses `Duration:` from FFmpeg stderr.

**Does it ship in our installer?**
- **Yes, it is bundled into `app.asar`** because `@ffmpeg-installer/ffmpeg` is under `dependencies` (not `devDependencies`) in `desktop/package.json` and `build.files` includes `"node_modules/**/*"`.
- **Two problems with that:**
  1. **License:** It is compiled with **`--enable-gpl --enable-version3`**, which violates `AGENTS.md` (*"No GPL code without my approval"*).
  2. **Packaging:** It is **not** listed in `extraResources` or `asarUnpack`, so Windows normally cannot execute an `.exe` directly from inside `app.asar` in a packaged build.

---

## 4. How to Run Your Extended Test

1. Open [index.html](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/preview-engine/index.html) in Chrome, Edge, or Electron.
2. Select your recording's **Source FPS** (`30` or `60`).
3. Click **1. Load Main 30-Min Video (V1)** and choose a 30-minute recording made by MyStudio.
4. Click **2. Load Overlay Video w/ Audio (V2)** and choose a second video with its own audio track.
5. *(Optional)* Click **3. Optional Second Clip (Cut Target)** so the 50 cuts alternate between two different video files.
6. Check the **Recorded Formats & Codecs** table for any `NO` entries.
7. Click **Run 50-Cut Accuracy Test** — inspect average/max frame error and latency badges.
8. Click **Seek Benchmark (10x)** — inspect average seek latency.
9. Click **Play** and check overlay drift at **01:00**, **10:00**, and **30:00** (use the **Check 01:00 / 10:00 / 30:00** buttons or let it play through).
10. Share the **Pass / Fail Summary** results with me before deciding whether to start Batch 3.
