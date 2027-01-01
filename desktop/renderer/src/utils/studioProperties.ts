import type {
  CameraPictureSettings,
  CameraSource,
  ImageSource,
  MediaPictureSettings,
  PowerPointSource,
  SceneSource,
  Transform,
} from '../../../../shared/types';
import type { AiVisualSettings } from '../ai/aiVisualState';

export const DEFAULT_CAMERA_PICTURE: CameraPictureSettings = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
};

/**
 * Converts per-camera Picture settings into a CSS/Canvas2D filter string.
 * Returns `'none'` when all values are at default so zero overhead is added.
 */
export function buildCameraCanvasFilter(pic?: Partial<CameraPictureSettings>): string {
  if (!pic) return 'none';
  const exposure = pic.exposure ?? 0;
  const brightness = pic.brightness ?? 0;
  const contrast = pic.contrast ?? 0;
  const saturation = pic.saturation ?? 0;
  const warmth = pic.warmth ?? 0;

  const isDefault =
    exposure === 0 &&
    brightness === 0 &&
    contrast === 0 &&
    saturation === 0 &&
    warmth === 0;
  if (isDefault) return 'none';

  const parts: string[] = [];
  const brightFactor = Math.max(0.1, Math.pow(2, exposure) * (1 + brightness / 100));
  if (Math.abs(brightFactor - 1) > 0.005) {
    parts.push(`brightness(${brightFactor.toFixed(3)})`);
  }
  const contrastFactor = Math.max(0.1, 1 + contrast / 100);
  if (Math.abs(contrastFactor - 1) > 0.005) {
    parts.push(`contrast(${contrastFactor.toFixed(3)})`);
  }
  const satFactor = Math.max(0, 1 + saturation / 100);
  if (Math.abs(satFactor - 1) > 0.005) {
    parts.push(`saturate(${satFactor.toFixed(3)})`);
  }
  if (warmth > 0) {
    parts.push(`sepia(${(Math.min(100, warmth) * 0.45 / 100).toFixed(3)})`);
  } else if (warmth < 0) {
    parts.push(`hue-rotate(${(Math.max(-100, warmth) * 0.25).toFixed(1)}deg)`);
  }
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function shouldDisableCameraFormatControls(
  isRecording: boolean,
  isStreaming: boolean
): boolean {
  return Boolean(isRecording || isStreaming);
}

export function clampPdfPage(page: number, totalPages?: number): number {
  const max = Math.max(1, Math.floor(totalPages || 1));
  const clean = Math.floor(Number.isFinite(page) ? page : 1);
  return Math.max(1, Math.min(max, clean));
}

export function computePdfPageDrawRect(
  pageW: number,
  pageH: number,
  boxW: number,
  boxH: number,
  fit: 'page' | 'width' | 'fill' = 'page',
  zoom = 1,
  rotationDeg = 0
): { drawW: number; drawH: number; offsetX: number; offsetY: number } {
  const normRot = ((Math.round(rotationDeg / 90) * 90) % 360 + 360) % 360;
  const swapped = normRot === 90 || normRot === 270;
  const effW = swapped ? pageH : pageW;
  const effH = swapped ? pageW : pageH;
  const ar = effW > 0 && effH > 0 ? effW / effH : 16 / 9;
  const boxAr = boxW / Math.max(1, boxH);
  const safeZoom = Math.max(0.25, Math.min(4, zoom || 1));

  let baseW = boxW;
  let baseH = boxH;
  if (fit === 'width') {
    baseW = boxW;
    baseH = baseW / ar;
  } else if (fit === 'fill') {
    if (boxAr > ar) {
      baseW = boxW;
      baseH = baseW / ar;
    } else {
      baseH = boxH;
      baseW = baseH * ar;
    }
  } else {
    // 'page' (contain)
    if (boxAr > ar) {
      baseH = boxH;
      baseW = baseH * ar;
    } else {
      baseW = boxW;
      baseH = baseW / ar;
    }
  }

  const drawW = baseW * safeZoom;
  const drawH = baseH * safeZoom;
  return {
    drawW,
    drawH,
    offsetX: (boxW - drawW) / 2,
    offsetY: (boxH - drawH) / 2,
  };
}

export function shouldRunPptAutoAdvance(source?: PowerPointSource): boolean {
  if (!source) return false;
  return Boolean(source.visible && source.pptAutoAdvance && (source.pptIntervalSec ?? 10) > 0);
}

export const DEFAULT_MEDIA_PICTURE: MediaPictureSettings = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
};

