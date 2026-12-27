import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FolderOpen, Save, FilePlus, AlertCircle, X, Download } from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import {
  addClip,
  addMedia,
  addTextOverlay,
  applySilenceCuts,
  applyTransitionToAllCuts,
  buildCaptionCues,
  createEmptyProject,
  createProjectHistory,
  cutWordFromTimeline,
  deriveVisibleWords,
  editTranscriptWordText,
  framesToTimeUs,
  getActiveCaptionCueAtTime,
  getClipDurationUs,
  getSilenceTimelineFingerprint,
  moveClip,
  reflowCaptionCuesForFrame,
  removeClip,
  removeTextOverlay,
  removeTransition,
  rippleDeleteClip,
  setClipFades,
  setClipFraming,
  setClipVolumeBp,
  setMediaSyncOffset,
  setMediaTranscript,
  setProjectAspect,
  setProjectCaptionsEnabled,
  setTrackMuted,
  setTrackNoiseReduction,
  setTrackSolo,
  setTrackVolumeBp,
  setTransition,
  splitClip,
  trimClip,
  updateTextOverlay,
  type DetectedSilenceRegion,
  type EditorProject,
  type SourceTranscriptWord,
  type TextOverlayItem,
  type TimelineTransition,
  type TranscriptLanguage,
  type TransitionType,
} from '../../../../shared/editor/browser';
import { MediaLibraryPanel } from './MediaLibraryPanel';
import { EditorPreview } from './EditorPreview';
import { ClipPropertiesPanel } from './ClipPropertiesPanel';
import { TranscriptPanel } from './TranscriptPanel';
import { SilenceRemovalPanel } from './SilenceRemovalPanel';
import { TitlesPanel } from './TitlesPanel';
import { TransitionsPanel } from './TransitionsPanel';
import { EditorTimeline } from './EditorTimeline';
import { ExportModal } from './ExportModal';
import type { MediaUiMeta, ProbedImportItem } from './types';

