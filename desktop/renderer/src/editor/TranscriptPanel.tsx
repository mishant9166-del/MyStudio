import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  Edit3,
  Loader2,
  MessageSquare,
  Scissors,
  Sparkles,
  X,
  AlertTriangle,
} from 'lucide-react';
import {
  deriveVisibleWords,
  formatTimeUs,
  hasEditedTranscriptWords,
  mergeTranscriptKeepingEdits,
  type EditorProject,
  type MediaAsset,
  type SourceTranscriptWord,
  type TranscriptLanguage,
} from '../../../../shared/editor/browser';

interface WhisperRuntimeStatus {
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
}

interface TranscriptPanelProps {
  project: EditorProject;
  selectedMedia: MediaAsset | null;
  playheadUs: number;
  onSeek: (timeUs: number) => void;
  onSetTranscript: (mediaId: string, words: SourceTranscriptWord[], language: TranscriptLanguage) => void;
  onEditWordText: (mediaId: string, wordId: string, newText: string) => void;
  onCutWord: (clipId: string, wordId: string, padUs: number) => void;
  onToggleCaptions: (enabled: boolean) => void;
  onError: (message: string) => void;
}

export const TranscriptPanel: React.FC<TranscriptPanelProps> = ({
  project,
  selectedMedia,
  playheadUs,
  onSeek,
  onSetTranscript,
  onEditWordText,
  onCutWord,
  onToggleCaptions,
  onError,
}) => {
  const [status, setStatus] = useState<WhisperRuntimeStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [language, setLanguage] = useState<TranscriptLanguage>('auto');
  const [padMs, setPadMs] = useState(0);
  const [progress, setProgress] = useState<{
    job: 'runtime' | 'model' | 'transcribe';
    stage: string;
    percent: number;
    message?: string;
    error?: string;
  } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState('');

  // Pending re-transcription result when the media already contains user-edited words
  const [pendingReplace, setPendingReplace] = useState<{
    mediaId: string;
    language: TranscriptLanguage;
    words: SourceTranscriptWord[];
  } | null>(null);

  const targetMedia = useMemo(() => {
    if (selectedMedia && (selectedMedia.kind === 'video' || selectedMedia.kind === 'audio')) {
      return selectedMedia;
    }
    return project.media.find((m) => m.kind === 'video' || m.kind === 'audio') ?? null;
  }, [selectedMedia, project.media]);

  useEffect(() => {
    if (targetMedia?.transcriptLanguage) {
      setLanguage(targetMedia.transcriptLanguage);
    }
  }, [targetMedia?.id, targetMedia?.transcriptLanguage]);

  const refreshStatus = async () => {
    if (!window.electronAPI?.whisperGetStatus) {
      setLoadingStatus(false);
      return;
    }
    try {
      const s = await window.electronAPI.whisperGetStatus();
      setStatus(s);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    refreshStatus();
    const unsub = window.electronAPI?.onWhisperProgress?.((payload) => {
      if (payload.stage === 'done' || payload.stage === 'canceled') {
        setProgress(null);
        refreshStatus();
      } else if (payload.stage === 'error') {
        setProgress(null);
        if (payload.error) {
          setLocalError(payload.error);
          onError(payload.error);
        }
        refreshStatus();
      } else {
        setProgress({
          job: payload.job,
          stage: payload.stage,
          percent: payload.percent,
          message: payload.message,
        });
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

  const visibleWords = useMemo(() => deriveVisibleWords(project), [project]);
  const captionsEnabled = Boolean(project.captions?.enabled);
  const busy = Boolean(progress);

  const handleDownloadRuntime = async () => {
    setLocalError(null);
    const res = await window.electronAPI?.whisperDownloadRuntime?.();
    if (res && !res.ok && !res.canceled) {
      const msg = res.error || 'Failed to download whisper.cpp runtime.';
      setLocalError(msg);
      onError(msg);
    }
    await refreshStatus();
  };

  const handleDownloadModel = async () => {
    setLocalError(null);
    const res = await window.electronAPI?.whisperDownloadModel?.();
    if (res && !res.ok && !res.canceled) {
      const msg = res.error || 'Failed to download ggml-small model.';
      setLocalError(msg);
      onError(msg);
    }
    await refreshStatus();
  };

  const handleTranscribe = async () => {
    if (!targetMedia) {
      setLocalError('Import a video or audio file first.');
      return;
    }
    setLocalError(null);
    setPendingReplace(null);

    const res = await window.electronAPI?.whisperTranscribeMedia?.({
      mediaId: targetMedia.id,
      filePath: targetMedia.filePath,
      language,
    });
    if (!res) {
      setLocalError('Transcription bridge is unavailable.');
      return;
    }
    if (!res.ok) {
      if (!res.canceled) {
        const msg = res.error || 'Transcription failed.';
        setLocalError(msg);
        onError(msg);
      }
      return;
    }

    const incomingWords = res.words ?? [];
    if (hasEditedTranscriptWords(project, targetMedia.id)) {
      setPendingReplace({
        mediaId: targetMedia.id,
        language,
        words: incomingWords,
      });
    } else {
      onSetTranscript(targetMedia.id, incomingWords, language);
    }
  };

  const handleCancel = async () => {
    await window.electronAPI?.whisperCancel?.();
  };

  const startEditing = (key: string, currentText: string) => {
    setEditingKey(key);
    setEditingDraft(currentText);
  };

  const commitEditing = (mediaId: string, wordId: string) => {
    const trimmed = editingDraft.trim();
    if (!trimmed) {
      setLocalError('Word text cannot be empty.');
      return;
    }
    try {
      onEditWordText(mediaId, wordId, trimmed);
      setEditingKey(null);
      setEditingDraft('');
      setLocalError(null);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    }
  };

  const ready = Boolean(status?.runtimeReady && status?.modelReady);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden text-[12px]">
      <div className="p-3 border-b border-slate-100 dark:border-[#2A2D34] space-y-2.5 shrink-0">
        {loadingStatus ? (
          <div className="flex items-center gap-2 text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            <span>Checking whisper.cpp status…</span>
          </div>
        ) : !window.electronAPI?.whisperGetStatus ? (
          <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 text-[11px]">
            Desktop transcription bridge unavailable.
          </div>
        ) : !ready ? (
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#22252B] border border-slate-200 dark:border-[#32363F] space-y-2">
            <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              Local Transcription Setup ({status?.modelName || 'ggml-small'}, {status?.license || 'MIT'})
            </p>
            {!status?.runtimeReady && (
              <button
                onClick={handleDownloadRuntime}
                disabled={busy}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download whisper.cpp ({status?.releaseTag || 'b5907'})
              </button>
            )}
            {status?.runtimeReady && !status?.modelReady && (
              <button
                onClick={handleDownloadModel}
                disabled={busy}
                className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download {status?.modelName || 'ggml-small'} (~465 MB)
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Language
              </label>
              <select
                value={language}
                disabled={busy}
                onChange={(e) => setLanguage(e.target.value as TranscriptLanguage)}
                className="px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] text-[11px] text-slate-800 dark:text-slate-100"
              >
                <option value="auto">Auto</option>
                <option value="en">English</option>
                <option value="hi">Hindi</option>
              </select>
            </div>

            <button
              onClick={handleTranscribe}
              disabled={busy || !targetMedia}
              className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer"
              title={targetMedia ? `Transcribe ${targetMedia.name}` : 'Select a video or audio clip'}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {targetMedia ? `Transcribe ${targetMedia.name}` : 'Select media to transcribe'}
            </button>
          </div>
        )}

        {progress && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400">
              <span className="truncate">{progress.message || progress.stage}</span>
              <span className="tabular-nums shrink-0 ml-1">{progress.percent}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-[#2E323A] rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-150"
                style={{ width: `${Math.max(2, progress.percent)}%` }}
              />
            </div>
            <button
              onClick={handleCancel}
              className="text-[10.5px] font-semibold text-red-600 dark:text-red-400 hover:underline cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {localError && (
          <div className="p-2 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[10.5px] flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="flex-1 break-words">{localError}</span>
            <button onClick={() => setLocalError(null)} className="cursor-pointer">
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {pendingReplace && (
          <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 space-y-2 text-[11px]">
            <p className="font-semibold text-amber-800 dark:text-amber-200">
              This media has manually edited words.
            </p>
            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => {
                  const existing =
                    project.media.find((m) => m.id === pendingReplace.mediaId)?.transcript ?? [];
                  const merged = mergeTranscriptKeepingEdits(existing, pendingReplace.words);
                  onSetTranscript(pendingReplace.mediaId, merged, pendingReplace.language);
                  setPendingReplace(null);
                }}
                className="px-2 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[10.5px] font-semibold cursor-pointer"
              >
                Keep my edits
              </button>
              <button
                onClick={() => {
                  onSetTranscript(pendingReplace.mediaId, pendingReplace.words, pendingReplace.language);
                  setPendingReplace(null);
                }}
                className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-700 text-white text-[10.5px] font-semibold cursor-pointer"
              >
                Replace all
              </button>
              <button
                onClick={() => setPendingReplace(null)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-[#3A3E47] text-slate-700 dark:text-slate-200 text-[10.5px] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#2A2D34]">
          <button
            onClick={() => onToggleCaptions(!captionsEnabled)}
            className={`flex items-center gap-1.5 px-2 py-1 rounded text-[11px] font-semibold cursor-pointer border ${
              captionsEnabled
                ? 'bg-blue-600 border-blue-600 text-white'
                : 'bg-white dark:bg-[#22252B] border-slate-200 dark:border-[#32363F] text-slate-700 dark:text-slate-200'
            }`}
          >
            <MessageSquare className="w-3 h-3" />
            Captions {captionsEnabled ? 'On' : 'Off'}
          </button>

          <label className="flex items-center gap-1 text-[10.5px] text-slate-500 dark:text-slate-400">
            Pad
            <input
              type="number"
              min={0}
              max={250}
              step={10}
              value={padMs}
              onChange={(e) => setPadMs(Math.max(0, Math.min(250, Math.trunc(Number(e.target.value) || 0))))}
              className="w-12 px-1 py-0.5 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] text-right tabular-nums text-slate-800 dark:text-slate-100"
            />
            ms
          </label>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
        {visibleWords.length === 0 ? (
          <p className="text-[11.5px] text-slate-400 leading-relaxed">
            No transcript words visible on the timeline yet. Transcribe a video or audio clip above.
          </p>
        ) : (
          visibleWords.map((w) => {
            const isActive = playheadUs >= w.timelineStartUs && playheadUs < w.timelineEndUs;
            const isEditing = editingKey === w.key;
            return (
              <div
                key={w.key}
                className={`group flex items-center gap-1.5 px-2 py-1.5 rounded-md border transition-colors ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-300 dark:border-blue-700'
                    : 'bg-slate-50/60 dark:bg-[#22252B] border-transparent hover:border-slate-200 dark:hover:border-[#32363F]'
                }`}
              >
                <button
                  onClick={() => onSeek(w.timelineStartUs)}
                  className="text-[9.5px] text-slate-400 tabular-nums shrink-0 hover:text-blue-600 cursor-pointer"
                  title={`Seek to ${formatTimeUs(w.timelineStartUs)}`}
                >
                  {formatTimeUs(w.timelineStartUs).slice(0, 8)}
                </button>

                {isEditing ? (
                  <div className="flex-1 flex items-center gap-1 min-w-0">
                    <input
                      autoFocus
                      type="text"
                      value={editingDraft}
                      onChange={(e) => setEditingDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEditing(w.mediaId, w.wordId);
                        if (e.key === 'Escape') {
                          setEditingKey(null);
                          setEditingDraft('');
                        }
                      }}
                      style={{ fontFamily: "'Nirmala UI', 'Noto Sans Devanagari', 'Segoe UI', sans-serif" }}
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-[11.5px] rounded border border-blue-400 bg-white dark:bg-[#1B1D21] text-slate-900 dark:text-slate-100"
                    />
                    <button
                      onClick={() => commitEditing(w.mediaId, w.wordId)}
                      className="p-0.5 text-emerald-600 hover:bg-emerald-100/60 rounded cursor-pointer"
                      title="Save word (timing unchanged)"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        setEditingKey(null);
                        setEditingDraft('');
                      }}
                      className="p-0.5 text-slate-400 hover:bg-slate-200/60 rounded cursor-pointer"
                      title="Cancel edit"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <button
                      onClick={() => startEditing(w.key, w.text)}
                      style={{ fontFamily: "'Nirmala UI', 'Noto Sans Devanagari', 'Segoe UI', sans-serif" }}
                      className="flex-1 text-left min-w-0 truncate text-[12px] text-slate-800 dark:text-slate-100 cursor-text"
                      title="Click to edit text (keeps exact timing)"
                    >
                      {w.text}
                      {w.edited && (
                        <span className="ml-1 text-[9px] text-blue-500 font-semibold" title="Edited manually">
                          •
                        </span>
                      )}
                      {w.isPartial && (
                        <span
                          className="ml-1 text-[9px] text-amber-500 font-semibold"
                          title="Partly cut by trim or split"
                        >
                          ~
                        </span>
                      )}
                    </button>
                    <button
                      onClick={() => startEditing(w.key, w.text)}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-blue-600 rounded cursor-pointer"
                      title="Edit word text"
                    >
                      <Edit3 className="w-3 h-3" />
                    </button>
                    <button
                      onClick={() => onCutWord(w.clipId, w.wordId, padMs * 1000)}
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                      title={`Cut word (frame-snapped, ${padMs}ms pad, 15ms micro-fade)`}
                    >
                      <Scissors className="w-3 h-3" />
                    </button>
                  </>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
