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

### Layout Overview
- **Left rail:** `Media`, `Titles`, `Transitions`, `Effects`, `Voice`, `End`, `AI` (`Auto captions` & `Remove silences`).
- **Right panel:** `Clip properties` (metadata, sync offset, speed, volume, fades, area blur, framing).
- **Under preview:** Seek bar, `Previous`, `Play / Pause`, `Safe zones`, and aspect ratio switcher (`16:9`, `9:16`, `1:1`).
- **Timeline:** Track headers (`V2 Overlay`, `V1 Main Video`, `A1 Voiceover`, `A2 Music`) with `M` / `S` / `NR`, volume sliders, level meters, `Undo`, `Redo`, `Split`, `Delete`, `Ripple delete`, `Snap`, zoom slider, and master (`MST`) meter.

### Importing & Library Management (`Media` tab)
- Select and import **multiple files at once** (MP4, WebM, MKV, MOV, MP3, WAV, M4A, PNG, JPG, etc.) with a progress indicator and **Cancel** button. One bad/corrupt file warns clearly without stopping the rest.
- Deleting a clip from the timeline **keeps the media in the library**.
- Clicking the trash icon on a library item asks for confirmation (showing how many timeline clips use it). Confirming removes it from the project as **one `Ctrl+Z` undo step** and **never deletes the source file on disk**.
- **Save** stores your project as `.mystudio.json`. **Open** restores your timeline, framing, effects, area blur, speeds, transcripts, titles, transitions, and end screen (refusing unverified media files clearly).
- Autosave writes recovery snapshots automatically and shows a visible warning if saving ever fails.

### Timeline Editing & Waveforms
- **No accidental overlaps:** Moving, trimming, or adding clips on the same track prevents overlaps. Older projects that already contain overlapping clips still open, save, and stay editable with a warning (clips are never moved silently).
- **Waveforms:** Audio clips and video clips with sound display live **audio waveforms** directly on the timeline, following trim, split, zoom, and clip speed (`0.25x–4x`). Only visible portions are drawn to stay smooth on long timelines.
- **Move & Trim:** Drag clips or their edges. Each drag/trim gesture is **one undo step**.
- **Split (`S`):** Splits the selected clip at the exact current playhead (preserving speed, effects, framing, and area blur on both halves with zero 1 µs gap or overlap).
- **Delete / Ripple Delete:** Ripple Delete removes the same time range across all **sync-locked** tracks (`V1`, `V2`, `A1`, etc.), keeping cameras, voice, overlays, markers, and scene switches aligned. Non-sync-locked music tracks (`A2`) stay untouched.
- **Frame stepping:** While paused, use `←` / `→` to step exactly one frame.
- **Space:** Play / Pause.

### Clip Speed (`Clip properties`)
- Adjust any video or audio clip from **`0.25x` to `4x`** in `1%` steps (presets: `0.25x`, `0.5x`, `1x`, `1.5x`, `2x`, `4x`) with **Reset**. Still images have speed disabled.
- Audio **pitch is preserved** in both preview and export (`atempo` chaining with per-stage lead compensation).
- Changing speed **ripples later clips both ways** (slower pushes forward, faster closes the gap), keeping sync-locked tracks, titles, and markers aligned. Linked companion audio clips sharing the same source and span on sync-locked tracks change speed together.
- A whole slider drag calculates from the starting state and undoes in **one `Ctrl+Z` step**. Fades and transitions clamp safely if a clip becomes shorter.
- Captions, SRT/VTT, word cuts, silence mapping, waveforms, transitions, GIF, and MP4 exports all follow clip speed.

### Audio Controls & Noise Reduction
- **Per-clip & per-track volume:** `0%` to `200%` (red meter indicates `> 100%`).
- **Mute & Solo:** Applies across all tracks, including audio from video tracks.
- **Fades:** Set **Fade In (ms)** and **Fade Out (ms)** on any clip. Fades stay accurate across seeks, trims, and splits.
- **Noise Reduction (`NR`):** Toggle per track to apply `highpass=f=80` + `afftdn=nf=-25` with automatic delay compensation (`28.083 ms`) in both preview cache and export (stays accurate at `0.25x`–`4x`).

