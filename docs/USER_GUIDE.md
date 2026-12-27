# MyStudio User Guide (Windows)

MyStudio is a live studio app for recording and streaming with a built-in, non-destructive Video Editor. Your original source recordings are **never modified or overwritten** — all edits are stored in a `.mystudio.json` project file.

---

## 1. Studio Mode (Live Recording & Streaming)

### Scenes & Sources
- Create, rename, switch, and organize **Scenes** on the left sidebar.
- Add **Sources** inside a scene: Camera, Desktop/Window/Area, Images & Videos, PowerPoint, PDF, YouTube URL, Web Source URL, Text, Lower Third, Time, Draw, and Blur.
- Drag/resize sources directly on the canvas.

### Audio Mixer
- Every mic, video file, YouTube/Web window, and optional Desktop Audio source has its own **Volume**, **Mute**, and **Solo** controls.
- Desktop Audio (system loopback) is **off by default** to avoid recording sound twice.

### Recording & Crash Recovery
- Click **Record** to start saving directly to disk every second.
- If the app is force-closed or crashes mid-recording, MyStudio detects the partial file on the next launch and offers to **recover** or **discard** it.
- Errors during recording show a **non-blocking warning** so your recording keeps running.
- A progress indicator is shown while finalizing a recording; do not close the app during a save.

### Live Streaming (RTMP)
- Enter your RTMP URL and stream key in **Streaming Settings** (stream keys are never written to logs).
- Click **Stream** to start/stop.
- MyStudio keeps streaming and recording running when minimized, monitors for stalled connections, and reconnects automatically if the network drops briefly.

---

## 2. Video Editor

Switch to the **Video Editor** tab in the top bar.

### Importing & Project Files
- Click **Import** to add video, audio, or image files (MP4, WebM, MKV, MOV, MP3, WAV, M4A, PNG, JPG, etc.).
- **Save** stores your project as `.mystudio.json`. **Open** restores your timeline, framing, transcripts, titles, and transitions (and checks that every media file is still valid).
- MyStudio autosaves recovery snapshots automatically.

### Timeline Editing (`Props` tab)
- **Move & Trim:** Drag clips or their edges. Each drag/trim gesture is **one undo step**.
- **Split (`S`):** Splits the selected clip at the exact current playhead.
- **Delete / Ripple Delete:** Ripple Delete removes the same time range across all **sync-locked** tracks (`V1`, `V2`, `A1`, etc.), keeping cameras, voice, overlays, markers, and scene switches aligned. Non-sync-locked music tracks (`A2`) stay untouched.
- **Frame stepping:** While paused, use `←` / `→` to step exactly one frame.
- **Space:** Play / Pause.

### Audio Controls & Noise Reduction
- **Per-clip & per-track volume:** `0%` to `200%` (red meter indicates `> 100%`).
- **Mute & Solo:** Applies across all tracks, including audio from video tracks.
- **Fades:** Set **Fade In (ms)** and **Fade Out (ms)** on any clip. Fades stay accurate across seeks, trims, and splits.
- **Noise Reduction (`NR`):** Toggle per track to apply `highpass=f=80` + `afftdn=nf=-25` with automatic delay compensation (`28.083 ms`) in both preview cache and export.

### Captions & Transcript (`Text` tab)
1. First time only: click **Download whisper.cpp (`b5907`)** (MIT license) and **Download `ggml-small` (~465 MB)**. Downloads are HTTPS-only and SHA-256 verified.
2. Pick a language: **Auto** (default), **English**, or **Hindi**.
3. Click **Transcribe** (progress bar + **Cancel**).
4. **Edit words:** Click any word to correct its text (including typing English words in Latin script inside Hinglish) without changing its timing. If you re-transcribe a file with manual edits, MyStudio warns you and lets you **Keep my edits** or **Replace all**.
5. **Cut words:** Click the scissors icon next to any word to perform a frame-snapped ripple cut (with adjustable padding and a `15 ms` micro-fade that never overwrites longer fades).
6. Toggle **Captions On/Off** to preview live captions on the video canvas.

### Silence Removal (`Silence` tab)
1. Pick the speech track to analyze.
2. Adjust **Threshold (dB)** (default `-35`), **Min Length (ms)** (default `500`), **Pad (ms)** (default `100`), and optional **Ignore room noise (NR filter, delay-compensated)**.
3. Click **Detect Silences** (progress + **Cancel**).
   - Regions overlapping speech on another sync-locked track are flagged with an amber warning and defaulted to **Keep**.
   - If you edit the timeline after detection, results clear automatically so you never apply stale cuts.
4. Toggle **Remove / Keep** per region, then click **Apply Cuts** (single undo step, `15 ms` micro-fades).

### 9:16 Vertical Video, Framing & Safe Zones
- Use the aspect ratio switcher (`16:9`, `9:16`, `1:1`) in the bottom status bar.
- Select any video/image clip → **Props → Framing**: choose **Fit / Fill / Crop**, adjust **Zoom (100–300%)**, **Pan X**, **Pan Y**, or click **Reset**. Rotated phone videos are auto-oriented upright.
- Click **Safe** under the preview to toggle preview-only safe-zone guides (never exported). On `9:16`, captions and titles automatically stay above the bottom `22%` and left of the right `16%` button rail.

### Titles & Lower Thirds (`Titles` tab)
- Add a **Title**, **Lower Third**, or **Callout** at the playhead.
- Supports Hindi (`Nirmala UI`) and English mixed text, colors, card opacity, position, and **None / Fade / Slide Up** animation.
- Titles always export even when **Burn captions into video** is turned off.

### Transitions (`Trans` tab)
- Add **Cross Dissolve** or **Slide** (`Left / Right / Up / Down`) on any adjacent cut on `V1`.
- Silence/word cuts are flagged with a warning — edge frames are held so removed footage is never resurrected, and **Apply to All Cuts** skips those cuts by default.

### Exporting Video & Subtitles
- Click **Export Video**:
  - **Resolution:** Defaults to **Match Project** (`1920×1080`, `1080×1920`, `1080×1080`, etc.).
  - **Frame Rate:** Defaults to **Match Source** (reads first `V1` clip's real FPS, rejecting nonsense WebM rates like `1000/1`). Includes **50 fps**, **30 fps**, **60 fps**, and **24 fps**.
  - **Burn captions into video:** Off by default. Check to burn Hindi/English captions using the bundled LGPL FFmpeg.
  - **Export SRT / Export VTT:** Writes UTF-8 subtitle files reflecting your current cuts, moves, and word edits.
  - Export **never** overwrites a source recording and prompts before replacing any other existing file.

---

## 3. Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Space` | Play / Pause in Video Editor |
| `←` / `→` | Step 1 frame back / forward (while paused) |
| `S` | Split selected clip at playhead |
| `Ctrl+Shift+M` | Add moment marker (global hotkey in Studio) |

---

## 4. Troubleshooting
- **Error `0xC0000135` when transcribing:** Install the official Microsoft Visual C++ 2015–2022 Redistributable (x64) from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again.
- **No silences found:** Raise **Threshold (dB)** (e.g. from `-35` to `-30`) or lower **Min Length (ms)**.
- **Preview won't play a file:** Confirm the file was not moved or deleted; check **Missing/Damaged** status in the Media Library.
- **Finding logs for bug reports:** Open `%APPDATA%\desktop\logs\mystudio.log` (stream keys are redacted automatically).
