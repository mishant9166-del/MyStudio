import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Loader2,
  Scissors,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildDetectedSilences,
  DEFAULT_SILENCE_SETTINGS,
  formatTimeUs,
  isTrackSyncLocked,
  type DetectedSilenceRegion,
  type EditorProject,
  type SilenceDetectionSettings,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  regions: DetectedSilenceRegion[];
  detectedTrackId: string | null;
  staleNotice: boolean;
  onRegionsChange: (regions: DetectedSilenceRegion[], trackId: string | null) => void;
  onApplyCuts: (regions: DetectedSilenceRegion[], trackId: string) => void;
  onSeek: (timeUs: number) => void;
  onClearStale: () => void;
  onError: (message: string) => void;
}

export const SilenceRemovalPanel: React.FC<Props> = ({
  project,
  regions,
  detectedTrackId,
  staleNotice,
  onRegionsChange,
  onApplyCuts,
  onSeek,
  onClearStale,
  onError,
}) => {
  const candidateTracks = useMemo(() => {
    const mediaMap = new Map(project.media.map((m) => [m.id, m]));
    return project.tracks.filter((t) =>
      project.clips.some((c) => {
        if (c.trackId !== t.id) return false;
        const m = mediaMap.get(c.mediaId);
        return Boolean(m && m.kind !== 'image' && !(m.kind === 'video' && m.hasAudio === false));
      })
    );
  }, [project.tracks, project.clips, project.media]);

  const [selectedTrackId, setSelectedTrackId] = useState<string>('');
  const [settings, setSettings] = useState<SilenceDetectionSettings>(DEFAULT_SILENCE_SETTINGS);
  const [progress, setProgress] = useState<{ percent: number; message?: string } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [noSilenceFound, setNoSilenceFound] = useState(false);

  useEffect(() => {
    if (!selectedTrackId || !candidateTracks.some((t) => t.id === selectedTrackId)) {
      const preferred =
        candidateTracks.find((t) => isTrackSyncLocked(t) && t.kind === 'audio') ||
        candidateTracks.find((t) => isTrackSyncLocked(t)) ||
        candidateTracks[0];
      setSelectedTrackId(preferred?.id ?? '');
    }
  }, [candidateTracks, selectedTrackId]);

  useEffect(() => {
    const unsub = window.electronAPI?.onEditorSilenceProgress?.((payload) => {
      if (payload.stage === 'analyzing') {
        setProgress({ percent: payload.percent, message: payload.message });
      } else {
        setProgress(null);
        if (payload.stage === 'error' && payload.error) {
          setLocalError(payload.error);
          onError(payload.error);
        }
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

  const handleDetect = async () => {
    if (!window.electronAPI?.editorDetectSilences) {
      setLocalError('Silence detection bridge is unavailable.');
      return;
    }
    if (!selectedTrackId) {
      setLocalError('Add a video or audio clip to the timeline first.');
      return;
    }
    setLocalError(null);
    setNoSilenceFound(false);
    onClearStale();
    setProgress({ percent: 0, message: 'Starting silence detection…' });

    const res = await window.electronAPI.editorDetectSilences({
      project,
      primaryTrackId: selectedTrackId,
      settings,
    });
    setProgress(null);
    if (res.canceled) return;
    if (!res.ok) {
      const msg = res.error || 'Silence detection failed.';
      setLocalError(msg);
      onError(msg);
      return;
    }

    const found = buildDetectedSilences({
      project,
      primaryTrackId: selectedTrackId,
      sourceSilencesByMediaId: res.sourceSilencesByMediaId ?? {},
      settings,
    });
    onRegionsChange(found, selectedTrackId);
    setNoSilenceFound(found.length === 0);
  };

  const handleCancel = async () => {
    await window.electronAPI?.editorCancelSilenceDetect?.();
    setProgress(null);
  };

  const toggleRegion = (id: string) => {
    onRegionsChange(
      regions.map((r) => (r.id === id ? { ...r, remove: !r.remove } : r)),
      detectedTrackId
    );
  };

  const selectSafe = () => {
    onRegionsChange(
      regions.map((r) => ({ ...r, remove: !r.hasSpeechConflict })),
      detectedTrackId
    );
  };

  const keepAll = () => {
    onRegionsChange(
      regions.map((r) => ({ ...r, remove: false })),
      detectedTrackId
    );
  };

  const clearAll = () => {
    onRegionsChange([], null);
    setNoSilenceFound(false);
  };

  const selectedToCut = regions.filter((r) => r.remove);
  const totalRemoveUs = selectedToCut.reduce((sum, r) => sum + r.durationUs, 0);
  const busy = Boolean(progress);

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden text-[12px]">
      <div className="p-3 border-b border-slate-100 dark:border-[#2A2D34] space-y-2.5 shrink-0">
        <div>
          <label className="block text-[10.5px] font-semibold text-slate-500 mb-1">
            Analyze Speech Track
          </label>
          <select
            value={selectedTrackId}
            disabled={busy || candidateTracks.length === 0}
            onChange={(e) => setSelectedTrackId(e.target.value)}
            className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] text-[11px] text-slate-800 dark:text-slate-100"
          >
            {candidateTracks.length === 0 && <option value="">No audio clips on timeline</option>}
            {candidateTracks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} {isTrackSyncLocked(t) ? '(sync-locked)' : '(independent)'}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-3 gap-1.5 text-[10.5px]">
          <label className="space-y-0.5">
            <span className="text-slate-500 block">Thresh (dB)</span>
            <input
              type="number"
              min={-60}
              max={-15}
              step={1}
              value={settings.thresholdDb}
              disabled={busy}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  thresholdDb: Math.max(-60, Math.min(-15, Math.round(Number(e.target.value) || -35))),
                }))
              }
              className="w-full px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] tabular-nums"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-500 block">Min (ms)</span>
            <input
              type="number"
              min={150}
              max={5000}
              step={50}
              value={settings.minDurationMs}
              disabled={busy}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  minDurationMs: Math.max(150, Math.min(5000, Math.round(Number(e.target.value) || 500))),
                }))
              }
              className="w-full px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] tabular-nums"
            />
          </label>
          <label className="space-y-0.5">
            <span className="text-slate-500 block">Pad (ms)</span>
            <input
              type="number"
              min={0}
              max={500}
              step={10}
              value={settings.padMs}
              disabled={busy}
              onChange={(e) =>
                setSettings((s) => ({
                  ...s,
                  padMs: Math.max(0, Math.min(500, Math.round(Number(e.target.value) || 100))),
                }))
              }
              className="w-full px-1.5 py-0.5 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] tabular-nums"
            />
          </label>
        </div>

        <label className="flex items-start gap-2 text-[10.5px] text-slate-600 dark:text-slate-300 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.useNoiseReduction}
            disabled={busy}
            onChange={(e) => setSettings((s) => ({ ...s, useNoiseReduction: e.target.checked }))}
            className="mt-0.5 accent-blue-600"
          />
          <span>Ignore room noise (NR filter, delay-compensated)</span>
        </label>

        <button
          onClick={handleDetect}
          disabled={busy || !selectedTrackId}
          className="w-full h-8 flex items-center justify-center gap-1.5 px-2.5 rounded-[8px] bg-[#1D5FE0] hover:bg-[#174FC0] disabled:opacity-50 text-white text-[11.5px] font-semibold cursor-pointer"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          Detect Silences
        </button>

        {progress && (
          <div className="space-y-1">
            <div className="flex justify-between text-[10.5px] text-slate-500">
              <span className="truncate">{progress.message || 'Analyzing…'}</span>
              <span className="tabular-nums">{progress.percent}%</span>
            </div>
            <div className="w-full h-1.5 bg-slate-200 dark:bg-[#2E323A] rounded-full overflow-hidden">
              <div className="h-full bg-blue-600" style={{ width: `${Math.max(4, progress.percent)}%` }} />
            </div>
            <button onClick={handleCancel} className="text-[10.5px] text-red-600 font-semibold hover:underline cursor-pointer">
              Cancel
            </button>
          </div>
        )}

        {staleNotice && (
          <div className="p-2 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-[10.5px] flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>Timeline changed since last detection — detect silences again.</span>
          </div>
        )}

        {localError && (
          <div className="p-2 rounded bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[10.5px] flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span className="flex-1 break-words">{localError}</span>
            <button onClick={() => setLocalError(null)} className="cursor-pointer"><X className="w-3 h-3" /></button>
          </div>
        )}

        {noSilenceFound && (
          <div className="p-2 rounded bg-slate-50 dark:bg-[#22252B] border border-slate-200 dark:border-[#32363F] text-[10.5px] text-slate-600 dark:text-slate-300">
            No silences found matching these settings. Try raising the threshold (e.g. -30 dB) or lowering minimum length.
          </div>
        )}
      </div>

      {regions.length > 0 && (
        <div className="px-3 py-2 border-b border-slate-100 dark:border-[#2A2D34] space-y-1.5 shrink-0">
          <div className="flex items-center justify-between text-[10px]">
            <div className="flex gap-1.5">
              <button onClick={selectSafe} className="text-blue-600 font-semibold hover:underline cursor-pointer">
                Select Safe
              </button>
              <button onClick={keepAll} className="text-slate-500 hover:underline cursor-pointer">
                Keep All
              </button>
              <button onClick={clearAll} className="text-slate-400 hover:text-red-500 hover:underline cursor-pointer">
                Clear
              </button>
            </div>
            <span className="text-slate-500 tabular-nums">
              {selectedToCut.length}/{regions.length} cut
            </span>
          </div>
          <button
            onClick={() => detectedTrackId && onApplyCuts(regions, detectedTrackId)}
            disabled={selectedToCut.length === 0 || !detectedTrackId}
            className="w-full flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
          >
            <Scissors className="w-3.5 h-3.5" />
            Apply Cuts ({selectedToCut.length} · -{(totalRemoveUs / 1_000_000).toFixed(2)}s)
          </button>
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
        {regions.length === 0 && !noSilenceFound && !staleNotice ? (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Detect silences using bundled LGPL FFmpeg <code>silencedetect</code>. Review and toggle each region before applying.
          </p>
        ) : (
          regions.map((r) => (
            <div
              key={r.id}
              className={`p-2 rounded-md border text-[10.5px] space-y-1 ${
                r.remove
                  ? 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900'
                  : 'bg-slate-50 dark:bg-[#22252B] border-slate-200 dark:border-[#32363F]'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <button
                  onClick={() => onSeek(r.startUs)}
                  className="font-mono text-slate-700 dark:text-slate-200 hover:text-blue-600 cursor-pointer"
                  title="Seek to silence start"
                >
                  {formatTimeUs(r.startUs).slice(0, 8)} → {formatTimeUs(r.endUs).slice(0, 8)}
                </button>
                <span className="text-slate-400 tabular-nums">
                  {(r.durationUs / 1_000_000).toFixed(2)}s
                </span>
              </div>

              {r.hasSpeechConflict && (
                <div className="flex items-center gap-1 text-[9.5px] text-amber-700 dark:text-amber-300 font-medium">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>Speech on {r.conflictTrackNames.join(', ')}</span>
                </div>
              )}

              <button
                onClick={() => toggleRegion(r.id)}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold cursor-pointer ${
                  r.remove
                    ? 'bg-red-600 text-white'
                    : 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                {r.remove ? <Trash2 className="w-2.5 h-2.5" /> : <Check className="w-2.5 h-2.5" />}
                {r.remove ? 'Remove' : 'Keep'}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
