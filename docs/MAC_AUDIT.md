# MyStudio — macOS Compatibility Audit

**Date:** 28 December 2026  
**Scope:** Read-only audit of current `main` (Windows-first target). No macOS hardware testing was performed from this Windows workspace.  
**Development note:** Homebrew FFmpeg on macOS is typically GPL-enabled (`libx264`). It is for **local development testing only** — never bundle or ship a GPL FFmpeg binary.

## Summary Matrix

| Area | Status | Priority | Details |
|---|---|---|---|
| **Startup** | **Unverified** | High | Electron main/renderer should boot, and `originMigration.ts` is safely guarded on `isPackaged`. Native `VideoStudioEngine.node` is missing and logs a non-fatal load error. `window-all-closed` quits on non-`darwin` (follows macOS convention). |
| **Mic / Camera / Screen Permissions** | **Unverified** | Critical | `desktop/electron/main.ts` registers `setPermissionCheckHandler` / `setPermissionRequestHandler` and `package.json` includes `extendInfo` (`NSCameraUsageDescription`, `NSMicrophoneUsageDescription`, `NSScreenCaptureUsageDescription`, `NSAppleEventsUsageDescription`), **but** macOS `systemPreferences.askForMediaAccess` and `getMediaAccessStatus('screen')` flows were never tested live (and unsigned dev Electron binaries can lose TCC permission across rebuilds). |
| **Studio Sources** | **Unverified** | High | Web/Chromium camera, mic, screen share, and MediaPipe virtual background (`@mediapipe/tasks-vision`, Apache-2.0) should run via WebRTC/WASM, but macOS GPU/Metal WebGL performance and desktop-audio loopback capture (macOS lacks Windows WASAPI loopback natively) are unverified. |
| **Recording (Studio + Voiceover)** | **Unverified** | High | Studio recording (`MediaRecorder` -> FFmpeg save) and Editor Voiceover (`voiceoverIpc.ts`, single shared mic stream + `convertOrRecoverWebmToWav`) use cross-platform Web APIs + `path.join`, but depend on a working macOS FFmpeg binary and mic TCC permission. |
| **Streaming (RTMP)** | **Unverified** | Medium | `streamingIpc.ts` spawns `getFfmpegPath()` with cross-platform `spawn`. Requires a macOS FFmpeg binary and has not been tested against a real RTMP endpoint on macOS. |
| **Import / Preview** | **Works (code) / Unverified (runtime)** | Medium | `editorIpc.ts` uses `path.join` and safe `execFile` args without shell interpolation. Playback uses HTML5 `<video>`/`<audio>`/`<canvas>`. Depends on a working macOS FFmpeg binary for probing, thumbnails, and waveforms. |
| **Export (MP4 & GIF)** | **Unverified (fixed in working tree)** | Critical | Previously **broken** (`Encoder not found` for all 5 Windows encoders: `qsv`/`nvenc`/`amf`/`mf`/`libopenh264`). Working tree adds `MACOS_H264_ENCODER_CHAIN = ['h264_videotoolbox', 'libopenh264']` for `process.platform === 'darwin'` and logs/reports the resolved `ffmpegPath`. **Still needs live macOS test.** GIF uses 2-pass `palettegen`/`paletteuse` and should work if macOS FFmpeg is installed. |
| **Captions (`whisper.cpp`)** | **Broken** | High | `desktop/electron/whisperConfig.ts` pins **Windows-only** `whisper-bin-x64.zip` (`whisper-cli.exe` + Windows DLLs). On macOS, one-click runtime download/transcription cannot run until a macOS binary/build is pinned and verified. SRT/VTT export of already-present transcript words works cross-platform. |
| **Fonts (Hindi / Titles / End Screen)** | **Broken (parity)** | Medium | Preview and ASS export prioritize `Nirmala UI` (a Windows system font not installed on macOS). macOS falls back to system fonts (e.g., `Kohinoor Devanagari` / `Helvetica`), so Devanagari rendering, sizing, and line breaks can differ from Windows. |
| **File Paths** | **Works (code) / Unverified (runtime)** | Low | Core IPC and export code use `path.join`, `app.getPath('documents')` / `userData` / `os.tmpdir()`, and safe `execFile` / `spawn` argument arrays. Watch out for ASS filter escaping (`subtitles.ts`) and paths containing colons, spaces, or apostrophes on macOS. |
| **Shortcuts & Window Controls** | **Broken (polish)** | Low | `EditorWorkspace.tsx` listeners already check `e.ctrlKey \|\| e.metaKey` (so `Cmd+Z` / `Cmd+Shift+Z` / `Cmd+B` work), **but** UI hints still display Windows text (`Ctrl+Z`). Header/window chrome uses custom Windows-style minimize/maximize/close controls alongside macOS traffic lights if configured. |
| **Packaging & FFmpeg Setup** | **Broken** | High | `desktop/scripts/setup-ffmpeg.mjs` is Windows-only (`win64-lgpl` zip). `desktop/package.json` `build.mac` targets `dmg`/`zip`, **but** does not bundle a macOS FFmpeg binary, has no Apple Developer code signing or notarization configured, and lists `../engine/build/Release/VideoStudioEngine.node` (Windows native binary) in `extraResources`. |

