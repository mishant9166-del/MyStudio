import React, { useState } from 'react';
import { PanelContainer, PanelSection, PanelDropdown, FontDropdown, ColorDropdown } from '../ui/PanelComponents';
import { Play, Pause, RotateCcw, ArrowUp, ArrowDown } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { v4 as uuidv4 } from 'uuid';
import type { TimeSource } from '../../../../../shared/types';

const WedgeSlider = ({ className = "w-full", value, onChange }: { className?: string, value?: number, onChange?: (val: number) => void }) => (
  <div className={`relative h-2.5 flex items-center ${className}`}>
    <svg className="absolute inset-0 w-full h-full pointer-events-none" preserveAspectRatio="none" viewBox="0 0 100 10">
      <path d="M0,5 L95,0 A5,5 0 0,1 95,10 Z" fill="#dceaf0" />
    </svg>
    <input 
      type="range" 
      min="30"
      max="300"
      className="absolute inset-0 w-full h-full appearance-none bg-transparent outline-none m-0 [&::-webkit-slider-thumb]:w-[11px] [&::-webkit-slider-thumb]:h-[11px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-[#00B4FF] [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:shadow-sm cursor-pointer" 
      value={value ?? 100} 
      onChange={(e) => onChange && onChange(Number(e.target.value))}
    />
  </div>
);