### Voiceover Recording (`Voice` tab)
1. Pick your **Microphone** (live **Input Level** meter responds **before** you press Record, with `CLIP` warning).
2. Choose **Countdown** (`Off`, `3 s`, `5 s`) and optional **Sync Nudge (ms)** (`-500` to `+500`).
3. **Echo cancellation**, **Noise suppression**, and **Auto gain control** are **off by default** for natural voice capture.
4. Preview speakers mute automatically while recording unless **Monitor preview (headphones only)** is checked, and always restore on stop, cancel, error, or mic disconnect.
5. Click **Record**. Audio streams straight to disk in **`Documents\MyStudio Recordings\Voiceovers`** (changeable with **Open Folder / Change**). Editing and seeking are locked while recording, with a warning before closing the window.
6. The recording always lands at the exact playhead start point — if `A1` is busy there, it uses another free audio track (or creates `Voiceover 2`, etc.) without shifting in time.
7. Small preview lags trigger a **post-take drift warning** (if cumulative drift > `40 ms`); recording stops automatically only if the picture freezes continuously for > `500 ms`.
8. Interrupted recordings appear in a yellow **Recovery** banner so they can be turned into usable `.wav` clips.
9. Pressing **`Ctrl+Z`** removes the voiceover clip from the timeline and library, **never deleting the `.wav` file on disk**.

### Effects (`Effects` tab)
- Apply one visual effect per clip: **Black & White**, **Warm**, **Cool**, **Vintage**, **Vignette**, **Blur**, **Sharpen**, with a **Strength** slider (`0–100%`) and **Reset/Remove**.
- At `0%`, no filter is emitted. Effects apply strictly to the clip — never to captions or titles — and export with bundled LGPL FFmpeg filters.

### Area Blur (`Clip properties → Area Blur`)
- Click **+ Add Box** on any video or image clip to hide a face, plate, or phone number with a fixed box tied to the **source picture** (switching `16:9`, `9:16`, `1:1`, pan, or zoom never uncovers it).
- Adjust **X**, **Y**, **W**, **H**, and **Strength** (defaults to strong `80%` blur so edges stay unreadable).
- Works in preview, MP4, GIF, during transitions, at any clip speed, and copies independently to both halves when a clip is split.

### Captions & Transcript (`AI → Auto captions`)
1. First time only: click **Download whisper.cpp (`b5907`)** (MIT license) and **Download `ggml-small` (~465 MB)**. Downloads are HTTPS-only and SHA-256 verified.
2. Pick a language: **Auto** (default), **English**, or **Hindi**.
3. Click **Transcribe** (progress bar + **Cancel**).
4. **Edit words:** Click any word to correct its text (including typing English words in Latin script inside Hinglish) without changing its timing. If you re-transcribe a file with manual edits, MyStudio warns you and lets you **Keep my edits** or **Replace all**.
5. **Cut words:** Click the scissors icon next to any word to perform a frame-snapped ripple cut (with adjustable padding and a `15 ms` micro-fade that never overwrites longer fades).
6. Toggle **Captions On/Off** to preview live captions on the video canvas.

### Silence Removal (`AI → Remove silences`)
1. Pick the speech track to analyze.
2. Adjust **Threshold (dB)** (default `-35`), **Min Length (ms)** (default `500`), **Pad (ms)** (default `100`), and optional **Ignore room noise (NR filter, delay-compensated)**.
3. Click **Detect Silences** (progress + **Cancel**).
   - Detection runs on source audio and maps ranges to the timeline (following clip speed).
   - Regions overlapping speech on another sync-locked track are flagged with an amber warning and defaulted to **Keep**.
   - If you edit the timeline after detection, results clear automatically so you never apply stale cuts.
4. Toggle **Remove / Keep** per region, then click **Apply Cuts** (single undo step, `15 ms` micro-fades).

### 9:16 Vertical Video, Framing & Safe Zones
- Use the aspect ratio switcher (`16:9`, `9:16`, `1:1`) directly under the preview.
- Select any video/image clip → **Clip properties → Framing**: choose **Fit / Fill / Crop**, adjust **Zoom (100–300%)**, **Pan X**, **Pan Y**, or click **Reset**. Rotated phone videos are auto-oriented upright.
- Click **Safe zones** under the preview to toggle preview-only safe-zone guides (never exported). On `9:16`, captions and titles automatically stay clear of the bottom UI and right-side button rail.

