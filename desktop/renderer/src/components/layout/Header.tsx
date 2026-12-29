import { useState, useRef, useEffect, useId } from 'react';
import { Crop, ZoomIn, Sun, Moon, RotateCcw, RotateCw, FlipHorizontal, FlipVertical, RefreshCw, ChevronDown, Plus, Minus, Settings } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAiCopilot } from '../../ai/useAiCopilot';

const SmoothSlider = ({ value, min, max, onChange, className, style }: any) => {
  const [localValue, setLocalValue] = useState(value);
  const lastChangeTime = useRef<number>(0);
  const lastDispatched = useRef<number>(value);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    // Only accept incoming value from props if the user hasn't dragged in the last 200ms
    if (Date.now() - lastChangeTime.current > 200) {
      setLocalValue(value);
      lastDispatched.current = value;
    }
  }, [value]);

  const handleChange = (e: any) => {
    const val = parseInt(e.target.value);
    setLocalValue(val);
    lastChangeTime.current = Date.now();
    
    // Throttle dispatch so the native slider drag remains buttery smooth
    if (!timeoutRef.current) {
      timeoutRef.current = setTimeout(() => {
        onChange(val);
        lastDispatched.current = val;
        timeoutRef.current = null;
      }, 32); // ~30fps dispatch rate
    }
  };

  const percent = ((localValue - min) / (max - min)) * 100;
  const combinedStyle = {
    ...style,
    background: `linear-gradient(to right, #0ea5e9 ${percent}%, #475569 ${percent}%)`
  };

  return (
    <input 
      type="range" 
      min={min} 
      max={max} 
      value={localValue}
      onChange={handleChange}
      className={className}
      style={combinedStyle}
    />
  );
};

const isMac = typeof window !== 'undefined' && (
  (window.electronAPI?.platform === 'darwin') || 
  navigator.platform?.toUpperCase().includes('MAC') || 
  navigator.userAgent?.includes('Mac')
);

