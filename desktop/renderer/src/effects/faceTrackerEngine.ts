import { FilesetResolver, FaceLandmarker } from '@mediapipe/tasks-vision';

export interface FacePoint2D {
  x: number; // normalized 0..1 in source frame
  y: number; // normalized 0..1 in source frame
}

export interface TrackedFaceNorm {
  id: number;
  cx: number;         // midpoint between eye centers (0..1)
  cy: number;         // midpoint between eye centers (0..1)
  eyeSpan: number;    // normalized distance between left and right eye centers
  faceWidth: number;  // normalized temple-to-temple width
  faceHeight: number; // normalized forehead-to-chin height
  roll: number;       // radians, head tilt
  yaw: number;        // -1..1, turning left/right
  leftEye: FacePoint2D;
  rightEye: FacePoint2D;
  noseTip: FacePoint2D;
  forehead: FacePoint2D;
  chin: FacePoint2D;
  mouthCenter: FacePoint2D;
  leftCheek: FacePoint2D;
  rightCheek: FacePoint2D;
  lastSeenAt: number;
}

export interface SceneTrackedFace {
  cx: number;
  cy: number;
  eyeSpan: number;
  faceWidth: number;
  faceHeight: number;
  roll: number;
  yaw: number;
  leftEye: FacePoint2D;
  rightEye: FacePoint2D;
  noseTip: FacePoint2D;
  forehead: FacePoint2D;
  chin: FacePoint2D;
  mouthCenter: FacePoint2D;
  leftCheek: FacePoint2D;
  rightCheek: FacePoint2D;
}

let landmarkerPromise: Promise<FaceLandmarker | null> | null = null;
let landmarkerInstance: FaceLandmarker | null = null;
let landmarkerFailed = false;
let lastVideoTimestampMs = 0;

interface SourceFaceState {
  faces: TrackedFaceNorm[];
  lastDetectedAt: number;
}

const SOURCE_FACES = new Map<string, SourceFaceState>();
let detectCanvas: HTMLCanvasElement | null = null;
let detectCtx: CanvasRenderingContext2D | null = null;

async function ensureFaceLandmarker(): Promise<FaceLandmarker | null> {
  if (landmarkerInstance) return landmarkerInstance;
  if (landmarkerFailed) return null;
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      try {
        const vision = await FilesetResolver.forVisionTasks('./mediapipe/wasm');
        for (const delegate of ['GPU', 'CPU'] as const) {
          try {
            const inst = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: {
                modelAssetPath: './mediapipe/face_landmarker.task',
                delegate,
              },
              runningMode: 'VIDEO',
              numFaces: 2,
              minFaceDetectionConfidence: 0.45,
              minFacePresenceConfidence: 0.45,
              minTrackingConfidence: 0.45,
              outputFaceBlendshapes: false,
              outputFacialTransformationMatrixes: false,
            });
            landmarkerInstance = inst;
            return inst;
          } catch {
            // Try CPU delegate if GPU fails
          }
        }
      } catch (err) {
        console.error('[FaceTracker] Failed to initialize offline FaceLandmarker:', err);
      }
      landmarkerFailed = true;
      return null;
    })();
  }
  return landmarkerPromise;
}

export type FaceTrackerStatus = 'idle' | 'loading' | 'ready' | 'failed';

export function getFaceTrackerStatus(): FaceTrackerStatus {
  if (landmarkerFailed) return 'failed';
  if (landmarkerInstance) return 'ready';
  if (landmarkerPromise) return 'loading';
  return 'idle';
}

export function retryFaceTrackerInit(): void {
  landmarkerFailed = false;
  landmarkerPromise = null;
  void ensureFaceLandmarker();
}

const LATEST_CAMERA_FRAMES = new Map<string, { drawable: CanvasImageSource; w: number; h: number }>();

