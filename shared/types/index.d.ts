export interface CameraDevice {
  id: string;
  name: string;
}

export interface DisplayDevice {
  id: string;
  name: string;
  width: number;
  height: number;
  isPrimary: boolean;
}

// --------------------------------------------------------
// TRANSFORM & CROP
// --------------------------------------------------------
export interface Transform {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // in degrees
}

export interface Crop {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

// --------------------------------------------------------
// SOURCES
// --------------------------------------------------------
export type SourceType = 'camera' | 'screen' | 'image' | 'text' | 'pdf' | 'powerpoint' | 'youtube' | 'web' | 'lower-third' | 'time' | 'draw' | 'blur';

export interface BaseSource {
  id: string;
  type: SourceType;
  name: string;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  transform: Transform;
  crop: Crop;
  zoom?: number;
  opacity: number; // 0 to 1
  flipX?: boolean;
  flipY?: boolean;
  cornerRadius?: number; // 0 to 100
}

export interface CameraSource extends BaseSource {
  type: 'camera';
  deviceId: string;
}

export interface ScreenSource extends BaseSource {
  type: 'screen';
  displayId: string;
  captureMode?: 'display' | 'window' | 'area';
  windowSourceId?: string;
  areaNorm?: { x: number; y: number; w: number; h: number };
  showCursor?: boolean;
  captureAudio?: boolean;
}

export interface ImageSource extends BaseSource {
  type: 'image';
  filePath: string;
}

export interface PdfSource extends BaseSource {
  type: 'pdf';
  file?: string;
  currentPage?: number;
  totalPages?: number;
  scrollOffset?: number;
}

export interface PowerPointSource extends BaseSource {
  type: 'powerpoint';
  file?: string;
}

export interface YouTubeSource extends BaseSource {
  type: 'youtube';
  url: string;
  videoId: string;
}

export interface WebSource extends BaseSource {
  type: 'web';
  url: string;
}

export interface TextSource extends BaseSource {
  type: 'text';
  text: string;
  fontSize: number;
  fontFamily: string;
  color: string;
  fontWeight: string;
  fontStyle?: string;
  textAlign?: 'left' | 'center' | 'right';
  textDecoration?: string;
  backgroundColor?: string;
  scrollDirection?: 'None' | 'No Scrolling' | 'Left to right' | 'Right to left';
  scrollSpeed?: number;
}

export interface DrawPath {
  id: string;
  tool: 'pen' | 'eraser' | 'stamp' | 'circle' | 'square';
  points: { x: number, y: number }[];
  color: string;
  size: number;
}

export interface DrawSource extends BaseSource {
  type: 'draw';
  paths: DrawPath[];
  activeTool?: 'pointer' | 'pen' | 'eraser' | 'stamp' | 'circle' | 'square';
  activeColor?: string;
  activeSize?: number;
}

export interface BlurSource extends BaseSource {
  type: 'blur';
  blurAmount: number;
  paths?: DrawPath[];
  activeTool?: 'pointer' | 'pen' | 'eraser';
  activeSize?: number;
}

export interface LowerThirdSource extends BaseSource {
  type: 'lower-third';
  title: string;
  subtitle: string;
  theme: string;
  
  // Advanced Design Properties
  colors?: {
    background: string;
    backgroundStyle: 'solid' | 'gradient' | 'transparent';
    gradient?: string;
    title: string;
    subtitle: string;
    accent: string;
    border: string;
  };
  
  fonts?: {
    family: string;
    titleSize: number;
    subtitleSize: number;
    weight: 'regular' | 'medium' | 'semibold' | 'bold';
    alignment: 'left' | 'center' | 'right';
  };
  
  // Logo & Icon
  logo?: {
    enabled: boolean;
    url: string;
    position: 'left' | 'right' | 'top' | 'bottom';
  };
  
  icon?: {
    enabled: boolean;
    name: string;
  };
  
  // Animation
  animation?: {
    entrance: 'none' | 'fade' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown' | 'zoomIn' | 'bounce';
    exit: 'none' | 'fade' | 'slideLeft' | 'slideRight' | 'slideUp' | 'slideDown' | 'zoomOut';
    duration: number; // in seconds
  };
  
  // Timing
  timing?: {
    displayMode: 'manual' | 'auto';
    autoHideDuration: number;
    fadeInDuration: number;
    displayDuration: number;
    fadeOutDuration: number;
  };
  
