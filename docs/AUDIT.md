# MyStudio Codebase Audit (Batch 0)

**Date:** 26 December 2026  
**Branch:** `feat/ui-redesign-dark-mode`  
**Scope:** Read-only audit of the codebase and `video design/` reference images. **No application code was modified.**

---

## 1. Framework, Languages & Workspace Structure

Monorepo using **npm workspaces** (`package.json`):

| Workspace | Stack | Purpose |
| :--- | :--- | :--- |
| `desktop/` | **Electron 43.4.0**, **React 19.2.8**, **TypeScript ~6.0.2**, **Vite 8.2.0**, **Tailwind CSS 4.3.3**, `lucide-react`, `pdfjs-dist`, `@ffmpeg-installer/ffmpeg`, `uuid` | Desktop shell (`desktop/electron/main.ts`, `preload.ts`) + React renderer UI (`desktop/renderer/src/`) |
| `engine/` | **C++17**, **CMake 3.15+**, **Node-API (`node-addon-api`)**, Windows Media Foundation / Direct3D 11 / DXGI / DirectShow (plus macOS Obj-C++ AVFoundation/ScreenCaptureKit) | Optional native addon (`VideoStudioEngine.node`) and Windows DirectShow virtual camera DLL (`VideoStudioCam`) |
| `shared/` | **TypeScript declarations** (`shared/types/index.d.ts`) | Shared IPC, source, scene, audio, and recording types |
| `admin/` | **Node.js**, **Express 5**, **Mongoose**, **Passport** (Google/Facebook/Twitter OAuth), `bcryptjs`, `sqlite3`, `dotenv` | Auth, licensing, and admin server (expected by desktop on `http://localhost:3001`) |
| `backend/` | **Node.js**, **Express 4**, **TypeScript 5.5** | REST API (separate workspace) |
| `website/` | Static / workspace | Marketing website |

**Design references:**
- `video design/` contains 12 reference mockups (`01_library.jpg` through `12_export_modal.jpg`) indexed in `video_editor_designs.md`.
- Note: Mockups show macOS traffic-light window buttons and `~/Movies/` paths. Per `AGENTS.md`, we target **Windows** with **Windows window controls** (`titleBarOverlay` is already configured in `desktop/electron/main.ts`).
- `docs/ui-designs/` also contains older redesign mockups.

---

## 2. How Live Studio Features Currently Work

### Live Preview & Compositing
- Driven by `desktop/renderer/src/components/preview/PreviewArea.tsx` (3,558 lines).
- Composites all active scene sources onto a single `<canvas id="main-preview-canvas">` (1920×1080 logical canvas, with animated static background when empty).
- Renders camera/screen video streams, images, PDFs (`pdfjs-dist`), PowerPoint, YouTube/Web offscreen frames, text, lower thirds (`LowerThirdRenderer.ts`), time overlays (`TimeRenderer.ts`), drawing paths, and blur overlays.

### Sources & Scene Switching
- Managed by `desktop/renderer/src/context/SceneContext.tsx` using React `useReducer`.
- Supported `SourceType` values: `'camera' | 'screen' | 'image' | 'text' | 'pdf' | 'powerpoint' | 'youtube' | 'web' | 'lower-third' | 'time' | 'draw' | 'blur'`.
- State (`scenes`, `activeSceneId`, `resolution`, `fps`) is persisted in **`localStorage`** under key `VideoStudioState`.
- Switching scenes updates `activeSceneId`; `PreviewArea` renders the sources of `activeScene` sorted by `zIndex`.
- On fresh launch with no saved state, `generateDefaultScene()` creates `Preset 1` with a Screen Capture and a `LIVE` text overlay.

