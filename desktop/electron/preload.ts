import { contextBridge, ipcRenderer } from 'electron';
import type { AudioDevice, AudioMeter } from '../../shared/types';

contextBridge.exposeInMainWorld('electronAPI', {
  platform: process.platform,
  // Device Enumeration
  getCameras: () => ipcRenderer.invoke('camera:list'),
  getDisplays: () => ipcRenderer.invoke('display:list'),
  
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

  // --- Audio IPC ---
  getAudioInputDevices: () => ipcRenderer.invoke('audio:list-inputs'),
  getAudioOutputDevices: () => ipcRenderer.invoke('audio:list-outputs'),
  
  addAudioSource: (sourceId: string, deviceId: string, isDesktop: boolean) => 
    ipcRenderer.invoke('audio:add-source', sourceId, deviceId, isDesktop),
    
  removeAudioSource: (sourceId: string) => ipcRenderer.invoke('audio:remove-source', sourceId),
  setAudioVolume: (sourceId: string, volumeDb: number) => ipcRenderer.invoke('audio:set-volume', sourceId, volumeDb),
  setAudioMute: (sourceId: string, muted: boolean) => ipcRenderer.invoke('audio:set-mute', sourceId, muted),
  setAudioSolo: (sourceId: string, solo: boolean) => ipcRenderer.invoke('audio:set-solo', sourceId, solo),
  setAudioMonitoring: (deviceId: string) => ipcRenderer.invoke('audio:set-monitoring', deviceId),
  
  onAudioMeters: (callback: (meters: AudioMeter[]) => void) => {
    ipcRenderer.removeAllListeners('audio:meters');
    ipcRenderer.on('audio:meters', (_event, meters: AudioMeter[]) => callback(meters));
  },
  removeAudioMetersListener: () => {
    ipcRenderer.removeAllListeners('audio:meters');
  },

  // ----------------------------------------------------
  // APP UTILS
  // ----------------------------------------------------
  openExternal: (url: string) => ipcRenderer.invoke('app:open-external', url),

  // ----------------------------------------------------
  // RECORDING
  // ----------------------------------------------------
  getPicturesPath: () => ipcRenderer.invoke('app:get-pictures-path'),
  getVideosPath: () => ipcRenderer.invoke('app:get-videos-path'),
  selectOutputFolder: () => ipcRenderer.invoke('recording:select-folder'),
  startRecording: (path: string, settings: any) => ipcRenderer.invoke('recording:start', path, settings),
  stopRecording: () => ipcRenderer.invoke('recording:stop'),
  pauseRecording: () => ipcRenderer.invoke('recording:pause'),
  resumeRecording: () => ipcRenderer.invoke('recording:resume'),
  updateRecordingLayout: (layoutJson: string) => ipcRenderer.invoke('recording:update-layout', layoutJson),
  saveFrontendRecording: (path: string, buffer: ArrayBuffer, settings?: any) => ipcRenderer.invoke('recording:save-frontend', path, buffer, settings),

  // ----------------------------------------------------
  // STREAMING
  // ----------------------------------------------------
  saveStreamingSettings: (settings: any) => ipcRenderer.invoke('streaming:save-settings', settings),
  loadStreamingSettings: () => ipcRenderer.invoke('streaming:load-settings'),
  startStreaming: (streamKey: string) => ipcRenderer.invoke('streaming:start', streamKey),
  stopStreaming: () => ipcRenderer.invoke('streaming:stop'),

  // ----------------------------------------------------
  // VIRTUAL CAMERA
  // ----------------------------------------------------
  startVirtualCamera: () => ipcRenderer.invoke('vcam:start'),
  stopVirtualCamera: () => ipcRenderer.invoke('vcam:stop'),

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
  // WINDOW STATE
  // ----------------------------------------------------
  toggleFullscreen: () => ipcRenderer.invoke('window:toggle-fullscreen'),
  isFullScreen: () => ipcRenderer.invoke('window:is-fullscreen'),
  onFullscreenChange: (callback: (isFullScreen: boolean) => void) => {
    ipcRenderer.removeAllListeners('window:fullscreen-change');
    ipcRenderer.on('window:fullscreen-change', (_event, isFullScreen) => callback(isFullScreen));
  },
});
