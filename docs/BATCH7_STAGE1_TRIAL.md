# Batch 7 Stage 1 — Multi-Source ISO Recording Trial

**Status:** **PENDING USER RUN** (harness updated for real camera, desktop, and microphone; Batch 7 implementation has NOT started).

> No measurements have been fabricated. Fill in the **Measured Results** tables below after completing the 30-minute run on your Windows PC.

---

## 1. Trial Harness
Located in:
- [index.html](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/iso-recording-trial/index.html)
- [trial.js](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/iso-recording-trial/trial.js)

Capabilities:
- Records **real camera**, **real desktop**, and **real microphone** streams (`echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false` for accurate clap transients).
- Supports optional synthetic ISO stress streams (`+1`, `+2`, `+4`).
- Uses a single monotonic integer-microsecond clock anchor (`performance.now() * 1000`).
- Live microphone peak meter and automatic clap-spike timestamp logging (threshold `0.65`, cooldown `1.2 s`).
- Auto-stop timer (default **30 minutes**).
- Saves `stage1_<source>.webm` files and a `batch7_stage1_report.json` report on stop.
- Completely isolated from MyStudio's production recording flow.

---

## 2. How to Run the Trial

> [!WARNING]
> **Memory warning:** This browser harness holds recorded chunks in RAM until Stop. At **4 Mbps**, each video stream is **~900 MB over 30 minutes**, so running multiple video streams together can crash the tab and lose the run. Always do a **2-minute practice run** first.

### Step A — 2-Minute Practice Run
1. Open [index.html](file:///c:/Users/vikas/OneDrive/Desktop/side%20work/MyStudio/prototypes/iso-recording-trial/index.html) in Chrome/Edge.
2. Keep **Save .webm files on stop** **checked** (without the files, clap offsets cannot be measured).
3. Set **Auto-stop (min)** to `2` and **Video Bitrate (Mbps)** to `4`.
4. Click **Start Trial**, clap clearly where the camera can see your hands and the microphone can hear it (once near the start and once near the end).
5. Verify that `batch7_stage1_report.json` and all `.webm` files download and play cleanly.

### Step B — 30-Minute Full Run
1. Start with **1 ISO source**, then try **2** and **4** only if memory stays stable. If memory grows dangerously high, switch the harness to stream chunks directly to disk as it records before repeating.
2. Open **Windows Task Manager** (`Performance` tab) to record CPU, GPU, and RAM at `1 min`, `15 min`, and `30 min`.
3. Clap clearly within the first 5 seconds (hands visible to camera + audible to mic) and again ~10 seconds before the 30-minute auto-stop.
4. Click **Download JSON Report** and keep the saved files:
   - `stage1_camera.webm`
   - `stage1_desktop.webm`
   - `stage1_microphone.webm`
   - `stage1_main_ref.webm`
   - `batch7_stage1_report.json`

### Important Caveats
- Treat Chrome/Edge results as a **first estimate**, since the browser may pick a different encoder or use different CPU than the app's Electron window.
- A hand clap checks **camera vs. microphone** sync only; it does **not** verify desktop capture timing (use a visible flash/event on screen to check desktop timing separately).

### Measuring Start & End Clap Sync (Pass Limit: ≤ 40 ms)
Compare the audio clap peak time in `stage1_camera.webm` vs. `stage1_microphone.webm` (and the visual flash/clap frame in `stage1_camera.webm` vs. audio onset) using FFmpeg:
```powershell
desktop\resources\ffmpeg\bin\ffmpeg.exe -i stage1_microphone.webm -af astats=metadata=1:reset=1 -f null -
```
Check both:
- Start clap offset: `|t_start_cam - t_start_mic|` ≤ **40 ms**
- End clap offset: `|t_end_cam - t_end_mic|` ≤ **40 ms**
- Drift change over 30 min: `|end_offset - start_offset|` ≤ **40 ms**

---

## 3. Measured Results (Fill After 30-Minute Run)

### Environment
| Field | Value |
|---|---|
| Date / Time | _PENDING_ |
| OS / Hardware | Windows (fill CPU / RAM / GPU) |
| Video Codec Selected | _PENDING_ |
| Audio Codec Selected | _PENDING_ |
| Target Duration | 30 minutes |
| Actual Duration | _PENDING_ |

### Resource Usage (from Windows Task Manager + Report)
| Checkpoint | CPU % | GPU % | Total RAM / JS Heap | Bytes Written | Est. GB/hr |
|---|---|---|---|---|---|
| 1 min | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ |
| 15 min | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ |
| 30 min | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ |

### Recorder Start Offsets & Errors
| Source | Start Offset (ms) | File Size (MB) | Errors |
|---|---|---|---|
| `main_ref` | _PENDING_ | _PENDING_ | _PENDING_ |
| `camera` | _PENDING_ | _PENDING_ | _PENDING_ |
| `desktop` | _PENDING_ | _PENDING_ | _PENDING_ |
| `microphone` | _PENDING_ | _PENDING_ | _PENDING_ |

### Clap Sync (Pass Limit: ≤ 40 ms)
| Measurement | Camera (ms) | Microphone (ms) | Desktop (ms) | Diff (ms) | Pass / Fail |
|---|---|---|---|---|---|
| Start clap (~00:05) | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ |
| End clap (~29:50) | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ | _PENDING_ |
| Drift change (end − start) | — | — | — | _PENDING_ | _PENDING_ |

### WebM Seeking Check
- `stage1_camera.webm` seeks cleanly without remux: _PENDING_
- `stage1_desktop.webm` seeks cleanly without remux: _PENDING_
- `stage1_microphone.webm` seeks cleanly without remux: _PENDING_

---

## 4. Notes & Decision Before Batch 7 Stage 2
- Remember: the trial harness keeps recorded chunks in browser memory until Stop. Production Batch 7 must stream every ISO chunk straight to disk (just like the main recording writer) and stop ISO recorders before low disk space can affect the main recording.
- **Do not start the rest of Batch 7** until the 30-minute results above are filled in and reviewed.