## Which FFmpeg macOS Uses
In `desktop/electron/main.ts` (`getFfmpegPath()`), macOS checks in this exact order:
1. `/opt/homebrew/bin/ffmpeg` (Homebrew on Apple Silicon)
2. `/usr/local/bin/ffmpeg` (Homebrew on Intel Mac)
3. `/usr/bin/ffmpeg`
4. `'ffmpeg'` resolved from `$PATH`

Check what is installed on a Mac before testing:
```bash
which ffmpeg
ffmpeg -version | head -n 3
ffmpeg -encoders | grep -E "h264_videotoolbox|libopenh264"
```
If neither `h264_videotoolbox` nor `libopenh264` appears, MP4 export will fail with `Encoder not found`. **Do not ship or commit Homebrew's GPL FFmpeg binary.**

## Priority Summary
- **Critical:** Verify live MP4 export using `h264_videotoolbox`; verify macOS Camera, Microphone, and Screen Recording TCC permissions.
- **High:** Fix/pin macOS `whisper.cpp` binary (currently Windows-only); add macOS FFmpeg dev setup documentation/script (LGPL-safe before any shipping); test startup, Studio sources, recording, and `VideoStudioEngine.node` packaging warning.
- **Medium:** Verify real RTMP streaming on macOS; verify Hindi/English font fallback parity (`Nirmala UI` vs macOS system font); test media import/preview/waveforms.
- **Low:** Update `Ctrl+Z` labels to `Cmd+Z` on macOS; align macOS window controls; test tricky file paths (spaces/apostrophes).

## Short Test Checklist for Your Friend (macOS)
1. **Install & FFmpeg check:**
   - Run `git pull`, `npm install`, and confirm `ffmpeg -encoders | grep h264_videotoolbox` shows `h264_videotoolbox`.
   - Launch `npm run dev:desktop`. Confirm the app opens cleanly with no crash.
2. **Permissions & Studio:**
   - Grant Camera, Microphone, and Screen Recording permissions in **System Settings → Privacy & Security** when prompted.
   - Add a camera source and screen capture source; verify live preview renders (and check virtual background if testing PR #18).
   - Switch **Studio → Video Editor → Studio → Video Editor** and confirm imported media, timeline clips, and undo history are preserved (and playback pauses in Studio).
3. **Editor Import, Voiceover & Titles:**
   - Import a short MP4 video; verify thumbnail, waveform, and smooth audio/video playback.
   - Record a 5-second voiceover in the **Voice** tab; confirm the waveform is visible, it plays back with sound, and switching to Studio is blocked while recording.
   - Add a title with both English and Hindi text (`नमस्ते MyStudio`); note any font or wrapping differences.
4. **Export (MP4 & GIF):**
   - Open **Export Video**; confirm the green encoder line says `Encoder chain (macOS): VideoToolbox → OpenH264`.
   - Export an MP4 and confirm it finishes and plays back in QuickTime with synced audio and visible titles.
   - Export a short GIF (under 15 seconds) and confirm it plays cleanly.
   - Send back the exact error text (including the `(ffmpeg: ...)` path) if anything fails.
5. **Known expected failures (do not report as new bugs):**
   - Auto-captions (`whisper.cpp`) download/run is Windows-only for now.
   - `npm --prefix desktop run setup:ffmpeg` is Windows-only for now.
   - `VideoStudioEngine.node` missing warning in console is expected.
