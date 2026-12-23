# My Studio — Product & Feature Expansion Roadmap

Comprehensive feature blueprint for evolving **My Studio** into an all-in-one cross-platform (Windows & macOS) **Capture, Live Streaming, Editing, and AI Creation Studio**.

---

## 1. Built-in Video Editor (Post-Production)
- **Multi-Track Timeline:** Trim, split/cut dead air, reorder clips, merge recordings, and layer background music, voiceovers, text, and lower-thirds.
- **Offline AI Auto-Captions & Silence Removal:** Speech-to-text (`whisper.cpp`) generating animated word-by-word captions and one-click removal of silent pauses/filler words.
- **ScreenStudio-Style Auto-Zoom & Cursor Effects:** Smooth pan-and-zoom keyframes triggered by mouse clicks during screen recordings, plus cursor spotlight and click rings.
- **Speed Ramping & Transitions:** 0.5x–4x playback speed control with Fade, Slide, and Zoom transitions.
- **Multi-Aspect Export Presets:** One-click reframe & FFmpeg export for `16:9` (YouTube), `9:16` (Shorts/Reels/TikTok), `1:1`, and `GIF`.

## 2. Built-in Image & Thumbnail Editor
- **Crop, Rotate, Flip & Resize:** Social and YouTube thumbnail aspect presets (`1280x720`, `1080x1080`, `1080x1920`, freeform).
- **Screenshot Annotation Tools:** Arrows, numbered step badges (`1, 2, 3`), callout boxes, highlighter, and freehand pen.
- **Privacy Blur / Pixelate Brush:** Quickly obscure sensitive emails, passwords, or API keys in snapshots.
- **Beautify / Backdrop Mode (CleanShot-Style):** Automatic rounded corners, drop shadow, padding, and gradient/custom backgrounds.
- **Color Adjustments & AI Thumbnail Cutout:** Brightness, contrast, saturation, vignette, and one-click person/background cutout with stylized text and outline/shadow.

## 3. Completing Existing Studio Panels & macOS Parity
- **AI Virtual Background & Live Chroma Key:** Connect `BackgroundPanel.tsx` to real-time person segmentation (blur/replace without a green screen) and wire `ChromaKeyFilter.cpp` to live preview and output.
- **Per-Source Color Grading UI:** Expose `ColorFilter.cpp` and `BlurFilter.cpp` sliders (brightness, contrast, saturation, temperature, sharpness, LUT presets) in `PropertiesPanel` / `EffectsPanel`.
- **Working Magic Effects & AR Stickers:** Turn `MagicEffectsPanel.tsx` folders into draggable animated overlays, borders, and face-tracked stickers/masks.
- **Full macOS Hardware Parity:** CoreMediaIO Camera Extension for Virtual Camera on macOS + ScreenCaptureKit system/per-app audio loopback.

## 4. Pro Live Streaming, Audio & Control
- **Studio Mode (Preview vs. Program) & Transitions:** Stage the next scene privately before pushing it live with Fade, Slide, or custom video Stinger transitions.
- **Multi-Stream (Simulcast) & Unified Live Chat:** Stream simultaneously to YouTube, Twitch, Facebook, and custom RTMP, with combined live chat and alerts inside the studio or on-screen.
- **Instant Replay Buffer:** Always-on rolling 30–60s buffer to save highlights with one hotkey.
- **Browser Source & Global Hotkeys:** Live WebView/URL widget sources plus customizable global shortcuts for scene switching, muting, snapshots, and recording.
- **AI Noise Suppression & Soundboard with Auto-Ducking:** Real-time background noise removal (`RNNoise`) and SFX/music pads that automatically lower music volume when speaking.
- **Pro Audio Rack & Per-App Capture:** Capture browser/Discord/music audio separately without OS dings; 10-band EQ, De-esser, Limiter, Voice Presets (*Podcast Warm*, *Broadcast Radio*, *Crisp Tutorial*), and royalty-free music/SFX library.

## 5. AI & Smart Creator Tools
- **Voice-Synced Teleprompter:** Transparent floating script near the webcam that scrolls automatically at your speaking pace (with mirror mode).
- **AI Auto-Framing (Center Stage):** Keeps the speaker centered with smooth digital pan/zoom as they move.
- **AI Eye-Contact & Virtual Relighting:** Gaze correction and subtle studio key-light enhancement for low-light environments.
- **AI Highlight / Shorts Extractor:** Automatically detects high-energy segments in long videos and crops them to `9:16` clips.
- **Auto Chapters & Summary Notes:** Generates YouTube timestamp chapters and Markdown/PDF lecture or meeting notes.

