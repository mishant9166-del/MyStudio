import React, { useMemo, useState } from 'react';
import { Film, Image as ImageIcon, Music, Plus, Search, AlertTriangle, Trash2, X } from 'lucide-react';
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
  onRelinkMedia?: (mediaId: string) => void;
  onRelinkFolder?: () => void;
}

type FilterKey = 'all' | MediaKind;

const MiniWaveform: React.FC<{ peaks: number[] }> = ({ peaks }) => {
  const bars = peaks.slice(0, 32);
  return (
    <div className="flex items-center justify-center gap-[2px] h-10 px-2 w-full">
      {bars.map((peak, idx) => (
        <div
          key={idx}
          className="w-[3px] rounded-full bg-[var(--ed-accent)]/75"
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
  onRelinkMedia,
  onRelinkFolder,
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

  const missingCount = useMemo(
    () => media.filter((m) => mediaMeta[m.id] && mediaMeta[m.id].status !== 'ok').length,
    [media, mediaMeta]
  );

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
        {/* Unified Search + Import command bar */}
        <div className="flex items-center h-8 rounded-[4px] border border-[var(--ed-border)] bg-[var(--ed-bg-subtle)] overflow-hidden transition-colors focus-within:border-[var(--ed-accent)] focus-within:ring-1 focus-within:ring-[var(--ed-accent)]/25">
          <div className="relative flex-1 min-w-0 flex items-center h-full">
            <Search className="w-3.5 h-3.5 text-[var(--ed-text-muted)] ml-2.5 shrink-0 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search media..."
              className="w-full h-full px-2 !border-0 !bg-transparent !shadow-none !outline-none focus:!outline-none text-[11.5px] text-[var(--ed-text)] placeholder:text-[var(--ed-text-muted)] min-w-0"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                title="Clear search"
                aria-label="Clear search"
                className="p-1 mr-1 text-[var(--ed-text-muted)] hover:text-[var(--ed-text)] cursor-pointer shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <span className="w-px h-4 bg-[var(--ed-border)] shrink-0" aria-hidden="true" />
          <button
            type="button"
            onClick={onImport}
            disabled={importing}
            title="Import video, audio, or image files"
            className="h-full px-2.5 shrink-0 inline-flex items-center gap-1 bg-[var(--ed-accent-soft)] hover:bg-[var(--ed-accent)] text-[var(--ed-accent-text)] hover:text-white disabled:opacity-50 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>{importing ? 'Importing…' : 'Import'}</span>
          </button>
        </div>

        {importing && importProgress && importProgress.total > 0 && (
          <div className="p-2 rounded-[4px] bg-[var(--ed-accent-soft)] border border-[var(--ed-border)] space-y-1">
            <div className="flex items-center justify-between gap-2 text-[10px] text-[var(--ed-accent-text)]">
              <span className="truncate font-medium">
                {importProgress.index}/{importProgress.total} · {importProgress.fileName || 'finishing...'}
              </span>
              {onCancelImport && (
                <button
                  onClick={onCancelImport}
                  className="ed-btn !h-6 !px-1.5 !text-[9.5px] shrink-0"
                >
                  Cancel
                </button>
              )}
            </div>
            <div className="h-1.5 rounded-full bg-[var(--ed-bg-panel)] overflow-hidden">
              <div
                className="h-full bg-[var(--ed-accent)] transition-all duration-150"
                style={{ width: `${Math.min(100, Math.round((importProgress.index / importProgress.total) * 100))}%` }}
              />
            </div>
          </div>
        )}

        {missingCount > 0 && onRelinkFolder && (
          <div className="p-2 rounded-[4px] bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-center justify-between gap-2 text-[10.5px] text-red-700 dark:text-red-300">
            <span className="truncate font-medium">
              {missingCount} missing {missingCount === 1 ? 'file' : 'files'}
            </span>
            <button
              type="button"
              onClick={onRelinkFolder}
              className="ed-btn !h-6 !px-2 !text-[10px] shrink-0"
            >
              Relink folder…
            </button>
          </div>
        )}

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
                  className={`group rounded-[4px] border overflow-hidden cursor-pointer transition-all bg-[var(--ed-bg-panel)] ${
                    isSelected
                      ? 'border-[var(--ed-accent)] ring-1 ring-[var(--ed-accent)]/30'
                      : 'border-[var(--ed-border)] hover:border-[var(--ed-accent)]/60'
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
                      <>
                        <span
                          title={meta.error || meta.status}
                          className="absolute bottom-1 left-1 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[9px] font-bold uppercase"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {meta.status}
                        </span>
                        {onRelinkMedia && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onRelinkMedia(item.id);
                            }}
                            className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-[4px] bg-[var(--ed-bg-panel)] border border-[var(--ed-border)] hover:border-[var(--ed-accent)] text-[var(--ed-text)] text-[9px] font-semibold cursor-pointer shadow-sm"
                            title="Relink this missing file"
                          >
                            Relink
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onAddToTimeline(item.id);
                        }}
                        className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-[4px] bg-[var(--ed-accent)] hover:bg-[var(--ed-accent-hover)] text-white text-[9px] font-semibold opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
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
