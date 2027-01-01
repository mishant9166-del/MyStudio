export interface AiToolDeclaration {
  type: 'function';
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, any>;
    required?: string[];
  };
}

export interface StudioToolContextSnapshot {
  activePresetId: string | null;
  activePresetName: string;
  presets: Array<{ id: string; name: string; sourceCount: number }>;
  resolution: string;
  fps: number;
  selectedSourceId: string | null;
  sources: Array<{
    id: string;
    name: string;
    type: string;
    visible: boolean;
    locked: boolean;
    opacity: number;
    cornerRadius: number;
    transform: { x: number; y: number; width: number; height: number; rotation: number };
    title?: string;
    subtitle?: string;
    theme?: string;
  }>;
  audio: {
    globalSound: boolean;
    audioMonitoring: boolean;
    isPlayingMusic: boolean;
    inputs: Array<{ id: string; name: string; muted: boolean; volume: number; noiseSuppression: boolean }>;
  };
  recording: { isRecording: boolean; isPaused: boolean };
  streaming: { isStreaming: boolean };
  virtualCamera: { isActive: boolean; name: string };
  time: {
    clockEnabled: boolean;
    stopwatchEnabled: boolean;
    stopwatchRunning: boolean;
    timerEnabled: boolean;
    timerRunning: boolean;
  };
  app: {
    language: string;
    theme: 'light' | 'dark';
    showLogo: boolean;
    overlayMode: boolean;
    keepSources: boolean;
    hwAccelMode: string;
    hwBufferMode: string;
  };
  teleprompter: {
    open: boolean;
    voiceSync: boolean;
    mirror: boolean;
  };
  aiVisual: {
    autoFraming: boolean;
    autoFramingStrength: string;
    relighting: boolean;
    relightingIntensity: number;
    eyeContactGlow: boolean;
    skinSmooth: boolean;
    portraitFocusBlur: boolean;
    liveCaptions: boolean;
    liveCaptionLanguage: string;
    smartPreset: string;
  };
}

