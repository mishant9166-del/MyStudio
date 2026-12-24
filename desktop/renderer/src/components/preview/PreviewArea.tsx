import { useEffect, useRef, useState } from 'react';
import { useScenes } from '../../context/SceneContext';
import { useTime } from '../../context/TimeContext';
import { useLanguage } from '../../context/LanguageContext';
import { drawLowerThird } from '../effects/LowerThirdRenderer';
import { drawTimeOverlays, activeTimeOverlayBounds } from '../time/TimeRenderer';
import {
  GENERAL_SETTINGS_EVENT,
  loadGeneralSettings,
  type GeneralSettingsState,
} from '../../utils/generalSettings';
import { v4 as uuidv4 } from 'uuid';

import { getPdfPageAsCanvas, hasPdfCached } from '../../services/pdfService';

interface Props {
  selectedSourceId: string | null;
  onSelectSource: (id: string | null) => void;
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

const drawAnimatedStaticBackground = (ctx: CanvasRenderingContext2D, now: number) => {
  const frames = getPreviewStaticFrames();
  if (!frames || frames.length === 0) {
    ctx.fillStyle = '#222528';
    ctx.fillRect(0, 0, 1920, 1080);
    return;
  }

  // Flip noise frames smoothly (~22 fps) for TV snow blink + scroll gently top-to-bottom
  const frameIdx = Math.floor(now / 45) % frames.length;
  const staticFrame = frames[frameIdx];
  const scrollY = (now * 0.16) % 1080;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, 1920, 1080);
  ctx.clip();

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(staticFrame, 0, scrollY - 1080, 1920, 1080);
  ctx.drawImage(staticFrame, 0, scrollY, 1920, 1080);

  // Rolling top-to-bottom analog TV hum/scan interference bands
  const bandY1 = ((now * 0.18) % 1480) - 260;
  const bandH1 = 260;
  const bandGrad1 = ctx.createLinearGradient(0, bandY1, 0, bandY1 + bandH1);
  bandGrad1.addColorStop(0, 'rgba(0, 0, 0, 0)');
  bandGrad1.addColorStop(0.32, 'rgba(0, 0, 0, 0.20)');
  bandGrad1.addColorStop(0.55, 'rgba(255, 255, 255, 0.04)');
  bandGrad1.addColorStop(0.78, 'rgba(0, 0, 0, 0.22)');
  bandGrad1.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bandGrad1;
  ctx.fillRect(0, bandY1, 1920, bandH1);

  const bandY2 = ((now * 0.36 + 520) % 1340) - 140;
  const bandH2 = 110;
  const bandGrad2 = ctx.createLinearGradient(0, bandY2, 0, bandY2 + bandH2);
  bandGrad2.addColorStop(0, 'rgba(255, 255, 255, 0)');
  bandGrad2.addColorStop(0.45, 'rgba(255, 255, 255, 0.055)');
  bandGrad2.addColorStop(0.75, 'rgba(0, 0, 0, 0.16)');
  bandGrad2.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = bandGrad2;
  ctx.fillRect(0, bandY2, 1920, bandH2);

  ctx.restore();
};

