import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Music, AlertTriangle, Play, Pause, SkipBack, Frame } from 'lucide-react';
import {
  computeCanvasDrawRect,
  computeEffectiveClipGain,
  computeEndScreenLayout,
  computeEndScreenMusicGainMultiplier,
  computeOverlayPlacement,
  computeTransitionDrawOffsets,
  formatTimeUs,
  getActiveTransitionAtTime,
  getCanvasEffectSpec,
  getCaptionStyleForFrame,
  getClipDurationUs,
  getClipSpeedBp,
  getOverlayAnimState,
  getOverlayPipRect,
  getVignetteGradientStops,
  isTrackAudible,
  OVERLAY_FONT_CSS_STACK,
  resolveAllTransitionWindows,
  resolveBlurRegionPixels,
  resolvePreviewMediaPath,
  timelineOffsetToSourceUs,
  US_PER_SECOND,
  type BlurRegion,
  type CanvasEffectSpec,
  type ClipEffect,
  type EndScreenConfig,
  type MediaAsset,
  type TextOverlayItem,
  type TimelineClip,
  type TimelineTrack,
  type TimelineTransition,
} from '../../../../shared/editor/browser';
import {
  MediaPlaybackController,
  advancePlayheadFromVideo,
  choosePlayheadClockMode,
  computePlaybackSync,
  shouldClearCanvas,
  shouldEmitUiPlayhead,
  shouldMuteDuringScrub,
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
  nrCachePaths?: Record<string, string>;
  proxyPaths?: Record<string, string>;
  useProxies?: boolean;
  onToggleProxies?: (useProxies: boolean) => void;
  forceMuteOutput?: boolean;
  recordingLocked?: boolean;
  captionText?: string | null;
  projectWidth?: number;
  projectHeight?: number;
  onSetAspect?: (width: number, height: number) => void;
  statusToast?: string | null;
  textOverlays?: TextOverlayItem[];
  transitions?: TimelineTransition[];
  endScreen?: EndScreenConfig;
  endScreenStartUs?: number | null;
  showTitleOutline?: boolean;
  selectedOverlayId?: string | null;
  onSelectOverlay?: (id: string | null) => void;
  onUpdateOverlay?: (id: string, patch: Partial<Omit<TextOverlayItem, 'id'>>) => void;
  onUpdateOverlayGesture?: (id: string, patch: Partial<Omit<TextOverlayItem, 'id'>>) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}

