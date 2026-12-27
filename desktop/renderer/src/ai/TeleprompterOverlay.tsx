import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, RotateCcw, FlipHorizontal, Mic, MicOff, X, GripHorizontal, Minus, Plus } from 'lucide-react';

export interface TeleprompterState {
  open: boolean;
  script: string;
  voiceSync: boolean;
  scrolling: boolean;
  mirror: boolean;
  fontSize: number;
  scrollSpeed: number;
}

interface Props {
  state: TeleprompterState;
  onChange: (patch: Partial<TeleprompterState>) => void;
}

export const TeleprompterOverlay: React.FC<Props> = ({ state, onChange }) => {
  const [pos, setPos] = useState({ x: 0, y: 18 });
  const [isEditingScript, setIsEditingScript] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  // Live microphone RMS detector for Voice-Synced scrolling
  useEffect(() => {
    if (!state.open || !state.voiceSync) {
      setIsSpeaking(false);
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let rafId = 0;

    navigator.mediaDevices
      ?.getUserMedia({ audio: true, video: false })
      .then((micStream) => {
        if (cancelled) {
          micStream.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = micStream;
        audioCtx = new AudioContext();
        const source = audioCtx.createMediaStreamSource(micStream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 512;
        source.connect(analyser);
        const data = new Uint8Array(analyser.fftSize);

        const checkAudio = () => {
          if (cancelled) return;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) {
            const v = (data[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / data.length);
          setIsSpeaking(rms > 0.018);
          rafId = requestAnimationFrame(checkAudio);
        };
        checkAudio();
      })
      .catch(() => {
        setIsSpeaking(false);
      });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
      audioCtx?.close().catch(() => {});
    };
  }, [state.open, state.voiceSync]);

  // Auto-scroll loop (runs when scrolling is enabled, and if voiceSync is ON, only while speaking)
  useEffect(() => {
    if (!state.open || !state.scrolling || isEditingScript) return;
    if (state.voiceSync && !isSpeaking) return;

    let last = performance.now();
    let rafId = 0;
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (scrollContainerRef.current) {
        scrollContainerRef.current.scrollTop += state.scrollSpeed * 28 * dt;
      }
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [state.open, state.scrolling, state.voiceSync, state.scrollSpeed, isSpeaking, isEditingScript]);

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      if (!dragRef.current.active) return;
      setPos({
        x: dragRef.current.origX + (e.clientX - dragRef.current.startX),
        y: Math.max(4, dragRef.current.origY + (e.clientY - dragRef.current.startY)),
      });
    };
    const onUp = () => {
      dragRef.current.active = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  if (!state.open) return null;

  return (
    <div
      className="fixed z-[9500] w-[460px] max-w-[90vw] rounded-xl border border-white/15 bg-slate-950/82 backdrop-blur-md text-white shadow-2xl overflow-hidden select-none"
      style={{
        top: `${pos.y}px`,
        left: `calc(50% + ${pos.x}px)`,
        transform: 'translateX(-50%)',
      }}
    >
      {/* Drag Bar */}
      <div
        onMouseDown={(e) => {
          dragRef.current = { active: true, startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
        }}
        className="flex items-center justify-between px-3 py-2 border-b border-white/10 bg-white/5 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-2 text-[11px] font-medium text-slate-200">
          <GripHorizontal className="w-3.5 h-3.5 text-slate-400" />
          <span>Teleprompter</span>
          {state.voiceSync && (
            <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] ${isSpeaking ? 'bg-emerald-500/20 text-emerald-300' : 'bg-white/10 text-slate-400'}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${isSpeaking ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'}`} />
              {isSpeaking ? 'Speaking' : 'Listening'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChange({ scrolling: !state.scrolling })}
            title={state.scrolling ? 'Pause' : 'Start'}
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
          >
            {state.scrolling ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              if (scrollContainerRef.current) scrollContainerRef.current.scrollTop = 0;
            }}
            title="Reset to Top"
            className="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ voiceSync: !state.voiceSync })}
            title="Voice-Synced Scroll"
            className={`p-1 rounded transition-colors cursor-pointer ${state.voiceSync ? 'bg-[#00a9eb]/25 text-[#38bdf8]' : 'hover:bg-white/10 text-slate-400'}`}
          >
            {state.voiceSync ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onChange({ mirror: !state.mirror })}
            title="Mirror Mode"
            className={`p-1 rounded transition-colors cursor-pointer ${state.mirror ? 'bg-[#00a9eb]/25 text-[#38bdf8]' : 'hover:bg-white/10 text-slate-400'}`}
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ fontSize: Math.max(14, state.fontSize - 2) })}
            title="Decrease Font"
            className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <Minus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onChange({ fontSize: Math.min(40, state.fontSize + 2) })}
            title="Increase Font"
            className="p-1 rounded hover:bg-white/10 text-slate-300 cursor-pointer"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => setIsEditingScript(prev => !prev)}
            className="px-1.5 py-0.5 text-[10.5px] rounded bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer ml-1"
          >
            {isEditingScript ? 'Done' : 'Edit'}
          </button>
          <button
            type="button"
            onClick={() => onChange({ open: false })}
            className="p-1 rounded hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Script Area */}
      {isEditingScript ? (
        <textarea
          value={state.script}
          onChange={(e) => onChange({ script: e.target.value })}
          rows={6}
          placeholder="Paste or dictate your script here..."
          className="w-full bg-slate-900/90 p-3.5 text-[13px] text-slate-100 outline-none resize-none leading-relaxed"
        />
      ) : (
        <div
          ref={scrollContainerRef}
          className="h-[155px] overflow-y-auto px-5 py-4 scroll-smooth"
          style={{ transform: state.mirror ? 'scaleX(-1)' : undefined }}
        >
          <p
            className="whitespace-pre-wrap font-medium leading-relaxed text-slate-100 text-center"
            style={{ fontSize: `${state.fontSize}px` }}
          >
            {state.script || 'Welcome to MyStudio! Ask MyStudio AI to load a script or click Edit.'}
          </p>
          <div className="h-24" />
        </div>
      )}
    </div>
  );
};