const drawEmptyPreviewOverlay = (ctx: CanvasRenderingContext2D, showWatermark: boolean) => {
  if (!showWatermark) return;

  // Bottom Center "My Studio" Watermark
  const cx = 960;
  const wy = 945;
  const text = 'my studio';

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

// The canvas will now dynamically resize to its physical container dimensions

export const PreviewArea = ({ selectedSourceId, onSelectSource }: Props) => {
  const { activeScene, dispatch } = useScenes();
  const { t } = useLanguage();
  const { state: timeState, setClockPos, setStopwatchPos, setTimerPos } = useTime();
  const timeStateRef = useRef(timeState);
  useEffect(() => {
    timeStateRef.current = timeState;
  }, [timeState]);
  const generalSettingsRef = useRef<GeneralSettingsState>(loadGeneralSettings());
  const isWindowHiddenRef = useRef<boolean>(typeof document !== 'undefined' ? document.hidden : false);
  const decodeInFlightRef = useRef<Record<string, boolean>>({});
  const [draggingTimeOverlay, setDraggingTimeOverlay] = useState<'clock' | 'stopwatch' | 'timer' | null>(null);
  const dragStartTimeOverlay = useRef({ x: 0, y: 0, sourceX: 0, sourceY: 0 });
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lowerThirdAnimRef = useRef<Record<string, { progress: number; displayTheme: string; targetTheme: string }>>({});
  const lastTimeRef = useRef<number>(performance.now());
  const scrollOffsetsRef = useRef<Record<string, number>>({});
  
  // Cache for the latest hardware frames and loaded static images
  const frameCache = useRef<Record<string, ImageBitmap | HTMLImageElement | HTMLCanvasElement | HTMLVideoElement>>({});
  const frameQueueRef = useRef<Record<string, ImageBitmap[]>>({});
  
  // Track currently active IPC streams to avoid duplicate starts/stops
  const activeStreams = useRef<Set<string>>(new Set());

  // Interaction State
  // Interaction State
  const [interactionMode, setInteractionMode] = useState<string | null>(null);
  const [cursorStyle, setCursorStyle] = useState('default');
  const [isPdfHovered, setIsPdfHovered] = useState(false);
  const [playingSources, setPlayingSources] = useState<Set<string>>(new Set());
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

    const initial = loadGeneralSettings();
    generalSettingsRef.current = initial;
    (window as any).electronAPI?.setGeneralSettings?.({
      asyncFrame: initial.asyncFrame,
      keepSources: initial.keepSources,
      overlayMode: initial.overlayMode,
      showLogo: initial.showLogo,
      betaDevice: initial.betaDevice,
      hwAccelMode: initial.hwAccelMode,
      hwBufferMode: initial.hwBufferMode,
      videoDevice: initial.videoDevice,
    });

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
    } finally {
      decodeInFlightRef.current[sourceId] = false;
    }
  };

  // 1. Manage Capture Streams based on active scene
  useEffect(() => {
    if (!activeScene) return;

    const neededStreams = new Set<string>();
    
    // Start needed streams and load images
    activeScene.sources.forEach(source => {
      if (source.type === 'camera') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          window.electronAPI.startCamera(source.deviceId, source.id).then(started => {
            if (started) {
              window.electronAPI.onVideoFrame(source.id, (buffer, width, height) => {
                decodeNativeFrame(source.id, buffer, width, height);
              });
            } else {
              // WebRTC camera fallback (macOS or Windows when native C++ engine is absent)
              const startStream = (c: MediaStreamConstraints) => {
                return navigator.mediaDevices.getUserMedia(c).then(async stream => {
                  const shouldPause = isWindowHiddenRef.current && !generalSettingsRef.current.keepSources;
                  if (shouldPause) {
                    stream.getVideoTracks().forEach(track => { track.enabled = false; });
                  }
                  const video = document.createElement('video');
                  video.srcObject = stream;
                  video.muted = true;
                  video.playsInline = true;
                  if (!shouldPause) await video.play();
                  frameCache.current[source.id] = video;
                });
              };
              const constraints: MediaStreamConstraints = {
                audio: false,
                video: source.deviceId ? { deviceId: { exact: source.deviceId } } : true
              };
              startStream(constraints).catch(() => {
                startStream({ audio: false, video: true }).catch(console.error);
              });
            }
          }).catch(console.error);
        }
      } else if (source.type === 'screen') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          window.electronAPI.startScreen(source.displayId, source.id).then(async started => {
            if (started) {
              window.electronAPI.onVideoFrame(source.id, (buffer, width, height) => {
                decodeNativeFrame(source.id, buffer, width, height);
              });
            } else {
              // WebRTC screen fallback (macOS or Windows when native C++ engine is absent)
              try {
                let stream: MediaStream | null = null;
                const screenSourceId = window.electronAPI.getScreenSourceId
                  ? await window.electronAPI.getScreenSourceId(source.displayId)
                  : null;
                if (screenSourceId) {
                  try {
                    const constraints: any = {
                      audio: false,
                      video: {
                        mandatory: {
                          chromeMediaSource: 'desktop',
                          chromeMediaSourceId: screenSourceId,
                          minWidth: 1280,
                          maxWidth: 3840,
                          minHeight: 720,
                          maxHeight: 2160
                        }
                      }
                    };
                    stream = await navigator.mediaDevices.getUserMedia(constraints);
                  } catch (e) {
                    console.warn('getUserMedia desktop capture failed, falling back to getDisplayMedia', e);
                  }
                }
                if (!stream && navigator.mediaDevices.getDisplayMedia) {
                  stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
                }
                if (stream) {
                  const video = document.createElement('video');
                  video.srcObject = stream;
                  video.muted = true;
                  video.playsInline = true;
                  await video.play();
                  frameCache.current[source.id] = video;
                }
              } catch (err) {
                console.error('Screen capture WebRTC fallback error:', err);
              }
            }
          }).catch(console.error);
        }
      } else if (source.type === 'powerpoint') {
        neededStreams.add(source.id);
        if (!activeStreams.current.has(source.id)) {
          activeStreams.current.add(source.id);
          window.electronAPI.startPowerPoint(source.id, source.file!).then((windowId: string | null) => {
            if (windowId) {
              navigator.mediaDevices.getUserMedia({
                audio: false,
                video: {
                  cursor: 'never',
                  mandatory: {
                    chromeMediaSource: 'desktop',
                    chromeMediaSourceId: windowId,
                    minWidth: 1280, maxWidth: 1920,
                    minHeight: 720, maxHeight: 1080
                  }
                } as any
              }).then(stream => {
                const video = document.createElement('video');
                video.srcObject = stream;
                video.muted = true;
                video.play();
                frameCache.current[source.id] = video;
              }).catch(console.error);
            }
          });
        }
      } else if (source.type === 'image') {
        neededStreams.add(source.id);
        if (!frameCache.current[source.id]) {
          window.electronAPI.readImageFile(source.filePath!).then(dataUrl => {
            if (dataUrl) {
              const img = new Image();
              img.onload = () => { frameCache.current[source.id] = img; };
              img.src = dataUrl;
            }
          });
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
                    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: source.id, updates: { totalPages: result.totalPages } } });
                  }
                } else {
                  delete frameCache.current[cacheKey];
                }
              });
            };

            if (hasPdfCached(source.id)) {
              loadPage(""); // Empty string is ignored by getPdfPageAsCanvas if already cached
            } else {
              window.electronAPI.readDocumentFile(source.file).then(base64Data => {
                if (base64Data) loadPage(base64Data);
                else delete frameCache.current[cacheKey];
              });
            }
          }
        });
      }
    });

    // Cleanup unused streams
    activeStreams.current.forEach(sourceId => {
      if (!neededStreams.has(sourceId)) {
        window.electronAPI.removeVideoFrameListener(sourceId);
        window.electronAPI.stopCamera(sourceId).catch(() => {});
        window.electronAPI.stopScreen(sourceId).catch(() => {});
        const cached = frameCache.current[sourceId];
        if (cached && typeof ImageBitmap !== 'undefined' && cached instanceof ImageBitmap) {
          cached.close();
        }
        if (cached && (cached as HTMLVideoElement).srcObject) {
          try {
            const stream = (cached as HTMLVideoElement).srcObject as MediaStream;
            stream.getTracks().forEach(track => track.stop());
            (cached as HTMLVideoElement).srcObject = null;
          } catch (e) {}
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

  }, [activeScene?.id, activeScene?.sources]); // Re-evaluate when sources change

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

  // Frontend MediaRecorder Fallback
  useEffect(() => {
    let mediaRecorder: MediaRecorder | null = null;
    let recordedChunks: Blob[] = [];

    const handleStart = (e: Event) => {
      const customEvent = e as CustomEvent;
      const { settings, fullPath } = customEvent.detail || {};
      if (!settings || !fullPath || !canvasRef.current) return;
      
      try {
        // Capture at desired FPS (default 30)
        const stream = (canvasRef.current as any).captureStream(settings.fps || 30);
        
        // Prioritize hardware-accelerated H264 (avc1) in Chrome, fallback to VP9
        let mimeType = 'video/webm;codecs=vp9';
        if (MediaRecorder.isTypeSupported('video/x-matroska;codecs=avc1')) {
          mimeType = 'video/x-matroska;codecs=avc1';
        } else if (MediaRecorder.isTypeSupported('video/webm;codecs=h264')) {
          mimeType = 'video/webm;codecs=h264';
        }
        
        mediaRecorder = new MediaRecorder(stream, {
          mimeType,
          videoBitsPerSecond: (settings.videoBitrateKbps || 3000) * 1000
        });

        mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunks.push(event.data);
          }
        };

        mediaRecorder.onstop = async () => {
          const blob = new Blob(recordedChunks, { type: mimeType });
          recordedChunks = [];
          try {
            const buffer = await blob.arrayBuffer();
            const success = await window.electronAPI.saveFrontendRecording(fullPath, buffer, settings);
            if (success) {
               // Notify gallery that the file has been successfully written
               window.dispatchEvent(new Event('recording-stopped-successfully'));
            } else {
               console.error("Failed to save frontend recording file.");
               window.dispatchEvent(new Event('recording-stopped-error'));
            }
          } catch (err) {
            console.error("Error generating frontend recording buffer:", err);
            window.dispatchEvent(new Event('recording-stopped-error'));
          }
        };

        mediaRecorder.start(1000);
      } catch (err) {
        console.error("Failed to start MediaRecorder:", err);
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

  // 2. Compositor Loop
  useEffect(() => {
    let animationId: number;
    let backgroundTimerId: ReturnType<typeof setInterval> | null = null;
    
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

      if (physicalWidth <= 0 || physicalHeight <= 0) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.save();

      // --- Coordinate Space Setup (1920x1080) ---
      const scaleX = physicalWidth / 1920;
      const scaleY = physicalHeight / 1080;
      const scale = Math.min(scaleX, scaleY);
      const offsetX = (physicalWidth - 1920 * scale) / 2;
      const offsetY = (physicalHeight - 1080 * scale) / 2;

      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      // Draw the virtual 1920x1080 bounding box background with animated TV static snow
      drawAnimatedStaticBackground(ctx, now);

      const hasPrimaryVisibleSource = activeScene.sources.some(
        s => s.visible && s.type !== 'lower-third'
      );
      const hasVisibleLowerThird = activeScene.sources.some(
        s => s.visible && s.type === 'lower-third'
      );
      if (!hasPrimaryVisibleSource) {
        drawEmptyPreviewOverlay(ctx, !hasVisibleLowerThird && generalSettingsRef.current.showLogo);
      }

      // --- Phase 1: Draw clipped sources ---
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, 1920, 1080);
      ctx.clip();

      const sortedSources = [...activeScene.sources].sort((a, b) => a.type === 'lower-third' && b.type !== 'lower-third' ? 1 : (a.type !== 'lower-third' && b.type === 'lower-third' ? -1 : a.zIndex - b.zIndex));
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

        if (source.type === 'camera' || source.type === 'screen' || source.type === 'image' || source.type === 'pdf' || source.type === 'powerpoint') {
          if (source.cornerRadius && source.cornerRadius > 0) {
            const r = Math.min(w, h) * (source.cornerRadius / 200);
            ctx.beginPath();
            if (ctx.roundRect) {
              ctx.roundRect(x, y, w, h, r);
            } else {
              ctx.rect(x, y, w, h);
            }
            ctx.clip();
          }

          if (source.type === 'pdf') {
            ctx.fillStyle = '#454b51'; 
            ctx.fillRect(x, y, w, h);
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
                    const pdfAr = pfw / pfh;
                    // Fit to height so it matches ManyCam aspect ratio perfectly, scaled by zoom
                    const drawH = h * zoom;
                    const drawW = h * pdfAr * zoom;
                    const offsetX = (w - drawW) / 2;
                    
                    ctx.save();
                    ctx.beginPath();
                    ctx.rect(x, y, w, h);
                    ctx.clip();
                    ctx.drawImage(pgFrame, 0, 0, pfw, pfh, x + offsetX, y + yOffset, drawW, drawH);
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
              }
            } else {
              const zoom = source.zoom || 1;
              const sx = source.crop.left;
              const sy = source.crop.top;
              const sw = fw - source.crop.left - source.crop.right;
              const sh = fh - source.crop.top - source.crop.bottom;
              
              if (sw > 0 && sh > 0) {
                if (zoom !== 1) {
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
            ctx.fillStyle = '#222';
            ctx.fillRect(x, y, w, h);
            ctx.fillStyle = '#555';
            ctx.font = '24px Arial';
            ctx.fillText('Loading...', x + 20, y + 40);
          }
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
      if (timeStateRef.current) {
        drawTimeOverlays(ctx, timeStateRef.current, 1920, 1080);
      }

      if (hasPrimaryVisibleSource && generalSettingsRef.current.showLogo) {
        drawCornerLogoWatermark(ctx);
      }

      ctx.restore(); // End clipping

      // Phase 2: Draw UI Overlays (Handles)
      if (selectedSourceId) {
        const selectedSource = activeScene.sources.find(s => s.id === selectedSourceId);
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

      ctx.restore(); // Restore root transform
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

    animationId = requestAnimationFrame(rafLoop);
    return () => {
      cancelAnimationFrame(animationId);
      if (backgroundTimerId) clearInterval(backgroundTimerId);
      window.removeEventListener(GENERAL_SETTINGS_EVENT, syncBackgroundTicker);
      window.removeEventListener('mystudio-window-visibility', syncBackgroundTicker);
      document.removeEventListener('visibilitychange', syncBackgroundTicker);
    };
  }, [activeScene, selectedSourceId]);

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

  const handleMouseDown = (e: React.MouseEvent) => {
    if (!activeScene) return;
    const { x, y } = getLogicalMousePos(e);
    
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
            if (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint') hoveringPdf = true;
          } else if (x >= sx && x <= sx + sw && y >= sy && y <= sy + sh) {
            newCursor = (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint') ? 'default' : 'move';
            if (selectedSource.type === 'pdf' || selectedSource.type === 'powerpoint') hoveringPdf = true;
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

  return (
    <div 
      className="flex-1 min-w-0 min-h-0 bg-transparent relative overflow-hidden flex items-center justify-center"
      style={{ cursor: cursorStyle }}
      onWheel={handleWheel}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseLeave}
    >
      <canvas
        id="main-preview-canvas"
        ref={canvasRef}
        className="w-full h-full object-contain"
        onContextMenu={(e) => {
          e.preventDefault();
          window.dispatchEvent(new CustomEvent('open-source-menu', { detail: { x: e.clientX, y: e.clientY } }));
        }}
        onMouseDown={handleMouseDown}
        onDoubleClick={handleDoubleClick}
      />
      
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
          >
            <button 
              onClick={() => window.electronAPI.prevPowerPointSlide(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] transition-colors"
              title={t('Previous Slide')}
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
              onClick={() => window.electronAPI.nextPowerPointSlide(selectedSource.id)}
              className="flex items-center justify-center w-8 h-8 bg-[#424953] text-[#d1d5db] rounded-md hover:bg-[#4a5159] transition-colors"
              title={t('Next Slide')}
            >
              <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 16 16"><path d="M12 2v12H9.5V2H12zM4 2l5.5 6L4 14V2z"/></svg>
            </button>
            
            <div className="flex items-center justify-center px-3 h-8 bg-[#424953] rounded-md text-[13px] font-semibold tracking-wide border-none shadow-sm text-white">
              PowerPoint
            </div>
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


