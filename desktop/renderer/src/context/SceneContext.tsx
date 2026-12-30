import { createContext, useContext, useReducer, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Scene, AppState } from '../../../../shared/types';
import {
  defaultSceneState as defaultState,
  generateDefaultScene,
  sceneReducer as reducer,
  type SceneAction as Action,
} from '../utils/sceneReducer';
import { setActiveAiSceneId } from '../ai/aiVisualState';

interface SceneContextType {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  activeScene: Scene | undefined;
}

const SceneContext = createContext<SceneContextType | undefined>(undefined);

export const SceneProvider = ({ children }: { children: ReactNode }) => {
  const [state, dispatch] = useReducer(reducer, defaultState);
  const hydratedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      try {
        const diskResult = await (window as any).electronAPI?.loadSceneState?.();
        if (!cancelled && diskResult?.state?.scenes?.length > 0) {
          hydratedRef.current = true;
          dispatch({ type: 'INIT_STATE', payload: diskResult.state });
          return;
        }
      } catch (e) {
        console.error('Failed to load scenes from app data:', e);
      }

      const saved = localStorage.getItem('VideoStudioState');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.scenes && parsed.scenes.length > 0) {
            let cleanedState = parsed;
            try {
              await (window as any).electronAPI?.saveSceneMigrationBackup?.(saved);
              cleanedState = {
                ...parsed,
                scenes: parsed.scenes.map((sc: Scene) => ({
                  ...sc,
                  sources: (sc.sources || []).filter((s: any) => !(
                    s?.type === 'text' &&
                    s?.name === 'LIVE' &&
                    s?.text === 'LIVE' &&
                    s?.color === '#ff0000' &&
                    s?.fontSize === 72 &&
                    s?.transform?.x === 50 &&
                    s?.transform?.y === 950 &&
                    s?.transform?.width === 200 &&
                    s?.transform?.height === 100
                  )),
                })),
              };
              await (window as any).electronAPI?.saveSceneState?.(cleanedState);
            } catch (e) {
              console.error('Failed to migrate scenes to app data:', e);
            }
            if (!cancelled) {
              hydratedRef.current = true;
              dispatch({ type: 'INIT_STATE', payload: cleanedState });
            }
            return;
          }
        } catch (e) {
          console.error('Failed to parse VideoStudioState from localStorage:', e);
        }
      }

      if (!cancelled) {
        // Auto-generate Gaming scene on fresh launch
        const gamingScene = generateDefaultScene();
        hydratedRef.current = true;
        dispatch({
          type: 'INIT_STATE',
          payload: { ...defaultState, scenes: [gamingScene], activeSceneId: gamingScene.id }
        });
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current || state.scenes.length === 0) return;
    try {
      localStorage.setItem('VideoStudioState', JSON.stringify(state));
    } catch {
      // ignore localStorage quota errors since app data is primary
    }
    (window as any).electronAPI?.saveSceneState?.(state)?.catch?.((e: unknown) => {
      console.error('Failed to save scenes to app data:', e);
    });
  }, [state]);

  useEffect(() => {
    setActiveAiSceneId(state.activeSceneId);
  }, [state.activeSceneId]);

  const activeScene = state.scenes.find(s => s.id === state.activeSceneId);

  return (
    <SceneContext.Provider value={{ state, dispatch, activeScene }}>
      {children}
    </SceneContext.Provider>
  );
};

export const useScenes = () => {
  const context = useContext(SceneContext);
  if (context === undefined) {
    throw new Error('useScenes must be used within a SceneProvider');
  }
  return context;
};
