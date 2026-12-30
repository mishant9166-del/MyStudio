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
  Plus,
  X,
  Rows3,
} from 'lucide-react';
import {
  clampTrackHeightPx,
  computeFilmstripPlan,
  computeFilmstripTileWidthPx,
  computeTrackAndMasterLevels,
  computeVisibleWaveformBars,
  computeWaveformHeightPx,
  findTrackIndexAtY,
  formatSpeedLabel,
  formatTimeUs,
  getClipDurationUs,
  getClipSpeedBp,
  getTrackAudioRole,
  getTrackHeightPx,
  getTrackVolumeBp,
  isProtectedDefaultTrack,
  isTrackAudible,
  parseSavedTimelineHeight,
  parseSavedTrackHeights,
  resolveRenderedTimelineHeightPx,
  snapTimeUs,
  TIMELINE_HEIGHT_STORAGE_KEY,
  TIMELINE_THUMB_HEIGHT_PX,
  TRACK_HEIGHTS_STORAGE_KEY,
  type AddTrackKind,
  type DetectedSilenceRegion,
  type MediaAsset,
  type TextOverlayItem,
  type TimelineClip,
  type TimelineTrack,
  type TimelineTransition,
  type TrackHeightsMap,
} from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';
import {
  failedThumbMedia,
  requestTimelineFrame,
  subscribeThumbFailureReset,
  timelineThumbCache,
} from './thumbnailClient';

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
  onMoveClip: (clipId: string, newStartUs: number, newTrackId?: string) => void;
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
  activeTrackId?: string;
  onSelectTrack?: (trackId: string) => void;
  onAddTrack?: (kind: AddTrackKind) => void;
  onRenameTrack?: (trackId: string, name: string) => void;
  onRemoveTrack?: (trackId: string) => void;
  recordingTargetTrackId?: string | null;
  thumbsPaused?: boolean;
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
  heightPx?: number;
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
  heightPx = 26,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overscan = 120;
  const visStartPx = Math.max(0, Math.floor(viewportLeftPx - overscan - clipLeftPx));
  const visEndPx = Math.min(clipWidthPx, Math.ceil(viewportLeftPx + viewportWidthPx + overscan - clipLeftPx));
  const drawWidth = Math.max(0, visEndPx - visStartPx);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || drawWidth <= 0) return;
    const height = Math.max(16, Math.round(heightPx));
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
  }, [peaks, mediaDurationUs, clip, clipWidthPx, visStartPx, visEndPx, drawWidth, color, heightPx]);

  if (drawWidth <= 0) return null;
  return (
    <canvas
      ref={canvasRef}
      style={{ left: visStartPx, width: drawWidth, height: Math.max(16, Math.round(heightPx)) }}
      className="pointer-events-none absolute top-1/2 -translate-y-1/2 opacity-55"
    />
  );
});

interface ClipFilmstripProps {
  clip: TimelineClip;
  asset: MediaAsset;
  clipLeftPx: number;
  clipWidthPx: number;
  viewportLeftPx: number;
  viewportWidthPx: number;
  pxPerSec: number;
  thumbsPaused: boolean;
  fallbackThumbUrl?: string | null;
  trackHeightPx?: number;
}

/**
 * Display-only visible filmstrip tiles for video/image clips.
 * - Uses memory-only LRU cache (no disk cache).
 * - Debounces extraction (150ms) so zooming, scrolling, or trimming never restarts on every pixel.
 * - Keeps already-loaded frames visible until new ones arrive.
 * - Shows a static placeholder on failed/missing media with no repeated retries.
 */
