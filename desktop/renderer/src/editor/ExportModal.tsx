import React, { useEffect, useState } from 'react';
import { X, FolderOpen, Download, AlertCircle, CheckCircle2 } from 'lucide-react';
import {
  estimateExportSizeBytes,
  estimateGifSizeBytes,
  formatFpsLabel,
  formatTimeUs,
  getProjectCaptionCues,
  GIF_MAX_DURATION_US,
  GIF_WARN_DURATION_US,
  isSourceFilePath,
  resolveExportSourceFps,
  resolveGifDelayCentiseconds,
  type EditorProject,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  totalDurationUs: number;
  onClose: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export const ExportModal: React.FC<Props> = ({ project, totalDurationUs, onClose }) => {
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
  const [videoBitrateMbps, setVideoBitrateMbps] = useState(8);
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
  const captionCueCount = getProjectCaptionCues(project).length;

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

  const handleFormatChange = (next: 'mp4' | 'gif') => {
    if (next === format) return;
    setFormat(next);
    setResIdx(0);
    setFpsIdx(next === 'gif' ? 2 : 0); // Default 15 fps for GIF, Match Source for MP4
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
    setIsExporting(true);

    try {
      const res = await window.electronAPI.editorStartExport(project, {
        outputPath,
        width: selectedRes.width,
        height: selectedRes.height,
        fps: { num: selectedFps.num, den: selectedFps.den },
        videoBitrateKbps: videoBitrateMbps * 1000,
        audioBitrateKbps,
        format,
        burnCaptions,
      });
      if (res.canceled) {
        setErrorMsg(null);
      } else if (!res.ok) {
        setErrorMsg(res.error || 'Export failed.');
      } else {
        setDonePath(res.outputPath || outputPath);
        setProgressPct(100);
        if (res.encoder) setActiveEncoder(res.encoder);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setIsExporting(false);
    }
  };

  const handleCancel = async () => {
    await window.electronAPI?.editorCancelExport?.();
    setIsExporting(false);
    setProgressPct(0);
  };

  const handleExportSubtitles = async (format: 'srt' | 'vtt') => {
    if (!window.electronAPI?.editorExportSubtitles) {
      setErrorMsg('Subtitle export API is unavailable.');
      return;
    }
    setErrorMsg(null);
    const base = fileName.replace(/\.mp4$/i, '').trim() || project.name;
    const res = await window.electronAPI.editorExportSubtitles(project, format, base);
    if (res.canceled) return;
    if (!res.ok) {
      setErrorMsg(res.error || `Failed to export ${format.toUpperCase()}.`);
    } else if (res.outputPath) {
      setDonePath(res.outputPath);
      setActiveEncoder(`${format.toUpperCase()} (${res.cueCount ?? 0} cues)`);
    }
  };

  return (
    <div className="fixed inset-0 z-[9998] bg-slate-950/60 backdrop-blur-[2px] flex items-center justify-center p-4">
      <div className="w-[640px] max-w-[95vw] rounded-2xl bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-2xl overflow-hidden text-slate-800 dark:text-slate-100">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-[#2A2D34]">
          <div className="flex items-center gap-2">
            <Download className="w-4 h-4 text-[#2F7CF6]" />
            <h2 className="text-[14.5px] font-bold">
              {isGif ? 'Export Animated GIF' : 'Export Video (MP4 · H.264)'}
            </h2>
          </div>
          <button
            onClick={isExporting ? undefined : onClose}
            disabled={isExporting}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 grid grid-cols-2 gap-4 text-[12px]">
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Format</label>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34]">
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleFormatChange('mp4')}
                  className={`py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                    !isGif
                      ? 'bg-[#2F7CF6] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-[#9B9EA6] dark:hover:text-[#E6E7EA]'
                  }`}
                >
                  MP4 (Video)
                </button>
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleFormatChange('gif')}
                  className={`py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 ${
                    isGif
                      ? 'bg-[#2F7CF6] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-900 dark:text-[#9B9EA6] dark:hover:text-[#E6E7EA]'
                  }`}
                >
                  GIF (Animated)
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Output Filename</label>
              <input
                type="text"
                value={fileName}
                disabled={isExporting}
                onChange={(e) => setFileName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Save Location</label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={folderPath}
                  readOnly
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518] font-mono text-[10.5px]"
                />
                <button
                  onClick={handleBrowse}
                  disabled={isExporting}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] cursor-pointer disabled:opacity-40"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> Browse
                </button>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] space-y-1.5 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">Duration</span>
                <span className="font-mono font-semibold">{formatTimeUs(totalDurationUs)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Estimated Size</span>
                <span className="font-mono font-semibold">~{formatBytes(estimatedBytes)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Free Disk Space</span>
                <span className="font-mono font-semibold">
                  {freeBytes !== null ? formatBytes(freeBytes) : 'Checking...'}
                </span>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Resolution</label>
              <select
                value={resIdx}
                disabled={isExporting}
                onChange={(e) => setResIdx(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518]"
              >
                {resolutions.map((r, i) => (
                  <option key={r.label} value={i}>{r.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-500 mb-1">Frame Rate</label>
              <select
                value={fpsIdx}
                disabled={isExporting}
                onChange={(e) => setFpsIdx(Number(e.target.value))}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518]"
              >
                {fpsOptions.map((f, i) => (
                  <option key={f.label} value={i}>{f.label}</option>
                ))}
              </select>
            </div>

            {isGif ? (
              <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] text-[10.5px] text-slate-600 dark:text-slate-300 space-y-1">
                <p className="font-semibold text-slate-700 dark:text-slate-200">2-pass disk palette · No audio</p>
                <p>
                  {gifIsExactFps
                    ? `Exact ${gifDelayCs} cs (10 ms) frame delay.`
                    : `Alternating ${Math.floor((100 * selectedFps.den) / selectedFps.num)}–${Math.ceil((100 * selectedFps.den) / selectedFps.num)} cs (10 ms) delays keep total duration exact.`}
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Video (Mbps)</label>
                    <input
                      type="number"
                      min={1}
                      max={80}
                      value={videoBitrateMbps}
                      disabled={isExporting}
                      onChange={(e) => setVideoBitrateMbps(Math.max(1, Math.min(80, Number(e.target.value) || 8)))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">Audio (kbps)</label>
                    <select
                      value={audioBitrateKbps}
                      disabled={isExporting}
                      onChange={(e) => setAudioBitrateKbps(Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518]"
                    >
                      <option value={128}>128 kbps</option>
                      <option value={192}>192 kbps</option>
                      <option value={256}>256 kbps</option>
                    </select>
                  </div>
                </div>

                <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-[10.5px] text-emerald-700 dark:text-emerald-300">
                  {typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent)
                    ? 'Encoder chain (macOS): VideoToolbox → OpenH264'
                    : 'Encoder chain (LGPL v3): QSV → NVENC → AMF → MF → OpenH264'}
                </div>
              </>
            )}

            <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] space-y-2">
              <label className="flex items-center gap-2 text-[11px] font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={burnCaptions}
                  disabled={isExporting || captionCueCount === 0}
                  onChange={(e) => setBurnCaptions(e.target.checked)}
                  className="rounded border-slate-300 accent-blue-600"
                />
                <span>
                  Burn captions into video{' '}
                  <span className="font-normal text-slate-500">
                    ({captionCueCount} cue{captionCueCount === 1 ? '' : 's'})
                  </span>
                </span>
              </label>
              <div className="flex gap-1.5">
                <button
                  onClick={() => handleExportSubtitles('srt')}
                  disabled={isExporting || captionCueCount === 0}
                  className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 text-[10.5px] font-semibold cursor-pointer"
                >
                  Export SRT
                </button>
                <button
                  onClick={() => handleExportSubtitles('vtt')}
                  disabled={isExporting || captionCueCount === 0}
                  className="flex-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 text-[10.5px] font-semibold cursor-pointer"
                >
                  Export VTT
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Status / Errors / Progress */}
        <div className="px-5 space-y-2 pb-3">
          {gifTooLong && (
            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>GIF export is blocked above 2 minutes ({formatTimeUs(totalDurationUs)}). Trim the timeline or export as MP4.</span>
            </div>
          )}

          {gifLongWarning && (
            <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>GIF is over 30 seconds ({formatTimeUs(totalDurationUs)}). Output file size may be large.</span>
            </div>
          )}

          {diskWarning && (
            <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{diskWarning}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="break-words">{errorMsg}</span>
            </div>
          )}

          {donePath && (
            <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-[11px] text-emerald-700 dark:text-emerald-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span className="truncate">Exported with {activeEncoder}: {donePath}</span>
            </div>
          )}

          {isExporting && (
            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-slate-500">
                <span>Exporting ({activeEncoder || 'starting...'}){speedText ? ` · ${speedText}` : ''}</span>
                <span className="font-mono font-semibold">{progressPct}%</span>
              </div>
              <div className="h-2 rounded-full bg-slate-200 dark:bg-[#2A2D34] overflow-hidden">
                <div
                  className="h-full bg-[#2F7CF6] transition-all duration-150"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-[#2A2D34] flex justify-end gap-2 bg-slate-50 dark:bg-[#181A1E]">
          {isExporting ? (
            <button
              onClick={handleCancel}
              className="px-4 py-1.5 rounded-lg border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 text-[12px] font-semibold cursor-pointer"
            >
              Cancel Export
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                className="px-4 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] text-[12px] font-medium cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={handleExport}
                disabled={project.clips.length === 0 || !folderPath || gifTooLong}
                className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[12px] font-semibold cursor-pointer"
              >
                Export Now
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
