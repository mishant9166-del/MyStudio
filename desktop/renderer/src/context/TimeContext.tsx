import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { useScenes } from './SceneContext';

export type TimePosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'do-not-show';
export type TimeStyle = 'clean' | 'badge-dark' | 'badge-red' | 'badge-blue' | 'badge-green' | 'outline' | 'digital' | 'tiles';

export interface ClockSettings {
  enabled: boolean;
  position: TimePosition;
  dateFormat: string; // 'Do not show' | 'DD/MM/YY' | 'MM/DD/YY' | 'DD/MM/YYYY' | 'MM/DD/YYYY'
  format: '12hr' | '24hr';
  showSeconds: boolean;
  scale: number; // 20 to 80
  style: TimeStyle;
  color: string;
  x?: number;
  y?: number;
}

export interface StopwatchSettings {
  enabled: boolean;
  position: TimePosition;
  isRunning: boolean;
  elapsedMs: number;
  scale: number;
  style: TimeStyle;
  color: string;
  x?: number;
  y?: number;
}

export interface TimerSettings {
  enabled: boolean;
  position: TimePosition;
  isRunning: boolean;
  durationMs: number;
  remainingMs: number;
  scale: number;
  style: TimeStyle;
  color: string;
  x?: number;
  y?: number;
}

export interface TimeState {
  clock: ClockSettings;
  stopwatch: StopwatchSettings;
  timer: TimerSettings;
}

interface TimeContextType {
  state: TimeState;
  getTimeStateForScene: (sceneId: string) => TimeState | undefined;
  // Clock actions
  setClockEnabled: (val: boolean) => void;
  setClockPosition: (pos: TimePosition) => void;
  setClockDateFormat: (fmt: string) => void;
  setClockFormat: (format: '12hr' | '24hr') => void;
  setClockSeconds: (val: boolean) => void;
  setClockScale: (scale: number) => void;
  setClockStyle: (style: TimeStyle) => void;
  setClockColor: (color: string) => void;
  setClockPos: (x: number, y: number) => void;
  // Stopwatch actions
  setStopwatchEnabled: (val: boolean) => void;
  setStopwatchPosition: (pos: TimePosition) => void;
  setStopwatchElapsed: (ms: number) => void;
  toggleStopwatch: () => void;
  resetStopwatch: () => void;
  setStopwatchScale: (scale: number) => void;
  setStopwatchStyle: (style: TimeStyle) => void;
  setStopwatchColor: (color: string) => void;
  setStopwatchPos: (x: number, y: number) => void;
  // Timer actions
  setTimerEnabled: (val: boolean) => void;
  setTimerPosition: (pos: TimePosition) => void;
  setTimerDuration: (ms: number) => void;
  toggleTimer: () => void;
  resetTimer: () => void;
  setTimerScale: (scale: number) => void;
  setTimerStyle: (style: TimeStyle) => void;
  setTimerColor: (color: string) => void;
  setTimerPos: (x: number, y: number) => void;
}

const DEFAULT_TIME_STATE: TimeState = {
  clock: {
    enabled: false,
    position: 'top-right',
    dateFormat: 'Do not show',
    format: '12hr',
    showSeconds: true,
    scale: 36,
    style: 'digital',
    color: '#00B4FF'
  },
  stopwatch: {
    enabled: false,
    position: 'top-left',
    isRunning: false,
    elapsedMs: 0,
    scale: 36,
    style: 'digital',
    color: '#334155'
  },
  timer: {
    enabled: false,
    position: 'bottom-right',
    isRunning: false,
    durationMs: 5 * 60 * 1000, // 5 minutes
    remainingMs: 5 * 60 * 1000,
    scale: 36,
    style: 'tiles',
    color: '#EF5350'
  }
};

const TimeContext = createContext<TimeContextType | undefined>(undefined);

