export type AutoFrameStrength = 'subtle' | 'medium' | 'tight';
export type AiSmartPreset = 'none' | 'podcast' | 'lowlight' | 'presentation' | 'shorts_ready';
export type VirtualBgMode = 'blur' | 'replace' | 'chroma';
export type VirtualBgPreset = 'studio-dark' | 'ocean-blue' | 'warm-sunset' | 'soft-bokeh' | 'custom';
export type ChromaAlgorithm = 'yuv' | 'hsl';
export type ChromaPickMode = 'picker' | 'auto';
export type ChromaBrushMode = 'erase' | 'keep' | 'reset';

export interface AiVisualSettings {
  autoFraming: boolean;
  autoFramingStrength: AutoFrameStrength;
  relighting: boolean;
  relightingIntensity: number; // 0 - 100
  eyeContactGlow: boolean;
  skinSmooth: boolean;
  portraitFocusBlur: boolean;
  liveCaptions: boolean;
  liveCaptionLanguage: string; // 'auto' or target language label like 'English', 'Hindi', 'Spanish'
  burnCaptionsIntoCanvas: boolean;
  smartPreset: AiSmartPreset;
  // Virtual Background
  virtualBgEnabled: boolean;
  virtualBgMode: VirtualBgMode;
  virtualBgBlurAmount: number; // 0 - 100
  virtualBgReplacePreset: VirtualBgPreset;
  virtualBgCustomImage: string; // data URL
  chromaColor: string; // hex e.g. #00B140
  chromaSamples: string[]; // multiple sampled shades (light, medium, dark green)
  chromaSimilarity: number; // 1 - 100
  chromaSmoothness: number; // 0 - 100
  chromaSpillReduction: number; // 0 - 100
  chromaBackdrop: string; // '' = transparent, or image URL
  chromaPickMode: ChromaPickMode;
  chromaBlurContour: number; // 0 - 100
  chromaAlgorithm: ChromaAlgorithm;
  chromaShrinkContour: number; // 0 - 100
  chromaEdgeSoftness: number; // 0 - 100
  chromaEdgeShrink: number; // 0 - 100
  chromaTemporalSmoothing: number; // 0 - 100
  chromaDebugMask: boolean;
  chromaEyedropperActive: boolean;
  chromaBrushActive: boolean;
  chromaBrushMode: ChromaBrushMode;
  chromaBrushSize: number; // 6 - 100
  chromaBrushSoftness: number; // 0 - 100
  chromaBrushStrength: number; // 10 - 100
  chromaSpillToggle: boolean;
  chromaHueRange: number; // 0 - 100
  chromaSatRange: number; // 0 - 100
  chromaLightRange: number; // 0 - 100
  virtualBgEdgeFeather: number; // 0 - 100
  virtualBgEdgeRefinement: boolean;
  virtualBgBlurDebugMask: boolean;
}

export const AI_VISUAL_STORAGE_KEY = 'mystudio_ai_visual_settings_v1';
export const AI_VISUAL_EVENT = 'mystudio-ai-visual-change';
export const AI_LIVE_CAPTION_TEXT_EVENT = 'mystudio-ai-live-caption-text';

export const DEFAULT_AI_VISUAL_SETTINGS: AiVisualSettings = {
  autoFraming: false,
  autoFramingStrength: 'medium',
  relighting: false,
  relightingIntensity: 65,
  eyeContactGlow: false,
  skinSmooth: false,
  portraitFocusBlur: false,
  liveCaptions: false,
  liveCaptionLanguage: 'auto',
  burnCaptionsIntoCanvas: true,
  smartPreset: 'none',
  virtualBgEnabled: false,
  virtualBgMode: 'blur',
  virtualBgBlurAmount: 35,
  virtualBgReplacePreset: 'custom',
  virtualBgCustomImage: '',
  chromaColor: '#00B140',
  chromaSamples: ['#00B140'],
  chromaSimilarity: 42,
  chromaSmoothness: 28,
  chromaSpillReduction: 45,
  chromaBackdrop: '',
  chromaPickMode: 'picker',
  chromaBlurContour: 25,
  chromaAlgorithm: 'yuv',
  chromaShrinkContour: 15,
  chromaEdgeSoftness: 30,
  chromaEdgeShrink: 15,
  chromaTemporalSmoothing: 45,
  chromaDebugMask: false,
  chromaEyedropperActive: false,
  chromaBrushActive: false,
  chromaBrushMode: 'erase',
  chromaBrushSize: 32,
  chromaBrushSoftness: 40,
  chromaBrushStrength: 100,
  chromaSpillToggle: false,
  chromaHueRange: 30,
  chromaSatRange: 25,
  chromaLightRange: 20,
  virtualBgEdgeFeather: 35,
  virtualBgEdgeRefinement: true,
  virtualBgBlurDebugMask: false,
};

