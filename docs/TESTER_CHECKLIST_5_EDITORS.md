# MyStudio — 5-Editor Tester Checklist (Updated for Steps A–E)

Give each tester the Windows installer (`My Studio Setup 0.0.0.exe`) and [USER_GUIDE.md](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/docs/USER_GUIDE.md). Have them test on a **copy** of their footage (never their only original) and fill out the report below.

---

## Tester 1 — 16:9 Tutorial / Screen Recording + Transitions & GIF
- [ ] Record a 5-min screen + mic tutorial in Studio mode; confirm sound is audible and in sync.
- [ ] Import **multiple files at once** (include 1 corrupt/unsupported file); confirm progress bar, **Cancel** works, and the bad file warns without stopping the rest.
- [ ] Check smooth playback, rapid `Space` play/pause, `←` / `→` frame stepping, and **timeline audio waveforms** following trim, split, and zoom.
- [ ] Delete a clip from the timeline → confirm media **stays in the library**. Remove from library → confirm confirmation dialog, **1-step `Ctrl+Z` undo**, and original file stays on disk.
- [ ] Try dragging one clip over another on the same track → confirm **no overlap** occurs.
- [ ] Split (`S`) and ripple-delete mistakes; add **Cross Dissolve**, **Fade to Black**, **Fade to White**, **Wipe Left/Right**, **Circle Open**, and **Zoom In** (including on a short clip with transitions at both ends).
- [ ] Export at **Match Project (`1920×1080`)** & **Match Source FPS** (MP4), plus a short **GIF** (`≤ 30 s`); verify duration, picture, and audio.

## Tester 2 — Hindi / Hinglish Talking Head + End Screen
- [ ] Open **`AI → Auto captions`**, download `whisper.cpp` + `ggml-small` (note if VC++ Redistributable prompt appears).
- [ ] Transcribe a Hindi or mixed Hinglish clip with **Auto** language.
- [ ] Click 3 words to fix spelling / replace Devanagari English words with Latin script; confirm timing does not shift.
- [ ] Re-transcribe the same clip; confirm the warning appears and **Keep my edits** preserves your fixes.
- [ ] Add a Hindi **Lower Third** (`Titles` tab): confirm new title **starts locked**; unlock to drag to a **Custom (X / Y)** position (1-step `Ctrl+Z`), toggle **Show box outline (preview only)**, and confirm outline **never** appears in export.
- [ ] Open **`End`** tab: enable End Screen (`4 s`, `0.5 s` fade-in), add Hindi heading/subtext, background color/photo, and a **transparent PNG logo**. Click **Save Default**, check music continues & fades out smoothly under the end screen (no loop/crackle), and verify Hindi + logo in exported **MP4** and **GIF**.
- [ ] Export **SRT**, **VTT**, and an MP4 with **Burn captions into video** enabled; visually inspect Devanagari shaping (`Nirmala UI`).

## Tester 3 — 9:16 Shorts / Reels Creator + Speed & Area Blur
- [ ] Switch project aspect to **`9:16` (`1080×1920`)** under the preview.
- [ ] Import a rotated phone video; confirm it displays upright (not sideways or stretched).
- [ ] Turn on **Safe zones** overlay; adjust **Fill**, **Zoom**, **Pan X**, and **Pan Y**; split the clip and confirm **both halves keep framing**.
- [ ] In **Clip properties → Speed**, change speed to **`0.5x`**, **`1.5x`**, **`2x`**, and **`4x`** (1% steps): confirm pitch is preserved, later clips/titles/markers ripple both ways, waveforms stretch/compress, and one slider drag undoes in **1 step**.
- [ ] In **Clip properties → Area Blur**, click **+ Add Box** over a face/phone number (default strong `80%` blur); switch `16:9` / `9:16` / `1:1` and zoom/pan → confirm the blurred box stays locked to the source picture with **no readable edges**.
- [ ] Apply an **Effect** (`Black & White`, `Warm`, `Vignette`, `Sharpen`, etc.) and verify captions/titles stay unaffected.
- [ ] Export at **`1080×1920`** MP4; verify Safe Zone guides are **NOT** in the export, captions clear the bottom & right buttons, and no words are dropped.

## Tester 4 — Podcast / Multi-Track Audio + Voiceover Recording
- [ ] Import speech (`A1`), guest audio, and background music (`A2`, not sync-locked).
- [ ] Adjust track and clip volumes (`0%` to `200%`); confirm meters react and show red above `100%`.
- [ ] Open **`Voice`** tab: confirm **Input Level** meter moves **before** clicking Record, and all 3 processing toggles (**Echo cancellation**, **Noise suppression**, **Auto gain**) are **off by default**.
- [ ] Record a voiceover at a busy spot on `A1` → confirm it lands at the **exact playhead start** on another free track (never moved in time), preview speakers mute and restore automatically, and **`Ctrl+Z`** removes the clip without deleting the `.wav` in `Documents\MyStudio Recordings\Voiceovers`.
- [ ] Test **Sync Nudge (ms)**, **Open Folder**, **Mute/Solo**, **Fades** (`300 ms`), and **NR** on a noisy track.

## Tester 5 — Noisy Audio + Silence Removal
- [ ] Open **`AI → Remove silences`** on a noisy recording; test **Detect Silences** with **Ignore room noise (NR)** on and off.
- [ ] Verify a pause where another sync-locked track has speech is flagged with an amber warning and defaulted to **Keep**.
- [ ] Move or speed-change a clip after detection; confirm stale results clear automatically with a warning.
- [ ] Re-detect, toggle several **Remove / Keep** regions, click **Apply Cuts**, verify `A2` music track stays untouched, and press **`Ctrl+Z`** once to confirm all cuts revert together.
- [ ] Export and verify SRT captions still match the cut video.

---

## Bug Report Template
```text
Tester Name / Workflow:
Windows Version & Hardware (CPU / RAM / GPU):
App Version: 0.0.0
Exact Steps to Reproduce:
1.
2.
3.
Expected Result:
Actual Result:
Error Message Shown (screenshot or copy):
Log File Attached: %APPDATA%\desktop\logs\mystudio.log (stream keys are redacted)
```
