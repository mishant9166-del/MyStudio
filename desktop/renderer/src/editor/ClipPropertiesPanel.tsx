import React from 'react';
import {
  createDefaultBlurRegion,
  formatSpeedLabel,
  formatTimeUs,
  getClipSpeedBp,
  type BlurRegion,
  type MediaAsset,
  type TimelineClip,
} from '../../../../shared/editor/browser';
import { v4 as uuidv4 } from 'uuid';
import type { MediaUiMeta } from './types';

interface Props {
  selectedMedia: MediaAsset | null;
  selectedMediaMeta: MediaUiMeta | null;
  selectedClip: TimelineClip | null;
  onUpdateMediaSyncOffset: (mediaId: string, syncOffsetUs: number) => void;
  onUpdateClipVolumeBp?: (clipId: string, volumeBp: number) => void;
  onUpdateClipFades?: (clipId: string, fadeInUs: number, fadeOutUs: number) => void;
  onUpdateClipSpeed?: (clipId: string, speedBp: number) => void;
  onSpeedDragStart?: () => void;
  onSpeedDragChange?: (clipId: string, speedBp: number) => void;
  onSpeedDragEnd?: () => void;
  onUpdateClipBlurRegions?: (clipId: string, regions: BlurRegion[]) => void;
  onUpdateClipFraming?: (
    clipId: string,
    patch: { layout?: TimelineClip['layout']; panXBp?: number; panYBp?: number; zoomBp?: number }
  ) => void;
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
}

