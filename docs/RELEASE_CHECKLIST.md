# MyStudio — Release & Stage 13B Regression Checklist

**Status:** Automated tests **124/124 passing**; installer built (`desktop/dist/My Studio Setup 0.0.0.exe`). Manual & long-duration hardware checks below remain **PENDING** until executed on real hardware (no results fabricated).

---

## 1. Live Studio Regression Checklist
- [ ] **Scenes:** create, rename, switch, reorder, delete scenes; confirm they survive an app restart.
- [ ] **Sources:** add/toggle/resize Camera, Desktop, Image, PDF, PowerPoint, YouTube URL, Web Source URL, Text, Lower Third, Time, Draw, and Blur.
- [ ] **Recording:** start, pause, resume, stop; confirm audio + video present and saved cleanly.
- [ ] **Audio:** verify mic, video file sources, YouTube/Web sources, and optional Desktop Audio loopback (off by default); test device select, volume, mute/solo, and zero echo/doubling.
- [ ] **Streaming:** start/stop RTMP stream from the Streaming button; verify status updates, reconnect notice, and concurrent recording unaffected.
- [ ] **Global hotkey:** confirm `Ctrl+Shift+M` triggers even when unfocused (or warns clearly if registration fails).

## 2. Deferred Long-Duration & Real-Hardware Checks (Stage 13B)
- [ ] **30-minute editor preview:**
  - Drift at 1 min, 10 min, and 30 min: `≤ 40 ms` (overlay video + own audio)
  - 50 quick cuts (including close cuts): latency avg `≤ 50 ms`, max `≤ 100 ms`
  - Dropped frames `< 1%`, no freeze `> 0.5 s` (`requestVideoFrameCallback`), total process memory stable over 30 min
  - All recorded formats open, play, and seek cleanly
- [ ] **60-minute recording & forced-close recovery:**
  - Full 60-min recording completes with stable memory and all audio sources audible
  - Force-close (`taskkill /F`) mid-recording → restart → recovery dialog restores playable partial file
- [ ] **Real RTMP streaming (30 min, unlisted YouTube or similar):**
  - Watch & listen on a second device (picture + mic + YouTube + video sources)
  - Disconnect internet for ~10 s → reconnect → confirm stream resumes
  - Minimize window → confirm video keeps moving
  - Watch CPU, memory, and bitrate warnings over 30 min
  - Stop both → verify recording has sound, sync, and no gaps
  - Confirm `%APPDATA%\desktop\logs\mystudio.log` contains **no stream key**
- [ ] **ISO Recording Trial (DEFERRED — ISO stays OFF):**
  - 2-min practice run + 30-min 1/2/4-source run using `prototypes/iso-recording-trial/index.html` and `measure-sync.mjs` (sync `≤ 40 ms`, CPU/GPU/RAM/disk recorded in `docs/BATCH7_STAGE1_TRIAL.md`).

## 3. Packaged Installer Checks (Stage 13C)
- [ ] Install `desktop/dist/My Studio Setup 0.0.0.exe` on another PC or clean Windows user account.
- [ ] App opens cleanly via `app://mystudio`.
- [ ] Scenes, sources, and settings persist across app restart.
- [ ] Media playback works via `mystudio-media://`.
- [ ] Saved editor project reopens cleanly after restart.
- [ ] `whisper.cpp` + `ggml-small` download and transcribe (or show the official Microsoft VC++ `0xC0000135` link on a clean PC without VC++ Redistributable).
- [ ] Hindi title + burned captions export cleanly with bundled LGPL FFmpeg.

## 4. Open Compliance Reminders (Stage 13D)
- [x] Stale GPLv3 `@ffmpeg-installer` pruned from `package-lock.json` and `node_modules/`.
- [x] `FORBIDDEN_MATCHES=0` verified in `dist/win-unpacked/`.
- [x] Matching FFmpeg source (`aa9f7a5289`) + BtbN build scripts archived in `.cache/ffmpeg-lgpl/source/` (outside Git, with `SHA256SUMS.txt`).
- [x] `LICENSE.electron.txt` and `LICENSES.chromium.html` present in `dist/win-unpacked/`.
- [ ] Legal review of commercial H.264/AVC patent licensing (self-compiled `libopenh264` vs Cisco separate download / hardware encoders) before paid public release.
- [ ] Check the 4 `MISSING`-metadata transitive `backend/` packages listed in `docs/THIRD_PARTY_LICENSES.md` if `backend/` is distributed separately.
