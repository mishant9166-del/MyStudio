import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  EFFECT_CATALOG,
  getEffectCatalogItem,
  type ClipEffect,
  type ClipEffectId,
  type MediaAsset,
  type TimelineClip,
} from '../../../../shared/editor/browser';

interface Props {
  selectedClip: TimelineClip | null;
  selectedMedia: MediaAsset | null;
  onSetClipEffect: (clipId: string, effect: ClipEffect | null) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
}

export const EffectsPanel: React.FC<Props> = ({
  selectedClip,
  selectedMedia,
  onSetClipEffect,
  onGestureStart,
  onGestureEnd,
}) => {
  const isVideoOrImage =
    Boolean(selectedClip) &&
    Boolean(selectedMedia) &&
    (selectedMedia?.kind === 'video' || selectedMedia?.kind === 'image');

  const activeEffect = selectedClip?.effect ?? null;
  const activeItem = activeEffect ? getEffectCatalogItem(activeEffect.id) : null;
  const strengthPct = activeEffect ? Math.round(activeEffect.strengthBp / 100) : 0;

  const handleSelectEffect = (id: ClipEffectId) => {
    if (!selectedClip || !isVideoOrImage) return;
    if (activeEffect?.id === id) return;
    const item = getEffectCatalogItem(id);
    const defaultStrengthBp = item?.defaultStrengthBp ?? 10000;
    onSetClipEffect(selectedClip.id, { id, strengthBp: defaultStrengthBp });
  };

  const handleStrengthChange = (pct: number) => {
    if (!selectedClip || !activeEffect) return;
    const clampedPct = Math.max(0, Math.min(100, Math.round(pct)));
    onSetClipEffect(selectedClip.id, { id: activeEffect.id, strengthBp: clampedPct * 100 });
  };

  const handleReset = () => {
    if (!selectedClip || !activeEffect || !activeItem) return;
    onSetClipEffect(selectedClip.id, {
      id: activeEffect.id,
      strengthBp: activeItem.defaultStrengthBp,
    });
  };

  const handleRemove = () => {
    if (!selectedClip || !activeEffect) return;
    onSetClipEffect(selectedClip.id, null);
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-white text-[#1F2937]">
      <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4] shrink-0">
        <h2 className="text-[12px] font-semibold text-[#1F2937]">Effects</h2>
        <p className="text-[10px] text-[#6B7280] mt-0.5">
          Applies to the selected clip only (never captions or titles).
        </p>
      </div>

      {!selectedClip ? (
        <div className="p-3 text-[11px] text-[#6B7280]">
          Select a video or image clip on the timeline to apply an effect.
        </div>
      ) : !isVideoOrImage ? (
        <div className="p-3 text-[11px] text-[#6B7280]">
          Effects only apply to video or image clips. Select a clip on a video track.
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {/* Active effect controls */}
          {activeEffect && activeItem && (
            <div className="p-2.5 rounded-[10px] border border-[#BFD5FA] bg-[#EAF1FD]/55 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#1F2937] truncate">
                  {activeItem.label}
                </span>
                <span className="text-[10.5px] font-mono font-semibold text-[#1D5FE0] tabular-nums">
                  {strengthPct}%
                </span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[10px] text-[#6B7280]">
                  <span>Strength</span>
                  <span>{strengthPct === 0 ? 'Off (no filter)' : `${strengthPct}%`}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={strengthPct}
                  onPointerDown={onGestureStart}
                  onPointerUp={onGestureEnd}
                  onPointerCancel={onGestureEnd}
                  onBlur={onGestureEnd}
                  onChange={(e) => handleStrengthChange(Number(e.target.value))}
                  className="w-full block editor-light-slider"
                />
              </div>

              <div className="flex items-center gap-1.5 pt-0.5">
                <button
                  onClick={handleReset}
                  className="flex-1 h-8 px-2 rounded-[8px] border border-[#D8DDE6] bg-white hover:bg-[#F3F5F8] text-[#374151] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Reset strength to default"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reset
                </button>
                <button
                  onClick={handleRemove}
                  className="flex-1 h-8 px-2 rounded-[8px] border border-[#FECACA] bg-[#FEF2F2] hover:bg-red-100 text-[#B91C1C] text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                  title="Remove effect from clip"
                >
                  <Trash2 className="w-3 h-3" />
                  Remove
                </button>
              </div>
            </div>
          )}

          {/* Our own CSS gradient miniature swatches (no third-party assets) */}
          <div className="grid grid-cols-2 gap-2">
            {EFFECT_CATALOG.map((item) => {
              const selected = activeEffect?.id === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleSelectEffect(item.id)}
                  title={item.description}
                  className={`text-left rounded-[10px] border overflow-hidden transition-all cursor-pointer bg-white ${
                    selected
                      ? 'border-[#1D5FE0] ring-2 ring-[#1D5FE0]/20'
                      : 'border-[#E2E6EC] hover:border-[#BFD5FA]'
                  }`}
                >
                  <div className="relative h-12 w-full overflow-hidden">
                    <div
                      className="w-full h-full"
                      style={{
                        background:
                          'linear-gradient(135deg, #2563EB 0%, #60A5FA 32%, #F59E0B 66%, #EF4444 100%)',
                        filter: item.swatchFilter,
                      }}
                    >
                      {/* Simple geometric horizon/sun so Blur, Sharpen & B&W read immediately */}
                      <div
                        className="absolute inset-x-0 bottom-0 h-4"
                        style={{ background: 'linear-gradient(180deg, #166534 0%, #052E16 100%)' }}
                      />
                      <div
                        className="absolute top-2 left-3 w-3.5 h-3.5 rounded-full bg-white/90"
                      />
                    </div>
                    {item.swatchVignette && (
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          background:
                            'radial-gradient(ellipse at center, rgba(0,0,0,0) 35%, rgba(0,0,0,0.72) 100%)',
                        }}
                      />
                    )}
                  </div>
                  <div className="px-2 py-1.5">
                    <div
                      className={`text-[10.5px] font-semibold truncate ${
                        selected ? 'text-[#1D5FE0]' : 'text-[#1F2937]'
                      }`}
                    >
                      {item.label}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