### Recording
- Managed by `desktop/renderer/src/context/RecordingContext.tsx`.
- Uses browser/Electron frontend `MediaRecorder` triggered via custom window events (`recording-started`, `recording-stopped`, `recording-paused`, `recording-resumed`).
- Elapsed time is tracked with `setInterval(..., 1000)`.
- On stop, the recorded buffer is sent via IPC (`saveFrontendRecording`) to `desktop/electron/main.ts`, which writes a temp file and invokes FFmpeg via `child_process.exec(...)` to remux/encode to the final path.
- Native recording IPC (`nativeEngine.startRecording`) exists in `main.ts` as an optional path when `VideoStudioEngine.node` is present.

### Virtual Camera
- Managed by `desktop/renderer/src/context/VirtualCameraContext.tsx`.
- When active, a `40ms` interval reads `#main-preview-canvas` via `getImageData` (pushing raw RGBA bytes over IPC) and `canvas.toBlob('image/jpeg', 0.82)` (pushing JPEG bytes over IPC).

### Authentication & Licensing
- Electron main (`ensureAdminServerRunning()` in `main.ts`) auto-spawns `admin/server.js` in dev mode if port `3001` is not listening.
- Renderer calls `http://localhost:3001/v1/...` directly for login/register/OAuth and license verification (polling every 3s when signed in).

---

## 3. Existing Tests

- **JavaScript / TypeScript tests:** **None.**
  - Root `package.json`: no `test` script.
  - `desktop/package.json`: no `test` script.
  - `backend/package.json`: no `test` script.
  - `admin/package.json`: placeholder `echo "Error: no test specified" && exit 1`.
- **C++ Engine tests:**
  - `engine/tests/test_main.cpp` (14 lines) — single `assert(engine.ping() == "pong_from_native_engine")` check.
- **Native Engine build status on this machine:**
  - `engine/build/Release/VideoStudioEngine.node` is **not built**, so Electron runs in JS/Canvas fallback mode.

---

## 4. Bugs, Risks & Technical Debt Found

| Severity | Area | Finding | Impact |
| :--- | :--- | :--- | :--- |
| **High** | `desktop/electron/main.ts` (L2177, L2180, L2755) | FFmpeg is executed via `exec("\"${ffmpegPath}\" ... \"${fullPath}\"")` with shell string interpolation. | Breaks on paths with quotes/special chars/Unicode; shell command injection risk. Must switch to `spawn`/`execFile` with argument arrays. |
| **High** | `AGENTS.md` / Licensing | `README.md` references a **GPL** FFmpeg build, and `@ffmpeg-installer/ffmpeg` bundles a static FFmpeg binary whose build flags (GPL vs LGPL) have not been verified. | Must confirm LGPL FFmpeg build before shipping editor export (Batch 6). |
| **High** | Testing | Zero automated JS/TS tests and no CI check. | High regression risk when adding editor mode alongside live studio. |
| **High** | Error Handling | Widespread silent `catch {}` blocks (`App.tsx`, `SceneContext.tsx`, `VirtualCameraContext.tsx`). | Violates the rule *"Show a clear message for every error. Never fail silently."* |
| **Medium** | `desktop/electron/main.ts` (L279–280) | Main `BrowserWindow` runs with `sandbox: false` and `webSecurity: false`. | Weakens Electron security boundary; risky when loading local media/external URLs. |
| **Medium** | `desktop/electron/main.ts` (L2196) | If FFmpeg remux fails on stop recording, the temp file is renamed to the final output path (e.g. WebM data inside `.mp4`). | Can create corrupted/unplayable files silently. |
| **Medium** | `PreviewArea.tsx` (3,558 lines) | Single very large component handles canvas rendering, interaction, media capture, YouTube/Web streaming, drawing, and recording listeners. | Fragile to edit directly; Editor mode must be isolated in its own modules/components. |
| **Medium** | `VirtualCameraContext.tsx` | Pumps raw RGBA (`getImageData`) + JPEG blobs over Electron IPC every 40ms. | High CPU/GC overhead on ordinary Windows PCs; contradicts `docs/architecture.md` ("State Only over IPC"). |
| **Medium** | Time units | `RecordingContext` uses `setInterval(..., 1000)`; `shared/types/index.d.ts` uses float seconds/ms (`duration?: number`, `currentTime: number`). | Causes drift and frame-rounding bugs in timeline editing. Editor must use one exact integer/rational time base. |
| **Low** | `admin/server.js` (L103) | Defaults to `PORT || 3000` (collides with Vite dev server) while desktop hardcodes `http://localhost:3001`. | Confusing failures when `admin/.env` lacks `PORT=3001`. |
| **Low** | `desktop/renderer/src/App.tsx` | `Controls` component is commented out inside `MainLayout.tsx` (L210). | Minor dead/hidden UI area to keep in mind. |
| **Low** | Root repo | Untracked file `engine/where` exists in working tree. | Stray file; should be ignored or cleaned up with approval. |

