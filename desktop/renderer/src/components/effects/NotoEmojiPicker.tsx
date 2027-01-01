import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Smile,
  PawPrint,
  Utensils,
  Trophy,
  Plane,
  Lightbulb,
  Sparkles,
  Flag,
  Search,
  X,
} from 'lucide-react';
import {
  NOTO_EMOJI_CATEGORIES,
  getNotoEmojiEntries,
  loadNotoEmojiIndex,
  loadRecentNotoIds,
  recordRecentNotoId,
  subscribeNotoEmojiIndex,
  type NotoEmojiCategory,
  type NotoEmojiEntry,
  type NotoEmojiToneVariant,
} from '../../effects/notoEmojiStore';
import type { MagicEffectDefinition } from '../../effects/magicEffectsCatalog';

interface NotoEmojiPickerProps {
  onSelectEmoji: (def: MagicEffectDefinition) => void;
}

type PickerTab = 'Recent' | NotoEmojiCategory;

const CATEGORY_META: Array<{ id: PickerTab; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'Recent', label: 'Recent', Icon: Clock },
  { id: 'Smileys & People', label: 'Smileys & People', Icon: Smile },
  { id: 'Animals & Nature', label: 'Animals & Nature', Icon: PawPrint },
  { id: 'Food & Drink', label: 'Food & Drink', Icon: Utensils },
  { id: 'Activity', label: 'Activity', Icon: Trophy },
  { id: 'Travel & Places', label: 'Travel & Places', Icon: Plane },
  { id: 'Objects', label: 'Objects', Icon: Lightbulb },
  { id: 'Symbols', label: 'Symbols', Icon: Sparkles },
  { id: 'Flags', label: 'Flags', Icon: Flag },
];

const COLS = 7;
const ROW_H = 38;
const VIEWPORT_H = 266; // ~7 rows visible
const OVERSCAN_ROWS = 4;

