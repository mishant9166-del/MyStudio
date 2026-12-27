# MyStudio — 5-Editor Tester Checklist (Batch 13, Stage 13E)

Give each tester the Windows installer (`My Studio Setup 0.0.0.exe`) and [USER_GUIDE.md](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/docs/USER_GUIDE.md). Have them test on a **copy** of their footage (never their only original) and fill out the report below.

---

## Tester 1 — 16:9 Tutorial / Screen Recording
- [ ] Record a 5-min screen + mic tutorial in Studio mode; confirm sound is audible and in sync.
- [ ] Import into Video Editor; check smooth playback, rapid Space play/pause, and `←` / `→` frame stepping.
- [ ] Split (`S`) and ripple-delete 3 mistakes; confirm audio/video stay aligned across every join.
- [ ] Add **Cross Dissolve** and **Slide Left** on normal cuts; play across them (no audio crackle or freeze).
- [ ] Export at **Match Project (1920×1080)** & **Match Source FPS**; verify duration, picture, and audio.

## Tester 2 — Hindi / Hinglish Talking Head
- [ ] Open **Transcript (`Text`)** tab, download `whisper.cpp` + `ggml-small` (note if VC++ Redistributable prompt appears).
- [ ] Transcribe a Hindi or mixed Hinglish clip with **Auto** language.
- [ ] Click 3 words to fix spelling / replace Devanagari English words with Latin script; confirm timing does not shift.
- [ ] Re-transcribe the same clip; confirm the warning appears and **Keep my edits** preserves your fixes.
- [ ] Add a Hindi **Lower Third** (`Titles` tab).
- [ ] Export **SRT**, **VTT**, and an MP4 with **Burn captions into video** enabled; visually inspect Devanagari shaping (`Nirmala UI`) in both captions and lower third.

## Tester 3 — 9:16 Shorts / Reels Creator
- [ ] Switch project aspect to **`9:16` (`1080×1920`)**.
- [ ] Import a rotated phone video (vertical shot on iOS/Android); confirm it displays upright (not sideways or stretched).
- [ ] Turn on **Safe** zones overlay; adjust **Fill**, **Zoom**, **Pan X**, and **Pan Y** so the speaker stays framed.
- [ ] Split the clip; confirm **both halves keep the exact framing**.
- [ ] Enable captions with a long sentence; confirm captions stay above the bottom UI, clear the right-side button rail, and **no words are dropped**.
- [ ] Export at **Match Project (`1080×1920`)**; confirm Safe Zone guides are **NOT** in the export and framing matches preview.

## Tester 4 — Podcast / Multi-Track Audio
- [ ] Import speech (`A1`), guest (`A3`/extra track), and background music (`A2`, not sync-locked).
- [ ] Adjust track and clip volumes (`0%` to `200%`); confirm meters react and show red above `100%`.
- [ ] Test **Mute** and **Solo** (including video track audio).
- [ ] Add **Fade In / Fade Out** (e.g. `300 ms`); split and cut a word; confirm longer fades are **not** overwritten by the `15 ms` micro-fade.
- [ ] Turn **NR** on for a noisy track; confirm preview matches export in sync and clarity.

## Tester 5 — Noisy Audio + Silence Removal
- [ ] Open **Silence** tab on a noisy recording; test **Detect Silences** with **Ignore room noise (NR)** on and off.
- [ ] Verify a pause where another sync-locked track has speech is flagged with an amber warning and defaulted to **Keep**.
- [ ] Move a clip after detection; confirm stale results clear automatically with a warning.
- [ ] Re-detect, toggle several **Remove / Keep** regions, click **Apply Cuts**, verify `A2` music track stays untouched, and press **Undo** once to confirm all cuts revert together.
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
