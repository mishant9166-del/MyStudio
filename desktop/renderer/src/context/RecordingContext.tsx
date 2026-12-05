import React, { createContext, useContext, useState, useEffect } from 'react';
import type { RecordingSettings } from '../../../../shared/types';

interface RecordingContextType {
  isRecording: boolean;
  isPaused: boolean;
  isSaving: boolean;
  recordingTime: number; // in seconds
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;
  pauseRecording: () => Promise<void>;
  resumeRecording: () => Promise<void>;
}

const RecordingContext = createContext<RecordingContextType | null>(null);

export const RecordingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  useEffect(() => {
    const handleSaved = () => setIsSaving(false);
    window.addEventListener('recording-stopped-successfully', handleSaved);
    window.addEventListener('recording-stopped-error', handleSaved);
    return () => {
       window.removeEventListener('recording-stopped-successfully', handleSaved);
       window.removeEventListener('recording-stopped-error', handleSaved);
    };
  }, []);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isRecording && !isPaused) {
      interval = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } else if (!isRecording) {
      setRecordingTime(0);
    }
    return () => clearInterval(interval);
  }, [isRecording, isPaused]);

  const pauseRecording = async () => {
    setIsPaused(true);
    window.dispatchEvent(new CustomEvent('recording-paused'));
  };

  const resumeRecording = async () => {
    setIsPaused(false);
    window.dispatchEvent(new CustomEvent('recording-resumed'));
  };

  const startRecording = async () => {
    // Read latest settings from local storage, fallback to defaults
    const isMac = (window as any).electronAPI?.platform === 'darwin' || navigator.userAgent.includes('Mac');
    let folderPath = localStorage.getItem('mystudio_recording_path');
    if (isMac && folderPath && /^[a-zA-Z]:\\/.test(folderPath)) {
      folderPath = null;
    }
    if (!folderPath && (window as any).electronAPI?.getVideosPath) {
      folderPath = await (window as any).electronAPI.getVideosPath();
    }
    const defaultFolder = (window as any).electronAPI?.platform === 'win32' ? 'C:\\Videos\\MyStudio' : 'MyStudio';
    folderPath = folderPath || defaultFolder;
    
    const prefix = localStorage.getItem('mystudio_recording_prefix') || 'My Recording';
    const format = (localStorage.getItem('mystudio_recording_format') || 'MP4').toLowerCase();
    
    let maxCount = 0;
    if ((window as any).electronAPI?.listRecordings) {
      try {
        const files = await (window as any).electronAPI.listRecordings(folderPath, prefix);
        const prefixLower = prefix.toLowerCase();
        for (const f of files) {
          const fileLower = f.name.toLowerCase();
          if (fileLower.startsWith(prefixLower)) {
            const lastDot = fileLower.lastIndexOf('.');
            const remainder = fileLower.substring(prefixLower.length, lastDot);
            if (remainder.startsWith(' ') && /^\d+$/.test(remainder.substring(1))) {
               const num = parseInt(remainder.substring(1), 10);
               if (num > maxCount) maxCount = num;
            }
          }
        }
      } catch (e) {
        console.error("Failed to calculate next recording number:", e);
      }
    }
    
    const filename = `${prefix} ${maxCount + 1}.${format}`;
    const sep = folderPath.includes('\\') && !folderPath.includes('/') ? '\\' : '/';
    const fullPath = `${folderPath}${sep}${filename}`;

    // Parse Resolution string (e.g., "1920x1080")
    const resStr = localStorage.getItem('mystudio_recording_resolution') || '1920x1080';
    const [width, height] = resStr.split('x').map(Number);
    
    // Parse FPS
    const fps = parseInt(localStorage.getItem('mystudio_recording_framerate') || '30', 10);
    
    // Parse Bitrate Type and Max Bitrate
    const bitrateType = localStorage.getItem('mystudio_recording_bitrate_type') || 'CBR';
    const maxBitrateKbps = parseInt(localStorage.getItem('mystudio_recording_max_bitrate') || '20000', 10);
    
    // Parse Preset
    const preset = localStorage.getItem('mystudio_recording_preset') || 'Quality';

    const settings: RecordingSettings = {
      outputFolder: folderPath,
      format: format,
      videoEncoder: localStorage.getItem('mystudio_recording_encoder') || 'Intel Quick Sync (Hardware)',
      resolution: { width: width || 1920, height: height || 1080 },
      fps: fps || 30,
      videoBitrateKbps: parseInt(localStorage.getItem('mystudio_recording_video_bitrate') || '3000', 10),
      audioBitrateKbps: parseInt(localStorage.getItem('mystudio_recording_audio_bitrate') || '128', 10),
      // Add dynamic settings that might not be in the strict TypeScript interface yet
      bitrateType: bitrateType,
      maxBitrateKbps: maxBitrateKbps,
      preset: preset
    } as any;

    // Optimistic UI updates
    setIsRecording(true);
    setIsPaused(false);
    setRecordingTime(0);

    // Trigger frontend MediaRecorder
    window.dispatchEvent(new CustomEvent('recording-started', { detail: { settings, fullPath } }));
  };

  const stopRecording = async () => {
    setIsRecording(false);
    setIsPaused(false);
    setIsSaving(true);
    window.dispatchEvent(new CustomEvent('recording-stopped'));
  };

  return (
    <RecordingContext.Provider value={{ 
      isRecording, 
      isPaused,
      isSaving,
      recordingTime, 
      startRecording, 
      stopRecording, 
      pauseRecording, 
      resumeRecording 
    }}>
      {children}
    </RecordingContext.Provider>
  );
};

export const useRecording = () => {
  const ctx = useContext(RecordingContext);
  if (!ctx) throw new Error('useRecording must be used within RecordingProvider');
  return ctx;
};
