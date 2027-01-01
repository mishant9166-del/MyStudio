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

export interface LayoutSlot {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BaseSource {
  id: string;
  type: SourceType;
  name: string;
  visible: boolean;
  locked: boolean;
  zIndex: number;
  transform: Transform;
  /** Optional split-screen slot rectangle kept separate from the fitted picture transform. */
  layoutSlot?: LayoutSlot;
  crop: Crop;
  zoom?: number;
  opacity: number; // 0 to 1
  flipX?: boolean;
  flipY?: boolean;
  cornerRadius?: number; // 0 to 100
  borderWidth?: number; // 0 to 40 px in logical 1920x1080 space
  borderColor?: string; // hex color, default '#FFFFFF'
  shadowEnabled?: boolean;
  /** Optional per-source ISO recording flag (defaults to false). */
  isoEnabled?: boolean;
}

export interface ChromaBrushStroke {
  id: string;
  mode: 'erase' | 'keep' | 'reset';
  size: number; // normalized to video width (0..1)
  softness: number; // 0..100
  strength: number; // 0..100
  points: Array<{ x: number; y: number }>; // normalized video-frame coordinates (0..1)
}

export interface CameraPictureSettings {
  exposure: number;   // -1.0 to +1.0 EV
  brightness: number; // -100 to +100
  contrast: number;   // -100 to +100
  saturation: number; // -100 to +100
  warmth: number;     // -100 to +100
}

export interface CameraSource extends BaseSource {
  type: 'camera';
  deviceId: string;
  chromaMaskStrokes?: ChromaBrushStroke[];
  cameraResolution?: '1080p' | '720p';
  cameraFps?: 30 | 60;
  backdropMode?: 'none' | 'blur' | 'color' | 'image' | 'chroma';
  backdropColor?: string;
  backdropImage?: string;
  backdropBlurAmount?: number;
  backdropEdgeFeather?: number;
  backdropEdgeRefinement?: boolean;
  backdropDebugMask?: boolean;
  cameraPicture?: CameraPictureSettings;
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

export interface MediaPictureSettings {
  brightness: number; // -50 to +50
  contrast: number;   // -50 to +50
  saturation: number; // -100 to +100
}

export interface ImageSource extends BaseSource {
  type: 'image';
  filePath: string;
  mediaFit?: 'fit' | 'fill' | 'crop';
  mediaPicture?: MediaPictureSettings;
  videoSpeed?: number;       // 0.5 to 2 (default 1)
  videoLoop?: boolean;       // default true
  videoAutoplay?: boolean;   // default true
  videoStartSec?: number;    // default 0
  videoEndSec?: number;      // optional end bound in seconds
  videoMuted?: boolean;      // default false
  videoVolume?: number;      // 0..1 (default 1)
  videoMonitor?: boolean;    // headphone monitoring (default false)
}

export interface PdfSource extends BaseSource {
  type: 'pdf';
  file?: string;
  currentPage?: number;
  totalPages?: number;
  scrollOffset?: number;
  pdfFit?: 'page' | 'width' | 'fill';
  pdfRotation?: number; // 0, 90, 180, 270
  pdfBackground?: 'white' | 'dark' | 'none';
  pdfShowPageNumber?: boolean;
}

export interface PowerPointSource extends BaseSource {
  type: 'powerpoint';
  file?: string;
  pptFit?: 'fit' | 'fill';
  pptAutoAdvance?: boolean;
  pptIntervalSec?: number; // seconds per slide (default 10)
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
// MAGIC EFFECTS
// --------------------------------------------------------
export interface SelectedMagicEffect {
  instanceId: string;
  effectId: string;
  name: string;
  folder: string;
  enabled: boolean;
  size: number;     // 0.1 .. 2.0 (default 1.0)
  x: number;        // -0.5 .. 0.5 normalized offset (default 0)
  y: number;        // -0.5 .. 0.5 normalized offset (default 0)
  strength: number; // 0 .. 100 (default 80)
  rotation?: number; // degrees (default 0)
  flipX?: boolean;   // horizontal mirror (default false)
}

export interface CustomMagicEffect {
  id: string;
  name: string;
  folder: string;
  kind: 'image' | 'badge';
  filePath?: string;
  ext?: string;
  dataUrl?: string;
  badgeText?: string;
  badgeColor?: string;
  createdAt: number;
}

export interface MagicEffectsLibraryState {
  favorites: string[];
  customFolders: string[];
  customEffects: CustomMagicEffect[];
}

// --------------------------------------------------------
// SCENES
// --------------------------------------------------------
export interface Scene {
  id: string;
  name: string;
  sources: SceneSource[];
  selectedEffects?: SelectedMagicEffect[];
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
      loadMagicEffects?: () => Promise<MagicEffectsLibraryState>;
      saveMagicEffects?: (state: MagicEffectsLibraryState) => Promise<{ ok: boolean; error?: string }>;
      importMagicEffectFiles?: (targetFolder?: string) => Promise<{ canceled: boolean; effects: CustomMagicEffect[] }>;
      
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
      prepareSourceAudioCapture?: (target: { kind: 'frame'; sourceId: string } | { kind: 'desktop-loopback' }) => Promise<{ ok: boolean }>;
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
      streamRecordingStart?: (path: string, settings?: any) => Promise<{ ok: boolean; id?: string; partialPath?: string; error?: string }>;
      streamRecordingChunk?: (chunk: Uint8Array) => Promise<{ ok: boolean; error?: string; bytesWritten?: number }>;
      streamRecordingStop?: (settings?: any) => Promise<{ ok: boolean; fullPath?: string; partialPath?: string; encoder?: string; error?: string }>;
      listRecoverableRecordings?: () => Promise<Array<{ id: string; targetPath: string; partialPath: string; startedAt: string; bytesWritten: number }>>;
      recoverPartialRecording?: (id: string) => Promise<{ ok: boolean; fullPath?: string; error?: string }>;
      discardPartialRecording?: (id: string) => Promise<{ ok: boolean }>;
      onRecordingSaveProgress?: (callback: (payload: { status: string; percent?: number; encoder?: string; error?: string }) => void) => () => void;