interface EditorWorkspaceProps {
  initialProject?: EditorProject | null;
  initialWarnings?: string[];
  onConsumeInitialProject?: () => void;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  initialProject,
  initialWarnings,
  onConsumeInitialProject,
}) => {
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
  const [rightTab, setRightTab] = useState<'properties' | 'transcript' | 'silences' | 'titles' | 'transitions'>('properties');
  const [selectedOverlayId, setSelectedOverlayId] = useState<string | null>(null);
  const [silenceRegions, setSilenceRegions] = useState<DetectedSilenceRegion[]>([]);
  const [silenceTrackId, setSilenceTrackId] = useState<string | null>(null);
  const [silenceFingerprint, setSilenceFingerprint] = useState<string | null>(null);
  const [silenceStaleNotice, setSilenceStaleNotice] = useState(false);

  // Invalidate detected silences automatically if the timeline changes after detection
  const currentTimelineFingerprint = getSilenceTimelineFingerprint(project);
  useEffect(() => {
    if (silenceFingerprint !== null && silenceRegions.length > 0 && currentTimelineFingerprint !== silenceFingerprint) {
      setSilenceRegions([]);
      setSilenceTrackId(null);
      setSilenceFingerprint(null);
      setSilenceStaleNotice(true);
    }
  }, [currentTimelineFingerprint, silenceFingerprint, silenceRegions.length]);
  const [statusMessage, setStatusMessage] = useState('Ready');
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [nrCachePaths, setNrCachePaths] = useState<Record<string, string>>({});
  const [nrProgress, setNrProgress] = useState<{ mediaId: string; percent: number; label: string } | null>(null);

  useEffect(() => {
    const unsub = window.electronAPI?.onEditorNrProgress?.((payload) => {
      if (payload.status === 'processing') {
        const asset = historyRef.current.current().media.find((m) => m.id === payload.mediaId);
        setNrProgress({
          mediaId: payload.mediaId,
          percent: payload.percent,
          label: asset?.name || 'track audio',
        });
      } else {
        setNrProgress(null);
        if (payload.status === 'error' && payload.error) {
          setErrorBanner(payload.error);
        }
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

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

  // Load a live session project when opened via "Open in Editor"
  useEffect(() => {
    if (!initialProject) return;
    replaceHistory(initialProject);
    setProjectFilePath(null);
    setSelectedClipId(null);
    livePlayheadUsRef.current = 0;
    setPlayheadUs(0);
    setSelectedMediaId(initialProject.media[0]?.id ?? null);
    setStatusMessage(`Opened session: ${initialProject.name}`);
    if (initialWarnings && initialWarnings.length > 0) {
      setErrorBanner(initialWarnings.join(' | '));
    } else {
      setErrorBanner(null);
    }
    probeLoadedProjectMedia(initialProject);
    onConsumeInitialProject?.();
  }, [initialProject]);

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
      if (showExportModal) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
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
    showExportModal,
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
          rotationDeg: item.rotationDeg,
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
      setSelectedOverlayId(null);
      setNrCachePaths({});
      setSilenceRegions([]);
      setSilenceTrackId(null);
      setSilenceFingerprint(null);
      setSilenceStaleNotice(false);
      livePlayheadUsRef.current = 0;
      setPlayheadUs(0);
      setSelectedMediaId(res.project.media[0]?.id ?? null);
      setStatusMessage(`Opened: ${res.filePath}`);
      if (Array.isArray((res as any).refusedFiles) && (res as any).refusedFiles.length > 0) {
        const refusedMsg = (res as any).refusedFiles
          .map((f: { filePath: string; reason: string }) => `${f.filePath} (${f.reason})`)
          .join(' | ');
        setErrorBanner(`Refused unverified media file(s): ${refusedMsg}`);
      }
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
    setSelectedOverlayId(null);
    setNrCachePaths({});
    setSilenceRegions([]);
    setSilenceTrackId(null);
    setSilenceFingerprint(null);
    setSilenceStaleNotice(false);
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

  const handleToggleTrackMute = (trackId: string, muted: boolean) => {
    try {
      commitProject(setTrackMuted(historyRef.current.current(), trackId, muted));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleTrackSolo = (trackId: string, solo: boolean) => {
    try {
      commitProject(setTrackSolo(historyRef.current.current(), trackId, solo));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleTrackVolumeChange = (trackId: string, volumeBp: number) => {
    try {
      commitProject(setTrackVolumeBp(historyRef.current.current(), trackId, volumeBp));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUpdateClipVolumeBp = (clipId: string, volumeBp: number) => {
    try {
      commitProject(setClipVolumeBp(historyRef.current.current(), clipId, volumeBp));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleUpdateClipFades = (clipId: string, fadeInUs: number, fadeOutUs: number) => {
    try {
      commitProject(setClipFades(historyRef.current.current(), clipId, fadeInUs, fadeOutUs));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleToggleTrackNr = async (trackId: string, noiseReduction: boolean) => {
    const current = historyRef.current.current();
    try {
      commitProject(setTrackNoiseReduction(current, trackId, noiseReduction));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
      return;
    }

    if (!noiseReduction) {
      setStatusMessage('Noise reduction turned off');
      return;
    }

    if (!window.electronAPI?.editorPrepareNrCache) return;
    const trackClips = current.clips.filter((c) => c.trackId === trackId);
    const seen = new Set<string>();
    for (const clip of trackClips) {
      if (seen.has(clip.mediaId) || nrCachePaths[clip.mediaId]) continue;
      seen.add(clip.mediaId);
      const asset = current.media.find((m) => m.id === clip.mediaId);
      if (!asset || asset.kind === 'image' || asset.hasAudio === false) continue;

      const res = await window.electronAPI.editorPrepareNrCache({
        mediaId: asset.id,
        filePath: asset.filePath,
        durationUs: asset.durationUs,
      });
      if (res.ok && res.cachePath) {
        setNrCachePaths((prev) => ({ ...prev, [asset.id]: res.cachePath! }));
        setStatusMessage(
          res.cached
            ? `Loaded cached noise-reduced audio for ${asset.name}`
            : `Prepared noise-reduced preview for ${asset.name}`
        );
      } else if (!res.canceled && res.error) {
        setErrorBanner(res.error);
      }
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

      {nrProgress && (
        <div className="px-3.5 py-1.5 bg-blue-50 dark:bg-blue-950/50 border-b border-blue-200 dark:border-blue-900 flex items-center justify-between gap-3 text-[11px] text-blue-800 dark:text-blue-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate">
              Preparing noise reduction preview ({nrProgress.label}) — {nrProgress.percent}%
            </span>
          </div>
          <button
            onClick={() => window.electronAPI?.editorCancelNrCache?.(nrProgress.mediaId)}
            className="px-2 py-0.5 rounded border border-blue-300 dark:border-blue-700 hover:bg-blue-100 dark:hover:bg-blue-900 cursor-pointer shrink-0"
          >
            Cancel
          </button>
        </div>
      )}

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
          nrCachePaths={nrCachePaths}
          projectWidth={project.settings.width}
          projectHeight={project.settings.height}
          textOverlays={project.textOverlays ?? []}
          transitions={project.transitions ?? []}
          captionText={
            project.captions?.enabled
              ? getActiveCaptionCueAtTime(
                  reflowCaptionCuesForFrame(
                    buildCaptionCues(deriveVisibleWords(project)),
                    project.settings.width,
                    project.settings.height
                  ),
                  playheadUs
                )?.text ?? null
              : null
          }
        />
        <div className="w-[260px] shrink-0 bg-white dark:bg-[#1B1D21] border-l border-slate-200 dark:border-[#2A2D34] flex flex-col min-h-0 overflow-hidden">
          <div className="flex border-b border-slate-200 dark:border-[#2A2D34] shrink-0 overflow-x-auto">
            {(
              [
                { id: 'properties', label: 'Props' },
                { id: 'titles', label: 'Titles' },
                { id: 'transitions', label: 'Trans' },
                { id: 'transcript', label: 'Text' },
                { id: 'silences', label: 'Silence' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setRightTab(tab.id)}
                className={`flex-1 py-2 px-1 text-[10px] font-semibold cursor-pointer border-b-2 whitespace-nowrap transition-colors ${
                  rightTab === tab.id
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          {rightTab === 'properties' ? (
            <ClipPropertiesPanel
              selectedMedia={selectedMedia}
              selectedMediaMeta={selectedMedia ? mediaMeta[selectedMedia.id] ?? null : null}
              selectedClip={selectedClip}
              onUpdateMediaSyncOffset={handleUpdateSyncOffset}
              onUpdateClipVolumeBp={handleUpdateClipVolumeBp}
              onUpdateClipFades={handleUpdateClipFades}
              onUpdateClipFraming={(clipId, patch) => {
                commitProject(setClipFraming(historyRef.current.current(), clipId, patch));
              }}
              onGestureStart={handleGestureStart}
              onGestureEnd={handleGestureEnd}
            />
          ) : rightTab === 'titles' ? (
            <TitlesPanel
              project={project}
              playheadUs={playheadUs}
              selectedOverlayId={selectedOverlayId}
              onSelectOverlay={setSelectedOverlayId}
              onAddOverlay={(ov: TextOverlayItem) => {
                commitProject(addTextOverlay(historyRef.current.current(), ov));
                setStatusMessage(`Added ${ov.template}`);
              }}
              onUpdateOverlay={(id, patch) => {
                commitProject(updateTextOverlay(historyRef.current.current(), id, patch));
              }}
              onRemoveOverlay={(id) => {
                commitProject(removeTextOverlay(historyRef.current.current(), id));
                setStatusMessage('Removed graphic');
              }}
              onSeek={(timeUs) => {
                setIsPlaying(false);
                livePlayheadUsRef.current = Math.trunc(timeUs);
                setPlayheadUs(Math.trunc(timeUs));
              }}
            />
          ) : rightTab === 'transitions' ? (
            <TransitionsPanel
              project={project}
              onSetTransition={(tr: TimelineTransition) => {
                commitProject(setTransition(historyRef.current.current(), tr));
                setStatusMessage(`Added ${tr.type}`);
              }}
              onRemoveTransition={(trId) => {
                commitProject(removeTransition(historyRef.current.current(), trId));
                setStatusMessage('Removed transition');
              }}
              onApplyToAll={(type: TransitionType, durationUs: number, includeRemoved: boolean) => {
                const res = applyTransitionToAllCuts(historyRef.current.current(), {
                  type,
                  durationUs,
                  includeRemovedFootageCuts: includeRemoved,
                });
                commitProject(res.project);
                setStatusMessage(
                  `Applied to ${res.appliedCount} cut(s)${res.skippedRemovedCount > 0 ? ` (skipped ${res.skippedRemovedCount} silence/word cut(s))` : ''}`
                );
              }}
              onSeek={(timeUs) => {
                setIsPlaying(false);
                livePlayheadUsRef.current = Math.trunc(timeUs);
                setPlayheadUs(Math.trunc(timeUs));
              }}
            />
          ) : rightTab === 'transcript' ? (
            <TranscriptPanel
              project={project}
              selectedMedia={selectedMedia}
              playheadUs={playheadUs}
              onSeek={(timeUs) => {
                setIsPlaying(false);
                livePlayheadUsRef.current = Math.trunc(timeUs);
                setPlayheadUs(Math.trunc(timeUs));
              }}
              onSetTranscript={(mediaId: string, words: SourceTranscriptWord[], lang: TranscriptLanguage) => {
                commitProject(setMediaTranscript(historyRef.current.current(), mediaId, words, lang));
                setStatusMessage(`Saved ${words.length} transcript word(s)`);
              }}
              onEditWordText={(mediaId: string, wordId: string, newText: string) => {
                commitProject(editTranscriptWordText(historyRef.current.current(), mediaId, wordId, newText));
                setStatusMessage('Updated transcript word (timing preserved)');
              }}
              onCutWord={(clipId: string, wordId: string, padUs: number) => {
                commitProject(cutWordFromTimeline(historyRef.current.current(), { clipId, wordId, padUs }));
                setStatusMessage('Cut word from timeline (frame-snapped, 15ms micro-fade)');
              }}
              onToggleCaptions={(enabled: boolean) => {
                commitProject(setProjectCaptionsEnabled(historyRef.current.current(), enabled));
                setStatusMessage(enabled ? 'Preview captions enabled' : 'Preview captions hidden');
              }}
              onError={(msg) => setErrorBanner(msg)}
            />
          ) : (
            <SilenceRemovalPanel
              project={project}
              regions={silenceRegions}
              detectedTrackId={silenceTrackId}
              staleNotice={silenceStaleNotice}
              onRegionsChange={(nextRegions, trackId) => {
                setSilenceRegions(nextRegions);
                setSilenceTrackId(trackId);
                setSilenceFingerprint(nextRegions.length > 0 ? getSilenceTimelineFingerprint(project) : null);
              }}
              onApplyCuts={(regionsToApply, trackId) => {
                const count = regionsToApply.filter((r) => r.remove).length;
                const next = applySilenceCuts(historyRef.current.current(), regionsToApply, trackId);
                setSilenceRegions([]);
                setSilenceTrackId(null);
                setSilenceFingerprint(null);
                setSilenceStaleNotice(false);
                commitProject(next);
                setStatusMessage(`Removed ${count} silence(s) (1 undo step, 15ms micro-fades)`);
              }}
              onSeek={(timeUs) => {
                setIsPlaying(false);
                livePlayheadUsRef.current = Math.trunc(timeUs);
                setPlayheadUs(Math.trunc(timeUs));
              }}
              onClearStale={() => setSilenceStaleNotice(false)}
              onError={(msg) => setErrorBanner(msg)}
            />
          )}
        </div>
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
        onToggleTrackMute={handleToggleTrackMute}
        onToggleTrackSolo={handleToggleTrackSolo}
        onToggleTrackNr={handleToggleTrackNr}
        onTrackVolumeChange={handleTrackVolumeChange}
        silenceRegions={silenceRegions}
        textOverlays={project.textOverlays ?? []}
        transitions={project.transitions ?? []}
        onSelectOverlay={(id) => {
          setSelectedOverlayId(id);
          setRightTab('titles');
        }}
      />

      <div className="h-6 px-3.5 bg-white dark:bg-[#1B1D21] border-t border-slate-200 dark:border-[#2A2D34] flex items-center justify-between text-[10.5px] text-slate-500 dark:text-slate-400 shrink-0">
        <span className="flex items-center gap-1.5 truncate">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0" />
          {statusMessage}
        </span>
        <span className="flex items-center gap-2 tabular-nums">
          <span className="inline-flex items-center gap-1">
            {[
              { label: '16:9', w: 1920, h: 1080 },
              { label: '9:16', w: 1080, h: 1920 },
              { label: '1:1', w: 1080, h: 1080 },
            ].map((preset) => {
              const active = project.settings.width === preset.w && project.settings.height === preset.h;
              return (
                <button
                  key={preset.label}
                  onClick={() => {
                    commitProject(setProjectAspect(historyRef.current.current(), preset.w, preset.h));
                    setStatusMessage(`Aspect ratio set to ${preset.label} (${preset.w}×${preset.h})`);
                  }}
                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold cursor-pointer ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'bg-slate-100 dark:bg-[#252830] text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </span>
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
