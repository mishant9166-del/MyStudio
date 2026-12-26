import React, { useEffect, useRef } from 'react';
import { Film, Music, AlertTriangle, Play, Pause, SkipBack } from 'lucide-react';
import {
  computeCanvasDrawRect,
  formatTimeUs,
  getClipDurationUs,
  getOverlayPipRect,
  US_PER_SECOND,
  type MediaAsset,
  type TimelineClip,
  type TimelineTrack,
} from '../../../../shared/editor/browser';
import {
  MediaPlaybackController,
  advancePlayheadFromVideo,
  choosePlayheadClockMode,
  computePlaybackSync,
  shouldClearCanvas,
  shouldEmitUiPlayhead,
} from './playbackSync';
import type { MediaUiMeta } from './types';

interface Props {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  mediaMeta: Record<string, MediaUiMeta>;
  selectedMedia: MediaAsset | null;
  playheadUs: number;
  livePlayheadUsRef: React.MutableRefObject<number>;
  totalDurationUs: number;
  isPlaying: boolean;
  onPlayheadChange: (timeUs: number) => void;
  onTogglePlay: () => void;
  onStopAtEnd: () => void;
  onError: (message: string) => void;
}

function toFileUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  if (normalized.startsWith('/')) return `file://${encodeURI(normalized)}`;
  return `file:///${encodeURI(normalized)}`;
}

function findActiveClip(
  clips: TimelineClip[],
  trackId: string,
  timeUs: number
): TimelineClip | null {
  for (const clip of clips) {
    if (clip.trackId !== trackId) continue;
    const endUs = clip.timelineStartUs + getClipDurationUs(clip);
    if (timeUs >= clip.timelineStartUs && timeUs < endUs) return clip;
  }
  return null;
}

function clampVolume(volumeBp: number): number {
  return Math.max(0, Math.min(1, volumeBp / 10000));
}

function logPlayback(level: 'warn' | 'error', message: string): void {
  if (level === 'warn') console.warn(`[EditorPreview] ${message}`);
  else console.error(`[EditorPreview] ${message}`);
  window.electronAPI?.writeLog?.(level === 'warn' ? 'WARN' : 'ERROR', 'editor-preview', message)?.catch?.(() => {});
}

