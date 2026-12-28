import React, { useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { Plus, Trash2, Type } from 'lucide-react';
import {
  createDefaultTextOverlay,
  formatTimeUs,
  OVERLAY_FONT_CSS_STACK,
  type EditorProject,
  type TextOverlayAnimation,
  type TextOverlayItem,
  type TextOverlayPosition,
  type TextOverlayTemplate,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  playheadUs: number;
  selectedOverlayId: string | null;
  onSelectOverlay: (id: string | null) => void;
  onAddOverlay: (overlay: TextOverlayItem) => void;
  onUpdateOverlay: (id: string, patch: Partial<Omit<TextOverlayItem, 'id'>>) => void;
  onRemoveOverlay: (id: string) => void;
  onSeek: (timeUs: number) => void;
  showTitleOutline?: boolean;
  onToggleTitleOutline?: (show: boolean) => void;
}

export const TitlesPanel: React.FC<Props> = ({
  project,
  playheadUs,
  selectedOverlayId,
  onSelectOverlay,
  onAddOverlay,
  onUpdateOverlay,
  onRemoveOverlay,
  onSeek,
  showTitleOutline = false,
  onToggleTitleOutline,
}) => {
  const overlays = project.textOverlays ?? [];
  const selected = overlays.find((o) => o.id === selectedOverlayId) ?? overlays[0] ?? null;
  const [lastAdded, setLastAdded] = useState<string | null>(null);

  const handleAdd = (template: TextOverlayTemplate) => {
    const id = uuidv4();
    const item = createDefaultTextOverlay({ id, template, timelineStartUs: Math.max(0, Math.trunc(playheadUs)) });
    onAddOverlay(item);
    onSelectOverlay(id);
    setLastAdded(template);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden text-[11.5px]">
      {/* Templates */}
      <div className="p-3 border-b border-slate-100 dark:border-[#2A2D34] space-y-2 shrink-0">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
          <Type className="w-3.5 h-3.5 text-purple-600" />
          Add Graphic at Playhead
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              { id: 'title', label: 'Title' },
              { id: 'lower-third', label: 'Lower 3rd' },
              { id: 'callout', label: 'Callout' },
            ] as const
          ).map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => handleAdd(tpl.id)}
              className={`flex items-center justify-center gap-1 py-1.5 px-1 rounded border text-[10px] font-semibold cursor-pointer ${
                lastAdded === tpl.id
                  ? 'border-purple-400 bg-purple-50 dark:bg-purple-950/30 text-purple-700 dark:text-purple-200'
                  : 'border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#22252B] text-slate-700 dark:text-slate-200 hover:bg-slate-50'
              }`}
            >
              <Plus className="w-3 h-3" />
              {tpl.label}
            </button>
          ))}
        </div>
      </div>

      {/* Overlay list */}
      {overlays.length > 0 && (
        <div className="px-3 py-2 border-b border-slate-100 dark:border-[#2A2D34] space-y-1 max-h-[120px] overflow-y-auto shrink-0">
          {overlays.map((o) => {
            const active = selected?.id === o.id;
            return (
              <div
                key={o.id}
                onClick={() => {
                  onSelectOverlay(o.id);
                  onSeek(o.timelineStartUs);
                }}
                className={`flex items-center justify-between gap-1.5 px-2 py-1 rounded-[6px] cursor-pointer border text-[10.5px] ${
                  active
                    ? 'bg-[#F3EEFC] border-[#C4B5FD] text-[#5B21B6]'
                    : 'bg-[#F8FAFC] border-transparent text-[#374151] hover:bg-[#EEF0F4]'
                }`}
              >
                <span className="truncate font-medium" style={{ fontFamily: OVERLAY_FONT_CSS_STACK }}>
                  {o.text || '(empty)'}
                </span>
                <span className="text-[9.5px] text-slate-400 tabular-nums shrink-0">
                  {formatTimeUs(o.timelineStartUs).slice(0, 8)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Inspector */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
        {!selected ? (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Add a Title, Lower Third, or Callout above. Supports Hindi (Nirmala UI) and English, respects safe zones, and exports even when captions are off.
          </p>
        ) : (
          <>
            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Title Text</label>
              <input
                type="text"
                value={selected.text}
                style={{ fontFamily: OVERLAY_FONT_CSS_STACK }}
                onChange={(e) => onUpdateOverlay(selected.id, { text: e.target.value })}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518]"
              />
            </div>

            <div>
              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Subtitle (optional)</label>
              <input
                type="text"
                value={selected.subtitle ?? ''}
                style={{ fontFamily: OVERLAY_FONT_CSS_STACK }}
                onChange={(e) => onUpdateOverlay(selected.id, { subtitle: e.target.value })}
                className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Position</label>
                <select
                  value={selected.position}
                  onChange={(e) => {
                    const nextPos = e.target.value as TextOverlayPosition;
                    onUpdateOverlay(
                      selected.id,
                      nextPos === 'custom'
                        ? { position: 'custom', customXbp: selected.customXbp ?? 5000, customYbp: selected.customYbp ?? 5000 }
                        : { position: nextPos }
                    );
                  }}
                  className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] text-[10.5px]"
                >
                  <option value="center">Center</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="bottom-center">Bottom Center</option>
                  <option value="top-center">Top Center</option>
                  <option value="custom">Custom (X / Y)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Animation</label>
                <select
                  value={selected.animation}
                  onChange={(e) =>
                    onUpdateOverlay(selected.id, { animation: e.target.value as TextOverlayAnimation })
                  }
                  className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] text-[10.5px]"
                >
                  <option value="none">None</option>
                  <option value="fade">Fade</option>
                  <option value="slide-up">Slide Up</option>
                </select>
              </div>
            </div>

            {selected.position === 'custom' && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                    X ({Math.round((selected.customXbp ?? 5000) / 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={10000}
                    step={100}
                    value={selected.customXbp ?? 5000}
                    onChange={(e) =>
                      onUpdateOverlay(selected.id, { customXbp: Math.trunc(Number(e.target.value)) })
                    }
                    className="w-full editor-light-slider"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                    Y ({Math.round((selected.customYbp ?? 5000) / 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={10000}
                    step={100}
                    value={selected.customYbp ?? 5000}
                    onChange={(e) =>
                      onUpdateOverlay(selected.id, { customYbp: Math.trunc(Number(e.target.value)) })
                    }
                    className="w-full editor-light-slider"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1 pt-0.5 text-[10.5px] text-[#374151]">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={selected.locked !== false}
                  onChange={(e) => onUpdateOverlay(selected.id, { locked: e.target.checked })}
                  className="accent-[#1D5FE0]"
                />
                <span>Lock position (prevent accidental drag)</span>
              </label>
              {onToggleTitleOutline && (
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showTitleOutline}
                    onChange={(e) => onToggleTitleOutline(e.target.checked)}
                    className="accent-[#1D5FE0]"
                  />
                  <span>Show box outline (preview only)</span>
                </label>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Start (s)</label>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={Number((selected.timelineStartUs / 1_000_000).toFixed(2))}
                  onChange={(e) =>
                    onUpdateOverlay(selected.id, {
                      timelineStartUs: Math.max(0, Math.round((Number(e.target.value) || 0) * 1_000_000)),
                    })
                  }
                  className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Duration (s)</label>
                <input
                  type="number"
                  min={0.2}
                  max={60}
                  step={0.1}
                  value={Number((selected.durationUs / 1_000_000).toFixed(2))}
                  onChange={(e) =>
                    onUpdateOverlay(selected.id, {
                      durationUs: Math.max(200_000, Math.round((Number(e.target.value) || 1) * 1_000_000)),
                    })
                  }
                  className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <label className="block text-[9.5px] font-semibold text-slate-500">
                Text
                <input
                  type="color"
                  value={selected.textColor}
                  onChange={(e) => onUpdateOverlay(selected.id, { textColor: e.target.value })}
                  className="w-full h-6 mt-0.5 rounded cursor-pointer border border-slate-200"
                />
              </label>
              <label className="block text-[9.5px] font-semibold text-slate-500">
                Card
                <input
                  type="color"
                  value={selected.bgColor}
                  onChange={(e) => onUpdateOverlay(selected.id, { bgColor: e.target.value })}
                  className="w-full h-6 mt-0.5 rounded cursor-pointer border border-slate-200"
                />
              </label>
              <label className="block text-[9.5px] font-semibold text-slate-500">
                Accent
                <input
                  type="color"
                  value={selected.accentColor}
                  onChange={(e) => onUpdateOverlay(selected.id, { accentColor: e.target.value })}
                  className="w-full h-6 mt-0.5 rounded cursor-pointer border border-slate-200"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block text-[10px] text-slate-500">
                Size: {selected.fontSize}px
                <input
                  type="range"
                  min={20}
                  max={120}
                  step={2}
                  value={selected.fontSize}
                  onChange={(e) => onUpdateOverlay(selected.id, { fontSize: Math.trunc(Number(e.target.value)) })}
                  className="w-full h-1.5 accent-purple-600 cursor-pointer"
                />
              </label>
              <label className="block text-[10px] text-slate-500">
                BG: {Math.round(selected.bgOpacityBp / 100)}%
                <input
                  type="range"
                  min={0}
                  max={10000}
                  step={200}
                  value={selected.bgOpacityBp}
                  onChange={(e) => onUpdateOverlay(selected.id, { bgOpacityBp: Math.trunc(Number(e.target.value)) })}
                  className="w-full h-1.5 accent-purple-600 cursor-pointer"
                />
              </label>
            </div>

            <button
              onClick={() => {
                onRemoveOverlay(selected.id);
                onSelectOverlay(null);
              }}
              className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-[10.5px] font-semibold cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              Remove Graphic
            </button>
          </>
        )}
      </div>
    </div>
  );
};
