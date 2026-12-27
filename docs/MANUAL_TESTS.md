# Live Studio Manual Test Checklist (Windows)

Run this checklist before merging any batch to verify existing live studio features are not broken.

## 1. Launch & Window Controls
- [ ] Run `npm run dev:desktop` — app window opens without blank screen or crash.
- [ ] Windows minimize, maximize/restore, and close buttons work cleanly (`titleBarOverlay`).
- [ ] Toggle Light / Dark mode from the top header — colors update smoothly and persist across restart.
- [ ] FPS and Resolution dropdowns update the active settings.

## 2. Sources & Live Preview
- [ ] Add a **Camera** source — live webcam appears on the preview canvas.
- [ ] Add a **Desktop / Display** source — screen capture renders smoothly.
- [ ] Add an **App Window** source — selected window captures cleanly.
- [ ] Add an **Image** source — image renders and resizes/drags cleanly.
- [ ] Add a **Text** source — text displays with chosen font/color.
- [ ] Add a **PDF** source — pages load and navigate.
- [ ] Add a **Web Source URL** — page loads; Interact mode clicks/scrolls work.
- [ ] Right-click context menu & nested submenus open without clipping.
- [ ] Reorder layers (up/down/top/bottom), toggle visibility, lock, and delete sources.

## 3. Scene / Preset Switching
- [ ] Create a second preset/scene with different sources.
- [ ] Switch between scenes multiple times — preview updates immediately with no ghost sources.
- [ ] Rename and delete a scene.
- [ ] Restart the app — saved scenes restore properly.

## 4. Audio Mixer
- [ ] Open Audio tab — microphones/devices are listed.
- [ ] Adjust volume sliders, mute/unmute, and verify meter response.

## 5. Recording
- [ ] Start a short (15–30 second) recording.
- [ ] Pause and resume recording.
- [ ] Stop recording — saving completes and no error dialog appears.
- [ ] Open the output file in Windows Media Player / VLC and verify video + audio play cleanly in sync.
- [ ] Verify the original source files were not modified or overwritten.

## 6. Auth & Settings
- [ ] Open Settings modal and switch between tabs without errors.
- [ ] Click Sign In with Google (requires `admin/.env`) — redirects properly to Google OAuth and logs in.

## 7. Local Error Logging
- [ ] Confirm log file is created at `%APPDATA%\desktop\logs\mystudio.log` (or app `userData/logs/mystudio.log`).
- [ ] Verify the startup entry (`MyStudio main process initialized`) is written with a timestamp.
- [ ] Trigger a minor test error (e.g. missing file path) and confirm an `ERROR` entry appears in the log instead of failing silently.