---

## 5. How Editor Mode Can Be Added Without Disturbing Live Studio

1. **Top-level mode switcher in `Header.tsx`** (matching `video design/01_library.jpg`):
   - Add a clean `Studio` | `Video Editor` segmented switch (hide unbuilt tabs like `Image Studio` and `AI Copilot` per Batch 4 rule *"Hide buttons for features that do not exist yet"*).
   - Keep `Studio` as the default mode and **do not unmount or alter** `PreviewArea`, `SceneContext`, or `RecordingContext` behavior while in Studio mode (or cleanly pause editor playback when returning to Studio).
2. **Strict module isolation under `desktop/renderer/src/editor/` and `desktop/electron/editor/`:**
   - Dedicated editor components: media library, preview, properties inspector, timeline, and export modal.
   - Dedicated **pure TypeScript project model** in `shared/editor/` (zero React/Electron dependencies) so it is 100% unit-testable with Vitest/Node test runner.
   - Dedicated IPC namespace (`editor:*`) in `preload.ts` and `main.ts` so live studio IPC channels are never broken.
3. **One exact time unit for the editor:**
   - Use **integer ticks** or **microseconds** (recommended: integer **ticks at 90,000 Hz** or **microseconds**, with exact rational frame rates like `30000/1001` or `60/1`) everywhere in the project model, undo/redo, timeline UI, and FFmpeg export commands.
4. **File-based project persistence (never `localStorage`, never overwrite sources):**
   - Store projects as versioned JSON files (e.g., `*.mystudio.json` with `schemaVersion`) plus atomic autosave/crash-recovery files inside app data or alongside the project.
   - Source media files are always opened **read-only**.
5. **Windows-first UI adaptation:**
   - Follow `video design/01_library.jpg` layout (left icon rail, Project Library panel, centered 16:9 preview + transport bar, right Clip Properties inspector, bottom multi-track timeline `V2 Overlay`, `V1 Main`, `A1 Voiceover`, `A2 Music`).
   - Keep Electron's Windows `titleBarOverlay` (minimize/maximize/close on the top-right) instead of the macOS traffic lights shown in the mockup.
   - Keep the app **minimal and pragmatic**: only render controls for features implemented in the current batch so fewer bugs ship.

---

## 6. Open Questions for You (Before Batch 1)

1. **Test runner choice:** Are you okay with adding **Vitest** (MIT license) as a dev dependency for automated TS/React tests, or do you prefer Node's built-in `node:test` (zero new dependencies)?
2. **FFmpeg licensing:** Can we replace/verify `@ffmpeg-installer/ffmpeg` with an explicit **LGPL** Windows FFmpeg build when we reach Batch 6 (Export), or do you have a specific FFmpeg binary you want bundled?
3. **Native C++ engine vs. JS/Electron editor:** Should the editor target working **without** requiring the C++ engine compiled locally (recommended for easy Windows dev/testing), using FFmpeg + chosen preview engine directly?
4. **Design folder:** Keep referencing `video design/` directly (already committed in Git) rather than duplicating into `designs/`?
5. **Branching:** Should each batch (starting with Batch 1: Safety net) be created on its own branch off `feat/ui-redesign-dark-mode`?
6. **Stray file:** Can I ignore or remove the untracked `engine/where` file?