export const NotoEmojiPicker: React.FC<NotoEmojiPickerProps> = ({ onSelectEmoji }) => {
  const [entries, setEntries] = useState<NotoEmojiEntry[]>(() => getNotoEmojiEntries());
  const [activeCat, setActiveCat] = useState<PickerTab>('Smileys & People');
  const [query, setQuery] = useState('');
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentNotoIds());
  const [scrollTop, setScrollTop] = useState(0);
  const [toneMenu, setToneMenu] = useState<{
    entry: NotoEmojiEntry;
    x: number;
    y: number;
  } | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeNotoEmojiIndex(() => {
      setEntries([...getNotoEmojiEntries()]);
    });
    if (entries.length === 0) {
      void loadNotoEmojiIndex();
    }
    return unsub;
  }, [entries.length]);

  useEffect(() => {
    if (!toneMenu) return;
    const close = () => setToneMenu(null);
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [toneMenu]);

  const byIdMap = useMemo(() => {
    const m = new Map<string, { id: string; name: string; svg: string; entry?: NotoEmojiEntry }>();
    for (const e of entries) {
      m.set(e.id, { id: e.id, name: e.name, svg: e.svg, entry: e });
      if (e.tones) {
        for (const t of e.tones) {
          m.set(t.id, { id: t.id, name: t.name, svg: t.svg, entry: e });
        }
      }
    }
    return m;
  }, [entries]);

  const recentItems = useMemo(() => {
    return recentIds
      .map((id) => byIdMap.get(id))
      .filter((x): x is { id: string; name: string; svg: string; entry?: NotoEmojiEntry } => Boolean(x));
  }, [recentIds, byIdMap]);

  const filteredList = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return entries.filter((e) => e.name.toLowerCase().includes(q));
    }
    if (activeCat === 'Recent') {
      return recentItems.map((r) => ({
        id: r.id,
        name: r.name,
        category: r.entry?.category || 'Smileys & People',
        char: '',
        svg: r.svg,
        tones: r.entry?.tones,
      })) as NotoEmojiEntry[];
    }
    return entries.filter((e) => e.category === activeCat);
  }, [entries, activeCat, query, recentItems]);

  const totalRows = Math.ceil(filteredList.length / COLS);
  const startRow = Math.max(0, Math.floor(scrollTop / ROW_H) - OVERSCAN_ROWS);
  const endRow = Math.min(totalRows, Math.ceil((scrollTop + VIEWPORT_H) / ROW_H) + OVERSCAN_ROWS);
  const visibleSlice = filteredList.slice(startRow * COLS, endRow * COLS);

  const handleCategoryClick = (cat: PickerTab) => {
    setActiveCat(cat);
    setScrollTop(0);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const applyItem = useCallback(
    (id: string, name: string, svg: string) => {
      setRecentIds(recordRecentNotoId(id));
      onSelectEmoji({
        id,
        name,
        folder: 'Emojis',
        category: 'emoji',
        defaultSize: 0.72,
        defaultStrength: 100,
        assetPath: `./effects/noto-emojis/svg/${svg}`,
      });
    },
    [onSelectEmoji]
  );

  const openTonePicker = (entry: NotoEmojiEntry, clientX: number, clientY: number) => {
    if (!entry.tones || entry.tones.length === 0) return;
    setToneMenu({
      entry,
      x: Math.max(12, Math.min(window.innerWidth - 220, clientX - 40)),
      y: Math.max(12, Math.min(window.innerHeight - 64, clientY - 48)),
    });
  };

  return (
    <div className="px-3 pb-2 select-none" data-testid="noto-emoji-picker">
      {/* Search Bar */}
      <div className="relative mb-2">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setScrollTop(0);
            if (scrollRef.current) scrollRef.current.scrollTop = 0;
          }}
          placeholder="Search emojis by name..."
          data-testid="noto-emoji-search"
          className="w-full rounded-lg border border-slate-200 dark:border-[#3A3F48] bg-white dark:bg-[#23262B] pl-8 pr-7 py-1.5 text-[12px] text-slate-700 dark:text-slate-200 outline-none focus:border-[#00B4FF]"
        />
        {query && (
          <button
            type="button"
            title="Clear search"
            onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* WhatsApp-style Category Tabs */}
      {!query && (
        <div
          className="flex items-center justify-between gap-0.5 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-[#2A2E35]"
          role="tablist"
          aria-label="Emoji categories"
        >
          {CATEGORY_META.map(({ id, label, Icon }) => {
            const active = activeCat === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                title={label}
                data-emoji-category={id}
                onClick={() => handleCategoryClick(id)}
                className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#00B4FF]/15 text-[#0096E6]'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#23262B]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            );
          })}
        </div>
      )}

      {/* Recent Strip (when on a category and recent items exist) */}
      {!query && activeCat !== 'Recent' && recentItems.length > 0 && (
        <div className="mb-2" data-testid="noto-recent-section">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
            Recent
          </div>
          <div className="flex flex-wrap gap-1">
            {recentItems.slice(0, 7).map((item) => (
              <button
                key={`recent-${item.id}`}
                type="button"
                title={item.name}
                onClick={() => applyItem(item.id, item.name, item.svg)}
                className="w-8 h-8 rounded-md flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#262A31] transition-colors cursor-pointer"
              >
                <img
                  src={`./effects/noto-emojis/svg/${item.svg}`}
                  alt={item.name}
                  className="w-6 h-6 object-contain pointer-events-none"
                />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Category Label */}
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
        <span>{query ? `Results (${filteredList.length})` : activeCat}</span>
        {entries.length > 0 && (
          <span className="text-[10px] font-normal text-slate-400">
            Right-click or hold for skin tone
          </span>
        )}
      </div>

      {/* Virtualized Emoji Grid */}
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{ height: `${VIEWPORT_H}px` }}
        className="overflow-y-auto overflow-x-hidden relative rounded-lg border border-slate-100 dark:border-[#2A2E35] bg-slate-50/50 dark:bg-[#14171D] p-1"
        data-testid="noto-emoji-grid"
      >
        {entries.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[12px] text-slate-400">
            Loading Noto emojis...
          </div>
        ) : filteredList.length === 0 ? (
          <div className="h-full flex items-center justify-center text-[12px] text-slate-400 text-center px-3">
            {activeCat === 'Recent' ? 'No recent emojis yet. Click any emoji to use it.' : 'No matching emojis found.'}
          </div>
        ) : (
          <div style={{ height: `${totalRows * ROW_H}px`, position: 'relative' }}>
            <div
              style={{
                position: 'absolute',
                top: `${startRow * ROW_H}px`,
                left: 0,
                right: 0,
                display: 'grid',
                gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`,
              }}
            >
              {visibleSlice.map((item) => {
                const hasTones = Boolean(item.tones && item.tones.length > 0);
                return (
                  <button
                    key={item.id}
                    type="button"
                    title={hasTones ? `${item.name} (hold or right-click for skin tone)` : item.name}
                    data-noto-emoji={item.id}
                    onClick={() => {
                      if (suppressNextClickRef.current) {
                        suppressNextClickRef.current = false;
                        return;
                      }
                      applyItem(item.id, item.name, item.svg);
                    }}
                    onContextMenu={(e) => {
                      if (!hasTones) return;
                      e.preventDefault();
                      openTonePicker(item, e.clientX, e.clientY);
                    }}
                    onPointerDown={(e) => {
                      if (!hasTones || e.button !== 0) return;
                      const cx = e.clientX;
                      const cy = e.clientY;
                      longPressTimerRef.current = window.setTimeout(() => {
                        suppressNextClickRef.current = true;
                        openTonePicker(item, cx, cy);
                      }, 420);
                    }}
                    onPointerUp={() => {
                      if (longPressTimerRef.current !== null) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                    }}
                    onPointerLeave={() => {
                      if (longPressTimerRef.current !== null) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                    }}
                    style={{ height: `${ROW_H}px` }}
                    className="relative flex items-center justify-center rounded-md hover:bg-white dark:hover:bg-[#262A31] transition-colors cursor-pointer"
                  >
                    <img
                      src={`./effects/noto-emojis/svg/${item.svg}`}
                      alt={item.name}
                      loading="lazy"
                      className="w-6 h-6 object-contain pointer-events-none"
                    />
                    {hasTones && (
                      <span className="absolute bottom-0.5 right-0.5 w-1 h-1 rounded-full bg-slate-300 dark:bg-slate-600 pointer-events-none" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Floating Skin Tone Popover */}
      {toneMenu && (
        <div
          data-testid="noto-skin-tone-popover"
          onPointerDown={(e) => e.stopPropagation()}
          style={{ left: `${toneMenu.x}px`, top: `${toneMenu.y}px` }}
          className="fixed z-50 flex items-center gap-1 rounded-xl border border-slate-200 dark:border-[#343841] bg-white dark:bg-[#1E222A] p-1.5 shadow-xl"
        >
          <button
            type="button"
            title={toneMenu.entry.name}
            data-skin-tone="default"
            onClick={() => {
              applyItem(toneMenu.entry.id, toneMenu.entry.name, toneMenu.entry.svg);
              setToneMenu(null);
            }}
            className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#2A2F3A] cursor-pointer"
          >
            <img
              src={`./effects/noto-emojis/svg/${toneMenu.entry.svg}`}
              alt={toneMenu.entry.name}
              className="w-6 h-6 object-contain pointer-events-none"
            />
          </button>
          {toneMenu.entry.tones?.map((variant: NotoEmojiToneVariant) => (
            <button
              key={variant.id}
              type="button"
              title={variant.name}
              data-skin-tone={variant.tone}
              onClick={() => {
                applyItem(variant.id, variant.name, variant.svg);
                setToneMenu(null);
              }}
              className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-[#2A2F3A] cursor-pointer"
            >
              <img
                src={`./effects/noto-emojis/svg/${variant.svg}`}
                alt={variant.name}
                className="w-6 h-6 object-contain pointer-events-none"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// Keep unused export reference tidy if needed
export { NOTO_EMOJI_CATEGORIES };
