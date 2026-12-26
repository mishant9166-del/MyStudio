import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, Save, FilePlus, AlertCircle, X, Download } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import {
  addClip,
  addMedia,
  createEmptyProject,
  createProjectHistory,
  framesToTimeUs,
  getClipDurationUs,
  moveClip,
  removeClip,
  rippleDeleteClip,
  setMediaSyncOffset,
  splitClip,
  trimClip,
  type EditorProject,
} from '../../../../shared/editor/browser';
import { MediaLibraryPanel } from './MediaLibraryPanel';
import { EditorPreview } from './EditorPreview';
import { ClipPropertiesPanel } from './ClipPropertiesPanel';
import { EditorTimeline } from './EditorTimeline';
import { ExportModal } from './ExportModal';
import type { MediaUiMeta, ProbedImportItem } from './types';

export const EditorWorkspace: React.FC = () => {
  const historyRef = useRef(
    createProjectHistory(createEmptyProject({ id: uuidv4(), name: 'Untitled Project' }))
  );
  const [project, setProject] = useState<EditorProject>(() => historyRef.current.current());
  const [projectFilePath, setProjectFilePath] = useState<string | null>(null);
  const [mediaMeta, setMediaMeta] = useState<Record<string, MediaUiMeta>>({});
  const [selectedMediaId, setSelectedMediaId] = useState<string | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [playheadUs, setPlayheadUs] = useState(0);
  const livePlayheadUsRef = useRef<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [importing, setImporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [statusMessage, setStatusMessage] = useState('Ready');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const commitProject = useCallback((next: EditorProject) => {
    const applied = historyRef.current.apply(next);
    setProject(applied);
  }, []);

  const replaceHistory = useCallback((fresh: EditorProject) => {
    historyRef.current = createProjectHistory(fresh);
    setProject(historyRef.current.current());
  }, []);

  const handleUndo = useCallback(() => {
    if (!historyRef.current.canUndo()) return;
    setProject(historyRef.current.undo());
    setStatusMessage('Undid last action');
  }, []);

  const handleRedo = useCallback(() => {
    if (!historyRef.current.canRedo()) return;
    setProject(historyRef.current.redo());
    setStatusMessage('Redid action');
  }, []);

  const totalDurationUs = project.clips.reduce(
    (max, c) => Math.max(max, c.timelineStartUs + getClipDurationUs(c)),
    0
  );

  // Autosave to recovery folder whenever project changes (debounced)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      window.electronAPI?.editorAutosave?.(project).catch(() => {});
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [project]);

  const handleSplitAtPlayhead = useCallback(() => {
    if (!selectedClipId) return;
    try {
      const rightId = uuidv4();
      const exactPlayheadUs = Math.trunc(livePlayheadUsRef.current);
      const next = splitClip(historyRef.current.current(), selectedClipId, exactPlayheadUs, rightId);
      commitProject(next);
      setSelectedClipId(rightId);
      setStatusMessage('Split clip at playhead');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }, [selectedClipId, commitProject]);

  const handleDeleteClip = useCallback(() => {
    if (!selectedClipId) return;
    try {
      commitProject(removeClip(historyRef.current.current(), selectedClipId));
      setSelectedClipId(null);
      setStatusMessage('Deleted clip');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }, [selectedClipId, commitProject]);

  const handleRippleDeleteClip = useCallback(() => {
    if (!selectedClipId) return;
    try {
      commitProject(rippleDeleteClip(historyRef.current.current(), selectedClipId));
      setSelectedClipId(null);
      setStatusMessage('Ripple deleted clip');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }, [selectedClipId, commitProject]);

  // Keyboard shortcuts (ignored while typing inside inputs/textareas)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        handleRedo();
      } else if (e.key.toLowerCase() === 's' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b')) {
        if (!e.ctrlKey && !e.metaKey || e.key.toLowerCase() === 'b') {
          e.preventDefault();
          handleSplitAtPlayhead();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          if (e.shiftKey) handleRippleDeleteClip();
          else handleDeleteClip();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 1_000_000 : framesToTimeUs(1, project.settings.fps);
        const next = Math.min(totalDurationUs, Math.trunc(livePlayheadUsRef.current) + step);
        livePlayheadUsRef.current = next;
        setPlayheadUs(next);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 1_000_000 : framesToTimeUs(1, project.settings.fps);
        const next = Math.max(0, Math.trunc(livePlayheadUsRef.current) - step);
        livePlayheadUsRef.current = next;
        setPlayheadUs(next);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleSplitAtPlayhead,
    handleDeleteClip,
    handleRippleDeleteClip,
    selectedClipId,
    project.settings.fps,
    totalDurationUs,
  ]);

  const probeLoadedProjectMedia = async (loaded: EditorProject) => {
    if (!window.electronAPI?.editorProbeMedia) return;
    const nextMeta: Record<string, MediaUiMeta> = {};
    for (const asset of loaded.media) {
      try {
        const res: ProbedImportItem = await window.electronAPI.editorProbeMedia(asset.filePath);
        nextMeta[asset.id] = {
          status: res.status,
          error: res.error,
          thumbnailDataUrl: res.thumbnailDataUrl,
          waveformPeaks: res.waveformPeaks,
        };
      } catch (err) {
        nextMeta[asset.id] = {
          status: 'damaged',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }
    setMediaMeta(nextMeta);
  };

  const handleImport = async () => {
    if (!window.electronAPI?.editorImportMediaDialog) {
      setErrorBanner('Editor import API is unavailable in this environment.');
      return;
    }
    setImporting(true);
    setErrorBanner(null);
    try {
      const result = await window.electronAPI.editorImportMediaDialog();
      if (result.error) {
        setErrorBanner(result.error);
        return;
      }
      if (result.canceled || result.items.length === 0) return;

      let nextProject = historyRef.current.current();
      const newMeta: Record<string, MediaUiMeta> = {};
      const warnings: string[] = [];

      for (const item of result.items as ProbedImportItem[]) {
        if (item.status !== 'ok' || !item.kind) {
          warnings.push(item.error || `Could not import "${item.name}" (${item.status}).`);
          continue;
        }
        const mediaId = uuidv4();
        nextProject = addMedia(nextProject, {
          id: mediaId,
          name: item.name,
          filePath: item.filePath,
          kind: item.kind,
          durationUs: item.durationUs,
          syncOffsetUs: 0,
          width: item.width,
          height: item.height,
          fps: item.fps,
          hasAudio: item.hasAudio,
        });
        newMeta[mediaId] = {
          status: 'ok',
          thumbnailDataUrl: item.thumbnailDataUrl,
          waveformPeaks: item.waveformPeaks,
        };
      }

      commitProject(nextProject);
      setMediaMeta((prev) => ({ ...prev, ...newMeta }));
      const importedIds = Object.keys(newMeta);
      if (importedIds.length > 0) {
        setSelectedMediaId(importedIds[importedIds.length - 1]);
        setStatusMessage(`Imported ${importedIds.length} file(s)`);
      }
      if (warnings.length > 0) {
        setErrorBanner(warnings.join(' | '));
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
    }
  };

  const handleAddToTimeline = (mediaId: string) => {
    const current = historyRef.current.current();
    const asset = current.media.find((m) => m.id === mediaId);
    if (!asset) return;
    const trackId = asset.kind === 'audio' ? 'track-a1' : 'track-v1';
    const existingEnd = current.clips
      .filter((c) => c.trackId === trackId)
      .reduce((max, c) => Math.max(max, c.timelineStartUs + getClipDurationUs(c)), 0);

    try {
      const clipId = uuidv4();
      commitProject(
        addClip(current, {
          id: clipId,
          trackId,
          mediaId: asset.id,
          timelineStartUs: existingEnd,
          sourceInUs: 0,
          sourceOutUs: Math.max(1000, asset.durationUs),
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fit',
        })
      );
      setSelectedClipId(clipId);
      setSelectedMediaId(asset.id);
      setStatusMessage(`Added "${asset.name}" to timeline`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGestureStart = useCallback(() => {
    historyRef.current.beginGesture();
  }, []);

  const handleGestureEnd = useCallback(() => {
    setProject(historyRef.current.commitGesture());
  }, []);

  const handleMoveClip = (clipId: string, newStartUs: number) => {
    try {
      setProject(historyRef.current.updateGesture(moveClip(historyRef.current.current(), clipId, newStartUs)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTrimClip = (
    clipId: string,
    newSourceInUs: number,
    newSourceOutUs: number,
    newStartUs?: number
  ) => {
    try {
      let next = trimClip(historyRef.current.current(), clipId, newSourceInUs, newSourceOutUs);
      if (newStartUs !== undefined) {
        next = moveClip(next, clipId, newStartUs);
      }
      setProject(historyRef.current.updateGesture(next));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSave = async () => {
    if (!window.electronAPI?.editorSaveProject) return;
    setSaving(true);
    setErrorBanner(null);
    try {
      const res = await window.electronAPI.editorSaveProject(projectFilePath, project);
      if (res.canceled) return;
      if (!res.ok) {
        setErrorBanner(res.error || 'Failed to save project.');
        return;
      }
      setProjectFilePath(res.filePath ?? null);
      setStatusMessage(`Saved: ${res.filePath}`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleOpen = async () => {
    if (!window.electronAPI?.editorOpenProject) return;
    setIsPlaying(false);
    setErrorBanner(null);
    try {
      const res = await window.electronAPI.editorOpenProject();
      if (res.canceled) return;
      if (!res.ok || !res.project) {
        setErrorBanner(res.error || 'Failed to open project.');
        return;
      }
      replaceHistory(res.project);
      setProjectFilePath(res.filePath ?? null);
      setSelectedClipId(null);
      livePlayheadUsRef.current = 0;
      setPlayheadUs(0);
      setSelectedMediaId(res.project.media[0]?.id ?? null);
      setStatusMessage(`Opened: ${res.filePath}`);
      probeLoadedProjectMedia(res.project);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleNew = () => {
    setIsPlaying(false);
    replaceHistory(createEmptyProject({ id: uuidv4(), name: 'Untitled Project' }));
    setProjectFilePath(null);
    setMediaMeta({});
    setSelectedMediaId(null);
    setSelectedClipId(null);
    livePlayheadUsRef.current = 0;
    setPlayheadUs(0);
    setErrorBanner(null);
    setStatusMessage('New project created');
  };

  const handleUpdateSyncOffset = (mediaId: string, syncOffsetUs: number) => {
    try {
      commitProject(setMediaSyncOffset(historyRef.current.current(), mediaId, syncOffsetUs));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const selectedMedia = project.media.find((m) => m.id === selectedMediaId) ?? null;
  const selectedClip = project.clips.find((c) => c.id === selectedClipId) ?? null;

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-slate-50 dark:bg-[#141518] text-slate-800 dark:text-slate-100">
      <div className="h-9 px-3.5 bg-white dark:bg-[#1B1D21] border-b border-slate-200 dark:border-[#2A2D34] flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="font-bold text-slate-800 dark:text-slate-100">{project.name}</span>
          {projectFilePath && (
            <span className="text-[10.5px] font-mono text-slate-400 truncate max-w-[320px]" title={projectFilePath}>
              {projectFilePath}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={handleNew}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] text-[11px] font-medium cursor-pointer"
          >
            <FilePlus className="w-3.5 h-3.5" /> New
          </button>
          <button
            onClick={handleOpen}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] text-[11px] font-medium cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Open
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-50 text-[11px] font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> {saving ? 'Saving...' : 'Save'}
          </button>
          <button
            onClick={() => setShowExportModal(true)}
            disabled={project.clips.length === 0}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export Video
          </button>
        </div>
      </div>

      {errorBanner && (
        <div className="px-3.5 py-2 bg-red-50 dark:bg-red-950/60 border-b border-red-200 dark:border-red-900 flex items-center justify-between gap-2 text-[11.5px] text-red-700 dark:text-red-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate" title={errorBanner}>{errorBanner}</span>
          </div>
          <button onClick={() => setErrorBanner(null)} className="p-0.5 hover:bg-red-200/50 rounded cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden">
        <MediaLibraryPanel
          media={project.media}
          mediaMeta={mediaMeta}
          selectedMediaId={selectedMediaId}
          importing={importing}
          onSelectMedia={(id) => {
            setSelectedMediaId(id);
            setSelectedClipId(null);
          }}
          onImport={handleImport}
          onAddToTimeline={handleAddToTimeline}
        />
        <EditorPreview
          tracks={project.tracks}
          clips={project.clips}
          media={project.media}
          mediaMeta={mediaMeta}
          selectedMedia={selectedMedia}
          playheadUs={playheadUs}
          livePlayheadUsRef={livePlayheadUsRef}
          totalDurationUs={totalDurationUs}
          isPlaying={isPlaying}
          onPlayheadChange={setPlayheadUs}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStopAtEnd={() => setIsPlaying(false)}
          onError={(msg) => setErrorBanner(msg)}
        />
        <ClipPropertiesPanel
          selectedMedia={selectedMedia}
          selectedMediaMeta={selectedMedia ? mediaMeta[selectedMedia.id] ?? null : null}
          selectedClip={selectedClip}
          onUpdateMediaSyncOffset={handleUpdateSyncOffset}
        />
      </div>

      <EditorTimeline
        tracks={project.tracks}
        clips={project.clips}
        media={project.media}
        mediaMeta={mediaMeta}
        selectedClipId={selectedClipId}
        playheadUs={playheadUs}
        totalDurationUs={totalDurationUs}
        snapEnabled={snapEnabled}
        canUndo={historyRef.current.canUndo()}
        canRedo={historyRef.current.canRedo()}
        onSelectClip={(clipId, mediaId) => {
          setSelectedClipId(clipId);
          setSelectedMediaId(mediaId);
        }}
        onSeek={(timeUs) => {
          setIsPlaying(false);
          livePlayheadUsRef.current = Math.trunc(timeUs);
          setPlayheadUs(Math.trunc(timeUs));
        }}
        onSplitAtPlayhead={handleSplitAtPlayhead}
        onDeleteClip={handleDeleteClip}
        onRippleDeleteClip={handleRippleDeleteClip}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onGestureStart={handleGestureStart}
        onGestureEnd={handleGestureEnd}
        onMoveClip={handleMoveClip}
        onTrimClip={handleTrimClip}
      />

      <div className="h-6 px-3.5 bg-white dark:bg-[#1B1D21] border-t border-slate-200 dark:border-[#2A2D34] flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 shrink-0">
        <span className="flex items-center gap-1.5 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
          {statusMessage}
        </span>
        <span className="tabular-nums">
          {project.settings.width}×{project.settings.height} · {project.settings.fps.num / project.settings.fps.den}fps · Schema v{project.schemaVersion}
        </span>
      </div>

      {showExportModal && (
        <ExportModal
          project={project}
          totalDurationUs={totalDurationUs}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
};
