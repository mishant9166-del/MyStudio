import { createContext, useContext, useReducer, useEffect } from 'react';
import type { ReactNode } from 'react';
import type { Scene, AppState } from '../../../../shared/types';
import {
  defaultSceneState as defaultState,
  generateDefaultScene,
  sceneReducer as reducer,
  type SceneAction as Action,
} from '../utils/sceneReducer';

interface SceneContextType {
  state: AppState;
  dispatch: React.Dispatch<Action>;
  activeScene: Scene | undefined;
}

const SceneContext = createContext<SceneContextType | undefined>(undefined);

export const SceneProvider = ({ children }: { children: ReactNode }) => {
  const [state, dispatch] = useReducer(reducer, defaultState);

  useEffect(() => {
    const saved = localStorage.getItem('VideoStudioState');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.scenes && parsed.scenes.length > 0) {
          dispatch({ type: 'INIT_STATE', payload: parsed });
          return;
        }
      } catch (e) {}
    }
    
    // Auto-generate Gaming scene on fresh launch
    const gamingScene = generateDefaultScene();
    dispatch({ 
      type: 'INIT_STATE', 
      payload: { ...defaultState, scenes: [gamingScene], activeSceneId: gamingScene.id }
    });
  }, []);

  useEffect(() => {
    if (state.scenes.length > 0) {
      localStorage.setItem('VideoStudioState', JSON.stringify(state));
    }
  }, [state]);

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
