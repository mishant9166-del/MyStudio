import React, { useMemo, useState } from 'react';
import { Film, Image as ImageIcon, Music, Plus, Search, AlertTriangle, Trash2 } from 'lucide-react';
import { formatTimeUs, type MediaAsset, type MediaKind } from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';

interface Props {
  media: MediaAsset[];
  mediaMeta: Record<string, MediaUiMeta>;
  selectedMediaId: string | null;
  importing: boolean;
  importProgress?: { index: number; total: number; fileName: string } | null;
  onCancelImport?: () => void;
  onSelectMedia: (mediaId: string) => void;
  onImport: () => void;
  onAddToTimeline: (mediaId: string) => void;
  onRequestRemoveMedia?: (mediaId: string) => void;
}

type FilterKey = 'all' | MediaKind;

const MiniWaveform: React.FC<{ peaks: number[] }> = ({ peaks }) => {
  const bars = peaks.slice(0, 32);
  return (
    <div className="flex items-center justify-center gap-[2px] h-10 px-2 w-full">
      {bars.map((peak, idx) => (
        <div
          key={idx}
          className="w-[3px] rounded-full bg-[#1D5FE0]/75"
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
  importProgress = null,
  onCancelImport,
  onSelectMedia,
  onImport,
  onAddToTimeline,
  onRequestRemoveMedia,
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
      className={`px-2 py-1 text-[11.5px] transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
        filter === key
          ? 'border-[var(--ed-accent)] text-[var(--ed-text)] font-semibold'
          : 'border-transparent text-[var(--ed-text-muted)] hover:text-[var(--ed-text)]'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-[var(--ed-bg-panel)] text-[var(--ed-text)]">
      <div className="p-3 pb-2 space-y-2.5 shrink-0 border-b border-[var(--ed-border)]">
        <button
          onClick={onImport}
          disabled={importing}
          className="w-full h-9 inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-[var(--ed-accent)] bg-transparent hover:bg-[var(--ed-accent-soft)] disabled:opacity-50 text-[var(--ed-accent-text)] text-[12px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          title="Import video, audio, or image files"
        >
          <Plus className="w-3.5 h-3.5" />
          {importing ? 'Importing...' : 'Import media'}
        </button>

        {importing && importProgress && importProgress.total > 0 && (
          <div className="p-2 rounded-[8px] bg-[#EAF1FD] border border-[#BFD5FA] space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px] text-[#1D4ED8]">
              <span className="truncate font-medium">
                {importProgress.index}/{importProgress.total} · {importProgress.fileName || 'finishing...'}
              </span>
              {onCancelImport && (
                <button
                  onClick={onCancelImport}
                  className="px-1.5 py-0.5 rounded bg-white border border-[#93C5FD] text-[#1D4ED8] text-[9.5px] font-semibold cursor-pointer shrink-0 hover:bg-[#F3F5F8]"
                >
                  Cancel
                </button>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-white overflow-hidden">
              <div
                className="h-full bg-[#1D5FE0] transition-all duration-150"
                style={{ width: `${Math.min(100, Math.round((importProgress.index / importProgress.total) * 100))}%` }}
              />
            </div>
          </div>
        )}

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#8A93A2] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search media..."
            className="w-full h-8 pl-8 pr-2.5 rounded-[8px] border border-[#D8DDE6] bg-white text-[11.5px] text-[#1F2937] placeholder:text-[#8A93A2] focus:outline-none focus:ring-2 focus:ring-[#1D5FE0]/25"
          />
        </div>

        <div className="flex items-center gap-1 flex-wrap">
          {filterBtn('all', 'All')}
          {filterBtn('video', 'Video')}
          {filterBtn('audio', 'Audio')}
          {filterBtn('image', 'Images')}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-3">
        {filtered.length === 0 ? (
          <div className="border border-dashed border-[#D8DDE6] rounded-[10px] p-4 text-center mt-1 bg-[#F8FAFC]">
            <p className="text-[11.5px] font-semibold text-[#374151]">
              {media.length === 0 ? 'No media imported yet' : 'No matching media'}
            </p>
            <p className="text-[10.5px] text-[#6B7280] mt-1">
              {media.length === 0
                ? 'Click Import media to add videos, audio, or images (read-only).'
                : 'Try a different search or filter.'}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filtered.map((item) => {
              const meta = mediaMeta[item.id];
              const isSelected = selectedMediaId === item.id;
              const isBroken = meta && meta.status !== 'ok';
              const placeholderBg =
                item.kind === 'audio'
                  ? 'bg-[#D9F0E3]'
                  : item.kind === 'image'
                  ? 'bg-[#ECE2FA]'
                  : 'bg-[#DCE8FC]';
              return (
                <div
                  key={item.id}
                  onClick={() => onSelectMedia(item.id)}
                  className={`group rounded-[10px] border overflow-hidden cursor-pointer transition-all bg-white ${
                    isSelected
                      ? 'border-[#1D5FE0] ring-2 ring-[#1D5FE0]/20'
                      : 'border-[#E2E6EC] hover:border-[#BFD5FA]'
                  }`}
                >
                  <div className={`relative aspect-video ${placeholderBg} flex items-center justify-center overflow-hidden`}>
                    {meta?.thumbnailDataUrl ? (
                      <img src={meta.thumbnailDataUrl} alt={item.name} className="w-full h-full object-cover" />
                    ) : item.kind === 'audio' && meta?.waveformPeaks?.length ? (
                      <MiniWaveform peaks={meta.waveformPeaks} />
                    ) : item.kind === 'video' ? (
                      <Film className="w-4 h-4 text-[#1D5FE0]/65" />
                    ) : item.kind === 'audio' ? (
                      <Music className="w-4 h-4 text-[#15803D]/70" />
                    ) : (
                      <ImageIcon className="w-4 h-4 text-[#6D28D9]/70" />
                    )}

                    {item.kind !== 'image' && item.durationUs > 0 && (
                      <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded bg-black/65 text-white text-[9px] font-semibold tabular-nums">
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
                        className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-[#1D5FE0] hover:bg-[#174FC0] text-white text-[9px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        title="Add clip to timeline"
                      >
                        + Add
                      </button>
                    )}
                  </div>
                  <div className="px-2 py-1 flex items-center justify-between gap-1">
                    <p className="text-[10.5px] font-medium text-[#1F2937] truncate" title={item.name}>
                      {item.name}
                    </p>
                    {onRequestRemoveMedia && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onRequestRemoveMedia(item.id);
                        }}
                        title="Remove from project library"
                        className="p-0.5 rounded text-[#8A93A2] hover:text-[#B91C1C] hover:bg-[#FEF2F2] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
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