function LiveTimeField({ source, type, defaultSeconds = 0, onChange }: { source: TimeSource | undefined, type: 'stopwatch' | 'timer', defaultSeconds?: number, onChange?: (secs: number) => void }) {
  const isRunning = source?.isRunning || false;
  const targetTime = source?.targetTime || Date.now();
  const pausedTime = source?.pausedTime;
  const countdownSeconds = source?.countdownSeconds || defaultSeconds;

  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (isEditing) return;

    let animationFrameId: number;
    const update = () => {
       let elapsedOrRemaining = 0;
       
       if (type === 'stopwatch') {
         elapsedOrRemaining = isRunning 
            ? (Date.now() - targetTime) + (pausedTime || 0)
            : (pausedTime || 0);
       } else {
         elapsedOrRemaining = isRunning 
            ? Math.max(0, targetTime - Date.now()) 
            : (pausedTime !== undefined ? pausedTime : (countdownSeconds * 1000));
       }
         
       const totalSecs = Math.floor(elapsedOrRemaining / 1000);
       const hrs = Math.floor(totalSecs / 3600);
       const mins = Math.floor((totalSecs % 3600) / 60);
       const secs = totalSecs % 60;
       
       const text = `${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
       
       if (inputRef.current && inputRef.current.value !== text) {
         inputRef.current.value = text;
       }
       
       if (isRunning && (type === 'stopwatch' || elapsedOrRemaining > 0)) {
         animationFrameId = requestAnimationFrame(update);
       }
    };
    
    update();
    return () => cancelAnimationFrame(animationFrameId);
  }, [isRunning, targetTime, pausedTime, countdownSeconds, isEditing, type]);

  const handleBlur = () => {
    setIsEditing(false);
    if (onChange) {
      const parts = editValue.split(':');
      let totalSecs = 0;
      if (parts.length === 3) {
        totalSecs = parseInt(parts[0]) * 3600 + parseInt(parts[1]) * 60 + parseInt(parts[2]);
      } else if (parts.length === 2) {
        totalSecs = parseInt(parts[0]) * 60 + parseInt(parts[1]);
      } else if (parts.length === 1) {
        totalSecs = parseInt(parts[0]);
      }
      if (!isNaN(totalSecs) && totalSecs >= 0) {
        onChange(totalSecs);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleBlur();
      return;
    }
    
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab'].includes(e.key)) {
      return;
    }

    const input = e.target as HTMLInputElement;
    const start = input.selectionStart || 0;
    const end = input.selectionEnd || 0;
    const isSelection = start !== end;

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (isSelection) {
        let res = editValue;
        for (let i = start; i < end; i++) {
          if (res[i] !== ':') res = res.substring(0, i) + '0' + res.substring(i + 1);
        }
        setEditValue(res);
        window.setTimeout(() => input.setSelectionRange(start, start), 0);
      } else {
        let pos = start - 1;
        if (pos < 0) return;
        if (editValue[pos] === ':') pos--;
        if (pos >= 0) {
          const newVal = editValue.substring(0, pos) + '0' + editValue.substring(pos + 1);
          setEditValue(newVal);
          window.setTimeout(() => input.setSelectionRange(pos, pos), 0);
        }
      }
      return;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      if (isSelection) {
        let res = editValue;
        for (let i = start; i < end; i++) {
          if (res[i] !== ':') res = res.substring(0, i) + '0' + res.substring(i + 1);
        }
        setEditValue(res);
        window.setTimeout(() => input.setSelectionRange(start, start), 0);
      } else {
        let pos = start;
        if (pos >= editValue.length) return;
        if (editValue[pos] === ':') pos++;
        if (pos < editValue.length) {
          const newVal = editValue.substring(0, pos) + '0' + editValue.substring(pos + 1);
          setEditValue(newVal);
          window.setTimeout(() => input.setSelectionRange(pos, pos), 0);
        }
      }
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      let res = editValue;
      let pos = start;
      if (isSelection) {
        for (let i = start; i < end; i++) {
          if (res[i] !== ':') res = res.substring(0, i) + '0' + res.substring(i + 1);
        }
      }
      if (pos >= res.length) return;
      if (res[pos] === ':') pos++;
      if (pos < res.length) {
        res = res.substring(0, pos) + e.key + res.substring(pos + 1);
        setEditValue(res);
        const nextPos = res[pos + 1] === ':' ? pos + 2 : pos + 1;
        window.setTimeout(() => input.setSelectionRange(nextPos, nextPos), 0);
      }
      return;
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    e.preventDefault();
  };

  if (isEditing) {
    return (
      <input 
        autoFocus
        type="text" 
        className="flex-1 w-full h-full focus:outline-none text-[12px] bg-transparent font-mono tracking-widest text-center hover:bg-slate-50 transition-colors" 
        value={editValue}
        onChange={(e) => {
          const input = e.target;
          const start = input.selectionStart;
          
          const raw = input.value.replace(/[^0-9]/g, '');
          const padded = raw.padStart(6, '0').slice(-6);
          setEditValue(`${padded.slice(0, 2)}:${padded.slice(2, 4)}:${padded.slice(4, 6)}`);
          
          if (start !== null) {
            window.setTimeout(() => {
              if (input) {
                input.setSelectionRange(start, start);
              }
            }, 0);
          }
        }}
        onBlur={handleBlur}
        onKeyDown={handleKeyDown}
      />
    );
  }

  return (
    <input 
      ref={inputRef}
      type="text" 
      className={`flex-1 w-full h-full focus:outline-none text-[12px] bg-transparent font-mono tracking-widest text-center transition-colors ${isRunning ? 'cursor-default' : 'cursor-text hover:bg-slate-50'}`}
      readOnly={isRunning}
      onClick={() => {
        if (!isRunning) {
          setIsEditing(true);
          setEditValue(inputRef.current?.value || '');
        }
      }}
    />
  );
}


export const TimePanel = () => {
  const { activeScene, dispatch } = useScenes();

  const clockSource = activeScene?.sources.find(s => s.type === 'time' && (s as TimeSource).timeMode === 'clock') as TimeSource | undefined;
  const stopwatchSource = activeScene?.sources.find(s => s.type === 'time' && (s as TimeSource).timeMode === 'stopwatch') as TimeSource | undefined;
  const timerSource = activeScene?.sources.find(s => s.type === 'time' && (s as TimeSource).timeMode === 'timer') as TimeSource | undefined;

  const [drafts, setDrafts] = useState<Record<string, Partial<TimeSource>>>({
    clock: { fontStyle: 'digital', timeColor: '#84E160', dateFormat: 'Do not show', timeFormat: '12 hr', showSeconds: false },
    stopwatch: { fontStyle: 'blocky', timeColor: '#666666', showSeconds: true, targetTime: Date.now(), isRunning: false },
    timer: { fontStyle: 'blocky', timeColor: '#EF4444', showSeconds: true, countdownSeconds: 300, isRunning: false }
  });

  const toggleSource = (mode: 'clock' | 'stopwatch' | 'timer') => {
    if (!activeScene) return;
    const existing = activeScene.sources.find(s => s.type === 'time' && (s as TimeSource).timeMode === mode);
    if (existing) {
      dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: existing.id } });
    } else {
      dispatch({ 
        type: 'ADD_SOURCE', 
        payload: { 
          sceneId: activeScene.id, 
          source: {
            id: uuidv4(),
            type: 'time',
            name: mode.charAt(0).toUpperCase() + mode.slice(1),
            visible: true,
            locked: false,
            zIndex: 10,
            opacity: 1,
            transform: { x: (1920 - 400) / 2, y: (1080 - 100) / 2, width: 400, height: 100, rotation: 0 },
            crop: { left: 0, right: 0, top: 0, bottom: 0 },
            timeMode: mode,
            ...(drafts[mode] || {})
          } as TimeSource
        }
      });
    }
  };

  const updateSource = (mode: 'clock' | 'stopwatch' | 'timer', updates: Partial<TimeSource>) => {
    setDrafts(prev => ({ ...prev, [mode]: { ...prev[mode], ...updates } }));
    if (!activeScene) return;
    const existing = activeScene.sources.find(s => s.type === 'time' && (s as TimeSource).timeMode === mode);
    if (existing) {
      dispatch({ 
        type: 'UPDATE_SOURCE', 
        payload: { sceneId: activeScene.id, sourceId: existing.id, updates } 
      });
    }
  };

  // Clock Props
  const clock = !!clockSource;
  const clockFont = clockSource?.fontStyle || drafts.clock.fontStyle || 'digital';
  const clockColor = clockSource?.timeColor || drafts.clock.timeColor || '#84E160';
  const dateFormat = clockSource?.dateFormat || drafts.clock.dateFormat || 'Do not show';
  const timeFormat = clockSource?.timeFormat || drafts.clock.timeFormat || '12 hr';
  const seconds = clockSource?.showSeconds ?? drafts.clock.showSeconds ?? false;

  // Stopwatch Props
  const stopwatch = !!stopwatchSource;
  const stopwatchFont = stopwatchSource?.fontStyle || drafts.stopwatch.fontStyle || 'blocky';
  const stopwatchColor = stopwatchSource?.timeColor || drafts.stopwatch.timeColor || '#666666';

  // Timer Props
  const timer = !!timerSource;
  const timerFont = timerSource?.fontStyle || drafts.timer.fontStyle || 'blocky';
  const timerColor = timerSource?.timeColor || drafts.timer.timeColor || '#EF4444';

  return (
    <PanelContainer>
      <PanelSection 
        title="Clock" 
        toggle={clock} 
        onToggle={() => toggleSource('clock')}
      >
        <div className="flex flex-col space-y-3 mt-2">
          <div className="flex space-x-2">
            <div className="flex-[3]">
              <PanelDropdown 
                value={dateFormat} 
                options={['Do not show', 'DD/MM/YY', 'MM/DD/YY', 'DD/MM/YYYY', 'MM/DD/YYYY']} 
                onChange={(val) => updateSource('clock', { dateFormat: val })}
              />
            </div>
            <div className="flex-[2]">
              <PanelDropdown 
                value={timeFormat} 
                options={['12 hr', '24 hr']} 
                onChange={(val) => updateSource('clock', { timeFormat: val })}
              />
            </div>
          </div>
          
          <div className="flex items-center justify-between">
            <WedgeSlider 
              className="w-[100px]" 
              value={clockSource?.transform.height ?? 100}
              onChange={(val) => {
                if (clockSource) {
                  const oldW = clockSource.transform.width;
                  const oldH = clockSource.transform.height;
                  const newW = val * 4;
                  const cx = clockSource.transform.x + oldW / 2;
                  const cy = clockSource.transform.y + oldH / 2;
                  updateSource('clock', { 
                    transform: { ...clockSource.transform, height: val, width: newW, x: cx - newW / 2, y: cy - val / 2 } 
                  });
                }
              }}
            />
            <div className="flex items-center space-x-2">
              <span className="text-[11px] font-semibold text-slate-500">Seconds</span>
              <button 
                onClick={() => updateSource('clock', { showSeconds: !seconds })} 
                className={`w-[28px] h-[14px] rounded-full relative transition-colors ${seconds ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
              >
                <div className={`absolute top-[2px] left-[2px] w-[10px] h-[10px] rounded-full bg-white transition-transform ${seconds ? 'translate-x-[14px]' : 'translate-x-0'}`}></div>
              </button>
            </div>
          </div>

          <div className="flex space-x-2">
            <FontDropdown value={clockFont} onChange={(val) => updateSource('clock', { fontStyle: val as 'digital' | 'blocky' })} activeColor={clockColor} activeBg="#f4fbf4" />
            <ColorDropdown value={clockColor} onChange={(val) => updateSource('clock', { timeColor: val })} />
          </div>
        </div>
      </PanelSection>

      <PanelSection 
        title="Stopwatch" 
        toggle={stopwatch} 
        onToggle={() => toggleSource('stopwatch')}
      >
        <div className="flex flex-col space-y-3 mt-2">
          <div className="flex space-x-2">
            <div className="flex-[3] flex border border-slate-200 rounded overflow-hidden h-7 text-slate-500 bg-white px-2 space-x-1.5 items-center">
              <div className="flex items-center justify-center text-[#00B4FF]"><ArrowUp className="w-3.5 h-3.5" /></div>
              <LiveTimeField 
                source={stopwatchSource || drafts.stopwatch as TimeSource} 
                type="stopwatch" 
                onChange={(secs) => {
                  updateSource('stopwatch', { pausedTime: secs * 1000, isRunning: false, targetTime: Date.now() });
                }}
              />
            </div>
            <button 
              onClick={() => {
                const isRunning = !stopwatchSource?.isRunning;
                if (isRunning) {
                  updateSource('stopwatch', { 
                    isRunning: true, 
                    targetTime: Date.now(), 
                    pausedTime: stopwatchSource?.pausedTime || 0 
                  });
                } else {
                  const elapsed = Date.now() - (stopwatchSource?.targetTime || Date.now()) + (stopwatchSource?.pausedTime || 0);
                  updateSource('stopwatch', { isRunning: false, pausedTime: elapsed });
                }
              }}
              className="flex-[1] h-7 flex items-center justify-center border border-slate-200 text-slate-400 rounded hover:bg-slate-50"
            >
              {stopwatchSource?.isRunning 
                ? <Pause className="w-3.5 h-3.5 fill-[#00B4FF] text-[#00B4FF]" /> 
                : <Play className="w-3.5 h-3.5 fill-current" />
              }
            </button>
            <button 
              onClick={() => updateSource('stopwatch', { targetTime: Date.now(), pausedTime: 0, isRunning: false })}
              className="flex-[1] h-7 flex items-center justify-center border border-slate-200 text-slate-400 rounded hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          
          <WedgeSlider 
            value={stopwatchSource?.transform.height ?? 100}
            onChange={(val) => {
              if (stopwatchSource) {
                const oldW = stopwatchSource.transform.width;
                const oldH = stopwatchSource.transform.height;
                const newW = val * 4;
                const cx = stopwatchSource.transform.x + oldW / 2;
                const cy = stopwatchSource.transform.y + oldH / 2;
                updateSource('stopwatch', { 
                  transform: { ...stopwatchSource.transform, height: val, width: newW, x: cx - newW / 2, y: cy - val / 2 } 
                });
              }
            }}
          />

          <div className="flex space-x-2">
            <FontDropdown value={stopwatchFont} onChange={(val) => updateSource('stopwatch', { fontStyle: val as 'digital' | 'blocky' })} activeColor={stopwatchColor} activeBg="#f8f9fa" position="top" />
            <ColorDropdown value={stopwatchColor} onChange={(val) => updateSource('stopwatch', { timeColor: val })} position="top" />
          </div>
        </div>
      </PanelSection>

      <PanelSection 
        title="Timer" 
        toggle={timer} 
        onToggle={() => toggleSource('timer')}
      >
        <div className="flex flex-col space-y-3 mt-2">
          <div className="flex space-x-2">
            <div className="flex-[3] flex border border-slate-200 rounded overflow-hidden h-7 text-slate-500 bg-white px-2 space-x-1.5 items-center">
              <div className="flex items-center justify-center text-[#00B4FF]"><ArrowDown className="w-3.5 h-3.5" /></div>
              <LiveTimeField 
                source={timerSource || drafts.timer as TimeSource} 
                type="timer" 
                defaultSeconds={300}
                onChange={(secs) => {
                  updateSource('timer', { countdownSeconds: secs, pausedTime: undefined, isRunning: false, targetTime: 0 });
                }}
              />
            </div>
            <button 
              onClick={() => {
                const isRunning = !timerSource?.isRunning;
                if (isRunning) {
                   const remaining = timerSource?.pausedTime !== undefined ? timerSource.pausedTime : ((timerSource?.countdownSeconds || 300) * 1000);
                   updateSource('timer', { isRunning: true, targetTime: Date.now() + remaining, pausedTime: undefined });
                } else {
                   const remaining = Math.max(0, (timerSource?.targetTime || Date.now()) - Date.now());
                   updateSource('timer', { isRunning: false, pausedTime: remaining });
                }
              }}
              className="flex-[1] h-7 flex items-center justify-center border border-slate-200 text-slate-400 rounded hover:bg-slate-50"
            >
              {timerSource?.isRunning 
                ? <Pause className="w-3.5 h-3.5 fill-[#00B4FF] text-[#00B4FF]" /> 
                : <Play className="w-3.5 h-3.5 fill-current" />
              }
            </button>
            <button 
              onClick={() => updateSource('timer', { isRunning: false, targetTime: 0, pausedTime: undefined })}
              className="flex-[1] h-7 flex items-center justify-center border border-slate-200 text-slate-400 rounded hover:bg-slate-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
          
          <WedgeSlider 
            value={timerSource?.transform.height ?? 100}
            onChange={(val) => {
              if (timerSource) {
                const oldW = timerSource.transform.width;
                const oldH = timerSource.transform.height;
                const newW = val * 4;
                const cx = timerSource.transform.x + oldW / 2;
                const cy = timerSource.transform.y + oldH / 2;
                updateSource('timer', { 
                  transform: { ...timerSource.transform, height: val, width: newW, x: cx - newW / 2, y: cy - val / 2 } 
                });
              }
            }}
          />

          <div className="flex space-x-2">
            <FontDropdown value={timerFont} onChange={(val) => updateSource('timer', { fontStyle: val as 'digital' | 'blocky' })} activeColor={timerColor} activeBg="#fef2f2" position="top" />
            <ColorDropdown value={timerColor} onChange={(val) => updateSource('timer', { timeColor: val })} position="top" />
          </div>
        </div>
      </PanelSection>
      
      <div className="h-8"></div>
    </PanelContainer>
  );
};

const ChevronDown = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
  </svg>
);
