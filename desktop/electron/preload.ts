import { contextBridge, ipcRenderer } from 'electron';
import type { AudioDevice, AudioMeter } from '../../shared/types';

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  // Device Enumeration
  getCameras: async () => {
    try {
      const nativeList = await ipcRenderer.invoke('camera:list');
      if (nativeList && nativeList.length > 0) return nativeList;
    } catch {}
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
        let devices = await navigator.mediaDevices.enumerateDevices();
        let videoDevices = devices.filter(d => d.kind === 'videoinput');
        if (videoDevices.length > 0 && !videoDevices[0].label) {
          try {
            const stream = await navigator.mediaDevices.getUserMedia({ video: true });
            stream.getTracks().forEach(track => track.stop());
            devices = await navigator.mediaDevices.enumerateDevices();
            videoDevices = devices.filter(d => d.kind === 'videoinput');
          } catch {}
        }
        return videoDevices.map((d, index) => ({
          id: d.deviceId,
          name: d.label || `Camera ${index + 1}`
        }));
      }
    } catch (e) {
      console.error('Failed to enumerate cameras:', e);
    }
    return [];
  },
  getDisplays: () => ipcRenderer.invoke('display:list'),
  getScreenSourceId: (displayId: string) => ipcRenderer.invoke('screen:get-source-id', displayId),
  listWindows: () => ipcRenderer.invoke('screen:list-windows'),
  selectScreenArea: () => ipcRenderer.invoke('screen:select-area'),
  
  // Capture Control
  startCamera: (deviceId: string, sourceId: string) => ipcRenderer.invoke('camera:start', deviceId, sourceId),
  stopCamera: (sourceId: string) => ipcRenderer.invoke('camera:stop', sourceId),
  startScreen: (displayId: string, sourceId: string) => ipcRenderer.invoke('display:start', displayId, sourceId),
  stopScreen: (sourceId: string) => ipcRenderer.invoke('display:stop', sourceId),
  
  // Video Frame Streaming (Binary)
  onVideoFrame: (sourceId: string, callback: (buffer: Uint8Array, width: number, height: number) => void) => {
    ipcRenderer.removeAllListeners(`video:frame:${sourceId}`);
    ipcRenderer.on(`video:frame:${sourceId}`, (_event, buffer, width, height) => {
      callback(buffer, width, height);
    });
  },
  removeVideoFrameListener: (sourceId: string) => {
    ipcRenderer.removeAllListeners(`video:frame:${sourceId}`);
  },

  // Image Utilities
  selectImageFile: () => ipcRenderer.invoke('image:select'),
  selectDocumentFile: () => ipcRenderer.invoke('document:select'),
  readDocumentFile: (filePath: string) => ipcRenderer.invoke('document:read', filePath),
  readImageFile: (filePath: string) => ipcRenderer.invoke('image:read', filePath),
  selectPowerPointFile: () => ipcRenderer.invoke('powerpoint:select'),
  startPowerPoint: (sourceId: string, filePath: string) => ipcRenderer.invoke('powerpoint:start', sourceId, filePath),
  stopPowerPoint: (sourceId: string) => ipcRenderer.invoke('powerpoint:stop', sourceId),
  nextPowerPointSlide: (sourceId: string) => ipcRenderer.invoke('powerpoint:next', sourceId),
  prevPowerPointSlide: (sourceId: string) => ipcRenderer.invoke('powerpoint:prev', sourceId),

  startYouTube: (sourceId: string, url: string) => ipcRenderer.invoke('youtube:start', sourceId, url),
  stopYouTube: (sourceId: string) => ipcRenderer.invoke('youtube:stop', sourceId),
  controlYouTube: (sourceId: string, action: string, value?: number | boolean) =>
    ipcRenderer.invoke('youtube:control', sourceId, action, value),
  onYouTubeFrame: (callback: (sourceId: string, jpegBytes: Uint8Array) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, sourceId: string, jpegBytes: Uint8Array) => {
      callback(sourceId, jpegBytes);
    };
    ipcRenderer.on('youtube:frame', handler);
    return () => ipcRenderer.removeListener('youtube:frame', handler);
  },
  onYouTubeStatus: (callback: (sourceId: string, status: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, sourceId: string, status: any) => {
      callback(sourceId, status);
    };
    ipcRenderer.on('youtube:status', handler);
    return () => ipcRenderer.removeListener('youtube:status', handler);
  },

  startWeb: (sourceId: string, url: string) => ipcRenderer.invoke('web:start', sourceId, url),
  stopWeb: (sourceId: string) => ipcRenderer.invoke('web:stop', sourceId),
  controlWeb: (sourceId: string, action: string, value?: string | boolean) =>
    ipcRenderer.invoke('web:control', sourceId, action, value),
  sendWebInput: (sourceId: string, input: any) =>
    ipcRenderer.invoke('web:input', sourceId, input),
  onWebFrame: (callback: (sourceId: string, frameBytes: Uint8Array) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, sourceId: string, frameBytes: Uint8Array) => {
      callback(sourceId, frameBytes);
    };
    ipcRenderer.on('web:frame', handler);
    return () => ipcRenderer.removeListener('web:frame', handler);
  },
  onWebStatus: (callback: (sourceId: string, status: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, sourceId: string, status: any) => {
      callback(sourceId, status);
    };
    ipcRenderer.on('web:status', handler);
    return () => ipcRenderer.removeListener('web:status', handler);
  },

  // --- Audio IPC ---
  getAudioInputDevices: async () => {
    let rawList: Array<{ id: string; name: string; isDefault?: boolean }> = [];
    try {
      const nativeList = await ipcRenderer.invoke('audio:list-inputs');
      if (nativeList && nativeList.length > 0) {
        rawList = nativeList;
      }
    } catch {}

    if (rawList.length === 0) {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
          let devices = await navigator.mediaDevices.enumerateDevices();
          let audioInputs = devices.filter(d => d.kind === 'audioinput');
          if (audioInputs.length > 0 && !audioInputs[0].label) {
            try {
              const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
              stream.getTracks().forEach(track => track.stop());
              devices = await navigator.mediaDevices.enumerateDevices();
              audioInputs = devices.filter(d => d.kind === 'audioinput');
            } catch {}
          }
          rawList = audioInputs.map((d, index) => ({
            id: d.deviceId,
            name: d.label || `Microphone ${index + 1}`
          }));
        }
      } catch (e) {
        console.error('Failed to enumerate audio inputs:', e);
      }
    }

    // Filter out duplicate 'default' alias if real hardware devices exist
    const hasSpecific = rawList.some(d => d.id !== 'default');
    const listToUse = hasSpecific ? rawList.filter(d => d.id !== 'default') : rawList;

    const seenNames = new Set<string>();
    const result = [];
    for (const d of listToUse) {
      let cleanName = (d.name || '').replace(/^Default\s*-\s*/i, '');
      cleanName = cleanName.replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '').trim() || 'Microphone';
      const lower = cleanName.toLowerCase();
      if (!seenNames.has(lower)) {
        seenNames.add(lower);
        result.push({
          id: d.id,
          name: cleanName,
          isDefault: false
        });
      }
    }
    return result;
  },
  getAudioOutputDevices: async () => {
    let rawList: Array<{ id: string; name: string; isDefault?: boolean }> = [];
    try {
      const nativeList = await ipcRenderer.invoke('audio:list-outputs');
      if (nativeList && nativeList.length > 0) {
        rawList = nativeList;
      }
    } catch {}

    if (rawList.length === 0) {
      try {
        if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
          const devices = await navigator.mediaDevices.enumerateDevices();
          const audioOutputs = devices.filter(d => d.kind === 'audiooutput');
          rawList = audioOutputs.map((d, index) => ({
            id: d.deviceId,
            name: d.label || `Speaker ${index + 1}`
          }));
        }
      } catch (e) {
        console.error('Failed to enumerate audio outputs:', e);
      }
    }

    const hasSpecific = rawList.some(d => d.id !== 'default');
    const listToUse = hasSpecific ? rawList.filter(d => d.id !== 'default') : rawList;

    const seenNames = new Set<string>();
    const result = [];
    for (const d of listToUse) {
      let cleanName = (d.name || '').replace(/^Default\s*-\s*/i, '');
      cleanName = cleanName.replace(/\s*\((Bluetooth|Built-in|Hands-Free|Headset).*?\)/gi, '').trim() || 'Speaker';
      const lower = cleanName.toLowerCase();
      if (!seenNames.has(lower)) {
        seenNames.add(lower);
        result.push({
          id: d.id,
          name: cleanName,
          isDefault: false
        });
      }
    }
    return result;
  },
  
  addAudioSource: (sourceId: string, deviceId: string, isDesktop: boolean) => 
    ipcRenderer.invoke('audio:add-source', sourceId, deviceId, isDesktop),
    
  removeAudioSource: (sourceId: string) => ipcRenderer.invoke('audio:remove-source', sourceId),
  setAudioVolume: (sourceId: string, volumeDb: number) => ipcRenderer.invoke('audio:set-volume', sourceId, volumeDb),
  setAudioMute: (sourceId: string, muted: boolean) => ipcRenderer.invoke('audio:set-mute', sourceId, muted),
  setAudioSolo: (sourceId: string, solo: boolean) => ipcRenderer.invoke('audio:set-solo', sourceId, solo),
  setAudioMonitoring: (deviceId: string) => ipcRenderer.invoke('audio:set-monitoring', deviceId),
  prepareSourceAudioCapture: (target: { kind: 'frame'; sourceId: string } | { kind: 'desktop-loopback' }) =>
    ipcRenderer.invoke('audio:prepare-source-capture', target),
  
  onAudioMeters: (callback: (meters: AudioMeter[]) => void) => {
    ipcRenderer.removeAllListeners('audio:meters');
    ipcRenderer.on('audio:meters', (_event, meters: AudioMeter[]) => callback(meters));
  },
  removeAudioMetersListener: () => {
    ipcRenderer.removeAllListeners('audio:meters');
  },
  selectAudioFiles: () => ipcRenderer.invoke('audio:select-files'),
  selectAudioFolder: () => ipcRenderer.invoke('audio:select-folder'),
  readAudioFile: (filePath: string) => ipcRenderer.invoke('audio:read-file', filePath),
  savePlaylist: (tracks: any[]) => ipcRenderer.invoke('audio:save-playlist', tracks),
  loadPlaylist: () => ipcRenderer.invoke('audio:load-playlist'),

  // ----------------------------------------------------
  // APP UTILS
  // ----------------------------------------------------
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),

  // ----------------------------------------------------
  // RECORDING
  // ----------------------------------------------------
  hasNativeEngine: () => ipcRenderer.invoke('app:has-native-engine'),
  getPicturesPath: () => ipcRenderer.invoke('app:get-pictures-path'),
  getVideosPath: () => ipcRenderer.invoke('app:get-videos-path'),
  selectOutputFolder: () => ipcRenderer.invoke('recording:select-folder'),
  startRecording: (path: string, settings: any) => ipcRenderer.invoke('recording:start', path, settings),
  writeRecordingChunk: (chunk: Uint8Array) => ipcRenderer.invoke('recording:write-chunk', chunk),
  stopRecording: () => ipcRenderer.invoke('recording:stop'),
  pauseRecording: () => ipcRenderer.invoke('recording:pause'),
  resumeRecording: () => ipcRenderer.invoke('recording:resume'),
  updateRecordingLayout: (layoutJson: string) => ipcRenderer.invoke('recording:update-layout', layoutJson),
  saveFrontendRecording: (path: string, buffer: ArrayBuffer, settings?: any) => ipcRenderer.invoke('recording:save-frontend', path, buffer, settings),
  streamRecordingStart: (path: string, settings?: any) => ipcRenderer.invoke('recording:stream-start', path, settings),
  streamRecordingChunk: (chunk: Uint8Array) => ipcRenderer.invoke('recording:stream-chunk', chunk),
  streamRecordingStop: (settings?: any) => ipcRenderer.invoke('recording:stream-stop', settings),
  listRecoverableRecordings: () => ipcRenderer.invoke('recording:list-recoverable'),
  recoverPartialRecording: (id: string) => ipcRenderer.invoke('recording:recover-partial', id),
  discardPartialRecording: (id: string) => ipcRenderer.invoke('recording:discard-partial', id),
  onRecordingSaveProgress: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('recording:save-progress', handler);
    return () => ipcRenderer.removeListener('recording:save-progress', handler);
  },

  // ----------------------------------------------------
  // STREAMING
  // ----------------------------------------------------
  saveStreamingSettings: (settings: any) => ipcRenderer.invoke('streaming:save-settings', settings),
  loadStreamingSettings: () => ipcRenderer.invoke('streaming:load-settings'),
  startStreaming: (streamKey: string) => ipcRenderer.invoke('streaming:start', streamKey),
  stopStreaming: () => ipcRenderer.invoke('streaming:stop'),
  startFfmpegStream: (config: any) => ipcRenderer.invoke('streaming:ffmpeg-start', config),
  pushFfmpegStreamChunk: (chunk: Uint8Array) => ipcRenderer.invoke('streaming:ffmpeg-chunk', chunk),
  stopFfmpegStream: () => ipcRenderer.invoke('streaming:ffmpeg-stop'),
  onStreamingStatus: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('streaming:status', handler);
    return () => ipcRenderer.removeListener('streaming:status', handler);
  },

  // ----------------------------------------------------
  // VIRTUAL CAMERA
  // ----------------------------------------------------
  getVirtualCameraStatus: () => ipcRenderer.invoke('vcam:get-status'),
  startVirtualCamera: (cameraId?: string) => ipcRenderer.invoke('vcam:start', cameraId),
  stopVirtualCamera: (cameraId?: string) => ipcRenderer.invoke('vcam:stop', cameraId),
  setVirtualCameraName: (name: string) => ipcRenderer.invoke('vcam:rename', name),
  pushVirtualCameraFrame: (jpegBytes: Uint8Array) => ipcRenderer.send('vcam:push-frame', jpegBytes),
  pushVirtualCameraRawFrame: (rgbaBytes: Uint8Array, width: number, height: number) =>
    ipcRenderer.send('vcam:push-raw-frame', rgbaBytes, width, height),

  // ----------------------------------------------------
  // FILTERS
  // ----------------------------------------------------
  updateSourceFilters: (sourceId: string, filters: any[]) => ipcRenderer.invoke('filters:update', sourceId, filters),

  // ----------------------------------------------------
  saveSnapshot: (dataUrl: string, folderPath: string, prefix: string, copyPaths: string[]) => ipcRenderer.invoke('app:save-snapshot', dataUrl, folderPath, prefix, copyPaths),
  listSnapshots: (folderPath: string, prefix: string) => ipcRenderer.invoke('app:list-snapshots', folderPath, prefix),
  deleteSnapshot: (filePath: string) => ipcRenderer.invoke('app:delete-snapshot', filePath),
  renameSnapshot: (oldPath: string, newName: string) => ipcRenderer.invoke('app:rename-snapshot', oldPath, newName),

  // ----------------------------------------------------
  // RECORDINGS MEDIA
  // ----------------------------------------------------
  listRecordings: (folderPath: string, prefix: string) => ipcRenderer.invoke('app:list-recordings', folderPath, prefix),
  deleteRecording: (filePath: string) => ipcRenderer.invoke('app:delete-recording', filePath),
  renameRecording: (oldPath: string, newName: string) => ipcRenderer.invoke('app:rename-recording', oldPath, newName),
  openRecording: (filePath: string) => ipcRenderer.invoke('app:open-recording', filePath),
  getVideoThumbnail: (filePath: string) => ipcRenderer.invoke('app:get-video-thumbnail', filePath),

  // ----------------------------------------------------
  // CUSTOM ALBUMS
  // ----------------------------------------------------
  createAlbum: (albumName: string) => ipcRenderer.invoke('app:create-album', albumName),
  listAlbums: () => ipcRenderer.invoke('app:list-albums'),
  renameAlbum: (oldName: string, newName: string) => ipcRenderer.invoke('app:rename-album', oldName, newName),
  deleteAlbum: (albumName: string) => ipcRenderer.invoke('app:delete-album', albumName),
  addMediaToAlbum: (albumName: string) => ipcRenderer.invoke('app:add-media-to-album', albumName),
  listAlbumMedia: (albumName: string) => ipcRenderer.invoke('app:list-album-media', albumName),

  // ----------------------------------------------------
  // AI COPILOT
  // ----------------------------------------------------
  aiGetStatus: () => ipcRenderer.invoke('ai:get-status'),
  aiGetReadOnlyDiagnostics: () => ipcRenderer.invoke('ai:get-readonly-diagnostics'),
  aiClearSafeCache: () => ipcRenderer.invoke('ai:clear-safe-cache'),
  aiRelaunchApp: () => ipcRenderer.invoke('ai:relaunch-app'),
  aiWarmUp: () => ipcRenderer.invoke('ai:warm-up'),
  aiSaveKey: (apiKey: string) => ipcRenderer.invoke('ai:save-key', apiKey),
  aiClearKey: () => ipcRenderer.invoke('ai:clear-key'),
  aiRunInteraction: (payload: any) => ipcRenderer.invoke('ai:run-interaction', payload),
  aiCancelInteraction: (requestId?: string) => ipcRenderer.invoke('ai:cancel-interaction', requestId),
  onAiStreamDelta: (callback: (data: { requestId: string; textDelta: string }) => void) => {
    const listener = (_event: any, data: { requestId: string; textDelta: string }) => callback(data);
    ipcRenderer.on('ai:stream-delta', listener);
    return () => ipcRenderer.removeListener('ai:stream-delta', listener);
  },
  aiSpeak: (text: string, voice?: string) => ipcRenderer.invoke('ai:speak', text, voice),
  aiAnalyzeRecording: (payload: any) => ipcRenderer.invoke('ai:analyze-recording', payload),
  aiExportShortClip: (payload: any) => ipcRenderer.invoke('ai:export-short-clip', payload),
  aiPickMediaFile: () => ipcRenderer.invoke('ai:pick-media-file'),
  aiPickChatAttachments: () => ipcRenderer.invoke('ai:pick-chat-attachments'),
  aiTranscribeDictation: (audioBase64: string, audioMimeType?: string) => ipcRenderer.invoke('ai:transcribe-dictation', audioBase64, audioMimeType),
  aiLiveTranscribeStart: () => ipcRenderer.invoke('ai:live-transcribe-start'),
  aiLiveTranscribeChunk: (base64Pcm: string) => ipcRenderer.send('ai:live-transcribe-chunk', base64Pcm),
  aiLiveTranscribeStop: () => ipcRenderer.invoke('ai:live-transcribe-stop'),
  onAiLiveTranscribeEvent: (callback: (ev: { type: 'interim' | 'final' | 'error' | 'closed'; text?: string; error?: string }) => void) => {
    const listener = (_event: any, data: { type: 'interim' | 'final' | 'error' | 'closed'; text?: string; error?: string }) => callback(data);
    ipcRenderer.on('ai:live-transcribe-event', listener);
    return () => ipcRenderer.removeListener('ai:live-transcribe-event', listener);
  },
  aiSaveMarkdownFile: (defaultName: string, content: string) => ipcRenderer.invoke('ai:save-markdown-file', defaultName, content),
  aiCopyImage: (dataUrl: string) => ipcRenderer.invoke('ai:copy-image', dataUrl),
  aiCopyFile: (filePath: string) => ipcRenderer.invoke('ai:copy-file', filePath),
  aiDownloadImage: (dataUrl: string, suggestedName?: string) => ipcRenderer.invoke('ai:download-image', dataUrl, suggestedName),
  aiDownloadVideo: (payload: { filePath?: string; dataBase64?: string; suggestedName?: string; mimeType?: string }) => ipcRenderer.invoke('ai:download-video', payload),
  aiLoadChatStore: () => ipcRenderer.invoke('ai:load-chat-store'),
  aiSaveChatStore: (store: any) => ipcRenderer.invoke('ai:save-chat-store', store),
  aiGenerateTitle: (promptText: string) => ipcRenderer.invoke('ai:generate-title', promptText),
  aiGenerateImage: (payload: {
    requestId?: string;
    prompt: string;
    aspectRatio?: string;
    imageSize?: '512' | '1K' | '2K' | '4K';
    transparent?: boolean;
    referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
  }) => ipcRenderer.invoke('ai:generate-image', payload),
  aiGenerateVideo: (payload: {
    requestId?: string;
    prompt: string;
    aspectRatio?: '16:9' | '9:16';
    resolution?: '360p' | '720p' | '1080p';
    durationSeconds?: number;
    referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
    sourceVideoPath?: string;
  }) => ipcRenderer.invoke('ai:generate-video', payload),
  aiGenerateMusic: (payload: {
    requestId?: string;
    prompt: string;
    format?: 'mp3' | 'wav';
    clipOnly?: boolean;
    referenceImages?: Array<{ mimeType?: string; data?: string; filePath?: string }>;
  }) => ipcRenderer.invoke('ai:generate-music', payload),
  aiGenerateVoiceover: (payload: { requestId?: string; text: string; voice?: string }) =>
    ipcRenderer.invoke('ai:generate-voiceover', payload),
  aiWebSearch: (payload: { requestId?: string; query: string }) =>
    ipcRenderer.invoke('ai:web-search', payload),
  aiSaveTextFile: (defaultName: string, content: string) =>
    ipcRenderer.invoke('ai:save-text-file', defaultName, content),
  aiListFolderFiles: (payload?: { folder?: string; extensions?: string[]; query?: string }) =>
    ipcRenderer.invoke('ai:list-folder-files', payload),
  aiDownloadAudio: (payload: { filePath?: string; suggestedName?: string; mimeType?: string }) =>
    ipcRenderer.invoke('ai:download-audio', payload),
  aiLiveCallStart: (payload?: { serverUrl?: string; authToken?: string; systemInstruction?: string; voice?: string; tools?: any[] }) =>
    ipcRenderer.invoke('ai:live-call-start', payload),
  aiLiveCallChunk: (base64Pcm16k: string) => ipcRenderer.send('ai:live-call-chunk', base64Pcm16k),
  aiLiveCallToolResponse: (functionResponses: Array<{ id?: string; name: string; response: Record<string, any> }>) =>
    ipcRenderer.invoke('ai:live-call-tool-response', functionResponses),
  aiLiveCallStop: () => ipcRenderer.invoke('ai:live-call-stop'),
  onAiLiveCallEvent: (
    callback: (ev: {
      type: 'audio' | 'input-transcript' | 'output-transcript' | 'interrupted' | 'turn-complete' | 'error' | 'closed';
      data?: string;
      mimeType?: string;
      text?: string;
      error?: string;
    }) => void
  ) => {
    const listener = (_event: any, data: any) => callback(data);
    ipcRenderer.on('ai:live-call-event', listener);
    return () => ipcRenderer.removeListener('ai:live-call-event', listener);
  },

  // ----------------------------------------------------
  // WINDOW STATE
  // ----------------------------------------------------
  setGeneralSettings: (settings: {
    asyncFrame?: boolean;
    keepSources?: boolean;
    overlayMode?: boolean;
    showLogo?: boolean;
    betaDevice?: boolean;
    hwAccelMode?: string;
    hwBufferMode?: string;
    videoDevice?: string;
    virtualCameras?: Array<{ id: string; name: string; builtIn?: boolean }>;
  }) => ipcRenderer.invoke('app:set-general-settings', settings),
  getGeneralSettings: () => ipcRenderer.invoke('app:get-general-settings'),
  getPersistedSession: () => ipcRenderer.invoke('app:get-persisted-session'),
  savePersistedSession: (patch: {
    user?: { name: string; email?: string; phone?: string; user_id?: string } | null;
    theme?: 'light' | 'dark';
    language?: string;
    deviceId?: string;
  }) => ipcRenderer.invoke('app:save-persisted-session', patch),
  getGraphicsInfo: () => ipcRenderer.invoke('app:get-graphics-info'),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  onWindowVisibilityChange: (callback: (isHidden: boolean) => void) => {
    ipcRenderer.removeAllListeners('window:visibility-change');
    ipcRenderer.on('window:visibility-change', (_event, isHidden) => callback(isHidden));
  },
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullScreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  onFullscreenChange: (callback: (isFullScreen: boolean) => void) => {
    ipcRenderer.removeAllListeners('window:fullscreen-change');
    ipcRenderer.on('window:fullscreen-change', (_event, isFullScreen) => callback(isFullScreen));
  },

  // ----------------------------------------------------
  // LOCAL FILE LOGGING
  // ----------------------------------------------------
  writeLog: (level: 'INFO' | 'WARN' | 'ERROR', source: string, message: string, detail?: unknown) =>
    ipcRenderer.invoke('log:write', level, source, message, detail),
  getLogPath: () => ipcRenderer.invoke('log:get-path'),

  // ----------------------------------------------------
  // VIDEO EDITOR (Batch 4)
  // ----------------------------------------------------
  editorImportMediaDialog: () => ipcRenderer.invoke('editor:import-media-dialog'),
  editorCancelImport: () => ipcRenderer.invoke('editor:cancel-import'),
  onEditorImportProgress: (callback: (payload: { index: number; total: number; fileName: string; done?: boolean }) => void) => {
    const handler = (_event: any, payload: any) => callback(payload);
    ipcRenderer.on('editor:import-media-progress', handler);
    return () => ipcRenderer.removeListener('editor:import-media-progress', handler);
  },
  editorProbeMedia: (filePath: string) => ipcRenderer.invoke('editor:probe-media', filePath),
  editorSaveProject: (filePath: string | null, project: any) =>
    ipcRenderer.invoke('editor:save-project', filePath, project),
  editorOpenProject: () => ipcRenderer.invoke('editor:open-project'),
  editorAutosave: (project: any) => ipcRenderer.invoke('editor:autosave', project),
  editorListRecovery: () => ipcRenderer.invoke('editor:list-recovery'),
  editorReadAutosave: (projectId: string) => ipcRenderer.invoke('editor:read-autosave', projectId),

  // Video Editor Export IPC (Batch 6)
  editorSelectExportFolder: () => ipcRenderer.invoke('editor:select-export-folder'),
  editorCheckDiskSpace: (folderPath: string, requiredBytes: number) =>
    ipcRenderer.invoke('editor:check-disk-space', folderPath, requiredBytes),
  editorStartExport: (project: any, options: any) =>
    ipcRenderer.invoke('editor:start-export', project, options),
  editorExportSubtitles: (project: any, format: 'srt' | 'vtt', defaultName?: string) =>
    ipcRenderer.invoke('editor:export-subtitles', project, format, defaultName),
  editorCancelExport: () => ipcRenderer.invoke('editor:cancel-export'),
  onEditorExportProgress: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('editor:export-progress', handler);
    return () => ipcRenderer.removeListener('editor:export-progress', handler);
  },

  // Live Session to Timeline / ISO Recording IPC (Batch 7)
  sessionRegisterMarkerHotkey: (accelerator?: string) =>
    ipcRenderer.invoke('session:register-marker-hotkey', accelerator),
  sessionUnregisterMarkerHotkey: () => ipcRenderer.invoke('session:unregister-marker-hotkey'),
  onSessionMarkerHotkeyPressed: (callback: (payload: { accelerator: string; pressedAtIso: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { accelerator: string; pressedAtIso: string }) =>
      callback(payload);
    ipcRenderer.on('session:marker-hotkey-pressed', handler);
    return () => ipcRenderer.removeListener('session:marker-hotkey-pressed', handler);
  },
  sessionCheckIsoDiskSpace: (folderPath: string, minFreeBytes?: number) =>
    ipcRenderer.invoke('session:check-iso-disk-space', folderPath, minFreeBytes),
  sessionIsoStart: (params: { id: string; sourceId: string; name: string; targetPath: string; minFreeBytes?: number }) =>
    ipcRenderer.invoke('session:iso-start', params),
  sessionIsoChunk: (id: string, chunk: Uint8Array, minFreeBytes?: number) =>
    ipcRenderer.invoke('session:iso-chunk', id, chunk, minFreeBytes),
  sessionIsoStop: (id: string) => ipcRenderer.invoke('session:iso-stop', id),
  sessionRemuxIso: (inputPath: string, outputPath: string) =>
    ipcRenderer.invoke('session:remux-iso', inputPath, outputPath),
  sessionCancelRemux: () => ipcRenderer.invoke('session:cancel-remux'),
  sessionSaveManifest: (manifestPath: string, manifest: any) =>
    ipcRenderer.invoke('session:save-manifest', manifestPath, manifest),
  sessionLoadManifest: (manifestPath: string) => ipcRenderer.invoke('session:load-manifest', manifestPath),
  onSessionIsoWarning: (callback: (payload: { message: string }) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { message: string }) => callback(payload);
    ipcRenderer.on('session:iso-warning', handler);
    return () => ipcRenderer.removeListener('session:iso-warning', handler);
  },

  // Video Editor Noise Reduction Cache IPC (Batch 8)
  editorPrepareNrCache: (params: { mediaId: string; filePath: string; durationUs: number }) =>
    ipcRenderer.invoke('editor:prepare-nr-cache', params),
  editorCancelNrCache: (mediaId?: string) => ipcRenderer.invoke('editor:cancel-nr-cache', mediaId),
  onEditorNrProgress: (
    callback: (payload: { mediaId: string; percent: number; status: string; error?: string }) => void
  ) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('editor:nr-progress', handler);
    return () => ipcRenderer.removeListener('editor:nr-progress', handler);
  },

  // Whisper Local Transcription IPC (Batch 9 Stage 9A)
  whisperGetStatus: () => ipcRenderer.invoke('whisper:get-status'),
  whisperDownloadRuntime: () => ipcRenderer.invoke('whisper:download-runtime'),
  whisperDownloadModel: () => ipcRenderer.invoke('whisper:download-model'),
  whisperTranscribeMedia: (params: { mediaId: string; filePath: string; language?: string }) =>
    ipcRenderer.invoke('whisper:transcribe-media', params),
  whisperCancel: () => ipcRenderer.invoke('whisper:cancel'),
  onWhisperProgress: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('whisper:progress', handler);
    return () => ipcRenderer.removeListener('whisper:progress', handler);
  },

  // Video Editor Silence Removal IPC (Batch 10)
  editorDetectSilences: (params: { project: any; primaryTrackId: string; settings: any }) =>
    ipcRenderer.invoke('editor:detect-silences', params),
  editorCancelSilenceDetect: () => ipcRenderer.invoke('editor:cancel-silence-detect'),
  onEditorSilenceProgress: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('editor:silence-progress', handler);
    return () => ipcRenderer.removeListener('editor:silence-progress', handler);
  },

  // Video Editor Voiceover Recording IPC (Step C1)
  editorVoGetFolder: () => ipcRenderer.invoke('editor:vo-get-folder'),
  editorVoOpenFolder: () => ipcRenderer.invoke('editor:vo-open-folder'),
  editorVoChooseFolder: () => ipcRenderer.invoke('editor:vo-choose-folder'),
  editorVoStart: (params: { startUs: number; folderPath?: string }) =>
    ipcRenderer.invoke('editor:vo-start', params),
  editorVoChunk: (sessionId: string, chunk: Uint8Array) =>
    ipcRenderer.invoke('editor:vo-chunk', sessionId, chunk),
  editorVoFinish: (sessionId: string) => ipcRenderer.invoke('editor:vo-finish', sessionId),
  editorVoCancel: (sessionId: string) => ipcRenderer.invoke('editor:vo-cancel', sessionId),
  editorVoListRecoverable: () => ipcRenderer.invoke('editor:vo-list-recoverable'),
  editorVoRecover: (id: string) => ipcRenderer.invoke('editor:vo-recover', id),
  editorVoDiscardRecoverable: (id: string) => ipcRenderer.invoke('editor:vo-discard-recoverable', id),

  // Video Editor End Screen IPC (Step E)
  editorEndScreenGetDefault: () => ipcRenderer.invoke('editor:end-screen-get-default'),
  editorEndScreenSaveDefault: (config: any) => ipcRenderer.invoke('editor:end-screen-save-default', config),
  editorEndScreenPickImage: (role: 'background' | 'logo') =>
    ipcRenderer.invoke('editor:end-screen-pick-image', role),
  editorEndScreenCheckFiles: (paths: string[]) => ipcRenderer.invoke('editor:end-screen-check-files', paths),

  // Video Editor Thumbnails & Filmstrips (Stage R2, memory-only cache)
  editorGetFrame: (req: {
    filePath: string;
    sourceTimeUs: number;
    heightPx?: number;
    widthPx?: number;
    requestId?: string;
  }) => ipcRenderer.invoke('editor:get-frame', req),
  editorCancelThumbs: (payload?: { requestIdPrefix?: string }) =>
    ipcRenderer.invoke('editor:cancel-thumbs', payload),
  editorSetThumbsPaused: (paused: boolean) =>
    ipcRenderer.invoke('editor:set-thumbs-paused', paused),

  // Offline Ed25519 License Verification
  verifyOfflineLicenseToken: (token: string, expectedUserId: string, expectedDeviceId: string) =>
    ipcRenderer.invoke('license:verify-offline-token', token, expectedUserId, expectedDeviceId),
  recordOnlineVerification: (serverTimeMs?: number) =>
    ipcRenderer.invoke('license:record-online-verification', serverTimeMs),
  getPersistedLicenseLock: () => ipcRenderer.invoke('license:get-persisted-lock'),
  setPersistedLicenseLock: (lock: { user_id: string; reason: string } | null) =>
    ipcRenderer.invoke('license:set-persisted-lock', lock),

  // Scene Project Persistence (App Data + Backup + Migration)
  loadSceneState: () => ipcRenderer.invoke('scenes:load-state'),
  saveSceneState: (state: any) => ipcRenderer.invoke('scenes:save-state', state),
  saveSceneMigrationBackup: (rawLegacyJson: string) =>
    ipcRenderer.invoke('scenes:save-migration-backup', rawLegacyJson),

  // Magic Effects Library Persistence & Import
  loadMagicEffects: () => ipcRenderer.invoke('magic-effects:load'),
  saveMagicEffects: (state: any) => ipcRenderer.invoke('magic-effects:save', state),
  importMagicEffectFiles: (targetFolder?: string) =>
    ipcRenderer.invoke('magic-effects:import-dialog', targetFolder),

  // Video Editor Relink Missing Media (Stage 6A)
  editorRelinkFileDialog: (expectedKind?: 'video' | 'audio' | 'image') =>
    ipcRenderer.invoke('editor:relink-file-dialog', expectedKind),
  editorRelinkFolderDialog: (missingNames?: string[]) =>
    ipcRenderer.invoke('editor:relink-folder-dialog', missingNames),

  // Video Editor Export Presets (Stage 6B)
  editorPresetsLoad: () => ipcRenderer.invoke('editor:presets-load'),
  editorPresetsSaveAll: (presets: any[]) => ipcRenderer.invoke('editor:presets-save-all', presets),

  // Video Editor Audio Library Local Folders (Option A)
  editorAudioPickFolder: (title?: string) => ipcRenderer.invoke('editor:audio-pick-folder', title),
  editorAudioScanFolder: (folderPath: string) => ipcRenderer.invoke('editor:audio-scan-folder', folderPath),

  // Video Editor Proxy Editing (Stage 6C — export ALWAYS uses originals)
  editorProxyCreate: (req: { mediaId: string; filePath: string; durationUs: number; hasAudio?: boolean }) =>
    ipcRenderer.invoke('editor:proxy-create', req),
  editorProxyCancel: (mediaId?: string) => ipcRenderer.invoke('editor:proxy-cancel', mediaId),
  editorProxySetPaused: (paused: boolean) => ipcRenderer.invoke('editor:proxy-set-paused', paused),
  editorProxyStatus: () => ipcRenderer.invoke('editor:proxy-status'),
  editorProxyClear: () => ipcRenderer.invoke('editor:proxy-clear'),
  onEditorProxyProgress: (callback: (payload: any) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: any) => callback(payload);
    ipcRenderer.on('editor:proxy-progress', handler);
    return () => ipcRenderer.removeListener('editor:proxy-progress', handler);
  },

  // Video Editor .cube 3D LUTs & Adjustment Layers (Stage 6D)
  editorLutImportDialog: () => ipcRenderer.invoke('editor:lut-import-dialog'),
  editorLutRead: (filePath: string) => ipcRenderer.invoke('editor:lut-read', filePath),
  editorLutCheckFiles: (paths: string[]) => ipcRenderer.invoke('editor:lut-check-files', paths),
});
