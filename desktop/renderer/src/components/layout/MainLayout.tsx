import React, { useState, useRef, useEffect } from 'react';
import { Layers, AudioLines, VolumeX, History, LayoutGrid, SquareUserRound, SlidersHorizontal, SquarePen, Info } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';

export type SidebarTab = 'presets' | 'effects' | 'time' | 'background' | 'sources' | 'audio' | 'settings' | 'streaming' | 'vcam' | 'lowerthirds' | 'magic' | 'gallery' | 'arrangement' | null;

const SidebarIconStrip: React.FC<{
  side: 'left' | 'right';
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  globalSound: boolean;
}> = ({ side, activeTab, onTabChange, globalSound }) => {
  const isLeft = side === 'left';

  const iconBtnClass = (isActive: boolean) =>
    `w-9 h-9 rounded-xl flex items-center justify-center transition-all duration-150 ${
      isActive
        ? 'bg-gradient-to-br from-[#4F46E5] to-[#3B82F6] text-white shadow-md shadow-indigo-500/25 dark:from-[#00C4CC] dark:to-[#0891B2] dark:text-[#111315] dark:shadow-cyan-500/20'
        : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-[#8E95A2] dark:hover:bg-[#252830] dark:hover:text-slate-100'
    }`;

  return (
    <div className={`w-[46px] bg-[#f8f9fc] dark:bg-[#181A1E] ${isLeft ? 'border-r' : 'border-l'} border-slate-200/80 dark:border-[#2A2D34] flex flex-col items-center shrink-0 z-30 py-2 justify-between transition-colors`}>
      <div className="flex flex-col w-full items-center gap-1.5">
        {/* 1. Presets (Layers) */}
        <button
          onClick={() => onTabChange(activeTab === 'presets' ? null : 'presets')}
          className={iconBtnClass(activeTab === 'presets')}
          title="Presets"
        >
          <Layers className="w-[19px] h-[19px]" strokeWidth={1.75} />
        </button>

        {/* 2. Audio (Waveform) */}
        <button
          onClick={() => onTabChange(activeTab === 'audio' ? null : 'audio')}
          className={iconBtnClass(activeTab === 'audio')}
          title={globalSound ? "Audio" : "Audio (Muted)"}
        >
          {globalSound ? (
            <AudioLines className="w-[19px] h-[19px]" strokeWidth={1.75} />
          ) : (
            <VolumeX className="w-[19px] h-[19px]" strokeWidth={1.75} />
          )}
        </button>

        {/* 3. Effects (Curve with nodes) */}
        <button
          onClick={() => onTabChange(activeTab === 'effects' ? null : 'effects')}
          className={iconBtnClass(activeTab === 'effects')}
          title="Effects"
        >
          <svg className="w-[19px] h-[19px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M5 16.5C8.5 16.5 8.5 9.5 12.5 11.5C15.5 13 17 8.5 19 7.5" />
            <circle cx="4.5" cy="16.5" r="1.5" strokeWidth={1.75} />
            <circle cx="19.5" cy="7.5" r="1.5" strokeWidth={1.75} />
          </svg>
        </button>

        {/* 4. Time (History Clock) */}
        <button
          onClick={() => onTabChange(activeTab === 'time' ? null : 'time')}
          className={iconBtnClass(activeTab === 'time')}
          title="Time"
        >
          <History className="w-[19px] h-[19px]" strokeWidth={1.75} />
        </button>

        {/* 5. Virtual Background (2x2 Grid) */}
        <button
          onClick={() => onTabChange(activeTab === 'background' ? null : 'background')}
          className={iconBtnClass(activeTab === 'background')}
          title="Virtual Background"
        >
          <LayoutGrid className="w-[19px] h-[19px]" strokeWidth={1.75} />
        </button>

        {/* 6. Lower Thirds (User in Square) */}
        <button
          onClick={() => onTabChange(activeTab === 'lowerthirds' ? null : 'lowerthirds')}
          className={iconBtnClass(activeTab === 'lowerthirds')}
          title="Lower Thirds"
        >
          <SquareUserRound className="w-[19px] h-[19px]" strokeWidth={1.75} />
        </button>

        {/* 7. Magic Effects (Sliders) */}
        <button
          onClick={() => onTabChange(activeTab === 'magic' ? null : 'magic')}
          className={iconBtnClass(activeTab === 'magic')}
          title="Magic Effects"
        >
          <SlidersHorizontal className="w-[19px] h-[19px]" strokeWidth={1.75} />
        </button>

        {/* 8. Gallery (SquarePen) */}
        <div className="group relative flex items-center justify-center">
          <button
            onClick={() => onTabChange(activeTab === 'gallery' ? null : 'gallery')}
            className={iconBtnClass(activeTab === 'gallery')}
            title="Gallery"
          >
            <SquarePen className="w-[19px] h-[19px]" strokeWidth={1.75} />
          </button>
          {/* Tooltip */}
          <div className={`absolute ${isLeft ? 'left-full ml-2' : 'right-full mr-2'} top-1/2 -translate-y-1/2 hidden group-hover:flex items-center z-50 pointer-events-none`}>
            {isLeft && <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-r-[5px] border-r-[#333C44]"></div>}
            <div className="bg-[#333C44] text-white text-[11px] font-medium px-2 py-1 rounded-[4px] whitespace-nowrap shadow-sm tracking-wide">
              Gallery
            </div>
            {!isLeft && <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-l-[5px] border-l-[#333C44]"></div>}
          </div>
        </div>
      </div>

      <div className="flex flex-col w-full items-center pt-4">
        {/* Info */}
        <button className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 hover:bg-slate-200/50 transition-colors">
          <Info className="w-4 h-4" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
};

export const MainLayout: React.FC<{
  header: React.ReactNode;
  preview: React.ReactNode;
  controls: React.ReactNode;
  scenes: React.ReactNode;
  leftPanel: React.ReactNode;
  leftActiveTab: SidebarTab;
  onLeftTabChange: (tab: SidebarTab) => void;
  rightPanel: React.ReactNode;
  rightActiveTab: SidebarTab;
  onRightTabChange: (tab: SidebarTab) => void;
}> = ({
  header,
  preview,
  controls,
  scenes,
  leftPanel,
  leftActiveTab,
  onLeftTabChange,
  rightPanel,
  rightActiveTab,
  onRightTabChange,
}) => {
  const { state: audioState } = useAudio();
  const [isScenesVisible, setIsScenesVisible] = useState(false);
  const hideScenesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showScenes = () => {
    if (hideScenesTimerRef.current) {
      clearTimeout(hideScenesTimerRef.current);
      hideScenesTimerRef.current = null;
    }
    setIsScenesVisible(true);
  };

  const scheduleHideScenes = () => {
    if (hideScenesTimerRef.current) {
      clearTimeout(hideScenesTimerRef.current);
    }
    hideScenesTimerRef.current = setTimeout(() => {
      setIsScenesVisible(false);
      hideScenesTimerRef.current = null;
    }, 200);
  };

  useEffect(() => {
    return () => {
      if (hideScenesTimerRef.current) {
        clearTimeout(hideScenesTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="flex flex-col h-screen bg-slate-50 dark:bg-[#141518] text-slate-800 dark:text-slate-200 font-sans selection:bg-cyan-100 dark:selection:bg-cyan-900/50 transition-colors">

      {/* Top Header */}
      <header
        className="h-10 bg-white dark:bg-[#1B1D21] border-b border-slate-200 dark:border-[#2A2D34] flex items-center justify-between px-0 shrink-0 shadow-sm z-50 relative transition-colors"
        style={{ WebkitAppRegion: 'drag' } as any}
      >
        {header}
      </header>

      {/* Left, Center & Right Section */}
      <div className="flex flex-1 overflow-hidden">

        {/* Leftmost Thin Icon Strip */}
        <SidebarIconStrip
          side="left"
          activeTab={leftActiveTab}
          onTabChange={onLeftTabChange}
          globalSound={audioState.globalSound}
        />

        {/* Left Sidebar Flyout */}
        <aside className={`${leftActiveTab !== null ? 'w-[220px] border-r' : 'w-0 border-none overflow-hidden'} bg-white dark:bg-[#1B1D21] border-slate-200 dark:border-[#2A2D34] shadow-xl z-20 flex flex-col shrink-0 transition-all duration-300`}>
          {leftPanel}
        </aside>

        {/* Center Canvas Area (Preview + Controls + Scenes) */}
        <div className="flex-1 flex flex-col min-w-0 bg-slate-100 dark:bg-[#141518] relative overflow-hidden transition-colors">

          {/* Main Preview */}
          <main id="main-preview-area" className="flex-1 bg-[#F8FAFC] dark:bg-[#141518] flex flex-col min-h-0 min-w-0 relative overflow-hidden transition-colors">
            {preview}
          </main>

          {/* Bottom Action Controls (temporarily hidden for later edits) */}
          {/* <div className="shrink-0 z-10">
            {controls}
          </div> */}

          {/* Reserved Blank Space for Bottom Scenes Carousel (auto-hide like Windows taskbar) */}
          <div className="shrink-0 h-[104px] w-full relative overflow-hidden bg-[#F8FAFC] dark:bg-[#141518] transition-colors">
            {/* Bottom Hover Trigger Zone */}
            <div
              className="absolute bottom-0 left-0 right-0 h-3 z-30"
              onMouseEnter={showScenes}
              onMouseLeave={scheduleHideScenes}
            />

            {/* Sliding Scenes Carousel */}
            <div
              className={`absolute inset-0 z-30 w-full overflow-hidden transform transition-all duration-300 ease-out ${
                isScenesVisible
                  ? 'translate-y-0 opacity-100 pointer-events-auto shadow-[0_-4px_20px_rgba(0,0,0,0.12)]'
                  : 'translate-y-full opacity-0 pointer-events-none'
              }`}
              onMouseEnter={showScenes}
              onMouseLeave={scheduleHideScenes}
            >
              {scenes}
            </div>
          </div>

        </div>

        {/* Right Sidebar Flyout */}
        <aside className={`${rightActiveTab !== null ? 'w-[220px] border-l' : 'w-0 border-none overflow-hidden'} bg-white dark:bg-[#1B1D21] border-slate-200 dark:border-[#2A2D34] shadow-xl z-20 flex flex-col shrink-0 transition-all duration-300`}>
          {rightPanel}
        </aside>

        {/* Rightmost Thin Icon Strip */}
        <SidebarIconStrip
          side="right"
          activeTab={rightActiveTab}
          onTabChange={onRightTabChange}
          globalSound={audioState.globalSound}
        />

      </div>
    </div>
  );
};
