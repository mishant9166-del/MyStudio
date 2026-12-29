import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Square, X, FolderOpen, RefreshCw, AlertTriangle } from 'lucide-react';
import {
  createPreviewStallState,
  DEFAULT_VOICEOVER_CONSTRAINTS,
  formatTimeUs,
  PREVIEW_BUFFER_STALL_LIMIT_MS,
  PREVIEW_FREEZE_STOP_MS,
  shouldReuseVoiceoverStream,
  updatePreviewStallState,
  type PreviewStallState,
  type VoiceoverStreamConfig,
} from '../../../../shared/editor/browser';

const LAST_MIC_STORAGE_KEY = 'mystudio.editor.voiceover.deviceId';

interface RecoverableItem {
  id: string;
  tempWebmPath: string;
  finalWavPath: string;
  startUs: number;
  createdAtIso: string;
  sizeBytes: number;
}

export interface FinishedVoiceoverPayload {
  filePath: string;
  name: string;
  durationUs: number;
  startUs: number;
  syncOffsetUs: number;
  preferredTrackId?: string;
}

interface Props {
  playheadUs: number;
  livePlayheadUsRef: React.MutableRefObject<number>;
  hasVideoClips: boolean;
  isRecording: boolean;
  voiceTracks?: Array<{ id: string; name: string }>;
  selectedVoiceTrackId?: string;
  onSelectVoiceTrack?: (trackId: string) => void;
  onRecordingStateChange: (recording: boolean, muteSpeakers: boolean) => void;
  onStartPreviewPlayback: () => void;
  onStopPreviewPlayback: () => void;
  onRecordingFinished: (payload: FinishedVoiceoverPayload) => void;
  onError: (message: string) => void;
  onStatus: (message: string) => void;
}