export const STUDIO_AI_TOOLS: AiToolDeclaration[] = [
  {
    type: 'function',
    name: 'get_studio_state',
    description: 'Inspect current presets, layers/sources, audio devices, recording/streaming/vcam status, theme, language, and settings.',
    parameters: { type: 'object', properties: {} },
  },
  {
    type: 'function',
    name: 'manage_preset',
    description: 'Create, switch to, rename, delete a studio preset/scene, or clear all layers in the active preset. Deleting or clearing layers requires confirmed=true after user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['select', 'create', 'rename', 'delete', 'clear_layers'] },
        presetNameOrId: { type: 'string', description: 'Target preset name or ID' },
        newName: { type: 'string', description: 'New name when creating or renaming' },
        confirmed: { type: 'boolean', description: 'Must be true only after the user explicitly confirms delete or clear_layers.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'update_layer',
    description: 'Modify a layer/source in the active preset: show/hide, lock/unlock, move, resize, scale, rotate, set opacity, corner radius, flip, reorder z-index, or update lower-third text/style.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Layer name, type (e.g. camera, screen, lower-third, text), or ID. Omit to target selected layer.' },
        visible: { type: 'boolean' },
        locked: { type: 'boolean' },
        x: { type: 'number' },
        y: { type: 'number' },
        deltaX: { type: 'number', description: 'Relative horizontal shift in 1920x1080 canvas pixels' },
        deltaY: { type: 'number', description: 'Relative vertical shift in 1920x1080 canvas pixels' },
        width: { type: 'number' },
        height: { type: 'number' },
        scalePercent: { type: 'number', description: 'Scale width/height proportionally by percentage (e.g. 120 = 20% larger, 80 = 20% smaller)' },
        rotation: { type: 'number' },
        opacity: { type: 'number', description: '0.0 to 1.0' },
        cornerRadius: { type: 'number', description: '0 to 100' },
        flipX: { type: 'boolean' },
        flipY: { type: 'boolean' },
        reorder: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] },
        title: { type: 'string', description: 'Lower-third or text title' },
        subtitle: { type: 'string', description: 'Lower-third subtitle' },
        theme: { type: 'string', description: 'Lower-third theme id or style name' },
        fitToScreen: { type: 'boolean', description: 'Resize layer to full 1920x1080 canvas' },
        center: { type: 'boolean', description: 'Center layer on 1920x1080 canvas' },
      },
    },
  },
  {
    type: 'function',
    name: 'add_lower_third',
    description: 'Add a new Lower Third graphic overlay to the active preset with a title and optional subtitle.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        subtitle: { type: 'string' },
        theme: { type: 'string', description: 'Optional theme id (e.g. modern-blue, neon-cyber, minimal-glass)' },
      },
      required: ['title'],
    },
  },
  {
    type: 'function',
    name: 'remove_layer',
    description: 'Remove a layer/source from the active preset by name, type, or ID. Requires confirmed=true after user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Layer name, type, or ID' },
        confirmed: { type: 'boolean', description: 'Must be true only after the user explicitly confirms removing the layer.' },
      },
      required: ['target'],
    },
  },
  {
    type: 'function',
    name: 'add_source',
    description: 'Add a layer/source to a preset: camera, screen, solid color, text, YouTube/web URL, or open a file picker (pick_image, pick_pdf, pick_powerpoint) so the user picks the file.',
    parameters: {
      type: 'object',
      properties: {
        sourceType: {
          type: 'string',
          enum: ['camera', 'screen', 'color', 'text', 'youtube', 'web', 'pick_image', 'pick_pdf', 'pick_powerpoint'],
        },
        presetNameOrId: { type: 'string', description: 'Optional target preset name or ID. Never guesses another preset if not found.' },
        name: { type: 'string' },
        color: { type: 'string', description: 'Hex color for color source (e.g. #1E293B)' },
        text: { type: 'string', description: 'Text content for text source' },
        url: { type: 'string', description: 'URL for youtube or web source' },
        deviceNameOrId: { type: 'string', description: 'Camera or display name/ID' },
      },
      required: ['sourceType'],
    },
  },
  {
    type: 'function',
    name: 'control_audio',
    description: 'Control microphone mute/volume/noise suppression, global sound, audio monitoring, or background music playlist.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'mute_all',
            'unmute_all',
            'mute_mic',
            'unmute_mic',
            'set_mic_volume',
            'set_noise_suppression',
            'toggle_monitoring',
            'play_music',
            'pause_music',
            'next_track',
            'prev_track',
          ],
        },
        targetMic: { type: 'string', description: 'Optional microphone name or ID' },
        volumeDb: { type: 'number', description: 'Volume in dB (-60 to 12)' },
        enabled: { type: 'boolean' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'control_filters',
    description: 'Adjust color/blur/sharpen filters on a video source (brightness, contrast, saturation, blur, sharpen) or reset filters.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'Layer name/type/ID (defaults to first camera or selected layer)' },
        brightness: { type: 'number', description: '-100 to 100' },
        contrast: { type: 'number', description: '0.0 to 2.0 (1.0 default)' },
        saturation: { type: 'number', description: '0.0 to 2.0 (1.0 default)' },
        blur: { type: 'number', description: '0 to 50' },
        sharpen: { type: 'number', description: '0.0 to 2.0' },
        reset: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'control_time_overlay',
    description: 'Show, hide, start, pause, reset, or configure the Clock, Stopwatch, or Countdown Timer overlay.',
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['clock', 'stopwatch', 'timer'] },
        action: { type: 'string', enum: ['show', 'hide', 'start', 'pause', 'reset'] },
        durationSeconds: { type: 'number', description: 'Timer duration in seconds' },
        position: { type: 'string', enum: ['top-left', 'top-right', 'bottom-left', 'bottom-right', 'center'] },
        format12h: { type: 'boolean' },
      },
      required: ['kind', 'action'],
    },
  },
  {
    type: 'function',
    name: 'control_capture',
    description: 'Start/stop/pause/resume recording, take a snapshot, start/stop streaming, toggle fullscreen, or turn virtual camera on/off or rename it. Starting/stopping stream or stopping recording requires confirmed=true after user confirmation.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'start_recording',
            'stop_recording',
            'pause_recording',
            'resume_recording',
            'take_snapshot',
            'start_stream',
            'stop_stream',
            'start_vcam',
            'stop_vcam',
            'rename_vcam',
            'toggle_fullscreen',
          ],
        },
        name: { type: 'string', description: 'New virtual camera name for rename_vcam' },
        confirmed: { type: 'boolean', description: 'Must be true only after the user explicitly confirms start_stream, stop_stream, or stop_recording.' },
      },
      required: ['action'],
    },
  },
  {
    type: 'function',
    name: 'change_app_settings',
    description: 'Change app-wide settings: dark/light theme, UI language (12 supported codes), canvas resolution/FPS, Show Logo, Overlay Mode, Keep Sources, Buffer Mode, Hardware Acceleration, or open Settings/Sidebar tabs.',
    parameters: {
      type: 'object',
      properties: {
        theme: { type: 'string', enum: ['light', 'dark'] },
        language: { type: 'string', enum: ['en', 'nl', 'fr', 'de', 'it', 'ja', 'pt', 'ru', 'es', 'zh-CN', 'zh-TW', 'ko'] },
        resolution: { type: 'string', enum: ['720p', '1080p', '4K'] },
        fps: { type: 'number', description: 'Frame rate: 24, 30, or 60' },
        showLogo: { type: 'boolean' },
        overlayMode: { type: 'boolean' },
        keepSources: { type: 'boolean' },
        asyncFrame: { type: 'boolean' },
        hwBufferMode: { type: 'string', enum: ['Single Buffer', 'Double Buffer (recommended)', 'Triple Buffer'] },
        openSettingsTab: { type: 'string', description: 'Open Settings modal to a tab such as general, account, video, audio, recording, streaming, hotkeys' },
        openSidebarTab: { type: 'string', enum: ['presets', 'audio', 'effects', 'time', 'background', 'lowerthirds', 'magic', 'gallery'] },
      },
    },
  },
  {
    type: 'function',
    name: 'control_teleprompter',
    description: 'Open, close, update script, toggle voice-sync scrolling, toggle mirror mode, or adjust font size/speed on the floating Voice-Synced Teleprompter.',
    parameters: {
      type: 'object',
      properties: {
        open: { type: 'boolean' },
        script: { type: 'string' },
        voiceSync: { type: 'boolean' },
        scrolling: { type: 'boolean' },
        mirror: { type: 'boolean' },
        fontSize: { type: 'number' },
        scrollSpeed: { type: 'number' },
        resetPosition: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'control_ai_camera',
    description: 'Control AI camera enhancements: Auto-Framing (Center Stage speaker tracking), Virtual Relighting / Key Light for low-light rooms, Eye-Contact catchlight glow, Soft Skin Glow, Portrait Background Focus Blur, or apply 1-click Smart Modes.',
    parameters: {
      type: 'object',
      properties: {
        smartPreset: {
          type: 'string',
          enum: ['none', 'podcast', 'lowlight', 'presentation', 'shorts_ready'],
          description: 'Optional 1-click AI camera profile preset',
        },
        autoFraming: { type: 'boolean' },
        autoFramingStrength: { type: 'string', enum: ['subtle', 'medium', 'tight'] },
        relighting: { type: 'boolean' },
        relightingIntensity: { type: 'number', description: '0 to 100' },
        eyeContactGlow: { type: 'boolean' },
        skinSmooth: { type: 'boolean' },
        portraitFocusBlur: { type: 'boolean', description: 'Subtle portrait bokeh only. Do NOT use for Virtual Background — use control_virtual_background instead.' },
      },
    },
  },
  {
    type: 'function',
    name: 'control_virtual_background',
    description: 'Turn Virtual Background ON/OFF and set its mode: blur, replace, chroma (green screen), or off. Always use this tool for Virtual Background.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['blur', 'replace', 'chroma', 'off'] },
        blurAmount: { type: 'number', description: 'Blur strength 0 to 100 (optional)' },
      },
      required: ['mode'],
    },
  },
  {
    type: 'function',
    name: 'control_live_captions',
    description: 'Enable or disable real-time multilingual Live Captions / Subtitles overlay, choose translation language, and toggle burning captions onto recorded video/virtual camera.',
    parameters: {
      type: 'object',
      properties: {
        enabled: { type: 'boolean' },
        targetLanguage: {
          type: 'string',
          description: 'auto (same language) or target language name such as English, Hindi, Spanish, French, German, Japanese, Korean, Chinese',
        },
        burnIntoCanvas: { type: 'boolean' },
      },
    },
  },
  {
    type: 'function',
    name: 'open_creator_suite',
    description: 'Open the AI Creator Suite modal to generate YouTube timestamp chapters, Markdown/PDF meeting or lecture notes, or extract 9:16 vertical highlight Shorts from recordings.',
    parameters: {
      type: 'object',
      properties: {
        tab: { type: 'string', enum: ['chapters', 'notes', 'shorts'] },
        autoAnalyzeLatest: { type: 'boolean', description: 'Automatically analyze the newest recording if available' },
      },
    },
  },
  {
    type: 'function',
    name: 'generate_image',
    description: 'Generate a new image or edit/transform attached image(s) using AI (thumbnails, studio backgrounds, transparent PNG stickers/overlays, logos, banners, artwork).',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Detailed visual description of the image to generate or the edit to apply to attached image(s).',
        },
        aspectRatio: {
          type: 'string',
          enum: ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '4:5', '5:4', '21:9'],
          description: 'Output aspect ratio (16:9 for studio backgrounds/thumbnails, 9:16 for shorts/mobile, 1:1 for icons/logos).',
        },
        imageSize: {
          type: 'string',
          enum: ['512', '1K', '2K', '4K'],
          description: 'Output resolution tier (defaults to 1K).',
        },
        transparent: {
          type: 'boolean',
          description: 'Set true for transparent PNG background (stickers, overlays, cutouts, logos).',
        },
        addToScene: {
          type: 'boolean',
          description: 'Set true if the user asked to add or place the generated image onto the MyStudio canvas/scene.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    type: 'function',
    name: 'generate_video',
    description: 'Generate a new video clip (with native audio) or animate/edit attached image(s) or video using Gemini Omni 1.2 Flash.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Detailed scene, action, camera movement, lighting, and audio/mood prompt for the video.',
        },
        aspectRatio: {
          type: 'string',
          enum: ['16:9', '9:16'],
          description: 'Video aspect ratio (16:9 widescreen or 9:16 vertical shorts). Defaults to 16:9.',
        },
        resolution: {
          type: 'string',
          enum: ['360p', '720p', '1080p'],
          description: 'Output video resolution. Defaults to 720p.',
        },
        durationSeconds: {
          type: 'number',
          description: 'Video duration in seconds from 3 to 15 (default 8).',
        },
        addToScene: {
          type: 'boolean',
          description: 'Set true if the user asked to place/play the generated video onto the MyStudio canvas/scene.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    type: 'function',
    name: 'generate_music',
    description: 'Generate custom background music, song, beat, or intro jingle (48kHz stereo MP3/WAV) via Lyria 4 / 3.5.',
    parameters: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Detailed music style, mood, tempo/BPM, instruments, and optional vocals/lyrics prompt.',
        },
        format: {
          type: 'string',
          enum: ['mp3', 'wav'],
          description: 'Output audio format (defaults to mp3).',
        },
        clipOnly: {
          type: 'boolean',
          description: 'Set true for a quick 30-second music loop or intro jingle.',
        },
        addToPlaylist: {
          type: 'boolean',
          description: 'Set true if the user asked to add or play the generated music inside MyStudio Audio Mixer.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    type: 'function',
    name: 'generate_voiceover',
    description: 'Generate a downloadable speech voiceover or narration audio file (WAV) from text.',
    parameters: {
      type: 'object',
      properties: {
        text: {
          type: 'string',
          description: 'Exact script/narration text to speak into the voiceover audio clip.',
        },
        voice: {
          type: 'string',
          description: 'Optional voice name such as Fola, Kore, Puck, Charon, Fenrir, or Aoede.',
        },
        addToPlaylist: {
          type: 'boolean',
          description: 'Set true if the user asked to add the voiceover to the MyStudio playlist.',
        },
      },
      required: ['text'],
    },
  },
  {
    type: 'function',
    name: 'web_search',
    description: 'Search live Google Search results for up-to-date facts, news, weather, prices, versions, or website links.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Clear search query for Google Search.',
        },
      },
      required: ['query'],
    },
  },
  {
    type: 'function',
    name: 'add_file_to_preset',
    description: 'Add a local file (PDF, PowerPoint, image, video, or audio) by filePath as a layer/source into a target preset/scene. Never falls back to another preset if the requested preset does not exist.',
    parameters: {
      type: 'object',
      properties: {
        filePath: {
          type: 'string',
          description: 'Full local file path selected by the user.',
        },
        presetNameOrId: {
          type: 'string',
          description: 'Target preset name, number (e.g. "5" or "Preset 5"), or ID. Omit to add to the currently active preset.',
        },
        switchToPreset: {
          type: 'boolean',
          description: 'Set true to also switch the active view to that preset after adding the file.',
        },
      },
      required: ['filePath'],
    },
  },
  {
    type: 'function',
    name: 'control_magic_effects',
    description: 'List available or applied Magic Effects, apply an effect to a preset, adjust its size/position/strength, reorder it, remove it, or mark/unmark it as a favourite. Never falls back to another preset if presetNameOrId does not exist.',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'apply', 'adjust', 'remove', 'reorder', 'favourite', 'unfavourite'],
        },
        effectNameOrId: {
          type: 'string',
          description: 'Effect name or ID (e.g. "Neon Frame", "Warm Sunset", "Fire Flame", "Live Radar Pulse", "Pixelate").',
        },
        folder: {
          type: 'string',
          description: 'Optional folder filter when action is "list" (e.g. "Borders", "Overlays", "Filters", "Distortions", "Emojis", "GIFS").',
        },
        presetNameOrId: {
          type: 'string',
          description: 'Target preset name, number (e.g. "1" or "Preset 1"), or ID. Omit for active preset.',
        },
        size: { type: 'number', description: 'Effect size multiplier (0.2 to 2.0).' },
        x: { type: 'number', description: 'Horizontal offset (-0.45 to 0.45).' },
        y: { type: 'number', description: 'Vertical offset (-0.45 to 0.45).' },
        strength: { type: 'number', description: 'Effect strength/opacity (0 to 100).' },
        enabled: { type: 'boolean', description: 'Enable or disable the selected effect.' },
        direction: { type: 'string', enum: ['up', 'down'], description: 'Reorder direction when action is "reorder".' },
      },
      required: ['action'],
    },
  },
];
