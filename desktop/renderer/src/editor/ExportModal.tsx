import React, { useEffect, useMemo, useState } from 'react';
import { X, FolderOpen, AlertCircle, CheckCircle2, Film } from 'lucide-react';
import {
  addUserPreset,
  BUILT_IN_EXPORT_PRESETS,
  checkPresetAspectCompatibility,
  clampExportBitrateMbps,
  deleteUserPreset,
  estimateExportSizeBytes,
  estimateGifSizeBytes,
  EXPORT_QUALITY_PRESETS,
  findEarliestVisualClip,
  formatFpsLabel,
  formatTimeUs,
  getProjectCaptionCues,
  GIF_MAX_DURATION_US,
  GIF_WARN_DURATION_US,
  isSourceFilePath,
  renameUserPreset,
  resolveExportSourceFps,
  resolveExportVideoBitrateMbps,
  resolveGifDelayCentiseconds,
  type EditorProject,
  type ExportPreset,
  type ExportPresetSettings,
  type ExportQualityPreset,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  totalDurationUs: number;
  onClose: () => void;
  onExportingChange?: (exporting: boolean) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const ExportModal: React.FC<Props> = ({
  project,
  totalDurationUs,
  onClose,
  onExportingChange,
}) => {
  const [format, setFormat] = useState<'mp4' | 'gif'>('mp4');
  const isGif = format === 'gif';

  const mp4Resolutions = [
    {
      label: `Match Project (${project.settings.width} × ${project.settings.height})`,
      width: project.settings.width,
      height: project.settings.height,
    },
    { label: '1080 × 1920 (9:16 HD)', width: 1080, height: 1920 },
    { label: '720 × 1280 (9:16)', width: 720, height: 1280 },
    { label: '1920 × 1080 (16:9 1080p)', width: 1920, height: 1080 },
    { label: '1280 × 720 (16:9 720p)', width: 1280, height: 720 },
    { label: '3840 × 2160 (16:9 4K UHD)', width: 3840, height: 2160 },
    { label: '1080 × 1080 (1:1 Square)', width: 1080, height: 1080 },
  ];

  const gifResolutions = [
    { label: '854 × 480 (16:9 480p)', width: 854, height: 480 },
    { label: '640 × 360 (16:9 Compact)', width: 640, height: 360 },
    { label: '1280 × 720 (16:9 720p)', width: 1280, height: 720 },
    { label: '480 × 854 (9:16 Vertical)', width: 480, height: 854 },
    { label: '480 × 480 (1:1 Square)', width: 480, height: 480 },
    {
      label: `Match Project (${project.settings.width} × ${project.settings.height})`,
      width: project.settings.width,
      height: project.settings.height,
    },
  ];

  const matchSourceFps = resolveExportSourceFps(project);
  const mp4FpsOptions = [
    { label: `Match Source (${formatFpsLabel(matchSourceFps)})`, num: matchSourceFps.num, den: matchSourceFps.den },
    { label: '50 fps', num: 50, den: 1 },
    { label: '30 fps', num: 30, den: 1 },
    { label: '60 fps', num: 60, den: 1 },
    { label: '24 fps', num: 24, den: 1 },
  ];

  const gifFpsOptions = [
    { label: '10 fps (exact · 10 cs)', num: 10, den: 1 },
    { label: '12.5 fps (exact · 8 cs)', num: 25, den: 2 },
    { label: '15 fps (6–7 cs alternating)', num: 15, den: 1 },
    { label: '20 fps (exact · 5 cs)', num: 20, den: 1 },
    { label: '24 fps (4–5 cs alternating)', num: 24, den: 1 },
    { label: '25 fps (exact · 4 cs)', num: 25, den: 1 },
  ];

  const resolutions = isGif ? gifResolutions : mp4Resolutions;
  const fpsOptions = isGif ? gifFpsOptions : mp4FpsOptions;

  const [resIdx, setResIdx] = useState(0);
  const [fpsIdx, setFpsIdx] = useState(0);
  const [fileName, setFileName] = useState(`${project.name.replace(/[^\w\- ]+/g, '_') || 'export'}.mp4`);
  const [folderPath, setFolderPath] = useState('');
  const [qualityPreset, setQualityPreset] = useState<ExportQualityPreset>('recommended');
  const [customBitrateMbps, setCustomBitrateMbps] = useState(8);
  const [audioBitrateKbps, setAudioBitrateKbps] = useState(192);
  const [burnCaptions, setBurnCaptions] = useState(false);

  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [diskWarning, setDiskWarning] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [activeEncoder, setActiveEncoder] = useState<string | null>(null);
  const [speedText, setSpeedText] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [donePath, setDonePath] = useState<string | null>(null);
  const [previewFrameUrl, setPreviewFrameUrl] = useState<string | null>(null);

  // Stage 6B: Export presets (built-in read-only + user-saved in userData)
  const [userPresets, setUserPresets] = useState<ExportPreset[]>([]);
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [presetWarning, setPresetWarning] = useState<string | null>(null);
  const [presetFormMode, setPresetFormMode] = useState<'none' | 'save' | 'rename'>('none');
  const [presetNameDraft, setPresetNameDraft] = useState('');

  useEffect(() => {
    let cancelled = false;
    window.electronAPI?.editorPresetsLoad?.().then((res) => {
      if (cancelled || !res) return;
      setUserPresets(Array.isArray(res.presets) ? res.presets : []);
      if (!res.ok && res.warning) setPresetWarning(res.warning);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const allPresets = useMemo(
    () => [...BUILT_IN_EXPORT_PRESETS, ...userPresets],
    [userPresets]
  );
  const selectedPreset = allPresets.find((p) => p.id === selectedPresetId) ?? null;

  const getCurrentPresetSettings = (): ExportPresetSettings => {
    const res = resolutions[resIdx] ?? resolutions[0];
    const fps = fpsOptions[fpsIdx] ?? fpsOptions[0];
    const isMatchProjectRes =
      res.width === project.settings.width && res.height === project.settings.height && resIdx === 0 && !isGif;
    const isMatchSourceFps = !isGif && fpsIdx === 0;
    return {
      format,
      resolution: isMatchProjectRes
        ? { mode: 'match-project' }
        : { mode: 'fixed', width: res.width, height: res.height },
      fps: isMatchSourceFps
        ? { mode: 'match-source' }
        : { mode: 'fixed', num: fps.num, den: fps.den },
      qualityPreset,
      customBitrateMbps: clampExportBitrateMbps(customBitrateMbps),
      audioBitrateKbps,
      burnCaptions,
    };
  };

  const applyPreset = (preset: ExportPreset) => {
    const compat = checkPresetAspectCompatibility(preset, project);
    if (!compat.compatible) {
      setPresetWarning(compat.reason || 'This preset does not match the project aspect ratio.');
      return;
    }
    const s = preset.settings;
    setFormat(s.format);
    const targetResList = s.format === 'gif' ? gifResolutions : mp4Resolutions;
    if (s.resolution.mode === 'match-project') {
      const idx = targetResList.findIndex(
        (r) => r.width === project.settings.width && r.height === project.settings.height
      );
      setResIdx(idx >= 0 ? idx : 0);
    } else {
      const { width, height } = s.resolution;
      const idx = targetResList.findIndex((r) => r.width === width && r.height === height);
      setResIdx(idx >= 0 ? idx : 0);
    }
    const targetFpsList = s.format === 'gif' ? gifFpsOptions : mp4FpsOptions;
    if (s.fps.mode === 'match-source') {
      setFpsIdx(0);
    } else {
      const { num, den } = s.fps;
      const idx = targetFpsList.findIndex((f) => f.num === num && f.den === den);
      setFpsIdx(idx >= 0 ? idx : 0);
    }
    setQualityPreset(s.qualityPreset);
    setCustomBitrateMbps(clampExportBitrateMbps(s.customBitrateMbps));
    setAudioBitrateKbps(s.audioBitrateKbps);
    setBurnCaptions(s.burnCaptions);
    setFileName((n) => {
      const base = n.trim().replace(/\.(mp4|gif)$/i, '') || 'export';
      return `${base}.${s.format}`;
    });
    setSelectedPresetId(preset.id);
    setErrorMsg(null);
  };

  const persistUserPresets = async (next: ExportPreset[]) => {
    setUserPresets(next);
    const res = await window.electronAPI?.editorPresetsSaveAll?.(next);
    if (res && !res.ok) {
      setPresetWarning(res.error || 'Could not save export presets.');
    } else if (res?.warning) {
      setPresetWarning(res.warning);
    }
  };

  const handleConfirmPresetForm = async () => {
    try {
      if (presetFormMode === 'save') {
        const next = addUserPreset(userPresets, presetNameDraft, getCurrentPresetSettings());
        const created = next[next.length - 1];
        await persistUserPresets(next);
        setSelectedPresetId(created.id);
      } else if (presetFormMode === 'rename' && selectedPreset && !selectedPreset.builtin) {
        const next = renameUserPreset(userPresets, selectedPreset.id, presetNameDraft);
        await persistUserPresets(next);
      }
      setPresetFormMode('none');
      setPresetNameDraft('');
    } catch (err) {
      setPresetWarning(err instanceof Error ? err.message : String(err));
    }
  };

  const handleDeleteSelectedPreset = async () => {
    if (!selectedPreset || selectedPreset.builtin) return;
    try {
      const next = deleteUserPreset(userPresets, selectedPreset.id);
      await persistUserPresets(next);
      setSelectedPresetId('');
    } catch (err) {
      setPresetWarning(err instanceof Error ? err.message : String(err));
    }
  };

  const captionCueCount = getProjectCaptionCues(project).length;
  const videoBitrateMbps = resolveExportVideoBitrateMbps(qualityPreset, customBitrateMbps);

  const earliestVisual = useMemo(() => findEarliestVisualClip(project), [project]);

  useEffect(() => {
    onExportingChange?.(isExporting);
  }, [isExporting, onExportingChange]);

  // Fetch preview frame at the earliest visual clip's trim-in point (sourceInUs) via allowlisted IPC
  useEffect(() => {
    if (!earliestVisual) {
      setPreviewFrameUrl(null);
      return;
    }
    let cancelled = false;
    const api = window.electronAPI?.editorGetFrame;
    if (earliestVisual.media.kind === 'image') {
      window.electronAPI?.readImageFile?.(earliestVisual.media.filePath)
        .then((res: any) => {
          if (!cancelled && typeof res === 'string' && res.startsWith('data:')) {
            setPreviewFrameUrl(res);
          }
        })
        .catch(() => {});
      return () => { cancelled = true; };
    }
    if (!api) return;
    api({
      filePath: earliestVisual.media.filePath,
      sourceTimeUs: earliestVisual.sourceTimeUs,
      widthPx: 640,
      requestId: `export-preview-${earliestVisual.clip.id}`,
    })
      .then((res) => {
        if (!cancelled && res?.ok && res.dataUrl) {
          setPreviewFrameUrl(res.dataUrl);
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [earliestVisual]);

  const selectedRes = resolutions[resIdx] ?? resolutions[0];
  const selectedFps = fpsOptions[fpsIdx] ?? fpsOptions[0];
  const gifTooLong = isGif && totalDurationUs > GIF_MAX_DURATION_US;
  const gifLongWarning = isGif && !gifTooLong && totalDurationUs > GIF_WARN_DURATION_US;
  const gifDelayCs = isGif ? resolveGifDelayCentiseconds({ num: selectedFps.num, den: selectedFps.den }) : null;
  const gifIsExactFps = isGif && gifDelayCs !== null && (100 * selectedFps.den) % selectedFps.num === 0;
  const estimatedBytes = isGif
    ? estimateGifSizeBytes(totalDurationUs, selectedRes.width, selectedRes.height, { num: selectedFps.num, den: selectedFps.den })
    : estimateExportSizeBytes(totalDurationUs, videoBitrateMbps * 1000, audioBitrateKbps);
  const ext = isGif ? '.gif' : '.mp4';
  const cleanFileName = fileName.trim().toLowerCase().endsWith(ext)
    ? fileName.trim()
    : `${fileName.trim().replace(/\.(mp4|gif)$/i, '') || 'export'}${ext}`;
  const sep = folderPath.includes('\\') && !folderPath.includes('/') ? '\\' : '/';
  const outputPath = folderPath ? `${folderPath.replace(/[\\/]+$/, '')}${sep}${cleanFileName}` : '';

  const encoderChainTooltip =
    typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
      ? 'Encoder chain (macOS): VideoToolbox → OpenH264'
      : 'Encoder chain (LGPL v3): QSV → NVENC → AMF → MF → OpenH264';

  const handleFormatChange = (next: 'mp4' | 'gif') => {
    if (isExporting || next === format) return;
    setFormat(next);
    setResIdx(0);
    setFpsIdx(next === 'gif' ? 2 : 0);
    setErrorMsg(null);
    setDonePath(null);
    setFileName((prev) => {
      const base = prev.trim().replace(/\.(mp4|gif)$/i, '') || project.name.replace(/[^\w\- ]+/g, '_') || 'export';
      return `${base}.${next}`;
    });
  };

  useEffect(() => {
    window.electronAPI?.getVideosPath?.().then((p) => {
      if (p) setFolderPath(p);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!folderPath || !window.electronAPI?.editorCheckDiskSpace) return;
    window.electronAPI.editorCheckDiskSpace(folderPath, estimatedBytes).then((res) => {
      setFreeBytes(res.freeBytes);
      if (!res.ok) {
        setDiskWarning('Not enough free disk space for this export.');
      } else {
        setDiskWarning(res.warning ?? null);
      }
    }).catch(() => {});
  }, [folderPath, estimatedBytes]);

  useEffect(() => {
    if (!window.electronAPI?.onEditorExportProgress) return;
    const unsub = window.electronAPI.onEditorExportProgress((payload: any) => {
      if (typeof payload.percent === 'number') setProgressPct(payload.percent);
      if (payload.encoder) setActiveEncoder(payload.encoder);
      if (payload.speed) setSpeedText(payload.speed);
    });
    return () => { unsub?.(); };
  }, []);

  const handleBrowse = async () => {
    if (isExporting) return;
    const picked = await window.electronAPI?.editorSelectExportFolder?.();
    if (picked) setFolderPath(picked);
  };

  const handleExport = async () => {
    if (!window.electronAPI?.editorStartExport) {
      setErrorMsg('Export API is unavailable.');
      return;
    }
    if (!outputPath) {
      setErrorMsg('Please select a save folder.');
      return;
    }
    if (isSourceFilePath(project, outputPath)) {
      setErrorMsg('Output file cannot overwrite one of your source recordings.');
      return;
    }
    if (gifTooLong) {
      setErrorMsg('GIF export is limited to 2 minutes. Trim the timeline or switch to MP4.');
      return;
    }
    setErrorMsg(null);
    setDonePath(null);
    setProgressPct(0);
    setActiveEncoder(null);
    setSpeedText(null);
    setIsExporting(true);

    try {
      const res = await window.electronAPI.editorStartExport(project, {
        outputPath,
        format,
        width: selectedRes.width,
        height: selectedRes.height,
        fps: { num: selectedFps.num, den: selectedFps.den },
        videoBitrateKbps: videoBitrateMbps * 1000,
        audioBitrateKbps: isGif ? 0 : audioBitrateKbps,
        burnCaptions,
      });
      if (!res?.ok) {
        if (res?.canceled) {
          setErrorMsg('Export canceled. Your settings are unchanged.');
        } else {
          setErrorMsg(res?.error || 'Export failed.');
        }
      } else {
        setProgressPct(100);
        setDonePath(res.outputPath || outputPath);
        if (res.encoder) setActiveEncoder(res.encoder);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const handleCancelExport = async () => {
    if (!isExporting) {
      onClose();
      return;
    }
    await window.electronAPI?.editorCancelExport?.().catch(() => {});
  };

  const handleExportSubtitles = async (subFormat: 'srt' | 'vtt') => {
    if (isExporting || !window.electronAPI?.editorExportSubtitles) return;
    setErrorMsg(null);
    try {
      const base = cleanFileName.replace(/\.(mp4|gif)$/i, '') || 'captions';
      const res = await window.electronAPI.editorExportSubtitles(project, subFormat, `${base}.${subFormat}`);
      if (res && !res.ok && !res.canceled) {
        setErrorMsg(res.error || `Failed to save ${subFormat.toUpperCase()}.`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-2 sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Export"
        className="ed-export-modal w-[calc(100vw-16px)] sm:w-[calc(100vw-32px)] max-w-[920px] max-h-[calc(100vh-16px)] sm:max-h-[calc(100vh-32px)] flex flex-col rounded-[6px] shadow-2xl overflow-hidden"
      >
        {/* Title bar */}
        <div className="ed-exp-header px-4 h-10 shrink-0 border-b flex items-center justify-between">
          <h2 className="text-[13px] font-semibold">Export</h2>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label="Close export window"
            title={isExporting ? 'Cancel export before closing' : 'Close'}
            className="w-7 h-7 rounded-[3px] inline-flex items-center justify-center hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Two-column body with 1px divider between left (#15171B) and right (#1C1F25) */}
        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-[minmax(220px,340px)_1fr] lg:grid-cols-[minmax(300px,420px)_1fr]">
          {/* Left: Vertically centred preview + project name (left) & duration (right), no file name, no monospace */}
          <div className="ed-exp-left flex flex-col justify-center gap-3 p-4 lg:p-6 border-b sm:border-b-0 sm:border-r min-w-0">
            <div className="relative w-full aspect-video rounded-[2px] overflow-hidden border border-[#cfd3da] dark:border-[#2a2e37] bg-[#000000] flex items-center justify-center">
              {previewFrameUrl ? (
                <img
                  src={previewFrameUrl}
                  alt="Export preview"
                  className="w-full h-full object-contain select-none"
                />
              ) : (
                <div className="flex flex-col items-center gap-1.5 text-[#8b92a0]">
                  <Film className="w-6 h-6 opacity-60" />
                  <span className="text-[12px]">First frame of your video</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-3 min-w-0 text-[12px] text-[#5c6370] dark:text-[#a0a7b4]">
              <span className="truncate" title={project.name}>
                {project.name}
              </span>
              <span className="tabular-nums shrink-0">
                {formatTimeUs(totalDurationUs)}
              </span>
            </div>
          </div>

          {/* Right: Preset bar + 3 sections separated by 1px horizontal dividers */}
          <div className="ed-exp-right flex flex-col min-w-0">
            {/* Preset section (Stage 6B) */}
            <section className="px-4 py-3 lg:px-5 space-y-2 border-b ed-exp-divider">
              <div className="flex items-center justify-between gap-2">
                <h3 className="ed-exp-section-title">Preset</h3>
                <span className="text-[10.5px] text-[#5c6370] dark:text-[#9097a6]">
                  Does not change project aspect or framing
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <select
                  aria-label="Export preset"
                  disabled={isExporting}
                  value={selectedPresetId}
                  onChange={(e) => {
                    const id = e.target.value;
                    if (!id) {
                      setSelectedPresetId('');
                      return;
                    }
                    const found = allPresets.find((p) => p.id === id);
                    if (found) applyPreset(found);
                  }}
                  className="ed-exp-select flex-1 min-w-[150px]"
                >
                  <option value="">Custom settings</option>
                  <optgroup label="Built-in (read-only)">
                    {BUILT_IN_EXPORT_PRESETS.map((p) => {
                      const compat = checkPresetAspectCompatibility(p, project);
                      return (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={!compat.compatible}
                          title={compat.reason}
                        >
                          {p.name}{compat.compatible ? '' : ' (different aspect)'}
                        </option>
                      );
                    })}
                  </optgroup>
                  {userPresets.length > 0 && (
                    <optgroup label="Saved presets">
                      {userPresets.map((p) => {
                        const compat = checkPresetAspectCompatibility(p, project);
                        return (
                          <option
                            key={p.id}
                            value={p.id}
                            disabled={!compat.compatible}
                            title={compat.reason}
                          >
                            {p.name}{compat.compatible ? '' : ' (different aspect)'}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                </select>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => {
                    setPresetFormMode('save');
                    setPresetNameDraft('');
                  }}
                  className="ed-exp-btn"
                >
                  Save…
                </button>
                <button
                  type="button"
                  disabled={isExporting || !selectedPreset || selectedPreset.builtin}
                  title={!selectedPreset || selectedPreset.builtin ? 'Built-in presets are read-only' : 'Rename preset'}
                  onClick={() => {
                    if (!selectedPreset || selectedPreset.builtin) return;
                    setPresetFormMode('rename');
                    setPresetNameDraft(selectedPreset.name);
                  }}
                  className="ed-exp-btn"
                >
                  Rename
                </button>
                <button
                  type="button"
                  disabled={isExporting || !selectedPreset || selectedPreset.builtin}
                  title={!selectedPreset || selectedPreset.builtin ? 'Built-in presets are read-only' : 'Delete preset'}
                  onClick={handleDeleteSelectedPreset}
                  className="ed-exp-btn"
                >
                  Delete
                </button>
              </div>
              {presetFormMode !== 'none' && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <input
                    type="text"
                    autoFocus
                    placeholder={presetFormMode === 'save' ? 'New preset name…' : 'Updated preset name…'}
                    value={presetNameDraft}
                    onChange={(e) => setPresetNameDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleConfirmPresetForm();
                      else if (e.key === 'Escape') setPresetFormMode('none');
                    }}
                    className="ed-exp-input flex-1 min-w-0"
                  />
                  <button
                    type="button"
                    disabled={!presetNameDraft.trim()}
                    onClick={handleConfirmPresetForm}
                    className="ed-exp-btn"
                  >
                    {presetFormMode === 'save' ? 'Save' : 'Update'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPresetFormMode('none')}
                    className="ed-exp-btn"
                  >
                    Cancel
                  </button>
                </div>
              )}
              {presetWarning && (
                <div className="p-2 rounded-[3px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200 text-[11px] flex items-start justify-between gap-2">
                  <span className="break-words">{presetWarning}</span>
                  <button
                    type="button"
                    onClick={() => setPresetWarning(null)}
                    className="text-[10px] underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}
            </section>

            {/* Section 1: File */}
            <section className="p-4 lg:p-5 space-y-2.5 border-b ed-exp-divider">
              <h3 className="ed-exp-section-title">File</h3>
              <div className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2 items-center">
                <span className="ed-exp-label">Format</span>
                <div>
                  <div className="ed-exp-seg">
                    <button
                      type="button"
                      disabled={isExporting}
                      data-active={!isGif ? 'true' : undefined}
                      onClick={() => handleFormatChange('mp4')}
                      className="ed-exp-seg-item"
                    >
                      MP4
                    </button>
                    <button
                      type="button"
                      disabled={isExporting}
                      data-active={isGif ? 'true' : undefined}
                      onClick={() => handleFormatChange('gif')}
                      className="ed-exp-seg-item"
                    >
                      GIF
                    </button>
                  </div>
                </div>

                <label htmlFor="exp-name" className="ed-exp-label">Name</label>
                <input
                  id="exp-name"
                  type="text"
                  value={fileName}
                  disabled={isExporting}
                  title={fileName}
                  onChange={(e) => setFileName(e.target.value)}
                  className="ed-exp-input w-full min-w-0"
                />

                <label htmlFor="exp-folder" className="ed-exp-label">Folder</label>
                <div className="flex items-center gap-2 min-w-0">
                  <input
                    id="exp-folder"
                    type="text"
                    value={folderPath}
                    readOnly
                    disabled={isExporting}
                    title={folderPath}
                    className="ed-exp-input flex-1 min-w-0 truncate"
                  />
                  <button
                    type="button"
                    onClick={handleBrowse}
                    disabled={isExporting}
                    className="ed-exp-btn shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" /> Browse
                  </button>
                </div>
              </div>
            </section>

            {/* Section 2: Video and audio */}
            <section className="p-5 space-y-2.5 border-b ed-exp-divider">
              <h3 className="ed-exp-section-title">Video and audio</h3>
              <div className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2 items-center">
                {!isGif && (
                  <>
                    <label htmlFor="exp-quality" className="ed-exp-label">Quality</label>
                    <div className="flex items-center gap-2 min-w-0">
                      <select
                        id="exp-quality"
                        value={qualityPreset}
                        disabled={isExporting}
                        onChange={(e) => {
                          const next = e.target.value as ExportQualityPreset;
                          setQualityPreset(next);
                          if (next !== 'custom') {
                            setCustomBitrateMbps(resolveExportVideoBitrateMbps(next, customBitrateMbps));
                          }
                        }}
                        className="ed-exp-select flex-1 min-w-0"
                      >
                        {EXPORT_QUALITY_PRESETS.map((p) => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                      {qualityPreset === 'custom' && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            aria-label="Custom video bitrate (Mbps)"
                            min={1}
                            max={80}
                            value={customBitrateMbps}
                            disabled={isExporting}
                            onChange={(e) => setCustomBitrateMbps(clampExportBitrateMbps(Number(e.target.value)))}
                            className="ed-exp-input w-16 text-right tabular-nums"
                          />
                          <span className="text-[12px] text-[#5c6370] dark:text-[#9097a6]">Mbps</span>
                        </div>
                      )}
                    </div>
                  </>
                )}

                <label htmlFor="exp-res" className="ed-exp-label">Resolution</label>
                <select
                  id="exp-res"
                  value={resIdx}
                  disabled={isExporting}
                  onChange={(e) => setResIdx(Number(e.target.value))}
                  className="ed-exp-select w-full min-w-0"
                >
                  {resolutions.map((r, i) => (
                    <option key={r.label} value={i}>{r.label}</option>
                  ))}
                </select>

                <label htmlFor="exp-fps" className="ed-exp-label">Frame rate</label>
                <select
                  id="exp-fps"
                  value={fpsIdx}
                  disabled={isExporting}
                  onChange={(e) => setFpsIdx(Number(e.target.value))}
                  className="ed-exp-select w-full min-w-0"
                >
                  {fpsOptions.map((f, i) => (
                    <option key={f.label} value={i}>{f.label}</option>
                  ))}
                </select>

                {!isGif ? (
                  <>
                    <label htmlFor="exp-audio" className="ed-exp-label">Audio</label>
                    <select
                      id="exp-audio"
                      value={audioBitrateKbps}
                      disabled={isExporting}
                      onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                      className="ed-exp-select w-full min-w-0"
                    >
                      <option value={128}>128 kbps</option>
                      <option value={192}>192 kbps</option>
                      <option value={256}>256 kbps</option>
                    </select>
                  </>
                ) : (
                  <>
                    <span className="ed-exp-label">GIF info</span>
                    <div className="text-[11.5px] text-[#5c6370] dark:text-[#9097a6] leading-snug">
                      2-pass disk palette · No audio ·{' '}
                      {gifIsExactFps
                        ? `Exact ${gifDelayCs} cs frame delay.`
                        : `Alternating ${Math.floor((100 * selectedFps.den) / selectedFps.num)}–${Math.ceil((100 * selectedFps.den) / selectedFps.num)} cs delays keep duration exact.`}
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* Section 3: Captions on one row (no "Burn in" / "Sidecar" labels) */}
            <section className="p-5 space-y-3">
              <h3 className="ed-exp-section-title">Captions</h3>
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <label className="inline-flex items-center gap-2 text-[12.5px] cursor-pointer min-w-0">
                  <input
                    type="checkbox"
                    checked={burnCaptions}
                    disabled={isExporting || captionCueCount === 0}
                    onChange={(e) => setBurnCaptions(e.target.checked)}
                    className="accent-[#2563b8]"
                  />
                  <span className="truncate">
                    Burn into video{' '}
                    <span className="text-[#5c6370] dark:text-[#9097a6]">
                      ({captionCueCount} cue{captionCueCount === 1 ? '' : 's'})
                    </span>
                  </span>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleExportSubtitles('srt')}
                    disabled={isExporting || captionCueCount === 0}
                    className="ed-exp-btn"
                  >
                    Save SRT
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExportSubtitles('vtt')}
                    disabled={isExporting || captionCueCount === 0}
                    className="ed-exp-btn"
                  >
                    Save VTT
                  </button>
                </div>
              </div>
            </section>

            {/* Warnings, progress, success, error */}
            <div className="px-5 pb-4 space-y-2 empty:hidden">
              {gifTooLong && (
                <div className="p-2 rounded-[3px] bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-[12px] text-red-700 dark:text-red-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>GIF export is blocked above 2 minutes ({formatTimeUs(totalDurationUs)}). Trim the timeline or switch to MP4.</span>
                </div>
              )}

              {gifLongWarning && (
                <div className="p-2 rounded-[3px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[12px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>GIF is over 30 seconds ({formatTimeUs(totalDurationUs)}). Output file size may be large.</span>
                </div>
              )}

              {diskWarning && (
                <div className="p-2 rounded-[3px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[12px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{diskWarning}</span>
                </div>
              )}

              {errorMsg && (
                <div className="p-2 rounded-[3px] bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-[12px] text-red-700 dark:text-red-200 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span className="break-words min-w-0">{errorMsg}</span>
                </div>
              )}

              {donePath && (
                <div className="p-2 rounded-[3px] bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-[12px] text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span className="truncate min-w-0" title={donePath}>
                    Exported{activeEncoder ? ` (${activeEncoder})` : ''}: {donePath}
                  </span>
                </div>
              )}

              {isExporting && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[12px] text-[#5c6370] dark:text-[#9097a6]">
                    <span>
                      Exporting ({activeEncoder || 'starting...'}){speedText ? ` · ${speedText}` : ''}
                    </span>
                    <span className="font-mono font-semibold tabular-nums">{progressPct}%</span>
                  </div>
                  <div className="h-1.5 rounded-[3px] bg-[#d8dce3] dark:bg-[#2f333c] overflow-hidden">
                    <div
                      className="h-full bg-[#1f5aa6] transition-all duration-150"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Footer: normal muted UI font, no monospace */}
        <div className="ed-exp-footer px-5 h-12 shrink-0 border-t flex items-center justify-between gap-4">
          <div
            title={encoderChainTooltip}
            className="text-[12px] text-[#5c6370] dark:text-[#9097a6] min-w-0 truncate cursor-help tabular-nums"
          >
            About {formatBytes(estimatedBytes)}
            {freeBytes !== null ? ` · ${formatBytes(freeBytes)} free` : ' · Checking free space...'}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCancelExport}
              className="ed-exp-btn"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleExport}
              disabled={isExporting || project.clips.length === 0 || !folderPath || gifTooLong}
              className="ed-exp-btn"
            >
              Export
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