export function registerCameraFrameForFaceCheck(sourceId: string, drawable: CanvasImageSource, w: number, h: number): void {
  if (w > 0 && h > 0) {
    LATEST_CAMERA_FRAMES.set(sourceId, { drawable, w, h });
  }
}

export async function checkFaceInActiveCameraNow(cameraSourceIds: string[]): Promise<'face' | 'no-face' | 'failed'> {
  if (cameraSourceIds.length === 0) return 'no-face';
  const inst = await ensureFaceLandmarker();
  if (!inst) return 'failed';

  const nowMs = performance.now();
  for (const id of cameraSourceIds) {
    const st = SOURCE_FACES.get(id);
    if (st && st.faces.some((f) => nowMs - f.lastSeenAt <= 500)) {
      return 'face';
    }
  }

  for (const id of cameraSourceIds) {
    const frame = LATEST_CAMERA_FRAMES.get(id);
    if (!frame || !frame.drawable) continue;
    try {
      if (!detectCanvas) {
        detectCanvas = document.createElement('canvas');
        detectCtx = detectCanvas.getContext('2d', { willReadFrequently: false });
      }
      const targetW = 320;
      const targetH = Math.max(180, Math.round((targetW * frame.h) / Math.max(1, frame.w)));
      if (detectCanvas.width !== targetW) detectCanvas.width = targetW;
      if (detectCanvas.height !== targetH) detectCanvas.height = targetH;
      if (!detectCtx) continue;
      detectCtx.drawImage(frame.drawable, 0, 0, targetW, targetH);
      const ts = Math.max(lastVideoTimestampMs + 1, Math.round(performance.now()));
      lastVideoTimestampMs = ts;
      const res = inst.detectForVideo(detectCanvas, ts);
      if (res.faceLandmarks && res.faceLandmarks.length > 0) {
        return 'face';
      }
    } catch {
      // Ignore transient frame errors
    }
  }

  return 'no-face';
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpPt(a: FacePoint2D, b: FacePoint2D, t: number): FacePoint2D {
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
}

function extractFaceNorm(landmarks: Array<{ x: number; y: number; z?: number }>, nowMs: number, id: number): TrackedFaceNorm {
  // MediaPipe 468/478 FaceMesh indices:
  // Left eye outer 33, inner 133; Right eye inner 362, outer 263
  // 1: nose tip, 10: forehead top, 152: chin, 13: mouth center, 234: left temple, 454: right temple
  const leOuter = landmarks[33] || landmarks[0];
  const leInner = landmarks[133] || leOuter;
  const reInner = landmarks[362] || landmarks[0];
  const reOuter = landmarks[263] || reInner;
  const le = { x: (leOuter.x + leInner.x) * 0.5, y: (leOuter.y + leInner.y) * 0.5 };
  const re = { x: (reOuter.x + reInner.x) * 0.5, y: (reOuter.y + reInner.y) * 0.5 };

  const nose = landmarks[1] || landmarks[0];
  const fh = landmarks[10] || landmarks[0];
  const ch = landmarks[152] || landmarks[0];
  const mouth = landmarks[13] || nose;
  const lc = landmarks[234] || leOuter;
  const rc = landmarks[454] || reOuter;

  const dx = re.x - le.x;
  const dy = re.y - le.y;
  const roll = Math.atan2(dy, dx);
  const eyeSpan = Math.max(Math.hypot(dx, dy), 0.03);
  const templeDist = Math.hypot(rc.x - lc.x, rc.y - lc.y);
  const faceWidth = Math.max(templeDist, eyeSpan * 2.15, 0.06);
  const faceHeight = Math.max(Math.hypot(ch.x - fh.x, ch.y - fh.y), faceWidth * 1.15, 0.08);

  // Estimate yaw (-1..1) from nose offset relative to midpoint of temples
  const midX = (lc.x + rc.x) * 0.5;
  const rawYaw = (nose.x - midX) / Math.max(faceWidth * 0.35, 0.02);
  const yaw = Math.max(-1, Math.min(1, rawYaw));

  const eyeMidX = (le.x + re.x) * 0.5;
  const eyeMidY = (le.y + re.y) * 0.5;

  return {
    id,
    cx: eyeMidX,
    cy: eyeMidY,
    eyeSpan,
    faceWidth,
    faceHeight,
    roll,
    yaw,
    leftEye: le,
    rightEye: re,
    noseTip: { x: nose.x, y: nose.y },
    forehead: { x: fh.x, y: fh.y },
    chin: { x: ch.x, y: ch.y },
    mouthCenter: { x: mouth.x, y: mouth.y },
    leftCheek: { x: lc.x, y: lc.y },
    rightCheek: { x: rc.x, y: rc.y },
    lastSeenAt: nowMs,
  };
}

export function updateAndGetTrackedFacesForSource(
  sourceId: string,
  frame: CanvasImageSource | undefined,
  srcW: number,
  srcH: number,
  nowMs: number,
  active: boolean
): TrackedFaceNorm[] {
  if (!active || !frame || srcW <= 0 || srcH <= 0) {
    return [];
  }

  let state = SOURCE_FACES.get(sourceId);
  if (!state) {
    state = { faces: [], lastDetectedAt: 0 };
    SOURCE_FACES.set(sourceId, state);
  }

  // Throttle detection to ~30 Hz for smooth 60fps UI without CPU spikes
  if (nowMs - state.lastDetectedAt >= 33) {
    state.lastDetectedAt = nowMs;

    if (!landmarkerInstance) {
      void ensureFaceLandmarker();
    } else {
      try {
        // Downscale to max 384px wide for fast landmark inference
        const maxDim = 384;
        const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
        const dw = Math.max(64, Math.round(srcW * scale));
        const dh = Math.max(64, Math.round(srcH * scale));
        if (!detectCanvas) detectCanvas = document.createElement('canvas');
        if (detectCanvas.width !== dw) detectCanvas.width = dw;
        if (detectCanvas.height !== dh) detectCanvas.height = dh;
        if (!detectCtx) detectCtx = detectCanvas.getContext('2d');
        if (detectCtx) {
          detectCtx.drawImage(frame, 0, 0, dw, dh);
          const ts = Math.max(lastVideoTimestampMs + 1, Math.floor(nowMs));
          lastVideoTimestampMs = ts;
          const result = landmarkerInstance.detectForVideo(detectCanvas, ts);
          const detectedList = result?.faceLandmarks || [];

          if (detectedList.length === 0) {
            // Hide promptly if no face is seen for >150ms
            state.faces = state.faces.filter((f) => nowMs - f.lastSeenAt <= 150);
          } else {
            const rawFaces = detectedList.slice(0, 2).map((lm, i) => extractFaceNorm(lm, nowMs, i));
            const nextFaces: TrackedFaceNorm[] = [];
            const usedPrev = new Set<number>();

            for (const raw of rawFaces) {
              // Match nearest previous face for steady EMA smoothing
              let bestIdx = -1;
              let bestDist = 0.25;
              state.faces.forEach((prev, idx) => {
                if (usedPrev.has(idx)) return;
                const d = Math.hypot(prev.cx - raw.cx, prev.cy - raw.cy);
                if (d < bestDist) {
                  bestDist = d;
                  bestIdx = idx;
                }
              });

              if (bestIdx !== -1) {
                usedPrev.add(bestIdx);
                const prev = state.faces[bestIdx];
                const alpha = 0.42; // steady smoothing, responsive to movement
                nextFaces.push({
                  id: prev.id,
                  cx: lerp(prev.cx, raw.cx, alpha),
                  cy: lerp(prev.cy, raw.cy, alpha),
                  eyeSpan: lerp(prev.eyeSpan, raw.eyeSpan, alpha),
                  faceWidth: lerp(prev.faceWidth, raw.faceWidth, alpha),
                  faceHeight: lerp(prev.faceHeight, raw.faceHeight, alpha),
                  roll: lerp(prev.roll, raw.roll, alpha),
                  yaw: lerp(prev.yaw, raw.yaw, alpha),
                  leftEye: lerpPt(prev.leftEye, raw.leftEye, alpha),
                  rightEye: lerpPt(prev.rightEye, raw.rightEye, alpha),
                  noseTip: lerpPt(prev.noseTip, raw.noseTip, alpha),
                  forehead: lerpPt(prev.forehead, raw.forehead, alpha),
                  chin: lerpPt(prev.chin, raw.chin, alpha),
                  mouthCenter: lerpPt(prev.mouthCenter, raw.mouthCenter, alpha),
                  leftCheek: lerpPt(prev.leftCheek, raw.leftCheek, alpha),
                  rightCheek: lerpPt(prev.rightCheek, raw.rightCheek, alpha),
                  lastSeenAt: nowMs,
                });
              } else {
                nextFaces.push(raw);
              }
            }
            state.faces = nextFaces;
          }
        }
      } catch {
        // Keep last valid smoothed state briefly on transient error
      }
    }
  }

  return state.faces.filter((f) => nowMs - f.lastSeenAt <= 180);
}

export function mapNormFaceToScene(
  face: TrackedFaceNorm,
  srcW: number,
  srcH: number,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  dstX: number,
  dstY: number,
  dstW: number,
  dstH: number,
  flipX: boolean,
  flipY: boolean
): SceneTrackedFace | null {
  if (sw <= 0 || sh <= 0 || dstW <= 0 || dstH <= 0) return null;

  const mapPt = (pt: FacePoint2D): FacePoint2D => {
    const px = pt.x * srcW;
    const py = pt.y * srcH;
    let nx = (px - sx) / sw;
    let ny = (py - sy) / sh;
    if (flipX) nx = 1 - nx;
    if (flipY) ny = 1 - ny;
    return {
      x: dstX + nx * dstW,
      y: dstY + ny * dstH,
    };
  };

  const leftEye = mapPt(face.leftEye);
  const rightEye = mapPt(face.rightEye);
  const forehead = mapPt(face.forehead);
  const chin = mapPt(face.chin);
  const leftCheek = mapPt(face.leftCheek);
  const rightCheek = mapPt(face.rightCheek);
  const center = mapPt({ x: face.cx, y: face.cy });

  const eyeDx = rightEye.x - leftEye.x;
  const eyeDy = rightEye.y - leftEye.y;
  // When flipped horizontally, rightEye.x < leftEye.x, so compute roll consistently
  const orderedDx = flipX ? -eyeDx : eyeDx;
  const orderedDy = flipX ? -eyeDy : eyeDy;
  const roll = Math.atan2(orderedDy, orderedDx);

  const scaleX = dstW / sw;
  const scaleY = dstH / sh;
  const avgScale = (scaleX + scaleY) * 0.5;
  const faceWidth = Math.max(
    Math.hypot(rightCheek.x - leftCheek.x, rightCheek.y - leftCheek.y),
    face.faceWidth * srcW * avgScale
  );
  const faceHeight = Math.max(
    Math.hypot(chin.x - forehead.x, chin.y - forehead.y),
    face.faceHeight * srcH * avgScale
  );

  const eyeSpan = Math.max(
    Math.hypot(rightEye.x - leftEye.x, rightEye.y - leftEye.y),
    face.eyeSpan * srcW * avgScale
  );

  return {
    cx: center.x,
    cy: center.y,
    eyeSpan,
    faceWidth,
    faceHeight,
    roll,
    yaw: flipX ? -face.yaw : face.yaw,
    leftEye,
    rightEye,
    noseTip: mapPt(face.noseTip),
    forehead,
    chin,
    mouthCenter: mapPt(face.mouthCenter),
    leftCheek,
    rightCheek,
  };
}
