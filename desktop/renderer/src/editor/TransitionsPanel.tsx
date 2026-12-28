import React, { useMemo, useState } from 'react';
import { AlertTriangle, Sparkles } from 'lucide-react';
import {
  discoverAdjacentVideoCuts,
  formatTimeUs,
  type EditorProject,
  type TimelineTransition,
  type TransitionType,
} from '../../../../shared/editor/browser';

interface Props {
  project: EditorProject;
  onSetTransition: (transition: TimelineTransition) => void;
  onRemoveTransition: (transitionId: string) => void;
  onApplyToAll: (type: TransitionType, durationUs: number, includeRemovedFootageCuts: boolean) => void;
  onSeek: (timeUs: number) => void;
}

const TRANSITION_LABELS: Array<{ value: TransitionType; label: string }> = [
  { value: 'cross-dissolve', label: 'Cross Dissolve' },
  { value: 'fade-black', label: 'Fade to Black' },
  { value: 'fade-white', label: 'Fade to White' },
  { value: 'slide-left', label: 'Slide Left' },
  { value: 'slide-right', label: 'Slide Right' },
  { value: 'slide-up', label: 'Slide Up' },
  { value: 'slide-down', label: 'Slide Down' },
  { value: 'wipe-left', label: 'Wipe Left' },
  { value: 'wipe-right', label: 'Wipe Right' },
  { value: 'wipe-up', label: 'Wipe Up' },
  { value: 'wipe-down', label: 'Wipe Down' },
  { value: 'circle-open', label: 'Circle Open' },
  { value: 'zoom-in', label: 'Zoom In' },
];

export const TransitionsPanel: React.FC<Props> = ({
  project,
  onSetTransition,
  onRemoveTransition,
  onApplyToAll,
  onSeek,
}) => {
  const [defaultType, setDefaultType] = useState<TransitionType>('cross-dissolve');
  const [defaultDurMs, setDefaultDurMs] = useState(500);
  const [includeRemoved, setIncludeRemoved] = useState(false);

  const cuts = useMemo(() => discoverAdjacentVideoCuts(project, 'track-v1'), [project]);
  const removedCount = cuts.filter((c) => c.isRemovedFootageCut).length;

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden text-[11.5px]">
      <div className="p-3 border-b border-slate-100 dark:border-[#2A2D34] space-y-2 shrink-0">
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Type</label>
            <select
              value={defaultType}
              onChange={(e) => setDefaultType(e.target.value as TransitionType)}
              className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] text-[10.5px]"
            >
              {TRANSITION_LABELS.map((t) => (
                <option key={t.value} value={t.value}>{t.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Duration (ms)</label>
            <input
              type="number"
              min={150}
              max={2000}
              step={50}
              value={defaultDurMs}
              onChange={(e) =>
                setDefaultDurMs(Math.max(150, Math.min(2000, Math.round(Number(e.target.value) || 500))))
              }
              className="w-full px-2 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] tabular-nums"
            />
          </div>
        </div>

        {removedCount > 0 && (
          <label className="flex items-start gap-1.5 text-[10px] text-amber-700 dark:text-amber-300 cursor-pointer">
            <input
              type="checkbox"
              checked={includeRemoved}
              onChange={(e) => setIncludeRemoved(e.target.checked)}
              className="mt-0.5 accent-amber-600"
            />
            <span>Include {removedCount} silence/word cut(s) (edge frames held, no removed footage shown)</span>
          </label>
        )}

        <button
          onClick={() => onApplyToAll(defaultType, defaultDurMs * 1000, includeRemoved)}
          disabled={cuts.length === 0}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-semibold cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Apply to All Cuts ({includeRemoved ? cuts.length : cuts.length - removedCount})
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
        {cuts.length === 0 ? (
          <p className="text-[11px] text-slate-400 leading-relaxed">
            No adjacent cuts on V1 yet. Split a clip or place two video clips back-to-back to add Cross Dissolve or Slide transitions.
          </p>
        ) : (
          cuts.map((cut, idx) => {
            const activeType = cut.transition?.type ?? 'none';
            return (
              <div
                key={`${cut.fromClipId}-${cut.toClipId}`}
                className="p-2 rounded-md bg-slate-50 dark:bg-[#22252B] border border-slate-200 dark:border-[#32363F] space-y-1.5 text-[10.5px]"
              >
                <div className="flex items-center justify-between">
                  <button
                    onClick={() => onSeek(cut.cutTimeUs)}
                    className="font-semibold text-slate-700 dark:text-slate-200 hover:text-blue-600 cursor-pointer"
                  >
                    Cut #{idx + 1} · {formatTimeUs(cut.cutTimeUs).slice(0, 8)}
                  </button>
                  {cut.transition && (
                    <span className="text-[9.5px] text-blue-600 font-semibold tabular-nums">
                      {Math.round(cut.transition.durationUs / 1000)}ms
                    </span>
                  )}
                </div>

                {cut.isRemovedFootageCut && (
                  <div className="flex items-start gap-1 text-[9.5px] text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                    <span>Silence/word cut — holds edge frame so removed footage stays hidden.</span>
                  </div>
                )}

                <select
                  value={activeType}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'none') {
                      if (cut.transition) onRemoveTransition(cut.transition.id);
                    } else {
                      const clamped = Math.min(defaultDurMs * 1000, cut.maxDurationUs);
                      if (clamped >= 100_000) {
                        onSetTransition({
                          id: cut.transition?.id ?? `tr-${cut.fromClipId}-${cut.toClipId}`,
                          trackId: cut.trackId,
                          fromClipId: cut.fromClipId,
                          toClipId: cut.toClipId,
                          type: val as TransitionType,
                          durationUs: clamped,
                        });
                      }
                    }
                  }}
                  className="w-full px-1.5 py-1 rounded border border-slate-200 dark:border-[#32363F] bg-white dark:bg-[#141518] text-[10.5px]"
                >
                  <option value="none">None (Hard Cut)</option>
                  {TRANSITION_LABELS.map((t) => (
                    <option key={t.value} value={t.value}>{t.label}</option>
                  ))}
                </select>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