      // Streaming IPC
      saveStreamingSettings: (settings: any) => Promise<boolean>;
      loadStreamingSettings: () => Promise<any>;
      startStreaming: (streamKey: string) => Promise<boolean>;
      stopStreaming: () => Promise<void>;
      startFfmpegStream?: (config: { serverUrl: string; streamKey: string; fps: number; videoBitrateKbps: number; audioBitrateKbps: number; preferredEncoder?: string }) => Promise<{ ok: boolean; error?: string }>;
      pushFfmpegStreamChunk?: (chunk: Uint8Array) => Promise<{ ok: boolean; dropped?: boolean; backpressure?: boolean; droppedChunks?: number }>;
      stopFfmpegStream?: () => Promise<{ ok: boolean }>;
      onStreamingStatus?: (callback: (payload: { status: string; attempt?: number; delayMs?: number; restartRecorder?: boolean; codec?: string; droppedChunks?: number; message?: string }) => void) => () => void;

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

      // Local File Logging IPC
      writeLog?: (level: 'INFO' | 'WARN' | 'ERROR', source: string, message: string, detail?: unknown) => Promise<{ ok: boolean; error?: string }>;
      getLogPath?: () => Promise<string>;

      // Video Editor IPC (Batch 4)
      editorImportMediaDialog?: () => Promise<{ canceled: boolean; items: any[]; error?: string }>;
      editorCancelImport?: () => Promise<{ ok: boolean }>;
      onEditorImportProgress?: (callback: (payload: { index: number; total: number; fileName: string; done?: boolean }) => void) => () => void;
      editorProbeMedia?: (filePath: string) => Promise<any>;
      editorSaveProject?: (filePath: string | null, project: any) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; error?: string }>;
      editorOpenProject?: () => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; project?: any; error?: string }>;
      editorAutosave?: (project: any) => Promise<{ ok: boolean; filePath?: string; error?: string }>;
      editorListRecovery?: () => Promise<{ ok: boolean; files: string[]; error?: string }>;
      editorReadAutosave?: (projectId: string) => Promise<{ ok: boolean; project: any | null; error?: string }>;

      // Video Editor Export IPC (Batch 6)
      editorSelectExportFolder?: () => Promise<string | null>;
      editorCheckDiskSpace?: (folderPath: string, requiredBytes: number) => Promise<{ ok: boolean; freeBytes: number | null; requiredBytes?: number; warning?: string }>;
      editorStartExport?: (project: any, options: any) => Promise<{ ok: boolean; canceled?: boolean; outputPath?: string; encoder?: string; error?: string }>;
      editorExportSubtitles?: (
        project: any,
        format: 'srt' | 'vtt',
        defaultName?: string
      ) => Promise<{ ok: boolean; outputPath?: string; cueCount?: number; canceled?: boolean; error?: string }>;
      editorCancelExport?: () => Promise<{ ok: boolean }>;
      onEditorExportProgress?: (callback: (payload: any) => void) => () => void;

