import React from 'react';
import { formatTimeUs, type MediaAsset, type TimelineClip } from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';

interface Props {
  selectedMedia: MediaAsset | null;
  selectedMediaMeta: MediaUiMeta | null;
  selectedClip: TimelineClip | null;
  onUpdateMediaSyncOffset: (mediaId: string, syncOffsetUs: number) => void;
}

export const ClipPropertiesPanel: React.FC<Props> = ({
  selectedMedia,
  selectedMediaMeta,
  selectedClip,
  onUpdateMediaSyncOffset,
}) => {
  const offsetMs = selectedMedia ? Math.round((selectedMedia.syncOffsetUs ?? 0) / 1000) : 0;

  return (
    <div className="w-[260px] shrink-0 bg-white dark:bg-[#1B1D21] border-l border-slate-200 dark:border-[#2A2D34] flex flex-col min-h-0 overflow-y-auto">
      <div className="px-4 pt-3.5 pb-2 border-b border-slate-100 dark:border-[#2A2D34]">
        <h2 className="text-[13.5px] font-bold text-slate-800 dark:text-slate-100">Clip Properties</h2>
      </div>

      {!selectedMedia ? (
        <div className="p-4 text-[12px] text-slate-400">
          Select a media item or timeline clip to inspect its metadata.
        </div>
      ) : (
        <div className="p-4 space-y-4 text-[12px]">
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
            </div>
          )}
        </div>
      )}
    </div>
  );
};