function toMediaUrl(filePath: string): string {
  // Custom streaming protocol supports HTTP Range seeking and CORS so Web Audio GainNode
  // can boost 0..200% without silencing local files or loading whole files into memory.
  return `mystudio-media://local?path=${encodeURIComponent(filePath)}`;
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
  nrCachePaths,
  proxyPaths = {},
  useProxies = false,
  onToggleProxies,
  forceMuteOutput = false,
  recordingLocked = false,
  captionText = null,
  projectWidth = 1920,
  projectHeight = 1080,
  onSetAspect,
  statusToast = null,
  textOverlays = [],
  transitions = [],
  endScreen,
  endScreenStartUs = null,
  showTitleOutline = false,
  selectedOverlayId = null,
  onSelectOverlay,
  onUpdateOverlay,
  onUpdateOverlayGesture,
  onGestureStart,
  onGestureEnd,
}) => {
  const [showSafeZones, setShowSafeZones] = useState(false);
  const isVertical = projectHeight > projectWidth;
  const stageWidth = isVertical ? 720 : 1280;
  const stageHeight = Math.round((stageWidth * projectHeight) / projectWidth) & ~1;
  const captionStyle = getCaptionStyleForFrame(stageWidth, stageHeight);
  const textOverlaysRef = useRef<TextOverlayItem[]>(textOverlays);
  textOverlaysRef.current = textOverlays;
  const showTitleOutlineRef = useRef<boolean>(showTitleOutline);
  showTitleOutlineRef.current = showTitleOutline;
  const selectedOverlayIdRef = useRef<string | null>(selectedOverlayId);
  selectedOverlayIdRef.current = selectedOverlayId;
  const overlayBoundsRef = useRef<Array<{ id: string; locked: boolean; x: number; y: number; w: number; h: number }>>([]);
  const overlayDragRef = useRef<{
    id: string;
    startClientX: number;
    startClientY: number;
    dragging: boolean;
  } | null>(null);
  const transitionsRef = useRef<TimelineTransition[]>(transitions);
  transitionsRef.current = transitions;
  const proxyPathsRef = useRef(proxyPaths);
  proxyPathsRef.current = proxyPaths;
  const useProxiesRef = useRef(useProxies);
  useProxiesRef.current = useProxies;
  const endScreenRef = useRef<EndScreenConfig | undefined>(endScreen);
  endScreenRef.current = endScreen;
  const endScreenStartUsRef = useRef<number | null>(endScreenStartUs);
  endScreenStartUsRef.current = endScreenStartUs;
  const endScreenBgImgRef = useRef<{ path: string; img: HTMLImageElement } | null>(null);
  const endScreenLogoImgRef = useRef<{ path: string; img: HTMLImageElement } | null>(null);
  const captionTextRef = useRef<string | null>(captionText);
  captionTextRef.current = captionText;
  // Muted, non-Web-Audio video element for smooth video-only transition preview (never crackles/stalls audio)
  const trVideoElRef = useRef<HTMLVideoElement | null>(null);
  const trLoadedMediaIdRef = useRef<string | null>(null);
  const blurScratchRef = useRef<HTMLCanvasElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoElsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const nrVideoAudioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodesRef = useRef<WeakMap<HTMLMediaElement, GainNode>>(new WeakMap());
  const nrCachePathsRef = useRef<Record<string, string>>(nrCachePaths ?? {});
  nrCachePathsRef.current = nrCachePaths ?? {};
  const forceMuteOutputRef = useRef<boolean>(forceMuteOutput);
  forceMuteOutputRef.current = forceMuteOutput;
  const boundClipIdsRef = useRef<Map<string, string | null>>(new Map());
  const hasDrawnBaseFrameRef = useRef<boolean>(false);
  const lastDrawnBaseClipIdRef = useRef<string | null>(null);
  const rafRef = useRef<number>(0);
  const lastWallTsRef = useRef<number>(0);
  const lastUiEmitMsRef = useRef<number>(0);
  const lastEmittedUiPlayheadRef = useRef<number>(playheadUs);
  const selfEmittedPlayheadsRef = useRef<number[]>([]);
  const isScrubbingRef = useRef<boolean>(false);
  const endScrubCleanupRef = useRef<(() => void) | null>(null);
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

  // Cleanup hidden media elements on unmount (including muted transition preview element)
  useEffect(() => {
    const ctrl = playbackCtrlRef.current!;
    const videos = videoElsRef.current;
    const audios = audioElsRef.current;
    const nrAudios = nrVideoAudioElsRef.current;
    const boundIds = boundClipIdsRef.current;
    return () => {
      for (const el of videos.values()) {
        ctrl.forcePause(el);
        el.removeAttribute('src');
        el.load();
      }
      for (const el of audios.values()) {
        ctrl.forcePause(el);
        el.removeAttribute('src');
        el.load();
      }
      for (const el of nrAudios.values()) {
        ctrl.forcePause(el);
        el.removeAttribute('src');
        el.load();
      }
      if (trVideoElRef.current) {
        trVideoElRef.current.pause();
        trVideoElRef.current.removeAttribute('src');
        trVideoElRef.current.load();
        trVideoElRef.current = null;
        trLoadedMediaIdRef.current = null;
      }
      videos.clear();
      audios.clear();
      nrAudios.clear();
      boundIds.clear();
      if (endScrubCleanupRef.current) {
        endScrubCleanupRef.current();
        endScrubCleanupRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
  }, []);

  const ensureGainNode = (el: HTMLMediaElement): GainNode | null => {
    let node = gainNodesRef.current.get(el);
    if (node) return node;
    try {
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContext();
      }
      const ctx = audioCtxRef.current;
      const source = ctx.createMediaElementSource(el);
      node = ctx.createGain();
      source.connect(node);
      node.connect(ctx.destination);
      gainNodesRef.current.set(el, node);
      return node;
    } catch (err) {
      logPlayback('warn', `Web Audio GainNode unavailable: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  };

  const applyElementGain = (el: HTMLMediaElement, audible: boolean, effectiveGain: number) => {
    const targetGain = audible ? Math.max(0, Math.min(2, effectiveGain)) : 0;
    const node = ensureGainNode(el);
    if (node && audioCtxRef.current) {
      el.muted = !audible;
      el.volume = 1.0;
      const prevGain = Number(el.dataset.lastGain ?? 'NaN');
      if (!Number.isFinite(prevGain) || Math.abs(prevGain - targetGain) > 0.0005) {
        el.dataset.lastGain = String(targetGain);
        // Smooth short time-constant ramp prevents step clicks during fades/slider moves.
        node.gain.setTargetAtTime(targetGain, audioCtxRef.current.currentTime, 0.005);
      }
    } else {
      el.muted = !audible;
      el.volume = Math.max(0, Math.min(1, targetGain));
    }
  };

  const getOrCreateVideoEl = (trackId: string): HTMLVideoElement => {
    let el = videoElsRef.current.get(trackId);
    if (!el) {
      el = document.createElement('video');
      el.crossOrigin = 'anonymous';
      el.playsInline = true;
      el.preload = 'auto';
      el.preservesPitch = true;
      videoElsRef.current.set(trackId, el);
    }
    return el;
  };

  const getOrCreateAudioEl = (trackId: string): HTMLAudioElement => {
    let el = audioElsRef.current.get(trackId);
    if (!el) {
      el = document.createElement('audio');
      el.crossOrigin = 'anonymous';
      el.preload = 'auto';
      el.preservesPitch = true;
      audioElsRef.current.set(trackId, el);
    }
    return el;
  };

  const getBaseTrack = (allTracks: TimelineTrack[]): TimelineTrack | null =>
    allTracks.find((t) => t.kind === 'video' && t.id === 'track-v1') ??
    allTracks.find((t) => t.kind === 'video') ??
    null;

  /**
   * Prefers the main audible track as the playback clock so Chromium never runs WSOLA
   * pitch-preserving time-stretching on the primary audio source.
   */
  const getClockMasterTrack = (
    allTracks: TimelineTrack[],
    allClips: TimelineClip[],
    timeUs: number
  ): TimelineTrack | null => {
    const baseTrack = getBaseTrack(allTracks);
    if (
      baseTrack &&
      isTrackAudible(allTracks, baseTrack) &&
      findActiveClip(allClips, baseTrack.id, timeUs)
    ) {
      return baseTrack;
    }
    for (const track of allTracks) {
      if (track.kind === 'audio' && isTrackAudible(allTracks, track) && findActiveClip(allClips, track.id, timeUs)) {
        return track;
      }
    }
    return baseTrack;
  };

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

    const nextSrc = toMediaUrl(
      track.kind === 'audio' && track.noiseReduction && nrCachePathsRef.current[asset.id]
        ? nrCachePathsRef.current[asset.id]
        : track.kind === 'video' && asset.kind === 'video'
        ? resolvePreviewMediaPath(asset.filePath, asset.id, proxyPathsRef.current, useProxiesRef.current)
        : asset.filePath
    );
    if (el.dataset.boundSrc !== nextSrc) {
      ctrl.forcePause(el);
      el.dataset.boundSrc = nextSrc;
      el.src = nextSrc;
      el.load();
    }

    const allTracks = tracksRef.current;
    const muteForScrub = shouldMuteDuringScrub(isScrubbingRef.current) || forceMuteOutputRef.current;
    const audible = !muteForScrub && isTrackAudible(allTracks, track);
    const es = endScreenRef.current;
    const esStart = endScreenStartUsRef.current;
    const esEnd = es?.enabled && esStart !== null ? esStart + es.durationUs : null;
    const esMusicMult = computeEndScreenMusicGainMultiplier(track, esStart, esEnd, timeUs);
    const effectiveGain = muteForScrub ? 0 : computeEffectiveClipGain(allTracks, track, clip, timeUs) * esMusicMult;

    // For a video track with a ready FFmpeg NR cache, play audio from the companion <audio> element
    // and mute the video element itself so the user hears the exact afftdn-processed audio.
    const nrCacheForVideo =
      track.kind === 'video' && track.noiseReduction ? nrCachePathsRef.current[asset.id] : undefined;
    if (nrCacheForVideo) {
      applyElementGain(el, false, 0);
    } else {
      applyElementGain(el, audible, effectiveGain);
    }

    const totalOffsetUs = (track.syncOffsetUs ?? 0) + (asset.syncOffsetUs ?? 0);
    const baseRate = getClipSpeedBp(clip) / 10000;
    const targetSrcUs = Math.max(
      0,
      clip.sourceInUs + timelineOffsetToSourceUs(clip, Math.max(0, timeUs - clip.timelineStartUs)) + totalOffsetUs
    );
    const targetSec = targetSrcUs / US_PER_SECOND;

    // For the master base video during smooth playback on the same clip, let its native clock lead
    // at baseRate instead of adjusting its playbackRate against itself.
    const shouldFollowMaster = isMasterVideo && playing && !clipChanged && !isUserSeek;

    if (!shouldFollowMaster) {
      const sync = computePlaybackSync({
        isPlaying: playing,
        clipChanged,
        isUserSeek,
        currentTimeSec: el.currentTime,
        targetTimeSec: targetSec,
        currentPlaybackRate: el.playbackRate,
        basePlaybackRate: baseRate,
      });

      if (sync.shouldSeek) {
        try {
          el.currentTime =
            Number.isFinite(el.duration) && el.duration > 0
              ? Math.min(targetSec, Math.max(0, el.duration - 0.01))
              : targetSec;
        } catch {}
      }

      if (Math.abs(el.playbackRate - sync.playbackRate) >= 0.004) {
        el.playbackRate = sync.playbackRate;
      }
    } else if (Math.abs(el.playbackRate - baseRate) >= 0.001) {
      el.playbackRate = baseRate;
    }

    if (playing) {
      if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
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
    const clockMaster = getClockMasterTrack(allTracks, allClips, timeUs);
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
        clockMaster !== null && track.id === clockMaster.id
      );

      // Sync companion NR-processed audio element for video tracks when NR cache is ready.
      const nrPath =
        track.noiseReduction && clip && asset && asset.kind === 'video'
          ? nrCachePathsRef.current[asset.id]
          : undefined;
      if (nrPath && clip && asset) {
        let nrEl = nrVideoAudioElsRef.current.get(track.id);
        if (!nrEl) {
          nrEl = document.createElement('audio');
          nrEl.crossOrigin = 'anonymous';
          nrEl.preload = 'auto';
          nrVideoAudioElsRef.current.set(track.id, nrEl);
        }
        const nrUrl = toMediaUrl(nrPath);
        if (nrEl.dataset.boundSrc !== nrUrl) {
          ctrl.forcePause(nrEl);
          nrEl.dataset.boundSrc = nrUrl;
          nrEl.src = nrUrl;
          nrEl.load();
        }
        const muteForScrub = shouldMuteDuringScrub(isScrubbingRef.current) || forceMuteOutputRef.current;
        const audible = !muteForScrub && isTrackAudible(allTracks, track);
        const effGain = muteForScrub ? 0 : computeEffectiveClipGain(allTracks, track, clip, timeUs);
        applyElementGain(nrEl, audible, effGain);

        const totalOffsetUs = (track.syncOffsetUs ?? 0) + (asset.syncOffsetUs ?? 0);
        const nrBaseRate = getClipSpeedBp(clip) / 10000;
        const targetSec =
          Math.max(
            0,
            clip.sourceInUs + timelineOffsetToSourceUs(clip, Math.max(0, timeUs - clip.timelineStartUs)) + totalOffsetUs
          ) / US_PER_SECOND;
        const sync = computePlaybackSync({
          isPlaying: playing,
          clipChanged: isUserSeek,
          isUserSeek,
          currentTimeSec: nrEl.currentTime,
          targetTimeSec: targetSec,
          currentPlaybackRate: nrEl.playbackRate,
          basePlaybackRate: nrBaseRate,
        });
        if (sync.shouldSeek) {
          try {
            nrEl.currentTime = targetSec;
          } catch {}
        }
        if (Math.abs(nrEl.playbackRate - sync.playbackRate) > 0.001) {
          nrEl.playbackRate = sync.playbackRate;
        }
        if (playing) ctrl.requestPlay(nrEl, `${asset.name} (NR)`);
        else ctrl.requestPause(nrEl);
      } else {
        const oldNr = nrVideoAudioElsRef.current.get(track.id);
        if (oldNr) ctrl.requestPause(oldNr);
      }
    }
    for (const [trackId, el] of videoElsRef.current.entries()) {
      if (!activeVideoIds.has(trackId)) ctrl.requestPause(el);
    }
    for (const [trackId, el] of nrVideoAudioElsRef.current.entries()) {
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
        clockMaster !== null && track.id === clockMaster.id
      );
    }
    for (const [trackId, el] of audioElsRef.current.entries()) {
      if (!activeAudioIds.has(trackId)) ctrl.requestPause(el);
    }
  };

  const drawVignetteOverlay = (
    ctx: CanvasRenderingContext2D,
    rect: { x: number; y: number; width: number; height: number },
    angleRad: number
  ) => {
    if (angleRad <= 0.0001) return;
    const cx = rect.x + rect.width / 2;
    const cy = rect.y + rect.height / 2;
    const outerR = Math.hypot(rect.width / 2, rect.height / 2);
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, outerR);
    for (const stop of getVignetteGradientStops(angleRad, 16)) {
      grad.addColorStop(stop.offset, `rgba(0,0,0,${stop.alpha.toFixed(4)})`);
    }
    ctx.save();
    ctx.filter = 'none';
    ctx.fillStyle = grad;
    ctx.fillRect(rect.x, rect.y, rect.width, rect.height);
    ctx.restore();
  };

  const applySourceBlurRegions = (
    el: HTMLVideoElement,
    blurRegions: readonly BlurRegion[] | undefined
  ): CanvasImageSource => {
    const active = blurRegions?.filter((r) => r.strengthBp > 0 && r.wBp >= 100 && r.hBp >= 100) ?? [];
    if (active.length === 0) return el;
    const srcW = el.videoWidth || stageWidth;
    const srcH = el.videoHeight || stageHeight;
    if (!blurScratchRef.current) blurScratchRef.current = document.createElement('canvas');
    const sc = blurScratchRef.current;
    if (sc.width !== srcW || sc.height !== srcH) {
      sc.width = srcW;
      sc.height = srcH;
    }
    const sctx = sc.getContext('2d');
    if (!sctx) return el;
    sctx.filter = 'none';
    sctx.drawImage(el, 0, 0, srcW, srcH);
    for (const br of active) {
      const rect = resolveBlurRegionPixels(br, srcW, srcH);
      const sigma = Math.max(8, (br.strengthBp / 10000) * Math.max(14, srcW / 24));
      sctx.save();
      sctx.beginPath();
      sctx.rect(rect.x, rect.y, rect.w, rect.h);
      sctx.clip();
      sctx.filter = `blur(${sigma.toFixed(1)}px)`;
      // Draw from element itself so edges stay strongly blurred without leaking outside pixels
      sctx.drawImage(el, 0, 0, srcW, srcH);
      sctx.restore();
    }
    sctx.filter = 'none';
    return sc;
  };

  const drawClipWithEffect = (
    ctx: CanvasRenderingContext2D,
    el: HTMLVideoElement,
    r: { sx: number; sy: number; sw: number; sh: number; dx: number; dy: number; dw: number; dh: number },
    effect: ClipEffect | undefined,
    bounds: { x: number; y: number; width: number; height: number },
    alpha = 1,
    blurRegions?: readonly BlurRegion[]
  ) => {
    const drawable = applySourceBlurRegions(el, blurRegions);
    const spec = getCanvasEffectSpec(effect, bounds.width);
    ctx.save();
    ctx.globalAlpha = alpha;
    // Apply GPU-accelerated filter strictly to this clip drawImage call (never captions/titles)
    ctx.filter = spec.cssFilter;
    ctx.drawImage(drawable, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
    ctx.restore();
    if (spec.vignetteAlpha > 0.001) {
      drawVignetteOverlay(ctx, bounds, spec.vignetteAlpha);
    }
  };

  // Memoize unique SVG filter definitions for active clip effects (color-interpolation-filters="sRGB")
  const activeSvgFilters = useMemo(() => {
    const map = new Map<string, NonNullable<CanvasEffectSpec['svgFilter']>>();
    for (const c of clips) {
      if (!c.effect || c.effect.strengthBp <= 0) continue;
      const spec = getCanvasEffectSpec(c.effect, stageWidth);
      if (spec.svgFilter && !map.has(spec.svgFilter.id)) {
        map.set(spec.svgFilter.id, spec.svgFilter);
      }
    }
    return [...map.values()];
  }, [clips, stageWidth]);

  const drawFrame = (timeUs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const allTracks = tracksRef.current;
    const allClips = clipsRef.current;
    const videoTracks = allTracks.filter((t) => t.kind === 'video');
    const baseTrack = getBaseTrack(allTracks);
    // Bottom-to-top stacking order so the top overlay row in the timeline renders on top in preview (matches export).
    const overlayTracks = videoTracks.filter((t) => baseTrack && t.id !== baseTrack.id).reverse();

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
        baseClip.layout,
        { panXBp: baseClip.panXBp, panYBp: baseClip.panYBp, zoomBp: baseClip.zoomBp }
      );

      // Optional video-only transition preview using muted secondary element (never restarts audio or stalls playhead)
      let drewTransition = false;
      const curTransitions = transitionsRef.current;
      if (baseTrack && curTransitions.length > 0) {
        const mediaMap = new Map(mediaRef.current.map((m) => [m.id, m]));
        const windows = resolveAllTransitionWindows(curTransitions, allClips, mediaMap, baseTrack.id);
        const activeTr = getActiveTransitionAtTime(windows, timeUs);
        if (activeTr) {
          const { window: win, progress } = activeTr;
          const isFirstHalf = timeUs < win.cutTimeUs;
          const otherClip = isFirstHalf ? win.toClip : win.fromClip;
          const otherAsset = mediaMap.get(otherClip.mediaId);
          if (otherAsset && otherAsset.kind === 'video') {
            if (!trVideoElRef.current) {
              const v = document.createElement('video');
              v.muted = true;
              v.playsInline = true;
              v.preload = 'auto';
              v.crossOrigin = 'anonymous';
              trVideoElRef.current = v;
            }
            const trEl = trVideoElRef.current;
            if (trLoadedMediaIdRef.current !== otherAsset.id) {
              trEl.src = toMediaUrl(
                otherAsset.kind === 'video'
                  ? resolvePreviewMediaPath(otherAsset.filePath, otherAsset.id, proxyPathsRef.current, useProxiesRef.current)
                  : otherAsset.filePath
              );
              trLoadedMediaIdRef.current = otherAsset.id;
            }
            const targetSrcSec = isFirstHalf
              ? Math.max(0, (win.toClip.sourceInUs - Math.min(win.headHandleUs, win.cutTimeUs - timeUs)) / US_PER_SECOND)
              : Math.min(
                  otherAsset.durationUs / US_PER_SECOND,
                  (win.fromClip.sourceOutUs + Math.min(win.tailHandleUs, timeUs - win.cutTimeUs)) / US_PER_SECOND
                );
            if (Math.abs((trEl.currentTime || 0) - targetSrcSec) > 0.08) {
              try { trEl.currentTime = targetSrcSec; } catch {}
            }
            if (trEl.readyState >= 2) {
              const fromEl = isFirstHalf ? baseEl : trEl;
              const toEl = isFirstHalf ? trEl : baseEl;
              const fromC = isFirstHalf ? baseClip : otherClip;
              const toC = isFirstHalf ? otherClip : baseClip;
              const rf = computeCanvasDrawRect(
                fromEl.videoWidth || canvas.width,
                fromEl.videoHeight || canvas.height,
                { x: 0, y: 0, width: canvas.width, height: canvas.height },
                fromC.layout,
                { panXBp: fromC.panXBp, panYBp: fromC.panYBp, zoomBp: fromC.zoomBp }
              );
              const rt = computeCanvasDrawRect(
                toEl.videoWidth || canvas.width,
                toEl.videoHeight || canvas.height,
                { x: 0, y: 0, width: canvas.width, height: canvas.height },
                toC.layout,
                { panXBp: toC.panXBp, panYBp: toC.panYBp, zoomBp: toC.zoomBp }
              );
              const off = computeTransitionDrawOffsets(win.transition.type, progress, canvas.width, canvas.height);
              ctx.save();
              // Draw outgoing clip (with optional zoom-in scale)
              ctx.save();
              if (off.fromScale && off.fromScale !== 1) {
                const cx = canvas.width / 2;
                const cy = canvas.height / 2;
                ctx.translate(cx, cy);
                ctx.scale(off.fromScale, off.fromScale);
                ctx.translate(-cx, -cy);
              }
              drawClipWithEffect(
                ctx,
                fromEl,
                { ...rf, dx: rf.dx + off.fromX, dy: rf.dy + off.fromY },
                fromC.effect,
                { x: off.fromX, y: off.fromY, width: canvas.width, height: canvas.height },
                off.fromAlpha ?? 1,
                fromC.blurRegions
              );
              ctx.restore();

              // Draw incoming clip (with optional wipe rect or circle-open radial clip)
              if (off.toAlpha > 0) {
                ctx.save();
                if (off.toClipRect) {
                  ctx.beginPath();
                  ctx.rect(off.toClipRect.x, off.toClipRect.y, off.toClipRect.w, off.toClipRect.h);
                  ctx.clip();
                } else if (off.toCircleRadius !== undefined) {
                  ctx.beginPath();
                  ctx.arc(canvas.width / 2, canvas.height / 2, Math.max(0, off.toCircleRadius), 0, Math.PI * 2);
                  ctx.clip();
                }
                drawClipWithEffect(
                  ctx,
                  toEl,
                  { ...rt, dx: rt.dx + off.toX, dy: rt.dy + off.toY },
                  toC.effect,
                  { x: off.toX, y: off.toY, width: canvas.width, height: canvas.height },
                  off.toAlpha,
                  toC.blurRegions
                );
                ctx.restore();
              }

              // Draw optional solid dip overlay (fade-black / fade-white)
              if (off.dipColor && off.dipAlpha && off.dipAlpha > 0) {
                ctx.save();
                ctx.globalAlpha = Math.max(0, Math.min(1, off.dipAlpha));
                ctx.fillStyle = off.dipColor;
                ctx.fillRect(0, 0, canvas.width, canvas.height);
                ctx.restore();
              }
              ctx.restore();
              drewTransition = true;
            }
          }
        }
      }

      if (!drewTransition) {
        drawClipWithEffect(
          ctx,
          baseEl,
          r,
          baseClip.effect,
          { x: 0, y: 0, width: canvas.width, height: canvas.height },
          1,
          baseClip.blurRegions
        );
      }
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
          ovlClip.layout,
          { panXBp: ovlClip.panXBp, panYBp: ovlClip.panYBp, zoomBp: ovlClip.zoomBp }
        );
        const ovlAlpha = Math.max(0, Math.min(1, ovlClip.opacityBp / 10000));
        drawClipWithEffect(ctx, ovlEl, r, ovlClip.effect, pos, ovlAlpha, ovlClip.blurRegions);
        ctx.save();
        ctx.filter = 'none';
        ctx.globalAlpha = ovlAlpha;
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 2;
        ctx.strokeRect(pos.x, pos.y, pos.width, pos.height);
        ctx.restore();
        pipIdx++;
      }
    }

    // Draw optional End Screen on [endScreenStartUs, endScreenEndUs) BEFORE extended titles (Layer 1)
    const curEs = endScreenRef.current;
    const curEsStart = endScreenStartUsRef.current;
    if (curEs?.enabled && curEsStart !== null && timeUs >= curEsStart && timeUs < curEsStart + curEs.durationUs) {
      const esElapsed = timeUs - curEsStart;
      const esFadeAlpha = curEs.fadeInUs > 0 ? Math.max(0, Math.min(1, esElapsed / curEs.fadeInUs)) : 1;
      const esLayout = computeEndScreenLayout(curEs, canvas.width, canvas.height);

      ctx.save();
      ctx.globalAlpha = esFadeAlpha;
      ctx.fillStyle = curEs.bgColor || '#0F172A';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      if (curEs.bgImagePath) {
        if (endScreenBgImgRef.current?.path !== curEs.bgImagePath) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = toMediaUrl(curEs.bgImagePath);
          endScreenBgImgRef.current = { path: curEs.bgImagePath, img };
        }
        const bgImg = endScreenBgImgRef.current.img;
        if (bgImg.complete && bgImg.naturalWidth > 0) {
          const r = computeCanvasDrawRect(bgImg.naturalWidth, bgImg.naturalHeight, { x: 0, y: 0, width: canvas.width, height: canvas.height }, 'fill');
          ctx.drawImage(bgImg, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
        }
      }

      if (curEs.logoPath) {
        if (endScreenLogoImgRef.current?.path !== curEs.logoPath) {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.src = toMediaUrl(curEs.logoPath);
          endScreenLogoImgRef.current = { path: curEs.logoPath, img };
        }
        const logoImg = endScreenLogoImgRef.current.img;
        if (logoImg.complete && logoImg.naturalWidth > 0) {
          const scale = Math.min(esLayout.logoMaxW / logoImg.naturalWidth, esLayout.logoMaxH / logoImg.naturalHeight);
          const lw = Math.round(logoImg.naturalWidth * scale);
          const lh = Math.round(logoImg.naturalHeight * scale);
          ctx.drawImage(logoImg, Math.round((canvas.width - lw) / 2), Math.round(esLayout.logoCenterY - lh / 2), lw, lh);
        }
      }

      ctx.fillStyle = curEs.textColor || '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      if (esLayout.headingLines.length > 0) {
        ctx.font = `700 ${esLayout.headingFontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
        const lineH = Math.round(esLayout.headingFontSizePx * 1.25);
        esLayout.headingLines.forEach((line, idx) => {
          ctx.fillText(line, Math.round(canvas.width / 2), esLayout.headingTopY + idx * lineH, esLayout.maxTextWidthPx);
        });
      }
      if (esLayout.subtextLines.length > 0) {
        ctx.font = `400 ${esLayout.subtextFontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
        const lineH = Math.round(esLayout.subtextFontSizePx * 1.3);
        esLayout.subtextLines.forEach((line, idx) => {
          ctx.fillText(line, Math.round(canvas.width / 2), esLayout.subtextTopY + idx * lineH, esLayout.maxTextWidthPx);
        });
      }
      ctx.restore();
    }

    // Draw Titles, Lower Thirds & Callouts (Batch 12) — Nirmala UI first, matching ASS export 1:1
    const activeOverlays = textOverlaysRef.current;
    overlayBoundsRef.current = [];
    if (activeOverlays.length > 0) {
      const captionsActive = Boolean(captionTextRef.current);
      const drawOutline = showTitleOutlineRef.current;
      const curSelectedOverlayId = selectedOverlayIdRef.current;
      for (const ov of activeOverlays) {
        const anim = getOverlayAnimState(ov, timeUs);
        if (anim.opacity <= 0.001) continue;
        const p = computeOverlayPlacement(ov, canvas.width, canvas.height, captionsActive);
        const slideY = Math.round(anim.offsetYRatio * p.slideOffsetPx);

        ctx.save();
        ctx.globalAlpha = anim.opacity;
        ctx.textBaseline = 'top';
        ctx.font = `700 ${p.fontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
        const titleText = ov.text || '';
        const subText = (ov.subtitle || '').trim();
        const titleW = ctx.measureText(titleText).width;
        ctx.font = `400 ${p.subtitleFontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
        const subW = subText ? ctx.measureText(subText).width : 0;

        const accentSpace = ov.template === 'lower-third' ? p.accentW + Math.round(p.padX * 0.5) : 0;
        const contentW = Math.min(p.maxWidth, Math.max(titleW, subW) + accentSpace + p.padX * 2);
        const contentH =
          p.fontSizePx + (subText ? p.subtitleFontSizePx + Math.round(p.padY * 0.5) : 0) + p.padY * 2;

        let boxX = p.x - contentW / 2;
        if (p.assAlignment === 1) boxX = p.x;
        let boxY = p.y + slideY;
        if (p.assAlignment === 1 || p.assAlignment === 2) boxY = p.y - contentH + slideY;
        else if (p.assAlignment === 5) boxY = p.y - contentH / 2 + slideY;

        overlayBoundsRef.current.push({
          id: ov.id,
          locked: ov.locked !== false,
          x: boxX,
          y: boxY,
          w: contentW,
          h: contentH,
        });

        if (ov.bgOpacityBp > 0) {
          ctx.fillStyle = ov.bgColor;
          ctx.globalAlpha = anim.opacity * (ov.bgOpacityBp / 10000);
          ctx.fillRect(Math.round(boxX), Math.round(boxY), Math.round(contentW), Math.round(contentH));
          ctx.globalAlpha = anim.opacity;
        }

        if (ov.template === 'lower-third') {
          ctx.fillStyle = ov.accentColor;
          ctx.fillRect(Math.round(boxX), Math.round(boxY), p.accentW, Math.round(contentH));
        }

        ctx.fillStyle = ov.textColor;
        const textAlign: CanvasTextAlign = p.assAlignment === 1 ? 'left' : 'center';
        ctx.textAlign = textAlign;
        const textX = p.assAlignment === 1 ? boxX + p.padX + accentSpace : boxX + contentW / 2;
        let textY = boxY + p.padY;
        ctx.font = `700 ${p.fontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
        ctx.fillText(titleText, textX, textY, p.maxWidth - p.padX * 2);
        if (subText) {
          textY += p.fontSizePx + Math.round(p.padY * 0.5);
          ctx.font = `400 ${p.subtitleFontSizePx}px ${OVERLAY_FONT_CSS_STACK}`;
          ctx.fillText(subText, textX, textY, p.maxWidth - p.padX * 2);
        }

        // Preview-only dashed outline (never exported)
        if (drawOutline) {
          ctx.setLineDash([6, 4]);
          ctx.lineWidth = curSelectedOverlayId === ov.id ? 2 : 1.5;
          ctx.strokeStyle = curSelectedOverlayId === ov.id ? '#1D5FE0' : 'rgba(29,95,224,0.7)';
          ctx.strokeRect(Math.round(boxX) + 0.5, Math.round(boxY) + 0.5, Math.round(contentW) - 1, Math.round(contentH) - 1);
          ctx.setLineDash([]);
        }
        ctx.restore();
      }
    }
  };

  // Sync tracks on structural edits, play/pause toggle, or explicit external user seeks.
  // Internal throttled UI ticks tracked in selfEmittedPlayheadsRef NEVER trigger a false hard seek.
  useEffect(() => {
    const selfIdx = selfEmittedPlayheadsRef.current.indexOf(playheadUs);
    const isSelfEmit = selfIdx !== -1;
    const isExternalSeek = playheadUs !== lastEmittedUiPlayheadRef.current && !isSelfEmit;
    if (isExternalSeek) {
      livePlayheadUsRef.current = playheadUs;
      lastEmittedUiPlayheadRef.current = playheadUs;
      selfEmittedPlayheadsRef.current.length = 0;
    }
    syncAllTracks(livePlayheadUsRef.current, isPlaying, isExternalSeek);
    drawFrame(livePlayheadUsRef.current);
  }, [tracks, clips, media, isPlaying, playheadUs, nrCachePaths, forceMuteOutput, textOverlays, transitions, endScreen, endScreenStartUs, captionText, projectWidth, projectHeight, showTitleOutline, selectedOverlayId]);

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
        selfEmittedPlayheadsRef.current.push(nextUs);
        if (selfEmittedPlayheadsRef.current.length > 16) {
          selfEmittedPlayheadsRef.current.shift();
        }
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
      const baseTrack = getClockMasterTrack(allTracks, allClips, currentUs);
      const baseClip = baseTrack ? findActiveClip(allClips, baseTrack.id, currentUs) : null;
      const baseEl = baseTrack
        ? baseTrack.kind === 'video'
          ? videoElsRef.current.get(baseTrack.id)
          : audioElsRef.current.get(baseTrack.id)
        : undefined;
      const baseAsset = baseClip ? mediaMap.get(baseClip.mediaId) ?? null : null;

      let nextUs = currentUs;
      let reachedClipEnd = false;
      let reachedTimelineEnd = false;

      const hasActiveBaseMediaClip = Boolean(
        baseTrack && baseClip && baseAsset && (baseAsset.kind === 'video' || baseAsset.kind === 'audio')
      );
      const clockMode = choosePlayheadClockMode({
        hasActiveBaseVideoClip: hasActiveBaseMediaClip,
        isClipBound: Boolean(baseTrack && baseClip && boundClipIdsRef.current.get(baseTrack.id) === baseClip.id),
        videoReadyState: baseEl?.readyState ?? 0,
        videoPaused: baseEl?.paused ?? true,
        videoSeeking: baseEl?.seeking ?? false,
        videoEnded: baseEl?.ended ?? false,
      });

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

  const inEndScreen =
    Boolean(endScreen?.enabled) &&
    endScreenStartUs !== null &&
    livePlayheadUsRef.current >= endScreenStartUs &&
    livePlayheadUsRef.current < endScreenStartUs + (endScreen?.durationUs ?? 0);
  const showVideoCanvas = activeVideoEntries.length > 0 || inEndScreen;

  const startScrub = () => {
    if (isScrubbingRef.current) return;
    isScrubbingRef.current = true;
    // Immediately mute all active elements while scrubbing (respecting GainNode smooth ramp).
    syncAllTracks(livePlayheadUsRef.current, isPlayingRef.current, false);

    const endScrub = () => {
      if (!isScrubbingRef.current) return;
      isScrubbingRef.current = false;
      window.removeEventListener('pointerup', endScrub);
      window.removeEventListener('pointercancel', endScrub);
      window.removeEventListener('blur', endScrub);
      endScrubCleanupRef.current = null;
      // Restore using current mute, solo, fade, and 0..200% gain values.
      syncAllTracks(livePlayheadUsRef.current, isPlayingRef.current, true);
    };

    window.addEventListener('pointerup', endScrub);
    window.addEventListener('pointercancel', endScrub);
    window.addEventListener('blur', endScrub);
    endScrubCleanupRef.current = () => {
      window.removeEventListener('pointerup', endScrub);
      window.removeEventListener('pointercancel', endScrub);
      window.removeEventListener('blur', endScrub);
      isScrubbingRef.current = false;
    };
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || overlayBoundsRef.current.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    // Hit test top-most overlay first
    for (let i = overlayBoundsRef.current.length - 1; i >= 0; i--) {
      const b = overlayBoundsRef.current[i];
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
        onSelectOverlay?.(b.id);
        if (!b.locked && onUpdateOverlay) {
          overlayDragRef.current = {
            id: b.id,
            startClientX: e.clientX,
            startClientY: e.clientY,
            dragging: false,
          };
          try { canvas.setPointerCapture(e.pointerId); } catch {}
        }
        return;
      }
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = overlayDragRef.current;
    const canvas = canvasRef.current;
    const updater = onUpdateOverlayGesture ?? onUpdateOverlay;
    if (!drag || !canvas || !updater) return;
    if (!drag.dragging) {
      const dist = Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY);
      if (dist < 6) return;
      drag.dragging = true;
      onGestureStart?.();
    }
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xBp = Math.max(0, Math.min(10000, Math.round(((e.clientX - rect.left) / rect.width) * 10000)));
    const yBp = Math.max(0, Math.min(10000, Math.round(((e.clientY - rect.top) / rect.height) * 10000)));
    updater(drag.id, { position: 'custom', customXbp: xBp, customYbp: yBp });
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = overlayDragRef.current;
    if (!drag) return;
    overlayDragRef.current = null;
    if (drag.dragging) {
      onGestureEnd?.();
    }
    try { canvasRef.current?.releasePointerCapture(e.pointerId); } catch {}
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col items-stretch justify-between bg-[var(--ed-bg-canvas)] overflow-hidden">
      {/* Hidden SVG filter defs using sRGB so colors match FFmpeg instead of linearRGB */}
      {activeSvgFilters.length > 0 && (
        <svg width="0" height="0" className="absolute pointer-events-none" aria-hidden="true">
          <defs>
            {activeSvgFilters.map((f) => (
              <filter key={f.id} id={f.id} colorInterpolationFilters="sRGB">
                {f.kind === 'colorMatrix' ? (
                  <feColorMatrix type="matrix" values={f.values} />
                ) : (
                  <feConvolveMatrix
                    order="3"
                    kernelMatrix={f.kernelMatrix}
                    edgeMode="duplicate"
                    preserveAlpha="true"
                  />
                )}
              </filter>
            ))}
          </defs>
        </svg>
      )}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center p-3 overflow-hidden">
        <div
          style={{ aspectRatio: `${projectWidth} / ${projectHeight}` }}
          className={`${isVertical ? 'h-full max-h-full' : 'w-full max-w-full max-h-full'} rounded-[2px] bg-[#0D0D0F] overflow-hidden flex items-center justify-center relative shadow-sm`}
        >
        <canvas
          ref={canvasRef}
          width={stageWidth}
          height={stageHeight}
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handleCanvasPointerMove}
          onPointerUp={handleCanvasPointerUp}
          onPointerCancel={handleCanvasPointerUp}
          className={`w-full h-full object-contain ${showVideoCanvas ? 'block' : 'hidden'}`}
        />

        {/* Preview-only Safe Zones Overlay (never exported) */}
        {showSafeZones && (
          <div className="pointer-events-none absolute inset-0">
            {isVertical ? (
              <>
                <div className="absolute inset-x-0 top-0 h-[12%] bg-amber-400/15 border-b border-dashed border-amber-400/70 flex items-center justify-center">
                  <span className="text-[9px] font-semibold text-amber-200 uppercase tracking-wider">Top UI</span>
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[20%] bg-amber-400/15 border-t border-dashed border-amber-400/70 flex items-center justify-center">
                  <span className="text-[9px] font-semibold text-amber-200 uppercase tracking-wider">Bottom UI</span>
                </div>
                <div className="absolute top-[12%] bottom-[20%] right-0 w-[15%] bg-amber-400/15 border-l border-dashed border-amber-400/70 flex items-center justify-center">
                  <span className="text-[8px] font-semibold text-amber-200 uppercase -rotate-90 whitespace-nowrap">Buttons</span>
                </div>
              </>
            ) : (
              <>
                <div className="absolute inset-[2.5%] border border-dashed border-[#5B9BFF]/70" />
                <div className="absolute inset-[5%] border border-dashed border-amber-400/70" />
              </>
            )}
          </div>
        )}

        {!showVideoCanvas && (
          !selectedMedia ? (
            <div className="text-center px-6">
              <Film className="w-8 h-8 text-[#52555E] mx-auto mb-2" strokeWidth={1.5} />
              <p className="text-[12px] font-medium text-[#9B9EA6]">Import and add media to preview</p>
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

        {statusToast && (
          <div className="pointer-events-none absolute top-2.5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/75 text-white text-[10.5px] font-medium shadow-md max-w-[90%] truncate">
            {statusToast}
          </div>
        )}

        {captionText && (
          <div
            style={{
              bottom: `${(captionStyle.marginV / stageHeight) * 100}%`,
              left: `${(captionStyle.marginL / stageWidth) * 100}%`,
              right: `${(captionStyle.marginR / stageWidth) * 100}%`,
            }}
            className="pointer-events-none absolute flex justify-center"
          >
            <div
              style={{
                fontFamily: OVERLAY_FONT_CSS_STACK,
                fontSize: isVertical ? '12px' : '15px',
              }}
              className="px-3 py-1 rounded-md bg-black/80 text-white font-semibold leading-snug text-center shadow-lg whitespace-pre-line max-w-full"
            >
              {captionText}
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Full-width seek bar + transport row (existing behaviour kept intact) */}
      <div className="w-full shrink-0 bg-[var(--ed-bg-panel)] border-t border-[var(--ed-border)] px-3 py-2 space-y-1.5">
        <input
          type="range"
          min={0}
          max={Math.max(1, totalDurationUs)}
          value={Math.min(playheadUs, Math.max(1, totalDurationUs))}
          onPointerDown={startScrub}
          onChange={(e) => onPlayheadChange(Math.trunc(Number(e.target.value)))}
          disabled={clips.length === 0 || recordingLocked}
          className="w-full block editor-light-slider"
        />

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-[11.5px] font-mono tabular-nums whitespace-nowrap text-[var(--ed-text-muted)] shrink-0">
            <span className="font-semibold text-[var(--ed-text)]">{formatTimeUs(playheadUs)}</span>
            {' / '}
            {formatTimeUs(totalDurationUs)}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => onPlayheadChange(0)}
              disabled={recordingLocked}
              className="ed-btn"
              title="Jump to start"
            >
              <SkipBack className="w-3.5 h-3.5" />
              Previous
            </button>
            <button
              onClick={onTogglePlay}
              disabled={clips.length === 0 || recordingLocked}
              className="w-9 h-9 rounded-full bg-[#1A1A1A] dark:bg-[#ECEEF3] hover:bg-[#333333] dark:hover:bg-white disabled:opacity-45 text-white dark:text-[#111214] inline-flex items-center justify-center cursor-pointer shrink-0 shadow-sm"
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setShowSafeZones((s) => !s)}
              className={`ed-btn ${
                showSafeZones
                  ? '!bg-amber-50 !border-amber-400 !text-amber-800'
                  : ''
              }`}
              title="Toggle preview-only safe zones (never exported)"
            >
              <Frame className="w-3.5 h-3.5" />
              Safe zones
            </button>
            {onToggleProxies && (
              <div className="ed-seg shrink-0" title="Switch preview between original files and 540p proxies (export always uses originals)">
                <button
                  type="button"
                  data-active={!useProxies ? 'true' : undefined}
                  onClick={() => onToggleProxies(false)}
                  className="ed-seg-item !px-2 !text-[11px]"
                >
                  Original
                </button>
                <button
                  type="button"
                  data-active={useProxies ? 'true' : undefined}
                  onClick={() => onToggleProxies(true)}
                  className="ed-seg-item !px-2 !text-[11px]"
                >
                  Proxy
                </button>
              </div>
            )}
            {onSetAspect && (
              <div className="ed-seg shrink-0">
                {[
                  { label: '16:9', w: 1920, h: 1080 },
                  { label: '9:16', w: 1080, h: 1920 },
                  { label: '1:1', w: 1080, h: 1080 },
                ].map((preset) => {
                  const active = projectWidth === preset.w && projectHeight === preset.h;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      data-active={active ? 'true' : undefined}
                      onClick={() => onSetAspect(preset.w, preset.h)}
                      className="ed-seg-item"
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