      // Live Session to Timeline / ISO Recording IPC (Batch 7)
      sessionRegisterMarkerHotkey?: (accelerator?: string) => Promise<{ ok: boolean; accelerator: string; error?: string }>;
      sessionUnregisterMarkerHotkey?: () => Promise<{ ok: boolean }>;
      onSessionMarkerHotkeyPressed?: (
        callback: (payload: { accelerator: string; pressedAtIso: string }) => void
      ) => () => void;
      sessionCheckIsoDiskSpace?: (
        folderPath: string,
        minFreeBytes?: number
      ) => Promise<{ ok: boolean; stopIso: boolean; freeBytes: number; minFreeBytes: number; warning?: string; error?: string }>;
      sessionIsoStart?: (params: {
        id: string;
        sourceId: string;
        name: string;
        targetPath: string;
        minFreeBytes?: number;
      }) => Promise<{ ok: boolean; id?: string; partialPath?: string; stoppedForDisk?: boolean; error?: string }>;
      sessionIsoChunk?: (
        id: string,
        chunk: Uint8Array,
        minFreeBytes?: number
      ) => Promise<{ ok: boolean; bytesWritten?: number; stoppedForDisk?: boolean; error?: string }>;
      sessionIsoStop?: (id: string) => Promise<{ ok: boolean; filePath?: string; bytesWritten?: number; error?: string }>;
      sessionRemuxIso?: (
        inputPath: string,
        outputPath: string
      ) => Promise<{ ok: boolean; inputPath: string; outputPath: string; canceled?: boolean; error?: string }>;
      sessionCancelRemux?: () => Promise<{ ok: boolean }>;
      sessionSaveManifest?: (manifestPath: string, manifest: any) => Promise<{ ok: boolean; manifestPath?: string; error?: string }>;
      sessionLoadManifest?: (manifestPath: string) => Promise<{ ok: boolean; manifest?: any; error?: string }>;
      onSessionIsoWarning?: (callback: (payload: { message: string }) => void) => () => void;

      // Video Editor Noise Reduction Cache IPC (Batch 8)
      editorPrepareNrCache?: (params: {
        mediaId: string;
        filePath: string;
        durationUs: number;
      }) => Promise<{ ok: boolean; cachePath?: string; cached?: boolean; canceled?: boolean; error?: string }>;
      editorCancelNrCache?: (mediaId?: string) => Promise<{ ok: boolean }>;
      onEditorNrProgress?: (
        callback: (payload: { mediaId: string; percent: number; status: string; error?: string }) => void
      ) => () => void;

      // Whisper Local Transcription IPC (Batch 9 Stage 9A)
      whisperGetStatus?: () => Promise<{
        license: string;
        releaseTag: string;
        modelName: string;
        modelRevision: string;
        runtimeDir: string;
        modelPath: string;
        runtimeReady: boolean;
        runtimeError?: string;
        modelReady: boolean;
        modelError?: string;
        activeJob: 'runtime' | 'model' | 'transcribe' | null;
      }>;
      whisperDownloadRuntime?: () => Promise<{ ok: boolean; exePath?: string; canceled?: boolean; error?: string }>;
      whisperDownloadModel?: () => Promise<{ ok: boolean; modelPath?: string; canceled?: boolean; error?: string }>;
      whisperTranscribeMedia?: (params: {
        mediaId: string;
        filePath: string;
        language?: string;
      }) => Promise<{
        ok: boolean;
        words?: Array<{
          id: string;
          mediaId: string;
          text: string;
          sourceStartUs: number;
          sourceEndUs: number;
        }>;
        language?: string;
        canceled?: boolean;
        error?: string;
      }>;
      whisperCancel?: () => Promise<{ ok: boolean }>;
      onWhisperProgress?: (
        callback: (payload: {
          job: 'runtime' | 'model' | 'transcribe';
          mediaId?: string;
          stage: string;
          percent: number;
          receivedBytes?: number;
          totalBytes?: number;
          message?: string;
          error?: string;
        }) => void
      ) => () => void;