export function Header({ selectedSourceId, onOpenAuth, user, isBlocked = false, onOpenSettings, isDarkMode, onToggleTheme, appMode = 'studio', onChangeAppMode }: { selectedSourceId?: string | null, onOpenAuth?: (mode: 'login' | 'signup') => void, user?: { name: string } | null, isBlocked?: boolean, onOpenSettings?: (tab?: string) => void, isDarkMode?: boolean, onToggleTheme?: () => void, appMode?: 'studio' | 'editor', onChangeAppMode?: (mode: 'studio' | 'editor') => void }) {
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const { state, dispatch } = useScenes();
  const { t } = useLanguage();
  const { isOpen: isAiOpen, setIsOpen: setAiOpen, isListening: isAiListening } = useAiCopilot();
  const logoGradA = useId();
  const logoGradB = useId();
  const aiBtnGrad = useId();

  const activeScene = state.scenes.find(s => s.id === state.activeSceneId);
  const selectedSource = activeScene?.sources.find(s => s.id === selectedSourceId);

  const handleMouseEnter = (id: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    setActiveDropdown(id);
  };

  const handleMouseLeave = () => {
    timeoutRef.current = setTimeout(() => {
      setActiveDropdown(null);
    }, 250);
  };

  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (window.electronAPI?.isFullScreen) {
      window.electronAPI.isFullScreen().then(setIsFullscreen);
    }
    if (window.electronAPI?.onFullscreenChange) {
      window.electronAPI.onFullscreenChange(setIsFullscreen);
    }

    const handleResize = () => {
      if (window.electronAPI?.isFullScreen) {
        window.electronAPI.isFullScreen().then(setIsFullscreen);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      // If clicking outside any dropdown, close it
      // But we'll handle this purely with hover logic here as requested!
    };
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  // Dropdown Container Component
  const Dropdown = ({ id, title, children, width = 'w-64', align = 'right', onReset }: { id: string, title?: string, children: React.ReactNode, width?: string, align?: 'left' | 'right' | 'center', onReset?: () => void }) => {
    if (activeDropdown !== id) return null;
    
    let alignClass = 'right-0';
    if (align === 'left') alignClass = 'left-0';
    else if (align === 'center') alignClass = 'left-1/2 -translate-x-1/2';

    return (
      <div 
        className={`absolute top-full ${alignClass} ${width} z-50`}
        style={{ WebkitAppRegion: 'no-drag' } as any}
      >
        <div className="bg-[#2c3439] text-white rounded shadow-xl border border-slate-700 relative">
          {/* Top little triangle pointer */}
          <div className={`absolute -top-1.5 ${align === 'left' ? 'left-4' : align === 'center' ? 'left-1/2 -translate-x-1/2' : 'right-4'} w-3 h-3 bg-[#2c3439] border-t border-l border-slate-700 transform rotate-45`}></div>
          
          {title && (
            <div className="flex items-center justify-between px-3 py-2 border-b border-slate-700/50 bg-[#2c3439] relative z-10 rounded-t">
              <span className="text-[11px] font-bold tracking-wider text-slate-300">{title}</span>
              {onReset && (
                <button onClick={onReset} className="text-slate-400 hover:text-white transition-colors">
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}
            </div>
          )}
          <div className="p-3 relative z-10">
            {children}
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className={`flex items-center h-full relative transition-[padding] duration-150 ${isMac && !isFullscreen ? 'pl-[78px]' : 'pl-0'}`}>
        <div 
          className="relative h-full flex items-center"
          onMouseEnter={() => handleMouseEnter('main-menu')}
          onMouseLeave={handleMouseLeave}
        >
          <button 
            style={{ WebkitAppRegion: 'no-drag' } as any}
            className={`px-3.5 h-full flex items-center justify-center transition-colors ${activeDropdown === 'main-menu' ? 'bg-slate-50 dark:bg-[#252830] text-slate-600 dark:text-slate-200' : 'text-slate-400 hover:bg-slate-50 dark:hover:bg-[#252830] hover:text-slate-600 dark:hover:text-slate-200'}`}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" /></svg>
          </button>
          
          {/* Main Menu Dropdown */}
          <Dropdown id="main-menu" width="w-48" align="left">
            <div className="flex flex-col space-y-0.5 text-sm">
              <button className="w-full text-left px-3 py-2 hover:bg-[#404b53] rounded transition-colors text-slate-200">{t('Save Project')}</button>
              <button className="w-full text-left px-3 py-2 hover:bg-[#404b53] rounded transition-colors text-slate-200">{t('Open Project')}</button>
              <button className="w-full flex items-center justify-between px-3 py-2 hover:bg-[#404b53] rounded transition-colors text-slate-200">
                <span>{t('Show Guests')}</span>
                <span className="bg-[#ff8c00] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-sm">NEW</span>
              </button>
              <button className="w-full text-left px-3 py-2 hover:bg-[#404b53] rounded transition-colors text-slate-200">{t('Exit MYSTUDIO')}</button>
            </div>
          </Dropdown>
        </div>
        
        <div className="flex items-center pl-1 pr-4 select-none gap-2">
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none">
            <defs>
              <linearGradient id={logoGradA} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#60A5FA" />
                <stop offset="100%" stopColor="#2F7CF6" />
              </linearGradient>
              <linearGradient id={logoGradB} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#2F7CF6" />
                <stop offset="100%" stopColor="#1D4ED8" />
              </linearGradient>
            </defs>
            <path d="M3 7.5C3 5.8 4.4 4.5 6.1 4.5H9.2C10.9 4.5 12.2 5.9 12.2 7.6V14.2C12.2 15.9 10.8 17.2 9.1 17.2H6C4.3 17.2 3 15.8 3 14.1V7.5Z" transform="skewX(-12) translate(2 1)" fill={`url(#${logoGradA})`} opacity="0.92" />
            <path d="M11.5 6.8C11.5 5.1 12.9 3.8 14.6 3.8H17.7C19.4 3.8 20.7 5.2 20.7 6.9V13.5C20.7 15.2 19.3 16.5 17.6 16.5H14.5C12.8 16.5 11.5 15.1 11.5 13.4V6.8Z" transform="skewX(-12) translate(2 1)" fill={`url(#${logoGradB})`} />
          </svg>
          <span className="text-[13px] font-bold text-slate-800 dark:text-[#E6E7EA] tracking-[0.02em] flex items-center">
            MYSTUDIO
          </span>
        </div>

        {/* Mode Switcher (Batch 4: only implemented modes shown) */}
        {onChangeAppMode && (
          <div
            className="flex items-center p-0.5 rounded-[4px] bg-slate-100 dark:bg-[#242529] border border-slate-200/80 dark:border-[#2E3036] shrink-0"
            style={{ WebkitAppRegion: 'no-drag' } as any}
          >
            <button
              onClick={() => onChangeAppMode('studio')}
              className={`px-2.5 h-6 inline-flex items-center justify-center rounded-[3px] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                appMode === 'studio'
                  ? 'bg-[#1F5AA6] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#9B9EA6] dark:hover:text-[#E6E7EA]'
              }`}
            >
              Studio
            </button>
            <button
              onClick={() => onChangeAppMode('editor')}
              className={`px-2.5 h-6 inline-flex items-center justify-center rounded-[3px] text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                appMode === 'editor'
                  ? 'bg-[#1F5AA6] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 dark:text-[#9B9EA6] dark:hover:text-[#E6E7EA]'
              }`}
            >
              Video Editor
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center h-full text-[13px] text-slate-500 dark:text-slate-400 font-medium relative">
        {/* Right side Icons */}
        <div className="flex items-center space-x-2 px-3 border-r border-slate-200 dark:border-[#2A2D34] h-full text-slate-400">
          
          {/* Transform Icon */}
          <div 
            className={`relative h-full flex items-center px-2 ${!selectedSource ? 'opacity-50 pointer-events-none' : ''}`}
            onMouseEnter={() => handleMouseEnter('transform')}
            onMouseLeave={handleMouseLeave}
          >
            <button style={{ WebkitAppRegion: 'no-drag' } as any} className={`hover:text-slate-600 dark:hover:text-slate-200 transition-colors ${activeDropdown === 'transform' ? 'text-slate-600 dark:text-slate-200' : ''}`} title={t('Transform')}>
              <Crop className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <Dropdown id="transform" title={t('TRANSFORM')} width="w-56"
              onReset={() => {
                if (activeScene && selectedSource) {
                  dispatch({ 
                    type: 'UPDATE_SOURCE', 
                    payload: { 
                      sceneId: activeScene.id, 
                      sourceId: selectedSource.id, 
                      updates: { 
                        transform: { ...selectedSource.transform, rotation: 0 },
                        flipX: false,
                        flipY: false,
                        cornerRadius: 0,
                        opacity: 1
                      } 
                    } 
                  });
                }
              }}
            >
              <div className="space-y-4">
                <button className="w-full flex items-center justify-between bg-[#404b53] hover:bg-[#4b5760] transition-colors rounded px-2.5 py-1.5 text-xs text-slate-200">
                  <span>{t('Fit (default)')}</span>
                  <ChevronDown className="w-3 h-3" />
                </button>
                <div className="flex items-center space-x-1">
                  <button 
                    onClick={() => {
                      if (activeScene && selectedSource) {
                        const newRotation = (selectedSource.transform.rotation - 90) % 360;
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { transform: { ...selectedSource.transform, rotation: newRotation } } } });
                      }
                    }}
                    className="flex-1 bg-[#404b53] hover:bg-[#4b5760] rounded py-1.5 flex justify-center text-slate-300" title={t('Rotate Left')}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                  <button 
                    onClick={() => {
                      if (activeScene && selectedSource) {
                        const newRotation = (selectedSource.transform.rotation + 90) % 360;
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { transform: { ...selectedSource.transform, rotation: newRotation } } } });
                      }
                    }}
                    className="flex-1 bg-[#404b53] hover:bg-[#4b5760] rounded py-1.5 flex justify-center text-slate-300" title={t('Rotate Right')}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                  </button>
                  <button 
                    onClick={() => {
                      if (activeScene && selectedSource) {
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { flipX: !selectedSource.flipX } } });
                      }
                    }}
                    className={`flex-1 hover:bg-[#4b5760] rounded py-1.5 flex justify-center transition-colors ${selectedSource?.flipX ? 'bg-[#0ea5e9] text-white' : 'bg-[#404b53] text-slate-300'}`} title={t('Flip Horizontal')}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button 
                    onClick={() => {
                      if (activeScene && selectedSource) {
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { flipY: !selectedSource.flipY } } });
                      }
                    }}
                    className={`flex-1 hover:bg-[#4b5760] rounded py-1.5 flex justify-center transition-colors ${selectedSource?.flipY ? 'bg-[#0ea5e9] text-white' : 'bg-[#404b53] text-slate-300'}`} title={t('Flip Vertical')}
                  >
                    <FlipVertical className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span>{t('Corner Radius')}</span>
                    <span className="bg-[#404b53] px-1.5 rounded">{selectedSource?.cornerRadius || 0}%</span>
                  </div>
                  <SmoothSlider 
                    min="0" max="100" 
                    value={selectedSource?.cornerRadius || 0}
                    onChange={(val: number) => {
                      if (activeScene && selectedSource) {
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { cornerRadius: val } } });
                      }
                    }}
                    className="w-full h-1 rounded-lg appearance-none cursor-pointer accent-[#0ea5e9]" 
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-slate-300">
                    <span>{t('Opacity')}</span>
                    <span className="bg-[#404b53] px-1.5 rounded">{Math.round((selectedSource?.opacity ?? 1) * 100)}%</span>
                  </div>
                  <SmoothSlider 
                    min="0" max="100" 
                    value={Math.round((selectedSource?.opacity ?? 1) * 100)}
                    onChange={(val: number) => {
                      if (activeScene && selectedSource) {
                        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { opacity: val / 100 } } });
                      }
                    }}
                    className="w-full h-1 rounded-lg appearance-none cursor-pointer accent-[#0ea5e9]" 
                  />
                </div>
              </div>
            </Dropdown>
          </div>

          {/* Zoom Icon */}
          <div 
            className={`relative h-full flex items-center px-2 ${!selectedSource ? 'opacity-50 pointer-events-none' : ''}`}
            onMouseEnter={() => handleMouseEnter('zoom')}
            onMouseLeave={handleMouseLeave}
          >
            <button style={{ WebkitAppRegion: 'no-drag' } as any} className={`hover:text-slate-600 dark:hover:text-slate-200 transition-colors ${activeDropdown === 'zoom' ? 'text-slate-600 dark:text-slate-200' : ''}`} title={t('Zoom')}>
              <ZoomIn className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <Dropdown 
              id="zoom" 
              title={t('ZOOM')} 
              width="w-56"
              onReset={() => {
                if (activeScene && selectedSource) {
                  const defaultZoom = selectedSource.type === 'pdf' ? 1.5 : 1;
                  dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { zoom: defaultZoom } } });
                }
              }}
            >
              <div className="flex items-center space-x-2 bg-[#404b53] rounded p-1">
                <button 
                  onClick={() => {
                    if (activeScene && selectedSource) {
                      const newZoom = Math.max(0.1, (selectedSource.zoom || 1) - 0.1);
                      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { zoom: newZoom } } });
                    }
                  }}
                  className="p-1 hover:bg-[#4b5760] rounded text-slate-300"
                ><Minus className="w-3 h-3" /></button>
                <SmoothSlider 
                  min="10" 
                  max="300" 
                  value={(selectedSource?.zoom || 1) * 100}
                  onChange={(val: number) => {
                    if (activeScene && selectedSource) {
                      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { zoom: val / 100 } } });
                    }
                  }}
                  className="flex-1 h-1 rounded-lg appearance-none cursor-pointer accent-[#0ea5e9]"
                />
                <button 
                  onClick={() => {
                    if (activeScene && selectedSource) {
                      const newZoom = Math.min(3.0, (selectedSource.zoom || 1) + 0.1);
                      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: selectedSource.id, updates: { zoom: newZoom } } });
                    }
                  }}
                  className="p-1 hover:bg-[#4b5760] rounded text-slate-300"
                ><Plus className="w-3 h-3" /></button>
              </div>
            </Dropdown>
          </div>

          {/* Color Adjustment Icon */}
          <div 
            className="relative h-full flex items-center px-2"
            onMouseEnter={() => handleMouseEnter('color')}
            onMouseLeave={handleMouseLeave}
          >
            <button style={{ WebkitAppRegion: 'no-drag' } as any} className={`hover:text-slate-600 dark:hover:text-slate-200 transition-colors ${activeDropdown === 'color' ? 'text-slate-600 dark:text-slate-200' : ''}`} title={t('Color Adjustment')}>
              <Sun className="w-4 h-4" strokeWidth={1.6} />
            </button>
            <Dropdown id="color" title={t('COLOR ADJUSTMENT')} width="w-56">
              <div className="space-y-3">
                {[
                  { icon: <Sun className="w-3 h-3 text-slate-300" />, val: 0 },
                  { icon: <div className="w-3 h-3 rounded-full bg-gradient-to-r from-white to-black border border-slate-500"></div>, val: 0 },
                  { icon: <div className="w-3 h-3 rounded-full bg-gradient-to-r from-red-500 via-green-500 to-blue-500"></div>, val: 0 },
                  { icon: <div className="w-3 h-3 rounded-full bg-red-500"></div>, val: 0 },
                  { icon: <div className="w-3 h-3 rounded-full bg-green-500"></div>, val: 0 },
                  { icon: <div className="w-3 h-3 rounded-full bg-blue-500"></div>, val: 0 },
                ].map((item, i) => (
                  <div key={i} className="flex items-center space-x-3">
                    <div className="w-4 flex justify-center">{item.icon}</div>
                    <SmoothSlider 
                      min="0" max="100"
                      className="flex-1 h-0.5 rounded-lg appearance-none cursor-pointer accent-slate-300" 
                      value={50} 
                      onChange={() => {}}
                    />
                    <span className="text-[10px] text-slate-300 w-4 text-right">{item.val}</span>
                  </div>
                ))}
              </div>
            </Dropdown>
          </div>

        </div>
        
        {/* FPS Dropdown */}
        <div 
          className="relative h-full flex items-center px-3 border-r border-slate-200 dark:border-[#2A2D34]"
          onMouseEnter={() => handleMouseEnter('fps')}
          onMouseLeave={handleMouseLeave}
        >
          <div style={{ WebkitAppRegion: 'no-drag' } as any} className="flex items-center cursor-pointer hover:bg-slate-50 dark:hover:bg-[#252830] h-full px-2 transition-colors">
            <span className="font-bold text-slate-500 dark:text-slate-300 text-xs">{state.fps || 30} <span className="font-normal text-slate-400">fps</span></span>
          </div>
          {activeDropdown === 'fps' && (
            <div className="absolute top-full left-1/2 -translate-x-1/2 w-16 z-50 animate-dropdown-in" style={{ WebkitAppRegion: 'no-drag' } as any}>
              <div className="bg-[#2c3439] text-white rounded shadow-xl border border-slate-700 py-1 relative text-center text-xs">
                <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-[#2c3439] border-t border-l border-slate-700 transform rotate-45"></div>
                <div className="relative z-10">
                  {[5, 10, 15, 20, 25, 30, 60].map(fps => (
                    <div 
                      key={fps} 
                      onClick={() => dispatch({ type: 'SET_FPS', payload: { fps } })}
                      className={`py-1.5 hover:bg-[#404b53] cursor-pointer transition-colors ${state.fps === fps ? 'text-white bg-[#404b53]' : 'text-slate-300 hover:text-white'}`}
                    >{fps}</div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Resolution Dropdown */}
        <div 
          className="relative h-full flex items-center px-3 border-r border-slate-200 dark:border-[#2A2D34]"
          onMouseEnter={() => handleMouseEnter('res')}
          onMouseLeave={handleMouseLeave}
        >
          <div style={{ WebkitAppRegion: 'no-drag' } as any} className="flex items-center cursor-pointer hover:bg-slate-50 dark:hover:bg-[#252830] h-full px-2 transition-colors">
            <span className="font-bold text-slate-500 dark:text-slate-300 text-xs">{state.resolution ? state.resolution.replace('p', '') : '720'}<span className="font-normal text-slate-400">p</span></span>
          </div>
          {activeDropdown === 'res' && (
            <div className="absolute top-full left-1/2 -translate-x-1/2 w-24 z-50 animate-dropdown-in" style={{ WebkitAppRegion: 'no-drag' } as any}>
              <div className="bg-[#2c3439] text-white rounded shadow-xl border border-slate-700 py-1 relative text-center text-xs">
                <div className="absolute -top-1.5 left-1/2 -translate-x-1/2 w-3 h-3 bg-[#2c3439] border-t border-l border-slate-700 transform rotate-45"></div>
                <div className="relative z-10 max-h-48 overflow-y-auto custom-scrollbar">
                  {['288p', '384p', '360p', '480p', '600p', '768p', '720p', '1080p', 'Customize...'].map(res => (
                    <div 
                      key={res} 
                      onClick={() => {
                        if (res !== 'Customize...') {
                          dispatch({ type: 'SET_RESOLUTION', payload: { resolution: res } });
                        }
                      }}
                      className={`py-1.5 hover:bg-[#404b53] cursor-pointer transition-colors ${state.resolution === res ? 'text-white bg-[#404b53]' : 'text-slate-300 hover:text-white'}`}
                    >{res === 'Customize...' ? t('Customize...') : res}</div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* MyStudio AI Button */}
        <div className="relative h-full flex items-center px-2 border-r border-slate-200 dark:border-[#2A2D34]">
          <button
            onClick={() => setAiOpen(!isAiOpen)}
            style={{ WebkitAppRegion: 'no-drag' } as any}
            className={`h-7 px-2.5 rounded-md flex items-center gap-1.5 text-[11.5px] font-semibold transition-all cursor-pointer ${
              isAiListening
                ? 'bg-red-500/15 text-red-500 ring-1 ring-red-500/40 animate-pulse'
                : isAiOpen
                  ? 'bg-[#2F7CF6]/15 text-[#2563EB] dark:text-[#5B9BFF] ring-1 ring-[#2F7CF6]/40'
                  : 'text-slate-600 hover:text-[#2F7CF6] hover:bg-slate-100 dark:text-[#9B9EA6] dark:hover:text-[#5B9BFF] dark:hover:bg-[#242529]'
            }`}
            title={t('MyStudio AI')}
          >
            <svg
              className="w-4 h-4 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id={aiBtnGrad} x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#2F7CF6" />
                  <stop offset="55%" stopColor="#3B82F6" />
                  <stop offset="100%" stopColor="#6366F1" />
                </linearGradient>
              </defs>
              {/* Main sculpted 4-point AI star */}
              <path
                d="M11 2.5C11.4 7.2 13.8 9.6 18.5 10C13.8 10.4 11.4 12.8 11 17.5C10.6 12.8 8.2 10.4 3.5 10C8.2 9.6 10.6 7.2 11 2.5Z"
                fill={isAiListening ? 'currentColor' : `url(#${aiBtnGrad})`}
              />
              {/* Secondary accent glint */}
              <path
                d="M18.5 14.5C18.7 16.5 19.7 17.5 21.5 17.7C19.7 17.9 18.7 18.9 18.5 20.7C18.3 18.9 17.3 17.9 15.5 17.7C17.3 17.5 18.3 16.5 18.5 14.5Z"
                fill={isAiListening ? 'currentColor' : `url(#${aiBtnGrad})`}
                opacity="0.85"
              />
            </svg>
            <span className="hidden sm:inline">{t('AI')}</span>
          </button>
        </div>

        {/* Theme Toggle Button */}
        <div className="relative h-full flex items-center px-2 border-r border-slate-200 dark:border-[#2A2C31]">
          <button
            onClick={onToggleTheme}
            style={{ WebkitAppRegion: 'no-drag' } as any}
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-[#9B9EA6] dark:hover:text-[#5B9BFF] dark:hover:bg-[#242529] transition-colors cursor-pointer"
            title={isDarkMode ? t('Switch to Light Mode') : t('Switch to Dark Mode')}
          >
            {isDarkMode ? (
              <Sun className="w-4 h-4" strokeWidth={1.8} />
            ) : (
              <Moon className="w-4 h-4" strokeWidth={1.8} />
            )}
          </button>
        </div>

        {/* Settings Button */}
        <div className="relative h-full flex items-center px-2 border-r border-slate-200 dark:border-[#2A2C31]">
          <button
            onClick={() => onOpenSettings?.('general')}
            style={{ WebkitAppRegion: 'no-drag' } as any}
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-[#9B9EA6] dark:hover:text-[#5B9BFF] dark:hover:bg-[#242529] transition-colors cursor-pointer"
            title={t('Settings')}
          >
            <Settings className="w-4 h-4" strokeWidth={1.8} />
          </button>
        </div>

        {/* Profile */}
        <button 
          onClick={() => {
            if (!user) onOpenAuth?.('login');
            else onOpenSettings?.('account');
          }}
          title={user ? `${user.name}${isBlocked ? ` (${t('Blocked')})` : ''}` : t('Sign In')}
          className={`flex items-center ${user ? 'px-3' : 'px-4'} h-full ${isMac ? 'mr-2' : 'mr-[140px]'} transition-colors hover:bg-slate-50 dark:hover:bg-[#252830] cursor-pointer`}
          style={{ WebkitAppRegion: 'no-drag' } as any}
        >
          <div className={`relative ${user ? '' : 'mr-2'} flex items-center justify-center`}>
            {user ? (
              <div className="w-[24px] h-[24px] rounded-full bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-white flex items-center justify-center text-[12px] font-bold shadow-sm">
                {user.name.trim().charAt(0).toUpperCase()}
              </div>
            ) : (
              <svg className="w-5 h-5 text-slate-400" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-6-3a2 2 0 11-4 0 2 2 0 014 0zm-2 4a5 5 0 00-4.546 2.916A5.986 5.986 0 0010 16a5.986 5.986 0 004.546-2.084A5 5 0 0010 11z" clipRule="evenodd" /></svg>
            )}
            {user && (
              <div
                className={`absolute -top-0.5 -right-0.5 w-[9px] h-[9px] ${
                  isBlocked ? 'bg-red-500' : 'bg-[#10b981]'
                } border-[1.5px] border-white rounded-full z-10`}
              />
            )}
          </div>
          {!user && (
            <span className="text-[11.5px] font-semibold tracking-[0.02em] uppercase text-slate-600 dark:text-slate-300">
              {t('Sign In')}
            </span>
          )}
        </button>
      </div>
    </>
  );
}
