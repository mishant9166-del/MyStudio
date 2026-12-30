import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderOpen,
  Music,
  Play,
  Plus,
  Search,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { formatTimeUs, type MediaAsset } from '../../../../shared/editor/browser';
import type { MediaUiMeta } from './types';

export type AudioPanelTab = 'library' | 'voiceover' | 'folders';

const MUSIC_FOLDER_KEY = 'mystudio.editor.audioFolders.music';
const SFX_FOLDER_KEY = 'mystudio.editor.audioFolders.sfx';

interface ScannedAudioItem {
  filePath: string;
  name: string;
  sizeBytes: number;
}

interface Props {
  media: MediaAsset[];
  mediaMeta: Record<string, MediaUiMeta>;
  importing: boolean;
  isRecordingVoice: boolean;
  onImport: () => void;
  onAddToTimeline: (mediaId: string, preferredRole?: 'music' | 'voice') => void;
  onImportAndAddPath: (filePath: string, role: 'music' | 'voice') => Promise<void>;
  onError: (msg: string) => void;
  voiceoverSlot: React.ReactNode;
}

function toMediaUrl(filePath: string): string {
  return `mystudio-media://local?path=${encodeURIComponent(filePath)}`;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const MiniAudioBars: React.FC<{ peaks?: number[] }> = ({ peaks }) => {
  const bars = peaks && peaks.length > 0 ? peaks.slice(0, 28) : [0.25, 0.55, 0.4, 0.75, 0.35, 0.6, 0.45, 0.8, 0.3, 0.5, 0.4, 0.65, 0.3, 0.45];
  const max = Math.max(0.05, ...bars);
  return (
    <div className="flex items-center gap-[1.5px] h-3.5 overflow-hidden" aria-hidden="true">
      {bars.map((v, i) => (
        <span
          key={i}
          className="w-[2px] rounded-full bg-[var(--ed-accent)]/55"
          style={{ height: `${Math.max(18, Math.round((v / max) * 100))}%` }}
        />
      ))}
    </div>
  );
};

export const AudioLibraryPanel: React.FC<Props> = ({
  media,
  mediaMeta,
  importing,
  isRecordingVoice,
  onImport,
  onAddToTimeline,
  onImportAndAddPath,
  onError,
  voiceoverSlot,
}) => {
  const [tab, setTab] = useState<AudioPanelTab>('library');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'music' | 'voice'>('all');
  const [playingPath, setPlayingPath] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [musicFolder, setMusicFolder] = useState<string>(() => {
    try { return localStorage.getItem(MUSIC_FOLDER_KEY) || ''; } catch { return ''; }
  });
  const [sfxFolder, setSfxFolder] = useState<string>(() => {
    try { return localStorage.getItem(SFX_FOLDER_KEY) || ''; } catch { return ''; }
  });
  const [musicItems, setMusicItems] = useState<ScannedAudioItem[]>([]);
  const [sfxItems, setSfxItems] = useState<ScannedAudioItem[]>([]);
  const [musicOpen, setMusicOpen] = useState(true);
  const [sfxOpen, setSfxOpen] = useState(true);
  const [addingPath, setAddingPath] = useState<string | null>(null);

  // Stop preview when unmounting
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  // Switch to Voiceover tab automatically if recording starts
  useEffect(() => {
    if (isRecordingVoice) setTab('voiceover');
  }, [isRecordingVoice]);

  const stopPreview = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
    setPlayingPath(null);
  };

  const togglePreview = (filePath: string) => {
    if (playingPath === filePath) {
      stopPreview();
      return;
    }
    stopPreview();
    const audio = new Audio(toMediaUrl(filePath));
    audio.volume = 0.85;
    audio.onended = () => setPlayingPath(null);
    audio.onerror = () => {
      setPlayingPath(null);
      onError('Could not preview this audio file.');
    };
    audioRef.current = audio;
    setPlayingPath(filePath);
    audio.play().catch((err) => {
      setPlayingPath(null);
      onError(`Audio preview failed: ${err instanceof Error ? err.message : String(err)}`);
    });
  };

  const scanFolder = async (folderPath: string, kind: 'music' | 'sfx') => {
    if (!folderPath || !window.electronAPI?.editorAudioScanFolder) {
      if (kind === 'music') setMusicItems([]);
      else setSfxItems([]);
      return;
    }
    const res = await window.electronAPI.editorAudioScanFolder(folderPath);
    if (!res.ok) {
      onError(res.error || `Could not read ${kind} folder.`);
      if (kind === 'music') setMusicItems([]);
      else setSfxItems([]);
      return;
    }
    if (kind === 'music') setMusicItems(res.items || []);
    else setSfxItems(res.items || []);
  };

  useEffect(() => {
    if (musicFolder) scanFolder(musicFolder, 'music');
  }, [musicFolder]);

  useEffect(() => {
    if (sfxFolder) scanFolder(sfxFolder, 'sfx');
  }, [sfxFolder]);

  const chooseFolder = async (kind: 'music' | 'sfx') => {
    if (!window.electronAPI?.editorAudioPickFolder) return;
    const res = await window.electronAPI.editorAudioPickFolder(
      kind === 'music' ? 'Choose Your Music Folder' : 'Choose Your Sound Effects Folder'
    );
    if (res.canceled || !res.folderPath) return;
    try {
      localStorage.setItem(kind === 'music' ? MUSIC_FOLDER_KEY : SFX_FOLDER_KEY, res.folderPath);
    } catch {}
    if (kind === 'music') {
      setMusicFolder(res.folderPath);
      setMusicOpen(true);
    } else {
      setSfxFolder(res.folderPath);
      setSfxOpen(true);
    }
  };

  const clearFolder = (kind: 'music' | 'sfx') => {
    try {
      localStorage.removeItem(kind === 'music' ? MUSIC_FOLDER_KEY : SFX_FOLDER_KEY);
    } catch {}
    if (kind === 'music') {
      setMusicFolder('');
      setMusicItems([]);
    } else {
      setSfxFolder('');
      setSfxItems([]);
    }
  };

  const audioAssets = useMemo(() => {
    const q = search.trim().toLowerCase();
    return media.filter((m) => {
      if (m.kind !== 'audio') return false;
      const isVoice = m.name.toLowerCase().includes('voiceover');
      if (roleFilter === 'voice' && !isVoice) return false;
      if (roleFilter === 'music' && isVoice) return false;
      if (q && !m.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [media, search, roleFilter]);

  const renderFolderSection = (
    kind: 'music' | 'sfx',
    title: string,
    folderPath: string,
    items: ScannedAudioItem[],
    open: boolean,
    toggleOpen: () => void,
    targetRole: 'music' | 'voice'
  ) => (
    <div className="rounded-[4px] border border-[var(--ed-border)] overflow-hidden bg-[var(--ed-bg-panel)]">
      <div className="flex items-center justify-between gap-1.5 px-2.5 py-2 bg-[var(--ed-bg-subtle)] border-b border-[var(--ed-border)]">
        <button
          type="button"
          onClick={toggleOpen}
          className="flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--ed-text)] cursor-pointer min-w-0"
        >
          {open ? <ChevronDown className="w-3.5 h-3.5 shrink-0" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
          {kind === 'music' ? (
            <Music className="w-3.5 h-3.5 text-[var(--ed-accent-text)] shrink-0" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[var(--ed-accent-text)] shrink-0" />
          )}
          <span className="truncate">{title}</span>
          {folderPath && (
            <span className="text-[10px] font-normal text-[var(--ed-text-muted)] tabular-nums">
              ({items.length})
            </span>
          )}
        </button>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => chooseFolder(kind)}
            className="ed-btn !h-6 !px-1.5 !text-[10px] gap-1"
            title={`Choose local ${title.toLowerCase()} folder`}
          >
            <FolderOpen className="w-3 h-3" />
            {folderPath ? 'Change' : 'Choose'}
          </button>
          {folderPath && (
            <button
              type="button"
              onClick={() => clearFolder(kind)}
              className="ed-btn !h-6 !px-1.5 !text-[10px]"
              title="Unlink folder (files on disk are never deleted)"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="p-2 space-y-1">
          {!folderPath ? (
            <p className="text-[10.5px] text-[var(--ed-text-muted)] px-1 py-1.5 leading-relaxed">
              Point to a local folder of {kind === 'music' ? 'music tracks' : 'sound effects'} you own to preview and drop them onto the timeline.
            </p>
          ) : items.length === 0 ? (
            <p className="text-[10.5px] text-[var(--ed-text-muted)] px-1 py-1.5">
              No supported audio files found in this folder.
            </p>
          ) : (
            items.map((item) => {
              const isPlaying = playingPath === item.filePath;
              const isAdding = addingPath === item.filePath;
              return (
                <div
                  key={item.filePath}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-[4px] border border-[var(--ed-border)] bg-[var(--ed-bg-subtle)] hover:border-[var(--ed-accent)]/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => togglePreview(item.filePath)}
                    title={isPlaying ? 'Stop preview' : 'Preview audio'}
                    className={`w-6 h-6 rounded-[4px] border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'bg-[var(--ed-accent)] border-[var(--ed-accent)] text-white'
                        : 'bg-[var(--ed-bg-panel)] border-[var(--ed-border)] text-[var(--ed-text)] hover:border-[var(--ed-accent)]'
                    }`}
                  >
                    {isPlaying ? <Square className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 ml-0.5" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-medium text-[var(--ed-text)] truncate" title={item.name}>
                      {item.name}
                    </div>
                    <div className="text-[9.5px] text-[var(--ed-text-muted)] tabular-nums">
                      {formatFileSize(item.sizeBytes)}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={isAdding}
                    onClick={async () => {
                      setAddingPath(item.filePath);
                      try {
                        await onImportAndAddPath(item.filePath, targetRole);
                      } finally {
                        setAddingPath(null);
                      }
                    }}
                    className="ed-btn !h-6 !px-2 !text-[10px] shrink-0"
                    title={`Add to ${targetRole === 'music' ? 'Music' : 'Audio'} track`}
                  >
                    {isAdding ? '…' : '+ Add'}
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="flex flex-col flex-1 min-h-0 overflow-hidden bg-[var(--ed-bg-panel)] text-[var(--ed-text)]">
      {/* Unique MyStudio segmented strip */}
      <div className="p-3 pb-2 shrink-0 border-b border-[var(--ed-border)] space-y-2.5">
        <div className="ed-seg w-full">
          {(
            [
              { id: 'library', label: 'Library' },
              { id: 'voiceover', label: isRecordingVoice ? 'Voiceover ●' : 'Voiceover' },
              { id: 'folders', label: 'Folders' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-active={tab === item.id ? 'true' : undefined}
              onClick={() => setTab(item.id)}
              className="ed-seg-item flex-1 !text-[11.5px]"
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'library' && (
          <>
            {/* Unified Search + Import command bar */}
            <div className="flex items-center h-8 rounded-[4px] border border-[var(--ed-border)] bg-[var(--ed-bg-subtle)] overflow-hidden transition-colors focus-within:border-[var(--ed-accent)] focus-within:ring-1 focus-within:ring-[var(--ed-accent)]/25">
              <div className="relative flex-1 min-w-0 flex items-center h-full">
                <Search className="w-3.5 h-3.5 text-[var(--ed-text-muted)] ml-2.5 shrink-0 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search audio..."
                  className="w-full h-full px-2 !border-0 !bg-transparent !shadow-none !outline-none focus:!outline-none text-[11.5px] text-[var(--ed-text)] placeholder:text-[var(--ed-text-muted)] min-w-0"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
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
                className="h-full px-2.5 shrink-0 inline-flex items-center gap-1 bg-[var(--ed-accent-soft)] hover:bg-[var(--ed-accent)] text-[var(--ed-accent-text)] hover:text-white disabled:opacity-50 text-[11.5px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                title="Import audio files into this project"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{importing ? 'Importing…' : 'Import'}</span>
              </button>
            </div>

            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'music', label: 'Music' },
                  { id: 'voice', label: 'Voiceovers' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoleFilter(f.id)}
                  className={`px-2 py-1 text-[11px] transition-colors cursor-pointer whitespace-nowrap border-b-2 ${
                    roleFilter === f.id
                      ? 'border-[var(--ed-accent)] text-[var(--ed-text)] font-semibold'
                      : 'border-transparent text-[var(--ed-text-muted)] hover:text-[var(--ed-text)]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      {tab === 'voiceover' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">{voiceoverSlot}</div>
      ) : tab === 'folders' ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
          {renderFolderSection('music', 'Music', musicFolder, musicItems, musicOpen, () => setMusicOpen((o) => !o), 'music')}
          {renderFolderSection('sfx', 'Sound effects', sfxFolder, sfxItems, sfxOpen, () => setSfxOpen((o) => !o), 'voice')}
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
          {audioAssets.length === 0 ? (
            <div className="border border-dashed border-[var(--ed-border)] rounded-[4px] p-4 text-center bg-[var(--ed-bg-subtle)] space-y-1">
              <p className="text-[11.5px] font-semibold text-[var(--ed-text)]">No audio in this project yet</p>
              <p className="text-[10.5px] text-[var(--ed-text-muted)]">
                Import audio files above, record in Voiceover, or link your own Music and SFX folders.
              </p>
            </div>
          ) : (
            audioAssets.map((asset) => {
              const meta = mediaMeta[asset.id];
              const isVoice = asset.name.toLowerCase().includes('voiceover');
              const isPlaying = playingPath === asset.filePath;
              return (
                <div
                  key={asset.id}
                  className="flex items-center gap-2.5 p-2 rounded-[4px] border border-[var(--ed-border)] bg-[var(--ed-bg-subtle)] hover:border-[var(--ed-accent)]/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => togglePreview(asset.filePath)}
                    title={isPlaying ? 'Stop preview' : 'Preview audio'}
                    className={`w-7 h-7 rounded-[4px] border inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                      isPlaying
                        ? 'bg-[var(--ed-accent)] border-[var(--ed-accent)] text-white'
                        : 'bg-[var(--ed-bg-panel)] border-[var(--ed-border)] text-[var(--ed-text)] hover:border-[var(--ed-accent)]'
                    }`}
                  >
                    {isPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3 ml-0.5" />}
                  </button>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[var(--ed-text)] truncate" title={asset.name}>
                        {asset.name}
                      </span>
                      <span className="text-[9.5px] text-[var(--ed-text-muted)] tabular-nums shrink-0">
                        {formatTimeUs(asset.durationUs).replace(/\.\d+$/, '')}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <MiniAudioBars peaks={meta?.waveformPeaks} />
                      <span className="text-[9px] font-semibold px-1 py-0 rounded-[3px] border border-[var(--ed-border)] bg-[var(--ed-bg-panel)] text-[var(--ed-text-muted)] shrink-0">
                        {isVoice ? 'Voice' : 'Music'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onAddToTimeline(asset.id, isVoice ? 'voice' : 'music')}
                    className="ed-btn !h-7 !px-2 !text-[10.5px] shrink-0"
                    title="Add to timeline"
                  >
                    + Add
                  </button>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