      // Video Editor Silence Removal IPC (Batch 10)
      editorDetectSilences?: (params: {
        project: any;
        primaryTrackId: string;
        settings: any;
      }) => Promise<{
        ok: boolean;
        sourceSilencesByMediaId?: Record<string, Array<{ startUs: number; endUs: number }>>;
        canceled?: boolean;
        error?: string;
      }>;
      editorCancelSilenceDetect?: () => Promise<{ ok: boolean }>;
      onEditorSilenceProgress?: (
        callback: (payload: {
          stage: 'analyzing' | 'done' | 'canceled' | 'error';
          percent: number;
          message?: string;
          error?: string;
        }) => void
      ) => () => void;
      editorVoGetFolder?: () => Promise<{ folderPath: string }>;
      editorVoOpenFolder?: () => Promise<{ ok: boolean; error?: string }>;
      editorVoChooseFolder?: () => Promise<{ canceled: boolean; folderPath: string }>;
      editorVoStart?: (params: {
        startUs: number;
        folderPath?: string;
      }) => Promise<{ ok: boolean; sessionId?: string; tempPath?: string; finalWavPath?: string; error?: string }>;
      editorVoChunk?: (
        sessionId: string,
        chunk: Uint8Array
      ) => Promise<{ ok: boolean; bytesWritten?: number; error?: string }>;
      editorVoFinish?: (sessionId: string) => Promise<{
        ok: boolean;
        filePath?: string;
        name?: string;
        durationUs?: number;
        startUs?: number;
        error?: string;
      }>;
      editorVoCancel?: (sessionId: string) => Promise<{ ok: boolean }>;
      editorVoListRecoverable?: () => Promise<
        Array<{
          id: string;
          tempWebmPath: string;
          finalWavPath: string;
          startUs: number;
          createdAtIso: string;
          sizeBytes: number;
        }>
      >;
      editorVoRecover?: (id: string) => Promise<{
        ok: boolean;
        filePath?: string;
        name?: string;
        durationUs?: number;
        startUs?: number;
        error?: string;
      }>;
      editorVoDiscardRecoverable?: (id: string) => Promise<{ ok: boolean }>;
      editorEndScreenGetDefault?: () => Promise<{ ok: boolean; config: any | null; error?: string }>;
      editorEndScreenSaveDefault?: (config: any) => Promise<{ ok: boolean; error?: string }>;
      editorEndScreenPickImage?: (
        role: 'background' | 'logo'
      ) => Promise<{ ok: boolean; canceled?: boolean; filePath?: string; name?: string; error?: string }>;
      editorEndScreenCheckFiles?: (paths: string[]) => Promise<{ missing: string[] }>;
      editorGetFrame?: (req: {
        filePath: string;
        sourceTimeUs: number;
        heightPx?: number;
        widthPx?: number;
        requestId?: string;
      }) => Promise<{
        ok: boolean;
        dataUrl?: string;
        byteSize?: number;
        durationMs?: number;
        denied?: boolean;
        paused?: boolean;
        canceled?: boolean;
        failed?: boolean;
        placeholder?: boolean;
        error?: string;
      }>;
      editorCancelThumbs?: (payload?: { requestIdPrefix?: string }) => Promise<{ ok: boolean; canceled: number }>;
      editorSetThumbsPaused?: (paused: boolean) => Promise<{ ok: boolean; paused: boolean }>;
      editorRelinkFileDialog?: (expectedKind?: 'video' | 'audio' | 'image') => Promise<{
        canceled: boolean;
        item: any | null;
        error?: string;
      }>;
      editorRelinkFolderDialog?: (missingNames?: string[]) => Promise<{
        canceled: boolean;
        folderPath: string | null;
        items: any[];
        error?: string;
      }>;
      editorPresetsLoad?: () => Promise<{
        ok: boolean;
        presets: any[];
        warning?: string;
        backupPath?: string;
      }>;
      editorPresetsSaveAll?: (presets: any[]) => Promise<{
        ok: boolean;
        warning?: string;
        backupPath?: string;
        error?: string;
      }>;
      editorAudioPickFolder?: (title?: string) => Promise<{
        canceled: boolean;
        folderPath: string | null;
        error?: string;
      }>;
      editorAudioScanFolder?: (folderPath: string) => Promise<{
        ok: boolean;
        items: Array<{ filePath: string; name: string; sizeBytes: number }>;
        error?: string;
      }>;
      editorProxyCreate?: (req: { mediaId: string; filePath: string; durationUs: number; hasAudio?: boolean }) => Promise<{
        ok: boolean;
        proxyPath?: string;
        cached?: boolean;
        paused?: boolean;
        canceled?: boolean;
        error?: string;
      }>;
      editorProxyCancel?: (mediaId?: string) => Promise<{ ok: boolean }>;
      editorProxySetPaused?: (paused: boolean) => Promise<{ ok: boolean; paused: boolean }>;
      editorProxyStatus?: () => Promise<{ paused: boolean; activeMediaId: string | null; proxyPaths: Record<string, string> }>;
      editorProxyClear?: () => Promise<{ ok: boolean }>;
      onEditorProxyProgress?: (callback: (payload: any) => void) => () => void;
      editorLutImportDialog?: () => Promise<{
        canceled: boolean;
        lut: { id: string; name: string; filePath: string; size: number; fileSizeBytes?: number } | null;
        error?: string;
      }>;
      editorLutRead?: (filePath: string) => Promise<{ ok: boolean; content?: string; error?: string }>;
      editorLutCheckFiles?: (paths: string[]) => Promise<{ ok: boolean; missing: string[] }>;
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
