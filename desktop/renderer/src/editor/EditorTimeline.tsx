import React, { useEffect, useRef, useState } from 'react';
import {
  Scissors,
  Trash2,
  ListMinus,
  Magnet,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  computeTrackAndMasterLevels,
  computeVisibleWaveformBars,
  formatSpeedLabel,
  formatTimeUs,
  getClipDurationUs,
  getClipSpeedBp,
  getTrackVolumeBp,
  isTrackAudible,
  snapTimeUs,
  type DetectedSilenceRegion,
  type MediaAsset,
  type TextOverlayItem,
  type TimelineClip,
  type TimelineTrack,
  type TimelineTransition,
} from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';

interface Props {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  mediaMeta: Record<string, MediaUiMeta>;
  selectedClipId: string | null;
  playheadUs: number;
  totalDurationUs: number;
  snapEnabled: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onSelectClip: (clipId: string, mediaId: string) => void;
  onSeek: (timeUs: number) => void;
  onSplitAtPlayhead: () => void;
  onDeleteClip: () => void;
  onRippleDeleteClip: () => void;
  onToggleSnap: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  onMoveClip: (clipId: string, newStartUs: number) => void;
  onTrimClip: (clipId: string, newSourceInUs: number, newSourceOutUs: number, newStartUs?: number) => void;
  onToggleTrackMute?: (trackId: string, muted: boolean) => void;
  onToggleTrackSolo?: (trackId: string, solo: boolean) => void;
  onToggleTrackNr?: (trackId: string, noiseReduction: boolean) => void;
  onTrackVolumeChange?: (trackId: string, volumeBp: number) => void;
  nrStatusText?: Record<string, string>;
  silenceRegions?: DetectedSilenceRegion[];
  textOverlays?: TextOverlayItem[];
  transitions?: TimelineTransition[];
  onSelectOverlay?: (id: string) => void;
}

type DragState = {
  clipId: string;
  mode: 'move' | 'trim-left' | 'trim-right';
  startX: number;
  origStartUs: number;
  origInUs: number;
  origOutUs: number;
  maxDurationUs: number;
};

const BASE_PX_PER_SEC = 18;
const SNAP_THRESHOLD_US = 250_000; // 250 ms snap radius

interface ClipWaveformProps {
  peaks: readonly number[];
  mediaDurationUs: number;
  clip: TimelineClip;
  clipLeftPx: number;
  clipWidthPx: number;
  viewportLeftPx: number;
  viewportWidthPx: number;
  color: string;
}

/**
 * Draws ONLY the visible horizontal slice of a clip's waveform onto a tiny positioned canvas.
 * Stays smooth even for 30-minute clips at 6x zoom and many clips on screen.
 */
const ClipWaveformCanvas: React.FC<ClipWaveformProps> = React.memo(({
  peaks,
  mediaDurationUs,
  clip,
  clipLeftPx,
  clipWidthPx,
  viewportLeftPx,
  viewportWidthPx,
  color,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overscan = 120;
  const visStartPx = Math.max(0, Math.floor(viewportLeftPx - overscan - clipLeftPx));
  const visEndPx = Math.min(clipWidthPx, Math.ceil(viewportLeftPx + viewportWidthPx + overscan - clipLeftPx));
  const drawWidth = Math.max(0, visEndPx - visStartPx);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || drawWidth <= 0) return;
    const height = 26;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.round(drawWidth * dpr));
    canvas.height = Math.round(height * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, drawWidth, height);

    const bars = computeVisibleWaveformBars({
      peaks,
      mediaDurationUs,
      clip,
      clipWidthPx,
      visibleStartPx: visStartPx,
      visibleEndPx: visEndPx,
      barStridePx: 3,
    });
    ctx.fillStyle = color;
    const midY = height / 2;
    for (const bar of bars) {
      const h = Math.max(1.5, bar.amp * (height - 4));
      ctx.fillRect(bar.x - visStartPx, midY - h / 2, 2, h);
    }
  }, [peaks, mediaDurationUs, clip, clipWidthPx, visStartPx, visEndPx, drawWidth, color]);

  if (drawWidth <= 0) return null;
  return (
    <canvas
      ref={canvasRef}
      style={{ left: visStartPx, width: drawWidth, height: 26 }}
      className="pointer-events-none absolute top-1/2 -translate-y-1/2 opacity-55"
    />
  );
});