## 6. Presentations, Teaching & Developer Mode
- **Presenter View (Private Notes):** Separate speaker window showing slide notes, next-slide preview, and elapsed timer while viewers see clean slides.
- **Laser Pointer & Ephemeral Ink:** Annotation strokes that fade out automatically after 2–3 seconds during live demos.
- **One-Click Smart Layouts:** Instant animated switcher (*Full Cam*, *Speaker + Slides*, *Circle Cam PiP*, *Side-by-Side*, *3-Up Grid*).
- **Live QR Code & Countdown Generator:** Drop scannable QR codes (links, forms, payments) onto the live canvas.
- **Code & Markdown Overlay Block:** Syntax-highlighted code snippets and callout cards for developer tutorials.

## 7. Multi-Cam, Mobile & Remote Guests
- **Phone as Wireless 4K Webcam & Mic:** Scan a QR code over local Wi-Fi (WebRTC) to use an iOS/Android phone as a second camera angle.
- **Mobile Remote Control Deck:** Control scene switches, mic mute, lower thirds, and recording from a phone or tablet over Wi-Fi.
- **Remote Guest Co-Host Rooms (StreamYard-Style):** Invite 1–6 remote guests via browser link as movable scene sources with independent audio tracks.
- **ISO (Isolated) Multi-Track Recording:** Record raw camera, raw screen, and separate mic/guest audio files in parallel for lossless post-editing.
- **NDI / SRT / RTSP Network Sources:** Bring in IP cameras, drones, or another computer's feed over LAN.

## 8. Built-in AI Studio Chatbot & Asset Generator
- **Conversational Studio Copilot (Text & Voice):** Execute actions via tool-calling (*"Switch to Presentation preset"*, *"Add a lower third for Dr. Mehta"*, *"Start a 5-minute countdown"*, *"Blur my background"*).
- **Image & Thumbnail Generator:** Create studio backgrounds, stickers, overlays, and YouTube thumbnails directly into Albums and the active scene.
- **Short Video / B-Roll / Intro Generator:** Generate motion intros and B-roll clips straight into the media library.
- **PowerPoint (`.pptx`) & PDF Deck Generator:** Generate structured slides and speaker notes from a prompt, compile `.pptx` (`pptxgenjs`) or `.pdf` (`jspdf`/`pdfkit`), and insert directly as a live `powerpoint` or `pdf` source.
- **Teleprompter Script & YouTube Metadata Generator:** Draft scripts, titles, descriptions, and tags from conversation or video transcripts.
- **Secure Backend Proxy & Plan Gating:** Route AI calls through `backend/` (`/v1/ai/*`) or encrypted BYOK (`safeStorage`), with usage credits tied to `admin/` (`Plan`, `License`, `User`).

## 9. Cloud, Sharing & Team SaaS (`backend/`, `admin/`, `website/`)
- **Loom-Style Instant Share Links:** Upload recordings/snapshots for shareable links with viewer analytics, timestamped comments, and reactions.
- **Cloud Brand Kits & Preset Sync:** Sync logos, colors, fonts, lower thirds, and presets across Windows & Mac devices.
- **Team Workspaces (`BusinessClient`):** Shared approved brand templates, overlays, and seat management from `admin/`.
- **Crash-Safe Fragmented Recording:** Save in resilient `fMP4` / `TS` segments so crashes or power loss never corrupt footage.
- **Real-Time Performance HUD & Auto-Setup Wizard:** Monitor CPU/GPU load, dropped frames, upload kbps, and remaining disk space.

## 10. Distribution, Polish & Reliability
- **Auto-Updater & Signed Installers:** `electron-updater` plus Apple Developer ID notarized `.dmg` and Windows Authenticode `.exe` installers.
- **First-Run Onboarding & Starter Templates:** Guided permissions setup + ready-made starter packs (*Podcast*, *Coding Tutorial*, *Online Class*, *Webinar*, *Gaming*).
- **Portable `.mystudio` Backup Export/Import:** Package scenes, presets, fonts, and media into a single portable file.
- **Pro Dark Studio Theme, Light Theme & i18n:** Customizable workspace themes and multi-language UI support.
- **Local Control API & Webhooks:** WebSocket/REST endpoints for Stream Deck and workflow automation.
- **Automated E2E / Engine Tests & Diagnostics:** Playwright Electron E2E tests, expanded C++ `engine/tests/`, and one-click diagnostic log export.