### Titles & Lower Thirds (`Titles` tab)
- Add a **Title**, **Lower Third**, or **Callout** at the playhead.
- Supports Hindi (`Nirmala UI`) and English mixed text, colors, card opacity, preset positions or **Custom (X / Y)** sliders, and **None / Fade / Slide Up** animation.
- New titles (and older titles without a lock flag) **start locked** to prevent accidental dragging. Uncheck **Lock position** to drag a title on the preview canvas (one drag = one undo step).
- Toggle **Show box outline (preview only)** to see placement bounds while editing; the outline **never** appears in export.
- Titles always export even when **Burn captions into video** is turned off, and titles extending past the last clip stay visible over the end screen.

### Transitions (`Transitions` tab)
- 13 LGPL FFmpeg transitions: **Cross Dissolve**, **Fade to Black**, **Fade to White**, **Slide** (`Left / Right / Up / Down`), **Wipe** (`Left / Right / Up / Down`), **Circle Open**, and **Zoom In**.
- Respects clip speed and prevents collisions when a short clip has transitions at both ends.
- Silence/word cuts are flagged with a warning — edge frames are held so removed footage is never resurrected, and **Apply to All Cuts** skips those cuts by default.

### End Screen (`End` tab)
- Toggle **Enable End Screen** per project (existing projects stay off until you turn it on).
- Configure **Length (`1–15 s`, default `4 s`)**, **Fade In**, **Heading / Subtext** (English or Hindi, auto-wrapped to stay inside `16:9`, `9:16`, and `1:1`), **Background / Text colors**, optional **Background Photo** (never stretched), and optional **Logo** (transparency preserved).
- Picked images are copied to **`Documents\MyStudio Recordings\EndScreenAssets`**. If a configured image goes missing, MyStudio warns clearly and **blocks export** rather than silently omitting it.
- Always starts right after the last **video, image, or voiceover** clip (a longer music track does not push it later).
- **Captions** end at the last clip. **Background music** continues smoothly under the end screen and fades out (never loops; silence if it already ended).
- Click **Save Default** to store a template for new projects, or **Use Default** to apply it to the current project.

### Exporting Video & GIF
- Click **Export Video**:
  - **Format:** **MP4** or **GIF** (two-pass disk-palette encoding; warns above `30 s`, blocks above `2 min`).
  - **Resolution:** Defaults to **Match Project** (`1920×1080`, `1080×1920`, `1080×1080`, etc.).
  - **Frame Rate:** Defaults to **Match Source** (reads first `V1` clip's real FPS, rejecting nonsense WebM rates like `1000/1`). Includes **50 fps**, **30 fps**, **60 fps**, and **24 fps**.
  - **Burn captions into video:** Off by default. Check to burn Hindi/English captions using the bundled LGPL FFmpeg.
  - **Export SRT / Export VTT:** Writes UTF-8 subtitle files reflecting your current cuts, moves, speeds, and word edits.
  - Export **never** overwrites a source recording and prompts before replacing any other existing file.

---

## 3. Keyboard Shortcuts
| Shortcut | Action |
|---|---|
| `Space` | Play / Pause in Video Editor |
| `←` / `→` | Step 1 frame back / forward (while paused) |
| `S` / `Ctrl+B` | Split selected clip at playhead |
| `Delete` / `Shift+Delete` | Delete / Ripple Delete selected clip |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo |
| `Ctrl+Shift+M` | Add moment marker (global hotkey in Studio) |

---

## 4. Troubleshooting
- **Error `0xC0000135` when transcribing:** Install the official Microsoft Visual C++ 2015–2022 Redistributable (x64) from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again.
- **No silences found:** Raise **Threshold (dB)** (e.g. from `-35` to `-30`) or lower **Min Length (ms)**.
- **Preview won't play a file:** Confirm the file was not moved or deleted; check **Missing/Damaged** status in the Media Library.
- **End screen export blocked:** Re-select or clear any missing background photo or logo shown in the `End` tab.
- **Finding logs for bug reports:** Open `%APPDATA%\desktop\logs\mystudio.log` (stream keys are redacted automatically).
