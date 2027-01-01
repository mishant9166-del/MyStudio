import React, { useState, useRef, useEffect } from 'react';
import { Layers, AudioLines, VolumeX, History, SquareUserRound, SquarePen, Info } from 'lucide-react';
import { useAudio } from '../../context/AudioContext';
import { useLanguage } from '../../context/LanguageContext';
import { useAiCopilot } from '../../ai/useAiCopilot';

export type SidebarTab = 'presets' | 'effects' | 'time' | 'background' | 'sources' | 'audio' | 'settings' | 'streaming' | 'vcam' | 'lowerthirds' | 'magic' | 'gallery' | 'arrangement' | null;

const SidebarIconStrip: React.FC<{
  side: 'left' | 'right';
  activeTab: SidebarTab;
  onTabChange: (tab: SidebarTab) => void;
  globalSound: boolean;
}> = ({ side, activeTab, onTabChange, globalSound }) => {
  const isLeft = side === 'left';
  const { t } = useLanguage();

  const iconBtnClass = (isActive: boolean) =>
    `w-7 h-7 rounded-md flex items-center justify-center transition-all duration-150 active:scale-95 cursor-pointer ${isActive
      ? 'bg-gradient-to-br from-[#4F46E5] to-[#3B82F6] text-white shadow-sm shadow-indigo-500/25 dark:from-[#00C4CC] dark:to-[#0891B2] dark:text-[#111315] dark:shadow-cyan-500/20'
      : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900 dark:text-[#8E95A2] dark:hover:bg-[#252830] dark:hover:text-slate-100'
    }`;
  const iconSizeClass = 'w-[15px] h-[15px]';

  const RailButton = ({
    label,
    onClick,
    className,
    children,
  }: {
    label: string;
    onClick: () => void;
    className: string;
    children: React.ReactNode;
  }) => (
    <div className="group relative flex items-center justify-center">
      <button
        type="button"
        onClick={onClick}
        className={className}
        aria-label={label}
      >
        {children}
      </button>
      <div className={`absolute ${isLeft ? 'left-full ml-2' : 'right-full mr-2'} top-1/2 -translate-y-1/2 hidden group-hover:flex items-center z-50 pointer-events-none`}>
        {isLeft && <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-r-[5px] border-r-[#333C44]"></div>}
        <div className="bg-[#333C44] text-white text-[11px] font-medium px-2 py-1 rounded-[4px] whitespace-nowrap shadow-sm tracking-wide">
          {label}
        </div>
        {!isLeft && <div className="w-0 h-0 border-t-[4px] border-t-transparent border-b-[4px] border-b-transparent border-l-[5px] border-l-[#333C44]"></div>}
      </div>
    </div>
  );

  return (
    <div className={`w-[36px] bg-[#f8f9fc] dark:bg-[#181A1E] ${isLeft ? 'border-r' : 'border-l'} border-slate-200/80 dark:border-[#2A2D34] flex flex-col items-center shrink-0 z-30 py-2 justify-between transition-colors select-none`}>
      <div className="flex flex-col w-full items-center gap-1.5">
        {/* 1. Presets (Layers) */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'presets' ? null : 'presets')}
          className={iconBtnClass(activeTab === 'presets')}
          label={t('Presets')}
        >
          <Layers className={iconSizeClass} strokeWidth={1.75} />
        </RailButton>

        {/* 2. Audio (Waveform) */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'audio' ? null : 'audio')}
          className={iconBtnClass(activeTab === 'audio')}
          label={globalSound ? t('Audio') : t('Audio (Muted)')}
        >
          {globalSound ? (
            <AudioLines className={iconSizeClass} strokeWidth={1.75} />
          ) : (
            <VolumeX className={iconSizeClass} strokeWidth={1.75} />
          )}
        </RailButton>

        {/* 3. Effects (Curve with nodes) */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'effects' ? null : 'effects')}
          className={iconBtnClass(activeTab === 'effects')}
          label={t('Effects')}
        >
          <svg className={iconSizeClass} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.75} d="M5 16.5C8.5 16.5 8.5 9.5 12.5 11.5C15.5 13 17 8.5 19 7.5" />
            <circle cx="4.5" cy="16.5" r="1.5" strokeWidth={1.75} />
            <circle cx="19.5" cy="7.5" r="1.5" strokeWidth={1.75} />
          </svg>
        </RailButton>

        {/* 4. Time (History Clock) */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'time' ? null : 'time')}
          className={iconBtnClass(activeTab === 'time')}
          label={t('Time')}
        >
          <History className={iconSizeClass} strokeWidth={1.75} />
        </RailButton>

        {/* 5. Lower Thirds (User in Square) */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'lowerthirds' ? null : 'lowerthirds')}
          className={iconBtnClass(activeTab === 'lowerthirds')}
          label={t('Lower Thirds')}
        >
          <SquareUserRound className={iconSizeClass} strokeWidth={1.75} />
        </RailButton>

        {/* 6. Gallery (SquarePen) — Magic Effects icon intentionally hidden while keeping its code */}
        <RailButton
          onClick={() => onTabChange(activeTab === 'gallery' ? null : 'gallery')}
          className={iconBtnClass(activeTab === 'gallery')}
          label={t('Gallery')}
        >
          <SquarePen className={iconSizeClass} strokeWidth={1.75} />
        </RailButton>
      </div>

      <div className="flex flex-col w-full items-center pt-4">
        {/* Info */}
        <RailButton
          onClick={() => window.dispatchEvent(new CustomEvent('mystudio-open-info'))}
          label={t('About & Shortcuts')}
          className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-[#252830] transition-colors cursor-pointer"
        >
          <Info className="w-4 h-4" strokeWidth={1.75} />
        </RailButton>
      </div>
    </div>
  );
};