const ClipFilmstrip: React.FC<ClipFilmstripProps> = React.memo(({
  clip,
  asset,
  clipLeftPx,
  clipWidthPx,
  viewportLeftPx,
  viewportWidthPx,
  pxPerSec,
  thumbsPaused,
  fallbackThumbUrl,
  trackHeightPx = 36,
}) => {
  const isImage = asset.kind === 'image';
  const [frames, setFrames] = useState<Record<string, string>>(() => ({}));
  const [isFailed, setIsFailed] = useState<boolean>(() => failedThumbMedia.isFailed(asset.id));
  const [resetTick, setResetTick] = useState(0);

  // Recover immediately when a missing/denied file is relinked or re-probed (no restart needed)
  useEffect(() => {
    return subscribeThumbFailureReset(() => {
      setIsFailed(failedThumbMedia.isFailed(asset.id));
      setResetTick((t) => t + 1);
    });
  }, [asset.id]);

  const tileWidthPx = computeFilmstripTileWidthPx(trackHeightPx);
  const slots = React.useMemo(() => {
    if (isImage) return [];
    return computeFilmstripPlan({
      clip,
      mediaDurationUs: asset.durationUs,
      clipWidthPx,
      clipLeftPx,
      viewportLeftPx,
      viewportWidthPx,
      pxPerSec,
      tileWidthPx,
    });
  }, [
    isImage,
    clip.id,
    clip.mediaId,
    clip.sourceInUs,
    clip.sourceOutUs,
    clip.speedBp,
    asset.durationUs,
    clipWidthPx,
    clipLeftPx,
    viewportLeftPx,
    viewportWidthPx,
    pxPerSec,
    tileWidthPx,
  ]);

  useEffect(() => {
    if (isImage) return;
    if (failedThumbMedia.isFailed(asset.id)) {
      setIsFailed(true);
      return;
    }
    setIsFailed(false);

    // Populate immediately from memory LRU cache for any slots already cached
    const immediate: Record<string, string> = {};
    const missing: typeof slots = [];
    for (const s of slots) {
      const hit = timelineThumbCache.get(s.cacheKey);
      if (hit) {
        immediate[s.cacheKey] = hit;
      } else {
        missing.push(s);
      }
    }
    if (Object.keys(immediate).length > 0) {
      setFrames((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const [k, v] of Object.entries(immediate)) {
          if (next[k] !== v) {
            next[k] = v;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }

    if (thumbsPaused || missing.length === 0) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      for (const slot of missing) {
        requestTimelineFrame({
          mediaId: asset.id,
          filePath: asset.filePath,
          cacheKey: slot.cacheKey,
          sourceTimeUs: slot.sourceTimeUs,
          heightPx: trackHeightPx > 64 ? 112 : TIMELINE_THUMB_HEIGHT_PX,
          requestIdPrefix: `tl-${clip.id}`,
        }).then((url) => {
          if (cancelled) return;
          if (url) {
            setFrames((prev) => (prev[slot.cacheKey] === url ? prev : { ...prev, [slot.cacheKey]: url }));
          } else if (failedThumbMedia.isFailed(asset.id)) {
            setIsFailed(true);
          }
        });
      }
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [isImage, asset.id, asset.filePath, clip.id, slots, thumbsPaused, resetTick, trackHeightPx]);

  if (isImage) {
    if (!fallbackThumbUrl) return null;
    return (
      <div
        className="pointer-events-none absolute inset-0 z-0 opacity-75"
        style={{
          backgroundImage: `url(${fallbackThumbUrl})`,
          backgroundRepeat: 'repeat-x',
          backgroundSize: 'auto 100%',
        }}
      />
    );
  }

  if (isFailed) {
    const reason = failedThumbMedia.getReason(asset.id) || 'Preview unavailable';
    return (
      <div
        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center bg-[var(--ed-bg-subtle)] text-[var(--ed-text-muted)] px-2"
        title={reason}
      >
        <span className="text-[9.5px] font-medium truncate">Preview unavailable</span>
      </div>
    );
  }

  return (
    <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden bg-[var(--ed-bg-subtle)]">
      {slots.map((slot) => {
        const src = frames[slot.cacheKey] || timelineThumbCache.get(slot.cacheKey) || fallbackThumbUrl;
        if (!src) return null;
        return (
          <img
            key={`${slot.slotX}`}
            src={src}
            alt=""
            draggable={false}
            style={{
              left: slot.slotX,
              width: slot.slotWidth,
              height: '100%',
            }}
            className="absolute top-0 object-cover select-none pointer-events-none"
          />
        );
      })}
    </div>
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
  activeTrackId,
  onSelectTrack,
  onAddTrack,
  onRenameTrack,
  onRemoveTrack,
  recordingTargetTrackId = null,
  thumbsPaused = false,
}) => {
  const [zoom, setZoom] = useState(1);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [addMenuPos, setAddMenuPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const [editingTrackId, setEditingTrackId] = useState<string | null>(null);
  const [editingTrackName, setEditingTrackName] = useState('');
  // Adjustable per-track height (off by default; turning off keeps chosen heights, only locks them)
  const [trackHeightEditMode, setTrackHeightEditMode] = useState(false);
  const [trackHeights, setTrackHeights] = useState<TrackHeightsMap>(() => {
    try {
      return parseSavedTrackHeights(window.localStorage.getItem(TRACK_HEIGHTS_STORAGE_KEY));
    } catch {
      return {};
    }
  });
  const trackResizeDragRef = useRef<{
    trackId: string;
    pointerId: number;
    startY: number;
    startHeight: number;
    lastHeight: number;
  } | null>(null);

  const persistTrackHeights = (next: TrackHeightsMap) => {
    try {
      if (Object.keys(next).length === 0) {
        window.localStorage.removeItem(TRACK_HEIGHTS_STORAGE_KEY);
      } else {
        window.localStorage.setItem(TRACK_HEIGHTS_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // Ignore storage errors
    }
  };

  const resetAllTrackHeights = () => {
    setTrackHeights({});
    persistTrackHeights({});
  };

  const handleTrackHeightPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    trackId: string
  ) => {
    if (!trackHeightEditMode) return;
    e.preventDefault();
    e.stopPropagation();
    const startHeight = getTrackHeightPx(trackHeights, trackId);
    trackResizeDragRef.current = {
      trackId,
      pointerId: e.pointerId,
      startY: e.clientY,
      startHeight,
      lastHeight: startHeight,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
  };

  const handleTrackHeightPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = trackResizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.preventDefault();
    e.stopPropagation();
    const nextH = clampTrackHeightPx(drag.startHeight + (e.clientY - drag.startY));
    drag.lastHeight = nextH;
    setTrackHeights((prev) => (prev[drag.trackId] === nextH ? prev : { ...prev, [drag.trackId]: nextH }));
  };

  const finishTrackHeightDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = trackResizeDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    trackResizeDragRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    setTrackHeights((prev) => {
      const next = { ...prev, [drag.trackId]: drag.lastHeight };
      persistTrackHeights(next);
      return next;
    });
  };
  const [viewport, setViewport] = useState<{ left: number; width: number }>({ left: 0, width: 1400 });
  const [lanesViewportWidthPx, setLanesViewportWidthPx] = useState<number>(900);
  const [winHeight, setWinHeight] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerHeight : 768
  );
  const [savedHeightPx, setSavedHeightPx] = useState<number | null>(() => {
    try {
      return parseSavedTimelineHeight(window.localStorage.getItem(TIMELINE_HEIGHT_STORAGE_KEY));
    } catch {
      return null;
    }
  });
  const [dragHeightPx, setDragHeightPx] = useState<number | null>(null);
  const dragResizeRef = useRef<{ startY: number; startHeight: number; lastHeight: number } | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const lanesRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Track window height changes WITHOUT overwriting the user's saved timeline height (U1 #2)
  useEffect(() => {
    const onResize = () => setWinHeight(window.innerHeight);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const timelineHeightPx = resolveRenderedTimelineHeightPx(
    winHeight,
    dragHeightPx !== null ? dragHeightPx : savedHeightPx
  );

  const startTimelineResize = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const startHeight = timelineHeightPx;
    dragResizeRef.current = { startY: e.clientY, startHeight, lastHeight: startHeight };
    setDragHeightPx(startHeight);

    const onMove = (ev: MouseEvent) => {
      const state = dragResizeRef.current;
      if (!state) return;
      const deltaY = state.startY - ev.clientY;
      const clamped = resolveRenderedTimelineHeightPx(window.innerHeight, state.startHeight + deltaY);
      state.lastHeight = clamped;
      setDragHeightPx(clamped);
    };

    const finishDrag = () => {
      const state = dragResizeRef.current;
      dragResizeRef.current = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', finishDrag);
      window.removeEventListener('blur', finishDrag);
      document.removeEventListener('mouseleave', finishDrag);
      if (state) {
        const finalH = state.lastHeight;
        setSavedHeightPx(finalH);
        try {
          window.localStorage.setItem(TIMELINE_HEIGHT_STORAGE_KEY, String(finalH));
        } catch {
          // Ignore storage errors
        }
      }
      setDragHeightPx(null);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', finishDrag);
    window.addEventListener('blur', finishDrag);
    document.addEventListener('mouseleave', finishDrag);
  };

  const resetTimelineHeight = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSavedHeightPx(null);
    setDragHeightPx(null);
    try {
      window.localStorage.removeItem(TIMELINE_HEIGHT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const updateViewport = () => {
      const headerWidthPx = window.innerWidth >= 1280 ? 192 : 172;
      setViewport({
        left: Math.max(0, el.scrollLeft - headerWidthPx),
        width: el.clientWidth + headerWidthPx,
      });
      setLanesViewportWidthPx(Math.max(0, el.clientWidth - headerWidthPx));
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
  const contentWidthPx = Math.max(0, Math.round((displayDurationUs / 1_000_000) * pxPerSec));
  const timelineWidthPx = Math.max(lanesViewportWidthPx, contentWidthPx);
  const rulerDurationUs = Math.max(
    displayDurationUs,
    Math.ceil((timelineWidthPx / pxPerSec) * 1_000_000)
  );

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
    const rawUs = applySnap(pxToUs(x));
    onSeek(Math.min(Math.max(0, totalDurationUs), rawUs));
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
        // Cross-track drag between tracks of the SAME kind + auto-scroll when dragging near edges
        let targetTrackId: string | undefined;
        const scroller = scrollRef.current;
        if (scroller) {
          const sRect = scroller.getBoundingClientRect();
          const edgePx = 28;
          if (ev.clientY < sRect.top + edgePx + 20) {
            scroller.scrollTop = Math.max(0, scroller.scrollTop - 10);
          } else if (ev.clientY > sRect.bottom - edgePx) {
            scroller.scrollTop += 10;
          }
          const lanesEl = lanesRef.current;
          if (lanesEl) {
            const lRect = lanesEl.getBoundingClientRect();
            const relY = ev.clientY - lRect.top - 20; // subtract 20px ruler
            const trackIdx = findTrackIndexAtY(relY, tracks, trackHeights);
            if (trackIdx >= 0 && trackIdx < tracks.length) {
              const cand = tracks[trackIdx];
              const origClip = clips.find((c) => c.id === d.clipId);
              const origTrack = origClip ? tracks.find((t) => t.id === origClip.trackId) : null;
              if (origTrack && cand.kind === origTrack.kind) {
                targetTrackId = cand.id;
              }
            }
          }
        }
        onMoveClip(d.clipId, nextStart, targetTrackId);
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
  for (let s = 0; s * 1_000_000 <= rulerDurationUs; s += tickStepSec) {
    ticks.push(s * 1_000_000);
  }

  return (
    <div
      style={{ height: timelineHeightPx }}
      className="shrink-0 bg-[var(--ed-bg-panel)] flex flex-col overflow-hidden text-[var(--ed-text)]"
    >
      {/* Drag handle on timeline top edge (double-click resets to default ~36%) */}
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize timeline height"
        title="Drag to resize timeline (double-click to reset)"
        data-dragging={dragHeightPx !== null ? 'true' : undefined}
        onMouseDown={startTimelineResize}
        onDoubleClick={resetTimelineHeight}
        className="ed-tl-resize-handle"
      />
      {/* Timeline Action Toolbar */}
      <div className="px-2.5 py-1.5 border-b border-[var(--ed-border)] flex items-center justify-between gap-2 text-[11px] shrink-0 overflow-x-auto">
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-[4px] bg-transparent hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text-secondary)] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Undo (Ctrl+Z)"
          >
            <Undo2 className="w-3.5 h-3.5" /> Undo
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-[4px] bg-transparent hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text-secondary)] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Redo (Ctrl+Y)"
          >
            <Redo2 className="w-3.5 h-3.5" /> Redo
          </button>
          <span className="w-px h-4 bg-[var(--ed-border)] mx-0.5 shrink-0" />
          <button
            onClick={onSplitAtPlayhead}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-[4px] bg-transparent hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text-secondary)] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Split selected clip at playhead (S)"
          >
            <Scissors className="w-3.5 h-3.5" /> Split
          </button>
          <button
            onClick={onDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-[4px] bg-transparent hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text-secondary)] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Delete selected clip (Delete)"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
          <button
            onClick={onRippleDeleteClip}
            disabled={!selectedClipId}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-[4px] bg-transparent hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text-secondary)] disabled:opacity-35 cursor-pointer whitespace-nowrap font-medium"
            title="Ripple Delete selected clip (Shift+Delete)"
          >
            <ListMinus className="w-3.5 h-3.5" /> Ripple delete
          </button>
          <button
            onClick={onToggleSnap}
            className={`inline-flex items-center gap-1 px-2.5 h-7 rounded-[4px] cursor-pointer transition-colors whitespace-nowrap font-medium ${
              snapEnabled
                ? 'bg-[var(--ed-accent-soft)] text-[var(--ed-accent-text)]'
                : 'bg-transparent text-[var(--ed-text-secondary)] hover:bg-[var(--ed-bg-subtle)]'
            }`}
            title="Toggle magnetic snapping"
          >
            <Magnet className="w-3.5 h-3.5" /> {snapEnabled ? 'Snap on' : 'Snap off'}
          </button>
          {onAddTrack && (
            <div className="relative ml-1 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  if (addMenuOpen) {
                    setAddMenuOpen(false);
                    return;
                  }
                  const rect = e.currentTarget.getBoundingClientRect();
                  const menuW = 160;
                  const menuH = 104;
                  const left = Math.max(8, Math.min(window.innerWidth - menuW - 8, rect.left));
                  const top =
                    rect.bottom + 4 + menuH > window.innerHeight
                      ? Math.max(8, rect.top - menuH - 4)
                      : rect.bottom + 4;
                  setAddMenuPos({ top, left });
                  setAddMenuOpen(true);
                }}
                className="ed-btn !h-7 !px-2 !text-[11px] gap-1"
                title="Add a new track (Video overlay, Voiceover, or Music)"
              >
                <Plus className="w-3 h-3" /> Add track
              </button>
              {addMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-50"
                    onClick={() => setAddMenuOpen(false)}
                  />
                  <div
                    style={{ top: addMenuPos.top, left: addMenuPos.left }}
                    className="fixed z-[60] w-40 rounded-[6px] border border-[var(--ed-border)] bg-[var(--ed-bg-panel)] shadow-lg py-1 text-[12px]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onAddTrack('overlay');
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text)] cursor-pointer"
                    >
                      Video overlay
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onAddTrack('voice');
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text)] cursor-pointer"
                    >
                      Voiceover
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAddMenuOpen(false);
                        onAddTrack('music');
                      }}
                      className="w-full px-3 py-1.5 text-left hover:bg-[var(--ed-bg-subtle)] text-[var(--ed-text)] cursor-pointer"
                    >
                      Music
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
          <button
            type="button"
            aria-pressed={trackHeightEditMode}
            onClick={() => setTrackHeightEditMode((m) => !m)}
            title={
              trackHeightEditMode
                ? 'Lock track heights (keeps chosen heights)'
                : 'Adjust track heights (drag bottom edge of a track header)'
            }
            className={`ed-btn !h-7 !px-2 !text-[11px] gap-1 shrink-0 ${
              trackHeightEditMode
                ? '!bg-[var(--ed-accent-soft)] !border-[var(--ed-accent)] !text-[var(--ed-accent-text)]'
                : ''
            }`}
          >
            <Rows3 className="w-3 h-3 shrink-0" />
            <span className="hidden xl:inline">Track height</span>
          </button>
          {trackHeightEditMode && Object.keys(trackHeights).length > 0 && (
            <button
              type="button"
              onClick={resetAllTrackHeights}
              title="Reset all track heights to default"
              className="ed-btn !h-7 !px-2 !text-[11px] shrink-0"
            >
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.5).toFixed(1))))}
            className="ed-btn !w-8 !px-0"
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
            className="ed-btn !w-8 !px-0"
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
          <div className="h-5 border-b border-[#EEF0F4] sticky top-0 z-30 bg-white" />
          {tracks.map((track) => {
            const audible = isTrackAudible(tracks, track);
            const volBp = getTrackVolumeBp(track);
            const levelPct = levels.trackLevelsPct[track.id] ?? 0;
            // Scale 0..200% across full meter width so boosts above 100% are clearly visible.
            const meterPct = Math.min(100, Math.round(levelPct / 2));
            const isOver = levelPct > 100;
            const nrHint = nrStatusText?.[track.id];
            const audioRole = getTrackAudioRole(track);
            const isActiveTrack = activeTrackId === track.id;
            const canRemove = !isProtectedDefaultTrack(track.id) && Boolean(onRemoveTrack);
            const removeBlocked = Boolean(recordingTargetTrackId && recordingTargetTrackId === track.id);
            const clipCount = clips.filter((c) => c.trackId === track.id).length;
            const rowHeightPx = getTrackHeightPx(trackHeights, track.id);
            return (
              <div
                key={track.id}
                onClick={() => onSelectTrack?.(track.id)}
                style={{ height: rowHeightPx }}
                className={`px-2.5 flex flex-col justify-start pt-1.5 border-b border-[#F1F3F6] gap-1 group relative ${
                  isActiveTrack ? 'border-l-2 border-l-[#1F5AA6]' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  {editingTrackId === track.id ? (
                    <input
                      autoFocus
                      type="text"
                      value={editingTrackName}
                      onChange={(e) => setEditingTrackName(e.target.value)}
                      onBlur={() => {
                        const trimmed = editingTrackName.trim();
                        if (trimmed && trimmed !== track.name) onRenameTrack?.(track.id, trimmed);
                        setEditingTrackId(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          const trimmed = editingTrackName.trim();
                          if (trimmed && trimmed !== track.name) onRenameTrack?.(track.id, trimmed);
                          setEditingTrackId(null);
                        } else if (e.key === 'Escape') {
                          setEditingTrackId(null);
                        }
                      }}
                      className="text-[10.5px] font-semibold px-1 py-0 h-4 rounded border border-[#1F5AA6] bg-white text-[#1F2937] w-20 min-w-0"
                    />
                  ) : (
                    <span
                      onDoubleClick={() => {
                        if (!onRenameTrack) return;
                        setEditingTrackId(track.id);
                        setEditingTrackName(track.name);
                      }}
                      className="text-[10.5px] font-semibold text-[#1F2937] truncate cursor-pointer flex items-center gap-1 min-w-0"
                      title={`${track.name}${audioRole ? ` (${audioRole === 'voice' ? 'Voiceover' : 'Music'})` : ''} — double-click to rename`}
                    >
                      <span className="truncate">{track.name}</span>
                      {audioRole && (
                        <span
                          className="text-[7.5px] font-bold px-0.5 rounded bg-[var(--ed-bg-subtle)] text-[var(--ed-text-muted)] shrink-0"
                          title={audioRole === 'voice' ? 'Voiceover track' : 'Music track'}
                        >
                          {audioRole === 'voice' ? 'V' : 'M'}
                        </span>
                      )}
                    </span>
                  )}
                  <div className="flex items-center gap-0.5 shrink-0">
                    {onToggleTrackMute && (
                      <button
                        type="button"
                        onClick={() => onToggleTrackMute(track.id, !track.muted)}
                        title={track.muted ? 'Unmute track' : 'Mute track'}
                        aria-pressed={Boolean(track.muted)}
                        data-active={track.muted ? 'mute' : undefined}
                        className="ed-toggle"
                      >
                        M
                      </button>
                    )}
                    {onToggleTrackSolo && (
                      <button
                        type="button"
                        onClick={() => onToggleTrackSolo(track.id, !track.solo)}
                        title={track.solo ? 'Unsolo track' : 'Solo track (includes video track audio)'}
                        aria-pressed={Boolean(track.solo)}
                        data-active={track.solo ? 'solo' : undefined}
                        className="ed-toggle"
                      >
                        S
                      </button>
                    )}
                    {onToggleTrackNr && (
                      <button
                        type="button"
                        onClick={() => onToggleTrackNr(track.id, !track.noiseReduction)}
                        title={nrHint || 'Noise reduction (highpass=f=80, afftdn=nf=-25)'}
                        aria-pressed={Boolean(track.noiseReduction)}
                        data-active={track.noiseReduction ? 'nr' : undefined}
                        className="ed-toggle"
                      >
                        NR
                      </button>
                    )}
                    {canRemove && (
                      <button
                        type="button"
                        disabled={removeBlocked}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (removeBlocked) return;
                          if (clipCount > 0) {
                            const ok = window.confirm(
                              `Remove "${track.name}" and its ${clipCount} clip${clipCount === 1 ? '' : 's'}? (Undoable with Ctrl+Z)`
                            );
                            if (!ok) return;
                          }
                          onRemoveTrack?.(track.id);
                        }}
                        title={
                          removeBlocked
                            ? 'Cannot remove the active recording track'
                            : `Remove track "${track.name}"`
                        }
                        className="w-4 h-5 inline-flex items-center justify-center rounded text-[var(--ed-text-muted)] hover:text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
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
                {trackHeightEditMode && (
                  <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={`Resize ${track.name} height`}
                    title={`Drag to resize "${track.name}" height`}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={(e) => e.stopPropagation()}
                    onPointerDown={(e) => handleTrackHeightPointerDown(e, track.id)}
                    onPointerMove={handleTrackHeightPointerMove}
                    onPointerUp={finishTrackHeightDrag}
                    onPointerCancel={finishTrackHeightDrag}
                    onLostPointerCapture={finishTrackHeightDrag}
                    className="absolute inset-x-0 bottom-0 h-2 cursor-row-resize z-30 flex items-end justify-center hover:bg-[#1F5AA6]/20"
                  >
                    <span className="w-8 h-[2px] rounded-full bg-[#1F5AA6]/70 mb-0.5 pointer-events-none" />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div
          ref={lanesRef}
          style={{ minWidth: timelineWidthPx }}
          className="flex-1 relative bg-[#F8F9FB]"
        >
          {/* Clickable Time Ruler (pinned while scrolling vertically) */}
          <div
            onClick={handleRulerClick}
            className="h-5 border-b border-[#EEF0F4] sticky top-0 z-30 cursor-pointer select-none bg-white overflow-hidden"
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
                className="absolute top-10 z-20 px-1 h-4 rounded-[4px] bg-[var(--ed-accent)] text-white text-[8px] font-bold shadow cursor-pointer"
              >
                ⋈
              </button>
            );
          })}

          {/* Playhead vertical line (#D9412E) */}
          <div
            style={{ left: usToPx(playheadUs) }}
            className="editor-playhead-line absolute top-0 bottom-0 w-[1.5px] bg-[#D9412E] z-10 pointer-events-none"
          >
            <div className="editor-playhead-cap w-2.5 h-2 -ml-[4.25px] bg-[#D9412E] rounded-b-[2px]" />
          </div>

          {tracks.map((track) => {
            const trackClips = clips.filter((c) => c.trackId === track.id);
            const rowHeightPx = getTrackHeightPx(trackHeights, track.id);
            const waveHeightPx = computeWaveformHeightPx(rowHeightPx);
            return (
              <div
                key={track.id}
                style={{ height: rowHeightPx }}
                className="relative border-b border-[#EEF0F4]"
              >
                {trackClips.map((clip) => {
                  const asset = mediaMap.get(clip.mediaId);
                  const meta = mediaMeta[clip.mediaId];
                  const leftPx = usToPx(clip.timelineStartUs);
                  const widthPx = Math.max(24, usToPx(getClipDurationUs(clip)));
                  const isSelected = selectedClipId === clip.id;
                  const isAudio = track.kind === 'audio';
                  const audioRole = getTrackAudioRole(track);
                  const clipDurLabel = formatTimeUs(getClipDurationUs(clip));
                  const clipTone = isAudio
                    ? audioRole === 'music'
                      ? 'bg-[#F8ECDA] border-[#E4CAA0] text-[#78350F]'
                      : 'bg-[#DFF1E6] border-[#B6DBC4] text-[#14532D]'
                    : track.id === 'track-v2'
                    ? 'bg-[#ECE2FA] border-[#C9B3EC] text-[#4C1D95]'
                    : 'bg-[#E2ECFB] border-[#B5CCF2] text-[#1E3A5F]';
                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => startDrag(e, clip, 'move')}
                      // Visual-only 1px seam between adjacent split clips (does not alter timing, snapping, or trim)
                      style={{ left: leftPx + 0.5, width: Math.max(8, widthPx - 1) }}
                      className={`absolute top-1 bottom-1 rounded-[6px] border flex items-center overflow-hidden select-none cursor-grab active:cursor-grabbing ${clipTone} ${isSelected ? 'ring-2 ring-[#1F5AA6] z-[5]' : ''}`}
                      title={`${asset?.name || 'Clip'} · ${clipDurLabel}`}
                    >
                      {/* Display-only visible filmstrip thumbnails (Stage R2, memory-only LRU) */}
                      {!isAudio && asset && (asset.kind === 'video' || asset.kind === 'image') && (
                        <ClipFilmstrip
                          clip={clip}
                          asset={asset}
                          clipLeftPx={leftPx}
                          clipWidthPx={widthPx}
                          viewportLeftPx={viewport.left}
                          viewportWidthPx={viewport.width}
                          pxPerSec={pxPerSec}
                          thumbsPaused={thumbsPaused}
                          fallbackThumbUrl={meta?.thumbnailDataUrl}
                          trackHeightPx={rowHeightPx}
                        />
                      )}
                      {/* Display-only visible audio waveform filling clip height */}
                      {(() => {
                        const peaks = meta?.waveformPeaks;
                        const hasSound =
                          asset && (asset.kind === 'audio' || (asset.kind === 'video' && asset.hasAudio !== false));
                        if (!hasSound || !peaks || peaks.length === 0 || !asset.durationUs) return null;
                        // On video clips keep waveform subtle; on audio clips use crisp soft voice/music colors
                        const waveColor = isAudio
                          ? audioRole === 'music'
                            ? '#B45309'
                            : '#15803D'
                          : '#1F5AA6';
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
                            heightPx={isAudio ? waveHeightPx : Math.min(20, waveHeightPx)}
                          />
                        );
                      })()}
                      {/* Left Trim Handle (subtly visible on both ends) */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-left')}
                        className="relative z-[3] w-1.5 h-full shrink-0 bg-white/35 hover:bg-[#1F5AA6]/80 border-r border-black/10 cursor-ew-resize transition-colors"
                        title="Drag to trim start"
                      />
                      {/* Audio clips show short name in a small top-left corner label; video/image show NO name over frames */}
                      {isAudio && (
                        <span className="absolute top-0.5 left-2 z-[2] max-w-[75%] text-[9.5px] font-semibold truncate pointer-events-none px-1 rounded-[3px] bg-white/75 text-current">
                          {asset?.name || 'Audio'}
                        </span>
                      )}
                      {/* Compact top-right corner badges (only when speed != 1x or effect active) */}
                      {(getClipSpeedBp(clip) !== 10000 || (clip.effect && clip.effect.strengthBp > 0)) && (
                        <div className="absolute top-0.5 right-2 z-[2] flex items-center gap-0.5 pointer-events-none">
                          {getClipSpeedBp(clip) !== 10000 && (
                            <span
                              className="px-1 py-0 rounded bg-amber-100/95 text-amber-900 border border-amber-300/70 text-[8px] font-bold"
                              title={`Speed: ${formatSpeedLabel(getClipSpeedBp(clip))}`}
                            >
                              {formatSpeedLabel(getClipSpeedBp(clip))}
                            </span>
                          )}
                          {clip.effect && clip.effect.strengthBp > 0 && (
                            <span
                              className="px-1 py-0 rounded bg-white/90 text-[#1F5AA6] border border-[#1F5AA6]/30 text-[8px] font-bold uppercase"
                              title={`Effect: ${clip.effect.id} (${Math.round(clip.effect.strengthBp / 100)}%)`}
                            >
                              FX
                            </span>
                          )}
                        </div>
                      )}
                      <div className="flex-1 min-w-0 pointer-events-none" />
                      {/* Right Trim Handle (subtly visible on both ends) */}
                      <div
                        onMouseDown={(e) => startDrag(e, clip, 'trim-right')}
                        className="relative z-[3] w-1.5 h-full shrink-0 bg-white/35 hover:bg-[#1F5AA6]/80 border-l border-black/10 cursor-ew-resize transition-colors"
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
