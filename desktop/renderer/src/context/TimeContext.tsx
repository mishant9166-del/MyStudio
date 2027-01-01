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
  startedAtEpochMs?: number;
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
  endsAtEpochMs?: number;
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
    dateFormat: 'No date',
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

function normalizeLoadedState(raw: Partial<TimeState> | undefined): TimeState {
  const clock = { ...DEFAULT_TIME_STATE.clock, ...(raw?.clock || {}) };
  if (clock.dateFormat === 'Do not show') clock.dateFormat = 'No date';
  const stopwatch = {
    ...DEFAULT_TIME_STATE.stopwatch,
    ...(raw?.stopwatch || {}),
    isRunning: false,
    startedAtEpochMs: undefined,
  };
  const timer = {
    ...DEFAULT_TIME_STATE.timer,
    ...(raw?.timer || {}),
    isRunning: false,
    endsAtEpochMs: undefined,
  };
  return { clock, stopwatch, timer };
}

const TimeContext = createContext<TimeContextType | undefined>(undefined);

export const TimeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeScene } = useScenes();
  const activeSceneId = activeScene?.id || '__default__';

  // Load per-scene time states from localStorage (always stopped on app restart)
  const [sceneStates, setSceneStates] = useState<Record<string, TimeState>>(() => {
    try {
      const saved = localStorage.getItem('mystudio_scene_time_states');
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, Partial<TimeState>>;
        const normalized: Record<string, TimeState> = {};
        for (const [k, v] of Object.entries(parsed)) {
          normalized[k] = normalizeLoadedState(v);
        }
        return normalized;
      }
      // Migrate from single global state if present
      const oldGlobal = localStorage.getItem('mystudio_time_state');
      if (oldGlobal) {
        const parsed = JSON.parse(oldGlobal) as Partial<TimeState>;
        return { '__migrated__': normalizeLoadedState(parsed) };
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

  const hasAnyRunning = Object.values(sceneStates).some(
    (s) => s.stopwatch.isRunning || s.timer.isRunning
  );

  // Timestamp-based ticker across all presets so background/inactive presets & minimized app stay accurate
  useEffect(() => {
    if (!hasAnyRunning) return;
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      setSceneStates((prev) => {
        let changed = false;
        const next: Record<string, TimeState> = { ...prev };
        for (const [sceneId, st] of Object.entries(prev)) {
          let sw = st.stopwatch;
          let tm = st.timer;
          if (sw.isRunning) {
            const startedAt = sw.startedAtEpochMs ?? now - sw.elapsedMs;
            const elapsedMs = Math.max(0, now - startedAt);
            if (elapsedMs !== sw.elapsedMs || sw.startedAtEpochMs !== startedAt) {
              sw = { ...sw, elapsedMs, startedAtEpochMs: startedAt };
              changed = true;
            }
          }
          if (tm.isRunning) {
            const endsAt = tm.endsAtEpochMs ?? now + tm.remainingMs;
            const remainingMs = Math.max(0, endsAt - now);
            if (remainingMs <= 0) {
              tm = { ...tm, remainingMs: 0, isRunning: false, endsAtEpochMs: undefined };
              changed = true;
            } else if (remainingMs !== tm.remainingMs || tm.endsAtEpochMs !== endsAt) {
              tm = { ...tm, remainingMs, endsAtEpochMs: endsAt };
              changed = true;
            }
          }
          if (sw !== st.stopwatch || tm !== st.timer) {
            next[sceneId] = { ...st, stopwatch: sw, timer: tm };
          }
        }
        return changed ? next : prev;
      });
    }, 100);
    return () => window.clearInterval(intervalId);
  }, [hasAnyRunning]);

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
    const now = Date.now();
    updateActiveScene(p => {
      if (p.stopwatch.isRunning) {
        const startedAt = p.stopwatch.startedAtEpochMs ?? now - p.stopwatch.elapsedMs;
        const finalElapsed = Math.max(0, now - startedAt);
        return {
          ...p,
          stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs: finalElapsed, startedAtEpochMs: undefined }
        };
      } else {
        return {
          ...p,
          stopwatch: { ...p.stopwatch, isRunning: true, startedAtEpochMs: now - p.stopwatch.elapsedMs }
        };
      }
    });
  };
  const setStopwatchElapsed = (elapsedMs: number) => {
    updateActiveScene(p => ({
      ...p,
      stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs, startedAtEpochMs: undefined }
    }));
  };
  const resetStopwatch = () => {
    updateActiveScene(p => ({
      ...p,
      stopwatch: { ...p.stopwatch, isRunning: false, elapsedMs: 0, startedAtEpochMs: undefined }
    }));
  };
  const setStopwatchScale = (scale: number) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, scale } }));
  const setStopwatchStyle = (style: TimeStyle) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, style } }));
  const setStopwatchColor = (color: string) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, color } }));
  const setStopwatchPos = (x: number, y: number) => updateActiveScene(p => ({ ...p, stopwatch: { ...p.stopwatch, x, y } }));

  const setTimerEnabled = (enabled: boolean) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, enabled } }));
  const setTimerPosition = (position: TimePosition) => updateActiveScene(p => ({ ...p, timer: { ...p.timer, position } }));
  const setTimerDuration = (durationMs: number) => {
    const clamped = Math.max(0, durationMs);
    updateActiveScene(p => ({
      ...p,
      timer: { ...p.timer, isRunning: false, durationMs: clamped, remainingMs: clamped, endsAtEpochMs: undefined }
    }));
  };
  const toggleTimer = () => {
    const now = Date.now();
    updateActiveScene(p => {
      if (p.timer.isRunning) {
        const endsAt = p.timer.endsAtEpochMs ?? now + p.timer.remainingMs;
        const finalRemaining = Math.max(0, endsAt - now);
        return {
          ...p,
          timer: { ...p.timer, isRunning: false, remainingMs: finalRemaining, endsAtEpochMs: undefined }
        };
      } else {
        const rem = p.timer.remainingMs > 0 ? p.timer.remainingMs : p.timer.durationMs;
        if (rem <= 0) {
          return {
            ...p,
            timer: { ...p.timer, remainingMs: 0, isRunning: false, endsAtEpochMs: undefined }
          };
        }
        return {
          ...p,
          timer: { ...p.timer, remainingMs: rem, isRunning: true, endsAtEpochMs: now + rem }
        };
      }
    });
  };
  const resetTimer = () => {
    updateActiveScene(p => ({
      ...p,
      timer: { ...p.timer, isRunning: false, remainingMs: p.timer.durationMs, endsAtEpochMs: undefined }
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