  // Show state (different from visible, which indicates if it exists in the scene tree)
  // `visible` comes from BaseSource, so we can use `isShowing` for the trigger state
  isShowing?: boolean;
}

export interface TimeSource extends BaseSource {
  type: 'time';
  timeMode: 'clock' | 'stopwatch' | 'timer';
  fontStyle: 'digital' | 'blocky';
  timeColor: string;
  dateFormat: string;
  timeFormat: string;
  showSeconds: boolean;
  targetTime?: number; // Start timestamp for stopwatch or target timestamp for timer
  pausedTime?: number; // Elapsed/remaining time in milliseconds when paused
  countdownSeconds?: number; // Only for timer
  isRunning?: boolean;
}

export type SceneSource = CameraSource | ScreenSource | ImageSource | TextSource | PdfSource | PowerPointSource | YouTubeSource | WebSource | LowerThirdSource | TimeSource | DrawSource | BlurSource;

// --------------------------------------------------------
// SCENES
// --------------------------------------------------------
export interface Scene {
  id: string;
  name: string;
  sources: SceneSource[];
}

export interface AppState {
  scenes: Scene[];
  activeSceneId: string | null;
  resolution: string; // e.g. '720p' or '1080p'
  fps: number; // e.g. 30, 60
}

// --------------------------------------------------------
// IPC / NATIVE BRIDGE
// --------------------------------------------------------
declare global {
  interface Window {
    electronAPI: {
      platform?: string;
      getCameras: () => Promise<CameraDevice[]>;
      getDisplays: () => Promise<DisplayDevice[]>;
      getScreenSourceId?: (displayId: string) => Promise<string | null>;
      listWindows?: () => Promise<Array<{ id: string; name: string }>>;
      selectScreenArea?: () => Promise<{ displayId: string; areaNorm: { x: number; y: number; w: number; h: number }; widthPx: number; heightPx: number } | null>;
      
      // We pass the specific source ID so we can route frames to the correct visual element
      startCamera: (deviceId: string, sourceId: string) => Promise<boolean>;
      stopCamera: (sourceId: string) => Promise<void>;
      
      startScreen: (displayId: string, sourceId: string) => Promise<boolean>;
      stopScreen: (sourceId: string) => Promise<void>;
      
      // Receive frames targeted for a specific source ID
      onVideoFrame: (sourceId: string, callback: (buffer: Uint8Array, width: number, height: number) => void) => void;
      removeVideoFrameListener: (sourceId: string) => void;

      // Utilities for Image/Document source
      selectImageFile: () => Promise<string | null>;
      selectDocumentFile: () => Promise<string | null>;
      readImageFile: (filePath: string) => Promise<string | null>; // Returns base64 or object URL for local images
      readDocumentFile: (filePath: string) => Promise<string | null>; // Returns base64 buffer string
      
      selectPowerPointFile: () => Promise<string | null>;
      startPowerPoint: (sourceId: string, filePath: string) => Promise<string | null>;
      stopPowerPoint: (sourceId: string) => Promise<void>;
      nextPowerPointSlide: (sourceId: string) => Promise<void>;
      prevPowerPointSlide: (sourceId: string) => Promise<void>;

      startYouTube?: (sourceId: string, url: string) => Promise<boolean>;
      stopYouTube?: (sourceId: string) => Promise<void>;
      controlYouTube?: (sourceId: string, action: 'play' | 'pause' | 'mute' | 'unmute' | 'restart' | 'seek' | 'seekRelative' | 'volume' | 'speed' | 'loop' | 'goLive' | 'skipAd', value?: number | boolean) => Promise<void>;
      onYouTubeFrame?: (callback: (sourceId: string, jpegBytes: Uint8Array) => void) => () => void;
      onYouTubeStatus?: (callback: (sourceId: string, status: { currentTime: number; duration: number; seekStart: number; seekEnd: number; paused: boolean; muted: boolean; volume: number; playbackRate: number; loop: boolean; isLive: boolean; isAtLiveEdge: boolean; adShowing?: boolean }) => void) => () => void;
      startWeb?: (sourceId: string, url: string) => Promise<boolean>;
      stopWeb?: (sourceId: string) => Promise<void>;
      controlWeb?: (sourceId: string, action: 'reload' | 'back' | 'forward' | 'mute' | 'unmute' | 'navigate', value?: string | boolean) => Promise<void>;
      sendWebInput?: (sourceId: string, input: { type: string; nx?: number; ny?: number; button?: 'left' | 'right' | 'middle'; clickCount?: number; deltaX?: number; deltaY?: number; keyCode?: string; modifiers?: string[] }) => Promise<void>;
      onWebFrame?: (callback: (sourceId: string, frameBytes: Uint8Array) => void) => () => void;
      onWebStatus?: (callback: (sourceId: string, status: { url: string; title: string; canGoBack: boolean; canGoForward: boolean; muted: boolean; loading: boolean }) => void) => () => void;
      
      // Audio IPC
      getAudioInputDevices: () => Promise<AudioDevice[]>;
      getAudioOutputDevices: () => Promise<AudioDevice[]>;
      addAudioSource: (sourceId: string, deviceId: string, isDesktop: boolean) => Promise<boolean>;
      removeAudioSource: (sourceId: string) => Promise<void>;
      setAudioVolume: (sourceId: string, volumeDb: number) => Promise<void>;
      setAudioMute: (sourceId: string, muted: boolean) => Promise<void>;
      setAudioSolo: (sourceId: string, solo: boolean) => Promise<void>;
      setAudioMonitoring: (deviceId: string) => Promise<boolean>;
      onAudioMeters: (callback: (meters: AudioMeter[]) => void) => void;
      removeAudioMetersListener: () => void;
      selectAudioFiles?: () => Promise<string[]>;
      selectAudioFolder?: () => Promise<{ canceled?: boolean; filePaths?: string[]; tracks?: { name: string; filePath: string; url: string }[] } | string[]>;
      readAudioFile?: (filePath: string) => Promise<string | null>;
      savePlaylist?: (tracks: { name: string; filePath?: string; url?: string; duration?: number }[]) => Promise<{ success?: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      loadPlaylist?: () => Promise<{ success?: boolean; canceled?: boolean; tracks: { name: string; filePath: string; url: string; duration?: number }[]; error?: string }>;
      
      // App Utils
      openExternal: (url: string) => Promise<void>;
      getGeneralSettings?: () => Promise<any>;
      setGeneralSettings?: (settings: any) => Promise<any>;
      getPersistedSession?: () => Promise<{
        user?: { name: string; email?: string; phone?: string; user_id?: string } | null;
        theme?: 'light' | 'dark';
        language?: string;
        deviceId?: string;
      }>;
      savePersistedSession?: (patch: {
        user?: { name: string; email?: string; phone?: string; user_id?: string } | null;
        theme?: 'light' | 'dark';
        language?: string;
        deviceId?: string;
      }) => Promise<any>;

      // Recording IPC
      hasNativeEngine?: () => Promise<boolean>;
      getPicturesPath?: () => Promise<string>;
      getVideosPath?: () => Promise<string>;
      selectOutputFolder: () => Promise<string | null>;
      startRecording: (path: string, settings: RecordingSettings) => Promise<boolean>;
      writeRecordingChunk?: (chunk: Uint8Array) => Promise<boolean>;
      stopRecording: () => Promise<void>;
      pauseRecording: () => Promise<void>;
      resumeRecording: () => Promise<void>;
      updateRecordingLayout: (layoutJson: string) => Promise<void>;
      saveFrontendRecording: (path: string, buffer: ArrayBuffer, settings?: any) => Promise<boolean>;

      // Streaming IPC
      saveStreamingSettings: (settings: any) => Promise<boolean>;
      loadStreamingSettings: () => Promise<any>;
      startStreaming: (streamKey: string) => Promise<boolean>;
      stopStreaming: () => Promise<void>;

      // Virtual Camera IPC
      getVirtualCameraStatus?: () => Promise<{
        platform: string;
        nativeDriverInstalled: boolean;
        betaModeEnabled: boolean;
        ready: boolean;
        activeCameraIds: string[];
        streamBaseUrl: string | null;
        detail: string;
      }>;
      startVirtualCamera: (cameraId?: string) => Promise<boolean | { success: boolean; mode?: string; streamUrl?: string | null; reason?: string }>;
      stopVirtualCamera: (cameraId?: string) => Promise<void>;
      setVirtualCameraName?: (name: string) => Promise<boolean>;
      pushVirtualCameraFrame?: (jpegBytes: Uint8Array) => void;
      pushVirtualCameraRawFrame?: (rgbaBytes: Uint8Array, width: number, height: number) => void;

      // Filters IPC
      updateSourceFilters: (sourceId: string, filters: any[]) => Promise<void>;

      // AI Copilot IPC
      listRecordings?: (folderPath: string, prefix: string) => Promise<Array<{ name: string; path: string }>>;
      aiGetStatus?: () => Promise<{ hasKey: boolean; source: 'env' | 'saved' | 'none'; model: string }>;
      aiWarmUp?: () => Promise<{ ok: boolean }>;
      aiSaveKey?: (apiKey: string) => Promise<{ success: boolean; error?: string }>;
      aiClearKey?: () => Promise<{ success: boolean }>;
      aiRunInteraction?: (payload: {
        requestId?: string;
        text?: string;
        audioBase64?: string;
        audioMimeType?: string;
        attachments?: Array<{
          kind: 'image' | 'document' | 'text' | 'video' | 'audio';
          mimeType: string;
          data: string;
          name?: string;
          filePath?: string;
        }>;
        systemInstruction: string;
        tools: any[];
        previousInteractionId?: string;
        functionResults?: Array<{ callId: string; name: string; result: string; isError?: boolean }>;
        stream?: boolean;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        interactionId?: string;
        outputText?: string | null;
        functionCalls?: Array<{ id: string; name: string; arguments: Record<string, any> }>;
        errorCode?: string;
        error?: string;
      }>;
      aiCancelInteraction?: (requestId?: string) => Promise<{ cancelled: boolean }>;
      onAiStreamDelta?: (callback: (data: { requestId: string; textDelta: string }) => void) => () => void;
      aiSpeak?: (text: string, voice?: string) => Promise<{ success: boolean; data?: string; mimeType?: string }>;
      aiAnalyzeRecording?: (payload: {
        filePath?: string;
        transcriptText?: string;
        targetLanguage?: string;
      }) => Promise<{
        success: boolean;
        error?: string;
        analysis?: {
          title: string;
          detectedLanguage: string;
          summary: string;
          chapters: Array<{ timestamp: string; startSec: number; title: string; summary: string }>;
          highlights: Array<{
            title: string;
            startSec: number;
            endSec: number;
            score: number;
            hook: string;
            caption: string;
            reason: string;
          }>;
          markdownNotes: string;
          transcript: string;
        };
      }>;
      aiExportShortClip?: (payload: {
        sourcePath: string;
        startSec: number;
        endSec: number;
        title?: string;
        vertical916?: boolean;
      }) => Promise<{ success: boolean; outputPath?: string; error?: string }>;
      aiPickMediaFile?: () => Promise<{ canceled: boolean; filePath?: string; name?: string }>;
      getVideoThumbnail?: (filePath: string) => Promise<{ dataUrl?: string; durationStr?: string } | null>;
      aiPickChatAttachments?: () => Promise<{
        canceled: boolean;
        items: Array<{
          name: string;
          kind: 'image' | 'document' | 'text' | 'video';
          mimeType: string;
          data: string;
          previewUrl?: string;
          filePath?: string;
          duration?: string;
        }>;
      }>;
      aiTranscribeDictation?: (audioBase64: string, audioMimeType?: string) => Promise<{
        success: boolean;
        text: string;
        status?: 'ok' | 'no_speech' | 'unintelligible' | 'error';
        error?: string;
      }>;
      aiLiveTranscribeStart?: () => Promise<{ success: boolean; error?: string }>;
      aiLiveTranscribeChunk?: (base64Pcm: string) => void;
      aiLiveTranscribeStop?: () => Promise<{ success: boolean }>;
      onAiLiveTranscribeEvent?: (
        callback: (ev: { type: 'interim' | 'final' | 'error' | 'closed'; text?: string; error?: string }) => void
      ) => () => void;
      aiSaveMarkdownFile?: (defaultName: string, content: string) => Promise<{ success: boolean; canceled?: boolean; filePath?: string }>;
      aiCopyImage?: (dataUrl: string) => Promise<{ success: boolean; error?: string }>;
      aiCopyFile?: (filePath: string) => Promise<{ success: boolean; error?: string }>;
      aiDownloadImage?: (
        dataUrl: string,
        suggestedName?: string
      ) => Promise<{ success: boolean; canceled?: boolean; filePath?: string; fileName?: string; error?: string }>;
      aiDownloadVideo?: (payload: {
        filePath?: string;
        dataBase64?: string;
        suggestedName?: string;
        mimeType?: string;
      }) => Promise<{ success: boolean; canceled?: boolean; filePath?: string; fileName?: string; error?: string }>;
      aiLoadChatStore?: () => Promise<{ success: boolean; store: any | null }>;
      aiSaveChatStore?: (store: any) => Promise<{ success: boolean; error?: string }>;
      aiGenerateTitle?: (promptText: string) => Promise<{ success: boolean; title: string }>;
      aiGenerateImage?: (payload: {
        requestId?: string;
        prompt: string;
        aspectRatio?: string;
        imageSize?: '512' | '1K' | '2K' | '4K';
        transparent?: boolean;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        filePath?: string;
        name?: string;
        mimeType?: string;
        data?: string;
        previewUrl?: string;
        text?: string;
        modelUsed?: string;
        error?: string;
      }>;
      aiGenerateVideo?: (payload: {
        requestId?: string;
        prompt: string;
        aspectRatio?: '16:9' | '9:16';
        resolution?: '360p' | '720p' | '1080p';
        durationSeconds?: number;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
        sourceVideoPath?: string;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        filePath?: string;
        name?: string;
        mimeType?: string;
        previewUrl?: string;
        duration?: string;
        text?: string;
        modelUsed?: string;
        error?: string;
      }>;
      aiGenerateMusic?: (payload: {
        requestId?: string;
        prompt: string;
        format?: 'mp3' | 'wav';
        clipOnly?: boolean;
        referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        filePath?: string;
        name?: string;
        mimeType?: string;
        text?: string;
        modelUsed?: string;
        error?: string;
      }>;
      aiGenerateVoiceover?: (payload: {
        requestId?: string;
        text: string;
        voice?: string;
      }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        filePath?: string;
        name?: string;
        mimeType?: string;
        modelUsed?: string;
        error?: string;
      }>;
      aiWebSearch?: (payload: { requestId?: string; query: string }) => Promise<{
        success: boolean;
        cancelled?: boolean;
        answer?: string;
        sources?: Array<{ title: string; url: string }>;
        error?: string;
      }>;
      aiSaveTextFile?: (
        defaultName: string,
        content: string
      ) => Promise<{ success: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      aiDownloadAudio?: (payload: {
        filePath?: string;
        suggestedName?: string;
        mimeType?: string;
      }) => Promise<{ success: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      aiLiveCallStart?: (payload?: {
        systemInstruction?: string;
        voice?: string;
      }) => Promise<{ success: boolean; error?: string }>;
      aiLiveCallChunk?: (base64Pcm16k: string) => void;
      aiLiveCallStop?: () => Promise<{ success: boolean }>;
      onAiLiveCallEvent?: (
        callback: (ev: {
          type: 'audio' | 'input-transcript' | 'output-transcript' | 'interrupted' | 'turn-complete' | 'error' | 'closed';
          data?: string;
          mimeType?: string;
          text?: string;
          error?: string;
        }) => void
      ) => () => void;

      // Window State IPC
      toggleFullscreen?: () => Promise<boolean>;
      isFullScreen?: () => Promise<boolean>;
      onFullscreenChange?: (callback: (isFullScreen: boolean) => void) => void;
    };
  }
}

// --------------------------------------------------------
// RECORDING TYPES
// --------------------------------------------------------
export interface RecordingSettings {
  outputFolder: string;
  format: 'mp4' | 'mkv';
  videoEncoder: 'auto' | 'software';
  resolution: { width: number; height: number };
  fps: number;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
}


// --------------------------------------------------------
// AUDIO TYPES
// --------------------------------------------------------
export interface AudioDevice {
  id: string;
  name: string;
  isDefault: boolean;
}

export interface AudioMeter {
  id: string;
  rms: number;     // e.g. -18.5 dB
  peak: number;    // e.g. -3.2 dB
  clipping: boolean;
}

export type AudioSourceType = 'mic' | 'desktop';

export interface AudioSource {
  id: string;
  type: AudioSourceType;
  name: string;
  deviceId: string;
  volume: number; // Volume in dB (e.g. 0 is unity, -60 is silent)
  muted: boolean;
  solo: boolean;
  syncOffset?: number; // In milliseconds (e.g. 0ms, -500 to 500)
  voiceEffect?: string; // Voice Changer effect (e.g. 'None', 'Helium Soft', etc.)
  noiseSuppression?: boolean; // Per-microphone noise suppression
  noiseSuppressionLevel?: number; // Noise suppression intensity (1 to 100)
}

export interface PlaylistItem {
  id: string;
  name: string;
  url: string;
  filePath?: string;
  duration?: number;
}
