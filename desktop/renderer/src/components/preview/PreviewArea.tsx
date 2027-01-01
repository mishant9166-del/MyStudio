import { useCallback, useEffect, useRef, useState } from 'react';
import { FlipHorizontal2, ArrowUpToLine, Trash2 } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useRecording } from '../../context/RecordingContext';
import { useStreaming } from '../../context/StreamingContext';
import { useVirtualCamera } from '../../context/VirtualCameraContext';
import { resolveCameraDevice, isPermissionError, getFileBaseName, type SourceStatusInfo } from '../../utils/sourceRecovery';
import { TvStaticCanvas } from '../common/TvStaticCanvas';
import { acquireCameraThumbnailVideo } from '../../utils/thumbnailStreamPool';
import { useTime } from '../../context/TimeContext';
import { useLanguage } from '../../context/LanguageContext';
import { drawLowerThird } from '../effects/LowerThirdRenderer';
import { getEffectDisplayDimensions, renderMagicEffects } from '../../effects/magicEffectsRenderer';
import {
  getFaceTrackerStatus,
  mapNormFaceToScene,
  registerCameraFrameForFaceCheck,
  retryFaceTrackerInit,
  updateAndGetTrackedFacesForSource,
  type FaceTrackerStatus,
  type SceneTrackedFace,
} from '../../effects/faceTrackerEngine';
import { getMagicEffectsLibrarySnapshot, initMagicEffectsLibrary } from '../../effects/magicEffectsStore';
import { drawTimeOverlays, activeTimeOverlayBounds } from '../time/TimeRenderer';
import { drawCameraWithAiEnhancements, drawLiveCaptionsOnCanvas } from '../../ai/faceAutoFrame';
import {
  buildCameraCanvasFilter,
  buildMediaCanvasFilter,
  computePdfPageDrawRect,
  isVideoImageSource,
  resolveCameraAiSettings,
  shouldRunPptAutoAdvance,
} from '../../utils/studioProperties';
import {
  AI_VISUAL_EVENT,
  getAiVisualSettings,
  getAiVisualSettingsForScene,
  updateAiVisualSettings,
  type AiVisualSettings,
} from '../../ai/aiVisualState';
import type { ChromaBrushStroke } from '../../../../../shared/types/index.d';
import {
  GENERAL_SETTINGS_EVENT,
  hydrateGeneralSettings,
  loadGeneralSettings,
  type GeneralSettingsState,
} from '../../utils/generalSettings';
import { v4 as uuidv4 } from 'uuid';

import { getPdfPageAsCanvas, hasPdfCached } from '../../services/pdfService';
import { audioEngine } from '../../services/audioEngine';

interface Props {
  selectedSourceId: string | null;
  onSelectSource: (id: string | null) => void;
  isVisible?: boolean;
}

// Cached animated TV static frames so pure black elements remain visible on empty canvas
const STATIC_FRAME_COUNT = 8;
let cachedPreviewStaticFrames: HTMLCanvasElement[] | null = null;

const getPreviewStaticFrames = (): HTMLCanvasElement[] | null => {
  if (typeof document === 'undefined') return null;
  if (cachedPreviewStaticFrames) return cachedPreviewStaticFrames;

  const w = 480;
  const h = 270;
  const frames: HTMLCanvasElement[] = [];

  for (let f = 0; f < STATIC_FRAME_COUNT; f++) {
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const octx = off.getContext('2d');
    if (!octx) continue;

    const img = octx.createImageData(w, h);
    const data = img.data;
    let seed = (133791 + f * 97213) | 0;

    for (let py = 0; py < h; py++) {
      const scanlineBias = (py & 1) === 0 ? 2 : -2;
      for (let px = 0; px < w; px++) {
        seed = (seed * 1664525 + 1013904223) | 0;
        const rand = ((seed >>> 16) & 0xffff) / 65535;
        const val = Math.max(12, Math.min(68, Math.round(35 + scanlineBias + (rand - 0.5) * 38)));
        const idx = (py * w + px) * 4;
        data[idx] = val;
        data[idx + 1] = val;
        data[idx + 2] = val + 1;
        data[idx + 3] = 255;
      }
    }

    octx.putImageData(img, 0, 0);
    frames.push(off);
  }

  cachedPreviewStaticFrames = frames.length > 0 ? frames : null;
  return cachedPreviewStaticFrames;
};

const drawAnimatedStaticBackground = (ctx: CanvasRenderingContext2D, _now: number) => {
  ctx.fillStyle = '#0E1117';
  ctx.fillRect(0, 0, 1920, 1080);
};

const drawEmptyPreviewOverlay = (ctx: CanvasRenderingContext2D, showWatermark: boolean) => {
  if (!showWatermark) return;

  // Bottom Center "My Studio" Watermark
  const cx = 960;
  const wy = 945;
  const text = 'MY STUDIO';

  ctx.save();
  ctx.font = '400 50px "Segoe UI", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  const textWidth = ctx.measureText(text).width;
  const iconSize = 54;
  const gap = 18;
  const totalW = iconSize + gap + textWidth;
  const startX = cx - totalW / 2;

  const iconCx = startX + iconSize / 2;
  const iconCy = wy;

  ctx.strokeStyle = 'rgba(182, 188, 196, 0.50)';
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.roundRect(iconCx - 24, iconCy - 18, 48, 36, 10);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(iconCx, iconCy, 10, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(182, 188, 196, 0.50)';
  ctx.beginPath();
  ctx.arc(iconCx + 15, iconCy - 10, 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillText(text, startX + iconSize + gap, wy + 1);
  ctx.restore();
};

const drawCornerLogoWatermark = (ctx: CanvasRenderingContext2D) => {
  const badgeW = 192;
  const badgeH = 44;
  const bx = 1920 - badgeW - 28;
  const by = 1080 - badgeH - 24;

  ctx.save();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.56)';
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(bx, by, badgeW, badgeH, 10);
  } else {
    ctx.rect(bx, by, badgeW, badgeH);
  }
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  const iconCx = bx + 24;
  const iconCy = by + badgeH / 2;
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.92)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(iconCx - 11, iconCy - 8, 22, 16, 4);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(iconCx, iconCy, 4.2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(248, 250, 252, 0.92)';
  ctx.font = '600 20px -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText('MyStudio', bx + 44, iconCy + 1);
  ctx.restore();
};

const isVideoSource = (source?: { type?: string; filePath?: string } | null) =>
  !!source && source.type === 'image' && /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(source.filePath || '');

const ROTATE_CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none"><g stroke="#FFFFFF" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></g><g stroke="#0F172A" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 21 9 15 9"/></g></svg>`;
const ROTATE_CURSOR = `url("data:image/svg+xml;utf8,${encodeURIComponent(ROTATE_CURSOR_SVG)}") 8 8, grab`;

function shouldPlaceRotateKnobBelow(
  ecy: number,
  box: number,
  rotationDeg: number,
  displayScale: number
): boolean {
  const s = Math.max(0.25, displayScale);
  const rad = (rotationDeg * Math.PI) / 180;
  const topKnobY = ecy - (box * 0.5 + 26 / s) * Math.cos(rad);
  return topKnobY < 34;
}

function hitTestInteractiveEffect(
  x: number,
  y: number,
  eff: { effectId: string; size: number; x: number; y: number; rotation?: number },
  displayScale: number,
  isSelected: boolean
): { mode: 'move' | 'resize' | 'rotate'; cursor: string } | null {
  const { width, height } = getEffectDisplayDimensions(eff.effectId, eff.size, 1920, 1080);
  const halfW = width / 2;
  const halfH = height / 2;
  const ecx = 960 + eff.x * 1920;
  const ecy = 540 + eff.y * 1080;
  const rad = ((eff.rotation || 0) * Math.PI) / 180;
  const cos = Math.cos(-rad);
  const sin = Math.sin(-rad);
  const lx = (x - ecx) * cos - (y - ecy) * sin;
  const ly = (x - ecx) * sin + (y - ecy) * cos;

  const s = Math.max(0.25, displayScale);
  const edgeGrab = 10 / s; // ~10px CSS grab zone along any edge or corner

  if (isSelected) {
    // Check single rotation circle (above item, or below if near top edge)
    const knobBelow = shouldPlaceRotateKnobBelow(ecy, height, eff.rotation || 0, s);
    const knobLocalY = (knobBelow ? 1 : -1) * (halfH + 26 / s);
    if (Math.hypot(lx, ly - knobLocalY) <= 16 / s) {
      return { mode: 'rotate', cursor: ROTATE_CURSOR };
    }

    const absX = Math.abs(lx);
    const absY = Math.abs(ly);
    const onVertEdge = Math.abs(absX - halfW) <= edgeGrab && absY <= halfH + edgeGrab;
    const onHorizEdge = Math.abs(absY - halfH) <= edgeGrab && absX <= halfW + edgeGrab;

    if (onVertEdge || onHorizEdge) {
      const angleDeg = Math.round(((Math.atan2(ly, lx) * 180) / Math.PI + (eff.rotation || 0) + 360) % 180);
      let cursor = 'ew-resize';
      if (angleDeg >= 22.5 && angleDeg < 67.5) cursor = 'nwse-resize';
      else if (angleDeg >= 67.5 && angleDeg < 112.5) cursor = 'ns-resize';
      else if (angleDeg >= 112.5 && angleDeg < 157.5) cursor = 'nesw-resize';
      return { mode: 'resize', cursor };
    }
  }

  if (Math.abs(lx) <= halfW && Math.abs(ly) <= halfH) {
    return { mode: 'move', cursor: 'move' };
  }
  return null;
}

const formatVideoTime = (sec: number) => {
  if (!sec || !isFinite(sec)) return '00:00';
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }
  return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
};

// The canvas will now dynamically resize to its physical container dimensions