export const MainLayout: React.FC<{
  header: React.ReactNode;
  preview: React.ReactNode;
  controls: React.ReactNode;
  leftPanel: React.ReactNode;
  leftActiveTab: SidebarTab;
  onLeftTabChange: (tab: SidebarTab) => void;
  rightPanel?: React.ReactNode;
  propertiesOpen?: boolean;
  propertiesPanel?: React.ReactNode;
}> = ({
  header,
  preview,
  controls,
  leftPanel,
  leftActiveTab,
  onLeftTabChange,
  rightPanel,
  propertiesOpen = false,
  propertiesPanel,
}) => {
    const { state: audioState } = useAudio();
    const { isOpen: rightOpen, setIsOpen: setRightOpen } = useAiCopilot();
    const DEFAULT_RIGHT_WIDTH = 305;
    const MIN_RIGHT_WIDTH = 280;
    const [rightWidth, setRightWidth] = useState<number>(DEFAULT_RIGHT_WIDTH);
    const latestRightWidthRef = useRef<number>(DEFAULT_RIGHT_WIDTH);
    const [isResizingRight, setIsResizingRight] = useState(false);
    const rightResizeRef = useRef<{ startX: number; startWidth: number } | null>(null);
    const [isScenesVisible, setIsScenesVisible] = useState(false);
    const [showInfoModal, setShowInfoModal] = useState(false);
    const [showLicenses, setShowLicenses] = useState(false);
    const [licenseText, setLicenseText] = useState<string>('');

    const handleToggleLicenses = async () => {
      if (showLicenses) {
        setShowLicenses(false);
        return;
      }
      setShowLicenses(true);
      if (!licenseText) {
        try {
          const [ofl, apache, flags] = await Promise.all([
            fetch('./effects/noto-emojis/licenses/NOTO_OFL_1.1_LICENSE.txt').then((r) => (r.ok ? r.text() : '')),
            fetch('./effects/noto-emojis/licenses/NOTO_APACHE_2.0_LICENSE.txt').then((r) => (r.ok ? r.text() : '')),
            fetch('./effects/noto-emojis/licenses/REGION_FLAGS_LICENSE.txt').then((r) => (r.ok ? r.text() : '')),
          ]);
          setLicenseText(
            [
              '=== NOTO EMOJI — SIL OPEN FONT LICENSE 1.1 (OFL-1.1) ===\n' + ofl,
              '=== NOTO EMOJI SVG ARTWORK — APACHE LICENSE 2.0 ===\n' + apache,
              '=== REGION FLAGS — PUBLIC DOMAIN / EXEMPT ===\n' + flags,
            ].join('\n\n')
          );
        } catch {
          setLicenseText('Unable to load bundled licence files.');
        }
      }
    };
    const hideScenesTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      const onOpenInfo = () => setShowInfoModal(true);
      window.addEventListener('mystudio-open-info', onOpenInfo);
      return () => window.removeEventListener('mystudio-open-info', onOpenInfo);
    }, []);

    useEffect(() => {
      if (!isResizingRight) return;
      const stopResize = () => {
        const finalWidth = latestRightWidthRef.current;
        rightResizeRef.current = null;
        setIsResizingRight(false);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (finalWidth < 140) {
          setRightOpen(false);
          latestRightWidthRef.current = DEFAULT_RIGHT_WIDTH;
          setRightWidth(DEFAULT_RIGHT_WIDTH);
        } else if (finalWidth < MIN_RIGHT_WIDTH) {
          latestRightWidthRef.current = MIN_RIGHT_WIDTH;
          setRightWidth(MIN_RIGHT_WIDTH);
        }
      };
      const handlePointerMove = (e: PointerEvent) => {
        if (!rightResizeRef.current) return;
        const delta = rightResizeRef.current.startX - e.clientX;
        const rawNext = rightResizeRef.current.startWidth + delta;
        const maxWidth = Math.max(420, Math.min(780, Math.floor(window.innerWidth * 0.65)));
        const next = Math.max(0, Math.min(maxWidth, rawNext));
        latestRightWidthRef.current = next;
        if (next > 0) {
          setRightOpen(true);
        }
        setRightWidth(next);
      };
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', stopResize);
      window.addEventListener('pointercancel', stopResize);
      return () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', stopResize);
        window.removeEventListener('pointercancel', stopResize);
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      };
    }, [isResizingRight]);

    const startRightResize = (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      const initialWidth = rightOpen ? rightWidth : 0;
      latestRightWidthRef.current = initialWidth;
      rightResizeRef.current = { startX: e.clientX, startWidth: initialWidth };
      setIsResizingRight(true);
    };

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

        {/* Left & Center Section */}
        <div className="flex flex-1 overflow-hidden">

          {/* Leftmost Thin Icon Strip */}
          <SidebarIconStrip
            side="left"
            activeTab={leftActiveTab}
            onTabChange={onLeftTabChange}
            globalSound={audioState.globalSound}
          />

          {/* Left Sidebar Flyout */}
          <aside className={`${leftActiveTab !== null ? 'w-[196px] border-r' : 'w-0 border-none'} overflow-hidden bg-white dark:bg-[#1B1D21] border-slate-200 dark:border-[#2A2D34] shadow-xl z-20 flex flex-col shrink-0 transition-[width] duration-300 ease-out`}>
            {leftPanel}
          </aside>

          {/* Center Canvas Area (Preview + optional Properties bar beside preview) */}
          <div className="flex-1 flex flex-col min-w-0 bg-slate-100 dark:bg-[#141518] relative overflow-hidden transition-colors">

            {/* Preview row: Properties bar aligns top-to-bottom with #main-preview-area only */}
            <div className="flex-1 flex flex-row min-h-0 min-w-0 overflow-hidden">
              <main id="main-preview-area" className="flex-1 bg-[#F8FAFC] dark:bg-[#141518] flex flex-col min-h-0 min-w-0 relative overflow-hidden p-4 md:p-5 transition-colors">
                {preview}
              </main>

              {propertiesOpen && propertiesPanel && (
                <aside
                  data-testid="studio-properties-aside"
                  style={{ width: '272px' }}
                  className="relative border-l overflow-hidden bg-white dark:bg-[#1B1D21] border-slate-200 dark:border-[#2A2D34] z-20 flex flex-col shrink-0 h-full"
                >
                  <div className="relative z-10 h-full w-full flex flex-col min-h-0 overflow-hidden">
                    {propertiesPanel}
                  </div>
                </aside>
              )}
            </div>

          </div>

          {/* Docked Right AI Sidebar Frame (only when Properties bar is closed) */}
          {!propertiesOpen && rightPanel && (
            <>
              <div className="relative w-0 z-[60] shrink-0">
                <div
                  role="separator"
                  aria-orientation="vertical"
                  data-ai-sidebar-resize="true"
                  title={rightOpen ? 'Drag to resize sidebar (double-click to reset)' : 'Drag left to open MyStudio AI'}
                  onPointerDown={startRightResize}
                  onDoubleClick={() => {
                    if (!rightOpen) setRightOpen(true);
                    setRightWidth(DEFAULT_RIGHT_WIDTH);
                  }}
                  className="group absolute -left-2 top-0 bottom-0 w-2.5 cursor-col-resize flex items-stretch justify-end"
                >
                  <div
                    className={`w-[2px] h-full transition-colors ${isResizingRight
                      ? 'bg-[#0095F6]'
                      : 'bg-transparent group-hover:bg-[#0095F6]/70'
                      }`}
                  />
                </div>
              </div>
              <aside
                style={{ width: rightOpen ? `${rightWidth}px` : '0px' }}
                className={`relative ${rightOpen ? 'border-l' : 'border-none'
                  } overflow-hidden bg-white dark:bg-[#1B1D21] border-slate-200 dark:border-[#2A2D34] z-20 flex flex-col shrink-0 ${isResizingRight ? 'transition-none' : 'transition-[width] duration-300 ease-out'
                  }`}
              >
                <div style={{ width: `${Math.max(MIN_RIGHT_WIDTH, rightWidth)}px` }} className="relative z-10 h-full flex flex-col">
                  {rightPanel}
                </div>
              </aside>
            </>
          )}

        </div>

        {/* Full-Width Bottom Control Bar (Properties and AI bars end above this bar) */}
        <div data-testid="studio-bottom-bar" className="w-full shrink-0 z-30">
          {controls}
        </div>

        {showInfoModal && (
          <div
            className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4"
            onClick={() => setShowInfoModal(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white dark:bg-[#1E2028] border border-slate-200 dark:border-[#2E323D] shadow-2xl p-5 text-slate-800 dark:text-slate-100"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold">MyStudio — Studio Info & Shortcuts</h3>
                <button
                  type="button"
                  onClick={() => setShowInfoModal(false)}
                  title="Close"
                  aria-label="Close"
                  className="px-2 py-1 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-[#2A2D37] cursor-pointer"
                >
                  Close
                </button>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-2">
                <p>Live studio &amp; built-in video editor with local project persistence and backup.</p>
                <div className="rounded-xl bg-slate-50 dark:bg-[#16181F] border border-slate-200 dark:border-[#2A2D34] p-3 space-y-1.5 font-mono text-[11px]">
                  <div className="flex justify-between"><span>Switch Presets</span><span>Presets panel / Bottom bar / AI</span></div>
                  <div className="flex justify-between"><span>Screen Picker</span><span>Bottom Screen button</span></div>
                  <div className="flex justify-between"><span>Virtual Background</span><span>Camera properties → Backdrop</span></div>
                  <div className="flex justify-between"><span>MyStudio AI</span><span>Top bar AI button</span></div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-[#16181F] border border-slate-200 dark:border-[#2A2D34] p-3 space-y-1 text-[11px]">
                  <p className="font-semibold text-slate-700 dark:text-slate-200">Third-Party Credits &amp; Asset Notes</p>
                  <p>
                    Animated animal stickers (Frog, Owl, Butterfly, Bee, Penguin, Turtle, Octopus) &amp; Noto Emoji (Google):
                    licensed under CC BY 4.0 (<span className="font-mono">googlefonts.github.io/noto-emoji-animation</span>) /
                    Noto Emoji OFL 1.1 &amp; Apache 2.0.
                  </p>
                  <p>
                    Noto Emoji SVG artwork &amp; flags (Google): <span className="font-mono">github.com/googlefonts/noto-emoji</span>{' '}
                    licensed under Apache License 2.0 &amp; SIL Open Font License 1.1 (OFL-1.1); region flags in Public Domain.
                  </p>
                  <p>
                    Fredoka font: Google Fonts Fredoka, licensed under SIL Open Font License 1.1 (OFL-1.1).
                  </p>
                  <p>
                    Realistic animal illustrations: development and testing only (see{' '}
                    <span className="font-mono">effects/animals/ASSET_NOTES.md</span> — confirm rights before release).
                  </p>
                  <div className="pt-1">
                    <button
                      type="button"
                      data-testid="view-emoji-licenses-btn"
                      onClick={() => void handleToggleLicenses()}
                      className="text-[11px] font-medium text-[#0096E6] hover:underline cursor-pointer"
                    >
                      {showLicenses ? 'Hide OFL 1.1 & Apache 2.0 Licence Texts' : 'View OFL 1.1 & Apache 2.0 Licence Texts'}
                    </button>
                    {showLicenses && (
                      <pre
                        data-testid="emoji-licenses-text"
                        className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-[#2A2D34] bg-white dark:bg-[#111318] p-2 font-mono text-[10px] leading-relaxed whitespace-pre-wrap text-slate-600 dark:text-slate-300"
                      >
                        {licenseText || 'Loading licence texts...'}
                      </pre>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  };
