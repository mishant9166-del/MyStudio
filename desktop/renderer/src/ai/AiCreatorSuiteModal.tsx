import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Film,
  Sparkles,
  ListOrdered,
  FileText,
  Scissors,
  Copy,
  Check,
  Download,
  Printer,
  FolderOpen,
  Play,
  Loader2,
  Languages,
} from 'lucide-react';

export type CreatorSuiteTab = 'chapters' | 'notes' | 'shorts';

interface RecordingItem {
  name: string;
  path: string;
  dataUrl?: string;
  duration?: string;
}

interface RecordingAnalysisResult {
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
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: CreatorSuiteTab;
  autoAnalyzeLatest?: boolean;
}

function toLocalMediaUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  return normalized.startsWith('/') ? `file://${encodeURI(normalized)}` : `file:///${encodeURI(normalized)}`;
}

function formatSeconds(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export const AiCreatorSuiteModal: React.FC<Props> = ({
  isOpen,
  onClose,
  initialTab = 'chapters',
  autoAnalyzeLatest = false,
}) => {
  const [activeTab, setActiveTab] = useState<CreatorSuiteTab>(initialTab);
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [selectedPath, setSelectedPath] = useState<string>('');
  const [selectedName, setSelectedName] = useState<string>('');
  const [transcriptInput, setTranscriptInput] = useState<string>('');
  const [inputMode, setInputMode] = useState<'recording' | 'text'>('recording');
  const [targetLanguage, setTargetLanguage] = useState<string>('Same as spoken language');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<RecordingAnalysisResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [exportingShortIdx, setExportingShortIdx] = useState<number | null>(null);
  const [exportedPath, setExportedPath] = useState<string | null>(null);
  const [preview916, setPreview916] = useState(false);
  const [activeLoopRange, setActiveLoopRange] = useState<{ start: number; end: number } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const load = async () => {
      try {
        let folderPath = localStorage.getItem('mystudio_recording_path');
        if (!folderPath && window.electronAPI?.getVideosPath) {
          folderPath = await window.electronAPI.getVideosPath();
        }
        folderPath =
          folderPath || (window.electronAPI?.platform === 'win32' ? 'C:\\Videos\\MyStudio' : 'MyStudio');
        const prefix = localStorage.getItem('mystudio_recording_prefix') || 'My Recording';
        const files = (await window.electronAPI?.listRecordings?.(folderPath, prefix)) || [];
        if (cancelled) return;
        setRecordings(files);
        if (files.length > 0 && !selectedPath) {
          setSelectedPath(files[0].path);
          setSelectedName(files[0].name);
        }
      } catch {}
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedPath]);

  const handleAnalyze = async (overridePath?: string) => {
    const fileToUse = overridePath || selectedPath;
    setErrorMsg(null);
    setExportedPath(null);

    if (inputMode === 'recording' && !fileToUse) {
      setErrorMsg('Record a video or pick a local media file first.');
      return;
    }
    if (inputMode === 'text' && !transcriptInput.trim()) {
      setErrorMsg('Paste a transcript, meeting notes, or video script first.');
      return;
    }

    setIsAnalyzing(true);
    try {
      const res = await window.electronAPI?.aiAnalyzeRecording?.(
        inputMode === 'recording'
          ? { filePath: fileToUse, targetLanguage }
          : { transcriptText: transcriptInput, targetLanguage }
      );
      if (!res?.success || !res.analysis) {
        setErrorMsg(res?.error || 'Analysis failed. Please try again.');
      } else {
        setAnalysis(res.analysis);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unexpected error during analysis.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  useEffect(() => {
    if (isOpen && autoAnalyzeLatest && recordings.length > 0 && !analysis && !isAnalyzing) {
      void handleAnalyze(recordings[0].path);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, autoAnalyzeLatest, recordings.length]);

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !activeLoopRange) return;
    const onTimeUpdate = () => {
      if (vid.currentTime >= activeLoopRange.end || vid.currentTime < activeLoopRange.start - 0.5) {
        vid.currentTime = activeLoopRange.start;
      }
    };
    vid.addEventListener('timeupdate', onTimeUpdate);
    return () => vid.removeEventListener('timeupdate', onTimeUpdate);
  }, [activeLoopRange]);

  if (!isOpen) return null;

  const handleBrowseFile = async () => {
    const picked = await window.electronAPI?.aiPickMediaFile?.();
    if (picked && !picked.canceled && picked.filePath) {
      setSelectedPath(picked.filePath);
      setSelectedName(picked.name || picked.filePath);
      setInputMode('recording');
    }
  };

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleSaveMarkdown = async () => {
    if (!analysis) return;
    const md = `# ${analysis.title}\n\n${analysis.summary}\n\n## Chapters\n${analysis.chapters
      .map((c) => `- **${c.timestamp}** — ${c.title}: ${c.summary}`)
      .join('\n')}\n\n${analysis.markdownNotes}\n\n## Full Transcript\n\n${analysis.transcript}\n`;
    const res = await window.electronAPI?.aiSaveMarkdownFile?.(
      `${analysis.title.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'mystudio-notes'}.md`,
      md
    );
    if (res?.success && res.filePath) {
      setExportedPath(`Saved Markdown to ${res.filePath}`);
    }
  };

  const handlePrintPdf = () => {
    if (!analysis) return;
    const w = window.open('', '_blank', 'width=900,height=700');
    if (!w) return;
    const chaptersHtml = analysis.chapters
      .map((c) => `<li><strong>${c.timestamp}</strong> — ${c.title}: ${c.summary}</li>`)
      .join('');
    const notesHtml = analysis.markdownNotes
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/\n/g, '<br/>');
    w.document.write(`<!doctype html><html><head><title>${analysis.title}</title>
      <style>body{font-family:system-ui,-apple-system,sans-serif;padding:32px;color:#0f172a;line-height:1.55;max-width:780px;margin:auto}h1{margin-bottom:4px}h2{margin-top:24px;border-bottom:1px solid #cbd5e1;padding-bottom:4px}ul{padding-left:20px}</style>
      </head><body>
      <h1>${analysis.title}</h1>
      <p><em>Detected language: ${analysis.detectedLanguage}</em></p>
      <p>${analysis.summary}</p>
      <h2>Chapters</h2><ul>${chaptersHtml}</ul>
      <h2>Notes</h2><div>${notesHtml}</div>
      </body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 250);
  };

  const handleSeekAndPlay = (startSec: number, endSec?: number, isShort916 = false) => {
    setPreview916(isShort916);
    setActiveLoopRange(endSec ? { start: startSec, end: endSec } : null);
    if (videoRef.current) {
      videoRef.current.currentTime = Math.max(0, startSec);
      videoRef.current.play().catch(() => {});
    }
  };

  const handleExportShort = async (
    idx: number,
    h: RecordingAnalysisResult['highlights'][number]
  ) => {
    if (!selectedPath) {
      setErrorMsg('9:16 video export requires a local video file.');
      return;
    }
    setExportingShortIdx(idx);
    setErrorMsg(null);
    setExportedPath(null);
    try {
      const res = await window.electronAPI?.aiExportShortClip?.({
        sourcePath: selectedPath,
        startSec: h.startSec,
        endSec: h.endSec,
        title: h.title,
        vertical916: true,
      });
      if (res?.success && res.outputPath) {
        setExportedPath(`Exported 9:16 Short: ${res.outputPath}`);
      } else {
        setErrorMsg(res?.error || 'Could not export 9:16 clip.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Short export failed.');
    } finally {
      setExportingShortIdx(null);
    }
  };

  const youtubeChaptersText = analysis
    ? analysis.chapters.map((c) => `${c.timestamp} ${c.title}`).join('\n')
    : '';

  return (
    <div className="fixed inset-0 z-[9500] bg-slate-950/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-5xl max-h-[88vh] rounded-2xl border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#181A1F] shadow-2xl flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-[#2A2D34] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-[#2563EB] to-[#00C4CC] flex items-center justify-center text-white">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-800 dark:text-white">
                MyStudio AI Creator Suite
              </h2>
              <p className="text-[11px] text-slate-400">
                Auto Chapters, Multilingual Notes & Transcript, and 9:16 AI Shorts Extractor
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#252830] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source & Controls Bar */}
        <div className="px-5 py-3 bg-slate-50 dark:bg-[#1E2127] border-b border-slate-200 dark:border-[#2A2D34] flex flex-wrap items-center gap-2.5">
          <div className="flex rounded-lg bg-slate-200/70 dark:bg-[#262932] p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setInputMode('recording')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                inputMode === 'recording'
                  ? 'bg-white dark:bg-[#181A1F] text-slate-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Video / Audio File
            </button>
            <button
              type="button"
              onClick={() => setInputMode('text')}
              className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                inputMode === 'text'
                  ? 'bg-white dark:bg-[#181A1F] text-slate-800 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Paste Script / Transcript
            </button>
          </div>

          {inputMode === 'recording' ? (
            <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
              <Film className="w-4 h-4 text-slate-400 shrink-0" />
              <select
                value={selectedPath}
                onChange={(e) => {
                  const path = e.target.value;
                  setSelectedPath(path);
                  const found = recordings.find((r) => r.path === path);
                  setSelectedName(found?.name || path);
                }}
                className="flex-1 bg-white dark:bg-[#14161B] border border-slate-200 dark:border-[#2F333B] rounded-lg px-2.5 py-1.5 text-[11.5px] text-slate-700 dark:text-slate-200 outline-none"
              >
                {recordings.length === 0 && !selectedPath && (
                  <option value="">No MyStudio recordings found yet</option>
                )}
                {selectedPath && !recordings.some((r) => r.path === selectedPath) && (
                  <option value={selectedPath}>{selectedName || selectedPath}</option>
                )}
                {recordings.map((rec) => (
                  <option key={rec.path} value={rec.path}>
                    {rec.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleBrowseFile}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#14161B] text-[11.5px] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#252830] flex items-center gap-1 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse
              </button>
            </div>
          ) : (
            <div className="flex-1 min-w-[220px] text-[11px] text-slate-400">
              Paste your text/transcript below to extract chapters, summary notes, and highlights.
            </div>
          )}

          <div className="flex items-center gap-1.5 bg-white dark:bg-[#14161B] border border-slate-200 dark:border-[#2F333B] rounded-lg px-2 py-1">
            <Languages className="w-3.5 h-3.5 text-[#00a9eb]" />
            <select
              value={targetLanguage}
              onChange={(e) => setTargetLanguage(e.target.value)}
              className="bg-transparent text-[11.5px] text-slate-700 dark:text-slate-200 outline-none cursor-pointer"
            >
              <option value="Same as spoken language">Same Language</option>
              <option value="English">English</option>
              <option value="Hindi">Hindi</option>
              <option value="Spanish">Spanish</option>
              <option value="French">French</option>
              <option value="German">German</option>
              <option value="Japanese">Japanese</option>
              <option value="Korean">Korean</option>
              <option value="Portuguese">Portuguese</option>
              <option value="Arabic">Arabic</option>
              <option value="Chinese">Chinese</option>
            </select>
          </div>

          <button
            type="button"
            disabled={isAnalyzing}
            onClick={() => handleAnalyze()}
            className="px-4 py-1.5 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
            {isAnalyzing ? 'Analyzing...' : 'Analyze with AI'}
          </button>
        </div>

        {inputMode === 'text' && (
          <div className="px-5 pt-3">
            <textarea
              value={transcriptInput}
              onChange={(e) => setTranscriptInput(e.target.value)}
              rows={4}
              placeholder="Paste meeting transcript, YouTube script, or lecture notes here..."
              className="w-full bg-slate-50 dark:bg-[#14161B] border border-slate-200 dark:border-[#2F333B] rounded-xl p-3 text-[12px] text-slate-700 dark:text-slate-200 outline-none focus:border-[#00a9eb]"
            />
          </div>
        )}

        {errorMsg && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-300 text-[12px]">
            {errorMsg}
          </div>
        )}

        {exportedPath && (
          <div className="mx-5 mt-3 px-3.5 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-[12px] flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span className="truncate">{exportedPath}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Player + Metadata */}
          <div className="lg:col-span-5 flex flex-col gap-3">
            {selectedPath && inputMode === 'recording' ? (
              <div className="rounded-xl overflow-hidden bg-black border border-slate-200 dark:border-[#2A2D34] flex flex-col items-center">
                <div
                  className={`relative bg-black flex items-center justify-center transition-all ${
                    preview916 ? 'w-[220px] aspect-[9/16] my-2 rounded-lg overflow-hidden ring-2 ring-[#00C4CC]' : 'w-full aspect-video'
                  }`}
                >
                  <video
                    ref={videoRef}
                    src={toLocalMediaUrl(selectedPath)}
                    controls
                    className={`w-full h-full ${preview916 ? 'object-cover' : 'object-contain'}`}
                  />
                </div>
                <div className="w-full px-3 py-2 bg-slate-900/90 flex items-center justify-between text-[11px] text-slate-300">
                  <span>{preview916 ? '9:16 Vertical Shorts Preview' : '16:9 Original Preview'}</span>
                  <button
                    type="button"
                    onClick={() => setPreview916((p) => !p)}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[#00C4CC] font-medium cursor-pointer"
                  >
                    Switch to {preview916 ? '16:9' : '9:16'}
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-slate-300 dark:border-[#2F333B] h-48 flex items-center justify-center text-slate-400 text-[12px] text-center p-4">
                Select a video/audio recording above to preview clips and export 9:16 Shorts.
              </div>
            )}

            {analysis && (
              <div className="rounded-xl border border-slate-200 dark:border-[#2A2D34] bg-slate-50 dark:bg-[#1E2127] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-bold text-slate-800 dark:text-white truncate">
                    {analysis.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-500/15 text-[#0284c7] dark:text-[#00C4CC] text-[10px] font-medium shrink-0">
                    {analysis.detectedLanguage}
                  </span>
                </div>
                <p className="text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {analysis.summary}
                </p>
              </div>
            )}
          </div>

          {/* Right: Analysis Tabs */}
          <div className="lg:col-span-7 flex flex-col min-h-[320px]">
            <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-[#2A2D34] pb-2.5 mb-3">
              <button
                type="button"
                onClick={() => setActiveTab('chapters')}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'chapters'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-slate-100 dark:bg-[#23262B] text-slate-600 dark:text-slate-300'
                }`}
              >
                <ListOrdered className="w-3.5 h-3.5" />
                Chapters ({analysis?.chapters.length || 0})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('notes')}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'notes'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-slate-100 dark:bg-[#23262B] text-slate-600 dark:text-slate-300'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                Notes & Transcript
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('shorts')}
                className={`px-3 py-1.5 rounded-lg text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'shorts'
                    ? 'bg-[#2563EB] text-white'
                    : 'bg-slate-100 dark:bg-[#23262B] text-slate-600 dark:text-slate-300'
                }`}
              >
                <Scissors className="w-3.5 h-3.5" />
                9:16 Shorts ({analysis?.highlights.length || 0})
              </button>
            </div>

            {!analysis ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center p-8 rounded-xl border border-dashed border-slate-200 dark:border-[#2A2D34] text-slate-400">
                <Sparkles className="w-8 h-8 mb-2 text-[#00a9eb]/70" />
                <p className="text-[13px] font-medium text-slate-600 dark:text-slate-300">
                  Ready to extract YouTube Chapters, Notes & 9:16 Shorts
                </p>
                <p className="text-[11.5px] mt-1 max-w-sm">
                  Choose any recording or paste text, pick your output language, and click Analyze with AI.
                </p>
              </div>
            ) : (
              <>
                {activeTab === 'chapters' && (
                  <div className="space-y-2.5">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => handleCopy('chapters', youtubeChaptersText)}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#23262B] dark:hover:bg-[#2F333B] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === 'chapters' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'chapters' ? 'Copied Chapters!' : 'Copy YouTube Chapters'}
                      </button>
                    </div>
                    {analysis.chapters.map((ch, idx) => (
                      <div
                        key={idx}
                        onClick={() => handleSeekAndPlay(ch.startSec)}
                        className="p-3 rounded-xl border border-slate-200 dark:border-[#2A2D34] hover:border-[#00a9eb] bg-white dark:bg-[#1E2127] cursor-pointer transition-colors"
                      >
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-sky-50 dark:bg-sky-500/15 text-[#0284c7] dark:text-[#00C4CC] font-mono text-[11px] font-semibold">
                            {ch.timestamp}
                          </span>
                          <h4 className="text-[12.5px] font-semibold text-slate-800 dark:text-white">
                            {ch.title}
                          </h4>
                        </div>
                        <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-1">
                          {ch.summary}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {activeTab === 'notes' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2 justify-end">
                      <button
                        type="button"
                        onClick={() => handleCopy('notes', analysis.markdownNotes)}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#23262B] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === 'notes' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                        Copy Markdown
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveMarkdown}
                        className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#23262B] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1.5 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Save .md
                      </button>
                      <button
                        type="button"
                        onClick={handlePrintPdf}
                        className="px-2.5 py-1 rounded-md bg-[#00a9eb] hover:bg-[#0092cc] text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        Export PDF
                      </button>
                    </div>

                    <div className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A2D34] bg-slate-50 dark:bg-[#1E2127] whitespace-pre-wrap text-[12px] text-slate-700 dark:text-slate-200 leading-relaxed max-h-60 overflow-y-auto">
                      {analysis.markdownNotes}
                    </div>

                    <div>
                      <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                        Full Transcript
                      </h4>
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#14161B] whitespace-pre-wrap text-[11.5px] text-slate-600 dark:text-slate-300 leading-relaxed max-h-48 overflow-y-auto">
                        {analysis.transcript}
                      </div>
                    </div>
                  </div>
                )}

                {activeTab === 'shorts' && (
                  <div className="space-y-3">
                    {analysis.highlights.map((hl, idx) => (
                      <div
                        key={idx}
                        className="p-3.5 rounded-xl border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#1E2127] space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 text-[10.5px] font-bold">
                                Score {Math.round(hl.score)}/100
                              </span>
                              <span className="text-[11px] font-mono text-slate-400">
                                {formatSeconds(hl.startSec)} – {formatSeconds(hl.endSec)} ({Math.max(1, Math.round(hl.endSec - hl.startSec))}s)
                              </span>
                            </div>
                            <h4 className="text-[13px] font-semibold text-slate-800 dark:text-white mt-1">
                              {hl.title}
                            </h4>
                          </div>
                        </div>

                        <p className="text-[11.5px] text-[#0284c7] dark:text-[#00C4CC] font-medium">
                          Hook: “{hl.hook}”
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {hl.reason}
                        </p>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {selectedPath && inputMode === 'recording' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSeekAndPlay(hl.startSec, hl.endSec, true)}
                                className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#23262B] text-[11px] font-medium text-slate-700 dark:text-slate-200 flex items-center gap-1 cursor-pointer"
                              >
                                <Play className="w-3 h-3" />
                                Preview 9:16
                              </button>
                              <button
                                type="button"
                                disabled={exportingShortIdx === idx}
                                onClick={() => handleExportShort(idx, hl)}
                                className="px-3 py-1 rounded-md bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                              >
                                {exportingShortIdx === idx ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Scissors className="w-3 h-3" />
                                )}
                                {exportingShortIdx === idx ? 'Exporting 9:16...' : 'Export 9:16 MP4'}
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() => handleCopy(`short-${idx}`, hl.caption)}
                            className="px-2.5 py-1 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-[#23262B] text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === `short-${idx}` ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                            Copy Caption
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