let currentVisualSettings: AiVisualSettings = (() => {
  try {
    const raw = localStorage.getItem(AI_VISUAL_STORAGE_KEY);
    if (raw) {
      return {
        ...DEFAULT_AI_VISUAL_SETTINGS,
        ...JSON.parse(raw),
        chromaEyedropperActive: false,
        chromaBrushActive: false,
      };
    }
  } catch {}
  return { ...DEFAULT_AI_VISUAL_SETTINGS };
})();

const AI_SCENE_VISUAL_KEY = 'mystudio_ai_scene_visual_v1';
let activeSceneIdForVisual: string | null = null;
const sceneVisualMap: Record<string, AiVisualSettings> = (() => {
  try {
    const raw = localStorage.getItem(AI_SCENE_VISUAL_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {};
})();

let currentLiveCaptionText = '';

export function getAiVisualSettings(): AiVisualSettings {
  return currentVisualSettings;
}

export function getAiVisualSettingsForScene(sceneId: string | null | undefined): AiVisualSettings {
  if (sceneId && sceneVisualMap[sceneId]) {
    return {
      ...DEFAULT_AI_VISUAL_SETTINGS,
      ...sceneVisualMap[sceneId],
      chromaEyedropperActive: false,
      chromaBrushActive: false,
    };
  }
  return currentVisualSettings;
}

export function setActiveAiSceneId(sceneId: string | null): void {
  activeSceneIdForVisual = sceneId;
  if (!sceneId) return;
  if (sceneVisualMap[sceneId]) {
    currentVisualSettings = {
      ...DEFAULT_AI_VISUAL_SETTINGS,
      ...sceneVisualMap[sceneId],
      chromaEyedropperActive: false,
      chromaBrushActive: false,
    };
    try {
      localStorage.setItem(AI_VISUAL_STORAGE_KEY, JSON.stringify(currentVisualSettings));
    } catch {}
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(AI_VISUAL_EVENT, { detail: currentVisualSettings }));
    }
  } else {
    sceneVisualMap[sceneId] = { ...currentVisualSettings };
    try {
      localStorage.setItem(AI_SCENE_VISUAL_KEY, JSON.stringify(sceneVisualMap));
    } catch {}
  }
}

export function updateAiVisualSettings(patch: Partial<AiVisualSettings>): AiVisualSettings {
  currentVisualSettings = { ...currentVisualSettings, ...patch };
  if (activeSceneIdForVisual) {
    sceneVisualMap[activeSceneIdForVisual] = { ...currentVisualSettings };
    try {
      localStorage.setItem(AI_SCENE_VISUAL_KEY, JSON.stringify(sceneVisualMap));
    } catch {}
  }
  try {
    localStorage.setItem(AI_VISUAL_STORAGE_KEY, JSON.stringify(currentVisualSettings));
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_VISUAL_EVENT, { detail: currentVisualSettings }));
  }
  return currentVisualSettings;
}

export function applyAiSmartPreset(preset: AiSmartPreset): AiVisualSettings {
  switch (preset) {
    case 'podcast':
      return updateAiVisualSettings({
        smartPreset: 'podcast',
        autoFraming: true,
        autoFramingStrength: 'medium',
        relighting: true,
        relightingIntensity: 60,
        eyeContactGlow: true,
        skinSmooth: true,
        portraitFocusBlur: true,
      });
    case 'lowlight':
      return updateAiVisualSettings({
        smartPreset: 'lowlight',
        relighting: true,
        relightingIntensity: 90,
        eyeContactGlow: true,
        skinSmooth: false,
      });
    case 'presentation':
      return updateAiVisualSettings({
        smartPreset: 'presentation',
        autoFraming: true,
        autoFramingStrength: 'subtle',
        relighting: true,
        relightingIntensity: 50,
        liveCaptions: true,
        portraitFocusBlur: false,
      });
    case 'shorts_ready':
      return updateAiVisualSettings({
        smartPreset: 'shorts_ready',
        autoFraming: true,
        autoFramingStrength: 'tight',
        relighting: true,
        relightingIntensity: 70,
        eyeContactGlow: true,
        liveCaptions: true,
        burnCaptionsIntoCanvas: true,
      });
    case 'none':
    default:
      return updateAiVisualSettings({
        smartPreset: 'none',
        autoFraming: false,
        relighting: false,
        eyeContactGlow: false,
        skinSmooth: false,
        portraitFocusBlur: false,
      });
  }
}

export function getLiveCaptionText(): string {
  return currentLiveCaptionText;
}

export function setLiveCaptionText(text: string): void {
  currentLiveCaptionText = text;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(AI_LIVE_CAPTION_TEXT_EVENT, { detail: text }));
  }
}
