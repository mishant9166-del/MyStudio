import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FolderOpen,
  Save,
  FilePlus,
  AlertCircle,
  X,
  Download,
  Film,
  Type,
  Shuffle,
  Sparkles,
  Mic,
  Square,
  Wand2,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import {
  addClip,
  addMedia,
  addTextOverlay,
  applySilenceCuts,
  applyTransitionToAllCuts,
  buildCaptionCues,
  computeContentEndUs,
  createEmptyProject,
  createProjectHistory,
  createTrackForType,
  cutWordFromTimeline,
  deriveVisibleWords,
  editTranscriptWordText,
  findNextAvailableSlotUs,
  findOverlappingClipPairs,
  framesToTimeUs,
  getActiveCaptionCueAtTime,
  getClipDurationUs,
  getProjectTotalDurationUs,
  getSilenceTimelineFingerprint,
  getTrackAudioRole,
  moveClip,
  placeVoiceoverRecording,
  reflowCaptionCuesForFrame,
  removeClip,
  removeMedia,
  removeTextOverlay,
  removeTrack,
  removeTransition,
  renameTrack,
  rippleDeleteClip,
  type AddTrackKind,
  setClipBlurRegions,
  setClipEffect,
  setClipFades,
  setClipFraming,
  setClipSpeed,
  setClipVolumeBp,
  setMediaSyncOffset,
  setMediaTranscript,
  setProjectAspect,
  setProjectCaptionsEnabled,
  setProjectEndScreen,
  setTrackMuted,
  setTrackNoiseReduction,
  setTrackSolo,
  setTrackVolumeBp,
  shouldPauseThumbnails,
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
import { EffectsPanel } from './EffectsPanel';
import { EndScreenPanel } from './EndScreenPanel';
import { VoiceoverPanel, type FinishedVoiceoverPayload } from './VoiceoverPanel';
import { EditorTimeline } from './EditorTimeline';
import { ExportModal } from './ExportModal';
import { resetThumbFailuresForMedia, setRendererThumbsPaused } from './thumbnailClient';
import { useRecording } from '../context/RecordingContext';
import { useStreaming } from '../context/StreamingContext';
import type { MediaUiMeta, ProbedImportItem } from './types';

interface EditorWorkspaceProps {
  isActive?: boolean;
  onRecordingActiveChange?: (recording: boolean) => void;
  blockedStudioSwitchCount?: number;
  initialProject?: EditorProject | null;
  initialWarnings?: string[];
  onConsumeInitialProject?: () => void;
}

export const EditorWorkspace: React.FC<EditorWorkspaceProps> = ({
  isActive = true,
  onRecordingActiveChange,
  blockedStudioSwitchCount = 0,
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
  const [activeTrackId, setActiveTrackId] = useState<string>('track-v1');
  const [targetVoiceTrackId, setTargetVoiceTrackId] = useState<string>('track-a1');
  const [playheadUs, setPlayheadUs] = useState(0);
  const livePlayheadUsRef = useRef<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ index: number; total: number; fileName: string } | null>(null);
  const [removeMediaConfirmId, setRemoveMediaConfirmId] = useState<string | null>(null);
  const [showTitleOutline, setShowTitleOutline] = useState(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [mutePreviewForRecording, setMutePreviewForRecording] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [isExportRunning, setIsExportRunning] = useState(false);
  const { isRecording: studioRecording } = useRecording();
  const { isStreaming: studioStreaming } = useStreaming();
  const [railTool, setRailTool] = useState<'media' | 'titles' | 'transitions' | 'effects' | 'voice' | 'end' | 'ai'>('media');
  const [aiMode, setAiMode] = useState<'captions' | 'silences'>('captions');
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
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const statusToastTimerRef = useRef<number | null>(null);
  const isFirstStatusRef = useRef(true);
  useEffect(() => {
    if (isFirstStatusRef.current) {
      isFirstStatusRef.current = false;
      return;
    }
    if (!statusMessage || statusMessage === 'Ready') return;
    setStatusToast(statusMessage);
    if (statusToastTimerRef.current) window.clearTimeout(statusToastTimerRef.current);
    statusToastTimerRef.current = window.setTimeout(() => {
      setStatusToast(null);
      statusToastTimerRef.current = null;
    }, 3500);
    return () => {
      if (statusToastTimerRef.current) {
        window.clearTimeout(statusToastTimerRef.current);
        statusToastTimerRef.current = null;
      }
    };
  }, [statusMessage]);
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

  useEffect(() => {
    const unsub = window.electronAPI?.onEditorImportProgress?.((payload) => {
      setImportProgress({
        index: payload.index,
        total: payload.total,
        fileName: payload.fileName,
      });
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

  const endScreenStartUs = project.endScreen?.enabled ? computeContentEndUs(project) : null;
  const totalDurationUs = getProjectTotalDurationUs(project);

  // Autosave to recovery folder whenever project changes (debounced)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (!window.electronAPI?.editorAutosave) return;
      window.electronAPI
        .editorAutosave(project)
        .then((res) => {
          if (res && !res.ok) {
            setErrorBanner(`Autosave failed: ${res.error || 'Could not write recovery file.'}`);
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : String(err);
          setErrorBanner(`Autosave failed: ${msg}`);
        });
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
    const warnings = [...(initialWarnings ?? [])];
    const overlaps = findOverlappingClipPairs(initialProject.clips);
    if (overlaps.length > 0) {
      warnings.push(
        `This project contains ${overlaps.length} overlapping clip pair(s) on the same track. They were kept in place — move or trim them manually if needed.`
      );
    }
    if (warnings.length > 0) {
      setErrorBanner(warnings.join(' | '));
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

  // Warn before closing the app/window while recording voiceover
  useEffect(() => {
    if (!isRecordingVoice) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = 'Voiceover recording is in progress. Are you sure you want to close?';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isRecordingVoice]);

  // Pause editor playback whenever the user switches away to Studio
  useEffect(() => {
    if (!isActive) {
      setIsPlaying(false);
    }
  }, [isActive]);

  // Report voiceover recording state so Studio mode switch can be blocked safely
  useEffect(() => {
    onRecordingActiveChange?.(isRecordingVoice);
  }, [isRecordingVoice, onRecordingActiveChange]);

  // Show a clear warning whenever switching to Studio is blocked by an active voiceover recording
  useEffect(() => {
    if (blockedStudioSwitchCount > 0 && isRecordingVoice) {
      setErrorBanner('Stop or cancel your voiceover recording before switching to Studio.');
    }
  }, [blockedStudioSwitchCount, isRecordingVoice]);

  // Keyboard shortcuts (ignored while in Studio, typing inside inputs/textareas, or recording voiceover)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isActive || showExportModal || isRecordingVoice) return;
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
    isActive,
    selectedClipId,
    showExportModal,
    isRecordingVoice,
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
    setImportProgress(null);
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
      setImportProgress(null);
    }
  };

  const handleConfirmRemoveMedia = () => {
    if (!removeMediaConfirmId) return;
    const targetId = removeMediaConfirmId;
    setRemoveMediaConfirmId(null);
    const current = historyRef.current.current();
    const asset = current.media.find((m) => m.id === targetId);
    if (!asset) return;
    try {
      const removedClipIds = new Set(current.clips.filter((c) => c.mediaId === targetId).map((c) => c.id));
      commitProject(removeMedia(current, targetId));
      if (selectedMediaId === targetId) setSelectedMediaId(null);
      if (selectedClipId && removedClipIds.has(selectedClipId)) setSelectedClipId(null);
      setStatusMessage(`Removed "${asset.name}" from library (Ctrl+Z to undo)`);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddToTimeline = (mediaId: string) => {
    const current = historyRef.current.current();
    const asset = current.media.find((m) => m.id === mediaId);
    if (!asset) return;
    const expectedKind = asset.kind === 'audio' ? 'audio' : 'video';
    const preferredTrack = current.tracks.find((t) => t.id === activeTrackId && t.kind === expectedKind);
    const fallbackTrack =
      expectedKind === 'audio'
        ? current.tracks.find((t) => t.kind === 'audio' && getTrackAudioRole(t) === 'voice') ??
          current.tracks.find((t) => t.kind === 'audio')
        : current.tracks.find((t) => t.id === 'track-v1') ??
          current.tracks.find((t) => t.kind === 'video');
    const targetTrack = preferredTrack ?? fallbackTrack;
    if (!targetTrack) {
      setErrorBanner(`No ${expectedKind} track available. Add a track first.`);
      return;
    }
    const trackId = targetTrack.id;
    const clipDurationUs = Math.max(1000, asset.durationUs);
    const startUs = findNextAvailableSlotUs(current.clips, trackId, clipDurationUs, 0);

    try {
      const clipId = uuidv4();
      commitProject(
        addClip(current, {
          id: clipId,
          trackId,
          mediaId: asset.id,
          timelineStartUs: startUs,
          sourceInUs: 0,
          sourceOutUs: clipDurationUs,
          opacityBp: 10000,
          volumeBp: 10000,
          layout: 'fit',
        })
      );
      setSelectedClipId(clipId);
      setSelectedMediaId(asset.id);
      setStatusMessage(`Added "${asset.name}" to ${targetTrack.name}`);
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

  const speedDragBaseRef = useRef<EditorProject | null>(null);
  const handleSpeedDragStart = useCallback(() => {
    speedDragBaseRef.current = historyRef.current.current();
    historyRef.current.beginGesture();
  }, []);
  const handleSpeedDragChange = useCallback((clipId: string, speedBp: number) => {
    try {
      const base = speedDragBaseRef.current ?? historyRef.current.current();
      const next = setClipSpeed(base, clipId, speedBp);
      setProject(historyRef.current.updateGesture(next));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  }, []);
  const handleSpeedDragEnd = useCallback(() => {
    if (!speedDragBaseRef.current) return;
    speedDragBaseRef.current = null;
    setProject(historyRef.current.commitGesture());
  }, []);
  const handleUpdateClipSpeed = useCallback(
    (clipId: string, speedBp: number) => {
      try {
        commitProject(setClipSpeed(historyRef.current.current(), clipId, speedBp));
        setStatusMessage(`Clip speed set to ${(speedBp / 10000).toFixed(2).replace(/\.?0+$/, '')}x`);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [commitProject]
  );

  const handleMoveClip = (clipId: string, newStartUs: number, newTrackId?: string) => {
    try {
      setProject(
        historyRef.current.updateGesture(
          moveClip(historyRef.current.current(), clipId, newStartUs, newTrackId)
        )
      );
      if (newTrackId) setActiveTrackId(newTrackId);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAddTrack = useCallback(
    (kind: AddTrackKind) => {
      try {
        const res = createTrackForType(historyRef.current.current(), kind);
        commitProject(res.project);
        setActiveTrackId(res.track.id);
        if (kind === 'voice') setTargetVoiceTrackId(res.track.id);
        setStatusMessage(`Added track "${res.track.name}"`);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [commitProject]
  );

  const handleRenameTrack = useCallback(
    (trackId: string, name: string) => {
      try {
        commitProject(renameTrack(historyRef.current.current(), trackId, name));
        setStatusMessage(`Renamed track to "${name.trim()}"`);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [commitProject]
  );

  const handleRemoveTrack = useCallback(
    (trackId: string) => {
      if (isRecordingVoice && trackId === targetVoiceTrackId) {
        setErrorBanner('Cannot remove the target voice track while recording.');
        return;
      }
      try {
        const current = historyRef.current.current();
        const removed = current.tracks.find((t) => t.id === trackId);
        commitProject(removeTrack(current, trackId));
        if (activeTrackId === trackId) setActiveTrackId('track-v1');
        if (targetVoiceTrackId === trackId) {
          const nextVoice = current.tracks.find(
            (t) => t.id !== trackId && t.kind === 'audio' && getTrackAudioRole(t) === 'voice'
          );
          if (nextVoice) setTargetVoiceTrackId(nextVoice.id);
        }
        setStatusMessage(`Removed track "${removed?.name || trackId}"`);
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [commitProject, isRecordingVoice, targetVoiceTrackId, activeTrackId]
  );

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
      const openWarnings: string[] = [];
      if (Array.isArray((res as any).refusedFiles) && (res as any).refusedFiles.length > 0) {
        const refusedMsg = (res as any).refusedFiles
          .map((f: { filePath: string; reason: string }) => `${f.filePath} (${f.reason})`)
          .join(' | ');
        openWarnings.push(`Refused unverified media file(s): ${refusedMsg}`);
      }
      const overlaps = findOverlappingClipPairs(res.project.clips);
      if (overlaps.length > 0) {
        openWarnings.push(
          `This project contains ${overlaps.length} overlapping clip pair(s) on the same track. They were kept in place — move or trim them manually if needed.`
        );
      }
      if (openWarnings.length > 0) {
        setErrorBanner(openWarnings.join(' | '));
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

  const thumbsPaused = shouldPauseThumbnails({
    studioRecording,
    studioStreaming,
    voiceoverRecording: isRecordingVoice,
    exporting: isExportRunning,
  });

  useEffect(() => {
    setRendererThumbsPaused(thumbsPaused);
  }, [thumbsPaused]);

  const handleRecordingStateChange = useCallback((recording: boolean, muteSpeakers: boolean) => {
    setIsRecordingVoice(recording);
    setMutePreviewForRecording(recording && muteSpeakers);
  }, []);

  const handleRecordingFinished = useCallback(
    async (payload: FinishedVoiceoverPayload) => {
      try {
        const mediaId = uuidv4();
        const clipId = uuidv4();
        const current = historyRef.current.current();
        const placed = placeVoiceoverRecording(current, {
          mediaId,
          clipId,
          name: payload.name,
          filePath: payload.filePath,
          durationUs: payload.durationUs,
          startUs: payload.startUs,
          syncOffsetUs: payload.syncOffsetUs,
          preferredTrackId: payload.preferredTrackId ?? targetVoiceTrackId,
        });
        commitProject(placed.project);
        setSelectedMediaId(mediaId);
        if (placed.trackLimitReached) {
          setSelectedClipId(null);
          setErrorBanner(
            placed.message ||
              `Track limit reached. "${payload.name}" was saved to Media — nothing was lost.`
          );
        } else {
          setSelectedClipId(clipId);
          setStatusMessage(
            `Saved voiceover "${payload.name}" on ${placed.project.tracks.find((t) => t.id === placed.trackId)?.name || placed.trackId}${placed.createdTrack ? ' (new track)' : ''}`
          );
        }
        if (window.electronAPI?.editorProbeMedia) {
          window.electronAPI
            .editorProbeMedia(payload.filePath)
            .then((res: ProbedImportItem) => {
              resetThumbFailuresForMedia(mediaId);
              setMediaMeta((prev) => ({
                ...prev,
                [mediaId]: {
                  status: res.status,
                  error: res.error,
                  thumbnailDataUrl: res.thumbnailDataUrl,
                  waveformPeaks: res.waveformPeaks,
                },
              }));
            })
            .catch(() => {});
        }
      } catch (err) {
        setErrorBanner(err instanceof Error ? err.message : String(err));
      }
    },
    [commitProject]
  );

  const selectedMedia = project.media.find((m) => m.id === selectedMediaId) ?? null;
  const selectedClip = project.clips.find((c) => c.id === selectedClipId) ?? null;

  return (
    <div className="editor-light-shell flex flex-col flex-1 min-h-0 bg-[var(--ed-bg-panel)] text-[var(--ed-text)] overflow-hidden">
      {/* Project bar (36px): project name left, New/Open/Save/Export video right */}
      <div className="h-[36px] px-3 xl:px-4 bg-[var(--ed-bg-panel)] border-b border-[var(--ed-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex flex-col justify-center min-w-0 max-w-[160px] lg:max-w-[200px] xl:max-w-[260px] shrink leading-tight">
          <span className="text-[12px] font-semibold text-[var(--ed-text)] truncate" title={project.name}>
            {project.name}
          </span>
          {projectFilePath && (
            <span className="text-[9.5px] font-mono text-[var(--ed-text-muted)] truncate leading-none mt-0.5" title={projectFilePath}>
              {projectFilePath}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={handleNew}
            title="New project"
            className="ed-btn !h-[26px] !px-2 !text-[11.5px] !gap-1 shrink-0"
          >
            <FilePlus className="w-3 h-3" />
            <span className="hidden lg:inline">New</span>
          </button>
          <button
            onClick={handleOpen}
            title="Open project"
            className="ed-btn !h-[26px] !px-2 !text-[11.5px] !gap-1 shrink-0"
          >
            <FolderOpen className="w-3 h-3" />
            <span className="hidden lg:inline">Open</span>
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            title="Save project"
            className="ed-btn !h-[26px] !px-2 !text-[11.5px] !gap-1 shrink-0"
          >
            <Save className="w-3 h-3" />
            <span className="hidden lg:inline">{saving ? 'Saving...' : 'Save'}</span>
          </button>
          <button
            onClick={() => setShowExportModal(true)}
            disabled={project.clips.length === 0}
            className="ed-btn ed-btn-primary !h-[26px] !px-2.5 !text-[11.5px] !gap-1 shrink-0"
          >
            <Download className="w-3 h-3" />
            <span>Export video</span>
          </button>
        </div>
      </div>

      {nrProgress && (
        <div className="px-3.5 py-1.5 bg-[#EBF2FB] dark:bg-[#16243D] border-b border-[var(--ed-border)] flex items-center justify-between gap-3 text-[11px] text-[#1F5AA6] dark:text-[#6EA0FF] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate">
              Preparing noise reduction preview ({nrProgress.label}) — {nrProgress.percent}%
            </span>
          </div>
          <button
            onClick={() => window.electronAPI?.editorCancelNrCache?.(nrProgress.mediaId)}
            className="h-7 px-2.5 rounded-[4px] border border-[#93C5FD] bg-white hover:bg-[#F3F5F8] text-[#1F5AA6] cursor-pointer shrink-0 font-medium"
          >
            Cancel
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="px-3.5 py-1.5 bg-[#FEF2F2] border-b border-[#FECACA] flex items-center justify-between gap-2 text-[11.5px] text-[#B91C1C] shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span className="truncate" title={errorBanner}>{errorBanner}</span>
          </div>
          <button onClick={() => setErrorBanner(null)} className="p-0.5 hover:bg-red-100 rounded cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="flex flex-1 min-h-0 overflow-hidden border-b border-[var(--ed-border)]">
        {/* Left Tool Panel (~420px at 1920x1080, sized so all 7 tool tabs fit on one row with >=10px labels) */}
        <div className="w-[310px] lg:w-[324px] xl:w-[350px] 2xl:w-[420px] shrink-0 bg-[var(--ed-bg-panel)] border-r border-[var(--ed-border)] flex flex-col min-h-0 overflow-hidden">
          {/* Tool Bar at top of left panel — icon above name, each button sized to its label */}
          <nav
            aria-label="Editor tools"
            className="h-[52px] px-1 shrink-0 border-b border-[var(--ed-border)] flex items-stretch justify-between"
          >
            {(
              [
                { id: 'media', label: 'Media', icon: Film },
                { id: 'titles', label: 'Titles', icon: Type },
                { id: 'transitions', label: 'Transitions', icon: Shuffle },
                { id: 'effects', label: 'Effects', icon: Sparkles },
                { id: 'voice', label: 'Voice', icon: Mic },
                { id: 'end', label: 'End screen', icon: Square },
                { id: 'ai', label: 'AI', icon: Wand2 },
              ] as const
            ).map((item) => {
              const active = railTool === item.id;
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.label}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => setRailTool(item.id)}
                  className={`flex-none px-1.5 2xl:px-2.5 h-full inline-flex flex-col items-center justify-center gap-1 text-[10px] 2xl:text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                    active
                      ? 'border-[var(--ed-accent)] text-[var(--ed-accent-text)] font-semibold'
                      : 'border-transparent text-[var(--ed-text-secondary)] hover:text-[var(--ed-text)] hover:bg-[var(--ed-bg-subtle)]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="leading-none whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Active tool panel below tool bar (scrolls cleanly without clipping) */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {railTool === 'media' ? (
            <MediaLibraryPanel
              media={project.media}
              mediaMeta={mediaMeta}
              selectedMediaId={selectedMediaId}
              importing={importing}
              importProgress={importProgress}
              onCancelImport={() => window.electronAPI?.editorCancelImport?.()}
              onSelectMedia={(id) => {
                setSelectedMediaId(id);
                setSelectedClipId(null);
              }}
              onImport={handleImport}
              onAddToTimeline={handleAddToTimeline}
              onRequestRemoveMedia={(id) => setRemoveMediaConfirmId(id)}
            />
          ) : railTool === 'titles' ? (
            <>
              <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0">
                <h2 className="text-[12px] font-semibold text-[#1F2937]">Titles</h2>
              </div>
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
                showTitleOutline={showTitleOutline}
                onToggleTitleOutline={setShowTitleOutline}
              />
            </>
          ) : railTool === 'transitions' ? (
            <>
              <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0">
                <h2 className="text-[12px] font-semibold text-[#1F2937]">Transitions</h2>
              </div>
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
            </>
          ) : railTool === 'effects' ? (
            <EffectsPanel
              selectedClip={selectedClip}
              selectedMedia={selectedMedia}
              selectedMediaMeta={selectedMedia ? mediaMeta[selectedMedia.id] : null}
              playheadUs={playheadUs}
              isPlaying={isPlaying}
              thumbsPaused={thumbsPaused}
              onSetClipEffect={(clipId, effect) => {
                commitProject(setClipEffect(historyRef.current.current(), clipId, effect));
                setStatusMessage(
                  effect ? `Applied ${effect.id} (${Math.round(effect.strengthBp / 100)}%)` : 'Removed effect'
                );
              }}
              onGestureStart={handleGestureStart}
              onGestureEnd={handleGestureEnd}
            />
          ) : railTool === 'voice' ? (
            <>
              <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0">
                <h2 className="text-[12px] font-semibold text-[#1F2937]">Voiceover</h2>
              </div>
              <VoiceoverPanel
                playheadUs={playheadUs}
                livePlayheadUsRef={livePlayheadUsRef}
                hasVideoClips={project.clips.some((c) => c.trackId === 'track-v1')}
                isRecording={isRecordingVoice}
                voiceTracks={project.tracks
                  .filter((t) => t.kind === 'audio' && getTrackAudioRole(t) === 'voice')
                  .map((t) => ({ id: t.id, name: t.name }))}
                selectedVoiceTrackId={targetVoiceTrackId}
                onSelectVoiceTrack={setTargetVoiceTrackId}
                onRecordingStateChange={handleRecordingStateChange}
                onStartPreviewPlayback={() => setIsPlaying(true)}
                onStopPreviewPlayback={() => setIsPlaying(false)}
                onRecordingFinished={handleRecordingFinished}
                onError={(msg) => setErrorBanner(msg)}
                onStatus={(msg) => setStatusMessage(msg)}
              />
            </>
          ) : railTool === 'end' ? (
            <>
              <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0">
                <h2 className="text-[12px] font-semibold text-[#1F2937]">End Screen</h2>
              </div>
              <EndScreenPanel
                project={project}
                onChange={(cfg) => commitProject(setProjectEndScreen(historyRef.current.current(), cfg))}
                onSeek={(timeUs) => {
                  setIsPlaying(false);
                  livePlayheadUsRef.current = Math.trunc(timeUs);
                  setPlayheadUs(Math.trunc(timeUs));
                }}
                onStatus={(msg) => setStatusMessage(msg)}
                onError={(msg) => setErrorBanner(msg)}
              />
            </>
          ) : (
            <div className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0 space-y-2">
                <h2 className="text-[12px] font-semibold text-[#1F2937]">AI tools</h2>
                <button
                  onClick={() => setAiMode('captions')}
                  className={`w-full text-left px-2.5 py-2 rounded-[8px] border transition-colors cursor-pointer ${
                    aiMode === 'captions'
                      ? 'bg-[#EAF1FD] border-[#1D5FE0]'
                      : 'bg-white border-[#E2E6EC] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="text-[11.5px] font-semibold text-[#1F2937]">Auto captions</div>
                  <div className="text-[10px] text-[#6B7280]">English and Hindi</div>
                </button>
                <button
                  onClick={() => setAiMode('silences')}
                  className={`w-full text-left px-2.5 py-2 rounded-[8px] border transition-colors cursor-pointer ${
                    aiMode === 'silences'
                      ? 'bg-[#EAF1FD] border-[#1D5FE0]'
                      : 'bg-white border-[#E2E6EC] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="text-[11.5px] font-semibold text-[#1F2937]">Remove silences</div>
                  <div className="text-[10px] text-[#6B7280]">Review each cut</div>
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
                {aiMode === 'captions' ? (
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
          )}
          </div>
        </div>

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
          forceMuteOutput={mutePreviewForRecording}
          recordingLocked={isRecordingVoice}
          projectWidth={project.settings.width}
          projectHeight={project.settings.height}
          onSetAspect={(w, h) => {
            commitProject(setProjectAspect(historyRef.current.current(), w, h));
            const label = w === h ? '1:1' : w > h ? '16:9' : '9:16';
            setStatusMessage(`Aspect ratio set to ${label} (${w}×${h})`);
          }}
          statusToast={statusToast}
          textOverlays={project.textOverlays ?? []}
          transitions={project.transitions ?? []}
          endScreen={project.endScreen}
          endScreenStartUs={endScreenStartUs}
          showTitleOutline={showTitleOutline}
          selectedOverlayId={selectedOverlayId}
          onSelectOverlay={setSelectedOverlayId}
          onUpdateOverlay={(id, patch) => {
            commitProject(updateTextOverlay(historyRef.current.current(), id, patch));
          }}
          onUpdateOverlayGesture={(id, patch) => {
            setProject(historyRef.current.updateGesture(updateTextOverlay(historyRef.current.current(), id, patch)));
          }}
          onGestureStart={handleGestureStart}
          onGestureEnd={handleGestureEnd}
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

        {/* Right Panel: Clip properties (~360px at 1920x1080, narrows cleanly at 1366x768 and 125%/150% DPI) */}
        <div className="w-[228px] lg:w-[260px] xl:w-[300px] 2xl:w-[360px] shrink-0 bg-[var(--ed-bg-panel)] border-l border-[var(--ed-border)] flex flex-col min-h-0 overflow-hidden">
          <ClipPropertiesPanel
            selectedMedia={selectedMedia}
            selectedMediaMeta={selectedMedia ? mediaMeta[selectedMedia.id] ?? null : null}
            selectedClip={selectedClip}
            onUpdateMediaSyncOffset={handleUpdateSyncOffset}
            onUpdateClipVolumeBp={handleUpdateClipVolumeBp}
            onUpdateClipFades={handleUpdateClipFades}
            onUpdateClipSpeed={handleUpdateClipSpeed}
            onSpeedDragStart={handleSpeedDragStart}
            onSpeedDragChange={handleSpeedDragChange}
            onSpeedDragEnd={handleSpeedDragEnd}
            onUpdateClipBlurRegions={(clipId, regions) => {
              commitProject(setClipBlurRegions(historyRef.current.current(), clipId, regions));
            }}
            onUpdateClipFraming={(clipId, patch) => {
              commitProject(setClipFraming(historyRef.current.current(), clipId, patch));
            }}
            onGestureStart={handleGestureStart}
            onGestureEnd={handleGestureEnd}
          />
        </div>
      </div>

      <div className={isRecordingVoice ? 'pointer-events-none opacity-65 select-none' : ''}>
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
          setRailTool('titles');
        }}
        activeTrackId={activeTrackId}
        onSelectTrack={setActiveTrackId}
        onAddTrack={handleAddTrack}
        onRenameTrack={handleRenameTrack}
        onRemoveTrack={handleRemoveTrack}
        recordingTargetTrackId={isRecordingVoice ? targetVoiceTrackId : null}
        thumbsPaused={thumbsPaused}
      />
      </div>

      {showExportModal && (
        <ExportModal
          project={project}
          totalDurationUs={totalDurationUs}
          onExportingChange={setIsExportRunning}
          onClose={() => {
            setIsExportRunning(false);
            setShowExportModal(false);
          }}
        />
      )}

      {removeMediaConfirmId && (() => {
        const asset = project.media.find((m) => m.id === removeMediaConfirmId);
        if (!asset) return null;
        const usedCount = project.clips.filter((c) => c.mediaId === asset.id).length;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm rounded-[12px] bg-white border border-[#E2E6EC] shadow-xl p-4 space-y-3 text-[#1F2937]">
              <h3 className="text-[13px] font-semibold">Remove from Library?</h3>
              <p className="text-[11.5px] text-[#4B5563] leading-relaxed">
                Remove <span className="font-semibold text-[#1F2937]">{asset.name}</span> from this project library?
                {usedCount > 0
                  ? ` This will also remove ${usedCount} timeline clip(s) using it.`
                  : ' No timeline clips currently use it.'}
                {' '}The source file on disk will not be deleted. You can undo with Ctrl+Z.
              </p>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setRemoveMediaConfirmId(null)}
                  className="h-8 px-3 rounded-[8px] border border-[#E2E6EC] bg-white hover:bg-[#F3F5F8] text-[#374151] text-[11.5px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmRemoveMedia}
                  className="h-8 px-3 rounded-[8px] bg-[#DC2626] hover:bg-[#B91C1C] text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  Remove
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