export const TimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeScene } = useScenes();
  const activeSceneId = activeScene?.id || '__default__';

  // Load per-scene time states from localStorage
  const [sceneStates, setSceneStates] = useState<Record<string, TimeState>>(() => {
    try {
      const saved = localStorage.getItem('mystudio_scene_time_states');
      if (saved) {
        return JSON.parse(saved);
      }
      // Migrate from single global state if present
      const oldGlobal = localStorage.getItem('mystudio_time_state');
      if (oldGlobal) {
        const parsed = JSON.parse(oldGlobal);
        return { '__migrated__': parsed };
      }
    } catch {}
    return {};
  });

  // Assign migrated state to first activeScene if needed
  useEffect(() => {
    if (activeScene?.id && sceneStates['__migrated__']) {
      setSceneStates(prev => {
        if (!prev['__migrated__']) return prev;
        const migrated = prev['__migrated__'];
        const copy = { ...prev };
        delete copy['__migrated__'];
        if (!copy[activeScene.id]) {
          copy[activeScene.id] = migrated;
        }
        return copy;
      });
    }
  }, [activeScene?.id]);

  // Save changes to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('mystudio_scene_time_states', JSON.stringify(sceneStates));
    } catch {}
  }, [sceneStates]);

  const activeState: TimeState = sceneStates[activeSceneId] || DEFAULT_TIME_STATE;

  const updateActiveScene = (updater: (prev: TimeState) => TimeState) => {
    setSceneStates(prev => {
      const current = prev[activeSceneId] || { ...DEFAULT_TIME_STATE };
      const updated = updater(current);
      return {
        ...prev,
        [activeSceneId]: updated
      };
    });
  };

  // Stopwatch high-precision monotonic timer
  const stopwatchStartRef = useRef<number>(0);
  const stopwatchBaseRef = useRef<number>(0);

  useEffect(() => {
    let intervalId: any;
    if (activeState.stopwatch.isRunning) {
      stopwatchStartRef.current = performance.now();
      stopwatchBaseRef.current = activeState.stopwatch.elapsedMs;

      intervalId = setInterval(() => {
        const now = performance.now();
        const currentElapsed = stopwatchBaseRef.current + (now - stopwatchStartRef.current);
        updateActiveScene(prev => ({
          ...prev,
          stopwatch: { ...prev.stopwatch, elapsedMs: currentElapsed }
        }));
      }, 100);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [activeState.stopwatch.isRunning, activeSceneId]);

  // Timer countdown monotonic timer
  const timerStartRef = useRef<number>(0);
  const timerBaseRef = useRef<number>(0);

  useEffect(() => {
    let intervalId: any;
    if (activeState.timer.isRunning) {
      timerStartRef.current = performance.now();
      timerBaseRef.current = activeState.timer.remainingMs;

      intervalId = setInterval(() => {
        const now = performance.now();
        const currentRemaining = Math.max(0, timerBaseRef.current - (now - timerStartRef.current));
        if (currentRemaining <= 0) {
          updateActiveScene(prev => ({
            ...prev,
            timer: { ...prev.timer, remainingMs: 0, isRunning: false }
          }));
        } else {
          updateActiveScene(prev => ({
            ...prev,
            timer: { ...prev.timer, remainingMs: currentRemaining }
          }));
        }
      }, 100);
    }
    return () => {
      if (intervalId) clearInterval(intervalId);
    };
  }, [activeState.timer.isRunning, activeSceneId]);

  // Actions
  const setClockEnabled = (enabled: boolean) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, enabled } }));
  const setClockPosition = (position: TimePosition) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, position } }));
  const setClockDateFormat = (dateFormat: string) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, dateFormat } }));
  const setClockFormat = (format: '12hr' | '24hr') => updateActiveScene(p => ({ ...p, clock: { ...p.clock, format } }));
  const setClockSeconds = (showSeconds: boolean) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, showSeconds } }));
  const setClockScale = (scale: number) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, scale } }));
  const setClockStyle = (style: TimeStyle) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, style } }));
  const setClockColor = (color: string) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, color } }));
  const setClockPos = (x: number, y: number) => updateActiveScene(p => ({ ...p, clock: { ...p.clock, x, y } }));

  const setStopwatchEnabled = (enabled: boolean) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, enabled } }));
  const setStopwatchPosition = (position: TimePosition) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, position } }));
  const toggleStopwatch = () => {
    updateActiveScene(p => {
      if (p.stopwatch.isRunning) {
        const now = performance.now();
        const finalElapsed = stopwatchBaseRef.current + (now - stopwatchStartRef.current);
        return {
          ...p,
          stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs: finalElapsed }
        };
      } else {
        return {
          ...p,
          stopwatch: { ...p.stopwatch, isRunning: true }
        };
      }
    });
  };
  const setStopwatchElapsed = (elapsedMs: number) => {
    stopwatchBaseRef.current = elapsedMs;
    stopwatchStartRef.current = performance.now();
    updateActiveScene(p => ({
      ...p,
      stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs }
    }));
  };
  const resetStopwatch = () => {
    stopwatchBaseRef.current = 0;
    stopwatchStartRef.current = performance.now();
    updateActiveScene(p => ({
      ...p,
      stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs: 0 }
    }));
  };
  const setStopwatchScale = (scale: number) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, scale } }));
  const setStopwatchStyle = (style: TimeStyle) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, style } }));
  const setStopwatchColor = (color: string) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, color } }));
  const setStopwatchPos = (x: number, y: number) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, x, y } }));

  const setTimerEnabled = (enabled: boolean) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, enabled } }));
  const setTimerPosition = (position: TimePosition) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, position } }));
  const setTimerDuration = (durationMs: number) => {
    timerBaseRef.current = durationMs;
    timerStartRef.current = performance.now();
    updateActiveScene(p => ({
      ...p,
      timer: { ...p.timer, isRunning: false, durationMs, remainingMs: durationMs }
    }));
  };
  const toggleTimer = () => {
    updateActiveScene(p => {
      if (p.timer.isRunning) {
        const now = performance.now();
        const finalRemaining = Math.max(0, timerBaseRef.current - (now - timerStartRef.current));
        return {
          ...p,
          timer: { ...p.timer, isRunning: false, remainingMs: finalRemaining }
        };
      } else {
        const rem = p.timer.remainingMs <= 0 ? p.timer.durationMs : p.timer.remainingMs;
        return {
          ...p,
          timer: { ...p.timer, remainingMs: rem, isRunning: true }
        };
      }
    });
  };
  const resetTimer = () => {
    timerBaseRef.current = activeState.timer.durationMs;
    timerStartRef.current = performance.now();
    updateActiveScene(p => ({
      ...p,
      timer: { ...p.timer, isRunning: false, remainingMs: p.timer.durationMs }
    }));
  };
  const setTimerScale = (scale: number) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, scale } }));
  const setTimerStyle = (style: TimeStyle) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, style } }));
  const setTimerColor = (color: string) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, color } }));
  const setTimerPos = (x: number, y: number) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, x, y } }));

  const getTimeStateForScene = (sceneId: string): TimeState | undefined => {
    return sceneStates[sceneId];
  };

  return (
    <TimeContext.Provider value={{
      state: activeState,
      getTimeStateForScene,
      setClockEnabled,
      setClockPosition,
      setClockDateFormat,
      setClockFormat,
      setClockSeconds,
      setClockScale,
      setClockStyle,
      setClockColor,
      setClockPos,
      setStopwatchEnabled,
      setStopwatchPosition,
      setStopwatchElapsed,
      toggleStopwatch,
      resetStopwatch,
      setStopwatchScale,
      setStopwatchStyle,
      setStopwatchColor,
      setStopwatchPos,
      setTimerEnabled,
      setTimerPosition,
      setTimerDuration,
      toggleTimer,
      resetTimer,
      setTimerScale,
      setTimerStyle,
      setTimerColor,
      setTimerPos
    }}>
      {children}
    </TimeContext.Provider>
  );
};

export const useTime = () => {
  const context = useContext(TimeContext);
  if (!context) {
    throw new Error('useTime must be used within a TimeProvider');
  }
  return context;
};
