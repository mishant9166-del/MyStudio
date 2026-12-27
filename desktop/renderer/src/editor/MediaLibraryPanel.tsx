import React, { useMemo, useState } from 'react';
import { Film, Image as ImageIcon, Music, Plus, Search, AlertTriangle } from 'lucide-react';
import { formatTimeUs, type MediaAsset, type MediaKind } from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';

interface Props {
  media: MediaAsset[];
  mediaMeta: Record<string, MediaUiMeta>;
  selectedMediaId: string | null;
  importing: boolean;
  onSelectMedia: (mediaId: string) => void;
  onImport: () => void;
  onAddToTimeline: (mediaId: string) => void;
}

type FilterKey = 'all' | MediaKind;

const MiniWaveform: React.FC<{ peaks: number[] }> = ({ peaks }) => {
  const bars = peaks.slice(0, 32);
  return (
    <div className="flex items-center justify-center gap-[2px] h-10 px-2 w-full">
      {bars.map((peak, idx) => (
        <div
          key={idx}
          className="w-[3px] rounded-full bg-blue-500/80 dark:bg-[#00C4CC]/80"
          style={{ height: `${Math.max(12, Math.min(100, peak))}%` }}
        />
      ))}
    </div>
  );
};

export const MediaLibraryPanel: React.FC<Props> = ({
  media,
  mediaMeta,
  selectedMediaId,
  importing,
  onSelectMedia,
  onImport,
  onAddToTimeline,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return media.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [media, filter, search]);

  const filterBtn = (key: FilterKey, label: string) => (
    <button
      key={key}
      onClick={() => setFilter(key)}
      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors cursor-pointer ${
        filter === key
          ? 'bg-blue-600 text-white dark:bg-[#00C4CC] dark:text-[#111315]'
          : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-[#252830] dark:text-slate-300 dark:hover:bg-[#2F333B]'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="w-[290px] shrink-0 bg-white dark:bg-[#1B1D21] border-r border-slate-200 dark:border-[#2A2D34] flex flex-col min-h-0">
      <div className="flex items-center justify-between px-3.5 pt-3 pb-2">
        <h2 className="text-[13.5px] font-bold text-slate-800 dark:text-slate-100">Project Library</h2>
        <button
          onClick={onImport}
          disabled={importing}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-[11px] font-semibold transition-colors cursor-pointer"
          title="Import video, audio, or image files"
        >
          <Plus className="w-3.5 h-3.5" />
          {importing ? 'Importing...' : 'Import'}
        </button>
      </div>

      <div className="px-3.5 pb-2">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search media..."
            className="w-full pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-slate-50 dark:bg-[#141518] text-[12px] text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      </div>

      <div className="flex items-center gap-1.5 px-3.5 pb-2.5 flex-wrap">
        {filterBtn('all', 'All')}
        {filterBtn('video', 'Video')}
        {filterBtn('audio', 'Audio')}
        {filterBtn('image', 'Images')}
      </div>

      <div className="flex-1 overflow-y-auto px-3.5 pb-3.5">
        {filtered.length === 0 ? (
          <div className="border border-dashed border-slate-300 dark:border-[#2F333B] rounded-xl p-5 text-center mt-2">
            <p className="text-[12px] font-semibold text-slate-600 dark:text-slate-300">
              {media.length === 0 ? 'No media imported yet' : 'No matching media'}
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              {media.length === 0
                ? 'Click Import to add videos, audio, or images (read-only).'
                : 'Try a different search or filter.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {filtered.map((item) => {
              const meta = mediaMeta[item.id];
              const isSelected = selectedMediaId === item.id;
              const isBroken = meta && meta.status !== 'ok';
              return (
                <div
                  key={item.id}
                  onClick={() => onSelectMedia(item.id)}
                  className={`group rounded-lg border overflow-hidden cursor-pointer transition-all ${
                    isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500/20 dark:border-[#00C4CC]'
                      : 'border-slate-200 dark:border-[#2A2D34] hover:border-slate-300 dark:hover:border-[#3A3F48]'
                  } bg-slate-50 dark:bg-[#141518]`}
                >
                  <div className="relative aspect-video bg-slate-200 dark:bg-[#23262B] flex items-center justify-center overflow-hidden">
                    {meta?.thumbnailDataUrl ? (
                      <img src={meta.thumbnailDataUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : item.kind === 'audio' && meta?.waveformPeaks?.length ? (
                      <MiniWaveform peaks={meta.waveformPeaks} />
                    ) : item.kind === 'video' ? (
                      <Film className="w-5 h-5 text-slate-400" />
                    ) : item.kind === 'audio' ? (
                      <Music className="w-5 h-5 text-slate-400" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-slate-400" />
                    )}

                    {item.kind !== 'image' && item.durationUs > 0 && (
                      <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-slate-900/75 text-white text-[9.5px] font-semibold tabular-nums">
                        {formatTimeUs(item.durationUs).replace(/\.\d+$/, '')}
                      </span>
                    )}

                    {isBroken ? (
                      <span
                        title={meta.error || meta.status}
                        className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-bold uppercase"
                      >
                        <AlertTriangle className="w-2.5 h-2.5" />
                        {meta.status}
                      </span>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToTimeline(item.id);
                        }}
                        className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-blue-600 hover:bg-blue-700 text-white text-[9.5px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        title="Add clip to timeline"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                  <div className="px-2 py-1.5">
                    <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate" title={item.name}>
                      {item.name}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
