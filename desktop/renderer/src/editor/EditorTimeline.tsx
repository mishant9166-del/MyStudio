import React, { useRef, useState } from 'react';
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
  formatTimeUs,
  getClipDurationUs,
  snapTimeUs,
  type MediaAsset,
  type TimelineClip,
  type TimelineTrack,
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
}) => {
  const [zoom, setZoom] = useState(1);
  const dragRef = useRef<DragState | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);

  const mediaMap = new Map(media.map((m) => [m.id, m]));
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
    <div className="h-[235px] shrink-0 bg-white dark:bg-[#1B1D21] border-t border-slate-200 dark:border-[#2A2D34] flex flex-col overflow-hidden">
      {/* Timeline Action Toolbar */}
      <div className="h-9 px-3 border-b border-slate-200 dark:border-[#2A2D34] flex items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            onClick={onSplitAtPlayhead}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
            title="Split selected clip at playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5" /> Split
          </button>
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
            title="Delete selected clip (Delete)"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
          <button
            onClick={onRippleDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
            title="Ripple Delete selected clip (Shift+Delete)"
          >
            <ListMinus className="w-3.5 h-3.5" /> Ripple Delete
          </button>
          <button
            onClick={onToggleSnap}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border cursor-pointer transition-colors ${
              snapEnabled
                ? 'bg-blue-50 border-blue-400 text-blue-700 dark:bg-cyan-950/50 dark:border-[#00C4CC] dark:text-[#00C4CC]'
                : 'border-slate-200 dark:border-[#2F333B] text-slate-500 hover:bg-slate-100 dark:hover:bg-[#252830]'
            }`}
            title="Toggle magnetic snapping"
          >
            <Magnet className="w-3.5 h-3.5" /> Snap
          </button>
          <div className="h-4 w-px bg-slate-200 dark:bg-[#2F333B] mx-1" />
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1 rounded border border-slate-200 dark:border-[#2F333B] hover:bg-slate-100 dark:hover:bg-[#252830] disabled:opacity-40 cursor-pointer"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#252830] text-slate-500 cursor-pointer"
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
            className="w-24 h-1 accent-blue-600 cursor-pointer"
          />
          <button
            onClick={() => setZoom((z) => Math.min(6, Number((z + 0.5).toFixed(1))))}
            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#252830] text-slate-500 cursor-pointer"
            title="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10px] font-mono text-slate-400 w-7 text-right">{zoom}x</span>
        </div>
      </div>

      {/* Track Labels + Scrollable Lanes */}
      <div className="flex-1 overflow-auto flex">
        <div className="w-[130px] shrink-0 border-r border-slate-200 dark:border-[#2A2D34] bg-slate-50 dark:bg-[#181A1E] sticky left-0 z-20">
          <div className="h-6 border-b border-slate-200 dark:border-[#2A2D34]" />
          {tracks.map((track) => (
            <div
              key={track.id}
              className="h-9 px-3 flex items-center border-b border-slate-100 dark:border-[#252830] text-[11px] font-medium text-slate-600 dark:text-slate-300 truncate"
            >
              {track.name}
            </div>
          ))}
        </div>

        <div
          ref={lanesRef}
          style={{ width: timelineWidthPx }}
          className="shrink-0 relative bg-slate-50/40 dark:bg-[#141518]"
        >
          {/* Clickable Time Ruler */}
          <div
            onClick={handleRulerClick}
            className="h-6 border-b border-slate-200 dark:border-[#2A2D34] relative cursor-pointer select-none"
            title="Click to seek"
          >
            {ticks.map((t) => (
              <span
                key={t}
                style={{ left: usToPx(t) }}
                className="absolute top-1 text-[9.5px] font-mono text-slate-400 pl-1 border-l border-slate-300 dark:border-[#2F333B] h-4"
              >
                {formatTimeUs(t).replace(/\.\d+$/, '')}
              </span>
            ))}
          </div>

          {/* Playhead vertical line */}
          <div
            style={{ left: usToPx(playheadUs) }}
            className="absolute top-0 bottom-0 w-[2px] bg-blue-600 dark:bg-[#00C4CC] z-10 pointer-events-none"
          >
            <div className="w-2.5 h-2.5 -ml-[4px] bg-blue-600 dark:bg-[#00C4CC] rounded-b-sm" />
          </div>

          {tracks.map((track) => {
            const trackClips = clips.filter((c) => c.trackId === track.id);
            return (
              <div
                key={track.id}
                className="h-9 relative border-b border-slate-100 dark:border-[#252830]"
              >
                {trackClips.map((clip) => {
                  const asset = mediaMap.get(clip.mediaId);
                  const meta = mediaMeta[clip.mediaId];
                  const leftPx = usToPx(clip.timelineStartUs);
                  const widthPx = Math.max(24, usToPx(getClipDurationUs(clip)));
                  const isSelected = selectedClipId === clip.id;
                  const isAudio = track.kind === 'audio';
                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => startDrag(e, clip, 'move')}
                      style={{ left: leftPx, width: widthPx }}
                      className={`absolute top-1 bottom-1 rounded-md border flex items-center overflow-hidden select-none cursor-grab active:cursor-grabbing ${
                        isAudio
                          ? 'bg-sky-100 border-sky-300 text-sky-900 dark:bg-sky-950/60 dark:border-sky-700 dark:text-sky-200'
                          : 'bg-indigo-100 border-indigo-300 text-indigo-900 dark:bg-indigo-950/60 dark:border-indigo-700 dark:text-indigo-200'
                      } ${isSelected ? 'ring-2 ring-blue-500 dark:ring-[#00C4CC] z-[5]' : ''}`}
                      title={`${asset?.name || 'Clip'} (drag to move, drag edges to trim)`}
                    >
                      {/* Left Trim Handle */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-left')}
                        className="w-1.5 h-full shrink-0 bg-blue-500/0 hover:bg-blue-500/60 cursor-ew-resize"
                        title="Drag to trim start"
                      />
                      <div className="flex-1 flex items-center gap-1.5 px-1 min-w-0">
                        {!isAudio && meta?.thumbnailDataUrl && (
                          <img
                            src={meta.thumbnailDataUrl}
                            alt=""
                            className="h-5 w-8 object-cover rounded-sm shrink-0 pointer-events-none"
                          />
                        )}
                        <span className="text-[10.5px] font-semibold truncate pointer-events-none">
                          {asset?.name || 'Clip'}
                        </span>
                      </div>
                      {/* Right Trim Handle */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-right')}
                        className="w-1.5 h-full shrink-0 bg-blue-500/0 hover:bg-blue-500/60 cursor-ew-resize"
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
