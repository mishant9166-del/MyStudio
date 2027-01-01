import type { Crop, LayoutSlot, Scene, SceneSource, AppState, Transform, SelectedMagicEffect } from '../../../../shared/types';
import { v4 as uuidv4 } from 'uuid';

export type SceneAction =
  | { type: 'INIT_STATE'; payload: AppState }
  | { type: 'ADD_SCENE'; payload: { name: string } }
  | { type: 'SELECT_SCENE'; payload: { id: string } }
  | { type: 'DELETE_SCENE'; payload: { id: string } }
  | { type: 'RENAME_SCENE'; payload: { id: string; name: string } }
  | { type: 'SET_SCENE_EFFECTS'; payload: { sceneId: string; selectedEffects: SelectedMagicEffect[] } }
  | { type: 'BRING_EFFECT_TO_FRONT'; payload: { sceneId: string; instanceId: string } }
  | { type: 'ADD_SOURCE'; payload: { sceneId: string; source: SceneSource } }
  | { type: 'UPDATE_SOURCE'; payload: { sceneId: string; sourceId: string; updates: Partial<SceneSource> } }
  | { type: 'REMOVE_SOURCE'; payload: { sceneId: string; sourceId: string } }
  | { type: 'RESTORE_SOURCES'; payload: { sceneId: string; sources: SceneSource[] } }
  | { type: 'APPLY_SOURCE_PATCHES'; payload: { sceneId: string; patches: Array<{ sourceId: string; transform?: Transform; layoutSlot?: LayoutSlot | null; crop?: Crop }> } }
  | { type: 'REORDER_SOURCE'; payload: { sceneId: string; sourceId: string; direction: 'up' | 'down' | 'top' | 'bottom' } }
  | { type: 'SET_RESOLUTION'; payload: { resolution: string } }
  | { type: 'SET_FPS'; payload: { fps: number } };

export const defaultSceneState: AppState = {
  scenes: [],
  activeSceneId: null,
  resolution: '720p',
  fps: 30,
};

export const generateDefaultScene = (): Scene => ({
  id: uuidv4(),
  name: 'Preset 1',
  sources: [
    {
      id: uuidv4(),
      type: 'screen',
      name: 'Screen Capture',
      visible: true,
      locked: false,
      zIndex: 0,
      opacity: 1,
      displayId: '0',
      transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
      crop: { left: 0, right: 0, top: 0, bottom: 0 },
    } as SceneSource,
  ],
});

export const sceneReducer = (state: AppState, action: SceneAction): AppState => {
  switch (action.type) {
    case 'SET_RESOLUTION':
      return { ...state, resolution: action.payload.resolution };
    case 'SET_FPS':
      return { ...state, fps: action.payload.fps };
    case 'INIT_STATE':
      return { ...defaultSceneState, ...action.payload };

    case 'ADD_SCENE': {
      const newScene: Scene = { id: uuidv4(), name: action.payload.name, sources: [] };
      return { ...state, scenes: [...state.scenes, newScene], activeSceneId: newScene.id };
    }

    case 'SELECT_SCENE':
      return { ...state, activeSceneId: action.payload.id };

    case 'DELETE_SCENE': {
      const scenes = state.scenes.filter((s) => s.id !== action.payload.id);
      return {
        ...state,
        scenes,
        activeSceneId: state.activeSceneId === action.payload.id ? scenes[0]?.id || null : state.activeSceneId,
      };
    }

    case 'RENAME_SCENE':
      return {
        ...state,
        scenes: state.scenes.map((s) => (s.id === action.payload.id ? { ...s, name: action.payload.name } : s)),
      };

    case 'SET_SCENE_EFFECTS':
      return {
        ...state,
        scenes: state.scenes.map((s) =>
          s.id === action.payload.sceneId ? { ...s, selectedEffects: action.payload.selectedEffects } : s
        ),
      };

    case 'BRING_EFFECT_TO_FRONT':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId || !s.selectedEffects) return s;
          const target = s.selectedEffects.find((ef) => ef.instanceId === action.payload.instanceId);
          if (!target) return s;
          const rest = s.selectedEffects.filter((ef) => ef.instanceId !== action.payload.instanceId);
          return { ...s, selectedEffects: [...rest, target] };
        }),
      };

    case 'ADD_SOURCE':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          const maxZ = s.sources.reduce((max, src) => Math.max(max, src.zIndex), -1);
          return {
            ...s,
            sources: [...s.sources, { ...action.payload.source, zIndex: maxZ + 1 }],
          };
        }),
      };

    case 'UPDATE_SOURCE':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          return {
            ...s,
            sources: s.sources.map((src) => {
              if (src.id !== action.payload.sourceId) return src;
              const next = { ...src, ...action.payload.updates } as SceneSource;
              // Clear split-screen layoutSlot when the user manually moves or resizes the source
              if (
                action.payload.updates.transform &&
                !Object.prototype.hasOwnProperty.call(action.payload.updates, 'layoutSlot')
              ) {
                delete next.layoutSlot;
              }
              return next;
            }),
          };
        }),
      };

    case 'REMOVE_SOURCE':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          return { ...s, sources: s.sources.filter((src) => src.id !== action.payload.sourceId) };
        }),
      };

    case 'RESTORE_SOURCES':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          const existingIds = new Set(s.sources.map((src) => src.id));
          const toRestore = action.payload.sources.filter((src) => !existingIds.has(src.id));
          if (toRestore.length === 0) return s;
          return {
            ...s,
            sources: [...s.sources, ...toRestore],
          };
        }),
      };

    case 'APPLY_SOURCE_PATCHES': {
      const patchMap = new Map(action.payload.patches.map((p) => [p.sourceId, p]));
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          return {
            ...s,
            sources: s.sources.map((src) => {
              const patch = patchMap.get(src.id);
              if (!patch) return src;
              const next = {
                ...src,
                ...(patch.transform ? { transform: { ...patch.transform } } : {}),
                ...(patch.crop ? { crop: { ...patch.crop } } : {}),
              } as SceneSource;
              if (patch.layoutSlot === null) {
                delete next.layoutSlot;
              } else if (patch.layoutSlot) {
                next.layoutSlot = { ...patch.layoutSlot };
              }
              return next;
            }),
          };
        }),
      };
    }

    case 'REORDER_SOURCE':
      return {
        ...state,
        scenes: state.scenes.map((s) => {
          if (s.id !== action.payload.sceneId) return s;
          const sources = [...s.sources]
            .map((src) => ({ ...src }))
            .sort((a, b) => a.zIndex - b.zIndex);
          const index = sources.findIndex((src) => src.id === action.payload.sourceId);
          if (index === -1) return s;

          if (action.payload.direction === 'up' && index < sources.length - 1) {
            const temp = sources[index].zIndex;
            sources[index].zIndex = sources[index + 1].zIndex;
            sources[index + 1].zIndex = temp;
          } else if (action.payload.direction === 'down' && index > 0) {
            const temp = sources[index].zIndex;
            sources[index].zIndex = sources[index - 1].zIndex;
            sources[index - 1].zIndex = temp;
          } else if (action.payload.direction === 'top') {
            const maxZ = sources[sources.length - 1].zIndex;
            sources[index].zIndex = maxZ + 1;
          } else if (action.payload.direction === 'bottom') {
            const minZ = sources[0].zIndex;
            sources[index].zIndex = minZ - 1;
          }

          return { ...s, sources };
        }),
      };

    default:
      return state;
  }
};