export const ClipPropertiesPanel: React.FC<Props> = ({
  selectedMedia,
  selectedMediaMeta,
  selectedClip,
  onUpdateMediaSyncOffset,
  onUpdateClipVolumeBp,
  onUpdateClipFades,
  onUpdateClipSpeed,
  onSpeedDragStart,
  onSpeedDragChange,
  onSpeedDragEnd,
  onUpdateClipBlurRegions,
  onUpdateClipFraming,
  onGestureStart,
  onGestureEnd,
}) => {
  const offsetMs = selectedMedia ? Math.round((selectedMedia.syncOffsetUs ?? 0) / 1000) : 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-y-auto">
      <div className="px-3 pt-2.5 pb-2 border-b border-[#EEF0F4]">
        <h2 className="text-[12px] font-semibold text-[#1F2937] tracking-tight">Clip properties</h2>
      </div>

      {!selectedMedia ? (
        <div className="p-3 text-[11px] text-[#6B7280]">
          Select a clip to see and change its settings.
        </div>
      ) : (
        <div className="p-3 space-y-3 text-[11px] text-[#1F2937]">
          <div>
            <p className="font-bold text-slate-800 dark:text-slate-100 break-words">{selectedMedia.name}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              {selectedMedia.width && selectedMedia.height
                ? `${selectedMedia.width}×${selectedMedia.height}`
                : selectedMedia.kind.toUpperCase()}
              {selectedMedia.fps ? ` · ${selectedMedia.fps.num / selectedMedia.fps.den}fps` : ''}
            </p>
            {selectedMedia.kind !== 'image' && selectedMedia.durationUs > 0 && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                Duration: {formatTimeUs(selectedMedia.durationUs)}
              </p>
            )}
          </div>

          {selectedMediaMeta && selectedMediaMeta.status !== 'ok' && (
            <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-[11px]">
              <strong>{selectedMediaMeta.status.toUpperCase()}:</strong> {selectedMediaMeta.error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Source File (Read-Only)
            </label>
            <div className="px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] text-[10.5px] font-mono text-slate-500 dark:text-slate-400 break-all">
              {selectedMedia.filePath}
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
              Sync Offset (ms)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                step={1}
                value={offsetMs}
                onChange={(e) => {
                  const parsed = Math.trunc(Number(e.target.value) || 0);
                  onUpdateMediaSyncOffset(selectedMedia.id, parsed * 1000);
                }}
                className="w-full px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] text-[12px] text-slate-800 dark:text-slate-100 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>
            <p className="text-[10px] text-slate-400 mt-1">
              Stored as exact integer microseconds ({selectedMedia.syncOffsetUs ?? 0} µs).
            </p>
          </div>

          {selectedClip && (
            <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D34] space-y-2 text-[11px]">
              <div className="flex justify-between">
                <span className="text-slate-500">In Point</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">
                  {formatTimeUs(selectedClip.sourceInUs)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Out Point</span>
                <span className="font-mono text-slate-700 dark:text-slate-200">
                  {formatTimeUs(selectedClip.sourceOutUs)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Layout</span>
                <span className="uppercase font-semibold text-slate-700 dark:text-slate-200">
                  {selectedClip.layout}
                </span>
              </div>

              {onUpdateClipSpeed && selectedMedia.kind !== 'image' && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D34] space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Speed</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                        {formatSpeedLabel(getClipSpeedBp(selectedClip))}
                      </span>
                      {getClipSpeedBp(selectedClip) !== 10000 && (
                        <button
                          type="button"
                          onClick={() => onUpdateClipSpeed(selectedClip.id, 10000)}
                          className="text-[10px] text-blue-600 hover:underline cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={2500}
                    max={40000}
                    step={100}
                    value={getClipSpeedBp(selectedClip)}
                    onPointerDown={onSpeedDragStart}
                    onPointerUp={onSpeedDragEnd}
                    onPointerCancel={onSpeedDragEnd}
                    onBlur={onSpeedDragEnd}
                    onChange={(e) => {
                      const bp = Math.trunc(Number(e.target.value));
                      if (onSpeedDragChange) onSpeedDragChange(selectedClip.id, bp);
                      else onUpdateClipSpeed(selectedClip.id, bp);
                    }}
                    className="w-full editor-light-slider"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[2500, 5000, 10000, 15000, 20000, 40000].map((bp) => (
                      <button
                        key={bp}
                        type="button"
                        onClick={() => onUpdateClipSpeed(selectedClip.id, bp)}
                        className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer border ${
                          getClipSpeedBp(selectedClip) === bp
                            ? 'bg-[#EAF1FD] border-[#1D5FE0] text-[#1D5FE0]'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {formatSpeedLabel(bp)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {onUpdateClipVolumeBp && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D34] space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Clip Volume</span>
                    <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                      {Math.round(selectedClip.volumeBp / 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={20000}
                    step={100}
                    value={selectedClip.volumeBp}
                    onChange={(e) => onUpdateClipVolumeBp(selectedClip.id, Math.trunc(Number(e.target.value)))}
                    className="w-full editor-light-slider"
                  />
                </div>
              )}

              {onUpdateClipFades && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Fade In (ms)</label>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={Math.round((selectedClip.fadeInUs ?? 0) / 1000)}
                      onChange={(e) => {
                        const ms = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                        onUpdateClipFades(selectedClip.id, ms * 1000, selectedClip.fadeOutUs ?? 0);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] text-[11px] tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">Fade Out (ms)</label>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={Math.round((selectedClip.fadeOutUs ?? 0) / 1000)}
                      onChange={(e) => {
                        const ms = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                        onUpdateClipFades(selectedClip.id, selectedClip.fadeInUs ?? 0, ms * 1000);
                      }}
                      className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-[#141518] border border-slate-200 dark:border-[#2A2D34] text-[11px] tabular-nums"
                    />
                  </div>
                </div>
              )}

              {onUpdateClipBlurRegions && selectedMedia.kind !== 'audio' && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D34] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                      Area Blur (source-tied)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const existing = selectedClip.blurRegions ?? [];
                        onUpdateClipBlurRegions(selectedClip.id, [...existing, createDefaultBlurRegion(uuidv4().slice(0, 8))]);
                      }}
                      className="text-[10px] text-[#1D5FE0] hover:underline font-medium cursor-pointer"
                    >
                      + Add Box
                    </button>
                  </div>
                  {(selectedClip.blurRegions ?? []).map((br, idx) => {
                    const patchRegion = (patch: Partial<BlurRegion>) => {
                      const next = (selectedClip.blurRegions ?? []).map((item) => {
                        if (item.id !== br.id) return item;
                        const merged = { ...item, ...patch };
                        const w = Math.max(100, Math.min(10000, merged.wBp));
                        const h = Math.max(100, Math.min(10000, merged.hBp));
                        const x = Math.max(0, Math.min(10000 - w, merged.xBp));
                        const y = Math.max(0, Math.min(10000 - h, merged.yBp));
                        return { ...merged, xBp: x, yBp: y, wBp: w, hBp: h };
                      });
                      onUpdateClipBlurRegions(selectedClip.id, next);
                    };
                    return (
                      <div key={br.id} className="p-2 rounded-[8px] border border-[#E2E6EC] bg-[#F8FAFC] space-y-1.5 text-[10px]">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#374151]">Box {idx + 1}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateClipBlurRegions(
                                selectedClip.id,
                                (selectedClip.blurRegions ?? []).filter((item) => item.id !== br.id)
                              )
                            }
                            className="text-red-600 hover:underline cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[#6B7280]">X ({Math.round(br.xBp / 100)}%)</span>
                            <input type="range" min={0} max={10000 - br.wBp} step={100} value={br.xBp} onChange={(e) => patchRegion({ xBp: Math.trunc(Number(e.target.value)) })} className="w-full editor-light-slider" />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[#6B7280]">Y ({Math.round(br.yBp / 100)}%)</span>
                            <input type="range" min={0} max={10000 - br.hBp} step={100} value={br.yBp} onChange={(e) => patchRegion({ yBp: Math.trunc(Number(e.target.value)) })} className="w-full editor-light-slider" />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[#6B7280]">W ({Math.round(br.wBp / 100)}%)</span>
                            <input type="range" min={100} max={10000 - br.xBp} step={100} value={br.wBp} onChange={(e) => patchRegion({ wBp: Math.trunc(Number(e.target.value)) })} className="w-full editor-light-slider" />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[#6B7280]">H ({Math.round(br.hBp / 100)}%)</span>
                            <input type="range" min={100} max={10000 - br.yBp} step={100} value={br.hBp} onChange={(e) => patchRegion({ hBp: Math.trunc(Number(e.target.value)) })} className="w-full editor-light-slider" />
                          </label>
                        </div>
                        <label className="block space-y-0.5">
                          <span className="text-[#6B7280]">Strength ({Math.round(br.strengthBp / 100)}%)</span>
                          <input type="range" min={1000} max={10000} step={500} value={br.strengthBp} onChange={(e) => patchRegion({ strengthBp: Math.trunc(Number(e.target.value)) })} className="w-full editor-light-slider" />
                        </label>
                      </div>
                    );
                  })}
                </div>
              )}

              {onUpdateClipFraming && selectedMedia.kind !== 'audio' && (
                <div className="pt-2 border-t border-slate-100 dark:border-[#2A2D34] space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300">
                      Framing
                    </span>
                    <button
                      onClick={() =>
                        onUpdateClipFraming(selectedClip.id, {
                          panXBp: 0,
                          panYBp: 0,
                          zoomBp: 10000,
                        })
                      }
                      className="text-[10px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1">
                    {(['fit', 'fill', 'crop'] as const).map((mode) => (
                      <button
                        key={mode}
                        onClick={() => onUpdateClipFraming(selectedClip.id, { layout: mode })}
                        className={`py-1 rounded text-[10.5px] font-semibold capitalize cursor-pointer border ${
                          selectedClip.layout === mode
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-slate-50 dark:bg-[#141518] border-slate-200 dark:border-[#2A2D34] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Zoom</span>
                      <span className="tabular-nums">{Math.round((selectedClip.zoomBp ?? 10000) / 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={10000}
                      max={30000}
                      step={500}
                      value={selectedClip.zoomBp ?? 10000}
                      onPointerDown={onGestureStart}
                      onPointerUp={onGestureEnd}
                      onPointerCancel={onGestureEnd}
                      onBlur={onGestureEnd}
                      onChange={(e) =>
                        onUpdateClipFraming(selectedClip.id, { zoomBp: Math.trunc(Number(e.target.value)) })
                      }
                      className="w-full editor-light-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Pan X</span>
                      <span className="tabular-nums">{Math.round((selectedClip.panXBp ?? 0) / 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-5000}
                      max={5000}
                      step={100}
                      value={selectedClip.panXBp ?? 0}
                      onPointerDown={onGestureStart}
                      onPointerUp={onGestureEnd}
                      onPointerCancel={onGestureEnd}
                      onBlur={onGestureEnd}
                      onChange={(e) =>
                        onUpdateClipFraming(selectedClip.id, { panXBp: Math.trunc(Number(e.target.value)) })
                      }
                      className="w-full editor-light-slider"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <span>Pan Y</span>
                      <span className="tabular-nums">{Math.round((selectedClip.panYBp ?? 0) / 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={-5000}
                      max={5000}
                      step={100}
                      value={selectedClip.panYBp ?? 0}
                      onPointerDown={onGestureStart}
                      onPointerUp={onGestureEnd}
                      onPointerCancel={onGestureEnd}
                      onBlur={onGestureEnd}
                      onChange={(e) =>
                        onUpdateClipFraming(selectedClip.id, { panYBp: Math.trunc(Number(e.target.value)) })
                      }
                      className="w-full editor-light-slider"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