export function isVideoImageSource(source?: SceneSource | ImageSource): boolean {
  if (!source || source.type !== 'image') return false;
  return /\.(mp4|webm|mov|m4v|mkv|avi)$/i.test((source as ImageSource).filePath || '');
}

export function buildMediaCanvasFilter(pic?: Partial<MediaPictureSettings>): string {
  if (!pic) return 'none';
  const brightness = pic.brightness ?? 0;
  const contrast = pic.contrast ?? 0;
  const saturation = pic.saturation ?? 0;
  if (brightness === 0 && contrast === 0 && saturation === 0) return 'none';

  const parts: string[] = [];
  const brightFactor = Math.max(0.1, 1 + brightness / 100);
  if (Math.abs(brightFactor - 1) > 0.005) parts.push(`brightness(${brightFactor.toFixed(3)})`);
  const contrastFactor = Math.max(0.1, 1 + contrast / 100);
  if (Math.abs(contrastFactor - 1) > 0.005) parts.push(`contrast(${contrastFactor.toFixed(3)})`);
  const satFactor = Math.max(0, 1 + saturation / 100);
  if (Math.abs(satFactor - 1) > 0.005) parts.push(`saturate(${satFactor.toFixed(3)})`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

export function clampVideoRange(
  startSec: number,
  endSec: number,
  durationSec: number
): { startSec: number; endSec: number } {
  const max = Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
  const cleanStart = Math.max(0, Number.isFinite(startSec) ? startSec : 0);
  const clampedStart = max > 0 ? Math.min(cleanStart, max) : cleanStart;
  const cleanEnd = Number.isFinite(endSec) ? endSec : max;
  const clampedEnd = max > 0 ? Math.min(Math.max(clampedStart, cleanEnd), max) : Math.max(clampedStart, cleanEnd);
  return { startSec: clampedStart, endSec: clampedEnd };
}

/**
 * Resolves effective AI visual settings for a single camera source so changing
 * one camera's Backdrop (None / Blur / Colour / Image) never silently mutates
 * another camera in the same preset. Old cameras without `backdropMode` keep
 * inheriting the scene's settings unchanged.
 */
export function resolveCameraAiSettings(
  sceneAi: AiVisualSettings,
  camera: CameraSource
): { ai: AiVisualSettings; solidBackdropColor?: string } {
  if (!camera.backdropMode) {
    return { ai: sceneAi };
  }
  const edgePatch: Partial<AiVisualSettings> = {
    ...(typeof camera.backdropEdgeFeather === 'number'
      ? { virtualBgEdgeFeather: camera.backdropEdgeFeather }
      : {}),
    ...(typeof camera.backdropEdgeRefinement === 'boolean'
      ? { virtualBgEdgeRefinement: camera.backdropEdgeRefinement }
      : {}),
    ...(typeof camera.backdropDebugMask === 'boolean'
      ? { virtualBgBlurDebugMask: camera.backdropDebugMask }
      : {}),
  };
  switch (camera.backdropMode) {
    case 'none':
      return { ai: { ...sceneAi, virtualBgEnabled: false } };
    case 'blur':
      return {
        ai: {
          ...sceneAi,
          ...edgePatch,
          virtualBgEnabled: true,
          virtualBgMode: 'blur',
          ...(typeof camera.backdropBlurAmount === 'number'
            ? { virtualBgBlurAmount: camera.backdropBlurAmount }
            : {}),
        },
      };
    case 'color':
      return {
        ai: {
          ...sceneAi,
          ...edgePatch,
          virtualBgEnabled: true,
          virtualBgMode: 'replace',
        },
        solidBackdropColor: camera.backdropColor || '#1D5FE0',
      };
    case 'image':
      return {
        ai: {
          ...sceneAi,
          ...edgePatch,
          virtualBgEnabled: true,
          virtualBgMode: 'replace',
          ...(camera.backdropImage
            ? { virtualBgReplacePreset: 'custom', virtualBgCustomImage: camera.backdropImage }
            : {}),
        },
      };
    case 'chroma':
      return {
        ai: {
          ...sceneAi,
          ...edgePatch,
          virtualBgEnabled: true,
          virtualBgMode: 'chroma',
        },
      };
  }
}

/**
 * Copies ALL inherited preset backdrop settings onto a camera on its first edit
 * so changing one control in an old preset never resets the others.
 */
export function seedCameraBackdropFromScene(
  sceneAi: AiVisualSettings,
  camera: CameraSource,
  override: Partial<CameraSource>
): Partial<CameraSource> {
  if (camera.backdropMode) {
    return override;
  }
  const inheritedMode: NonNullable<CameraSource['backdropMode']> = sceneAi.virtualBgEnabled
    ? sceneAi.virtualBgMode === 'blur'
      ? 'blur'
      : sceneAi.virtualBgMode === 'chroma'
      ? 'chroma'
      : 'image'
    : 'none';
  return {
    backdropMode: inheritedMode,
    backdropBlurAmount: sceneAi.virtualBgBlurAmount,
    backdropEdgeFeather: sceneAi.virtualBgEdgeFeather,
    backdropEdgeRefinement: sceneAi.virtualBgEdgeRefinement,
    backdropDebugMask: sceneAi.virtualBgBlurDebugMask,
    ...(sceneAi.virtualBgCustomImage ? { backdropImage: sceneAi.virtualBgCustomImage } : {}),
    ...override,
  };
}

export const PROPS_LOGICAL_WIDTH = 1920;
export const PROPS_LOGICAL_HEIGHT = 1080;

export const SHORT_VIEWPORT_HEIGHT_THRESHOLD = 600;
/** Exact height needed for 3 collapsed/expanded accordion headers (3 * 36px) + breathing room */
export const ACCORDION_HEADERS_HEIGHT_PX = 108;

/**
 * Decides whether to show single-row tabs instead of stacked accordion bars
 * based on the actual measured container height and open section content height.
 */
export function shouldUsePropertiesTabs(
  availableBodyHeightPx: number,
  activeContentHeightPx: number,
  sectionCount = 3
): boolean {
  if (availableBodyHeightPx <= 0) return false;
  const headersHeight = sectionCount * 36;
  const requiredAccordionHeight = headersHeight + activeContentHeightPx + 16;
  return availableBodyHeightPx < requiredAccordionHeight;
}

export function isShortPropertiesViewport(viewportHeightPx: number): boolean {
  return viewportHeightPx < SHORT_VIEWPORT_HEIGHT_THRESHOLD;
}

export const DEFAULT_APPEARANCE_RESET = {
  cornerRadius: 0,
  opacity: 1,
  borderWidth: 0,
  borderColor: '#FFFFFF',
  shadowEnabled: false,
} as const;

export function computeFitTransform(
  source: SceneSource,
  mode: 'fit' | 'fill' | 'centre'
): Transform {
  const srcW = source.transform.width > 0 ? source.transform.width : PROPS_LOGICAL_WIDTH;
  const srcH = source.transform.height > 0 ? source.transform.height : PROPS_LOGICAL_HEIGHT;
  const ar = srcW / srcH;
  const canvasAr = PROPS_LOGICAL_WIDTH / PROPS_LOGICAL_HEIGHT;

  if (mode === 'centre') {
    return {
      x: (PROPS_LOGICAL_WIDTH - srcW) / 2,
      y: (PROPS_LOGICAL_HEIGHT - srcH) / 2,
      width: srcW,
      height: srcH,
      rotation: source.transform.rotation || 0,
    };
  }

  let width: number;
  let height: number;
  if (mode === 'fit') {
    if (canvasAr > ar) {
      height = PROPS_LOGICAL_HEIGHT;
      width = height * ar;
    } else {
      width = PROPS_LOGICAL_WIDTH;
      height = width / ar;
    }
  } else {
    // fill: cover canvas while preserving aspect ratio
    if (canvasAr > ar) {
      width = PROPS_LOGICAL_WIDTH;
      height = width / ar;
    } else {
      height = PROPS_LOGICAL_HEIGHT;
      width = height * ar;
    }
  }

  return {
    x: (PROPS_LOGICAL_WIDTH - width) / 2,
    y: (PROPS_LOGICAL_HEIGHT - height) / 2,
    width,
    height,
    rotation: source.transform.rotation || 0,
  };
}