export const PreviewArea = ({ selectedSourceId, onSelectSource, isVisible = true }: Props) => {
  const { state: sceneState, activeScene, dispatch } = useScenes();
  const { isRecording } = useRecording();
  const { isStreaming } = useStreaming();
  const { isVCamActive } = useVirtualCamera();
  const shouldKeepPreviewRunning = isVisible || isRecording || isStreaming || isVCamActive;
  const { t } = useLanguage();
  const { state: timeState, getTimeStateForScene, setClockPos, setStopwatchPos, setTimerPos } = useTime();
  const sceneStateRef = useRef(sceneState);
  sceneStateRef.current = sceneState;
  const getTimeStateForSceneRef = useRef(getTimeStateForScene);
  getTimeStateForSceneRef.current = getTimeStateForScene;
  const lastThumbRenderMsRef = useRef(0);
  const lastThumbTickRef = useRef(0);
  const thumbCanvasMapRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const timeStateRef = useRef(timeState);
  useEffect(() => {
    timeStateRef.current = timeState;
  }, [timeState]);
  const generalSettingsRef = useRef<GeneralSettingsState>(loadGeneralSettings());
  const isWindowHiddenRef = useRef<boolean>(typeof document !== 'undefined' ? document.hidden : false);
  const decodeInFlightRef = useRef<Record<string, boolean>>({});
  const [draggingTimeOverlay, setDraggingTimeOverlay] = useState<'clock' | 'stopwatch' | 'timer' | null>(null);
  const dragStartTimeOverlay = useRef({ x: 0, y: 0, sourceX: 0, sourceY: 0 });
  const [selectedEffectId, setSelectedEffectId] = useState<string | null>(null);
  const selectedEffectIdRef = useRef<string | null>(null);
  selectedEffectIdRef.current = selectedEffectId;
  const effectDragRef = useRef<{
    mode: 'move' | 'resize' | 'rotate';
    instanceId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origSize: number;
    origRotation: number;
  } | null>(null);

  useEffect(() => {
    const onSelectEffect = (e: Event) => {
      const id = (e as CustomEvent).detail || null;
      setSelectedEffectId(id);
      if (id) onSelectSource(null);
    };
    window.addEventListener('mystudio-select-effect', onSelectEffect);
    return () => window.removeEventListener('mystudio-select-effect', onSelectEffect);
  }, [onSelectSource]);

  useEffect(() => {
    if (!selectedEffectId) return;
    const stillExists = activeScene?.selectedEffects?.some((ef) => ef.instanceId === selectedEffectId && ef.enabled);
    if (!stillExists) setSelectedEffectId(null);
  }, [activeScene, selectedEffectId]);

  // Two-finger trackpad rotate (macOS WebKit gesturestart / gesturechange)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let baseRotation = 0;

    const onGestureStart = (ev: any) => {
      const selId = selectedEffectIdRef.current;
      if (!selId) return;
      const sc = sceneStateRef.current.scenes.find((s) => s.id === sceneStateRef.current.activeSceneId);
      const ef = sc?.selectedEffects?.find((item) => item.instanceId === selId && item.enabled);
      if (!ef) return;
      ev.preventDefault?.();
      baseRotation = ef.rotation || 0;
    };

    const onGestureChange = (ev: any) => {
      const selId = selectedEffectIdRef.current;
      if (!selId || typeof ev.rotation !== 'number') return;
      const sc = sceneStateRef.current.scenes.find((s) => s.id === sceneStateRef.current.activeSceneId);
      if (!sc?.selectedEffects) return;
      ev.preventDefault?.();
      const nextRot = Math.round(baseRotation + ev.rotation);
      dispatch({
        type: 'SET_SCENE_EFFECTS',
        payload: {
          sceneId: sc.id,
          selectedEffects: sc.selectedEffects.map((item) =>
            item.instanceId === selId ? { ...item, rotation: nextRot } : item
          ),
        },
      });
    };

    canvas.addEventListener('gesturestart', onGestureStart as EventListener, { passive: false });
    canvas.addEventListener('gesturechange', onGestureChange as EventListener, { passive: false });
    return () => {
      canvas.removeEventListener('gesturestart', onGestureStart as EventListener);
      canvas.removeEventListener('gesturechange', onGestureChange as EventListener);
    };
  }, [dispatch]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lowerThirdAnimRef = useRef<Record<string, { progress: number; displayTheme: string; targetTheme: string }>>({});
  const lastTimeRef = useRef<number>(performance.now());
  const scrollOffsetsRef = useRef<Record<string, number>>({});
  
  // Cache for the latest hardware frames and loaded static images
  const frameCache = useRef<Record<string, ImageBitmap | HTMLImageElement | HTMLCanvasElement | HTMLVideoElement>>({});
  const frameQueueRef = useRef<Record<string, ImageBitmap[]>>({});
  
  // Track currently active IPC streams to avoid duplicate starts/stops
  const activeStreams = useRef<Set<string>>(new Set());
  const sharedCamReleaseRef = useRef<Record<string, () => void>>({});

  // Interaction State
  // Interaction State
  const [interactionMode, setInteractionMode] = useState<string | null>(null);
  const [cursorStyle, setCursorStyle] = useState('default');
  const [isPdfHovered, setIsPdfHovered] = useState(false);
  const [playingSources, setPlayingSources] = useState<Set<string>>(new Set());
  const [youtubeState, setYoutubeState] = useState<Record<string, { currentTime: number; duration: number; seekStart: number; seekEnd: number; playing: boolean; muted: boolean; volume: number; playbackRate: number; loop: boolean; isLive: boolean; isAtLiveEdge: boolean; adShowing: boolean }>>({});
  const [webState, setWebState] = useState<Record<string, { url: string; title: string; canGoBack: boolean; canGoForward: boolean; muted: boolean; loading: boolean }>>({});
  const [editingYtSourceId, setEditingYtSourceId] = useState<string | null>(null);
  const [editingYtUrl, setEditingYtUrl] = useState('');
  const [editingWebSourceId, setEditingWebSourceId] = useState<string | null>(null);
  const [editingWebUrl, setEditingWebUrl] = useState('');
  const [interactingWebId, setInteractingWebId] = useState<string | null>(null);
  const [, setVideoTick] = useState(0);
  const [sourceStatuses, setSourceStatuses] = useState<Record<string, SourceStatusInfo>>({});
  const sourceStatusesRef = useRef<Record<string, SourceStatusInfo>>({});
  const [sourceRetryTick, setSourceRetryTick] = useState(0);
  const [faceEffectBanner, setFaceEffectBanner] = useState<'no-face' | 'failed' | null>(null);
  const faceBannerRef = useRef<'no-face' | 'failed' | null>(null);
  const noFaceSinceRef = useRef<number | null>(null);
  const rejectedFaceBannerUntilRef = useRef<number>(0);

  useEffect(() => {
    const onFaceErr = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: 'no-face' | 'failed' }>).detail;
      const errType = detail?.type === 'failed' ? 'failed' : 'no-face';
      rejectedFaceBannerUntilRef.current = performance.now() + 3000;
      faceBannerRef.current = errType;
      setFaceEffectBanner(errType);
    };
    window.addEventListener('mystudio-face-effect-error', onFaceErr);
    return () => window.removeEventListener('mystudio-face-effect-error', onFaceErr);
  }, []);

  const setSourceStatus = useCallback((sourceId: string, info: SourceStatusInfo | null) => {
    const prev = sourceStatusesRef.current[sourceId];
    if (!info) {
      if (!prev) return;
      const next = { ...sourceStatusesRef.current };
      delete next[sourceId];
      sourceStatusesRef.current = next;
      setSourceStatuses(next);
      window.dispatchEvent(new CustomEvent('mystudio-source-status-changed', { detail: next }));
      return;
    }
    if (
      prev &&
      prev.status === info.status &&
      prev.message === info.message &&
      prev.actionType === info.actionType &&
      prev.fileName === info.fileName
    ) {
      return;
    }
    const next = { ...sourceStatusesRef.current, [sourceId]: info };
    sourceStatusesRef.current = next;
    setSourceStatuses(next);
    window.dispatchEvent(new CustomEvent('mystudio-source-status-changed', { detail: next }));
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onYouTubeFrame) return;
    const unsub = window.electronAPI.onYouTubeFrame((sourceId, jpegBytes) => {
      const blob = new Blob([jpegBytes as any], { type: 'image/jpeg' });
      createImageBitmap(blob).then(bitmap => {
        const prev = frameCache.current[sourceId];
        if (prev && typeof (prev as ImageBitmap).close === 'function') {
          (prev as ImageBitmap).close();
        }
        frameCache.current[sourceId] = bitmap;
      }).catch(() => {});
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onWebFrame) return;
    const unsub = window.electronAPI.onWebFrame((sourceId, frameBytes) => {
      const blob = new Blob([frameBytes as any], { type: 'image/png' });
      createImageBitmap(blob).then(bitmap => {
        const prev = frameCache.current[sourceId];
        if (prev && typeof (prev as ImageBitmap).close === 'function') {
          (prev as ImageBitmap).close();
        }
        frameCache.current[sourceId] = bitmap;
      }).catch(() => {});
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onWebStatus) return;
    const unsub = window.electronAPI.onWebStatus((sourceId, status) => {
      setWebState(prev => ({
        ...prev,
        [sourceId]: {
          url: status.url || '',
          title: status.title || '',
          canGoBack: !!status.canGoBack,
          canGoForward: !!status.canGoForward,
          muted: !!status.muted,
          loading: !!status.loading
        }
      }));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onYouTubeStatus) return;
    const unsub = window.electronAPI.onYouTubeStatus((sourceId, status) => {
      setYoutubeState(prev => ({
        ...prev,
        [sourceId]: {
          currentTime: status.currentTime || 0,
          duration: status.duration || 0,
          seekStart: status.seekStart || 0,
          seekEnd: status.seekEnd || status.duration || 0,
          playing: !status.paused,
          muted: !!status.muted,
          volume: typeof status.volume === 'number' ? status.volume : 1,
          playbackRate: status.playbackRate || 1,
          loop: !!status.loop,
          isLive: !!status.isLive,
          isAtLiveEdge: !!status.isAtLiveEdge,
          adShowing: !!status.adShowing
        }
      }));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onWebFrame) return;
    const unsub = window.electronAPI.onWebFrame((sourceId, frameBytes) => {
      const blob = new Blob([frameBytes as any], { type: 'image/png' });
      createImageBitmap(blob).then(bitmap => {
        const prev = frameCache.current[sourceId];
        if (prev && typeof (prev as ImageBitmap).close === 'function') {
          (prev as ImageBitmap).close();
        }
        frameCache.current[sourceId] = bitmap;
      }).catch(() => {});
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!window.electronAPI?.onWebStatus) return;
    const unsub = window.electronAPI.onWebStatus((sourceId, status) => {
      setWebState(prev => ({
        ...prev,
        [sourceId]: {
          url: status.url || '',
          title: status.title || '',
          canGoBack: !!status.canGoBack,
          canGoForward: !!status.canGoForward,
          muted: !!status.muted,
          loading: !!status.loading
        }
      }));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isPdfHovered) return;
    const id = window.setInterval(() => setVideoTick(t => t + 1), 250);
    return () => clearInterval(id);
  }, [isPdfHovered]);

  useEffect(() => {
    if (!interactingWebId) return;
    const src = activeScene?.sources.find(s => s.id === selectedSourceId);
    if (!src || src.id !== interactingWebId || src.type !== 'web') {
      setInteractingWebId(null);
    }
  }, [interactingWebId, selectedSourceId, activeScene]);
  const [canvasLayout, setCanvasLayout] = useState({ scale: 1, offsetX: 0, offsetY: 0 });
  const [isShutterAnimating, setIsShutterAnimating] = useState(false);
  const dragStart = useRef({ x: 0, y: 0, sourceX: 0, sourceY: 0, sourceWidth: 0, sourceHeight: 0 });
  
  const drawingRef = useRef<{ isDrawing: boolean, currentPathId: string | null, activeSourceId: string | null, activePoints: {x: number, y: number}[] }>({ isDrawing: false, currentPathId: null, activeSourceId: null, activePoints: [] });

  // Track canvas layout for overlay positioning
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const rect = canvas.getBoundingClientRect();
      const physicalWidth = rect.width;
      const physicalHeight = rect.height;
      const scaleX = physicalWidth / 1920;
      const scaleY = physicalHeight / 1080;
      const scale = Math.min(scaleX, scaleY);
      const offsetX = (physicalWidth - 1920 * scale) / 2;
      const offsetY = (physicalHeight - 1080 * scale) / 2;
      setCanvasLayout({ scale, offsetX, offsetY });
    });
    observer.observe(canvas);
    
    // Prevent default browser zoom on pinch
    const handleNativeWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
      }
    };
    canvas.addEventListener('wheel', handleNativeWheel, { passive: false });
    
    return () => {
      observer.disconnect();
      canvas.removeEventListener('wheel', handleNativeWheel);
    };
  }, []);

  // Handle shutter animation event from Controls
  useEffect(() => {
    const handleShutter = () => {
      setIsShutterAnimating(true);
      setTimeout(() => setIsShutterAnimating(false), 300); // 300ms matches the CSS animation duration
    };
    window.addEventListener('play-shutter-animation', handleShutter);
    return () => window.removeEventListener('play-shutter-animation', handleShutter);
  }, []);

  // Auto-advance playing sources
  useEffect(() => {
    if (playingSources.size === 0 || !activeScene) return;
    
    const interval = setInterval(() => {
      playingSources.forEach(sourceId => {
        const source = activeScene.sources.find(s => s.id === sourceId);
        if (!source) return;
        
        if (source.type === 'pdf') {
          if (source.currentPage && source.totalPages && source.currentPage < source.totalPages) {
            dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId, updates: { currentPage: source.currentPage + 1, scrollOffset: 0 } } });
          } else if (source.currentPage === source.totalPages) {
            setPlayingSources(prev => { const n = new Set(prev); n.delete(sourceId); return n; });
          }
        } else if (source.type === 'powerpoint') {
          window.electronAPI.nextPowerPointSlide(sourceId);
        }
      });
    }, 3000);
    
    return () => clearInterval(interval);
  }, [playingSources, activeScene, dispatch]);

  // Track General Settings changes & window hidden state for Keep Sources / Async / Logo
  useEffect(() => {
    const syncMediaTracksForVisibility = () => {
      const shouldPause = isWindowHiddenRef.current && !generalSettingsRef.current.keepSources;
      Object.values(frameCache.current).forEach((entry) => {
        if (entry instanceof HTMLVideoElement && entry.srcObject instanceof MediaStream) {
          entry.srcObject.getVideoTracks().forEach((track) => {
            track.enabled = !shouldPause;
          });
          if (shouldPause) {
            if (!entry.paused) entry.pause();
          } else if (entry.paused) {
            entry.play().catch(() => {});
          }
        }
      });
    };

    hydrateGeneralSettings().then((loaded) => {
      generalSettingsRef.current = loaded;
      syncMediaTracksForVisibility();
    }).catch(() => {});

    const handleSettingsChanged = (e: Event) => {
      const detail = (e as CustomEvent<GeneralSettingsState>).detail;
      generalSettingsRef.current = detail || loadGeneralSettings();
      syncMediaTracksForVisibility();
    };

    const handleDomVisibility = () => {
      isWindowHiddenRef.current = document.hidden;
      syncMediaTracksForVisibility();
      window.dispatchEvent(new CustomEvent('mystudio-window-visibility'));
    };

    window.addEventListener(GENERAL_SETTINGS_EVENT, handleSettingsChanged);
    document.addEventListener('visibilitychange', handleDomVisibility);
    (window as any).electronAPI?.onWindowVisibilityChange?.((hidden: boolean) => {
      isWindowHiddenRef.current = hidden;
      syncMediaTracksForVisibility();
      window.dispatchEvent(new CustomEvent('mystudio-window-visibility'));
    });

    return () => {
      window.removeEventListener(GENERAL_SETTINGS_EVENT, handleSettingsChanged);
      document.removeEventListener('visibilitychange', handleDomVisibility);
    };
  }, []);

  const decodeNativeFrame = async (
    sourceId: string,
    buffer: Uint8Array,
    width: number,
    height: number
  ) => {
    if (isWindowHiddenRef.current && !generalSettingsRef.current.keepSources) return;
    if (generalSettingsRef.current.asyncFrame && decodeInFlightRef.current[sourceId]) return;

    decodeInFlightRef.current[sourceId] = true;
    try {
      const rgba = new Uint8ClampedArray(buffer.length);
      const source32 = new Uint32Array(buffer.buffer, buffer.byteOffset, buffer.byteLength / 4);
      const dest32 = new Uint32Array(rgba.buffer);
      for (let i = 0; i < source32.length; i++) {
        const p = source32[i];
        dest32[i] = (p & 0xFF00FF00) | ((p & 0x00FF0000) >> 16) | ((p & 0x000000FF) << 16);
      }
      const imgData = new ImageData(rgba, width, height);
      const bmp = await createImageBitmap(imgData);

      const bufMode = generalSettingsRef.current.hwBufferMode;
      if (bufMode === 'Single Buffer') {
        const prev = frameCache.current[sourceId];
        if (prev && typeof ImageBitmap !== 'undefined' && prev instanceof ImageBitmap) {
          prev.close();
        }
        const pending = frameQueueRef.current[sourceId];
        if (pending && pending.length > 0) {
          pending.forEach(b => b.close());
          frameQueueRef.current[sourceId] = [];
        }
        frameCache.current[sourceId] = bmp;
      } else {
        const maxBackBuffers = bufMode === 'Triple Buffer' ? 2 : 1;
        const queue = frameQueueRef.current[sourceId] || [];
        while (queue.length >= maxBackBuffers) {
          const dropped = queue.shift();
          dropped?.close();
        }
        queue.push(bmp);
        frameQueueRef.current[sourceId] = queue;
        if (!frameCache.current[sourceId]) {
          frameCache.current[sourceId] = queue.shift()!;
        }
      }
      setSourceStatus(sourceId, null);
    } finally {
      decodeInFlightRef.current[sourceId] = false;
    }
  };

  // 1. Keep Capture Streams, Videos, Screens & PDFs alive across ALL presets
  useEffect(() => {
    if (!sceneState.scenes.length) return;

    const neededStreams = new Set<string>();

    // Mute inactive preset videos so only the active preset plays sound
    sceneState.scenes.forEach(scene => {
      const isSceneActive = scene.id === activeScene?.id;
      scene.sources.forEach(source => {
        if (isVideoSource(source)) {
          const cached = frameCache.current[source.id];
          if (cached && cached instanceof HTMLVideoElement) {
            cached.muted = !isSceneActive;
          }
        }
      });
    });

    // Start needed streams and load images/PDFs for ALL scenes
    sceneState.scenes.forEach(scene => {
      const isSceneActive = scene.id === activeScene?.id;
      scene.sources.forEach(source => {
        const sceneId = scene.id;
      if (source.type === 'camera') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          const startCameraFlow = async () => {
            let targetDeviceId = source.deviceId;
            try {
              const available = await window.electronAPI.getCameras();
              if (available && available.length > 0) {
                const resolved = resolveCameraDevice(
                  source.deviceId,
                  (source as any).deviceName || source.name,
                  available
                );
                if (resolved.deviceId && resolved.deviceId !== source.deviceId) {
                  targetDeviceId = resolved.deviceId;
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId,
                      sourceId: source.id,
                      updates: {
                        deviceId: resolved.deviceId,
                        ...(resolved.deviceName ? { deviceName: resolved.deviceName } : {}),
                      } as any,
                    },
                  });
                }
              }
            } catch {
              // ignore enumeration error and try saved deviceId
            }

            const startWebRtcCamera = () => {
              // Use shared camera pool so switching presets never stops/restarts a camera used by another preset
              const release = acquireCameraThumbnailVideo(targetDeviceId, (video) => {
                if (!activeStreams.current.has(source.id)) return;
                if (video) {
                  frameCache.current[source.id] = video;
                  setSourceStatus(source.id, null);
                } else {
                  navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: targetDeviceId ? { deviceId: { exact: targetDeviceId } } : true,
                  }).catch((err) => {
                    activeStreams.current.delete(source.id);
                    if (isPermissionError(err)) {
                      setSourceStatus(source.id, {
                        status: 'permission_denied',
                        message: `Camera permission needed (${source.name})`,
                        actionType: 'open_camera_privacy',
                      });
                    } else {
                      setSourceStatus(source.id, {
                        status: 'unavailable',
                        message: `Camera unavailable: ${source.name}`,
                        actionType: 'retry',
                      });
                    }
                  });
                }
              });
              sharedCamReleaseRef.current[source.id] = release;
            };

            window.electronAPI.startCamera(targetDeviceId, source.id).then(started => {
              if (started) {
                window.electronAPI.onVideoFrame(source.id, (buffer, width, height) => {
                  decodeNativeFrame(source.id, buffer, width, height);
                });
                // Watchdog: if native engine delivers no frame within 2.5s, fall back to WebRTC
                window.setTimeout(() => {
                  if (activeStreams.current.has(source.id) && !frameCache.current[source.id]) {
                    window.electronAPI.removeVideoFrameListener(source.id);
                    window.electronAPI.stopCamera(source.id).catch(() => {});
                    startWebRtcCamera();
                  }
                }, 2500);
              } else {
                startWebRtcCamera();
              }
            }).catch(() => {
              startWebRtcCamera();
            });
          };
          startCameraFlow();
        }
      } else if (source.type === 'screen') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          const isWindowOrArea = source.captureMode === 'window' || source.captureMode === 'area';
          const startWebRtcScreen = async () => {
            try {
              let stream: MediaStream | null = null;
              let lastErr: unknown = null;
              const targetLookupId = source.captureMode === 'window' && source.windowSourceId
                ? source.windowSourceId
                : source.displayId;
              const screenSourceId = window.electronAPI.getScreenSourceId
                ? await window.electronAPI.getScreenSourceId(targetLookupId).catch((e) => { lastErr = e; return null; })
                : targetLookupId;
              if (screenSourceId) {
                try {
                  const mandatory: any = {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: screenSourceId,
                    maxWidth: 3840,
                    maxHeight: 2160
                  };
                  if (source.captureMode !== 'window') {
                    mandatory.minWidth = 1280;
                    mandatory.minHeight = 720;
                  }
                  const constraints: any = {
                    audio: false,
                    video: { mandatory }
                  };
                  stream = await navigator.mediaDevices.getUserMedia(constraints);
                } catch (e) {
                  lastErr = e;
                  console.warn('getUserMedia desktop capture failed, falling back to getDisplayMedia', e);
                }
              }
              if (!stream && navigator.mediaDevices.getDisplayMedia) {
                try {
                  stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
                } catch (e) {
                  lastErr = e;
                }
              }
              if (stream) {
                const video = document.createElement('video');
                video.srcObject = stream;
                video.muted = true;
                video.playsInline = true;
                await video.play();
                frameCache.current[source.id] = video;
                setSourceStatus(source.id, null);
              } else {
                activeStreams.current.delete(source.id);
                const permDenied = isPermissionError(lastErr) || (window.electronAPI?.platform === 'darwin' && !screenSourceId);
                setSourceStatus(source.id, permDenied
                  ? {
                      status: 'permission_denied',
                      message: 'Screen Recording permission needed',
                      actionType: 'open_screen_privacy',
                    }
                  : {
                      status: 'unavailable',
                      message: `Screen source unavailable (${source.name})`,
                      actionType: 'retry',
                    });
              }
            } catch (err) {
              console.error('Screen capture WebRTC fallback error:', err);
              activeStreams.current.delete(source.id);
              setSourceStatus(source.id, isPermissionError(err)
                ? {
                    status: 'permission_denied',
                    message: 'Screen Recording permission needed',
                    actionType: 'open_screen_privacy',
                  }
                : {
                    status: 'unavailable',
                    message: `Screen source unavailable (${source.name})`,
                    actionType: 'retry',
                  });
            }
          };

          const startNative = isWindowOrArea
            ? Promise.resolve(false)
            : window.electronAPI.startScreen(source.displayId, source.id);
          startNative.then(async started => {
            if (started) {
              window.electronAPI.onVideoFrame(source.id, (buffer, width, height) => {
                decodeNativeFrame(source.id, buffer, width, height);
              });
              window.setTimeout(() => {
                if (activeStreams.current.has(source.id) && !frameCache.current[source.id]) {
                  window.electronAPI.removeVideoFrameListener(source.id);
                  window.electronAPI.stopScreen(source.id).catch(() => {});
                  startWebRtcScreen();
                }
              }, 2500);
            } else {
              startWebRtcScreen();
            }
          }).catch(() => {
            startWebRtcScreen();
          });
        }
      } else if (source.type === 'powerpoint') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          if (!source.file) {
            activeStreams.current.delete(source.id);
            setSourceStatus(source.id, {
              status: 'missing',
              message: `Missing file: ${source.name || 'Presentation'}`,
              fileName: source.name || 'Presentation',
              actionType: 'locate',
            });
          } else {
            window.electronAPI.startPowerPoint(source.id, source.file).then((windowId: string | null) => {
              if (windowId) {
                const attachStream = (stream: MediaStream) => {
                  const video = document.createElement('video');
                  video.srcObject = stream;
                  video.muted = true;
                  video.play();
                  frameCache.current[source.id] = video;
                  setSourceStatus(source.id, null);
                };

                navigator.mediaDevices.getDisplayMedia({
                  audio: false,
                  video: {
                    cursor: 'never',
                    width: { ideal: 1920 },
                    height: { ideal: 1080 }
                  } as any
                }).then(attachStream).catch(() => {
                  navigator.mediaDevices.getUserMedia({
                    audio: false,
                    video: {
                      mandatory: {
                        chromeMediaSource: 'desktop',
                        chromeMediaSourceId: windowId,
                        minWidth: 1280, maxWidth: 1920,
                        minHeight: 720, maxHeight: 1080
                      }
                    } as any
                  }).then(attachStream).catch((err) => {
                    console.error(err);
                    activeStreams.current.delete(source.id);
                    setSourceStatus(source.id, {
                      status: 'unavailable',
                      message: `PowerPoint window unavailable (${getFileBaseName(source.file, source.name)})`,
                      fileName: getFileBaseName(source.file, source.name),
                      actionType: 'retry',
                    });
                  });
                });
              } else {
                activeStreams.current.delete(source.id);
                const fileName = getFileBaseName(source.file, source.name || 'Presentation');
                setSourceStatus(source.id, {
                  status: 'missing',
                  message: `Missing file: ${fileName}`,
                  fileName,
                  actionType: 'locate',
                });
              }
            }).catch((err) => {
              console.error(err);
              activeStreams.current.delete(source.id);
              const fileName = getFileBaseName(source.file, source.name || 'Presentation');
              setSourceStatus(source.id, {
                status: 'missing',
                message: `Missing file: ${fileName}`,
                fileName,
                actionType: 'locate',
              });
            });
          }
        }
      } else if (source.type === 'image') {
        neededStreams.add(source.id);
        if (!frameCache.current[source.id]) {
          const isVideo = /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test(source.filePath || '');
          const fileName = getFileBaseName(source.filePath, source.name || (isVideo ? 'Video' : 'Image'));
          if (!source.filePath) {
            setSourceStatus(source.id, {
              status: 'missing',
              message: `Missing file: ${fileName}`,
              fileName,
              actionType: 'locate',
            });
          } else {
            if (isVideo) activeStreams.current.add(source.id);
            window.electronAPI.readImageFile(source.filePath).then(dataUrl => {
              if (!dataUrl) {
                activeStreams.current.delete(source.id);
                setSourceStatus(source.id, {
                  status: 'missing',
                  message: `Missing file: ${fileName}`,
                  fileName,
                  actionType: 'locate',
                });
                return;
              }
              if (isVideo) {
                const video = document.createElement('video');
                video.src = dataUrl;
                video.loop = source.videoLoop ?? true;
                video.playbackRate = source.videoSpeed ?? 1;
                video.muted = !isSceneActive || Boolean(source.videoMuted);
                video.playsInline = true;
                const volPct = source.videoVolume ?? 1;
                const volDb = volPct <= 0 ? -60 : 20 * Math.log10(Math.max(0.001, volPct));
                audioEngine.addMediaElementInput(
                  source.id,
                  video,
                  volDb,
                  Boolean(source.videoMuted),
                  source.name || 'Video Source',
                  Boolean(source.videoMonitor)
                );
                video.onloadeddata = () => {
                  const startSec = Math.max(0, source.videoStartSec ?? 0);
                  if (startSec > 0 && Number.isFinite(video.duration)) {
                    try { video.currentTime = Math.min(startSec, video.duration); } catch {}
                  }
                  if (source.videoAutoplay !== false) {
                    video.play().catch(console.error);
                  }
                  frameCache.current[source.id] = video;
                  setSourceStatus(source.id, null);
                };
                video.onerror = () => {
                  activeStreams.current.delete(source.id);
                  setSourceStatus(source.id, {
                    status: 'missing',
                    message: `Missing file: ${fileName}`,
                    fileName,
                    actionType: 'locate',
                  });
                };
              } else {
                const img = new Image();
                img.onload = () => {
                  frameCache.current[source.id] = img;
                  setSourceStatus(source.id, null);
                };
                img.onerror = () => {
                  setSourceStatus(source.id, {
                    status: 'missing',
                    message: `Missing file: ${fileName}`,
                    fileName,
                    actionType: 'locate',
                  });
                };
                img.src = dataUrl;
              }
            }).catch(() => {
              activeStreams.current.delete(source.id);
              setSourceStatus(source.id, {
                status: 'missing',
                message: `Missing file: ${fileName}`,
                fileName,
                actionType: 'locate',
              });
            });
          }
        }
      } else if (source.type === 'youtube') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          window.electronAPI.startYouTube?.(source.id, (source as any).url);
          setYoutubeState(prev => ({
            ...prev,
            [source.id]: { currentTime: 0, duration: 0, seekStart: 0, seekEnd: 0, playing: true, muted: false, volume: 1, playbackRate: 1, loop: false, isLive: false, isAtLiveEdge: false, adShowing: false }
          }));
        }
      } else if (source.type === 'web') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          window.electronAPI.startWeb?.(source.id, (source as any).url);
          setWebState(prev => ({
            ...prev,
            [source.id]: { url: (source as any).url || '', title: '', canGoBack: false, canGoForward: false, muted: false, loading: true }
          }));
        }
      } else if (source.type === 'pdf') {
        neededStreams.add(source.id);
        const zoom = source.zoom || 1;
        const visiblePagesCount = Math.max(2, Math.ceil(1 / zoom) + 1);
        const pagesToLoad: number[] = [];
        const startPage = source.currentPage || 1;
        
        for (let i = -1; i <= visiblePagesCount; i++) {
          const p = startPage + i;
          if (p >= 1 && p <= (source.totalPages || 1)) {
            pagesToLoad.push(p);
          }
        }
        
        pagesToLoad.forEach(pageNum => {
          const cacheKey = `${source.id}_${pageNum}`;
          if (!frameCache.current[cacheKey] && source.file) {
            frameCache.current[cacheKey] = document.createElement('canvas'); // Set temporary flag
            
            const loadPage = (base64Data: string) => {
              getPdfPageAsCanvas(source.id, base64Data, pageNum).then(result => {
                if (result) {
                  frameCache.current[cacheKey] = result.canvas;
                  if (source.totalPages !== result.totalPages) {
                    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId, sourceId: source.id, updates: { totalPages: result.totalPages } } });
                  }
                } else {
                  delete frameCache.current[cacheKey];
                }
              }).catch(() => {
                delete frameCache.current[cacheKey];
              });
            };

            if (hasPdfCached(source.id)) {
              setSourceStatus(source.id, null);
              loadPage(""); // Empty string is ignored by getPdfPageAsCanvas if already cached
            } else {
              window.electronAPI.readDocumentFile(source.file).then(base64Data => {
                if (base64Data) {
                  setSourceStatus(source.id, null);
                  loadPage(base64Data);
                } else {
                  delete frameCache.current[cacheKey];
                  const fileName = getFileBaseName(source.file, source.name || 'PDF');
                  setSourceStatus(source.id, {
                    status: 'missing',
                    message: `Missing file: ${fileName}`,
                    fileName,
                    actionType: 'locate',
                  });
                }
              }).catch(() => {
                delete frameCache.current[cacheKey];
                const fileName = getFileBaseName(source.file, source.name || 'PDF');
                setSourceStatus(source.id, {
                  status: 'missing',
                  message: `Missing file: ${fileName}`,
                  fileName,
                  actionType: 'locate',
                });
              });
            }
          }
        });
      }
      });
    });

    // Cleanup unused streams (only when removed from ALL presets)
    activeStreams.current.forEach(sourceId => {
      if (!neededStreams.has(sourceId)) {
        window.electronAPI.removeVideoFrameListener(sourceId);
        window.electronAPI.stopCamera(sourceId).catch(() => {});
        window.electronAPI.stopScreen(sourceId).catch(() => {});
        window.electronAPI.stopYouTube?.(sourceId).catch(() => {});
        window.electronAPI.stopWeb?.(sourceId).catch(() => {});
        audioEngine.removeExternalInput(sourceId);
        const cached = frameCache.current[sourceId];
        if (cached && typeof ImageBitmap !== 'undefined' && cached instanceof ImageBitmap) {
          cached.close();
        }
        if (sharedCamReleaseRef.current[sourceId]) {
          sharedCamReleaseRef.current[sourceId]();
          delete sharedCamReleaseRef.current[sourceId];
        } else if (cached && (cached as HTMLVideoElement).srcObject) {
          try {
            const stream = (cached as HTMLVideoElement).srcObject as MediaStream;
            stream.getTracks().forEach(track => track.stop());
            (cached as HTMLVideoElement).srcObject = null;
          } catch (e) {}
        } else if (typeof HTMLVideoElement !== 'undefined' && cached instanceof HTMLVideoElement) {
          try {
            cached.pause();
            cached.removeAttribute('src');
            cached.load();
          } catch {}
        }
        const queued = frameQueueRef.current[sourceId];
        if (queued && queued.length > 0) {
          queued.forEach(bmp => bmp.close());
        }
        delete frameQueueRef.current[sourceId];
        activeStreams.current.delete(sourceId);
        delete frameCache.current[sourceId];
      }
    });

  }, [sceneState.scenes, activeScene?.id, sourceRetryTick]); // Keep all presets alive across switches

  // PowerPoint auto-advance timers: stop immediately when a source is removed, hidden, or disabled.
  useEffect(() => {
    const timers: number[] = [];
    const activeSources = activeScene?.sources ?? [];
    for (const src of activeSources) {
      if (src.type !== 'powerpoint') continue;
      if (!shouldRunPptAutoAdvance(src)) continue;
      const intervalMs = Math.max(1000, Math.round((src.pptIntervalSec ?? 10) * 1000));
      const timerId = window.setInterval(() => {
        window.electronAPI?.nextPowerPointSlide?.(src.id);
      }, intervalMs);
      timers.push(timerId);
    }
    return () => {
      for (const id of timers) {
        window.clearInterval(id);
      }
    };
  }, [activeScene?.id, activeScene?.sources]);

  // Sync Video source playback settings (speed, loop, mute, volume, monitor, start/end) and controls
  useEffect(() => {
    const activeSources = activeScene?.sources ?? [];
    for (const src of activeSources) {
      if (!isVideoImageSource(src)) continue;
      const el = frameCache.current[src.id];
      if (!el || !(typeof HTMLVideoElement !== 'undefined' && el instanceof HTMLVideoElement)) continue;
      const imgSrc = src as any;
      const speed = Math.max(0.25, Math.min(4, Number(imgSrc.videoSpeed ?? 1)));
      if (Math.abs(el.playbackRate - speed) > 0.01) el.playbackRate = speed;
      el.loop = imgSrc.videoLoop !== false;
      const volPct = Math.max(0, Math.min(1, Number(imgSrc.videoVolume ?? 1)));
      const volDb = volPct <= 0 ? -60 : 20 * Math.log10(Math.max(0.001, volPct));
      audioEngine.setExternalInputVolume(src.id, volDb);
      audioEngine.setExternalInputMute(src.id, Boolean(imgSrc.videoMuted));
      audioEngine.setExternalInputMonitor(src.id, Boolean(imgSrc.videoMonitor));
    }

    const onVideoControl = (e: Event) => {
      const detail = (e as CustomEvent<{ sourceId: string; action: 'toggle-play' | 'restart' }>).detail;
      if (!detail) return;
      const el = frameCache.current[detail.sourceId];
      if (!el || !(typeof HTMLVideoElement !== 'undefined' && el instanceof HTMLVideoElement)) return;
      const src = activeScene?.sources.find((s) => s.id === detail.sourceId) as any;
      const startSec = Math.max(0, Number(src?.videoStartSec ?? 0));
      if (detail.action === 'restart') {
        try { el.currentTime = Number.isFinite(el.duration) ? Math.min(startSec, el.duration) : startSec; } catch {}
        el.play().catch(() => {});
      } else if (detail.action === 'toggle-play') {
        if (el.paused) el.play().catch(() => {});
        else el.pause();
      }
    };
    window.addEventListener('mystudio-video-control', onVideoControl);
    return () => window.removeEventListener('mystudio-video-control', onVideoControl);
  }, [activeScene?.id, activeScene?.sources]);

  // Enforce optional video start/end bounds cleanly during playback
  useEffect(() => {
    const id = window.setInterval(() => {
      const activeSources = activeScene?.sources ?? [];
      for (const src of activeSources) {
        if (!isVideoImageSource(src)) continue;
        const el = frameCache.current[src.id];
        if (!el || !(typeof HTMLVideoElement !== 'undefined' && el instanceof HTMLVideoElement)) continue;
        const imgSrc = src as any;
        const startSec = Math.max(0, Number(imgSrc.videoStartSec ?? 0));
        const endSec = typeof imgSrc.videoEndSec === 'number' && imgSrc.videoEndSec > startSec
          ? imgSrc.videoEndSec
          : 0;
        if (endSec > 0 && el.currentTime >= endSec) {
          if (imgSrc.videoLoop !== false) {
            try { el.currentTime = startSec; } catch {}
            if (el.paused && imgSrc.videoAutoplay !== false) el.play().catch(() => {});
          } else {
            el.pause();
          }
        }
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [activeScene?.id, activeScene?.sources]);

  // Sync Layout to Native Engine for Recording
  useEffect(() => {
    const syncLayout = () => {
      if (activeScene) {
        window.electronAPI.updateRecordingLayout(JSON.stringify(activeScene));
      }
    };
    
    // Sync on scene change
    syncLayout();

    // Resync when recording starts, in case the native engine resets its layout state
    window.addEventListener('recording-started', syncLayout);
    return () => window.removeEventListener('recording-started', syncLayout);
  }, [activeScene]);

  // Frontend MediaRecorder with crash-safe disk chunk streaming & live audioEngine mixer
  useEffect(() => {
    let mediaRecorder: MediaRecorder | null = null;
    let chunkQueue: Promise<void> = Promise.resolve();
    let writeFailed = false;
    let activeSettings: any = null;

    const emitWarning = (level: 'warn' | 'error', message: string) => {
      window.electronAPI?.writeLog?.(level === 'error' ? 'ERROR' : 'WARN', 'recording', message);
      window.dispatchEvent(new CustomEvent('recording-warning', { detail: { level, message } }));
    };

    const handleStart = async (e: Event) => {
      const customEvent = e as CustomEvent;
      const { settings, fullPath } = customEvent.detail || {};
      if (!settings || !fullPath || !canvasRef.current) return;

      writeFailed = false;
      activeSettings = settings;
      chunkQueue = Promise.resolve();

      try {
        if (!window.electronAPI?.streamRecordingStart) {
          throw new Error('Disk-streamed recording API is unavailable.');
        }

        const startRes = await window.electronAPI.streamRecordingStart(fullPath, settings);
        if (!startRes.ok) {
          emitWarning('error', `Recording failed to start: ${startRes.error || 'Could not create file.'}`);
          window.dispatchEvent(new Event('recording-stopped-error'));
          return;
        }

        // Capture canvas video track
        const canvasStream: MediaStream = (canvasRef.current as any).captureStream(settings.fps || 30);
        const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

        // Attach the live Web Audio master mixer output (all configured mics w/ device/volume/mute + playlist)
        const mixerStream = audioEngine.getMasterStream();
        const mixerAudioTracks = mixerStream ? mixerStream.getAudioTracks() : [];
        if (mixerAudioTracks.length > 0) {
          combinedTracks.push(...mixerAudioTracks);
        } else {
          emitWarning('warn', 'No active mixer audio tracks detected; recording video only.');
        }

        const stream = new MediaStream(combinedTracks);

        // Prioritize H.264/Opus, fallback cleanly to VP9
        let mimeType = 'video/webm;codecs=vp9';
        const candidates = [
          'video/webm;codecs=h264,opus',
          'video/webm;codecs=vp9,opus',
          'video/x-matroska;codecs=avc1',
          'video/webm;codecs=h264',
        ];
        for (const candidate of candidates) {
          if (MediaRecorder.isTypeSupported(candidate)) {
            mimeType = candidate;
            break;
          }
        }

        mediaRecorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: (settings.videoBitrateKbps || 3000) * 1000,
          audioBitsPerSecond: (settings.audioBitrateKbps || 128) * 1000,
        });

        // Stream each 1-second chunk directly to disk in strict order (NO RAM accumulation)
        mediaRecorder.ondataavailable = (event) => {
          if (!event.data || event.data.size === 0 || writeFailed) return;
          const blob = event.data;
          chunkQueue = chunkQueue.then(async () => {
            if (writeFailed) return;
            try {
              const ab = await blob.arrayBuffer();
              const res = await window.electronAPI.streamRecordingChunk?.(new Uint8Array(ab));
              if (res && !res.ok) {
                writeFailed = true;
                emitWarning('error', `Recording stopped (disk error): ${res.error || 'Write failed.'}`);
                if (mediaRecorder && mediaRecorder.state !== 'inactive') {
                  mediaRecorder.stop();
                }
              }
            } catch (err) {
              writeFailed = true;
              emitWarning('error', `Recording write error: ${err instanceof Error ? err.message : String(err)}`);
            }
          });
        };

        mediaRecorder.onstop = async () => {
          await chunkQueue;
          try {
            const stopRes = await window.electronAPI.streamRecordingStop?.(activeSettings);
            if (stopRes?.ok) {
              window.dispatchEvent(
                new CustomEvent('recording-stopped-successfully', {
                  detail: { filePath: activeSettings.filePath },
                })
              );
            } else {
              emitWarning('error', `Recording could not be finalized: ${stopRes?.error || 'Unknown error.'}`);
              window.dispatchEvent(new Event('recording-stopped-error'));
            }
          } catch (err) {
            emitWarning('error', `Recording finalization error: ${err instanceof Error ? err.message : String(err)}`);
            window.dispatchEvent(new Event('recording-stopped-error'));
          }
        };

        mediaRecorder.start(1000);
      } catch (err) {
        emitWarning('error', `Failed to start recording: ${err instanceof Error ? err.message : String(err)}`);
        window.dispatchEvent(new Event('recording-stopped-error'));
      }
    };

    const handleStop = () => {
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
    };

    const handlePause = () => {
      if (mediaRecorder && mediaRecorder.state === 'recording') {
        mediaRecorder.pause();
      }
    };

    const handleResume = () => {
      if (mediaRecorder && mediaRecorder.state === 'paused') {
        mediaRecorder.resume();
      }
    };

    window.addEventListener('recording-started', handleStart);
    window.addEventListener('recording-stopped', handleStop);
    window.addEventListener('recording-paused', handlePause);
    window.addEventListener('recording-resumed', handleResume);

    return () => {
      window.removeEventListener('recording-started', handleStart);
      window.removeEventListener('recording-stopped', handleStop);
      window.removeEventListener('recording-paused', handlePause);
      window.removeEventListener('recording-resumed', handleResume);
      if (mediaRecorder && mediaRecorder.state !== 'inactive') {
        mediaRecorder.stop();
      }
    };
  }, []);

  // Independent Streaming MediaRecorder (feeds LGPL v3 FFmpeg RTMP without affecting Recording)
  useEffect(() => {
    let streamRecorder: MediaRecorder | null = null;
    let streamQueue: Promise<void> = Promise.resolve();
    let streamActive = false;

    const stopStreamRecorder = () => {
      streamActive = false;
      if (streamRecorder && streamRecorder.state !== 'inactive') {
        try { streamRecorder.stop(); } catch {}
      }
      streamRecorder = null;
    };

    const startStreamRecorder = (detail: any) => {
      stopStreamRecorder();
      if (!canvasRef.current || !window.electronAPI?.pushFfmpegStreamChunk) return;

      const fps = detail?.fps || 30;
      const vBps = (detail?.videoBitrateKbps || 3000) * 1000;
      const aBps = (detail?.audioBitrateKbps || 128) * 1000;

      const canvasStream: MediaStream = (canvasRef.current as any).captureStream(fps);
      const tracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];
      const mixerStream = audioEngine.getMasterStream();
      if (mixerStream) {
        tracks.push(...mixerStream.getAudioTracks());
      }

      const candidates = [
        'video/webm;codecs=h264,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=h264',
        'video/webm;codecs=vp9',
      ];
      let mimeType = 'video/webm;codecs=vp9';
      for (const c of candidates) {
        if (MediaRecorder.isTypeSupported(c)) {
          mimeType = c;
          break;
        }
      }

      streamActive = true;
      streamQueue = Promise.resolve();
      const rec = new MediaRecorder(new MediaStream(tracks), {
        mimeType,
        videoBitsPerSecond: vBps,
        audioBitsPerSecond: aBps,
      });
      streamRecorder = rec;

      rec.ondataavailable = (ev) => {
        if (!ev.data || ev.data.size === 0 || !streamActive || streamRecorder !== rec) return;
        const blob = ev.data;
        streamQueue = streamQueue.then(async () => {
          if (!streamActive || streamRecorder !== rec) return;
          try {
            const ab = await blob.arrayBuffer();
            await window.electronAPI.pushFfmpegStreamChunk?.(new Uint8Array(ab));
          } catch {}
        });
      };

      rec.start(500);
    };

    const onStart = (e: Event) => startStreamRecorder((e as CustomEvent).detail);
    const onRestart = (e: Event) => startStreamRecorder((e as CustomEvent).detail);
    const onStop = () => stopStreamRecorder();

    window.addEventListener('streaming-recorder-start', onStart);
    window.addEventListener('streaming-recorder-restart', onRestart);
    window.addEventListener('streaming-recorder-stop', onStop);
    return () => {
      window.removeEventListener('streaming-recorder-start', onStart);
      window.removeEventListener('streaming-recorder-restart', onRestart);
      window.removeEventListener('streaming-recorder-stop', onStop);
      stopStreamRecorder();
    };
  }, []);

  // 2. Compositor Loop
  useEffect(() => {
    void initMagicEffectsLibrary();
    let animationId: number;
    let backgroundTimerId: ReturnType<typeof setInterval> | null = null;
    
    const renderSceneToContext = (
      targetScene: typeof activeScene,
      ctx: CanvasRenderingContext2D,
      physicalWidth: number,
      physicalHeight: number,
      dt: number,
      now: number,
      isThumbnail: boolean
    ) => {
      if (!targetScene || physicalWidth <= 0 || physicalHeight <= 0) return;

      ctx.clearRect(0, 0, physicalWidth, physicalHeight);
      ctx.save();

      // --- Coordinate Space Setup (1920x1080) ---
      const scaleX = physicalWidth / 1920;
      const scaleY = physicalHeight / 1080;
      const scale = Math.min(scaleX, scaleY);
      const offsetX = (physicalWidth - 1920 * scale) / 2;
      const offsetY = (physicalHeight - 1080 * scale) / 2;

      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      // Clean dark background (never draws empty-state grain/text/+ onto canvas)
      drawAnimatedStaticBackground(ctx, now);

      const hasPrimaryVisibleSource = targetScene.sources.some(
        s => s.visible && s.type !== 'lower-third'
      );
      const needsFaceTracking = Boolean(
        targetScene.selectedEffects?.some(
          (e) => e.enabled && (e.effectId.startsWith('facemask-') || e.effectId.startsWith('faceacc-'))
        )
      );
      const sceneTrackedFaces: SceneTrackedFace[] = [];

      // --- Phase 1: Draw clipped sources ---
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 1920, 1080);
      ctx.clip();

      const sortedSources = [...targetScene.sources].sort((a, b) => a.type === 'lower-third' && b.type !== 'lower-third' ? 1 : (a.type !== 'lower-third' && b.type === 'lower-third' ? -1 : a.zIndex - b.zIndex));
      const clampedDt = Math.min(Math.max(dt, 0.001), 0.05);
      const LT_ANIM_DURATION = 0.9; // seconds for smooth ON/OFF animation

      sortedSources.forEach(source => {
        let ltAnimProgress = 1;
        let ltRenderTheme: string | undefined;
        if (source.type === 'lower-third') {
          let animState = lowerThirdAnimRef.current[source.id];
          if (!animState) {
            animState = {
              progress: 0,
              displayTheme: source.theme,
              targetTheme: source.theme
            };
            lowerThirdAnimRef.current[source.id] = animState;
          }

          if (source.theme !== animState.targetTheme) {
            animState.targetTheme = source.theme;
          }

          const isSwitchingTheme = animState.displayTheme !== animState.targetTheme;
          const target = isSwitchingTheme ? 0 : (source.visible ? 1 : 0);

          if (animState.progress < target) {
            animState.progress = Math.min(1, animState.progress + clampedDt / LT_ANIM_DURATION);
          } else if (animState.progress > target) {
            animState.progress = Math.max(0, animState.progress - clampedDt / LT_ANIM_DURATION);
          }

          if (isSwitchingTheme && animState.progress <= 0.001) {
            animState.displayTheme = animState.targetTheme;
            animState.progress = 0;
          }

          if (animState.progress <= 0.001) return;
          ltAnimProgress = animState.progress;
          ltRenderTheme = animState.displayTheme;
        } else if (!source.visible) {
          return;
        }

        ctx.save();
        
        const cx = source.transform.x + source.transform.width / 2;
        const cy = source.transform.y + source.transform.height / 2;
        ctx.translate(cx, cy);
        ctx.rotate(source.transform.rotation * Math.PI / 180);
        if (source.flipX) {
          ctx.scale(-1, 1);
        }
        if (source.flipY) {
          ctx.scale(1, -1);
        }
        ctx.translate(-cx, -cy);

        ctx.globalAlpha = source.opacity;

        const x = source.transform.x;
        const y = source.transform.y;
        const w = source.transform.width;
        const h = source.transform.height;

        if (source.type === 'camera' || source.type === 'screen' || source.type === 'image' || source.type === 'pdf' || source.type === 'powerpoint' || source.type === 'youtube' || source.type === 'web') {
          const cornerR = source.cornerRadius && source.cornerRadius > 0
            ? Math.min(w, h) * (source.cornerRadius / 200)
            : 0;
          const borderW = source.borderWidth && source.borderWidth > 0 ? source.borderWidth : 0;
          const borderCol = source.borderColor || '#FFFFFF';

          // Drop shadow drawn onto the main canvas before clipping (appears in recording & stream)
          if (source.shadowEnabled) {
            ctx.save();
            ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
            ctx.shadowBlur = 24;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = 8;
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            if (cornerR > 0 && ctx.roundRect) {
              ctx.roundRect(x, y, w, h, cornerR);
            } else {
              ctx.rect(x, y, w, h);
            }
            ctx.fill();
            ctx.restore();
          }

          ctx.save();
          if (cornerR > 0) {
            ctx.beginPath();
            if (ctx.roundRect) {
              ctx.roundRect(x, y, w, h, cornerR);
            } else {
              ctx.rect(x, y, w, h);
            }
            ctx.clip();
          }

          if (source.type === 'pdf') {
            const pdfBg = source.pdfBackground || 'dark';
            if (pdfBg === 'white') {
              ctx.fillStyle = '#FFFFFF';
              ctx.fillRect(x, y, w, h);
            } else if (pdfBg === 'dark') {
              ctx.fillStyle = '#454b51';
              ctx.fillRect(x, y, w, h);
            }
          }

          const cacheKey = source.type === 'pdf' ? `${source.id}_${source.currentPage || 1}` : source.id;
          const frame = frameCache.current[cacheKey];
          const hasFrame = frame && (
            (frame as HTMLCanvasElement).width > 0 || 
            (frame as HTMLVideoElement).videoWidth > 0 ||
            (frame as ImageBitmap).width > 0
          );

          if (hasFrame) {
            const fw = (frame as any).videoWidth || (frame as any).naturalWidth || (frame as any).width || 0;
            const fh = (frame as any).videoHeight || (frame as any).naturalHeight || (frame as any).height || 0;
            
            if (source.type === 'pdf') {
              if (fw > 0 && fh > 0) {
                const currentPageNum = source.currentPage || 1;
                const scrollOffset = source.scrollOffset || 0;
                const gap = 20;
                const zoom = source.zoom || 1;
                
                const drawPdfPage = (pgFrame: any, yOffset: number) => {
                  if (!pgFrame) return h * zoom;
                  const pfw = pgFrame.width || 0;
                  const pfh = pgFrame.height || 0;
                  if (pfw > 0 && pfh > 0) {
                    const pdfFit = source.pdfFit || 'page';
                    const pdfRot = source.pdfRotation || 0;
                    const { drawW, drawH, offsetX } = computePdfPageDrawRect(pfw, pfh, w, h, pdfFit, zoom, pdfRot);
                    const cxPage = x + offsetX + drawW / 2;
                    const cyPage = y + yOffset + drawH / 2;
                    const normRot = ((Math.round(pdfRot / 90) * 90) % 360 + 360) % 360;
                    const swapped = normRot === 90 || normRot === 270;

                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(x, y, w, h);
                    ctx.clip();
                    ctx.translate(cxPage, cyPage);
                    if (normRot !== 0) ctx.rotate((normRot * Math.PI) / 180);
                    ctx.drawImage(
                      pgFrame,
                      0,
                      0,
                      pfw,
                      pfh,
                      -(swapped ? drawH : drawW) / 2,
                      -(swapped ? drawW : drawH) / 2,
                      swapped ? drawH : drawW,
                      swapped ? drawW : drawH
                    );
                    ctx.restore();
                    return drawH;
                  }
                  return h * zoom;
                };

                const visiblePagesCount = Math.max(2, Math.ceil(1 / zoom) + 1);
                const totalPagesCount = source.totalPages || 1;
                
                // If the ENTIRE document fits in the container, center it vertically
                const totalDocHeight = totalPagesCount * (h * zoom) + (totalPagesCount - 1) * gap;
                let currentYOffset = -scrollOffset;
                
                if (totalDocHeight <= h) {
                  currentYOffset = (h - totalDocHeight) / 2;
                }
                
                for (let i = 0; i < visiblePagesCount; i++) {
                  const pNum = currentPageNum + i;
                  if (pNum > totalPagesCount) break;
                  
                  const pFrame = frameCache.current[`${source.id}_${pNum}`] || (i === 0 ? frame : null);
                  const pageH = drawPdfPage(pFrame, currentYOffset);
                  currentYOffset += pageH + gap;
                }

                // Draw Scrollbar
                const totalPages = source.totalPages || 1;
                if (totalPages > 1 || zoom > 1) {
                  const PAGE_H = h * zoom + gap;
                  const maxLastPageOffset = Math.max(0, h * zoom - h);
                  const maxAbsoluteScrollY = (totalPages - 1) * PAGE_H + maxLastPageOffset;
                  
                  if (maxAbsoluteScrollY > 0) {
                    const absoluteScrollY = (currentPageNum - 1) * PAGE_H + scrollOffset;
                    const scrollPercent = Math.min(1, Math.max(0, absoluteScrollY / maxAbsoluteScrollY));
                    
                    const scrollbarWidth = 6;
                    const minThumbHeight = 20;
                    const thumbHeight = Math.max(minThumbHeight, (h / (totalPages * PAGE_H)) * h);
                    const maxThumbY = h - thumbHeight - 10;
                    const thumbY = 5 + scrollPercent * maxThumbY;
                    
                    ctx.fillStyle = 'rgba(255, 255, 255, 0.3)';
                    ctx.beginPath();
                    if (ctx.roundRect) {
                      ctx.roundRect(x + w - scrollbarWidth - 5, y + thumbY, scrollbarWidth, thumbHeight, scrollbarWidth / 2);
                    } else {
                      ctx.rect(x + w - scrollbarWidth - 5, y + thumbY, scrollbarWidth, thumbHeight);
                    }
                    ctx.fill();
                  }
                }

                // Draw PDF page number badge directly onto canvas (appears in recording & stream)
                if (source.pdfShowPageNumber) {
                  const badgeText = `${currentPageNum} / ${totalPages}`;
                  ctx.save();
                  ctx.font = '600 18px "Segoe UI", system-ui, sans-serif';
                  const tw = ctx.measureText(badgeText).width;
                  const bw = tw + 20;
                  const bh = 30;
                  const bx = x + w - bw - 14;
                  const by = y + h - bh - 14;
                  ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
                  ctx.beginPath();
                  if (ctx.roundRect) {
                    ctx.roundRect(bx, by, bw, bh, 6);
                  } else {
                    ctx.rect(bx, by, bw, bh);
                  }
                  ctx.fill();
                  ctx.fillStyle = '#FFFFFF';
                  ctx.textBaseline = 'middle';
                  ctx.textAlign = 'center';
                  ctx.fillText(badgeText, bx + bw / 2, by + bh / 2);
                  ctx.restore();
                }
              }
            } else if (source.type === 'powerpoint') {
              const zoom = source.zoom || 1;
              // Trim Windows windowed-slideshow titlebar & outer frame cleanly
              const sx = Math.max(10, source.crop.left);
              const sy = Math.max(Math.round(fh * 0.092), source.crop.top);
              const sw = fw - sx - Math.max(10, source.crop.right);
              const sh = fh - sy - Math.max(Math.round(fh * 0.022), source.crop.bottom);

              if (sw > 0 && sh > 0) {
                const useContain = source.pptFit === 'fit';
                const fitScale = (useContain ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh)) * zoom;
                const drawW = sw * fitScale;
                const drawH = sh * fitScale;
                const offsetX = (w - drawW) / 2;
                const offsetY = (h - drawH) / 2;

                ctx.save();
                ctx.beginPath();
                ctx.rect(x, y, w, h);
                ctx.clip();
                ctx.fillStyle = '#000000';
                ctx.fillRect(x, y, w, h);
                ctx.drawImage(frame, sx, sy, sw, sh, x + offsetX, y + offsetY, drawW, drawH);
                ctx.restore();
              }
            } else if (source.type === 'image' || source.type === 'youtube' || source.type === 'web' || (source.type === 'screen' && (source.areaNorm || source.captureMode === 'window'))) {
              const zoom = source.zoom || 1;
              const area = source.type === 'screen' ? source.areaNorm : undefined;
              const baseSx = area ? area.x * fw : 0;
              const baseSy = area ? area.y * fh : 0;
              const baseSw = area ? area.w * fw : fw;
              const baseSh = area ? area.h * fh : fh;

              const sx = Math.max(0, baseSx + source.crop.left);
              const sy = Math.max(0, baseSy + source.crop.top);
              const sw = baseSw - Math.max(0, source.crop.left) - Math.max(0, source.crop.right);
              const sh = baseSh - Math.max(0, source.crop.top) - Math.max(0, source.crop.bottom);

              if (sw > 0 && sh > 0) {
                const mediaFitMode = source.type === 'image' ? (source.mediaFit || 'fit') : 'fit';
                const fitScale = (mediaFitMode === 'fill' || mediaFitMode === 'crop'
                  ? Math.max(w / sw, h / sh)
                  : Math.min(w / sw, h / sh)) * zoom;
                const drawW = sw * fitScale;
                const drawH = sh * fitScale;
                const offsetX = (w - drawW) / 2;
                const offsetY = (h - drawH) / 2;

                ctx.save();
                ctx.beginPath();
                ctx.rect(x, y, w, h);
                ctx.clip();
                if (source.type === 'web' && !(source as any).transparent) {
                  ctx.fillStyle = '#ffffff';
                  ctx.fillRect(x + offsetX, y + offsetY, drawW, drawH);
                }
                const mediaFilter = source.type === 'image' ? buildMediaCanvasFilter(source.mediaPicture) : 'none';
                if (mediaFilter !== 'none') ctx.filter = mediaFilter;
                ctx.drawImage(frame, sx, sy, sw, sh, x + offsetX, y + offsetY, drawW, drawH);
                ctx.restore();
              }
            } else {
              const zoom = source.zoom || 1;
              const sx = source.crop.left;
              const sy = source.crop.top;
              const sw = fw - source.crop.left - source.crop.right;
              const sh = fh - source.crop.top - source.crop.bottom;
              
              if (sw > 0 && sh > 0) {
                if (source.type === 'camera') {
                  if (!isThumbnail) {
                    registerCameraFrameForFaceCheck(source.id, frame, fw, fh);
                  }
                  const sceneAi = getAiVisualSettingsForScene(targetScene.id);
                  const { ai: camAi, solidBackdropColor } = resolveCameraAiSettings(sceneAi, source);
                  const camFilter = buildCameraCanvasFilter(source.cameraPicture);
                  if (camFilter !== 'none') {
                    ctx.save();
                    ctx.filter = camFilter;
                    drawCameraWithAiEnhancements(ctx, source.id, frame, sx, sy, sw, sh, x, y, w, h, zoom, Boolean(source.flipX), Boolean(source.flipY), (source as any).chromaMaskStrokes, camAi, solidBackdropColor, isThumbnail);
                    ctx.restore();
                  } else {
                    drawCameraWithAiEnhancements(ctx, source.id, frame, sx, sy, sw, sh, x, y, w, h, zoom, Boolean(source.flipX), Boolean(source.flipY), (source as any).chromaMaskStrokes, camAi, solidBackdropColor, isThumbnail);
                  }
                  if (needsFaceTracking && !isThumbnail) {
                    const normFaces = updateAndGetTrackedFacesForSource(source.id, frame, fw, fh, now, true);
                    const drawW = w * zoom;
                    const drawH = h * zoom;
                    const drawX = x + (w - drawW) / 2;
                    const drawY = y + (h - drawH) / 2;
                    for (const nf of normFaces) {
                      const mapped = mapNormFaceToScene(
                        nf,
                        fw,
                        fh,
                        sx,
                        sy,
                        sw,
                        sh,
                        drawX,
                        drawY,
                        drawW,
                        drawH,
                        Boolean(source.flipX),
                        Boolean(source.flipY)
                      );
                      if (mapped) sceneTrackedFaces.push(mapped);
                    }
                  }
                } else if (zoom !== 1) {
                  const drawW = w * zoom;
                  const drawH = h * zoom;
                  const offsetX = (w - drawW) / 2;
                  const offsetY = (h - drawH) / 2;
                  
                  ctx.save();
                  ctx.beginPath();
                  ctx.rect(x, y, w, h);
                  ctx.clip();
                  ctx.drawImage(frame, sx, sy, sw, sh, x + offsetX, y + offsetY, drawW, drawH);
                  ctx.restore();
                } else {
                  ctx.drawImage(frame, sx, sy, sw, sh, x, y, w, h);
                }
              }
            }
          } else {
            const statusInfo = sourceStatusesRef.current[source.id];
            ctx.fillStyle = '#14171F';
            ctx.fillRect(x, y, w, h);
            ctx.save();
            if (source.flipX || source.flipY) {
              ctx.translate(cx, cy);
              if (source.flipX) ctx.scale(-1, 1);
              if (source.flipY) ctx.scale(1, -1);
              ctx.translate(-cx, -cy);
            }
            ctx.fillStyle = statusInfo ? '#94A3B8' : '#64748B';
            ctx.font = '500 22px -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif';
            ctx.fillText(statusInfo ? statusInfo.message : 'Connecting...', x + 24, y + 42);
            ctx.restore();
          }
          ctx.restore(); // End rounded-corner clip

          // Border drawn onto the main canvas outside the clip (appears in recording & stream)
          if (borderW > 0) {
            ctx.save();
            ctx.strokeStyle = borderCol;
            ctx.lineWidth = borderW;
            ctx.beginPath();
            if (cornerR > 0 && ctx.roundRect) {
              ctx.roundRect(x, y, w, h, cornerR);
            } else {
              ctx.rect(x, y, w, h);
            }
            ctx.stroke();
            ctx.restore();
          }
        } 
        else if ((source as any).type === 'color') {
          ctx.save();
          ctx.globalAlpha = source.opacity ?? 1;
          ctx.fillStyle = (source as any).color || '#1E293B';
          ctx.fillRect(x, y, w, h);
          ctx.restore();
        }
        else if (source.type === 'text') {
          const txtSrc = source as any;
          if (!txtSrc.text) {
            ctx.restore();
            return;
          }
          
          ctx.save();
          // Clip to the source bounds for scrolling or clean background
          ctx.beginPath();
          ctx.rect(x, y, w, h);
          ctx.clip();
          
          ctx.globalAlpha = txtSrc.opacity ?? 1;

          if (txtSrc.backgroundColor && txtSrc.backgroundColor !== '#FFFFFF' && txtSrc.backgroundColor !== 'transparent') {
            ctx.fillStyle = txtSrc.backgroundColor;
            ctx.fillRect(x, y, w, h);
          }
          
          ctx.fillStyle = txtSrc.color || '#000000';
          
          let mappedStyle = '';
          let mappedWeight = '400';
          
          if (txtSrc.fontStyle === 'Italic' || txtSrc.fontWeight === 'Italic') {
            mappedStyle = 'italic';
          }
          
          if (txtSrc.fontWeight === 'Light') mappedWeight = '300';
          else if (txtSrc.fontWeight === 'Regular' || txtSrc.fontWeight === 'Italic') mappedWeight = '400';
          else if (txtSrc.fontWeight === 'Medium') mappedWeight = '500';
          else if (txtSrc.fontWeight === 'Bold') mappedWeight = '700';
          else if (txtSrc.fontWeight === 'Black') mappedWeight = '900';
          
          const scaledFontSize = (txtSrc.fontSize || 48) * 4;
          ctx.font = `${mappedStyle} ${mappedWeight} ${scaledFontSize}px ${txtSrc.fontFamily || 'sans-serif'}`.trim();
          ctx.textBaseline = 'top';
          
          const lines = txtSrc.text.split('\n');
          const lineHeight = scaledFontSize * 1.2;
          
          let textX = x;
          let scrollOffsetX = 0;
          let scrollOffsetY = 0;

          if (txtSrc.scrollDirection && txtSrc.scrollDirection !== 'None' && txtSrc.scrollDirection !== 'No Scrolling') {
            const metrics = ctx.measureText(lines[0]);
            const textWidth = metrics.width;
            const textHeight = lines.length * lineHeight;
            if (scrollOffsetsRef.current[txtSrc.id] === undefined) scrollOffsetsRef.current[txtSrc.id] = 0;
            const speed = txtSrc.scrollSpeed || 50; 
            scrollOffsetsRef.current[txtSrc.id] += speed * dt;
            
            const totalWidth = w + textWidth;
            const totalHeight = h + textHeight;
            const currentOffset = scrollOffsetsRef.current[txtSrc.id];
            
            if (txtSrc.scrollDirection === 'Left to right') {
              const scrollDistance = currentOffset % totalWidth;
              scrollOffsetX = -textWidth + scrollDistance;
            } else if (txtSrc.scrollDirection === 'Right to left') {
              const scrollDistance = currentOffset % totalWidth;
              scrollOffsetX = w - scrollDistance;
            } else if (txtSrc.scrollDirection === 'Top to bottom') {
              const scrollDistance = currentOffset % totalHeight;
              scrollOffsetY = -textHeight + scrollDistance;
            } else if (txtSrc.scrollDirection === 'Bottom to top') {
              const scrollDistance = currentOffset % totalHeight;
              scrollOffsetY = h - scrollDistance;
            }
          }

          const isHorizontalScroll = txtSrc.scrollDirection === 'Left to right' || txtSrc.scrollDirection === 'Right to left';

          if (!isHorizontalScroll && txtSrc.textAlign === 'center') {
            ctx.textAlign = 'center';
            textX = x + w / 2;
          } else if (!isHorizontalScroll && txtSrc.textAlign === 'right') {
            ctx.textAlign = 'right';
            textX = x + w;
          } else {
            ctx.textAlign = 'left';
            textX = x;
          }
          
          lines.forEach((line: string, index: number) => {
            const lineY = y + index * lineHeight + scrollOffsetY;
            ctx.fillText(line, textX + scrollOffsetX, lineY);
            
            if (txtSrc.textDecoration === 'underline' || txtSrc.textDecoration === 'line-through') {
              const metrics = ctx.measureText(line);
              const textWidth = metrics.width;
              let decY = lineY;
              if (txtSrc.textDecoration === 'underline') decY = lineY + scaledFontSize;
              if (txtSrc.textDecoration === 'line-through') decY = lineY + scaledFontSize / 2;
              
              ctx.beginPath();
              let startX = textX + scrollOffsetX;
              if (txtSrc.textAlign === 'center') startX -= textWidth / 2;
              if (txtSrc.textAlign === 'right') startX -= textWidth;
              
              ctx.moveTo(startX, decY);
              ctx.lineTo(startX + textWidth, decY);
              
              ctx.strokeStyle = txtSrc.color || '#000000';
              ctx.lineWidth = Math.max(2, (txtSrc.fontSize || 48) / 15);
              ctx.stroke();
            }
          });
          
          ctx.restore();
        }
        else if (source.type === 'blur') {
          try {
            const blurSrc = source as any;
            if (!blurSrc.paths || blurSrc.paths.length === 0) {
              ctx.restore();
              return;
            }

            if (!(window as any).blurMaskCanvas) (window as any).blurMaskCanvas = document.createElement('canvas');
            if (!(window as any).blurredTempCanvas) (window as any).blurredTempCanvas = document.createElement('canvas');
            if (!(window as any).blurDownscale1) (window as any).blurDownscale1 = document.createElement('canvas');
            if (!(window as any).blurDownscale2) (window as any).blurDownscale2 = document.createElement('canvas');

            const maskCanvas = (window as any).blurMaskCanvas as HTMLCanvasElement;
            const blurredCanvas = (window as any).blurredTempCanvas as HTMLCanvasElement;
            const downscale1 = (window as any).blurDownscale1 as HTMLCanvasElement;
            const downscale2 = (window as any).blurDownscale2 as HTMLCanvasElement;

            const physicalWidth = canvasRef.current!.width;
            const physicalHeight = canvasRef.current!.height;

            const downscaleFactor = 0.25; 
            const dw = Math.max(1, Math.floor(physicalWidth * downscaleFactor));
            const dh = Math.max(1, Math.floor(physicalHeight * downscaleFactor));

            if (maskCanvas.width !== physicalWidth || maskCanvas.height !== physicalHeight) {
              maskCanvas.width = physicalWidth; maskCanvas.height = physicalHeight;
              blurredCanvas.width = physicalWidth; blurredCanvas.height = physicalHeight;
              downscale1.width = dw; downscale1.height = dh;
              downscale2.width = dw; downscale2.height = dh;
            }

            const maskCtx = maskCanvas.getContext('2d')!;
            maskCtx.globalCompositeOperation = 'source-over';
            maskCtx.clearRect(0, 0, physicalWidth, physicalHeight);
            
            maskCtx.save();
            maskCtx.translate(offsetX, offsetY);
            maskCtx.scale(scale, scale);

            blurSrc.paths.forEach((path: any) => {
              let points = path.points || [];
              if (path.id === drawingRef.current.currentPathId) {
                 points = drawingRef.current.activePoints;
              }
              if (points.length === 0) return;
              
              maskCtx.strokeStyle = 'black';
              maskCtx.lineWidth = path.size || 30;
              maskCtx.lineCap = 'round';
              maskCtx.lineJoin = 'round';
              
              if (path.tool === 'eraser') {
                maskCtx.globalCompositeOperation = 'destination-out';
              } else {
                maskCtx.globalCompositeOperation = 'source-over';
              }
              
              maskCtx.beginPath();
              maskCtx.moveTo(points[0].x, points[0].y);
              for (let i = 1; i < points.length; i++) {
                maskCtx.lineTo(points[i].x, points[i].y);
              }
              maskCtx.stroke();
            });
            maskCtx.restore();

            const dCtx1 = downscale1.getContext('2d')!;
            dCtx1.globalCompositeOperation = 'source-over';
            dCtx1.clearRect(0, 0, dw, dh);
            
            dCtx1.filter = 'none';
            if (canvasRef.current) {
              dCtx1.drawImage(canvasRef.current, 0, 0, dw, dh);
            }

            const dCtx2 = downscale2.getContext('2d')!;
            dCtx2.globalCompositeOperation = 'source-over';
            dCtx2.clearRect(0, 0, dw, dh);

            const offset = Math.max(1, (blurSrc.blurAmount || 10) * downscaleFactor);
            
            dCtx2.globalAlpha = 1.0;
            dCtx2.drawImage(downscale1, 0, 0);
            dCtx2.globalAlpha = 0.4;
            dCtx2.drawImage(downscale1, offset, offset);
            dCtx2.drawImage(downscale1, -offset, -offset);
            dCtx2.drawImage(downscale1, offset, -offset);
            dCtx2.drawImage(downscale1, -offset, offset);
            dCtx2.globalAlpha = 1.0;

            dCtx1.clearRect(0, 0, dw, dh);
            dCtx1.drawImage(downscale2, 0, 0);
            dCtx1.globalAlpha = 0.3;
            dCtx1.drawImage(downscale2, 0, offset * 1.5);
            dCtx1.drawImage(downscale2, 0, -offset * 1.5);
            dCtx1.drawImage(downscale2, offset * 1.5, 0);
            dCtx1.drawImage(downscale2, -offset * 1.5, 0);
            dCtx1.globalAlpha = 1.0;

            const bCtx = blurredCanvas.getContext('2d')!;
            bCtx.globalCompositeOperation = 'source-over';
            bCtx.clearRect(0, 0, physicalWidth, physicalHeight);
            
            bCtx.filter = 'none';
            bCtx.drawImage(downscale1, 0, 0, physicalWidth, physicalHeight);
            bCtx.globalCompositeOperation = 'destination-in';
            bCtx.drawImage(maskCanvas, 0, 0);

            ctx.save();
            ctx.resetTransform();
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(blurredCanvas, 0, 0);
            ctx.restore();
          } catch (e: any) {
            ctx.save();
            ctx.resetTransform();
            ctx.fillStyle = 'red';
            ctx.font = 'bold 24px Arial';
            ctx.fillText(`Blur Render Error: ${e?.message || 'Unknown'}`, 50, 50);
            ctx.restore();
          }
        }
        else if (source.type === 'draw') {
          const drawSrc = source as any;
          ctx.save();
          drawSrc.paths?.forEach((path: any) => {
            let points = path.points || [];
            if (path.id === drawingRef.current.currentPathId) {
               points = drawingRef.current.activePoints;
            }
            if (points.length === 0) return;
            
            if (path.tool === 'pen' || path.tool === 'eraser') {
               ctx.strokeStyle = path.color || '#FF0000';
               ctx.lineWidth = path.size || 5;
               ctx.lineCap = 'round';
               ctx.lineJoin = 'round';
               
               if (path.tool === 'eraser') {
                 ctx.globalCompositeOperation = 'destination-out';
                 ctx.strokeStyle = 'rgba(0,0,0,1)';
               } else {
                 ctx.globalCompositeOperation = 'source-over';
               }
               
               ctx.beginPath();
               ctx.moveTo(x + points[0].x, y + points[0].y);
               for (let i = 1; i < points.length; i++) {
                 ctx.lineTo(x + points[i].x, y + points[i].y);
               }
               ctx.stroke();
            }
          });
          ctx.restore();
        }
        else if (source.type === 'lower-third') {
          const ltSource = ltRenderTheme ? { ...source, theme: ltRenderTheme } : source;
          drawLowerThird(ctx, ltSource as any, x, y, w, h, false, ltAnimProgress);
        }
        else if (source.type === 'time') {
          const timeSrc = source as any;
          const { timeMode, fontStyle, timeColor, dateFormat, timeFormat, showSeconds, targetTime, countdownSeconds, isRunning } = timeSrc;
          
          let displayStr = '';
          const now = Date.now();
          
          if (timeMode === 'clock') {
            const d = new Date(now);
            const hrs24 = d.getHours();
            const mins = d.getMinutes().toString().padStart(2, '0');
            const secs = d.getSeconds().toString().padStart(2, '0');
            
            let hrsStr = hrs24.toString().padStart(2, '0');
            let ampm = '';
            
            if (timeFormat === '12 hr') {
              const h12 = hrs24 % 12 || 12;
              hrsStr = h12.toString().padStart(2, '0');
              ampm = hrs24 >= 12 ? ' PM' : ' AM';
            }
            
            displayStr = `${hrsStr}:${mins}${showSeconds ? `:${secs}` : ''}${ampm}`;
            
            if (dateFormat && dateFormat !== 'Do not show') {
               const day = d.getDate().toString().padStart(2, '0');
               const month = (d.getMonth() + 1).toString().padStart(2, '0');
               const year = d.getFullYear().toString().slice(-2);
               const fullYear = d.getFullYear().toString();
               
               let dateStr = '';
               if (dateFormat === 'DD/MM/YY') dateStr = `${day}/${month}/${year}`;
               else if (dateFormat === 'MM/DD/YY') dateStr = `${month}/${day}/${year}`;
               else if (dateFormat === 'DD/MM/YYYY') dateStr = `${day}/${month}/${fullYear}`;
               else if (dateFormat === 'MM/DD/YYYY') dateStr = `${month}/${day}/${fullYear}`;
               
               displayStr += ` - ${dateStr}`;
            }
          } else if (timeMode === 'stopwatch') {
            const elapsed = isRunning 
               ? (now - (targetTime || now)) + (timeSrc.pausedTime || 0)
               : (timeSrc.pausedTime || 0);
            const totalSecs = Math.floor(elapsed / 1000);
            const hrs = Math.floor(totalSecs / 3600);
            const mins = Math.floor((totalSecs % 3600) / 60);
            const secs = totalSecs % 60;
            displayStr = `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}${showSeconds ? `:${secs.toString().padStart(2, '0')}` : ''}`;
          } else if (timeMode === 'timer') {
            const remaining = isRunning 
                ? Math.max(0, (targetTime || now) - now) 
                : (timeSrc.pausedTime !== undefined ? timeSrc.pausedTime : ((countdownSeconds || 0) * 1000));
            const totalSecs = Math.floor(remaining / 1000);
            const hrs = Math.floor(totalSecs / 3600);
            const mins = Math.floor((totalSecs % 3600) / 60);
            const secs = totalSecs % 60;
            displayStr = `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}${showSeconds ? `:${secs.toString().padStart(2, '0')}` : ''}`;
          }

          if (fontStyle === 'digital') {
            ctx.fillStyle = timeColor;
            let fontSize = h * 0.8;
            ctx.font = `bold ${fontSize}px monospace`;
            
            let textWidth = ctx.measureText(displayStr).width;
            if (textWidth > w * 0.9) {
              fontSize = fontSize * ((w * 0.9) / textWidth);
              ctx.font = `bold ${fontSize}px monospace`;
            }
            
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            ctx.fillText(displayStr, x + w / 2, y + h / 2);
          } else if (fontStyle === 'blocky') {
            const chars = displayStr.split('');
            const blockWidth = w / Math.max(1, chars.length);
            const padding = blockWidth * 0.1;
            const innerBlockWidth = blockWidth - padding * 2;
            
            ctx.textBaseline = 'middle';
            ctx.textAlign = 'center';
            const fontSize = h * 0.7;
            ctx.font = `bold ${fontSize}px monospace`;
            
            chars.forEach((char, i) => {
               const bx = x + i * blockWidth + padding;
               if (char !== ':' && char !== ' ' && char !== '-' && char !== '/') {
                 ctx.fillStyle = timeColor;
                 ctx.beginPath();
                 if (ctx.roundRect) {
                   ctx.roundRect(bx, y, innerBlockWidth, h, h * 0.1);
                 } else {
                   ctx.rect(bx, y, innerBlockWidth, h);
                 }
                 ctx.fill();
                 ctx.fillStyle = '#ffffff';
               } else {
                 ctx.fillStyle = timeColor;
               }
               ctx.fillText(char, bx + innerBlockWidth / 2, y + h / 2);
            });
          }
        }

        ctx.restore();
      });

      // Draw Time Overlays (Clock, Stopwatch, Timer)
      const sceneTime = getTimeStateForSceneRef.current(targetScene.id);
      if (sceneTime) {
        drawTimeOverlays(ctx, sceneTime, 1920, 1080, !isThumbnail);
      }

      // Draw Live AI Captions (when enabled & burn-in active)
      drawLiveCaptionsOnCanvas(ctx, 1920, 1080);

      renderMagicEffects(
        ctx,
        targetScene.selectedEffects,
        getMagicEffectsLibrarySnapshot().customEffects,
        now,
        1920,
        1080,
        sceneTrackedFaces
      );

      if (!isThumbnail && hasPrimaryVisibleSource && generalSettingsRef.current.showLogo) {
        drawCornerLogoWatermark(ctx);
      }

      if (!isThumbnail) {
        let nextBanner: 'no-face' | 'failed' | null = null;
        if (!needsFaceTracking) {
          noFaceSinceRef.current = null;
          if (now < rejectedFaceBannerUntilRef.current && faceBannerRef.current) {
            nextBanner = faceBannerRef.current;
          }
        } else {
          rejectedFaceBannerUntilRef.current = 0;
          const trackerStatus: FaceTrackerStatus = getFaceTrackerStatus();
          if (trackerStatus === 'failed') {
            nextBanner = 'failed';
            noFaceSinceRef.current = null;
          } else if (sceneTrackedFaces.length > 0) {
            nextBanner = null;
            noFaceSinceRef.current = null;
          } else {
            if (noFaceSinceRef.current === null) {
              noFaceSinceRef.current = now;
            }
            if (now - noFaceSinceRef.current >= 2000) {
              nextBanner = 'no-face';
            }
          }
        }
        if (faceBannerRef.current !== nextBanner) {
          faceBannerRef.current = nextBanner;
          setFaceEffectBanner(nextBanner);
        }
      }

      ctx.restore(); // End clipping

      // Phase 2: Draw UI Overlays (Handles) only on the main preview
      if (!isThumbnail && selectedSourceId) {
        const selectedSource = targetScene.sources.find(s => s.id === selectedSourceId);
        if (selectedSource && selectedSource.visible && !selectedSource.locked && 
            selectedSource.type !== 'lower-third' && 
            selectedSource.type !== 'draw' && 
            selectedSource.type !== 'blur') {
          ctx.save();
          
          const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
          const cy = selectedSource.transform.y + selectedSource.transform.height / 2;
          ctx.translate(cx, cy);
          ctx.rotate(selectedSource.transform.rotation * Math.PI / 180);
          ctx.translate(-cx, -cy);

          const isTextOrTimeLayer = selectedSource.type === 'text' || selectedSource.type === 'time';

          if (isTextOrTimeLayer) {
            ctx.shadowColor = 'rgba(0, 0, 0, 0.4)';
            ctx.shadowBlur = 3;
            ctx.strokeStyle = '#cbd5e1';
            ctx.lineWidth = 1.5 / scale;
          } else {
            ctx.shadowColor = 'transparent';
            ctx.shadowBlur = 0;
            ctx.strokeStyle = '#00B4FF';
            ctx.lineWidth = 3 / scale;
          }
          
          const x = selectedSource.transform.x;
          const y = selectedSource.transform.y;
          const w = selectedSource.transform.width;
          const h = selectedSource.transform.height;
          
          ctx.strokeRect(x, y, w, h);
          
          ctx.fillStyle = isTextOrTimeLayer ? '#f8fafc' : '#FFFFFF';
          const handleSize = isTextOrTimeLayer ? (5 / scale) : (12 / scale);
          const half = handleSize / 2;
          const handles = [
            [x, y], [x + w/2, y], [x + w, y],
            [x, y + h/2], [x + w, y + h/2],
            [x, y + h], [x + w/2, y + h], [x + w, y + h]
          ];
          handles.forEach(([hx, hy]) => {
            ctx.fillRect(hx - half, hy - half, handleSize, handleSize);
            if (!isTextOrTimeLayer) {
               ctx.strokeRect(hx - half, hy - half, handleSize, handleSize); // Add stroke to handles for non-text so white handles have a blue border
            }
          });
          
          ctx.restore();
        }
      }

      // Phase 2B: Thin 1px soft white selection line + one small rotate circle (above, or below near top edge)
      if (!isThumbnail && selectedEffectIdRef.current) {
        const selEff = targetScene.selectedEffects?.find(
          (ef) => ef.instanceId === selectedEffectIdRef.current && ef.enabled
        );
        if (selEff && (selEff.effectId.startsWith('animal-') || selEff.effectId.startsWith('food-') || selEff.effectId.startsWith('object-') || selEff.effectId.startsWith('sport-') || selEff.effectId.startsWith('school-') || selEff.effectId.startsWith('noto-') || selEff.effectId.startsWith('emoji-') || selEff.effectId.startsWith('gif-') || selEff.effectId.startsWith('custom-'))) {
          const { width, height } = getEffectDisplayDimensions(selEff.effectId, selEff.size, 1920, 1080);
          const ecx = 960 + selEff.x * 1920;
          const ecy = 540 + selEff.y * 1080;
          const knobBelow = shouldPlaceRotateKnobBelow(ecy, height, selEff.rotation || 0, scale);
          const stemStartY = (knobBelow ? 1 : -1) * (height / 2);
          const knobY = (knobBelow ? 1 : -1) * (height / 2 + 26 / scale);

          ctx.save();
          ctx.translate(ecx, ecy);
          if (selEff.rotation) ctx.rotate((selEff.rotation * Math.PI) / 180);
          ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
          ctx.shadowBlur = 4 / scale;
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.lineWidth = 1 / scale;
          ctx.strokeRect(-width / 2, -height / 2, width, height);

          // Thin stem + one small circle
          ctx.beginPath();
          ctx.moveTo(0, stemStartY);
          ctx.lineTo(0, knobY);
          ctx.stroke();

          ctx.fillStyle = '#FFFFFF';
          ctx.beginPath();
          ctx.arc(0, knobY, 5 / scale, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }

      ctx.restore(); // Restore root transform
    };

    const renderFrame = () => {
      if (!canvasRef.current || !activeScene) return;

      // Promote next staged back-buffer frame per source when Double/Triple Buffering is active
      if (generalSettingsRef.current.hwBufferMode !== 'Single Buffer') {
        Object.keys(frameQueueRef.current).forEach((sid) => {
          const queue = frameQueueRef.current[sid];
          if (queue && queue.length > 0) {
            const nextBmp = queue.shift()!;
            const prev = frameCache.current[sid];
            if (prev && typeof ImageBitmap !== 'undefined' && prev instanceof ImageBitmap) {
              prev.close();
            }
            frameCache.current[sid] = nextBmp;
          }
        });
      }

      const now = performance.now();
      const dt = (now - lastTimeRef.current) / 1000;
      lastTimeRef.current = now;

      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const rect = canvas.getBoundingClientRect();
      const physicalWidth = rect.width;
      const physicalHeight = rect.height;

      if (canvas.width !== physicalWidth) canvas.width = physicalWidth;
      if (canvas.height !== physicalHeight) canvas.height = physicalHeight;

      if (physicalWidth > 0 && physicalHeight > 0) {
        renderSceneToContext(activeScene, ctx, physicalWidth, physicalHeight, dt, now, false);
      }

      // Render ALL preset boxes using the EXACT SAME renderSceneToContext at ~10 fps (or ~4 fps if busy)
      const thumbInterval = lastThumbRenderMsRef.current > 12 ? 250 : 100;
      if (now - lastThumbTickRef.current >= thumbInterval) {
        lastThumbTickRef.current = now;
        const tStart = performance.now();
        const thumbMap = thumbCanvasMapRef.current;
        const activeIds = new Set(sceneStateRef.current.scenes.map(s => s.id));
        for (const cachedId of Array.from(thumbMap.keys())) {
          const el = thumbMap.get(cachedId);
          if (!activeIds.has(cachedId) || !el || !el.isConnected) {
            thumbMap.delete(cachedId);
          }
        }
        const shouldScanDom = thumbMap.size > 0 || Boolean(document.querySelector('canvas[data-preset-canvas]'));
        if (shouldScanDom) {
          for (const scene of sceneStateRef.current.scenes) {
            let thumbCanvas = thumbMap.get(scene.id) ?? null;
            if (!thumbCanvas || !thumbCanvas.isConnected) {
              thumbCanvas = document.querySelector<HTMLCanvasElement>(`canvas[data-preset-canvas="${scene.id}"]`);
              if (thumbCanvas) {
                thumbMap.set(scene.id, thumbCanvas);
              } else {
                thumbMap.delete(scene.id);
                continue;
              }
            }
            const thumbCtx = thumbCanvas.getContext('2d');
            if (!thumbCtx) continue;
            if (thumbCanvas.width !== 320) thumbCanvas.width = 320;
            if (thumbCanvas.height !== 180) thumbCanvas.height = 180;
            renderSceneToContext(scene, thumbCtx, 320, 180, dt, now, true);
          }
        }
        lastThumbRenderMsRef.current = performance.now() - tStart;
      }
    };

    const rafLoop = () => {
      renderFrame();
      animationId = requestAnimationFrame(rafLoop);
    };

    const syncBackgroundTicker = () => {
      const needsBgTicker = isWindowHiddenRef.current && generalSettingsRef.current.keepSources;
      if (needsBgTicker && !backgroundTimerId) {
        backgroundTimerId = setInterval(() => {
          if (isWindowHiddenRef.current && generalSettingsRef.current.keepSources) {
            renderFrame();
          }
        }, 33);
      } else if (!needsBgTicker && backgroundTimerId) {
        clearInterval(backgroundTimerId);
        backgroundTimerId = null;
      }
    };

    window.addEventListener(GENERAL_SETTINGS_EVENT, syncBackgroundTicker);
    window.addEventListener('mystudio-window-visibility', syncBackgroundTicker);
    document.addEventListener('visibilitychange', syncBackgroundTicker);
    syncBackgroundTicker();

    if (!shouldKeepPreviewRunning) return;

    // Immediately redraw preset thumbnails on resume
    lastThumbTickRef.current = 0;

    animationId = requestAnimationFrame(rafLoop);
    return () => {
      cancelAnimationFrame(animationId);
      if (backgroundTimerId) clearInterval(backgroundTimerId);
      window.removeEventListener(GENERAL_SETTINGS_EVENT, syncBackgroundTicker);
      window.removeEventListener('mystudio-window-visibility', syncBackgroundTicker);
      document.removeEventListener('visibilitychange', syncBackgroundTicker);
    };
  }, [activeScene, selectedSourceId, shouldKeepPreviewRunning]);

  // 3. Mouse Interactions (Drag & Resize)
  const getLogicalMousePos = (e: React.MouseEvent | React.WheelEvent) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const physicalWidth = rect.width;
    const physicalHeight = rect.height;
    
    const scaleX = physicalWidth / 1920;
    const scaleY = physicalHeight / 1080;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (physicalWidth - 1920 * scale) / 2;
    const offsetY = (physicalHeight - 1080 * scale) / 2;

    const rawX = e.clientX - rect.left;
    const rawY = e.clientY - rect.top;

    return {
      x: (rawX - offsetX) / scale,
      y: (rawY - offsetY) / scale
    };
  };

  const [aiVisual, setAiVisual] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [chromaCursor, setChromaCursor] = useState<{
    x: number;
    y: number;
    radiusPx: number;
    mode: 'erase' | 'keep' | 'reset';
  } | null>(null);
  const chromaBrushPaintingRef = useRef<{
    active: boolean;
    sourceId: string;
    strokeId: string;
    points: Array<{ x: number; y: number }>;
  } | null>(null);
  const chromaRedoRef = useRef<Map<string, ChromaBrushStroke[]>>(new Map());
  const activeSceneRef = useRef(activeScene);
  activeSceneRef.current = activeScene;

  useEffect(() => {
    const onVisualSync = (ev: Event) => {
      const detail = (ev as CustomEvent<AiVisualSettings>).detail;
      const next = detail || getAiVisualSettings();
      setAiVisual(next);
      if (!next.chromaBrushActive) {
        setChromaCursor(null);
      }
    };
    window.addEventListener(AI_VISUAL_EVENT, onVisualSync);
    return () => window.removeEventListener(AI_VISUAL_EVENT, onVisualSync);
  }, []);

  useEffect(() => {
    const getTargetCam = () => {
      const scene = activeSceneRef.current;
      if (!scene) return null;
      const sel = scene.sources.find((s) => s.id === selectedSourceId && s.type === 'camera');
      return sel || scene.sources.find((s) => s.type === 'camera' && s.visible) || null;
    };

    const emitHistory = (cam: any) => {
      const undoCount = cam?.chromaMaskStrokes?.length || 0;
      const redoCount = cam ? (chromaRedoRef.current.get(cam.id)?.length || 0) : 0;
      window.dispatchEvent(
        new CustomEvent('mystudio-chroma-brush-history', { detail: { undoCount, redoCount } })
      );
    };

    const onUndo = () => {
      const scene = activeSceneRef.current;
      const cam = getTargetCam() as any;
      if (!scene || !cam) return;
      const strokes: ChromaBrushStroke[] = Array.isArray(cam.chromaMaskStrokes) ? cam.chromaMaskStrokes : [];
      if (strokes.length === 0) return;
      const removed = strokes[strokes.length - 1];
      const nextStrokes = strokes.slice(0, -1);
      const redoList = chromaRedoRef.current.get(cam.id) || [];
      chromaRedoRef.current.set(cam.id, [...redoList, removed]);
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: { sceneId: scene.id, sourceId: cam.id, updates: { chromaMaskStrokes: nextStrokes } as any },
      });
      emitHistory({ ...cam, chromaMaskStrokes: nextStrokes });
    };

    const onRedo = () => {
      const scene = activeSceneRef.current;
      const cam = getTargetCam() as any;
      if (!scene || !cam) return;
      const redoList = chromaRedoRef.current.get(cam.id) || [];
      if (redoList.length === 0) return;
      const restored = redoList[redoList.length - 1];
      chromaRedoRef.current.set(cam.id, redoList.slice(0, -1));
      const strokes: ChromaBrushStroke[] = Array.isArray(cam.chromaMaskStrokes) ? cam.chromaMaskStrokes : [];
      const nextStrokes = [...strokes, restored];
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: { sceneId: scene.id, sourceId: cam.id, updates: { chromaMaskStrokes: nextStrokes } as any },
      });
      emitHistory({ ...cam, chromaMaskStrokes: nextStrokes });
    };

    const onClear = () => {
      const scene = activeSceneRef.current;
      const cam = getTargetCam() as any;
      if (!scene || !cam) return;
      chromaRedoRef.current.delete(cam.id);
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: { sceneId: scene.id, sourceId: cam.id, updates: { chromaMaskStrokes: [] } as any },
      });
      emitHistory({ ...cam, chromaMaskStrokes: [] });
    };

    window.addEventListener('mystudio-chroma-brush-undo', onUndo);
    window.addEventListener('mystudio-chroma-brush-redo', onRedo);
    window.addEventListener('mystudio-chroma-brush-clear', onClear);
    emitHistory(getTargetCam());
    return () => {
      window.removeEventListener('mystudio-chroma-brush-undo', onUndo);
      window.removeEventListener('mystudio-chroma-brush-redo', onRedo);
      window.removeEventListener('mystudio-chroma-brush-clear', onClear);
    };
  }, [activeScene?.id, selectedSourceId, dispatch]);

  const getActiveChromaCamera = () => {
    if (!activeScene) return null;
    const sel = activeScene.sources.find((s) => s.id === selectedSourceId && s.type === 'camera' && s.visible);
    return sel || activeScene.sources.find((s) => s.type === 'camera' && s.visible) || null;
  };

  const logicalToVideoNorm = (lx: number, ly: number, src: any): { vx: number; vy: number } | null => {
    const t = src.transform;
    if (!t || t.width <= 0 || t.height <= 0) return null;
    let cx = lx;
    let cy = ly;
    const centerX = t.x + t.width / 2;
    const centerY = t.y + t.height / 2;
    if (t.rotation) {
      const rad = (-t.rotation * Math.PI) / 180;
      const dx = cx - centerX;
      const dy = cy - centerY;
      cx = centerX + dx * Math.cos(rad) - dy * Math.sin(rad);
      cy = centerY + dx * Math.sin(rad) + dy * Math.cos(rad);
    }
    if (src.flipX) cx = centerX - (cx - centerX);
    if (src.flipY) cy = centerY - (cy - centerY);

    const u = (cx - t.x) / t.width;
    const v = (cy - t.y) / t.height;
    const zoom = src.zoom || 1;
    const uCrop = (u - 0.5) / zoom + 0.5;
    const vCrop = (v - 0.5) / zoom + 0.5;

    const frame = frameCache.current[src.id] as any;
    const fw = frame ? (frame.videoWidth || frame.naturalWidth || frame.width || 1920) : 1920;
    const fh = frame ? (frame.videoHeight || frame.naturalHeight || frame.height || 1080) : 1080;
    const sx = src.crop?.left || 0;
    const sy = src.crop?.top || 0;
    const sw = Math.max(1, fw - sx - (src.crop?.right || 0));
    const sh = Math.max(1, fh - sy - (src.crop?.bottom || 0));

    const vx = Math.max(0, Math.min(1, (sx + uCrop * sw) / fw));
    const vy = Math.max(0, Math.min(1, (sy + vCrop * sh) / fh));
    return { vx, vy };
  };

  const sampleAreaAverageHex = (src: any, vx: number, vy: number): string | null => {
    const frame = frameCache.current[src.id] as any;
    if (!frame) return null;
    const fw = frame.videoWidth || frame.naturalWidth || frame.width || 0;
    const fh = frame.videoHeight || frame.naturalHeight || frame.height || 0;
    if (fw <= 0 || fh <= 0) return null;
    try {
      const c = document.createElement('canvas');
      c.width = 7;
      c.height = 7;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      const px = Math.max(0, Math.min(fw - 7, Math.round(vx * fw - 3)));
      const py = Math.max(0, Math.min(fh - 7, Math.round(vy * fh - 3)));
      ctx.drawImage(frame, px, py, 7, 7, 0, 0, 7, 7);
      const data = ctx.getImageData(0, 0, 7, 7).data;
      let r = 0;
      let g = 0;
      let b = 0;
      const n = 49;
      for (let i = 0; i < data.length; i += 4) {
        r += data[i];
        g += data[i + 1];
        b += data[i + 2];
      }
      const toHex = (v: number) => Math.round(v / n).toString(16).padStart(2, '0');
      return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
    } catch {
      return null;
    }
  };

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!activeScene) return;
    const { x, y } = getLogicalMousePos(e);

    // Chroma Key Eyedropper or Correction Brush takes priority and disables layer drag/resize
    if (aiVisual.virtualBgEnabled && aiVisual.virtualBgMode === 'chroma') {
      const cam = getActiveChromaCamera() as any;
      if (cam && aiVisual.chromaEyedropperActive) {
        const norm = logicalToVideoNorm(x, y, cam);
        if (norm) {
          const hex = sampleAreaAverageHex(cam, norm.vx, norm.vy);
          if (hex) {
            const existing = Array.isArray(aiVisual.chromaSamples) ? aiVisual.chromaSamples : [];
            const nextSamples = existing.includes(hex)
              ? existing
              : [...existing, hex].slice(-6);
            updateAiVisualSettings({
              chromaColor: hex,
              chromaSamples: nextSamples,
              chromaPickMode: 'picker',
            });
          }
        }
        return;
      }

      if (cam && aiVisual.chromaBrushActive) {
        const norm = logicalToVideoNorm(x, y, cam);
        if (norm) {
          const strokeId = uuidv4();
          const pt = { x: norm.vx, y: norm.vy };
          const existing: ChromaBrushStroke[] = Array.isArray(cam.chromaMaskStrokes)
            ? cam.chromaMaskStrokes
            : [];
          const newStroke: ChromaBrushStroke = {
            id: strokeId,
            mode: aiVisual.chromaBrushMode,
            size: aiVisual.chromaBrushSize / 640,
            softness: aiVisual.chromaBrushSoftness,
            strength: aiVisual.chromaBrushStrength,
            points: [pt],
          };
          chromaRedoRef.current.delete(cam.id);
          chromaBrushPaintingRef.current = {
            active: true,
            sourceId: cam.id,
            strokeId,
            points: [pt],
          };
          const nextStrokes = [...existing, newStroke];
          dispatch({
            type: 'UPDATE_SOURCE',
            payload: { sceneId: activeScene.id, sourceId: cam.id, updates: { chromaMaskStrokes: nextStrokes } as any },
          });
          window.dispatchEvent(
            new CustomEvent('mystudio-chroma-brush-history', {
              detail: { undoCount: nextStrokes.length, redoCount: 0 },
            })
          );
        }
        return;
      }
    }
    
    // Check if we are in drawing mode for Draw or Blur
    const drawingSources = activeScene.sources.filter(s => 
      (s.type === 'draw' || s.type === 'blur') && 
      s.visible && 
      ((s as any).activeTool === 'pen' || (s as any).activeTool === 'eraser')
    ).sort((a, b) => b.zIndex - a.zIndex);
    
    const activeDrawSrc = drawingSources[0] as any;

    if (activeDrawSrc) {
      const newPathId = uuidv4();
      drawingRef.current = { isDrawing: true, currentPathId: newPathId, activeSourceId: activeDrawSrc.id, activePoints: [{ x, y }] };
      const newPath = {
        id: newPathId,
        tool: activeDrawSrc.activeTool,
        points: [{ x, y }],
        color: activeDrawSrc.activeColor || (activeDrawSrc.type === 'draw' ? '#FF0000' : '#000000'),
        size: activeDrawSrc.activeSize || (activeDrawSrc.type === 'draw' ? 5 : 30)
      };
      dispatch({ 
        type: 'UPDATE_SOURCE', 
        payload: { sceneId: activeScene.id, sourceId: activeDrawSrc.id, updates: { paths: [...(activeDrawSrc.paths || []), newPath] } } 
      });
      return;
    }

    // 0. Check if clicked an active time overlay (timer, clock, stopwatch)
    const hitOverlay = [...activeTimeOverlayBounds].reverse().find(b => 
      x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
    );
    if (hitOverlay) {
      setDraggingTimeOverlay(hitOverlay.type);
      dragStartTimeOverlay.current = { x, y, sourceX: hitOverlay.x, sourceY: hitOverlay.y };
      return;
    }

    // 0b. Check selected Animal / Emoji / positioned effect edge/corner resize, outside-corner rotate, or body move
    const interactiveEffects = (activeScene.selectedEffects || []).filter(
      (ef) =>
        ef.enabled &&
        (ef.effectId.startsWith('animal-') ||
          ef.effectId.startsWith('food-') ||
          ef.effectId.startsWith('object-') ||
          ef.effectId.startsWith('sport-') ||
          ef.effectId.startsWith('school-') ||
          ef.effectId.startsWith('noto-') ||
          ef.effectId.startsWith('emoji-') ||
          ef.effectId.startsWith('gif-') ||
          ef.effectId.startsWith('custom-'))
    );
    // Match renderMagicEffects draw order: blackboards sit behind other stickers
    const orderedInteractiveEffects = [
      ...interactiveEffects.filter((ef) => ef.effectId === 'school-blackboard'),
      ...interactiveEffects.filter((ef) => ef.effectId !== 'school-blackboard'),
    ];
    const displayScale = canvasRef.current
      ? Math.min(canvasRef.current.getBoundingClientRect().width / 1920, canvasRef.current.getBoundingClientRect().height / 1080)
      : 0.5;

    if (selectedEffectId) {
      const selEff = orderedInteractiveEffects.find((ef) => ef.instanceId === selectedEffectId);
      if (selEff) {
        const hit = hitTestInteractiveEffect(x, y, selEff, displayScale, true);
        if (hit) {
          effectDragRef.current = {
            mode: hit.mode,
            instanceId: selEff.instanceId,
            startX: x,
            startY: y,
            origX: selEff.x,
            origY: selEff.y,
            origSize: selEff.size,
            origRotation: selEff.rotation || 0,
          };
          setCursorStyle(hit.cursor);
          return;
        }
      }
    }

    const hitEff = [...orderedInteractiveEffects].reverse().find((ef) => hitTestInteractiveEffect(x, y, ef, displayScale, false) !== null);
    if (hitEff) {
      onSelectSource(null);
      setSelectedEffectId(hitEff.instanceId);
      effectDragRef.current = {
        mode: 'move',
        instanceId: hitEff.instanceId,
        startX: x,
        startY: y,
        origX: hitEff.x,
        origY: hitEff.y,
        origSize: hitEff.size,
        origRotation: hitEff.rotation || 0,
      };
      setCursorStyle('move');
      return;
    }
    setSelectedEffectId(null);

    if (selectedSourceId) {
      const selectedSource = activeScene.sources.find(s => s.id === selectedSourceId);
      if (selectedSource && !selectedSource.locked && selectedSource.visible) {
        const sx = selectedSource.transform.x;
        const sy = selectedSource.transform.y;
        const sw = selectedSource.transform.width;
        const sh = selectedSource.transform.height;
        const handleSize = 12; 
        
        const handles = [
          { mode: 'resize-nw', hx: sx, hy: sy },
          { mode: 'resize-n', hx: sx + sw/2, hy: sy },
          { mode: 'resize-ne', hx: sx + sw, hy: sy },
          { mode: 'resize-w', hx: sx, hy: sy + sh/2 },
          { mode: 'resize-e', hx: sx + sw, hy: sy + sh/2 },
          { mode: 'resize-sw', hx: sx, hy: sy + sh },
          { mode: 'resize-s', hx: sx + sw/2, hy: sy + sh },
          { mode: 'resize-se', hx: sx + sw, hy: sy + sh }
        ];

        const clickedHandle = handles.find(h => 
          x >= h.hx - handleSize && x <= h.hx + handleSize &&
          y >= h.hy - handleSize && y <= h.hy + handleSize
        );

        if (clickedHandle) {
          setInteractionMode(clickedHandle.mode);
          dragStart.current = { x, y, sourceX: sx, sourceY: sy, sourceWidth: sw, sourceHeight: sh };
          return;
        }
      }
    }

    const sortedSources = [...activeScene.sources].sort((a, b) => b.type === 'lower-third' && a.type !== 'lower-third' ? 1 : (b.type !== 'lower-third' && a.type === 'lower-third' ? -1 : b.zIndex - a.zIndex));
    const clicked = sortedSources.find(s => 
      s.visible && s.type !== 'lower-third' && s.type !== 'draw' && s.type !== 'blur' && 
      x >= s.transform.x && x <= s.transform.x + s.transform.width &&
      y >= s.transform.y && y <= s.transform.y + s.transform.height
    );

    if (clicked) {
      onSelectSource(clicked.id);
      if (!clicked.locked) {
        setInteractionMode('move');
        dragStart.current = { x, y, sourceX: clicked.transform.x, sourceY: clicked.transform.y, sourceWidth: clicked.transform.width, sourceHeight: clicked.transform.height };
      }
    } else {
      onSelectSource(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    const { x, y } = getLogicalMousePos(e);

    if (effectDragRef.current && activeScene) {
      const drag = effectDragRef.current;
      const currentList = activeScene.selectedEffects || [];
      const target = currentList.find((ef) => ef.instanceId === drag.instanceId);
      if (target) {
        let patch: Partial<typeof target> = {};
        if (drag.mode === 'move') {
          const nx = Math.max(-0.48, Math.min(0.48, drag.origX + (x - drag.startX) / 1920));
          const ny = Math.max(-0.48, Math.min(0.48, drag.origY + (y - drag.startY) / 1080));
          patch = { x: nx, y: ny };
        } else if (drag.mode === 'resize') {
          const ecx = 960 + drag.origX * 1920;
          const ecy = 540 + drag.origY * 1080;
          const startDist = Math.max(20, Math.hypot(drag.startX - ecx, drag.startY - ecy));
          const currDist = Math.max(20, Math.hypot(x - ecx, y - ecy));
          patch = { size: Math.max(0.2, Math.min(2.2, drag.origSize * (currDist / startDist))) };
        } else if (drag.mode === 'rotate') {
          const ecx = 960 + drag.origX * 1920;
          const ecy = 540 + drag.origY * 1080;
          const startAng = Math.atan2(drag.startY - ecy, drag.startX - ecx);
          const currAng = Math.atan2(y - ecy, x - ecx);
          const deltaDeg = ((currAng - startAng) * 180) / Math.PI;
          patch = { rotation: Math.round(drag.origRotation + deltaDeg) };
        }
        dispatch({
          type: 'SET_SCENE_EFFECTS',
          payload: {
            sceneId: activeScene.id,
            selectedEffects: currentList.map((ef) => (ef.instanceId === drag.instanceId ? { ...ef, ...patch } : ef)),
          },
        });
      }
      return;
    }

    if (aiVisual.virtualBgEnabled && aiVisual.virtualBgMode === 'chroma') {
      if (aiVisual.chromaBrushActive) {
        const canvas = canvasRef.current;
        const cam = getActiveChromaCamera() as any;
        if (canvas && cam) {
          const rect = canvas.getBoundingClientRect();
          const scale = Math.min(rect.width / 1920, rect.height / 1080);
          const camDispW = (cam.transform?.width || 1920) * scale * (cam.zoom || 1);
          const radiusPx = Math.max(4, ((aiVisual.chromaBrushSize / 640) * camDispW) / 2);
          setChromaCursor({
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            radiusPx,
            mode: aiVisual.chromaBrushMode,
          });
          if (cursorStyle !== 'none') setCursorStyle('none');

          if (chromaBrushPaintingRef.current?.active && activeScene) {
            const norm = logicalToVideoNorm(x, y, cam);
            if (norm) {
              const pts = chromaBrushPaintingRef.current.points;
              const last = pts[pts.length - 1];
              if (!last || Math.hypot(norm.vx - last.x, norm.vy - last.y) > 0.004) {
                pts.push({ x: norm.vx, y: norm.vy });
                const strokes: ChromaBrushStroke[] = Array.isArray(cam.chromaMaskStrokes)
                  ? [...cam.chromaMaskStrokes]
                  : [];
                const idx = strokes.findIndex((s) => s.id === chromaBrushPaintingRef.current?.strokeId);
                if (idx >= 0) {
                  strokes[idx] = { ...strokes[idx], points: [...pts] };
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene.id,
                      sourceId: cam.id,
                      updates: { chromaMaskStrokes: strokes } as any,
                    },
                  });
                }
              }
            }
          }
        }
        return;
      } else if (aiVisual.chromaEyedropperActive) {
        if (cursorStyle !== 'crosshair') setCursorStyle('crosshair');
        return;
      }
    }

    // 0. Dragging Time Overlay
    if (draggingTimeOverlay) {
      const dx = x - dragStartTimeOverlay.current.x;
      const dy = y - dragStartTimeOverlay.current.y;
      const newX = Math.round(dragStartTimeOverlay.current.sourceX + dx);
      const newY = Math.round(dragStartTimeOverlay.current.sourceY + dy);
      if (draggingTimeOverlay === 'timer') {
        setTimerPos(newX, newY);
      } else if (draggingTimeOverlay === 'clock') {
        setClockPos(newX, newY);
      } else if (draggingTimeOverlay === 'stopwatch') {
        setStopwatchPos(newX, newY);
      }
      return;
    }

    if (drawingRef.current.isDrawing && drawingRef.current.currentPathId) {
      drawingRef.current.activePoints.push({ x, y });
      return;
    }

    // 1. Hover Logic (When not dragging)
    if (!interactionMode) {
      let newCursor = 'default';
      let hoveringPdf = false;

      // Check if hovering over an active time overlay
      const hoveredOverlay = activeTimeOverlayBounds.find(b => 
        x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h
      );
      if (hoveredOverlay) {
        if (cursorStyle !== 'move') {
          setCursorStyle('move');
        }
        return;
      }
      
      if (activeScene && selectedSourceId) {
        const selectedSource = activeScene.sources.find(s => s.id === selectedSourceId);
        if (selectedSource && !selectedSource.locked && selectedSource.visible) {
          const sx = selectedSource.transform.x;
          const sy = selectedSource.transform.y;
          const sw = selectedSource.transform.width;
          const sh = selectedSource.transform.height;
          const handleSize = 12; 
          
          const handles = [
            { mode: 'nwse-resize', hx: sx, hy: sy },
            { mode: 'ns-resize', hx: sx + sw/2, hy: sy },
            { mode: 'nesw-resize', hx: sx + sw, hy: sy },
            { mode: 'ew-resize', hx: sx, hy: sy + sh/2 },
            { mode: 'ew-resize', hx: sx + sw, hy: sy + sh/2 },
            { mode: 'nesw-resize', hx: sx, hy: sy + sh },
            { mode: 'ns-resize', hx: sx + sw/2, hy: sy + sh },
            { mode: 'nwse-resize', hx: sx + sw, hy: sy + sh }
          ];

          const hoveredHandle = handles.find(h => 
            x >= h.hx - handleSize && x <= h.hx + handleSize &&
            y >= h.hy - handleSize && y <= h.hy + handleSize
          );

          if (hoveredHandle) {
            newCursor = hoveredHandle.mode;
            if (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint' || selectedSource.type === 'youtube' || selectedSource.type === 'web' || selectedSource.type === 'screen' || isVideoSource(selectedSource)) hoveringPdf = true;
          } else if (x >= sx && x <= sx + sw && y >= sy && y <= sy + sh) {
            newCursor = (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint') ? 'default' : 'move';
            if (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint' || selectedSource.type === 'youtube' || selectedSource.type === 'web' || selectedSource.type === 'screen' || isVideoSource(selectedSource)) hoveringPdf = true;
          }
        }
      }

      const drawingSources = activeScene?.sources.filter(s => 
        (s.type === 'draw' || s.type === 'blur') && 
        s.visible && 
        ((s as any).activeTool === 'pen' || (s as any).activeTool === 'eraser')
      ).sort((a, b) => b.zIndex - a.zIndex) || [];
      
      const activeDrawSrc = drawingSources[0] as any;
      if (activeDrawSrc) {
        let currentScale = 1;
        if (canvasRef.current) {
          const rect = canvasRef.current.getBoundingClientRect();
          currentScale = Math.min(rect.width / 1920, rect.height / 1080);
        }
        
        const size = activeDrawSrc.activeSize || 5;
        const radius = Math.max(2, (size / 2) * currentScale);
        const diameter = radius * 2;
        const isEraser = activeDrawSrc.activeTool === 'eraser';
        
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${diameter}" height="${diameter}" viewBox="0 0 ${diameter} ${diameter}">
          <circle cx="${radius}" cy="${radius}" r="${Math.max(1, radius - 1)}" fill="none" stroke="${isEraser ? 'black' : 'white'}" stroke-width="1.5" />
          <circle cx="${radius}" cy="${radius}" r="${Math.max(1, radius - 2)}" fill="none" stroke="${isEraser ? 'white' : 'black'}" stroke-width="1.5" />
        </svg>`;
        
        const encoded = encodeURIComponent(svg.trim());
        newCursor = `url("data:image/svg+xml;charset=utf-8,${encoded}") ${radius} ${radius}, crosshair`;
      }

      // Hover cursor for selected Animal / Emoji edge resize, outside-corner rotate, or body move
      if (activeScene && selectedEffectId) {
        const selEff = activeScene.selectedEffects?.find(
          (ef) => ef.instanceId === selectedEffectId && ef.enabled
        );
        if (selEff && (selEff.effectId.startsWith('animal-') || selEff.effectId.startsWith('food-') || selEff.effectId.startsWith('object-') || selEff.effectId.startsWith('sport-') || selEff.effectId.startsWith('school-') || selEff.effectId.startsWith('noto-') || selEff.effectId.startsWith('emoji-') || selEff.effectId.startsWith('gif-') || selEff.effectId.startsWith('custom-'))) {
          const rect = canvasRef.current?.getBoundingClientRect();
          const dScale = rect ? Math.min(rect.width / 1920, rect.height / 1080) : 0.5;
          const hit = hitTestInteractiveEffect(x, y, selEff, dScale, true);
          if (hit) {
            if (cursorStyle !== hit.cursor) setCursorStyle(hit.cursor);
            return;
          }
        }
      }

      if (cursorStyle !== newCursor) {
        setCursorStyle(newCursor);
      }
      if (isPdfHovered !== hoveringPdf) {
        setIsPdfHovered(hoveringPdf);
      }
      return;
    }

    // 2. Drag Logic
    if (!activeScene || !selectedSourceId) return;
    
    const dx = x - dragStart.current.x;
    const dy = y - dragStart.current.y;

    const source = activeScene.sources.find(s => s.id === selectedSourceId);
    if (!source || source.locked) return;

    let newX = dragStart.current.sourceX;
    let newY = dragStart.current.sourceY;
    let newWidth = dragStart.current.sourceWidth;
    let newHeight = dragStart.current.sourceHeight;

    if (interactionMode === 'move') {
      newX += dx;
      newY += dy;
      
      // Clamp movement bounds
      if (newX < 0) newX = 0;
      if (newY < 0) newY = 0;
      if (newX + newWidth > 1920) newX = 1920 - newWidth;
      if (newY + newHeight > 1080) newY = 1080 - newHeight;
    } else {
      const dir = interactionMode.split('-')[1] || '';
      
      if (dir.includes('w')) {
        newX += dx;
        newWidth -= dx;
        if (newX < 0) {
          newWidth += newX; // Reduce width by the overflow
          newX = 0;
        }
      }
      if (dir.includes('e')) {
        newWidth += dx;
        if (newX + newWidth > 1920) {
          newWidth = 1920 - newX;
        }
      }
      if (dir.includes('n')) {
        newY += dy;
        newHeight -= dy;
        if (newY < 0) {
          newHeight += newY; // Reduce height by the overflow
          newY = 0;
        }
      }
      if (dir.includes('s')) {
        newHeight += dy;
        if (newY + newHeight > 1080) {
          newHeight = 1080 - newY;
        }
      }

      if (newWidth < 10) {
        if (dir.includes('w')) newX -= (10 - newWidth);
        newWidth = 10;
      }
      if (newHeight < 10) {
        if (dir.includes('n')) newY -= (10 - newHeight);
        newHeight = 10;
      }
    }

    dispatch({
      type: 'UPDATE_SOURCE',
      payload: {
        sceneId: activeScene.id,
        sourceId: selectedSourceId,
        updates: {
          transform: {
            ...source.transform,
            x: newX,
            y: newY,
            width: newWidth,
            height: newHeight
          }
        }
      }
    });
  };

  const handleMouseUp = () => {
    if (effectDragRef.current) {
      effectDragRef.current = null;
      return;
    }
    if (chromaBrushPaintingRef.current?.active) {
      chromaBrushPaintingRef.current = null;
      return;
    }
    if (drawingRef.current.isDrawing && drawingRef.current.activeSourceId && drawingRef.current.currentPathId) {
      const sourceId = drawingRef.current.activeSourceId;
      const pathId = drawingRef.current.currentPathId;
      const points = [...drawingRef.current.activePoints];
      
      const activeSrc = activeScene?.sources.find(s => s.id === sourceId) as any;
      if (activeSrc) {
         const pathIndex = activeSrc.paths?.findIndex((p: any) => p.id === pathId);
         if (pathIndex !== undefined && pathIndex > -1) {
            const updatedPath = { ...activeSrc.paths[pathIndex] };
            updatedPath.points = points;
            const newPaths = [...activeSrc.paths];
            newPaths[pathIndex] = updatedPath;
            dispatch({ 
              type: 'UPDATE_SOURCE', 
              payload: { sceneId: activeScene!.id, sourceId, updates: { paths: newPaths } } 
            });
         } else {
            const newPath = {
              id: pathId,
              tool: activeSrc.activeTool || 'pen',
              points: points,
              color: activeSrc.activeColor || (activeSrc.type === 'draw' ? '#FF0000' : '#000000'),
              size: activeSrc.activeSize || (activeSrc.type === 'draw' ? 5 : 30)
            };
            dispatch({ 
              type: 'UPDATE_SOURCE', 
              payload: { sceneId: activeScene!.id, sourceId, updates: { paths: [...(activeSrc.paths || []), newPath] } } 
            });
         }
      }
      drawingRef.current = { isDrawing: false, currentPathId: null, activeSourceId: null, activePoints: [] };
      return;
    }
    setInteractionMode(null);
    setDraggingTimeOverlay(null);
  };

  const handleMouseLeave = () => {
    setInteractionMode(null);
    setDraggingTimeOverlay(null);
    setIsPdfHovered(false);
  };

  const handleDoubleClick = (e: React.MouseEvent) => {
    if (!activeScene) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    const sortedSources = [...activeScene.sources].sort((a, b) => b.type === 'lower-third' && a.type !== 'lower-third' ? 1 : (b.type !== 'lower-third' && a.type === 'lower-third' ? -1 : b.zIndex - a.zIndex));
    
    for (const source of sortedSources) {
      if (!source.visible || source.locked) continue;
      
      const sX = source.transform.x;
      const sY = source.transform.y;
      const sW = source.transform.width;
      const sH = source.transform.height;

      if (x >= sX && x <= sX + sW && y >= sY && y <= sY + sH) {
        const cacheKey = source.type === 'pdf' ? `${source.id}_${source.currentPage || 1}` : source.id;
        const frame = frameCache.current[cacheKey];
        if (frame) {
          const frameW = (frame as any).naturalWidth || frame.width;
          const frameH = (frame as any).naturalHeight || frame.height;
          if (frameW && frameH) {
            const ar = frameW / frameH;
            let targetW = 1920;
            let targetH = 1080;
            if (1920 / 1080 > ar) {
              targetW = 1080 * ar;
            } else {
              targetH = 1920 / ar;
            }
            
            dispatch({
              type: 'UPDATE_SOURCE',
              payload: {
                sceneId: activeScene.id,
                sourceId: source.id,
                updates: {
                  transform: {
                    ...source.transform,
                    x: (1920 - targetW) / 2,
                    y: (1080 - targetH) / 2,
                    width: targetW,
                    height: targetH
                  }
                }
              }
            });
            break;
          }
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent) => {
    if (!activeScene || !selectedSourceId) return;
    const selectedSource = activeScene.sources.find(s => s.id === selectedSourceId);
    if (!selectedSource || selectedSource.locked || !selectedSource.visible) return;

    // Handle trackpad pinch-to-zoom or Ctrl+Scroll for all sources
    if (e.ctrlKey) {
      // Scale deltaY for smooth trackpad pinch, but cap it to prevent massive jumps from physical mouse wheels
      const rawDelta = e.deltaY * -0.005; 
      const zoomDelta = Math.sign(rawDelta) * Math.min(Math.abs(rawDelta), 0.15);
      
      let newZoom = (selectedSource.zoom || (selectedSource.type === 'pdf' ? 1.5 : 1)) + zoomDelta;
      newZoom = Math.min(3, Math.max(0.1, newZoom));
      
      dispatch({
        type: 'UPDATE_SOURCE',
        payload: {
          sceneId: activeScene.id,
          sourceId: selectedSource.id,
          updates: { zoom: newZoom }
        }
      });
      return;
    }

    // Only PDFs support vertical document scrolling
    if (selectedSource.type !== 'pdf') return;

    // Use the actual deltaY for smooth trackpad and mouse scrolling
    let newOffset = (selectedSource.scrollOffset || 0) + e.deltaY;
    let newPage = selectedSource.currentPage || 1;
    
    // We use the source's transform height scaled by zoom as the page height for scroll math, plus a 20px gap
    const zoom = selectedSource.zoom || 1;
    const PAGE_HEIGHT = selectedSource.transform.height * zoom + 20; 

    // Handle jumping multiple pages if scrolling very fast
    while (newOffset > PAGE_HEIGHT && newPage < (selectedSource.totalPages || 1)) {
      newPage += 1;
      newOffset -= PAGE_HEIGHT;
    }
    
    while (newOffset < 0 && newPage > 1) {
      newPage -= 1;
      newOffset += PAGE_HEIGHT;
    }
    
    // Clamp to start of first page
    if (newPage === 1 && newOffset < 0) {
      newOffset = 0;
    }
    
    // Prevent scrolling past the end of the last page
    const totalPagesCount = selectedSource.totalPages || 1;
    const totalDocHeight = totalPagesCount * (selectedSource.transform.height * zoom) + (totalPagesCount - 1) * 20;
    
    // If the entire document fits within the bounds, we shouldn't be able to scroll at all
    if (totalDocHeight <= selectedSource.transform.height) {
      newPage = 1;
      newOffset = 0;
    } else if (newPage === totalPagesCount) {
      const maxLastPageOffset = Math.max(0, selectedSource.transform.height * zoom - selectedSource.transform.height);
      if (newOffset > maxLastPageOffset) {
        newOffset = maxLastPageOffset;
      }
    }

    dispatch({ 
      type: 'UPDATE_SOURCE', 
      payload: { 
        sceneId: activeScene.id, 
        sourceId: selectedSource.id, 
        updates: { scrollOffset: newOffset, currentPage: newPage } 
      } 
    });
  };

  const selectedSource = activeScene?.sources.find(s => s.id === selectedSourceId);

  const togglePlay = (id: string) => {
    setPlayingSources(prev => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const previewWrapRef = useRef<HTMLDivElement>(null);
  const [previewBoxSize, setPreviewBoxSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  useEffect(() => {
    const el = previewWrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      const fitW = Math.floor(Math.min(r.width, r.height * (16 / 9)));
      const fitH = Math.floor(fitW * (9 / 16));
      setPreviewBoxSize((prev) => (prev.w === fitW && prev.h === fitH ? prev : { w: fitW, h: fitH }));
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  return (
    <div 
      ref={previewWrapRef}
      className="flex-1 min-w-0 min-h-0 w-full h-full bg-transparent relative overflow-hidden flex items-center justify-center"
      style={{ cursor: cursorStyle }}
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
    >
      <div
        className="relative rounded-xl overflow-hidden bg-[#0E1117] ring-1 ring-slate-200/80 dark:ring-[#2A2D34] shadow-sm shrink-0"
        style={
          previewBoxSize.w > 0 && previewBoxSize.h > 0
            ? { width: `${previewBoxSize.w}px`, height: `${previewBoxSize.h}px` }
            : { width: '100%', aspectRatio: '16 / 9', maxHeight: '100%' }
        }
      >
        <canvas
          id="main-preview-canvas"
          ref={canvasRef}
          className="w-full h-full block"
          onContextMenu={(e) => {
            e.preventDefault();
            window.dispatchEvent(new CustomEvent('open-source-menu', { detail: { x: e.clientX, y: e.clientY, variant: 'preview' } }));
          }}
          onMouseDown={handleMouseDown}
          onDoubleClick={handleDoubleClick}
        />

        {/* On-screen-only face effect status banner (never in recording/stream/snapshot) */}
        {faceEffectBanner && (
          <div
            data-testid="face-effect-banner"
            data-banner-type={faceEffectBanner}
            onMouseDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute top-3 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2.5 rounded-full border border-white/15 bg-slate-900/88 px-3.5 py-1.5 text-[12px] font-medium text-white shadow-lg backdrop-blur-sm whitespace-nowrap"
          >
            <span>
              {faceEffectBanner === 'no-face' && 'No face detected. Look at the camera.'}
              {faceEffectBanner === 'failed' && 'Face effects are not available'}
            </span>
            {faceEffectBanner === 'failed' && (
              <button
                type="button"
                data-testid="face-banner-retry"
                onClick={() => {
                  noFaceSinceRef.current = null;
                  faceBannerRef.current = null;
                  setFaceEffectBanner(null);
                  retryFaceTrackerInit();
                }}
                className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-white hover:bg-white/25 transition-colors cursor-pointer"
              >
                Retry
              </button>
            )}
          </div>
        )}

        {activeScene && selectedEffectId && (() => {
          const selEff = activeScene.selectedEffects?.find((ef) => ef.instanceId === selectedEffectId && ef.enabled);
          if (!selEff) return null;
          const list = activeScene.selectedEffects || [];
          const rect = canvasRef.current?.getBoundingClientRect();
          const cw = rect?.width || previewBoxSize.w || 640;
          const ch = rect?.height || previewBoxSize.h || 360;
          const dScale = Math.min(cw / 1920, ch / 1080);
          const { width, height } = getEffectDisplayDimensions(selEff.effectId, selEff.size, 1920, 1080);
          const rad = ((selEff.rotation || 0) * Math.PI) / 180;
          const rotExtent = (width * 0.5) * Math.abs(Math.sin(rad)) + (height * 0.5) * Math.abs(Math.cos(rad));
          const centerX = cw * 0.5 + selEff.x * 1920 * dScale;
          const centerY = ch * 0.5 + selEff.y * 1080 * dScale;
          const ecyLogical = 540 + selEff.y * 1080;
          const knobBelow = shouldPlaceRotateKnobBelow(ecyLogical, height, selEff.rotation || 0, dScale);
          const itemTop = centerY - rotExtent * dScale;
          const itemBottom = centerY + rotExtent * dScale + (knobBelow ? 34 : 0);
          const barH = 34;
          const placeAbove = itemBottom + 10 + barH > ch - 4 && itemTop - 10 - barH >= 4;
          const topPx = placeAbove
            ? Math.max(4, itemTop - barH - 10)
            : Math.min(ch - barH - 4, itemBottom + 10);
          const leftPx = Math.max(60, Math.min(cw - 60, centerX));

          const updateSel = (patch: Partial<typeof selEff>) =>
            dispatch({
              type: 'SET_SCENE_EFFECTS',
              payload: {
                sceneId: activeScene.id,
                selectedEffects: list.map((ef) => (ef.instanceId === selEff.instanceId ? { ...ef, ...patch } : ef)),
              },
            });

          return (
            <div
              data-testid="effect-mouse-toolbar"
              style={{ top: `${Math.round(topPx)}px`, left: `${Math.round(leftPx)}px` }}
              className="absolute -translate-x-1/2 z-30 flex items-center gap-0.5 rounded-lg bg-white border border-slate-200 px-1.5 py-1 shadow-md"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                title="Flip horizontal"
                aria-label="Flip horizontal"
                onClick={() => updateSel({ flipX: !selEff.flipX })}
                className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <FlipHorizontal2 className="w-3.5 h-3.5 rotate-90" />
              </button>
              <button
                type="button"
                title="Bring to front"
                aria-label="Bring to front"
                onClick={() =>
                  dispatch({
                    type: 'BRING_EFFECT_TO_FRONT',
                    payload: { sceneId: activeScene.id, instanceId: selEff.instanceId },
                  })
                }
                className="p-1.5 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <ArrowUpToLine className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                title="Delete"
                aria-label="Delete"
                onClick={() => {
                  dispatch({
                    type: 'SET_SCENE_EFFECTS',
                    payload: {
                      sceneId: activeScene.id,
                      selectedEffects: list.filter((ef) => ef.instanceId !== selEff.instanceId),
                    },
                  });
                  setSelectedEffectId(null);
                }}
                className="p-1.5 rounded text-rose-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })()}
      </div>

      {/* Empty Preset On-Screen Still Grain Overlay (never drawn onto recording/streaming/snapshot canvas) */}
      {activeScene &&
        !activeScene.sources.some((s) => s.visible) &&
        !activeScene.selectedEffects?.some((e) => e.enabled) && (
        <div
          data-testid="empty-preview-overlay"
          className="absolute inset-0 z-10 overflow-hidden rounded-xl pointer-events-none select-none"
        >
          <TvStaticCanvas
            data-testid="empty-preview-static"
            className="w-full h-full block"
          />
          <div className="absolute bottom-5 left-1/2 -translate-x-1/2 flex items-center gap-2 opacity-35 pointer-events-none">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" className="shrink-0">
              <path
                d="M3 7.5C3 5.8 4.4 4.5 6.1 4.5H9.2C10.9 4.5 12.2 5.9 12.2 7.6V14.2C12.2 15.9 10.8 17.2 9.1 17.2H6C4.3 17.2 3 15.8 3 14.1V7.5Z"
                transform="skewX(-12) translate(2 1)"
                fill="#FFFFFF"
                opacity="0.75"
              />
              <path
                d="M11.5 6.8C11.5 5.1 12.9 3.8 14.6 3.8H17.7C19.4 3.8 20.7 5.2 20.7 6.9V13.5C20.7 15.2 19.3 16.5 17.6 16.5H14.5C12.8 16.5 11.5 15.1 11.5 13.4V6.8Z"
                transform="skewX(-12) translate(2 1)"
                fill="#FFFFFF"
              />
            </svg>
            <span className="text-[13px] font-bold tracking-[0.04em] text-white">
              MYSTUDIO
            </span>
          </div>
        </div>
      )}

      {/* Source Error / Permission / Missing File Overlay */}
      {activeScene && (() => {
        const failedSources = activeScene.sources.filter(
          (s) => s.visible && sourceStatuses[s.id] && sourceStatuses[s.id].status !== 'loading'
        );
        if (failedSources.length === 0) return null;
        return (
          <div
            data-testid="source-status-overlay"
            className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 pointer-events-none p-4"
          >
            {failedSources.map((src) => {
              const info = sourceStatuses[src.id];
              return (
                <div
                  key={src.id}
                  className="pointer-events-auto max-w-sm w-full rounded-xl bg-[#181B22]/95 border border-slate-700/80 shadow-xl px-4 py-3 text-slate-100 flex flex-col gap-2"
                >
                  <div className="text-xs font-semibold text-slate-200 truncate">{src.name}</div>
                  <div className="text-xs text-slate-400">{info.message}</div>
                  <div className="flex items-center gap-2 pt-1">
                    {info.actionType === 'open_screen_privacy' && (
                      <button
                        type="button"
                        onClick={() =>
                          window.electronAPI?.openExternal?.(
                            'x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#00C4CC] text-[#0B1220] text-xs font-semibold hover:opacity-90 cursor-pointer"
                      >
                        {t('Open Privacy Settings')}
                      </button>
                    )}
                    {info.actionType === 'open_camera_privacy' && (
                      <button
                        type="button"
                        onClick={() =>
                          window.electronAPI?.openExternal?.(
                            'x-apple.systempreferences:com.apple.preference.security?Privacy_Camera'
                          )
                        }
                        className="px-2.5 py-1 rounded-lg bg-[#00C4CC] text-[#0B1220] text-xs font-semibold hover:opacity-90 cursor-pointer"
                      >
                        {t('Open Privacy Settings')}
                      </button>
                    )}
                    {info.actionType === 'locate' && (
                      <button
                        type="button"
                        onClick={async () => {
                          let picked: string | null = null;
                          if (src.type === 'pdf') {
                            picked = await window.electronAPI.selectDocumentFile();
                          } else if (src.type === 'powerpoint') {
                            picked = await window.electronAPI.selectPowerPointFile();
                          } else if (src.type === 'image') {
                            picked = await window.electronAPI.selectImageFile();
                          }
                          if (picked) {
                            const updates: any =
                              src.type === 'image' ? { filePath: picked } : { file: picked };
                            dispatch({
                              type: 'UPDATE_SOURCE',
                              payload: { sceneId: activeScene.id, sourceId: src.id, updates },
                            });
                            activeStreams.current.delete(src.id);
                            delete frameCache.current[src.id];
                            setSourceStatus(src.id, null);
                            setSourceRetryTick((n) => n + 1);
                          }
                        }}
                        className="px-2.5 py-1 rounded-lg bg-[#00C4CC] text-[#0B1220] text-xs font-semibold hover:opacity-90 cursor-pointer"
                      >
                        {t('Locate')}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        activeStreams.current.delete(src.id);
                        delete frameCache.current[src.id];
                        setSourceStatus(src.id, null);
                        setSourceRetryTick((n) => n + 1);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-700/80 text-slate-200 text-xs font-medium hover:bg-slate-600 cursor-pointer"
                    >
                      {t('Retry')}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        );
      })()}

      {/* Chroma Key Correction Brush Cursor Outline */}
      {chromaCursor && aiVisual.virtualBgEnabled && aiVisual.virtualBgMode === 'chroma' && aiVisual.chromaBrushActive && (
        <div
          className="pointer-events-none absolute z-30 rounded-full border-2 -translate-x-1/2 -translate-y-1/2 shadow-[0_0_0_1px_rgba(0,0,0,0.45)]"
          style={{
            left: `${chromaCursor.x}px`,
            top: `${chromaCursor.y}px`,
            width: `${chromaCursor.radiusPx * 2}px`,
            height: `${chromaCursor.radiusPx * 2}px`,
            borderColor:
              chromaCursor.mode === 'erase'
                ? '#ef4444'
                : chromaCursor.mode === 'keep'
                  ? '#10b981'
                  : '#ffffff',
          }}
        />
      )}

      {/* Web Source Interact Mode Overlay */}
      {selectedSource && selectedSource.type === 'web' && interactingWebId === selectedSource.id && (() => {
        const getNormCoords = (clientX: number, clientY: number) => {
          const canvas = canvasRef.current;
          if (!canvas) return null;
          const rect = canvas.getBoundingClientRect();
          const scaleX = rect.width / 1920;
          const scaleY = rect.height / 1080;
          const scale = Math.min(scaleX, scaleY);
          const offsetX = (rect.width - 1920 * scale) / 2;
          const offsetY = (rect.height - 1080 * scale) / 2;
          let cx = (clientX - rect.left - offsetX) / scale;
          let cy = (clientY - rect.top - offsetY) / scale;

          const t = selectedSource.transform;
          const centerX = t.x + t.width / 2;
          const centerY = t.y + t.height / 2;
          if (t.rotation) {
            const rad = (-t.rotation * Math.PI) / 180;
            const dx = cx - centerX;
            const dy = cy - centerY;
            cx = centerX + dx * Math.cos(rad) - dy * Math.sin(rad);
            cy = centerY + dx * Math.sin(rad) + dy * Math.cos(rad);
          }
          if (selectedSource.flipX) cx = centerX - (cx - centerX);
          if (selectedSource.flipY) cy = centerY - (cy - centerY);

          const nx = (cx - t.x) / Math.max(1, t.width);
          const ny = (cy - t.y) / Math.max(1, t.height);
          if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
          return { nx, ny };
        };

        const mapBtn = (b: number): 'left' | 'middle' | 'right' =>
          b === 1 ? 'middle' : b === 2 ? 'right' : 'left';

        const getMods = (e: React.KeyboardEvent): string[] => {
          const mods: string[] = [];
          if (e.shiftKey) mods.push('shift');
          if (e.ctrlKey) mods.push('control');
          if (e.altKey) mods.push('alt');
          if (e.metaKey) mods.push('meta');
          return mods;
        };

        return (
          <div
            tabIndex={0}
            autoFocus
            className="absolute inset-0 z-10 outline-none cursor-auto"
            onMouseEnter={() => setIsPdfHovered(true)}
            onContextMenu={(e) => e.preventDefault()}
            onMouseMove={(e) => {
              const pt = getNormCoords(e.clientX, e.clientY);
              if (pt) window.electronAPI.sendWebInput?.(selectedSource.id, { type: 'mouseMove', nx: pt.nx, ny: pt.ny });
            }}
            onMouseDown={(e) => {
              e.stopPropagation();
              e.currentTarget.focus();
              const pt = getNormCoords(e.clientX, e.clientY);
              if (!pt) {
                setInteractingWebId(null);
                return;
              }
              window.electronAPI.sendWebInput?.(selectedSource.id, {
                type: 'mouseDown',
                nx: pt.nx,
                ny: pt.ny,
                button: mapBtn(e.button),
                clickCount: e.detail || 1
              });
            }}
            onMouseUp={(e) => {
              e.stopPropagation();
              const pt = getNormCoords(e.clientX, e.clientY);
              if (pt) {
                window.electronAPI.sendWebInput?.(selectedSource.id, {
                  type: 'mouseUp',
                  nx: pt.nx,
                  ny: pt.ny,
                  button: mapBtn(e.button),
                  clickCount: 1
                });
              }
            }}
            onWheel={(e) => {
              e.stopPropagation();
              const pt = getNormCoords(e.clientX, e.clientY);
              if (pt) {
                window.electronAPI.sendWebInput?.(selectedSource.id, {
                  type: 'mouseWheel',
                  nx: pt.nx,
                  ny: pt.ny,
                  deltaX: -Math.round(e.deltaX),
                  deltaY: -Math.round(e.deltaY)
                });
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setInteractingWebId(null);
                return;
              }
              e.preventDefault();
              e.stopPropagation();
              const mods = getMods(e);
              window.electronAPI.sendWebInput?.(selectedSource.id, {
                type: 'keyDown',
                keyCode: e.key,
                modifiers: mods
              });
              if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
                window.electronAPI.sendWebInput?.(selectedSource.id, {
                  type: 'char',
                  keyCode: e.key,
                  modifiers: mods
                });
              }
            }}
            onKeyUp={(e) => {
              e.preventDefault();
              e.stopPropagation();
              window.electronAPI.sendWebInput?.(selectedSource.id, {
                type: 'keyUp',
                keyCode: e.key,
                modifiers: getMods(e)
              });
            }}
          >
            <div className="absolute top-3 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-full bg-[#0088FF]/90 text-white text-[11px] font-medium shadow-md pointer-events-none select-none">
              Interacting with webpage • Press Esc to exit
            </div>
          </div>
        );
      })()}
      
      {/* Shutter Animation Overlay - Perfectly bound to the video letterbox area */}
      {isShutterAnimating && (() => {
        const videoWidth = 1920 * canvasLayout.scale;
        const videoHeight = 1080 * canvasLayout.scale;
        const diagonal = Math.sqrt(videoWidth * videoWidth + videoHeight * videoHeight);
        
        return (
          <div 
            className="absolute pointer-events-none z-[9999] overflow-hidden flex items-center justify-center"
            style={{
              left: canvasLayout.offsetX,
              top: canvasLayout.offsetY,
              width: videoWidth,
              height: videoHeight,
            }}
          >
            <style>{`
              @keyframes shutter-circle {
                0% { width: ${diagonal}px; height: ${diagonal}px; border-radius: 15%; transform: rotate(0deg); }
                50% { width: 0px; height: 0px; border-radius: 50%; transform: rotate(90deg); }
                100% { width: ${diagonal}px; height: ${diagonal}px; border-radius: 15%; transform: rotate(180deg); }
              }
              .animate-shutter-circle {
                animation: shutter-circle 300ms ease-in-out forwards;
              }
            `}</style>
            <div 
              className="animate-shutter-circle pointer-events-none"
              style={{
                boxShadow: '0 0 0 4000px #000000',
              }}
            />
          </div>
        );
      })()}
      
      {/* PDF Floating Overlay */}
      {selectedSource && selectedSource.type === 'pdf' && isPdfHovered && (() => {
        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;
        
        return (
          <div 
            className="absolute flex items-center space-x-1.5 select-none z-10 -translate-x-1/2 -translate-y-[calc(100%+16px)]"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
          >
            <button 
              disabled={!selectedSource.currentPage || selectedSource.currentPage <= 1}
              onClick={() => dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene!.id, sourceId: selectedSource.id, updates: { currentPage: (selectedSource.currentPage || 1) - 1, scrollOffset: 0 } } })}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] disabled:opacity-40 transition-colors"
              title={t('Previous Page')}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2v12h2.5V2H4zm8 12L6.5 8 12 2v12z"/></svg>
            </button>
            
            <button 
              onClick={() => togglePlay(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] transition-colors"
              title={playingSources.has(selectedSource.id) ? t('Pause Slideshow') : t('Play Slideshow')}
            >
              {playingSources.has(selectedSource.id) ? (
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h2.5v12H4V2zm5.5 0H12v12H9.5V2z"/></svg>
              ) : (
                <svg className="w-3.5 h-3.5 ml-0.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2l9 6-9 6V2z"/></svg>
              )}
            </button>
            
            <button 
              disabled={!selectedSource.totalPages || (selectedSource.currentPage || 1) >= selectedSource.totalPages}
              onClick={() => dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene!.id, sourceId: selectedSource.id, updates: { currentPage: (selectedSource.currentPage || 1) + 1, scrollOffset: 0 } } })}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] disabled:opacity-40 transition-colors"
              title={t('Next Page')}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M12 2v12H9.5V2H12zM4 2l5.5 6L4 14V2z"/></svg>
            </button>

            <div className="flex items-center justify-center px-3 h-8 bg-[#424953] rounded-md text-[13px] font-semibold tracking-wide border-none shadow-sm">
              <span className="text-[#60bbf0]">{selectedSource.currentPage || 1}</span>
              <span className="text-white">/{selectedSource.totalPages || 1}</span>
            </div>
          </div>
        );
      })()}

      {/* PowerPoint Floating Overlay */}
      {selectedSource && selectedSource.type === 'powerpoint' && isPdfHovered && (() => {
        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;
        
        return (
          <div 
            className="absolute flex items-center space-x-1.5 select-none z-10 -translate-x-1/2 -translate-y-[calc(100%+16px)]"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button 
              type="button"
              onClick={() => window.electronAPI.prevPowerPointSlide(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] active:scale-95 transition-all cursor-pointer"
              title={t('Previous Slide')}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2v12h2.5V2H4zm8 12L6.5 8 12 2v12z"/></svg>
            </button>
            
            <button 
              type="button"
              onClick={() => togglePlay(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] active:scale-95 transition-all cursor-pointer"
              title={playingSources.has(selectedSource.id) ? t('Pause Slideshow') : t('Play Slideshow')}
            >
              {playingSources.has(selectedSource.id) ? (
                <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h2.5v12H4V2zm5.5 0H12v12H9.5V2z"/></svg>
              ) : (
                <svg className="w-3.5 h-3.5 ml-0.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2l9 6-9 6V2z"/></svg>
              )}
            </button>
            
            <button 
              type="button"
              onClick={() => window.electronAPI.nextPowerPointSlide(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] active:scale-95 transition-all cursor-pointer"
              title={t('Next Slide')}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M12 2v12H9.5V2H12zM4 2l5.5 6L4 14V2z"/></svg>
            </button>
          </div>
        );
      })()}

      {/* Video Playback & Editing Floating Overlay */}
      {selectedSource && isVideoSource(selectedSource) && isPdfHovered && (() => {
        const videoEl = frameCache.current[selectedSource.id] as HTMLVideoElement | undefined;
        if (!videoEl || !(videoEl instanceof HTMLVideoElement)) return null;

        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;
        const duration = videoEl.duration || 0;
        const currentTime = videoEl.currentTime || 0;
        const speeds = [0.5, 1, 1.5, 2];
        const currentSpeed = videoEl.playbackRate || 1;

        return (
          <div
            className="absolute flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2c343d]/95 backdrop-blur-md border border-white/10 shadow-xl select-none z-20 -translate-x-1/2 -translate-y-[calc(100%+12px)] text-white"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Play / Pause */}
            <button
              type="button"
              onClick={() => {
                if (videoEl.paused) videoEl.play().catch(console.error);
                else videoEl.pause();
                setVideoTick(t => t + 1);
              }}
              className="w-7 h-7 rounded-md bg-[#0088FF] hover:bg-[#0077E6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title={videoEl.paused ? 'Play' : 'Pause'}
            >
              {videoEl.paused ? (
                <svg className="w-3 h-3 ml-0.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2l9 6-9 6V2z"/></svg>
              ) : (
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h2.5v12H4V2zm5.5 0H12v12H9.5V2z"/></svg>
              )}
            </button>

            {/* Restart */}
            <button
              type="button"
              onClick={() => {
                videoEl.currentTime = 0;
                setVideoTick(t => t + 1);
              }}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Restart Video"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/></svg>
            </button>

            {/* Seek Bar + Time */}
            <div className="flex items-center gap-2 px-1">
              <input
                type="range"
                min={0}
                max={duration || 1}
                step={0.1}
                value={Math.min(currentTime, duration || 1)}
                onChange={(e) => {
                  videoEl.currentTime = Number(e.target.value);
                  setVideoTick(t => t + 1);
                }}
                className="w-28 h-1 bg-slate-600 rounded-full appearance-none accent-[#00B4FF] cursor-pointer"
                title="Seek"
              />
              <span className="text-[10.5px] font-medium tabular-nums text-slate-200 whitespace-nowrap">
                {formatVideoTime(currentTime)} / {formatVideoTime(duration)}
              </span>
            </div>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Mute / Volume */}
            <button
              type="button"
              onClick={() => {
                videoEl.muted = !videoEl.muted;
                setVideoTick(t => t + 1);
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                videoEl.muted ? 'bg-red-500/80 hover:bg-red-500 text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title={videoEl.muted ? 'Unmute' : 'Mute'}
            >
              {videoEl.muted ? (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={videoEl.muted ? 0 : videoEl.volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                videoEl.volume = v;
                videoEl.muted = v === 0;
                setVideoTick(t => t + 1);
              }}
              className="w-14 h-1 bg-slate-600 rounded-full appearance-none accent-[#00B4FF] cursor-pointer"
              title="Volume"
            />

            {/* Playback Speed */}
            <button
              type="button"
              onClick={() => {
                const idx = speeds.indexOf(currentSpeed);
                videoEl.playbackRate = speeds[(idx + 1) % speeds.length];
                setVideoTick(t => t + 1);
              }}
              className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[11px] font-semibold tabular-nums cursor-pointer shrink-0"
              title="Playback Speed"
            >
              {currentSpeed}x
            </button>

            {/* Loop */}
            <button
              type="button"
              onClick={() => {
                videoEl.loop = !videoEl.loop;
                setVideoTick(t => t + 1);
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                videoEl.loop ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-300'
              }`}
              title={videoEl.loop ? 'Loop: On' : 'Loop: Off'}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/></svg>
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Rotate 90° */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { transform: { ...selectedSource.transform, rotation: (selectedSource.transform.rotation + 90) % 360 } }
                  }
                });
              }}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Rotate 90°"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5"/></svg>
            </button>

            {/* Flip Horizontal */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { flipX: !selectedSource.flipX }
                  }
                });
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                selectedSource.flipX ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title="Flip Horizontal"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/></svg>
            </button>

            {/* Fit to Screen */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: {
                      transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
                      crop: { left: 0, right: 0, top: 0, bottom: 0 },
                      zoom: 1,
                      flipX: false,
                      flipY: false
                    }
                  }
                });
              }}
              className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-medium cursor-pointer shrink-0"
              title="Fit to Screen & Reset"
            >
              Fit
            </button>
          </div>
        );
      })()}

      {/* YouTube Floating Control Overlay */}
      {selectedSource && selectedSource.type === 'youtube' && isPdfHovered && (() => {
        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;
        const yt = youtubeState[selectedSource.id] || {
          currentTime: 0, duration: 0, seekStart: 0, seekEnd: 0, playing: true, muted: false, volume: 1, playbackRate: 1, loop: false, isLive: false, isAtLiveEdge: false, adShowing: false
        };
        const minSeek = yt.isLive ? yt.seekStart : 0;
        const maxSeek = yt.isLive ? Math.max(minSeek + 1, yt.seekEnd) : Math.max(1, yt.duration);
        const behindLiveSec = yt.isLive ? Math.max(0, Math.round(yt.seekEnd - yt.currentTime)) : 0;
        const speeds = [0.5, 1, 1.5, 2];

        return (
          <div
            className="absolute flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2c343d]/95 backdrop-blur-md border border-white/10 shadow-xl select-none z-20 -translate-x-1/2 -translate-y-[calc(100%+12px)] text-white"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Play / Pause */}
            <button
              type="button"
              onClick={() => {
                const nextPlaying = !yt.playing;
                window.electronAPI.controlYouTube?.(selectedSource.id, nextPlaying ? 'play' : 'pause');
                setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, playing: nextPlaying } }));
              }}
              className="w-7 h-7 rounded-md bg-[#0088FF] hover:bg-[#0077E6] flex items-center justify-center transition-colors cursor-pointer shrink-0"
              title={yt.playing ? 'Pause' : 'Play'}
            >
              {yt.playing ? (
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2h2.5v12H4V2zm5.5 0H12v12H9.5V2z"/></svg>
              ) : (
                <svg className="w-3 h-3 ml-0.5" fill="currentColor" viewBox="0 0 16 16"><path d="M4 2l9 6-9 6V2z"/></svg>
              )}
            </button>

            {/* Rewind 10s */}
            <button
              type="button"
              onClick={() => window.electronAPI.controlYouTube?.(selectedSource.id, 'seekRelative', -10)}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Rewind 10s"
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M8.5 3.5L3 8l5.5 4.5v-9zm5 0L8 8l5.5 4.5v-9z"/></svg>
            </button>

            {/* Forward 10s */}
            <button
              type="button"
              onClick={() => window.electronAPI.controlYouTube?.(selectedSource.id, 'seekRelative', 10)}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Forward 10s"
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M2.5 3.5L8 8l-5.5 4.5v-9zm5 0L13 8l-5.5 4.5v-9z"/></svg>
            </button>

            {/* Skip Ad */}
            {yt.adShowing && (
              <button
                type="button"
                onClick={() => window.electronAPI.controlYouTube?.(selectedSource.id, 'skipAd')}
                className="flex items-center gap-1 px-2 h-7 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-semibold transition-colors cursor-pointer shrink-0"
                title="Skip Ad"
              >
                <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 16 16"><path d="M2 3.5v9l6.5-4.5L2 3.5zm7 0v9l6.5-4.5L9 3.5z"/></svg>
                <span>Skip Ad</span>
              </button>
            )}

            {/* Seek Bar + Time + Live Badge */}
            <div className="flex items-center gap-2 px-1">
              {yt.isLive && (
                <button
                  type="button"
                  onClick={() => window.electronAPI.controlYouTube?.(selectedSource.id, 'goLive')}
                  className={`flex items-center gap-1 px-1.5 h-5 rounded text-[10px] font-bold tracking-wide uppercase transition-colors cursor-pointer shrink-0 ${
                    yt.isAtLiveEdge
                      ? 'bg-red-600 text-white'
                      : 'bg-slate-600/80 hover:bg-red-600 text-slate-200 hover:text-white'
                  }`}
                  title={yt.isAtLiveEdge ? 'Streaming Live' : 'Jump to Live'}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${yt.isAtLiveEdge ? 'bg-white animate-pulse' : 'bg-red-400'}`} />
                  <span>{yt.isAtLiveEdge ? 'LIVE' : 'GO LIVE'}</span>
                </button>
              )}
              <input
                type="range"
                min={minSeek}
                max={maxSeek}
                step={1}
                value={Math.max(minSeek, Math.min(yt.currentTime, maxSeek))}
                onChange={(e) => {
                  const t = Number(e.target.value);
                  window.electronAPI.controlYouTube?.(selectedSource.id, 'seek', t);
                  setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, currentTime: t } }));
                }}
                className="w-24 h-1 bg-slate-600 rounded-full appearance-none accent-[#00B4FF] cursor-pointer"
                title="Seek"
              />
              <span className="text-[10.5px] font-medium tabular-nums text-slate-200 whitespace-nowrap">
                {yt.isLive
                  ? (yt.isAtLiveEdge ? formatVideoTime(yt.currentTime) : `-${formatVideoTime(behindLiveSec)}`)
                  : `${formatVideoTime(yt.currentTime)} / ${formatVideoTime(yt.duration)}`}
              </span>
            </div>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Mute / Volume */}
            <button
              type="button"
              onClick={() => {
                const nextMuted = !yt.muted;
                window.electronAPI.controlYouTube?.(selectedSource.id, nextMuted ? 'mute' : 'unmute');
                setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, muted: nextMuted } }));
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                yt.muted ? 'bg-red-500/80 hover:bg-red-500 text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title={yt.muted ? 'Unmute' : 'Mute'}
            >
              {yt.muted ? (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              )}
            </button>

            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={yt.muted ? 0 : yt.volume}
              onChange={(e) => {
                const v = Number(e.target.value);
                window.electronAPI.controlYouTube?.(selectedSource.id, 'volume', v);
                setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, volume: v, muted: v === 0 } }));
              }}
              className="w-12 h-1 bg-slate-600 rounded-full appearance-none accent-[#00B4FF] cursor-pointer"
              title="Volume"
            />

            {/* Speed */}
            <button
              type="button"
              onClick={() => {
                const idx = speeds.indexOf(yt.playbackRate);
                const nextSpeed = speeds[(idx + 1) % speeds.length];
                window.electronAPI.controlYouTube?.(selectedSource.id, 'speed', nextSpeed);
                setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, playbackRate: nextSpeed } }));
              }}
              className="px-1.5 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-semibold tabular-nums cursor-pointer shrink-0"
              title="Playback Speed"
            >
              {yt.playbackRate}x
            </button>

            {/* Loop */}
            <button
              type="button"
              onClick={() => {
                const nextLoop = !yt.loop;
                window.electronAPI.controlYouTube?.(selectedSource.id, 'loop', nextLoop);
                setYoutubeState(prev => ({ ...prev, [selectedSource.id]: { ...yt, loop: nextLoop } }));
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                yt.loop ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-300'
              }`}
              title={yt.loop ? 'Loop: On' : 'Loop: Off'}
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 2l4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/></svg>
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Rotate 90° */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { transform: { ...selectedSource.transform, rotation: (selectedSource.transform.rotation + 90) % 360 } }
                  }
                });
              }}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Rotate 90°"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5"/></svg>
            </button>

            {/* Flip Horizontal */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { flipX: !selectedSource.flipX }
                  }
                });
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                selectedSource.flipX ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title="Flip Horizontal"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/></svg>
            </button>

            {/* Fit */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: {
                      transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
                      crop: { left: 0, right: 0, top: 0, bottom: 0 },
                      zoom: 1,
                      flipX: false,
                      flipY: false
                    }
                  }
                });
              }}
              className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-medium cursor-pointer shrink-0"
              title="Fit to Screen & Reset"
            >
              Fit
            </button>

            {/* Queue / URL */}
            <button
              type="button"
              onClick={() => {
                setEditingYtSourceId(selectedSource.id);
                setEditingYtUrl('');
              }}
              className="px-2 h-7 rounded-md bg-red-600/90 hover:bg-red-600 text-[10.5px] font-semibold cursor-pointer shrink-0 flex items-center gap-1"
              title="YouTube Queue & URL"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>
              <span>Queue{(((selectedSource as any).queue as string[] | undefined)?.length || 1) > 1 ? ` (${((selectedSource as any).queue as string[]).length})` : ''}</span>
            </button>
          </div>
        );
      })()}

      {/* Web Source Floating Control Overlay */}
      {selectedSource && selectedSource.type === 'web' && isPdfHovered && (() => {
        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;
        const web = webState[selectedSource.id] || {
          url: (selectedSource as any).url || '', title: '', canGoBack: false, canGoForward: false, muted: false, loading: false
        };

        return (
          <div
            className="absolute flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2c343d]/95 backdrop-blur-md border border-white/10 shadow-xl select-none z-20 -translate-x-1/2 -translate-y-[calc(100%+12px)] text-white"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Interact Toggle */}
            <button
              type="button"
              onClick={() => setInteractingWebId(prev => prev === selectedSource.id ? null : selectedSource.id)}
              className={`flex items-center gap-1 px-2 h-7 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer shrink-0 ${
                interactingWebId === selectedSource.id
                  ? 'bg-[#0088FF] text-white'
                  : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title={interactingWebId === selectedSource.id ? 'Exit Interact Mode (Esc)' : 'Interact with Webpage (Click, Scroll, Type)'}
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 3l7.07 16.97 2.51-7.39 7.39-2.51L3 3z"/></svg>
              <span>Interact</span>
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Back */}
            <button
              type="button"
              disabled={!web.canGoBack}
              onClick={() => window.electronAPI.controlWeb?.(selectedSource.id, 'back')}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Back"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7"/></svg>
            </button>

            {/* Forward */}
            <button
              type="button"
              disabled={!web.canGoForward}
              onClick={() => window.electronAPI.controlWeb?.(selectedSource.id, 'forward')}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Forward"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7"/></svg>
            </button>

            {/* Reload */}
            <button
              type="button"
              onClick={() => window.electronAPI.controlWeb?.(selectedSource.id, 'reload')}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Reload Page"
            >
              <svg className={`w-3.5 h-3.5 ${web.loading ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"/></svg>
            </button>

            {/* Mute / Unmute */}
            <button
              type="button"
              onClick={() => {
                const nextMuted = !web.muted;
                window.electronAPI.controlWeb?.(selectedSource.id, nextMuted ? 'mute' : 'unmute');
                setWebState(prev => ({ ...prev, [selectedSource.id]: { ...web, muted: nextMuted } }));
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                web.muted ? 'bg-red-500/80 hover:bg-red-500 text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title={web.muted ? 'Unmute Tab' : 'Mute Tab'}
            >
              {web.muted ? (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6"/></svg>
              ) : (
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
              )}
            </button>

            <div className="w-px h-4 bg-white/15 mx-0.5" />

            {/* Rotate 90° */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { transform: { ...selectedSource.transform, rotation: (selectedSource.transform.rotation + 90) % 360 } }
                  }
                });
              }}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Rotate 90°"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5"/></svg>
            </button>

            {/* Flip Horizontal */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { flipX: !selectedSource.flipX }
                  }
                });
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                selectedSource.flipX ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title="Flip Horizontal"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/></svg>
            </button>

            {/* Transparent Background Toggle */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { transparent: !(selectedSource as any).transparent } as any
                  }
                });
              }}
              className={`px-2 h-7 rounded-md text-[10.5px] font-medium transition-colors cursor-pointer shrink-0 ${
                (selectedSource as any).transparent ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title={(selectedSource as any).transparent ? 'Transparent Overlay: On' : 'Transparent Overlay: Off (White BG)'}
            >
              {(selectedSource as any).transparent ? 'Alpha' : 'White'}
            </button>

            {/* Fit */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: {
                      transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
                      crop: { left: 0, right: 0, top: 0, bottom: 0 },
                      zoom: 1,
                      flipX: false,
                      flipY: false
                    }
                  }
                });
              }}
              className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-medium cursor-pointer shrink-0"
              title="Fit to Screen & Reset"
            >
              Fit
            </button>

            {/* Change URL */}
            <button
              type="button"
              onClick={() => {
                setEditingWebSourceId(selectedSource.id);
                setEditingWebUrl(web.url || (selectedSource as any).url || '');
              }}
              className="px-2 h-7 rounded-md bg-[#0088FF] hover:bg-[#0077E6] text-[10.5px] font-semibold cursor-pointer shrink-0 flex items-center gap-1"
              title="Change Web URL"
            >
              <span>URL</span>
            </button>
          </div>
        );
      })()}

      {/* Desktop / Screen Floating Control Overlay */}
      {selectedSource && selectedSource.type === 'screen' && isPdfHovered && (() => {
        const { scale, offsetX, offsetY } = canvasLayout;
        const cx = selectedSource.transform.x + selectedSource.transform.width / 2;
        const cy = selectedSource.transform.y + selectedSource.transform.height;
        const physicalX = cx * scale + offsetX;
        const physicalY = cy * scale + offsetY;

        return (
          <div
            className="absolute flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#2c343d]/95 backdrop-blur-md border border-white/10 shadow-xl select-none z-20 -translate-x-1/2 -translate-y-[calc(100%+12px)] text-white"
            style={{ left: physicalX, top: physicalY }}
            onMouseEnter={() => setIsPdfHovered(true)}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {/* Select Custom Area */}
            {selectedSource.captureMode !== 'window' && (
              <button
                type="button"
                onClick={async () => {
                  const res = await window.electronAPI.selectScreenArea?.();
                  if (!res) return;
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene!.id,
                      sourceId: selectedSource.id,
                      updates: {
                        captureMode: 'area',
                        displayId: res.displayId,
                        areaNorm: res.areaNorm,
                        name: `Custom Area (${res.widthPx}×${res.heightPx})`
                      }
                    }
                  });
                }}
                className={`px-2 h-7 rounded-md text-[10.5px] font-semibold transition-colors cursor-pointer shrink-0 ${
                  selectedSource.captureMode === 'area' ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
                }`}
                title="Select Custom Screen Area"
              >
                Select Area
              </button>
            )}

            {/* Back to Full Display */}
            {selectedSource.captureMode === 'area' && (
              <button
                type="button"
                onClick={() => {
                  dispatch({
                    type: 'UPDATE_SOURCE',
                    payload: {
                      sceneId: activeScene!.id,
                      sourceId: selectedSource.id,
                      updates: {
                        captureMode: 'display',
                        areaNorm: undefined,
                        name: 'Full Display'
                      }
                    }
                  });
                }}
                className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-medium cursor-pointer shrink-0"
                title="Switch to Full Display"
              >
                Full Screen
              </button>
            )}

            {/* Rotate 90° */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { transform: { ...selectedSource.transform, rotation: (selectedSource.transform.rotation + 90) % 360 } }
                  }
                });
              }}
              className="w-7 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] flex items-center justify-center text-slate-200 transition-colors cursor-pointer shrink-0"
              title="Rotate 90°"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5"/></svg>
            </button>

            {/* Flip Horizontal */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: { flipX: !selectedSource.flipX }
                  }
                });
              }}
              className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                selectedSource.flipX ? 'bg-[#0088FF] text-white' : 'bg-[#424953] hover:bg-[#4e5662] text-slate-200'
              }`}
              title="Flip Horizontal"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3m8-18h3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-3M12 20v2M12 14v2M12 8v2M12 2v2"/></svg>
            </button>

            {/* Fit */}
            <button
              type="button"
              onClick={() => {
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene!.id,
                    sourceId: selectedSource.id,
                    updates: {
                      transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
                      crop: { left: 0, right: 0, top: 0, bottom: 0 },
                      zoom: 1,
                      flipX: false,
                      flipY: false
                    }
                  }
                });
              }}
              className="px-2 h-7 rounded-md bg-[#424953] hover:bg-[#4e5662] text-[10.5px] font-medium cursor-pointer shrink-0"
              title="Fit to Screen & Reset"
            >
              Fit
            </button>
          </div>
        );
      })()}

      {/* Change Web URL Modal */}
      {editingWebSourceId && activeScene && (() => {
        const handleSaveWebUrl = (e: React.FormEvent) => {
          e.preventDefault();
          const trimmed = editingWebUrl.trim();
          if (!trimmed) return;
          const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
          try {
            const parsed = new URL(withScheme);
            if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
            const finalUrl = parsed.toString();
            window.electronAPI.controlWeb?.(editingWebSourceId, 'navigate', finalUrl);
            dispatch({
              type: 'UPDATE_SOURCE',
              payload: {
                sceneId: activeScene.id,
                sourceId: editingWebSourceId,
                updates: { url: finalUrl, name: parsed.hostname || 'Web Source' } as any
              }
            });
            setEditingWebSourceId(null);
            setEditingWebUrl('');
          } catch {}
        };

        return (
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[10000] flex items-center justify-center p-4"
            onMouseDown={() => setEditingWebSourceId(null)}
          >
            <form
              onSubmit={handleSaveWebUrl}
              onMouseDown={(e) => e.stopPropagation()}
              className="w-[340px] rounded-xl bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-2xl p-4 space-y-3"
            >
              <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">Change Web Source URL</h3>
              <input
                autoFocus
                type="text"
                value={editingWebUrl}
                onChange={(e) => setEditingWebUrl(e.target.value)}
                placeholder="https://example.com"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] text-[12px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingWebSourceId(null)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 rounded-lg bg-[#0088FF] hover:bg-[#0077E6] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] text-[11.5px] font-semibold cursor-pointer"
                >
                  Load URL
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* YouTube Queue Modal */}
      {editingYtSourceId && activeScene && (() => {
        const ytSrc = activeScene.sources.find(s => s.id === editingYtSourceId) as any;
        const currentUrl = ytSrc?.url || '';
        const queue: string[] = Array.isArray(ytSrc?.queue) && ytSrc.queue.length > 0
          ? ytSrc.queue
          : (currentUrl ? [currentUrl] : []);

        const getYtId = (raw: string): string | null => {
          try {
            const t = raw.trim();
            if (/^[a-zA-Z0-9_-]{11}$/.test(t)) return t;
            const u = new URL(t.startsWith('http') ? t : `https://${t}`);
            if (u.hostname.includes('youtu.be')) return u.pathname.split('/').filter(Boolean)[0] || null;
            const v = u.searchParams.get('v');
            if (v) return v;
            const p = u.pathname.split('/').filter(Boolean);
            if (['embed', 'live', 'shorts', 'v'].includes(p[0]) && p[1]) return p[1];
          } catch {}
          return null;
        };

        const playQueueUrl = (targetUrl: string, nextQueue: string[]) => {
          dispatch({
            type: 'UPDATE_SOURCE',
            payload: {
              sceneId: activeScene.id,
              sourceId: editingYtSourceId,
              updates: { url: targetUrl, queue: nextQueue } as any
            }
          });
          window.electronAPI.startYouTube?.(editingYtSourceId, targetUrl);
        };

        return (
          <div
            className="fixed inset-0 bg-black/45 backdrop-blur-[3px] z-[10000] flex items-center justify-center p-4 animate-backdrop-in"
            onMouseDown={() => setEditingYtSourceId(null)}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const nextUrl = editingYtUrl.trim();
                if (!nextUrl) return;
                const nextQueue = queue.includes(nextUrl) ? queue : [...queue, nextUrl];
                dispatch({
                  type: 'UPDATE_SOURCE',
                  payload: {
                    sceneId: activeScene.id,
                    sourceId: editingYtSourceId,
                    updates: { queue: nextQueue } as any
                  }
                });
                setEditingYtUrl('');
              }}
              onMouseDown={(e) => e.stopPropagation()}
              className="w-[340px] rounded-xl bg-white dark:bg-[#1B1D21] border border-slate-200/90 dark:border-[#2A2D34] shadow-2xl overflow-hidden animate-modal-in"
            >
              {/* Header */}
              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-[#2A2D34] bg-[#f8fafc] dark:bg-[#181A1E]">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-md bg-red-500/10 flex items-center justify-center">
                    <svg className="w-3 h-3 text-red-500" fill="currentColor" viewBox="0 0 24 24"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1c.5-1.9.5-5.8.5-5.8s0-3.9-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z"/></svg>
                  </span>
                  <h3 className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-100">YouTube Queue</h3>
                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-slate-200/70 dark:bg-[#23262B] text-slate-600 dark:text-slate-400">
                    {queue.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingYtSourceId(null)}
                  className="w-6 h-6 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 dark:hover:text-slate-200 dark:hover:bg-[#252830] transition-colors cursor-pointer"
                  title="Close"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
                </button>
              </div>

              <div className="p-3 space-y-2.5">
                {/* Add URL Input with inline + button */}
                <div className="relative flex items-center">
                  <input
                    autoFocus
                    type="text"
                    value={editingYtUrl}
                    onChange={(e) => setEditingYtUrl(e.target.value)}
                    placeholder="Paste YouTube link & press Enter..."
                    className="w-full h-8 pl-2.5 pr-8 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50/70 dark:bg-[#23262B] text-[11.5px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-slate-400 dark:focus:border-[#00C4CC] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={!editingYtUrl.trim()}
                    className="absolute right-1 w-6 h-6 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:text-white dark:hover:bg-[#2F333B] disabled:opacity-35 disabled:pointer-events-none transition-colors cursor-pointer"
                    title="Add to Queue"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14"/></svg>
                  </button>
                </div>

                {/* Queue List with Video Thumbnails */}
                <div className="max-h-52 overflow-y-auto space-y-1.5 scrollbar-thin">
                  {queue.map((qUrl, idx) => {
                    const isPlayingThis = qUrl === currentUrl;
                    const vid = getYtId(qUrl);
                    return (
                      <div
                        key={`${qUrl}-${idx}`}
                        onClick={() => playQueueUrl(qUrl, queue)}
                        className={`group flex items-center gap-2.5 p-1.5 rounded-lg cursor-pointer transition-all border ${
                          isPlayingThis
                            ? 'bg-[#EEF0FF] dark:bg-[#23262B] border-[#4F46E5]/30 dark:border-[#00C4CC]/40'
                            : 'bg-white dark:bg-[#1B1D21] border-slate-200/70 dark:border-[#2A2D34] hover:bg-slate-50 dark:hover:bg-[#23262B]/60'
                        }`}
                      >
                        <div className="relative w-12 h-7 rounded overflow-hidden bg-slate-900 shrink-0">
                          {vid && (
                            <img
                              src={`https://i.ytimg.com/vi/${vid}/mqdefault.jpg`}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          )}
                          {isPlayingThis && (
                            <span className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full bg-[#4F46E5] dark:bg-[#00C4CC] ring-1 ring-white dark:ring-[#1B1D21]" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className={`text-[11px] truncate ${isPlayingThis ? 'font-semibold text-slate-900 dark:text-white' : 'font-medium text-slate-700 dark:text-slate-200'}`}>
                            {vid ? `Video ${vid}` : qUrl}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate">{qUrl}</div>
                        </div>

                        {queue.length > 1 && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const filtered = queue.filter((_, i) => i !== idx);
                              if (isPlayingThis && filtered[0]) {
                                playQueueUrl(filtered[0], filtered);
                              } else {
                                dispatch({
                                  type: 'UPDATE_SOURCE',
                                  payload: { sceneId: activeScene.id, sourceId: editingYtSourceId, updates: { queue: filtered } as any }
                                });
                              }
                            }}
                            className="opacity-0 group-hover:opacity-100 w-5 h-5 rounded flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 transition-all cursor-pointer shrink-0"
                            title="Remove"
                          >
                            <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </form>
          </div>
        );
      })()}
      
      {/* Helper overlay when no scene */}
      {!activeScene && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <span className="text-white/50 font-medium tracking-wide">{t('Create or select a preset to begin')}</span>
        </div>
      )}
    </div>
  );
};


