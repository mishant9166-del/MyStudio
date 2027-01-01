import { useState, useRef, useEffect } from 'react';
import { Plus, ChevronRight, ChevronLeft, Trash2 } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import { TvStaticCanvas } from '../common/TvStaticCanvas';

export const ScenePanel = () => {
  const { state, dispatch, activeScene } = useScenes();
  const { t } = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const checkScroll = () => {
    if (scrollRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(Math.ceil(scrollLeft + clientWidth) < scrollWidth);
    }
  };

  useEffect(() => {
    checkScroll();
    window.addEventListener('resize', checkScroll);
    return () => window.removeEventListener('resize', checkScroll);
  }, [state.scenes.length]);

  const handleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    dispatch({ type: 'SELECT_SCENE', payload: { id } });
  };

  const handleAddScene = () => {
    dispatch({ type: 'ADD_SCENE', payload: { name: `Preset ${state.scenes.length + 1}` } });
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (state.scenes.length > 1) {
      dispatch({ type: 'DELETE_SCENE', payload: { id } });
    }
  };

  return (
    <div className="w-full h-[100px] bg-[#eef3f7] dark:bg-[#1B1D21] flex items-center relative border-t border-slate-200 dark:border-[#2A2D34] transition-colors px-2">
      {/* Left Scroll Arrow */}
      {canScrollLeft && (
        <div className="absolute left-0 top-0 h-full w-12 flex items-center justify-start pl-2 pointer-events-none z-20">
          <button
            type="button"
            title={t('Scroll Left')}
            aria-label={t('Scroll Left')}
            className="w-8 h-8 rounded-full bg-slate-300/50 hover:bg-slate-300 flex items-center justify-center text-white pointer-events-auto transition-colors backdrop-blur-sm"
            onClick={() => {
              if (scrollRef.current) {
                scrollRef.current.scrollBy({ left: -160, behavior: 'smooth' });
                setTimeout(checkScroll, 350);
              }
            }}
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2.5} />
          </button>
        </div>
      )}

      <div
        ref={scrollRef}
        onScroll={checkScroll}
        className="flex-1 flex items-center space-x-2 overflow-x-auto h-full px-1 scrollbar-none"
      >
        {state.scenes.map((scene, index) => {
          const isActive = activeScene?.id === scene.id;
          const hasVisibleLayer =
            scene.sources.some((s) => s.visible) ||
            Boolean(scene.selectedEffects?.some((e) => e.enabled));

          return (
            <div
              key={scene.id}
              data-preset-box={scene.id}
              onClick={(e) => handleSelect(scene.id, e)}
              className={`group shrink-0 h-[81px] w-[144px] rounded-lg cursor-pointer relative overflow-hidden flex flex-col items-center justify-center transition-all duration-150 ${
                isActive
                  ? 'bg-zinc-900 border-2 border-[#0088FF] dark:border-[#00C4CC] shadow-sm'
                  : 'bg-white dark:bg-[#23262B] border border-slate-200 dark:border-[#2F333B] hover:border-slate-300 dark:hover:border-slate-500'
              }`}
            >
              {/* Rendered by PreviewArea's ONE unified scene renderer */}
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0E1117]">
                {!hasVisibleLayer ? (
                  <TvStaticCanvas
                    data-testid="empty-preset-thumb"
                    className="absolute inset-0 w-full h-full pointer-events-none"
                  />
                ) : (
                  <canvas
                    data-preset-canvas={scene.id}
                    width={320}
                    height={180}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />
                )}
              </div>

              {/* Hover Delete Action */}
              {state.scenes.length > 1 && (
                <button
                  onClick={(e) => handleDelete(scene.id, e)}
                  className="absolute bottom-1.5 right-1.5 hidden group-hover:flex items-center justify-center bg-black/50 hover:bg-red-500 rounded p-1 transition-colors z-20 shadow-sm"
                  title={t('Delete Preset')}
                >
                  <Trash2 className="w-3 h-3 text-white" />
                </button>
              )}

              {/* Number Badge */}
              <div
                className={`absolute top-0 right-0 text-[10px] font-bold px-1.5 py-0.5 rounded-bl-md z-20 ${
                  isActive
                    ? 'bg-[#0088FF] dark:bg-[#00C4CC] text-white dark:text-[#111315]'
                    : 'bg-slate-200 dark:bg-[#2F333B] text-slate-600 dark:text-slate-300'
                }`}
              >
                {index + 1}
              </div>
            </div>
          );
        })}

        {/* Add Preset Button */}
        <button
          type="button"
          onClick={handleAddScene}
          title={t('Add Preset')}
          aria-label={t('Add Preset')}
          className="group shrink-0 h-[81px] w-[144px] rounded-lg cursor-pointer relative overflow-hidden bg-white/70 dark:bg-[#181A1E] border-2 border-dashed border-slate-300 dark:border-[#2F333B] hover:border-[#0088FF] dark:hover:border-[#00C4CC] hover:bg-white dark:hover:bg-[#23262B] flex items-center justify-center transition-all"
        >
          <Plus className="w-6 h-6 text-slate-400 group-hover:text-[#0088FF] dark:group-hover:text-[#00C4CC] transition-colors" />
        </button>
      </div>

      {/* Right Scroll Arrow */}
      {canScrollRight && (
        <div className="absolute right-0 top-0 h-full w-12 flex items-center justify-end pr-2 pointer-events-none z-20">
          <button
            type="button"
            title={t('Scroll Right')}
            aria-label={t('Scroll Right')}
            className="w-8 h-8 rounded-full bg-slate-300/50 hover:bg-slate-300 flex items-center justify-center text-white pointer-events-auto transition-colors backdrop-blur-sm"
            onClick={() => {
              if (scrollRef.current) {
                scrollRef.current.scrollBy({ left: 160, behavior: 'smooth' });
                setTimeout(checkScroll, 350);
              }
            }}
          >
            <ChevronRight className="w-5 h-5" strokeWidth={2.5} />
          </button>
        </div>
      )}
    </div>
  );
};
