# My Studio — Video Editor UI Design Gallery (12 Screens)

A complete visual blueprint for **My Studio → Video Editor**, matching your reference layout across every sidebar, inspector panel, timeline mode, and export flow.

````carousel
![01 — Project Library & Media Bins](video%20design/01_library.jpg)
<!-- slide -->
![02 — Audio Mixer, Waveforms & AI Voice Enhancer](video%20design/02_audio_mixer.jpg)
<!-- slide -->
![03 — Transitions, Effects & Filters](video%20design/03_transitions_effects.jpg)
<!-- slide -->
![04 — Text, Titles & Animated Lower Thirds](video%20design/04_text_lower_thirds.jpg)
<!-- slide -->
![05 — Auto-Captions & Transcript-Based Editor](video%20design/05_captions_transcript.jpg)
<!-- slide -->
![06 — Color Grading, 3D LUTs & Live Video Scopes](video%20design/06_color_scopes.jpg)
<!-- slide -->
![07 — Transform, Motion & Keyframe Curve Editor](video%20design/07_keyframes_transform.jpg)
<!-- slide -->
![08 — Speed Ramping, Curves & Retiming](video%20design/08_speed_ramping.jpg)
<!-- slide -->
![09 — AI Cutout, Chroma Key, Auto-Zoom & Privacy Blur](video%20design/09_ai_cutout_chromakey.jpg)
<!-- slide -->
![10 — Vertical 9:16 Social Reframe & Safe Zones](video%20design/10_vertical_9_16.jpg)
<!-- slide -->
![11 — Pro Dark Mode Multi-Track Timeline](video%20design/11_dark_mode_pro_timeline.jpg)
<!-- slide -->
![12 — Export Video & Render Queue Modal](video%20design/12_export_modal.jpg)
````

---

## Screen-by-Screen Feature Breakdown

| # | Screen | Left Sidebar | Center Preview | Right Inspector | Timeline |
|---|---|---|---|---|---|
| **01** | **Project Library & Media Bins** | Search, filter pills (`All`, `Video`, `Audio`, `Images`, `Brand Kit`), folders, duration-badged clips | 16:9 canvas + PiP webcam, scrubber, speed, fullscreen | Clip info, Trim In/Out, Volume, Opacity, Fit/Fill/Crop | `V2 Overlay`, `V1 Main`, `A1 Voiceover`, `A2 Music` |
| **02** | **Audio Mixer & AI Enhancer** | Music, SFX, Voiceover library + **Record Voiceover** | Live stereo dB meters overlay | Master fader, VU meters, AI Voice Isolation, Noise Reduction, Auto-Ducking, 5-Band EQ, Fade In/Out | Fade slope handles + auto-ducking volume envelopes |
| **03** | **Transitions, Effects & Filters** | Transitions, Filters, Motion, Blur visual cards | Live mid-transition split/zoom preview | Duration (`0.6s`), Easing, Direction grid, Intensity, Apply to All Cuts | Snapped transition bowtie badges between clips |
| **04** | **Text, Titles & Lower Thirds** | Titles, Lower Thirds, Callouts, Social cards | Interactive canvas selection box with resize/rotate handles | Title/Subtitle inputs, font, color swatches, pill radius, In/Out/Loop animations | Dedicated `Text & Titles` track above video |
| **05** | **Auto-Captions & Transcript** | Timecoded transcript; deleting text cuts timeline; Remove Filler Words & Cut Pauses | Word-by-word karaoke caption preview | Caption style presets, font/size, highlight color, max words/line, SRT/VTT export | Synced `AI Captions` track aligned to speech |
| **06** | **Color Grading & Video Scopes** | 3D LUT presets + `+ Import .cube LUT` | Before/After split slider + docked **RGB Parade / Waveform / Vectorscope** | Basic, Color Wheels (Lift/Gamma/Gain), Curves, HSL, Reset Color | Color-graded badge on selected clip |
| **07** | **Transform & Keyframes** | Motion presets (`Zoom In`, `Slide`, `PiP Pop`, `Ken Burns`) | Transform handles, snap crosshairs, dotted motion path | X/Y Position, Scale, Rotation, Opacity, Corner Radius, Blend Mode + keyframe diamonds | Expanded **Keyframe Curve Editor** (Cubic Bezier easing) |
| **08** | **Speed Ramping & Retiming** | Clip library with speed tags | Speed badge (`2.5x`) + playback controls | Normal/Curve toggle, interactive `0.5x–4.0x` ramp graph, presets, Optical Flow, Reverse, Freeze Frame | Speed ramp curve + segment speed pills on clip |
| **09** | **AI Cutout, Chroma Key & Privacy Blur** | Backdrops & virtual sets | Dashed Privacy Blur box, Auto-Zoom focus ring, isolated speaker cutout | AI Background Removal, Chroma Key eyedropper + Similarity/Smoothness/Spill, Auto-Zoom, Blur Strength | Effect/Mask bars + Auto-Zoom diamond markers |
| **10** | **Vertical 9:16 Social Reframe** | Social layout cards (`Split Screen`, `Circle PiP`, `Auto-Track`) | Portrait `9:16` stage with Reels/TikTok/Shorts safe-zone guides | AI Auto-Reframe face tracking, Aspect Ratio switcher, Safe Zones, Blur Fill | Multi-track timeline synced to vertical framing |
| **11** | **Pro Dark Mode Timeline** | Full `#111315` / `#1B1D21` / `#00C4CC` dark theme | High-contrast dark canvas | Dark inspector panels | Razor/Blade, Magnetic Snap, Ripple Edit, Track Lock/Mute/Solo, Compound Clips |
| **12** | **Export & Render Queue** | *(Dimmed workspace behind modal)* | Video thumbnail + project metadata | Platform presets (`YouTube 4K`, `Reels 9:16`, `GIF`, `Audio Only`), Format, Codec, Metal/VideoToolbox HW accel, Bitrate, Est. Size | Mini **Render Queue** progress bar (`68%`) |