export const EditorPreview: React.FC<Props> = ({
  tracks,
  clips,
  media,
  mediaMeta,
  selectedMedia,
  playheadUs,
  livePlayheadUsRef,
  totalDurationUs,
  isPlaying,
  onPlayheadChange,
  onTogglePlay,
  onStopAtEnd,
  onError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const boundClipIdsRef = useRef<Map<string, string | null>>(new Map());
  const hasDrawnBaseFrameRef = useRef<boolean>(false);
  const lastDrawnBaseClipIdRef = useRef<string | null>(null);
  const rafRef = useRef<number>(0);
  const lastWallTsRef = useRef<number>(0);
  const lastUiEmitMsRef = useRef<number>(0);
  const lastEmittedUiPlayheadRef = useRef<number>(playheadUs);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
  const clipsRef = useRef(clips);
  clipsRef.current = clips;
  const mediaRef = useRef(media);
  mediaRef.current = media;
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const totalDurationRef = useRef(totalDurationUs);
  totalDurationRef.current = totalDurationUs;

  const playbackCtrlRef = useRef<MediaPlaybackController | null>(null);
  if (!playbackCtrlRef.current) {
    playbackCtrlRef.current = new MediaPlaybackController({
      onError: (msg) => onErrorRef.current(msg),
      onLog: logPlayback,
    });
  }

  const selectedMeta = selectedMedia ? mediaMeta[selectedMedia.id] ?? null : null;

  // Cleanup hidden media elements on unmount
  useEffect(() => {
    const ctrl = playbackCtrlRef.current!;
    return () => {
      for (const el of videoElsRef.current.values()) {
        ctrl.forcePause(el);
        el.removeAttribute('src');
        el.load();
      }
      for (const el of audioElsRef.current.values()) {
        ctrl.forcePause(el);
        el.removeAttribute('src');
        el.load();
      }
      videoElsRef.current.clear();
      audioElsRef.current.clear();
      boundClipIdsRef.current.clear();
    };
  }, []);

  const getOrCreateVideoEl = (trackId: string): HTMLVideoElement => {
    let el = videoElsRef.current.get(trackId);
    if (!el) {
      el = document.createElement('video');
      el.playsInline = true;
      el.preload = 'auto';
      videoElsRef.current.set(trackId, el);
    }
    return el;
  };

  const getOrCreateAudioEl = (trackId: string): HTMLAudioElement => {
    let el = audioElsRef.current.get(trackId);
    if (!el) {
      el = document.createElement('audio');
      el.preload = 'auto';
      audioElsRef.current.set(trackId, el);
    }
    return el;
  };

  const getBaseTrack = (allTracks: TimelineTrack[]): TimelineTrack | null =>
    allTracks.find((t) => t.kind === 'video' && t.id === 'track-v1') ??
    allTracks.find((t) => t.kind === 'video') ??
    null;

  const syncMediaElement = (
    el: HTMLMediaElement,
    track: TimelineTrack,
    clip: TimelineClip | null,
    asset: MediaAsset | null,
    timeUs: number,
    playing: boolean,
    isUserSeek: boolean,
    isMasterVideo: boolean
  ) => {
    const ctrl = playbackCtrlRef.current!;
    const prevClipId = boundClipIdsRef.current.get(track.id) ?? null;

    if (!clip || !asset) {
      boundClipIdsRef.current.set(track.id, null);
      ctrl.requestPause(el);
      if (el.playbackRate !== 1.0) el.playbackRate = 1.0;
      return;
    }

    const clipChanged = prevClipId !== clip.id;
    boundClipIdsRef.current.set(track.id, clip.id);

    const nextSrc = toFileUrl(asset.filePath);
    if (el.dataset.boundSrc !== nextSrc) {
      ctrl.forcePause(el);
      el.dataset.boundSrc = nextSrc;
      el.src = nextSrc;
      el.load();
    }

    el.muted = track.muted;
    el.volume = clampVolume(clip.volumeBp);

    const totalOffsetUs = (track.syncOffsetUs ?? 0) + (asset.syncOffsetUs ?? 0);
    const targetSrcUs = Math.max(
      0,
      clip.sourceInUs + (timeUs - clip.timelineStartUs) + totalOffsetUs
    );
    const targetSec = targetSrcUs / US_PER_SECOND;

    // For the master base video during smooth playback on the same clip, let its native clock lead
    // instead of adjusting its playbackRate against itself.
    const shouldFollowMaster = isMasterVideo && playing && !clipChanged && !isUserSeek;

    if (!shouldFollowMaster) {
      const sync = computePlaybackSync({
        isPlaying: playing,
        clipChanged,
        isUserSeek,
        currentTimeSec: el.currentTime,
        targetTimeSec: targetSec,
      });

      if (sync.shouldSeek) {
        try {
          el.currentTime =
            Number.isFinite(el.duration) && el.duration > 0
              ? Math.min(targetSec, Math.max(0, el.duration - 0.01))
              : targetSec;
        } catch {}
      }

      if (Math.abs(el.playbackRate - sync.playbackRate) > 0.001) {
        el.playbackRate = sync.playbackRate;
      }
    } else if (el.playbackRate !== 1.0) {
      el.playbackRate = 1.0;
    }

    if (playing) {
      ctrl.requestPlay(el, asset.name);
    } else {
      ctrl.requestPause(el);
    }
  };

  const syncAllTracks = (timeUs: number, playing: boolean, isUserSeek: boolean) => {
    const allTracks = tracksRef.current;
    const allClips = clipsRef.current;
    const mediaMap = new Map(mediaRef.current.map((m) => [m.id, m]));
    const videoTracks = allTracks.filter((t) => t.kind === 'video');
    const audioTracks = allTracks.filter((t) => t.kind === 'audio');
    const baseTrack = getBaseTrack(allTracks);
    const ctrl = playbackCtrlRef.current!;

    const activeVideoIds = new Set<string>();
    for (const track of videoTracks) {
      activeVideoIds.add(track.id);
      const clip = findActiveClip(allClips, track.id, timeUs);
      const asset = clip ? mediaMap.get(clip.mediaId) ?? null : null;
      const el = getOrCreateVideoEl(track.id);
      syncMediaElement(
        el,
        track,
        clip,
        asset && asset.kind === 'video' ? asset : null,
        timeUs,
        playing,
        isUserSeek,
        baseTrack !== null && track.id === baseTrack.id
      );
    }
    for (const [trackId, el] of videoElsRef.current.entries()) {
      if (!activeVideoIds.has(trackId)) ctrl.requestPause(el);
    }

    const activeAudioIds = new Set<string>();
    for (const track of audioTracks) {
      activeAudioIds.add(track.id);
      const clip = findActiveClip(allClips, track.id, timeUs);
      const asset = clip ? mediaMap.get(clip.mediaId) ?? null : null;
      const el = getOrCreateAudioEl(track.id);
      syncMediaElement(
        el,
        track,
        clip,
        asset && asset.kind === 'audio' ? asset : null,
        timeUs,
        playing,
        isUserSeek,
        false
      );
    }
    for (const [trackId, el] of audioElsRef.current.entries()) {
      if (!activeAudioIds.has(trackId)) ctrl.requestPause(el);
    }
  };

  const drawFrame = (timeUs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const allTracks = tracksRef.current;
    const allClips = clipsRef.current;
    const videoTracks = allTracks.filter((t) => t.kind === 'video');
    const baseTrack = getBaseTrack(allTracks);
    const overlayTracks = videoTracks.filter((t) => baseTrack && t.id !== baseTrack.id);

    const baseClip = baseTrack ? findActiveClip(allClips, baseTrack.id, timeUs) : null;
    const baseEl = baseTrack ? videoElsRef.current.get(baseTrack.id) : undefined;
    const baseClipId = baseClip?.id ?? null;

    if (lastDrawnBaseClipIdRef.current !== baseClipId) {
      lastDrawnBaseClipIdRef.current = baseClipId;
      // Keep the previous frame visible across same-player clip switches until the new frame is ready.
      if (!baseClip) {
        hasDrawnBaseFrameRef.current = false;
      }
    }

    const baseReadyState = baseEl?.readyState ?? 0;
    const clear = shouldClearCanvas({
      hasActiveBaseClip: Boolean(baseClip && baseEl),
      readyState: baseReadyState,
      hasDrawnFrameForClip: hasDrawnBaseFrameRef.current,
    });

    if (clear) {
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }

    if (baseClip && baseEl && baseEl.readyState >= 2) {
      const r = computeCanvasDrawRect(
        baseEl.videoWidth || canvas.width,
        baseEl.videoHeight || canvas.height,
        { x: 0, y: 0, width: canvas.width, height: canvas.height },
        baseClip.layout
      );
      ctx.drawImage(baseEl, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
      hasDrawnBaseFrameRef.current = true;
    }

    // Draw V2, V3, V4+ using shared layout calculation (matches FFmpeg export 1:1)
    let pipIdx = 0;
    for (const track of overlayTracks) {
      const ovlClip = findActiveClip(allClips, track.id, timeUs);
      const ovlEl = videoElsRef.current.get(track.id);
      if (ovlClip && ovlEl && ovlEl.readyState >= 2) {
        const pos = getOverlayPipRect(canvas.width, canvas.height, pipIdx);
        const r = computeCanvasDrawRect(
          ovlEl.videoWidth || pos.width,
          ovlEl.videoHeight || pos.height,
          pos,
          ovlClip.layout
        );
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, ovlClip.opacityBp / 10000));
        ctx.drawImage(ovlEl, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.strokeRect(pos.x, pos.y, pos.width, pos.height);
        ctx.restore();
        pipIdx++;
      }
    }
  };

  // Sync tracks on structural edits, play/pause toggle, or explicit external user seeks.
  // Internal throttled UI ticks matching lastEmittedUiPlayheadRef do NOT trigger a seek.
  useEffect(() => {
    const isExternalSeek = playheadUs !== lastEmittedUiPlayheadRef.current;
    if (isExternalSeek) {
      livePlayheadUsRef.current = playheadUs;
      lastEmittedUiPlayheadRef.current = playheadUs;
    }
    syncAllTracks(livePlayheadUsRef.current, isPlaying, isExternalSeek);
    drawFrame(livePlayheadUsRef.current);
  }, [tracks, clips, media, isPlaying, playheadUs]);

  // High-frequency animation loop:
  // - Follows the active base video's currentTime (stopping at trim-out and switching clips, even same file).
  // - Runs canvas draw + overlay/audio drift correction every frame.
  // - Throttles ONLY React UI updates (onPlayheadChange) to ~30 Hz.
  useEffect(() => {
    if (!isPlaying) {
      drawFrame(livePlayheadUsRef.current);
      return;
    }

    lastWallTsRef.current = performance.now();
    lastUiEmitMsRef.current = lastWallTsRef.current;

    const emitUi = (nextUs: number, now: number, force = false) => {
      if (shouldEmitUiPlayhead(now, lastUiEmitMsRef.current, force)) {
        lastUiEmitMsRef.current = now;
        lastEmittedUiPlayheadRef.current = nextUs;
        onPlayheadChange(nextUs);
      }
    };

    const tick = (now: number) => {
      const deltaMs = Math.max(0, now - lastWallTsRef.current);
      lastWallTsRef.current = now;

      const allTracks = tracksRef.current;
      const allClips = clipsRef.current;
      const mediaMap = new Map(mediaRef.current.map((m) => [m.id, m]));
      const totalUs = totalDurationRef.current;
      const currentUs = livePlayheadUsRef.current;
      const baseTrack = getBaseTrack(allTracks);
      const baseClip = baseTrack ? findActiveClip(allClips, baseTrack.id, currentUs) : null;
      const baseEl = baseTrack ? videoElsRef.current.get(baseTrack.id) : undefined;
      const baseAsset = baseClip ? mediaMap.get(baseClip.mediaId) ?? null : null;

      const hasActiveBaseVideoClip = Boolean(
        baseTrack && baseClip && baseAsset && baseAsset.kind === 'video'
      );
      const clockMode = choosePlayheadClockMode({
        hasActiveBaseVideoClip,
        isClipBound: Boolean(baseTrack && baseClip && boundClipIdsRef.current.get(baseTrack.id) === baseClip.id),
        videoReadyState: baseEl?.readyState ?? 0,
        videoPaused: baseEl?.paused ?? true,
        videoSeeking: baseEl?.seeking ?? false,
        videoEnded: baseEl?.ended ?? false,
      });

      let nextUs = currentUs;
      let reachedClipEnd = false;
      let reachedTimelineEnd = false;

      if (clockMode === 'video' && baseTrack && baseClip && baseAsset && baseEl) {
        const res = advancePlayheadFromVideo({
          activeClip: baseClip,
          trackOffsetUs: baseTrack.syncOffsetUs ?? 0,
          assetOffsetUs: baseAsset.syncOffsetUs ?? 0,
          videoCurrentTimeSec: baseEl.currentTime,
          videoEnded: baseEl.ended,
          totalDurationUs: totalUs,
        });
        nextUs = res.nextPlayheadUs;
        reachedClipEnd = res.reachedClipEnd;
        reachedTimelineEnd = res.reachedTimelineEnd;
      } else if (clockMode === 'wall-clock') {
        nextUs = Math.trunc(currentUs + Math.round(deltaMs * 1000));
        if (totalUs > 0 && nextUs >= totalUs) {
          nextUs = totalUs;
          reachedTimelineEnd = true;
        }
      }
      // When clockMode === 'wait', hold nextUs === currentUs until the video finishes buffering/seeking.

      if (reachedTimelineEnd) {
        livePlayheadUsRef.current = totalUs;
        syncAllTracks(totalUs, false, false);
        drawFrame(totalUs);
        emitUi(totalUs, now, true);
        onStopAtEnd();
        return;
      }

      livePlayheadUsRef.current = nextUs;

      // Immediately switch clips (and adjust overlay/audio playbackRate) every frame,
      // forcing a seek on clip switch even when the next clip uses the same file.
      syncAllTracks(nextUs, true, reachedClipEnd);
      drawFrame(nextUs);
      emitUi(nextUs, now, reachedClipEnd);

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [isPlaying, totalDurationUs, onPlayheadChange, onStopAtEnd]);

  const mediaMap = new Map(media.map((m) => [m.id, m]));
  const videoTracks = tracks.filter((t) => t.kind === 'video');
  const activeVideoEntries = videoTracks
    .map((track) => {
      const clip = findActiveClip(clips, track.id, livePlayheadUsRef.current);
      const asset = clip ? mediaMap.get(clip.mediaId) ?? null : null;
      return { track, clip, asset };
    })
    .filter((entry) => entry.clip && entry.asset && entry.asset.kind === 'video');

  const showVideoCanvas = activeVideoEntries.length > 0;

  return (
    <div className="flex-1 min-w-0 flex flex-col items-center justify-center p-4 bg-[#F1F5F9] dark:bg-[#141518] overflow-hidden gap-3">
      <div className="w-full max-w-[760px] aspect-video rounded-xl bg-slate-900 border border-slate-300/60 dark:border-[#2A2D34] shadow-lg overflow-hidden flex items-center justify-center relative">
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          className={`w-full h-full object-contain ${showVideoCanvas ? 'block' : 'hidden'}`}
        />

        {!showVideoCanvas && (
          !selectedMedia ? (
            <div className="text-center px-6">
              <Film className="w-10 h-10 text-slate-600 mx-auto mb-2" />
              <p className="text-[13px] font-semibold text-slate-300">Import and add media to preview</p>
            </div>
          ) : selectedMeta && selectedMeta.status !== 'ok' ? (
            <div className="text-center px-6">
              <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto mb-2" />
              <p className="text-[13px] font-semibold text-amber-200 uppercase">{selectedMeta.status} file</p>
              <p className="text-[11.5px] text-slate-300 mt-1 max-w-md">
                {selectedMeta.error || 'This file could not be loaded for preview.'}
              </p>
            </div>
          ) : selectedMeta?.thumbnailDataUrl ? (
            <img src={selectedMeta.thumbnailDataUrl} alt={selectedMedia.name} className="w-full h-full object-contain" />
          ) : selectedMedia.kind === 'audio' ? (
            <div className="w-full h-full flex flex-col items-center justify-center px-10">
              <Music className="w-10 h-10 text-blue-400 mb-3" />
              <p className="text-[13px] font-semibold text-slate-100 truncate max-w-full">{selectedMedia.name}</p>
            </div>
          ) : null
        )}
      </div>

      {/* Transport Bar matching video design/01_library.jpg */}
      <div className="w-full max-w-[760px] flex items-center gap-3 px-3 py-1.5 rounded-lg bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-sm">
        <button
          onClick={() => onPlayheadChange(0)}
          className="p-1 rounded hover:bg-slate-100 dark:hover:bg-[#252830] text-slate-600 dark:text-slate-300 cursor-pointer"
          title="Jump to start"
        >
          <SkipBack className="w-4 h-4" />
        </button>
        <button
          onClick={onTogglePlay}
          disabled={clips.length === 0}
          className="p-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white cursor-pointer"
          title="Play / Pause (Space)"
        >
          {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
        </button>
        <span className="text-[11px] font-mono text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
          {formatTimeUs(playheadUs)} / {formatTimeUs(totalDurationUs)}
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(1, totalDurationUs)}
          value={Math.min(playheadUs, Math.max(1, totalDurationUs))}
          onChange={(e) => onPlayheadChange(Math.trunc(Number(e.target.value)))}
          disabled={clips.length === 0}
          className="flex-1 h-1.5 accent-blue-600 cursor-pointer disabled:opacity-40"
        />
      </div>
    </div>
  );
};
