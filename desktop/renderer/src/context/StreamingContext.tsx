import React, { createContext, useContext, useState, useEffect, useRef } from 'react';

interface StreamingContextType {
  isStreaming: boolean;
  streamStatus: string;
  streamMessage: string | null;
  streamTime: number;
  startStreaming: () => Promise<void>;
  stopStreaming: () => Promise<void>;
}

const StreamingContext = createContext<StreamingContextType | null>(null);

export const StreamingProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamStatus, setStreamStatus] = useState('idle');
  const [streamMessage, setStreamMessage] = useState<string | null>(null);
  const [streamTime, setStreamTime] = useState(0);
  const lastConfigRef = useRef<{ fps: number; videoBitrateKbps: number; audioBitrateKbps: number } | null>(null);

  const emitWarning = (level: 'warn' | 'error', message: string) => {
    window.electronAPI?.writeLog?.(level === 'error' ? 'ERROR' : 'WARN', 'streaming', message);
    window.dispatchEvent(new CustomEvent('recording-warning', { detail: { level, message } }));
  };

  useEffect(() => {
    let interval: ReturnType<typeof setInterval>;
    if (isStreaming) {
      interval = setInterval(() => {
        setStreamTime((prev) => prev + 1);
      }, 1000);
    } else {
      setStreamTime(0);
    }
    return () => clearInterval(interval);
  }, [isStreaming]);

  useEffect(() => {
    if (!window.electronAPI?.onStreamingStatus) return;
    const unsub = window.electronAPI.onStreamingStatus((payload) => {
      setStreamStatus(payload.status || 'idle');
      if (payload.message) {
        setStreamMessage(payload.message);
        if (payload.status === 'reconnecting') {
          emitWarning('warn', payload.message);
        } else if (payload.status === 'error') {
          emitWarning('error', payload.message);
          setIsStreaming(false);
          window.dispatchEvent(new Event('streaming-recorder-stop'));
        }
      }

      if (payload.status === 'stopped') {
        setIsStreaming(false);
        window.dispatchEvent(new Event('streaming-recorder-stop'));
      }

      if (payload.restartRecorder && lastConfigRef.current) {
        window.dispatchEvent(
          new CustomEvent('streaming-recorder-restart', { detail: lastConfigRef.current })
        );
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

  const startStreaming = async () => {
    if (!window.electronAPI?.startFfmpegStream) {
      emitWarning('error', 'FFmpeg streaming API is unavailable.');
      return;
    }

    try {
      const saved = await window.electronAPI.loadStreamingSettings?.();
      const serverUrl = saved?.serverUrl || 'rtmp://a.rtmp.youtube.com/live2';
      const streamKey = saved?.streamKey || '';
      if (!streamKey && !saved?.hasKey) {
        emitWarning('error', 'No stream key saved. Open Streaming Settings and enter your stream key.');
        return;
      }

      const fps = Number(localStorage.getItem('mystudio_recording_framerate') || '30') || 30;
      const videoBitrateKbps = Number(saved?.videoBitrateKbps) || 3000;
      const audioBitrateKbps = Number(saved?.audioBitrateKbps) || 128;
      lastConfigRef.current = { fps, videoBitrateKbps, audioBitrateKbps };

      const res = await window.electronAPI.startFfmpegStream({
        serverUrl,
        streamKey,
        fps,
        videoBitrateKbps,
        audioBitrateKbps,
      });

      if (!res.ok) {
        emitWarning('error', res.error || 'Failed to start streaming.');
        return;
      }

      setIsStreaming(true);
      setStreamStatus('live');
      setStreamMessage(null);
      window.dispatchEvent(
        new CustomEvent('streaming-recorder-start', { detail: lastConfigRef.current })
      );
    } catch (err) {
      emitWarning('error', `Failed to start streaming: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const stopStreaming = async () => {
    window.dispatchEvent(new Event('streaming-recorder-stop'));
    await window.electronAPI.stopFfmpegStream?.();
    setIsStreaming(false);
    setStreamStatus('stopped');
    setStreamMessage(null);
  };

  return (
    <StreamingContext.Provider
      value={{ isStreaming, streamStatus, streamMessage, streamTime, startStreaming, stopStreaming }}
    >
      {children}
    </StreamingContext.Provider>
  );
};

export const useStreaming = () => {
  const ctx = useContext(StreamingContext);
  if (!ctx) throw new Error('useStreaming must be used within StreamingProvider');
  return ctx;
};