export const VoiceoverPanel: React.FC<Props> = ({
  playheadUs,
  livePlayheadUsRef,
  hasVideoClips,
  isRecording,
  voiceTracks = [],
  selectedVoiceTrackId,
  onSelectVoiceTrack,
  onRecordingStateChange,
  onStartPreviewPlayback,
  onStopPreviewPlayback,
  onRecordingFinished,
  onError,
  onStatus,
}) => {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>(() => {
    try {
      return localStorage.getItem(LAST_MIC_STORAGE_KEY) || '';
    } catch {
      return '';
    }
  });
  const [folderPath, setFolderPath] = useState<string>('');
  const [countdownSec, setCountdownSec] = useState<0 | 3 | 5>(3);
  const [countdownLeft, setCountdownLeft] = useState<number>(0);
  const [syncNudgeMs, setSyncNudgeMs] = useState<number>(0);
  const [monitorPreview, setMonitorPreview] = useState<boolean>(false);
  const [echoCancellation, setEchoCancellation] = useState<boolean>(DEFAULT_VOICEOVER_CONSTRAINTS.echoCancellation);
  const [noiseSuppression, setNoiseSuppression] = useState<boolean>(DEFAULT_VOICEOVER_CONSTRAINTS.noiseSuppression);
  const [autoGainControl, setAutoGainControl] = useState<boolean>(DEFAULT_VOICEOVER_CONSTRAINTS.autoGainControl);
  const [levelPct, setLevelPct] = useState<number>(0);
  const [clipping, setClipping] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [recoverable, setRecoverable] = useState<RecoverableItem[]>([]);
  const [busyRecoveringId, setBusyRecoveringId] = useState<string | null>(null);
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);

  const streamRef = useRef<MediaStream | null>(null);
  const streamConfigRef = useRef<VoiceoverStreamConfig | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const startUsRef = useRef<number>(0);
  const chunkQueueRef = useRef<Promise<void>>(Promise.resolve());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const meterRafRef = useRef<number>(0);
  const timerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const cancelledRef = useRef<boolean>(false);
  const stallStateRef = useRef<PreviewStallState | null>(null);
  const clockStartedAtWallRef = useRef<number | null>(null);
  const lastLoggedStallCountRef = useRef<number>(0);
  const syncNudgeMsRef = useRef<number>(syncNudgeMs);
  syncNudgeMsRef.current = syncNudgeMs;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const mics = list.filter((d) => d.kind === 'audioinput');
      setDevices(mics);
      if (mics.length > 0 && !mics.some((m) => m.deviceId === selectedDeviceId)) {
        setSelectedDeviceId(mics[0].deviceId);
      }
    } catch (err) {
      onError(`Could not list microphones: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [selectedDeviceId, onError]);

  const refreshRecoverable = useCallback(async () => {
    if (!window.electronAPI?.editorVoListRecoverable) return;
    try {
      const items = await window.electronAPI.editorVoListRecoverable();
      const activeId = sessionIdRef.current;
      setRecoverable((items || []).filter((item) => item.id !== activeId));
    } catch {}
  }, []);

  useEffect(() => {
    refreshDevices();
    refreshRecoverable();
    window.electronAPI?.editorVoGetFolder?.().then((res) => {
      if (res?.folderPath) setFolderPath(res.folderPath);
    }).catch(() => {});
    const onChange = () => refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', onChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onChange);
    };
  }, [refreshDevices, refreshRecoverable]);

  const stopMeterAndStream = useCallback(async () => {
    if (meterRafRef.current) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = 0;
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    if (ctx) {
      try { await ctx.close(); } catch {}
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try { track.stop(); } catch {}
      }
      streamRef.current = null;
    }
    streamConfigRef.current = null;
    setLevelPct(0);
    setClipping(false);
  }, []);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdownLeft(0);
  }, []);

  const startLevelMeter = useCallback((stream: MediaStream) => {
    try {
      if (meterRafRef.current) {
        cancelAnimationFrame(meterRafRef.current);
        meterRafRef.current = 0;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      const loop = () => {
        if (audioCtxRef.current !== ctx) return;
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = Math.abs(buf[i]);
          if (v > peak) peak = v;
        }
        setLevelPct(Math.min(100, Math.round(peak * 100)));
        setClipping(peak >= 0.98);
        meterRafRef.current = requestAnimationFrame(loop);
      };
      meterRafRef.current = requestAnimationFrame(loop);
    } catch {}
  }, []);

  // Maintain ONE shared microphone stream & AudioContext meter across idle, countdown, and recording.
  // Eliminates dual getUserMedia() WASAPI contention on Windows microphones.
  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    let disposed = false;
    const desiredConfig: VoiceoverStreamConfig = {
      deviceId: selectedDeviceId,
      echoCancellation,
      noiseSuppression,
      autoGainControl,
    };

    const ensureMicOpen = async () => {
      const existingTrack = streamRef.current?.getAudioTracks()[0] ?? null;
      const canReuse = shouldReuseVoiceoverStream(
        streamConfigRef.current
          ? {
              config: streamConfigRef.current,
              hasLiveAudioTrack: Boolean(existingTrack && existingTrack.readyState === 'live'),
            }
          : null,
        desiredConfig
      );
      if (canReuse) return;

      await stopMeterAndStream();
      if (disposed) return;

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(desiredConfig.deviceId ? { deviceId: { exact: desiredConfig.deviceId } } : {}),
            echoCancellation: desiredConfig.echoCancellation,
            noiseSuppression: desiredConfig.noiseSuppression,
            autoGainControl: desiredConfig.autoGainControl,
          },
        });
        if (disposed) {
          stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
          return;
        }
        streamRef.current = stream;
        streamConfigRef.current = desiredConfig;
        startLevelMeter(stream);
      } catch {
        // Ignore silent preview-meter permission errors until the user clicks Record
      }
    };

    ensureMicOpen();
    return () => {
      disposed = true;
    };
  }, [selectedDeviceId, echoCancellation, noiseSuppression, autoGainControl, startLevelMeter, stopMeterAndStream]);

  // Ensure preview audio & mic are ALWAYS released on unmount
  useEffect(() => {
    return () => {
      clearTimers();
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch {}
      }
      stopMeterAndStream();
      onRecordingStateChange(false, false);
    };
  }, [clearTimers, stopMeterAndStream, onRecordingStateChange]);

  const stopRecording = useCallback(async (reasonMessage?: string) => {
    clearTimers();
    onStopPreviewPlayback();
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      if (reasonMessage) onError(reasonMessage);
      try {
        if (rec.state === 'recording') rec.requestData();
      } catch {}
      try { rec.stop(); } catch {}
    } else {
      onRecordingStateChange(false, false);
    }
  }, [clearTimers, onStopPreviewPlayback, onError, onRecordingStateChange]);

  const cancelRecording = useCallback(async () => {
    cancelledRef.current = true;
    clearTimers();
    onStopPreviewPlayback();
    const rec = recorderRef.current;
    const sessId = sessionIdRef.current;
    sessionIdRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try { rec.stop(); } catch {}
    }
    if (sessId) {
      await window.electronAPI?.editorVoCancel?.(sessId).catch(() => {});
    }
    onRecordingStateChange(false, false);
    setElapsedMs(0);
    await refreshRecoverable();
    onStatus('Voiceover recording canceled');
  }, [clearTimers, onStopPreviewPlayback, onRecordingStateChange, refreshRecoverable, onStatus]);

  const beginCaptureNow = useCallback(async () => {
    if (!window.electronAPI?.editorVoStart || !window.electronAPI?.editorVoChunk || !window.electronAPI?.editorVoFinish) {
      onError('Voiceover recording IPC is unavailable.');
      onRecordingStateChange(false, false);
      return;
    }

    cancelledRef.current = false;
    const startUs = Math.max(0, Math.trunc(livePlayheadUsRef.current));
    startUsRef.current = startUs;

    const desiredConfig: VoiceoverStreamConfig = {
      deviceId: selectedDeviceId,
      echoCancellation,
      noiseSuppression,
      autoGainControl,
    };

    const existingTrack = streamRef.current?.getAudioTracks()[0] ?? null;
    let stream = streamRef.current;
    const canReuse = shouldReuseVoiceoverStream(
      streamConfigRef.current
        ? {
            config: streamConfigRef.current,
            hasLiveAudioTrack: Boolean(existingTrack && existingTrack.readyState === 'live'),
          }
        : null,
      desiredConfig
    );

    if (!canReuse || !stream) {
      await stopMeterAndStream();
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            ...(desiredConfig.deviceId ? { deviceId: { exact: desiredConfig.deviceId } } : {}),
            echoCancellation: desiredConfig.echoCancellation,
            noiseSuppression: desiredConfig.noiseSuppression,
            autoGainControl: desiredConfig.autoGainControl,
          },
        });
      } catch (err) {
        onError(`Microphone access failed: ${err instanceof Error ? err.message : String(err)}`);
        onRecordingStateChange(false, false);
        return;
      }
      streamRef.current = stream;
      streamConfigRef.current = desiredConfig;
      startLevelMeter(stream);
    }

    // Re-enumerate once granted so real labels show up
    refreshDevices();
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }

    // Warn immediately if Windows or hardware muted the selected mic track
    const audioTrack = stream.getAudioTracks()[0];
    if (audioTrack?.muted) {
      window.electronAPI?.writeLog?.(
        'WARN',
        'voiceover-mic',
        `Selected microphone track is muted when recording started (${audioTrack.label || 'default'})`
      )?.catch?.(() => {});
      onError('Warning: Your microphone is currently muted in Windows or hardware. Unmute it so audio is recorded.');
    }

    // Handle unexpected microphone disconnect mid-recording
    const onTrackEnded = () => {
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        window.electronAPI?.writeLog?.(
          'WARN',
          'voiceover-mic',
          `Microphone track ended mid-recording (${audioTrack?.label || 'default'})`
        )?.catch?.(() => {});
        stopRecording('Microphone disconnected during recording. Saving recorded audio and restoring preview sound.');
      }
    };
    if (audioTrack) {
      audioTrack.addEventListener('ended', onTrackEnded);
    }

    const startRes = await window.electronAPI.editorVoStart({ startUs, folderPath: folderPath || undefined });
    if (!startRes.ok || !startRes.sessionId) {
      if (audioTrack) audioTrack.removeEventListener('ended', onTrackEnded);
      onError(startRes.error || 'Could not create voiceover recording file.');
      onRecordingStateChange(false, false);
      return;
    }

    const sessionId = startRes.sessionId;
    sessionIdRef.current = sessionId;
    chunkQueueRef.current = Promise.resolve();

    let recorder: MediaRecorder;
    try {
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined;
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    } catch (err) {
      if (audioTrack) audioTrack.removeEventListener('ended', onTrackEnded);
      await window.electronAPI.editorVoCancel?.(sessionId).catch(() => {});
      sessionIdRef.current = null;
      onError(`Could not start audio recorder: ${err instanceof Error ? err.message : String(err)}`);
      onRecordingStateChange(false, false);
      return;
    }

    recorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (cancelledRef.current || !ev.data || ev.data.size === 0) return;
      const sid = sessionIdRef.current;
      if (!sid) return;
      chunkQueueRef.current = chunkQueueRef.current.then(async () => {
        const bytes = new Uint8Array(await ev.data.arrayBuffer());
        const res = await window.electronAPI?.editorVoChunk?.(sid, bytes);
        if (res && !res.ok) {
          stopRecording(`Disk write error during recording: ${res.error || 'unknown error'}`);
        }
      });
    };

    recorder.onstop = async () => {
      if (audioTrack) audioTrack.removeEventListener('ended', onTrackEnded);
      clearTimers();
      onStopPreviewPlayback();
      onRecordingStateChange(false, false);
      setElapsedMs(0);

      if (cancelledRef.current) {
        await refreshRecoverable();
        return;
      }

      const sid = sessionIdRef.current;
      sessionIdRef.current = null;
      if (!sid) return;

      setIsFinalizing(true);
      try {
        await chunkQueueRef.current;
        const fin = await window.electronAPI?.editorVoFinish?.(sid);
        if (!fin || !fin.ok || !fin.filePath || !fin.durationUs) {
          onError(fin?.error || 'Could not finalize voiceover recording.');
          await refreshRecoverable();
          return;
        }
        const finalStall = stallStateRef.current;
        onRecordingFinished({
          filePath: fin.filePath,
          name: fin.name || 'voiceover.wav',
          durationUs: fin.durationUs,
          startUs: fin.startUs ?? startUsRef.current,
          syncOffsetUs: Math.round(syncNudgeMsRef.current) * 1000,
          preferredTrackId: selectedVoiceTrackId,
        });
        if (finalStall && finalStall.shouldWarn && !finalStall.shouldStop) {
          onError(
            `Voiceover saved, but preview drifted ${finalStall.totalDriftMs} ms from recording time (${finalStall.totalStallMs} ms across ${finalStall.stallEvents.length} logged stall(s)). Check A/V sync or adjust Sync Nudge.`
          );
        }
      } catch (err) {
        onError(`Failed to finish recording: ${err instanceof Error ? err.message : String(err)}`);
      } finally {
        setIsFinalizing(false);
        await refreshRecoverable();
      }
    };

    recorder.onerror = (ev) => {
      const errMsg = ev instanceof ErrorEvent ? ev.message : 'MediaRecorder error';
      window.electronAPI?.writeLog?.('ERROR', 'voiceover-recorder', `Recorder error: ${errMsg}`)?.catch?.(() => {});
      stopRecording('An error occurred while recording audio. Restoring preview sound.');
    };

    // Always mute preview speakers during recording unless user explicitly enabled headphone monitor
    onRecordingStateChange(true, !monitorPreview);
    const beganAtWall = performance.now();
    stallStateRef.current = createPreviewStallState(beganAtWall, livePlayheadUsRef.current);
    clockStartedAtWallRef.current = hasVideoClips ? null : beganAtWall;
    lastLoggedStallCountRef.current = 0;
    setElapsedMs(0);

    recorder.start(250);
    if (hasVideoClips) {
      onStartPreviewPlayback();
    }

    timerRef.current = window.setInterval(() => {
      const now = performance.now();
      if (hasVideoClips && stallStateRef.current) {
        const nextStall = updatePreviewStallState(
          stallStateRef.current,
          now,
          livePlayheadUsRef.current,
          PREVIEW_BUFFER_STALL_LIMIT_MS,
          PREVIEW_FREEZE_STOP_MS
        );
        stallStateRef.current = nextStall;

        // Start recording clock ONLY once preview video actually begins playing
        if (nextStall.hasStarted && clockStartedAtWallRef.current === null) {
          clockStartedAtWallRef.current = now;
        }
        if (clockStartedAtWallRef.current !== null) {
          setElapsedMs(Math.max(0, Math.round(now - clockStartedAtWallRef.current)));
        }

        // Log every newly detected stall event and why it occurred
        if (nextStall.stallEvents.length > lastLoggedStallCountRef.current) {
          for (let i = lastLoggedStallCountRef.current; i < nextStall.stallEvents.length; i++) {
            const ev = nextStall.stallEvents[i];
            window.electronAPI?.writeLog?.(
              'WARN',
              'voiceover-stall',
              `Stall #${i + 1}: ${ev.durationMs}ms (${ev.reason}) total=${nextStall.totalStallMs}ms freeze=${nextStall.consecutiveFreezeMs}ms`
            )?.catch?.(() => {});
          }
          lastLoggedStallCountRef.current = nextStall.stallEvents.length;
        }

        // Stop ONLY if picture freezes continuously for > 500 ms
        if (nextStall.shouldStop) {
          stopRecording(
            `Preview video froze for ${nextStall.consecutiveFreezeMs} ms (over 500 ms limit). Recording was stopped and saved.`
          );
        }
      } else if (clockStartedAtWallRef.current !== null) {
        setElapsedMs(Math.max(0, Math.round(now - clockStartedAtWallRef.current)));
      }
    }, 50);
  }, [
    selectedDeviceId,
    echoCancellation,
    noiseSuppression,
    autoGainControl,
    folderPath,
    hasVideoClips,
    monitorPreview,
    livePlayheadUsRef,
    refreshDevices,
    refreshRecoverable,
    startLevelMeter,
    stopMeterAndStream,
    stopRecording,
    clearTimers,
    onRecordingStateChange,
    onStartPreviewPlayback,
    onStopPreviewPlayback,
    onRecordingFinished,
    onError,
  ]);

  const handleRecordClick = () => {
    if (isRecording || countdownLeft > 0 || isFinalizing) return;
    if (countdownSec === 0) {
      beginCaptureNow();
      return;
    }
    setCountdownLeft(countdownSec);
    // Mute immediately during countdown if speaker-mute is active
    onRecordingStateChange(true, !monitorPreview);
    let left = countdownSec;
    countdownTimerRef.current = window.setInterval(() => {
      left -= 1;
      if (left <= 0) {
        if (countdownTimerRef.current !== null) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdownLeft(0);
        beginCaptureNow();
      } else {
        setCountdownLeft(left);
      }
    }, 1000);
  };

  const handleRecover = async (id: string) => {
    setBusyRecoveringId(id);
    try {
      const res = await window.electronAPI?.editorVoRecover?.(id);
      if (!res || !res.ok || !res.filePath || !res.durationUs) {
        onError(res?.error || 'Could not recover interrupted recording.');
        return;
      }
      onRecordingFinished({
        filePath: res.filePath,
        name: res.name || 'recovered-voiceover.wav',
        durationUs: res.durationUs,
        startUs: res.startUs ?? 0,
        syncOffsetUs: Math.round(syncNudgeMs) * 1000,
        preferredTrackId: selectedVoiceTrackId,
      });
      onStatus('Recovered interrupted voiceover recording');
      await refreshRecoverable();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyRecoveringId(null);
    }
  };

  const handleDiscard = async (id: string) => {
    const res = await window.electronAPI?.editorVoDiscardRecoverable?.(id).catch((err) => ({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    }));
    if (res && !res.ok && 'error' in res && res.error) {
      onError(res.error);
    }
    await refreshRecoverable();
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto p-3 space-y-3 text-[11px] text-[#1F2937]">
      {recoverable.length > 0 && (
        <div className="p-2 rounded-[8px] bg-amber-50 border border-amber-300 space-y-1.5">
          <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-amber-900">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{recoverable.length} interrupted recording(s) found</span>
          </div>
          {recoverable.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-1 text-[10px] text-amber-900">
              <span className="truncate">
                At {formatTimeUs(item.startUs)} ({Math.round(item.sizeBytes / 1024)} KB)
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isRecording || busyRecoveringId === item.id}
                  onClick={() => handleRecover(item.id)}
                  className="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                >
                  {busyRecoveringId === item.id ? 'Recovering...' : 'Recover'}
                </button>
                <button
                  type="button"
                  disabled={isRecording}
                  onClick={() => handleDiscard(item.id)}
                  className="px-1.5 py-0.5 rounded border border-amber-400 hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                >
                  Discard
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-1">
          <label className="text-[10.5px] font-semibold text-[#374151]">Microphone</label>
          <button
            type="button"
            onClick={refreshDevices}
            disabled={isRecording}
            className="text-[10px] text-[#1D5FE0] inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <RefreshCw className="w-3 h-3" /> Refresh
          </button>
        </div>
        <select
          value={selectedDeviceId}
          disabled={isRecording}
          onChange={(e) => {
            setSelectedDeviceId(e.target.value);
            try { localStorage.setItem(LAST_MIC_STORAGE_KEY, e.target.value); } catch {}
          }}
          className="w-full h-8 px-2 rounded-[8px] border border-[#E2E6EC] bg-white text-[11px] disabled:opacity-60"
        >
          {devices.length === 0 ? (
            <option value="">Default Microphone</option>
          ) : (
            devices.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `Microphone ${i + 1}`}
              </option>
            ))
          )}
        </select>
      </div>

      {/* Live level meter */}
      <div className="space-y-1">
        <div className="flex justify-between text-[10px] text-[#6B7280]">
          <span>Input Level</span>
          <span className={clipping ? 'text-red-600 font-bold' : 'tabular-nums'}>
            {clipping ? 'CLIP' : `${levelPct}%`}
          </span>
        </div>
        <div className="h-2.5 w-full rounded-full bg-[#EEF0F4] overflow-hidden">
          <div
            style={{ width: `${levelPct}%` }}
            className={`h-full transition-all duration-75 ${
              clipping ? 'bg-red-500' : levelPct > 75 ? 'bg-amber-500' : 'bg-[var(--ed-accent)]'
            }`}
          />
        </div>
      </div>

      {/* Record / Stop / Cancel */}
      <div className="space-y-2">
        {voiceTracks.length > 0 && onSelectVoiceTrack && (
          <div className="space-y-1">
            <label className="block text-[10px] font-semibold text-[#6B7280]">Target Voice Track</label>
            <select
              value={selectedVoiceTrackId || voiceTracks[0].id}
              disabled={isRecording}
              onChange={(e) => onSelectVoiceTrack(e.target.value)}
              className="w-full h-8 px-2 rounded-[6px] border border-[#E2E6EC] bg-white text-[11.5px] disabled:opacity-50"
            >
              {voiceTracks.map((vt) => (
                <option key={vt.id} value={vt.id}>
                  {vt.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="flex items-center justify-between text-[10.5px] font-mono tabular-nums text-[#374151]">
          <span>Start: {formatTimeUs(isRecording ? startUsRef.current : playheadUs)}</span>
          <span className={isRecording ? 'text-red-600 font-semibold' : ''}>
            {countdownLeft > 0
              ? `Starting in ${countdownLeft}...`
              : isFinalizing
              ? 'Saving WAV...'
              : formatTimeUs(elapsedMs * 1000)}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {!isRecording && countdownLeft === 0 ? (
            <button
              type="button"
              disabled={isFinalizing}
              onClick={handleRecordClick}
              className="ed-btn flex-1"
            >
              <span className="w-2 h-2 rounded-full bg-[#DC2626] shrink-0" aria-hidden="true" />
              Record
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => stopRecording()}
                disabled={countdownLeft > 0}
                className="ed-btn ed-btn-recording flex-1"
              >
                <Square className="w-3.5 h-3.5" /> Stop
              </button>
              <button
                type="button"
                onClick={cancelRecording}
                className="ed-btn"
              >
                <X className="w-3.5 h-3.5" /> Cancel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Countdown & Manual sync nudge */}
      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#EEF0F4]">
        <div>
          <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Countdown</label>
          <select
            value={countdownSec}
            disabled={isRecording}
            onChange={(e) => setCountdownSec(Number(e.target.value) as 0 | 3 | 5)}
            className="w-full h-7 px-1.5 rounded-[6px] border border-[#E2E6EC] bg-white text-[10.5px]"
          >
            <option value={0}>Off</option>
            <option value={3}>3 sec</option>
            <option value={5}>5 sec</option>
          </select>
        </div>
        <div>
          <label className="block text-[10px] font-semibold text-[#6B7280] mb-0.5">Sync Nudge (ms)</label>
          <input
            type="number"
            min={-500}
            max={500}
            step={1}
            value={syncNudgeMs}
            disabled={isRecording}
            onChange={(e) => setSyncNudgeMs(Math.max(-500, Math.min(500, Math.trunc(Number(e.target.value) || 0))))}
            className="w-full h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white text-[10.5px] tabular-nums"
          />
        </div>
      </div>

      {/* Mic processing toggles — ALL OFF by default */}
      <div className="space-y-1.5 pt-1 border-t border-[#EEF0F4] text-[10.5px] text-[#374151]">
        <div className="font-semibold text-[#6B7280] text-[10px]">Audio Processing (off by default)</div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={echoCancellation} disabled={isRecording} onChange={(e) => setEchoCancellation(e.target.checked)} className="accent-[#1D5FE0]" />
          <span>Echo cancellation</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={noiseSuppression} disabled={isRecording} onChange={(e) => setNoiseSuppression(e.target.checked)} className="accent-[#1D5FE0]" />
          <span>Noise suppression</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer">
          <input type="checkbox" checked={autoGainControl} disabled={isRecording} onChange={(e) => setAutoGainControl(e.target.checked)} className="accent-[#1D5FE0]" />
          <span>Auto gain control</span>
        </label>
        <label className="flex items-center gap-2 cursor-pointer pt-1">
          <input type="checkbox" checked={monitorPreview} disabled={isRecording} onChange={(e) => setMonitorPreview(e.target.checked)} className="accent-[#1D5FE0]" />
          <span>Monitor preview (headphones only)</span>
        </label>
      </div>

      {/* Permanent folder controls */}
      <div className="space-y-1.5 pt-2 border-t border-[#EEF0F4]">
        <div className="font-semibold text-[#6B7280] text-[10px]">Saved Recordings Folder</div>
        <div className="px-2 py-1 rounded-[6px] bg-[#F8FAFC] border border-[#E2E6EC] text-[9.5px] font-mono text-[#4B5563] break-all">
          {folderPath || 'Documents/MyStudio Recordings/Voiceovers'}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isRecording}
            onClick={() => window.electronAPI?.editorVoOpenFolder?.()}
            className="flex-1 h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[#374151] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <FolderOpen className="w-3 h-3" /> Open Folder
          </button>
          <button
            type="button"
            disabled={isRecording}
            onClick={async () => {
              const res = await window.electronAPI?.editorVoChooseFolder?.();
              if (res && !res.canceled && res.folderPath) setFolderPath(res.folderPath);
            }}
            className="h-7 px-2 rounded-[6px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[#374151] text-[10.5px] font-medium cursor-pointer disabled:opacity-50"
          >
            Change
          </button>
        </div>
      </div>
    </div>
  );
};