export const EditorTimeline: React.FC<Props> = ({
  tracks,
  clips,
  media,
  mediaMeta,
  selectedClipId,
  playheadUs,
  totalDurationUs,
  snapEnabled,
  canUndo,
  canRedo,
  onSelectClip,
  onSeek,
  onSplitAtPlayhead,
  onDeleteClip,
  onRippleDeleteClip,
  onToggleSnap,
  onUndo,
  onRedo,
  onGestureStart,
  onGestureEnd,
  onMoveClip,
  onTrimClip,
  onToggleTrackMute,
  onToggleTrackSolo,
  onToggleTrackNr,
  onTrackVolumeChange,
  nrStatusText,
  silenceRegions = [],
  textOverlays = [],
  transitions = [],
  onSelectOverlay,
}) => {
  const [zoom, setZoom] = useState(1);
  const [viewport, setViewport] = useState<{ left: number; width: number }>({ left: 0, width: 1400 });
  const dragRef = useRef<DragState | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateViewport = () => {
      setViewport({
        left: Math.max(0, el.scrollLeft - 192),
        width: el.clientWidth + 192,
      });
    };
    updateViewport();
    const ro = new ResizeObserver(updateViewport);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const mediaMap = new Map(media.map((m) => [m.id, m]));
  const mediaDurations = new Map(media.map((m) => [m.id, m.durationUs]));
  const mediaPeaks: Record<string, readonly number[] | undefined> = {};
  for (const m of media) {
    mediaPeaks[m.id] = mediaMeta[m.id]?.waveformPeaks;
  }
  const levels = computeTrackAndMasterLevels(tracks, clips, mediaDurations, mediaPeaks, playheadUs);
  const pxPerSec = BASE_PX_PER_SEC * zoom;
  const displayDurationUs = Math.max(60_000_000, totalDurationUs + 15_000_000);
  const timelineWidthPx = Math.max(900, Math.round((displayDurationUs / 1_000_000) * pxPerSec));

  const usToPx = (us: number) => Math.round((us / 1_000_000) * pxPerSec);
  const pxToUs = (px: number) => Math.max(0, Math.round((px / pxPerSec) * 1_000_000));

  const getSnapCandidates = (excludeClipId?: string): number[] => {
    const edges = [0, playheadUs];
    for (const c of clips) {
      if (c.id === excludeClipId) continue;
      edges.push(c.timelineStartUs, c.timelineStartUs + getClipDurationUs(c));
    }
    return edges;
  };

  const applySnap = (us: number, excludeClipId?: string) => {
    if (!snapEnabled) return us;
    return snapTimeUs(Math.max(0, us), getSnapCandidates(excludeClipId), SNAP_THRESHOLD_US).timeUs;
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    onSeek(applySnap(pxToUs(x)));
  };

  const startDrag = (
    e: React.MouseEvent,
    clip: TimelineClip,
    mode: DragState['mode']
  ) => {
    e.stopPropagation();
    const asset = mediaMap.get(clip.mediaId);
    onSelectClip(clip.id, clip.mediaId);
    onGestureStart();
    dragRef.current = {
      clipId: clip.id,
      mode,
      startX: e.clientX,
      origStartUs: clip.timelineStartUs,
      origInUs: clip.sourceInUs,
      origOutUs: clip.sourceOutUs,
      maxDurationUs: asset && asset.kind !== 'image' ? asset.durationUs : 3_600_000_000,
    };

    const handleMove = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const deltaUs = Math.round(((ev.clientX - d.startX) / pxPerSec) * 1_000_000);
      if (d.mode === 'move') {
        const nextStart = applySnap(Math.max(0, d.origStartUs + deltaUs), d.clipId);
        onMoveClip(d.clipId, nextStart);
      } else if (d.mode === 'trim-left') {
        const maxDelta = d.origOutUs - d.origInUs - 50_000;
        const clampedDelta = Math.max(-d.origInUs, Math.min(maxDelta, deltaUs));
        const nextIn = d.origInUs + clampedDelta;
        const nextStart = Math.max(0, d.origStartUs + clampedDelta);
        onTrimClip(d.clipId, nextIn, d.origOutUs, nextStart);
      } else {
        const minOut = d.origInUs + 50_000;
        const nextOut = Math.max(minOut, Math.min(d.maxDurationUs, d.origOutUs + deltaUs));
        onTrimClip(d.clipId, d.origInUs, nextOut);
      }
    };

    const handleUp = () => {
      dragRef.current = null;
      onGestureEnd();
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
  };

  const tickStepSec = zoom >= 3 ? 5 : zoom >= 1.5 ? 10 : 15;
  const ticks: number[] = [];
  for (let s = 0; s * 1_000_000 <= displayDurationUs; s += tickStepSec) {
    ticks.push(s * 1_000_000);
  }

  return (
    <div className="h-[208px] xl:h-[234px] shrink-0 bg-white rounded-[12px] border border-[#E2E6EC] flex flex-col overflow-hidden text-[#1F2937]">
      {/* Timeline Action Toolbar */}
      <div className="px-2.5 py-1.5 border-b border-[#EEF0F4] flex items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" /> Redo
          </button>
          <button
            onClick={onSplitAtPlayhead}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Split selected clip at playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5" /> Split
          </button>
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Delete selected clip (Delete)"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
          <button
            onClick={onRippleDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Ripple Delete selected clip (Shift+Delete)"
          >
            <ListMinus className="w-3.5 h-3.5" /> Ripple delete
          </button>
          <button
            onClick={onToggleSnap}
            className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-[8px] cursor-pointer transition-colors whitespace-nowrap font-medium ${
              snapEnabled
                ? 'bg-[#EAF1FD] text-[#1D5FE0]'
                : 'bg-[#F3F5F8] text-[#4B5563] hover:bg-[#E7EBF2]'
            }`}
            title="Toggle magnetic snapping"
          >
            <Magnet className="w-3.5 h-3.5" /> {snapEnabled ? 'Snap on' : 'Snap off'}
          </button>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))}
            className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] cursor-pointer"
            title="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={0.5}
            max={6}
            step={0.5}
            value={zoom}
            onChange={(e) => setZoom(Number(e.target.value))}
            className="w-20 editor-light-slider"
          />
          <button
            onClick={() => setZoom((z) => Math.min(6, Number((z + 0.5).toFixed(1))))}
            className="w-8 h-8 inline-flex items-center justify-center rounded-[8px] bg-[#F3F5F8] hover:bg-[#E7EBF2] text-[#374151] cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10.5px] font-mono text-[#6B7280] w-6 text-right">{zoom}x</span>
          <div
            className="flex items-center gap-1.5 pl-2 ml-1 border-l border-[#E2E6EC]"
            title={`Master level: ${levels.masterLevelPct}%${levels.clipping ? ' (CLIPPING)' : ''}`}
          >
            <span className="text-[9.5px] font-semibold text-[#6B7280]">MST</span>
            <div className="w-12 xl:w-14 h-1.5 rounded-full bg-[#E5E9F0] overflow-hidden">
              <div
                className={`h-full transition-all duration-75 ${
                  levels.clipping
                    ? 'bg-red-500'
                    : levels.masterLevelPct > 80
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.min(100, Math.round(levels.masterLevelPct / 2))}%` }}
              />
            </div>
            <span
              className={`text-[9.5px] font-mono tabular-nums w-7 text-right ${
                levels.clipping ? 'text-red-600 font-bold' : 'text-[#6B7280]'
              }`}
            >
              {levels.masterLevelPct}%
            </span>
          </div>
        </div>
      </div>

      {/* Track Labels + Scrollable Lanes */}
      <div
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          setViewport({
            left: Math.max(0, el.scrollLeft - 192),
            width: el.clientWidth + 192,
          });
        }}
        className="flex-1 overflow-auto flex"
      >
        <div className="w-[172px] xl:w-[192px] shrink-0 border-r border-[#EEF0F4] bg-white sticky left-0 z-20">
          <div className="h-5 border-b border-[#EEF0F4]" />
          {tracks.map((track) => {
            const audible = isTrackAudible(tracks, track);
            const volBp = getTrackVolumeBp(track);
            const levelPct = levels.trackLevelsPct[track.id] ?? 0;
            // Scale 0..200% across full meter width so boosts above 100% are clearly visible.
            const meterPct = Math.min(100, Math.round(levelPct / 2));
            const isOver = levelPct > 100;
            const nrHint = nrStatusText?.[track.id];
            return (
              <div
                key={track.id}
                className="h-9 px-2.5 flex flex-col justify-center border-b border-[#F1F3F6] gap-0"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10.5px] font-semibold text-[#1F2937] truncate" title={track.name}>
                    {track.name}
                  </span>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onToggleTrackMute && (
                      <button
                        onClick={() => onToggleTrackMute(track.id, !track.muted)}
                        title="Mute track"
                        className={`w-4 h-4 rounded text-[8.5px] font-bold leading-none cursor-pointer ${
                          track.muted
                            ? 'bg-red-500 text-white'
                            : 'bg-[#F3F5F8] text-[#6B7280] hover:bg-[#E7EBF2]'
                        }`}
                      >
                        M
                      </button>
                    )}
                    {onToggleTrackSolo && (
                      <button
                        onClick={() => onToggleTrackSolo(track.id, !track.solo)}
                        title="Solo track (includes video track audio)"
                        className={`w-4 h-4 rounded text-[8.5px] font-bold leading-none cursor-pointer ${
                          track.solo
                            ? 'bg-amber-500 text-white'
                            : 'bg-[#F3F5F8] text-[#6B7280] hover:bg-[#E7EBF2]'
                        }`}
                      >
                        S
                      </button>
                    )}
                    {onToggleTrackNr && (
                      <button
                        onClick={() => onToggleTrackNr(track.id, !track.noiseReduction)}
                        title={nrHint || 'Noise reduction (highpass=f=80, afftdn=nf=-25)'}
                        className={`px-1 h-4 rounded text-[8px] font-bold leading-none cursor-pointer ${
                          track.noiseReduction
                            ? 'bg-[#1D5FE0] text-white'
                            : 'bg-[#F3F5F8] text-[#6B7280] hover:bg-[#E7EBF2]'
                        }`}
                      >
                        NR
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  {onTrackVolumeChange && (
                    <input
                      type="range"
                      min={0}
                      max={20000}
                      step={200}
                      value={volBp}
                      onChange={(e) => onTrackVolumeChange(track.id, Math.trunc(Number(e.target.value)))}
                      title={`Volume: ${Math.round(volBp / 100)}%`}
                      className="w-16 editor-light-slider"
                    />
                  )}
                  <div
                    className="flex-1 h-[3px] rounded-full bg-[#E5E9F0] overflow-hidden"
                    title={`Track level: ${levelPct}%${isOver ? ' (>100%)' : ''}`}
                  >
                    <div
                      className={`h-full transition-all duration-75 ${
                        !audible ? 'bg-[#CBD5E1]' : isOver ? 'bg-red-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${meterPct}%` }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div
          ref={lanesRef}
          style={{ width: timelineWidthPx }}
          className="shrink-0 relative bg-[#F8F9FB]"
        >
          {/* Clickable Time Ruler */}
          <div
            onClick={handleRulerClick}
            className="h-5 border-b border-[#EEF0F4] relative cursor-pointer select-none bg-white"
            title="Click to seek"
          >
            {ticks.map((t) => (
              <span
                key={t}
                style={{ left: usToPx(t) }}
                className="absolute top-0.5 text-[9px] font-mono text-[#6B7280] pl-1 border-l border-[#D8DDE6] h-4"
              >
                {formatTimeUs(t).replace(/\.\d+$/, '')}
              </span>
            ))}
          </div>

          {/* Detected silence overlays (Batch 10) */}
          {silenceRegions.map((r) => (
            <div
              key={r.id}
              onClick={() => onSeek(r.startUs)}
              title={`${r.remove ? 'Remove' : 'Keep'} silence (${(r.durationUs / 1_000_000).toFixed(2)}s)${r.hasSpeechConflict ? ` — Speech on ${r.conflictTrackNames.join(', ')}` : ''}`}
              style={{
                left: usToPx(r.startUs),
                width: Math.max(2, usToPx(r.durationUs)),
              }}
              className={`absolute top-6 bottom-0 z-10 pointer-events-none border-x ${
                r.remove
                  ? 'bg-red-500/20 border-red-500/60'
                  : 'bg-amber-400/15 border-amber-500/50 border-dashed'
              }`}
            />
          ))}

          {/* Text & Titles overlay markers (Batch 12) */}
          {textOverlays.map((ov) => (
            <button
              key={ov.id}
              onClick={() => {
                onSelectOverlay?.(ov.id);
                onSeek(ov.timelineStartUs);
              }}
              title={`Title: ${ov.text}`}
              style={{
                left: usToPx(ov.timelineStartUs),
                width: Math.max(18, usToPx(ov.durationUs)),
              }}
              className="absolute top-6 h-4 z-20 rounded bg-[#E8DCF9] hover:bg-[#DECFF6] border border-[#D2BDF0] text-[#5B21B6] text-[8.5px] font-semibold px-1.5 truncate text-left cursor-pointer"
            >
              {ov.text}
            </button>
          ))}

          {/* Transition badges at V1 cuts (Batch 12) */}
          {transitions.map((tr) => {
            const toClip = clips.find((c) => c.id === tr.toClipId);
            if (!toClip) return null;
            return (
              <button
                key={tr.id}
                onClick={() => onSeek(toClip.timelineStartUs)}
                title={`${tr.type} (${Math.round(tr.durationUs / 1000)}ms)`}
                style={{ left: Math.max(0, usToPx(toClip.timelineStartUs) - 14) }}
                className="absolute top-10 z-20 px-1 h-4 rounded bg-[#1D5FE0] text-white text-[8px] font-bold shadow cursor-pointer"
              >
                ⋈
              </button>
            );
          })}

          {/* Playhead vertical line */}
          <div
            style={{ left: usToPx(playheadUs) }}
            className="absolute top-0 bottom-0 w-[1.5px] bg-[#1D5FE0] z-10 pointer-events-none"
          >
            <div className="w-2.5 h-2 -ml-[4.25px] bg-[#1D5FE0] rounded-b-[2px]" />
          </div>

          {tracks.map((track) => {
            const trackClips = clips.filter((c) => c.trackId === track.id);
            return (
              <div
                key={track.id}
                className="h-9 relative border-b border-[#EEF0F4]"
              >
                {trackClips.map((clip) => {
                  const asset = mediaMap.get(clip.mediaId);
                  const meta = mediaMeta[clip.mediaId];
                  const leftPx = usToPx(clip.timelineStartUs);
                  const widthPx = Math.max(24, usToPx(getClipDurationUs(clip)));
                  const isSelected = selectedClipId === clip.id;
                  const isAudio = track.kind === 'audio';
                  const clipTone =
                    track.id === 'track-v2'
                      ? 'bg-[#ECE2FA] border-[#D5C1F2] text-[#4C1D95]'
                      : track.id === 'track-a1'
                      ? 'bg-[#D9F0E3] border-[#B3DEC6] text-[#14532D]'
                      : track.id === 'track-a2' || track.kind === 'audio'
                      ? 'bg-[#F9E8C8] border-[#EBD09B] text-[#78350F]'
                      : 'bg-[#DCE8FC] border-[#BDD2F8] text-[#1E3A5F]';
                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => startDrag(e, clip, 'move')}
                      style={{ left: leftPx, width: widthPx }}
                      className={`absolute top-1 bottom-1 rounded-[6px] border flex items-center overflow-hidden select-none cursor-grab active:cursor-grabbing ${clipTone} ${isSelected ? 'ring-2 ring-[#1D5FE0] z-[5]' : ''}`}
                      title={`${asset?.name || 'Clip'} (drag to move, drag edges to trim)`}
                    >
                      {/* Display-only visible audio waveform behind labels/badges */}
                      {(() => {
                        const peaks = meta?.waveformPeaks;
                        const hasSound =
                          asset && (asset.kind === 'audio' || (asset.kind === 'video' && asset.hasAudio !== false));
                        if (!hasSound || !peaks || peaks.length === 0 || !asset.durationUs) return null;
                        const waveColor =
                          track.id === 'track-v2'
                            ? '#7C3AED'
                            : track.id === 'track-a1'
                            ? '#15803D'
                            : track.id === 'track-a2' || track.kind === 'audio'
                            ? '#B45309'
                            : '#1D5FE0';
                        return (
                          <ClipWaveformCanvas
                            peaks={peaks}
                            mediaDurationUs={asset.durationUs}
                            clip={clip}
                            clipLeftPx={leftPx}
                            clipWidthPx={widthPx}
                            viewportLeftPx={viewport.left}
                            viewportWidthPx={viewport.width}
                            color={waveColor}
                          />
                        );
                      })()}
                      {/* Left Trim Handle */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-left')}
                        className="relative z-[2] w-1.5 h-full shrink-0 bg-blue-500/0 hover:bg-blue-500/60 cursor-ew-resize"
                        title="Drag to trim start"
                      />
                      <div className="relative z-[2] flex-1 flex items-center gap-1.5 px-1 min-w-0">
                        {!isAudio && meta?.thumbnailDataUrl && (
                          <img
                            src={meta.thumbnailDataUrl}
                            alt=""
                            className="h-5 w-8 object-cover rounded-sm shrink-0 pointer-events-none"
                          />
                        )}
                        <span className="text-[10.5px] font-semibold truncate pointer-events-none px-1 rounded-[3px] bg-white/70">
                          {asset?.name || 'Clip'}
                        </span>
                        {getClipSpeedBp(clip) !== 10000 && (
                          <span
                            className="px-1 py-0.2 rounded bg-amber-100/95 text-amber-900 border border-amber-300/70 text-[8px] font-bold shrink-0 pointer-events-none"
                            title={`Speed: ${formatSpeedLabel(getClipSpeedBp(clip))}`}
                          >
                            {formatSpeedLabel(getClipSpeedBp(clip))}
                          </span>
                        )}
                        {clip.effect && clip.effect.strengthBp > 0 && (
                          <span
                            className="px-1 py-0.2 rounded bg-white/90 text-[#1D5FE0] border border-[#1D5FE0]/30 text-[8px] font-bold uppercase shrink-0 pointer-events-none"
                            title={`Effect: ${clip.effect.id} (${Math.round(clip.effect.strengthBp / 100)}%)`}
                          >
                            FX
                          </span>
                        )}
                      </div>
                      {/* Right Trim Handle */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-right')}
                        className="relative z-[2] w-1.5 h-full shrink-0 bg-blue-500/0 hover:bg-blue-500/60 cursor-ew-resize"
                        title="Drag to trim end"
                      />
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
