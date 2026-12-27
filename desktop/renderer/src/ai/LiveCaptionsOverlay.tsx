import React, { useEffect, useRef, useState } from 'react';
import { Captions, Languages, X } from 'lucide-react';
import {
  AI_LIVE_CAPTION_TEXT_EVENT,
  AI_VISUAL_EVENT,
  getAiVisualSettings,
  setLiveCaptionText,
  updateAiVisualSettings,
  type AiVisualSettings,
} from './aiVisualState';

export const LiveCaptionsOverlay: React.FC = () => {
  const [settings, setSettings] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [captionText, setCaptionText] = useState<string>('');
  const [statusNote, setStatusNote] = useState<string>('');
  const clearTimerRef = useRef<number | null>(null);
  const translatingRef = useRef(false);

  useEffect(() => {
    const onVisualChange = (e: Event) => {
      const detail = (e as CustomEvent<AiVisualSettings>).detail;
      if (detail) setSettings({ ...detail });
    };
    const onCaptionText = (e: Event) => {
      setCaptionText((e as CustomEvent<string>).detail || '');
    };
    window.addEventListener(AI_VISUAL_EVENT, onVisualChange);
    window.addEventListener(AI_LIVE_CAPTION_TEXT_EVENT, onCaptionText);
    return () => {
      window.removeEventListener(AI_VISUAL_EVENT, onVisualChange);
      window.removeEventListener(AI_LIVE_CAPTION_TEXT_EVENT, onCaptionText);
    };
  }, []);

  useEffect(() => {
    if (!settings.liveCaptions) {
      setLiveCaptionText('');
      setStatusNote('');
      return;
    }

    let cancelled = false;
    let recognition: any = null;
    let chunkRecorder: MediaRecorder | null = null;
    let micStream: MediaStream | null = null;
    let loopTimer: number | null = null;

    const scheduleAutoFade = () => {
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      clearTimerRef.current = window.setTimeout(() => {
        if (!cancelled) setLiveCaptionText('');
      }, 6500);
    };

    const translateOrSetText = async (spoken: string, isFinal: boolean) => {
      const targetLang = settings.liveCaptionLanguage;
      if (!targetLang || targetLang === 'auto') {
        setLiveCaptionText(spoken);
        scheduleAutoFade();
        return;
      }
      if (!isFinal) {
        setLiveCaptionText(spoken);
        scheduleAutoFade();
        return;
      }
      if (translatingRef.current) return;
      translatingRef.current = true;
      try {
        const res = await window.electronAPI?.aiRunInteraction?.({
          text: `Translate the following spoken line naturally into ${targetLang}. Return ONLY the translated subtitle text, nothing else:\n"${spoken}"`,
          systemInstruction: 'You are a real-time subtitle translator. Output only the concise translated subtitle line.',
          tools: [],
        });
        if (!cancelled && res?.success && res.outputText) {
          setLiveCaptionText(res.outputText.trim());
          scheduleAutoFade();
        } else if (!cancelled) {
          setLiveCaptionText(spoken);
          scheduleAutoFade();
        }
      } catch {
        if (!cancelled) setLiveCaptionText(spoken);
      } finally {
        translatingRef.current = false;
      }
    };

    // Prefer native Chromium SpeechRecognition when available (zero-latency live stream)
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        recognition = new SpeechRec();
        recognition.continuous = true;
        recognition.interimResults = true;
        recognition.onresult = (event: any) => {
          let interim = '';
          let finalText = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const tr = event.results[i][0]?.transcript || '';
            if (event.results[i].isFinal) finalText += tr;
            else interim += tr;
          }
          const combined = (finalText || interim).trim();
          if (combined) {
            setStatusNote('');
            void translateOrSetText(combined, Boolean(finalText.trim()));
          }
        };
        recognition.onerror = () => {
          if (!cancelled) setStatusNote('');
        };
        recognition.onend = () => {
          if (!cancelled && settings.liveCaptions) {
            try {
              recognition?.start();
            } catch {}
          }
        };
        recognition.start();
        setStatusNote('Listening for live captions...');
      } catch {
        recognition = null;
      }
    }

    // Backup Gemini short-chunk audio captioner when SpeechRecognition is unavailable in Electron
    if (!recognition) {
      (async () => {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          if (cancelled) {
            micStream.getTracks().forEach(t => t.stop());
            return;
          }
          setStatusNote('Live Gemini captions active...');
          const runChunk = () => {
            if (cancelled || !micStream) return;
            const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
              ? 'audio/webm;codecs=opus'
              : 'audio/webm';
            const rec = new MediaRecorder(micStream, { mimeType: mime });
            const chunks: Blob[] = [];
            chunkRecorder = rec;
            rec.ondataavailable = (ev) => {
              if (ev.data?.size > 0) chunks.push(ev.data);
            };
            rec.onstop = async () => {
              if (cancelled) return;
              const blob = new Blob(chunks, { type: 'audio/webm' });
              if (blob.size > 1200) {
                const buf = await blob.arrayBuffer();
                const bytes = new Uint8Array(buf);
                let bin = '';
                for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
                const base64 = btoa(bin);
                const target =
                  settings.liveCaptionLanguage && settings.liveCaptionLanguage !== 'auto'
                    ? `Transcribe and translate this spoken audio into ${settings.liveCaptionLanguage}. Return only the subtitle text or empty if silence.`
                    : 'Transcribe this spoken audio accurately in its original language. Return only the spoken subtitle text or empty if silence.';
                const res = await window.electronAPI?.aiRunInteraction?.({
                  audioBase64: base64,
                  audioMimeType: 'audio/webm',
                  text: target,
                  systemInstruction: 'Return only concise live subtitle text. If no clear speech, return "".',
                  tools: [],
                });
                const txt = res?.outputText?.replace(/^"|"$/g, '').trim();
                if (txt && !cancelled) {
                  setStatusNote('');
                  setLiveCaptionText(txt);
                  scheduleAutoFade();
                }
              }
              if (!cancelled) {
                loopTimer = window.setTimeout(runChunk, 150);
              }
            };
            rec.start();
            window.setTimeout(() => {
              if (rec.state !== 'inactive') rec.stop();
            }, 3400);
          };
          runChunk();
        } catch {
          if (!cancelled) setStatusNote('Enable microphone permission to show live captions.');
        }
      })();
    }

    return () => {
      cancelled = true;
      if (clearTimerRef.current) window.clearTimeout(clearTimerRef.current);
      if (loopTimer) window.clearTimeout(loopTimer);
      try {
        recognition?.stop();
      } catch {}
      try {
        if (chunkRecorder && chunkRecorder.state !== 'inactive') chunkRecorder.stop();
      } catch {}
      micStream?.getTracks().forEach(t => t.stop());
    };
  }, [settings.liveCaptions, settings.liveCaptionLanguage]);

  if (!settings.liveCaptions) return null;

  return (
    <div
      className="fixed bottom-24 left-1/2 -translate-x-1/2 z-[170] max-w-[680px] w-[84%] pointer-events-auto flex flex-col items-center gap-1.5 select-none"
      style={{ WebkitAppRegion: 'no-drag' } as any}
    >
      <div className="bg-slate-950/85 backdrop-blur-md border border-slate-700/80 text-white rounded-xl px-4 py-2 shadow-2xl w-full flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Captions className="w-4 h-4 text-[#00C4CC] shrink-0" />
          <p className="text-[14px] font-medium leading-snug text-slate-50 break-words">
            {captionText || <span className="text-slate-400 italic text-[12px]">{statusNote || 'Listening...'}</span>}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-1 bg-slate-800/90 border border-slate-700 rounded-md px-1.5 py-0.5">
            <Languages className="w-3 h-3 text-[#00C4CC]" />
            <select
              value={settings.liveCaptionLanguage}
              onChange={(e) => updateAiVisualSettings({ liveCaptionLanguage: e.target.value })}
              className="bg-transparent text-[10.5px] text-slate-200 focus:outline-none cursor-pointer"
              title="Caption Language / Translation"
            >
              <option value="auto" className="bg-slate-900">Same Language</option>
              <option value="English" className="bg-slate-900">English</option>
              <option value="Hindi" className="bg-slate-900">Hindi</option>
              <option value="Spanish" className="bg-slate-900">Spanish</option>
              <option value="French" className="bg-slate-900">French</option>
              <option value="German" className="bg-slate-900">German</option>
              <option value="Japanese" className="bg-slate-900">Japanese</option>
              <option value="Korean" className="bg-slate-900">Korean</option>
              <option value="Chinese" className="bg-slate-900">Chinese</option>
            </select>
          </div>
          <button
            onClick={() => updateAiVisualSettings({ liveCaptions: false })}
            className="w-6 h-6 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 flex items-center justify-center cursor-pointer"
            title="Close Live Captions"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
