import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import type { RecordingSettings } from '../../../../shared/types';
import { audioEngine } from '../services/audioEngine';

interface RecordingContextType {
  isRecording: boolean;
  recordingTime: number; // in seconds
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<void>;
}

const RecordingContext = createContext<RecordingContextType | null>(null);

export const RecordingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamTracksRef = useRef<MediaStreamTrack[]>([]);

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isRecording) {
      interval = setInterval(() => {
        setRecordingTime(prev => prev + 1);
      }, 1000);
    } else {
      setRecordingTime(0);
    }
    return () => clearInterval(interval);
  }, [isRecording]);

  const startRecording = async () => {
    // Read latest settings
    const saved = localStorage.getItem('videoStudio_recordingSettings');
    let defaultVideosPath = '';
    try {
      if (window.electronAPI.getVideosPath) {
        defaultVideosPath = await window.electronAPI.getVideosPath();
      }
    } catch {}

    const isMac = window.electronAPI?.platform === 'darwin' || navigator.userAgent.includes('Mac');

    let settings: RecordingSettings = {
      outputFolder: defaultVideosPath || 'Videos',
      format: 'mp4',
      videoEncoder: 'auto',
      resolution: { width: 1920, height: 1080 },
      fps: 30,
      videoBitrateKbps: 8000,
      audioBitrateKbps: 160
    };
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (isMac && /^[a-zA-Z]:\\/.test(parsed.outputFolder) && defaultVideosPath) {
          parsed.outputFolder = defaultVideosPath;
        }
        settings = { ...settings, ...parsed };
      } catch (e) {}
    }

    const savedRecFolder = localStorage.getItem('mystudio_recording_path');
    if (savedRecFolder && !(isMac && /^[a-zA-Z]:\\/.test(savedRecFolder))) {
      settings.outputFolder = savedRecFolder;
    }

    if (!settings.outputFolder && defaultVideosPath) {
      settings.outputFolder = defaultVideosPath;
    }

    const hasNative = window.electronAPI.hasNativeEngine 
      ? await window.electronAPI.hasNativeEngine() 
      : false;

    // Check recorder mime type for fallback
    let format = settings.format;
    let chosenMime = 'video/webm';
    if (!hasNative) {
      if (MediaRecorder.isTypeSupported('video/mp4; codecs="avc1.42E01E, mp4a.40.2"')) {
        chosenMime = 'video/mp4; codecs="avc1.42E01E, mp4a.40.2"';
        format = 'mp4';
      } else if (MediaRecorder.isTypeSupported('video/mp4')) {
        chosenMime = 'video/mp4';
        format = 'mp4';
      } else if (MediaRecorder.isTypeSupported('video/webm; codecs=vp9,opus')) {
        chosenMime = 'video/webm; codecs=vp9,opus';
        format = 'webm' as any;
      } else {
        chosenMime = 'video/webm';
        format = 'webm' as any;
      }
    }

    // Generate filename
    const date = new Date();
    const pad = (n: number) => n.toString().padStart(2, '0');
    const filename = `VideoStudio_${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}_${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}.${format}`;
    const sep = settings.outputFolder.includes('/') ? '/' : '\\';
    const cleanFolder = settings.outputFolder.replace(/[/\\]+$/, '');
    const fullPath = cleanFolder ? `${cleanFolder}${sep}${filename}` : filename;

    if (!hasNative) {
      const canvas = document.getElementById('main-preview-canvas') as HTMLCanvasElement;
      if (!canvas) {
        alert('Canvas preview not found. Cannot start recording.');
        return;
      }

      try {
        const stream = canvas.captureStream(settings.fps || 30);
        streamTracksRef.current = [...stream.getTracks()];

        try {
          const masterAudio = audioEngine.getMasterStream();
          if (masterAudio && masterAudio.getAudioTracks().length > 0) {
            masterAudio.getAudioTracks().forEach(track => {
              stream.addTrack(track);
              streamTracksRef.current.push(track);
            });
          } else {
            const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioStream.getAudioTracks().forEach(track => {
              stream.addTrack(track);
              streamTracksRef.current.push(track);
            });
          }
        } catch (err) {
          console.warn('Could not attach audio tracks to recording:', err);
        }

        const recorder = new MediaRecorder(stream, {
          mimeType: chosenMime,
          videoBitsPerSecond: (settings.videoBitrateKbps || 8000) * 1000
        });

        recorder.ondataavailable = async (e) => {
          if (e.data && e.data.size > 0 && window.electronAPI.writeRecordingChunk) {
            const ab = await e.data.arrayBuffer();
            await window.electronAPI.writeRecordingChunk(new Uint8Array(ab));
          }
        };

        const success = await window.electronAPI.startRecording(fullPath, settings);
        if (success) {
          recorder.start(1000);
          mediaRecorderRef.current = recorder;
          setIsRecording(true);
        } else {
          alert('Failed to start recording. Please check folder permissions.');
        }
      } catch (err) {
        console.error('MediaRecorder start error:', err);
        alert('Failed to start web-based recording.');
      }
    } else {
      const success = await window.electronAPI.startRecording(fullPath, settings);
      if (success) {
        setIsRecording(true);
      } else {
        alert('Failed to start recording. Please check settings and permissions.');
      }
    }
  };

  const stopRecording = async () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }
    streamTracksRef.current.forEach(t => {
      try { t.stop(); } catch {}
    });
    streamTracksRef.current = [];

    await window.electronAPI.stopRecording();
    setIsRecording(false);
  };

  return (
    <RecordingContext.Provider value={{ isRecording, recordingTime, startRecording, stopRecording }}>
      {children}
    </RecordingContext.Provider>
  );
};

export const useRecording = () => {
  const ctx = useContext(RecordingContext);
  if (!ctx) throw new Error('useRecording must be used within RecordingProvider');
  return ctx;
};
