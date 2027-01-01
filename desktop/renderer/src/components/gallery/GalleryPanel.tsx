import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CreateFolderCard, PanelContainer } from '../ui/PanelComponents';
import { Copy, MonitorPlay, Image as ImageIcon, Search, Plus, FolderPlus, Equal, LayoutGrid, Aperture, X, Trash2, Check, ChevronLeft, ChevronRight, Play, Pause, Volume2, VolumeX, Maximize } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

const PLAYBACK_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const formatPlayerTime = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const ViewerVideoPlayer: React.FC<{ src: string }> = ({ src }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);

  useEffect(() => {
    setPlaying(true);
    setCurrentTime(0);
    setDuration(0);
    setShowSpeedMenu(false);
    if (videoRef.current) {
      videoRef.current.playbackRate = playbackRate;
    }
  }, [src]);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play();
    } else {
      v.pause();
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  };

  const handleSpeedSelect = (rate: number) => {
    setPlaybackRate(rate);
    if (videoRef.current) {
      videoRef.current.playbackRate = rate;
    }
    setShowSpeedMenu(false);
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen();
    } else {
      void containerRef.current?.requestFullscreen?.();
    }
  };

  return (
    <div ref={containerRef} className="relative w-full h-full flex items-center justify-center bg-black select-none">
      <video
        ref={videoRef}
        src={src}
        autoPlay
        disablePictureInPicture
        onClick={togglePlay}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          setDuration(e.currentTarget.duration || 0);
          e.currentTarget.playbackRate = playbackRate;
        }}
        className="w-full h-full object-contain outline-none cursor-pointer"
      />
      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-3 pt-6 pb-2.5 flex items-center gap-2.5 text-white z-40">
        <button
          type="button"
          onClick={togglePlay}
          className="p-1 rounded hover:bg-white/15 transition-colors cursor-pointer"
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <Pause className="w-4 h-4 fill-white" /> : <Play className="w-4 h-4 fill-white" />}
        </button>
        <span className="text-[11px] font-medium tabular-nums text-white/90 whitespace-nowrap">
          {formatPlayerTime(currentTime)} / {formatPlayerTime(duration)}
        </span>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(currentTime, duration || 0)}
          onChange={(e) => {
            const next = Number(e.target.value);
            setCurrentTime(next);
            if (videoRef.current) videoRef.current.currentTime = next;
          }}
          className="flex-1 h-1 accent-white cursor-pointer"
        />
        <button
          type="button"
          onClick={toggleMute}
          className="p-1 rounded hover:bg-white/15 transition-colors cursor-pointer"
          aria-label={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowSpeedMenu((v) => !v)}
            className="px-1.5 py-0.5 rounded bg-white/15 hover:bg-white/25 text-[11px] font-semibold tabular-nums transition-colors cursor-pointer"
            title="Playback speed"
          >
            {playbackRate}x
          </button>
          {showSpeedMenu && (
            <div className="absolute bottom-full right-0 mb-1.5 bg-[#1E2126]/95 border border-white/15 rounded-lg py-1 shadow-xl min-w-[64px]">
              {PLAYBACK_SPEEDS.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => handleSpeedSelect(rate)}
                  className={`w-full px-2.5 py-1 text-left text-[11px] font-medium hover:bg-white/15 transition-colors cursor-pointer ${
                    playbackRate === rate ? 'text-[#00B4FF]' : 'text-white/90'
                  }`}
                >
                  {rate}x
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={toggleFullscreen}
          className="p-1 rounded hover:bg-white/15 transition-colors cursor-pointer"
          aria-label="Fullscreen"
        >
          <Maximize className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const GalleryPanel = () => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'albums' | 'recordings' | 'snapshots'>('albums');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  interface MediaFile {
    name: string;
    path: string;
    type?: 'image' | 'video';
    dataUrl?: string; // For images
    duration?: string; // For videos
  }
  const [snapshots, setSnapshots] = useState<MediaFile[]>([]);
  const [recordings, setRecordings] = useState<MediaFile[]>([]);
  const [albums, setAlbums] = useState<{name: string, path: string, dataUrl?: string}[]>([]);
  const [activeAlbum, setActiveAlbum] = useState<string | null>(null);
  const [albumMedia, setAlbumMedia] = useState<MediaFile[]>([]);
  const [showCreateAlbum, setShowCreateAlbum] = useState(false);
  const [newAlbumName, setNewAlbumName] = useState("");

  useEffect(() => {
    const loadSnapshots = async () => {
      let folderPath = localStorage.getItem('mystudio_snapshot_path');
      const isMac = (window as any).electronAPI?.platform === 'darwin' || navigator.userAgent.includes('Mac');
      if (isMac && folderPath && /^[a-zA-Z]:\\/.test(folderPath)) {
        folderPath = null;
      }
      if (!folderPath && (window as any).electronAPI?.getPicturesPath) {
        folderPath = await (window as any).electronAPI.getPicturesPath();
      }
      folderPath = folderPath || ((window as any).electronAPI?.platform === 'win32' ? 'C:\\Pictures\\MyStudio' : 'MyStudio');
      const prefix = localStorage.getItem('mystudio_snapshot_prefix') || 'My Snapshot';

      if ((window as any).electronAPI?.listSnapshots) {
        try {
          const files = await (window as any).electronAPI.listSnapshots(folderPath, prefix);
          setSnapshots(files);
          
          for (const f of files) {
            if ((window as any).electronAPI?.readImageFile) {
              const dataUrl = await (window as any).electronAPI.readImageFile(f.path);
              setSnapshots(prev => prev.map(s => s.path === f.path ? { ...s, dataUrl } : s));
            }
          }
        } catch (e) {
          console.error("Failed to load snapshots:", e);
        }
      }
    };

    const loadRecordings = async () => {
      let folderPath = localStorage.getItem('mystudio_recording_path');
      if (!folderPath && (window as any).electronAPI?.getVideosPath) {
        folderPath = await (window as any).electronAPI.getVideosPath();
      }
      folderPath = folderPath || ((window as any).electronAPI?.platform === 'win32' ? 'C:\\Videos\\MyStudio' : 'MyStudio');
      const prefix = localStorage.getItem('mystudio_recording_prefix') || 'My Recording';

      if ((window as any).electronAPI?.listRecordings) {
        try {
          const files = await (window as any).electronAPI.listRecordings(folderPath, prefix);
          setRecordings(files);
          
          for (const f of files) {
            if ((window as any).electronAPI?.getVideoThumbnail) {
              const res = await (window as any).electronAPI.getVideoThumbnail(f.path);
              if (res) {
                setRecordings(prev => prev.map(r => r.path === f.path ? { ...r, dataUrl: res.dataUrl, duration: res.durationStr } : r));
              }
            }
          }
        } catch (e) {
          console.error("Failed to load recordings:", e);
        }
      }
    };

    const loadAlbums = async () => {
      if ((window as any).electronAPI?.listAlbums) {
        const list = await (window as any).electronAPI.listAlbums();
        setAlbums(list);
        
        for (let i = 0; i < list.length; i++) {
           const mediaList = await (window as any).electronAPI.listAlbumMedia(list[i].name);
           if (mediaList && mediaList.length > 0) {
              const firstMedia = mediaList[0];
              if (firstMedia.type === 'image' && (window as any).electronAPI?.readImageFile) {
                 const dataUrl = await (window as any).electronAPI.readImageFile(firstMedia.path);
                 setAlbums(prev => prev.map(a => a.name === list[i].name ? { ...a, dataUrl } : a));
              } else if (firstMedia.type === 'video' && (window as any).electronAPI?.getVideoThumbnail) {
                 const res = await (window as any).electronAPI.getVideoThumbnail(firstMedia.path);
                 if (res) {
                   setAlbums(prev => prev.map(a => a.name === list[i].name ? { ...a, dataUrl: res.dataUrl } : a));
                 }
              }
           }
        }
      }
    };

    if (activeTab === 'snapshots' || activeTab === 'albums') {
      loadSnapshots();
    }
    if (activeTab === 'recordings' || activeTab === 'albums') {
      loadRecordings();
    }
    if (activeTab === 'albums' && !activeAlbum) {
      loadAlbums();
    }

    window.addEventListener('snapshot-taken', loadSnapshots);
    window.addEventListener('recording-stopped', loadRecordings);
    window.addEventListener('recording-stopped-successfully', loadRecordings);
    return () => {
      window.removeEventListener('snapshot-taken', loadSnapshots);
      window.removeEventListener('recording-stopped', loadRecordings);
      window.removeEventListener('recording-stopped-successfully', loadRecordings);
    };
  }, [activeTab, activeAlbum]);

  useEffect(() => {
    const loadAlbumMedia = async () => {
      if (activeAlbum && (window as any).electronAPI?.listAlbumMedia) {
        const files = await (window as any).electronAPI.listAlbumMedia(activeAlbum);
        setAlbumMedia(files);
        
        for (const f of files) {
          if (f.type === 'image' && (window as any).electronAPI?.readImageFile) {
            const dataUrl = await (window as any).electronAPI.readImageFile(f.path);
            setAlbumMedia(prev => prev.map(s => s.path === f.path ? { ...s, dataUrl } : s));
          } else if (f.type === 'video' && (window as any).electronAPI?.getVideoThumbnail) {
            const res = await (window as any).electronAPI.getVideoThumbnail(f.path);
            if (res) {
               setAlbumMedia(prev => prev.map(r => r.path === f.path ? { ...r, dataUrl: res.dataUrl, duration: res.durationStr } : r));
            }
          }
        }
      }
    };
    if (activeAlbum) {
      loadAlbumMedia();
    }
  }, [activeAlbum]);

  const [editingMedia, setEditingMedia] = useState<{path: string, type: 'snapshot' | 'recording' | 'album'} | null>(null);
  const [editName, setEditName] = useState("");
  const [videoViewerIndex, setVideoViewerIndex] = useState<number | null>(null);

  const [deleteConfirm, setDeleteConfirm] = useState<{show: boolean, filePath: string, type: 'snapshot' | 'recording' | 'album' | 'albumMedia'}>({show: false, filePath: '', type: 'snapshot'});
  const [skipDeleteConfirm, setSkipDeleteConfirm] = useState(() => localStorage.getItem('mystudio_skip_delete_confirm') === 'true');

  const executeDelete = async (filePath: string, type: 'snapshot' | 'recording' | 'album' | 'albumMedia') => {
    if (type === 'snapshot' && (window as any).electronAPI?.deleteSnapshot) {
       await (window as any).electronAPI.deleteSnapshot(filePath);
       setSnapshots(prev => prev.filter(s => s.path !== filePath));
    } else if (type === 'recording' && (window as any).electronAPI?.deleteRecording) {
       await (window as any).electronAPI.deleteRecording(filePath);
       setRecordings(prev => prev.filter(s => s.path !== filePath));
    } else if (type === 'album' && (window as any).electronAPI?.deleteAlbum) {
       const albumName = albums.find(a => a.path === filePath)?.name;
       if (albumName) {
         await (window as any).electronAPI.deleteAlbum(albumName);
         setAlbums(prev => prev.filter(s => s.path !== filePath));
       }
    } else if (type === 'albumMedia' && (window as any).electronAPI?.deleteSnapshot) {
       await (window as any).electronAPI.deleteSnapshot(filePath);
       setAlbumMedia(prev => prev.filter(m => m.path !== filePath));
    }
    setDeleteConfirm({ show: false, filePath: '', type: 'snapshot' });
  };

  const handleDelete = (e: React.MouseEvent, filePath: string, type: 'snapshot' | 'recording' | 'album' | 'albumMedia') => {
    e.stopPropagation();
    if (skipDeleteConfirm) {
      executeDelete(filePath, type);
    } else {
      setDeleteConfirm({ show: true, filePath, type });
    }
  };

  const startRename = (snap: MediaFile | {name: string, path: string}, type: 'snapshot' | 'recording' | 'album') => {
    setEditingMedia({path: snap.path, type});
    setEditName(snap.name.replace(/\.[^/.]+$/, ""));
  };

  const handleRename = async (snap: MediaFile | {name: string, path: string}, type: 'snapshot' | 'recording' | 'album') => {
    const originalName = type === 'album' ? snap.name : snap.name.replace(/\.[^/.]+$/, "");
    if (!editName.trim() || editName.trim() === originalName) {
       setEditingMedia(null);
       return;
    }
    
    if (type === 'snapshot' && (window as any).electronAPI?.renameSnapshot) {
       const res = await (window as any).electronAPI.renameSnapshot(snap.path, editName.trim());
       if (res && res.success) {
          setSnapshots(prev => prev.map(s => s.path === snap.path ? { ...s, name: res.newName, path: res.newPath } : s));
       }
    } else if (type === 'recording' && (window as any).electronAPI?.renameRecording) {
       const res = await (window as any).electronAPI.renameRecording(snap.path, editName.trim());
       if (res && res.success) {
          setRecordings(prev => prev.map(s => s.path === snap.path ? { ...s, name: res.newName, path: res.newPath } : s));
       }
    } else if (type === 'album' && (window as any).electronAPI?.renameAlbum) {
       const res = await (window as any).electronAPI.renameAlbum(snap.name, editName.trim());
       if (res) {
          if ((window as any).electronAPI?.listAlbums) {
             const list = await (window as any).electronAPI.listAlbums();
             setAlbums(prev => list.map((a: any) => {
               const oldName = a.name === editName.trim() ? snap.name : a.name;
               const oldAlbum = prev.find(p => p.name === oldName);
               return { ...a, dataUrl: oldAlbum?.dataUrl };
             }));
          }
       }
    }
    setEditingMedia(null);
  };

  const handleCreateAlbum = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!newAlbumName.trim()) return;
    if ((window as any).electronAPI?.createAlbum) {
      const res = await (window as any).electronAPI.createAlbum(newAlbumName.trim());
      if (res && (window as any).electronAPI?.listAlbums) {
        const list = await (window as any).electronAPI.listAlbums();
        setAlbums(prev => list.map((a: any) => {
          const oldAlbum = prev.find(p => p.name === a.name);
          return { ...a, dataUrl: oldAlbum?.dataUrl };
        }));
      }
    }
    setShowCreateAlbum(false);
    setNewAlbumName("");
  };

  const handleAddMedia = async () => {
    if (!activeAlbum) return;
    if ((window as any).electronAPI?.addMediaToAlbum) {
      const res = await (window as any).electronAPI.addMediaToAlbum(activeAlbum);
      if (res && (window as any).electronAPI?.listAlbumMedia) {
        const files = await (window as any).electronAPI.listAlbumMedia(activeAlbum);
        setAlbumMedia(files);
        
        // Fetch thumbnails for newly added media
        for (const f of files) {
          if (f.type === 'image' && (window as any).electronAPI?.readImageFile) {
            const dataUrl = await (window as any).electronAPI.readImageFile(f.path);
            setAlbumMedia(prev => prev.map(s => s.path === f.path ? { ...s, dataUrl } : s));
          } else if (f.type === 'video' && (window as any).electronAPI?.getVideoThumbnail) {
            const thumb = await (window as any).electronAPI.getVideoThumbnail(f.path);
            if (thumb) {
               setAlbumMedia(prev => prev.map(r => r.path === f.path ? { ...r, dataUrl: thumb.dataUrl, duration: thumb.durationStr } : r));
            }
          }
        }
      }
    }
  };

  const [isSearching, setIsSearching] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [universalViewer, setUniversalViewer] = useState<{items: MediaFile[], index: number} | null>(null);

  const handleMediaDragStart = (
    e: React.DragEvent,
    media: MediaFile,
    fallbackKind: 'image' | 'video'
  ) => {
    const isVideo =
      media.type === 'video' ||
      Boolean(media.duration) ||
      /\.(mp4|webm|mkv|mov|flv)$/i.test(media.path || media.name);
    const kind: 'image' | 'video' = isVideo ? 'video' : fallbackKind;
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData(
      'application/x-mystudio-gallery-media',
      JSON.stringify({
        name: media.name,
        path: media.path,
        kind,
        previewUrl: media.dataUrl || '',
        duration: media.duration || '',
      })
    );
  };

  useEffect(() => {
    if (!universalViewer) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setUniversalViewer(null);
      else if (e.key === 'ArrowLeft') setUniversalViewer(prev => prev ? { ...prev, index: Math.max(0, prev.index - 1) } : null);
      else if (e.key === 'ArrowRight') setUniversalViewer(prev => prev ? { ...prev, index: Math.min(prev.items.length - 1, prev.index + 1) } : null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [universalViewer]);

  return (
    <PanelContainer>
      {/* Top Navigation Tabs */}
      <div className="flex border-b border-slate-100 relative h-10 items-center">
        {isSearching ? (
          <div className="flex w-full items-center px-3 animate-in fade-in slide-in-from-right-4 duration-200">
             <Search className="w-[16px] h-[16px] text-[#00B4FF] mr-2 shrink-0" strokeWidth={2.5} />
             <input 
               autoFocus
               type="text" 
               placeholder={t('Search')} 
               value={searchQuery}
               onChange={(e) => setSearchQuery(e.target.value)}
               className="flex-1 min-w-0 text-[13px] outline-none bg-transparent placeholder-slate-400 text-slate-700" 
             />
             <button onClick={() => { setIsSearching(false); setSearchQuery(''); }} className="ml-2 text-[#00B4FF] hover:text-slate-600 transition-colors shrink-0">
               <X className="w-4 h-4" strokeWidth={3} />
             </button>
          </div>
        ) : (
          <>
            <div className="flex relative h-10">
              {/* Sliding Blue Box */}
              <div 
                className="absolute top-0 bottom-0 w-12 bg-[#00B4FF] transition-transform duration-300 ease-in-out"
                style={{
                  transform: `translateX(${activeTab === 'albums' ? 0 : activeTab === 'recordings' ? 48 : 96}px)`
                }}
              />
              
              <button 
                onClick={() => setActiveTab('albums')}
                className={`w-12 h-10 flex items-center justify-center relative z-10 transition-colors ${activeTab === 'albums' ? 'text-white' : 'text-[#88a8ba] hover:text-slate-600'}`}
              >
                <Copy className="w-[14px] h-[14px]" strokeWidth={2} />
              </button>
              <button 
                onClick={() => setActiveTab('recordings')}
                className={`w-12 h-10 flex items-center justify-center relative z-10 transition-colors ${activeTab === 'recordings' ? 'text-white' : 'text-[#88a8ba] hover:text-slate-600'}`}
              >
                <MonitorPlay className="w-[14px] h-[14px]" strokeWidth={2} />
              </button>
              <button 
                onClick={() => setActiveTab('snapshots')}
                className={`w-12 h-10 flex items-center justify-center relative z-10 transition-colors ${activeTab === 'snapshots' ? 'text-white' : 'text-[#88a8ba] hover:text-slate-600'}`}
              >
                <ImageIcon className="w-[14px] h-[14px]" strokeWidth={2} />
              </button>
            </div>
            
            {/* Search pushed to right */}
            <div className="ml-auto flex h-10">
              <button onClick={() => setIsSearching(true)} className="w-12 h-10 flex items-center justify-center text-[#88a8ba] hover:text-slate-600 transition-colors">
                <Search className="w-[14px] h-[14px]" strokeWidth={2.5} />
              </button>
            </div>
          </>
        )}
      </div>

      {/* Content Section */}
      <div className="flex-1 overflow-y-auto">
        {/* ALBUMS Content */}
        {activeTab === 'albums' && !activeAlbum && (() => {
          const filteredAlbums = albums.filter(a => a.name.toLowerCase().includes(searchQuery.toLowerCase()));
          return (
          <>
            <div className="flex items-center justify-between px-3 py-2 mt-1">
              <h2 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{t('ALBUMS')}</h2>
              <div className="flex items-center space-x-2.5 text-slate-400">
                <button onClick={() => setShowCreateAlbum((v) => !v)} className="hover:text-slate-600 transition-colors cursor-pointer" title={t('Create New Album')}>
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
                <button 
                  onClick={() => setViewMode('list')}
                  className={`transition-colors ${viewMode === 'list' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <Equal className="w-[18px] h-[18px]" strokeWidth={3.5} />
                </button>
                <button 
                  onClick={() => setViewMode('grid')}
                  className={`transition-colors ${viewMode === 'grid' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <LayoutGrid className="w-[14px] h-[14px]" strokeWidth={2.5} />
                </button>
              </div>
            </div>

            {showCreateAlbum && (
              <CreateFolderCard
                title={t('New folder')}
                name={newAlbumName}
                onNameChange={setNewAlbumName}
                namePlaceholder={t('Folder name...')}
                onSubmit={handleCreateAlbum}
                onCancel={() => {
                  setShowCreateAlbum(false);
                  setNewAlbumName("");
                }}
                cancelLabel={t('Cancel')}
                submitLabel={t('Create')}
              />
            )}

            <div className={`px-3 mt-1 pb-4 ${viewMode === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col space-y-3'}`}>
              <div 
                className="flex flex-col cursor-pointer group"
                onClick={() => setActiveTab('snapshots')}
              >
                <div className={`w-full ${viewMode === 'grid' ? 'h-14' : 'h-24'} rounded-[4px] relative overflow-hidden flex items-center justify-center transition-colors ${snapshots.length > 0 ? 'bg-[#333C44] border border-slate-200' : 'bg-[#f0f9ff] border border-[#d6eaf8]'}`}>
                  {snapshots.length > 0 && snapshots[0].dataUrl ? (
                     <img src={snapshots[0].dataUrl} alt="Album Cover" className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                  ) : (
                    <ImageIcon className="w-6 h-6 text-[#88a8ba]" strokeWidth={2} />
                  )}
                </div>
                <span className="text-[11px] text-[#2d698e] mt-1">{t('My snapshots')}</span>
              </div>

              <div 
                className="flex flex-col cursor-pointer group relative"
                onClick={() => setActiveTab('recordings')}
              >
                <div className={`w-full ${viewMode === 'grid' ? 'h-14' : 'h-24'} rounded-[4px] relative overflow-hidden flex items-center justify-center transition-colors ${recordings.length > 0 ? 'bg-[#333C44] border border-slate-200' : 'bg-[#f0f9ff] border border-[#d6eaf8]'}`}>
                  {recordings.length > 0 && (recordings[0] as any).dataUrl ? (
                     <img src={(recordings[0] as any).dataUrl} alt="Album Cover" className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                  ) : (
                    <Copy className="w-5 h-5 text-[#88a8ba]" strokeWidth={1.5} />
                  )}
                </div>
                <span className="text-[11px] text-[#2d698e] mt-1 pl-1">
                  {t('My recordings')}
                </span>
              </div>

              {/* Custom Albums */}
              {filteredAlbums.map((album) => (
                <div key={album.path} className="flex flex-col cursor-pointer group relative" onClick={() => setActiveAlbum(album.name)}>
                  <div className={`w-full ${viewMode === 'grid' ? 'h-14' : 'h-24'} bg-[#f0f9ff] rounded-[4px] border border-[#d6eaf8] flex items-center justify-center group-hover:border-[#00B4FF] transition-colors overflow-hidden relative`}>
                    {album.dataUrl ? (
                      <img src={album.dataUrl} alt="Album Cover" className="w-full h-full object-cover transition-transform group-hover:scale-105" />
                    ) : (
                      <Copy className="w-5 h-5 text-[#88a8ba]" strokeWidth={1.5} />
                    )}
                    
                    {/* Delete Button Overlay */}
                    <button 
                      onClick={(e) => handleDelete(e, album.path, 'album')}
                      className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/80"
                      title={t('Delete album')}
                    >
                      <X className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                    </button>
                  </div>
                  {editingMedia?.path === album.path && editingMedia?.type === 'album' ? (
                    <input
                      autoFocus
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      onBlur={() => handleRename(album, 'album')}
                      onKeyDown={(e) => e.key === 'Enter' && handleRename(album, 'album')}
                      className="text-[11px] text-[#2d698e] mt-1 bg-white border border-[#00B4FF] rounded px-1 outline-none w-full"
                    />
                  ) : (
                    <span 
                      className="text-[11px] text-[#2d698e] mt-1 pl-1 truncate hover:text-[#00B4FF] transition-colors cursor-pointer w-full block" 
                      title={album.name}
                      onClick={(e) => {
                         e.stopPropagation();
                         startRename(album, 'album');
                      }}
                    >
                      {album.name}
                    </span>
                  )}
                </div>
              ))}
            </div>
          </>
          );
        })()}

        {/* CUSTOM ALBUM VIEW */}
        {activeTab === 'albums' && activeAlbum && (() => {
          const filteredAlbumMedia = albumMedia.filter(m => m.name.toLowerCase().includes(searchQuery.toLowerCase()));
          return (
            <>
              <div className="flex items-center justify-between px-3 py-2 mt-1 border-b border-slate-100">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={t('Back to folders')}
                  aria-label={t('Back to folders')}
                  onClick={() => setActiveAlbum(null)}
                  className="-ml-1 p-0.5 rounded text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <h2 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{activeAlbum}</h2>
              </div>
              <div className="flex items-center space-x-2.5 text-slate-400">
                <button onClick={handleAddMedia} className="hover:text-slate-600 transition-colors" title={t('Add Media')}>
                  <Plus className="w-[14px] h-[14px]" strokeWidth={2.5} />
                </button>
                <button 
                  onClick={() => setViewMode('list')}
                  className={`transition-colors ${viewMode === 'list' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <Equal className="w-[18px] h-[18px]" strokeWidth={3} />
                </button>
                <button 
                  onClick={() => setViewMode('grid')}
                  className={`transition-colors ${viewMode === 'grid' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <LayoutGrid className="w-[14px] h-[14px]" strokeWidth={3} />
                </button>
              </div>
            </div>

            <div className={`px-3 mt-2 pb-4 ${viewMode === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col space-y-3'}`}>
              {filteredAlbumMedia.length > 0 ? (
                filteredAlbumMedia.map((media, idx) => {
                  const isVideo = media.type === 'video';
                  return (
                    <div
                      key={media.path + idx}
                      draggable
                      onDragStart={(e) => handleMediaDragStart(e, media, isVideo ? 'video' : 'image')}
                      className="flex flex-col group"
                    >
                      <div 
                        onClick={() => setUniversalViewer({ items: albumMedia, index: idx })}
                        className={`w-full bg-[#333C44] rounded-[4px] border border-slate-200 relative overflow-hidden flex items-center justify-center transition-all cursor-pointer hover:border-[#00B4FF] ${viewMode === 'grid' ? 'h-20' : 'h-32'}`}
                      >
                        {media.dataUrl ? (
                          <img src={media.dataUrl} alt={media.name} draggable={false} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                        ) : (
                          isVideo ? <MonitorPlay className="w-8 h-8 text-[#88a8ba] group-hover:scale-110 transition-transform" strokeWidth={1.5} /> : <ImageIcon className="w-6 h-6 text-slate-500 animate-pulse" />
                        )}

                        {/* Delete Button Overlay */}
                        <button
                          type="button"
                          onClick={(e) => handleDelete(e, media.path, 'albumMedia')}
                          className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/80 cursor-pointer"
                          title={t('Delete media')}
                        >
                          <X className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                        </button>

                        {isVideo && media.duration && (
                          <div className="absolute bottom-1 right-1 bg-black/70 rounded-full flex items-center justify-center px-1.5 py-0.5 shadow-sm">
                            <Play className="w-2.5 h-2.5 text-white mr-1 fill-white" strokeWidth={1} />
                            <span className="text-[9px] text-white font-medium tracking-wide">{media.duration}</span>
                          </div>
                        )}
                      </div>
                      <span className="text-[11px] text-[#2d698e] mt-1 truncate w-full block" title={media.name}>{media.name}</span>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-2 py-8 flex flex-col items-center justify-center text-slate-400">
                  <div className="w-12 h-12 rounded-full bg-slate-100 flex items-center justify-center mb-3">
                    <Plus className="w-6 h-6 text-slate-300" />
                  </div>
                  <span className="text-xs">{t('No media in this album')}</span>
                  <button onClick={handleAddMedia} className="text-[#00B4FF] hover:underline text-[11px] mt-1">{t('Add images or videos')}</button>
                </div>
              )}
            </div>
            </>
          );
        })()}

        {/* MY RECORDINGS Content */}
        {activeTab === 'recordings' && (() => {
          const filteredRecordings = recordings.filter(r => r.name.toLowerCase().includes(searchQuery.toLowerCase()));
          return (
            <>
              <div className="flex items-center justify-between px-3 py-2 mt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={t('Back to folders')}
                  aria-label={t('Back to folders')}
                  onClick={() => { setActiveAlbum(null); setActiveTab('albums'); }}
                  className="-ml-1 p-0.5 rounded text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <h2 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{t('MY RECORDINGS')}</h2>
              </div>
              <div className="flex items-center space-x-2.5 text-slate-400">
                <button 
                  onClick={() => setViewMode('list')}
                  className={`transition-colors ${viewMode === 'list' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <Equal className="w-[18px] h-[18px]" strokeWidth={3.5} />
                </button>
                <button 
                  onClick={() => setViewMode('grid')}
                  className={`transition-colors ${viewMode === 'grid' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <LayoutGrid className="w-[14px] h-[14px]" strokeWidth={3} />
                </button>
              </div>
            </div>
            
            <div className={`px-3 mt-1 pb-4 ${viewMode === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col space-y-3'}`}>
              {filteredRecordings.length > 0 ? (
                filteredRecordings.map((rec, idx) => (
                  <div
                    key={rec.path + idx}
                    draggable
                    onDragStart={(e) => handleMediaDragStart(e, rec, 'video')}
                    className="flex flex-col group"
                  >
                    <div 
                      onClick={() => setUniversalViewer({ items: filteredRecordings, index: idx })}
                      className={`w-full bg-[#333C44] rounded-[4px] border border-slate-200 relative overflow-hidden flex items-center justify-center transition-all cursor-pointer hover:border-[#00B4FF] ${viewMode === 'grid' ? 'h-20' : 'h-32'}`}
                    >
                      {(rec as any).dataUrl ? (
                        <img src={(rec as any).dataUrl} alt="Thumbnail" draggable={false} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      ) : (
                        <MonitorPlay className="w-8 h-8 text-[#88a8ba] group-hover:scale-110 transition-transform" strokeWidth={1.5} />
                      )}
                      
                      {/* Delete Button Overlay */}
                      <button 
                        onClick={(e) => handleDelete(e, rec.path, 'recording')}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/80"
                        title={t('Delete recording')}
                      >
                        <X className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                      </button>

                      {/* Play Icon / Duration Overlay */}
                      {(rec as any).duration && (
                        <div className="absolute bottom-1 right-1 bg-black/70 rounded-full flex items-center justify-center px-1.5 py-0.5 shadow-sm">
                          <Play className="w-2.5 h-2.5 text-white mr-1 fill-white" strokeWidth={1} />
                          <span className="text-[9px] text-white font-medium tracking-wide">{(rec as any).duration}</span>
                        </div>
                      )}
                    </div>
                    {editingMedia?.path === rec.path && editingMedia?.type === 'recording' ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => handleRename(rec, 'recording')}
                        onKeyDown={(e) => e.key === 'Enter' && handleRename(rec, 'recording')}
                        className="text-[11px] text-[#2d698e] mt-1 bg-white border border-[#00B4FF] rounded px-1 outline-none w-full"
                      />
                    ) : (
                      <span 
                        className="text-[11px] text-[#2d698e] mt-1 truncate hover:text-[#00B4FF] transition-colors cursor-pointer w-full block" 
                        title={rec.name}
                        onClick={(e) => {
                           e.stopPropagation();
                           startRename(rec, 'recording');
                        }}
                      >
                        {rec.name}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <div className="col-span-2 py-4 flex flex-col items-center justify-center text-slate-400">
                  <MonitorPlay className="w-8 h-8 mb-2 opacity-50" />
                  <span className="text-xs">{t('No recordings found')}</span>
                </div>
              )}
            </div>
            </>
          );
        })()}

        {/* MY SNAPSHOTS Content */}
        {activeTab === 'snapshots' && (() => {
          const filteredSnapshots = snapshots.filter(s => s.name.toLowerCase().includes(searchQuery.toLowerCase()));
          return (
            <>
              <div className="flex items-center justify-between px-3 py-2 mt-1">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  title={t('Back to folders')}
                  aria-label={t('Back to folders')}
                  onClick={() => { setActiveAlbum(null); setActiveTab('albums'); }}
                  className="-ml-1 p-0.5 rounded text-slate-400 hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <h2 className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">{t('MY SNAPSHOTS')}</h2>
              </div>
              <div className="flex items-center space-x-2.5 text-slate-400">
                <button 
                  onClick={() => setViewMode('list')}
                  className={`transition-colors ${viewMode === 'list' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <Equal className="w-[18px] h-[18px]" strokeWidth={3.5} />
                </button>
                <button 
                  onClick={() => setViewMode('grid')}
                  className={`transition-colors ${viewMode === 'grid' ? 'text-[#00B4FF]' : 'hover:text-slate-600'}`}
                >
                  <LayoutGrid className="w-[14px] h-[14px]" strokeWidth={3} />
                </button>
              </div>
            </div>
            
            <div className={`px-3 mt-1 pb-4 ${viewMode === 'grid' ? 'grid grid-cols-2 gap-2' : 'flex flex-col space-y-3'}`}>
              {filteredSnapshots.length > 0 ? (
                filteredSnapshots.map((snap, idx) => (
                  <div
                    key={snap.path + idx}
                    draggable
                    onDragStart={(e) => handleMediaDragStart(e, snap, 'image')}
                    className="flex flex-col group"
                  >
                    <div 
                      onClick={() => setUniversalViewer({ items: filteredSnapshots, index: idx })}
                      className={`w-full bg-[#333C44] rounded-[4px] border border-slate-200 relative overflow-hidden flex items-center justify-center transition-all cursor-pointer hover:border-[#00B4FF] ${viewMode === 'grid' ? 'h-20' : 'h-32'}`}
                    >
                      {snap.dataUrl ? (
                        <img src={snap.dataUrl} alt={snap.name} draggable={false} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-slate-500 animate-pulse" />
                      )}
                      
                      {/* Delete Button Overlay */}
                      <button 
                        onClick={(e) => handleDelete(e, snap.path, 'snapshot')}
                        className="absolute top-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity hover:bg-red-500/80"
                        title={t('Delete snapshot')}
                      >
                        <X className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                      </button>

                      {/* Shutter Icon Overlay */}
                      <div className="absolute bottom-1 right-1 w-5 h-5 bg-black/60 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Aperture className="w-3.5 h-3.5 text-white" strokeWidth={2.5} />
                      </div>
                    </div>
                    {editingMedia?.path === snap.path && editingMedia?.type === 'snapshot' ? (
                      <input
                        autoFocus
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        onBlur={() => handleRename(snap, 'snapshot')}
                        onKeyDown={(e) => e.key === 'Enter' && handleRename(snap, 'snapshot')}
                        className="text-[11px] text-[#2d698e] mt-1 bg-white border border-[#00B4FF] rounded px-1 outline-none w-full"
                      />
                    ) : (
                      <span 
                        className="text-[11px] text-[#2d698e] mt-1 truncate hover:text-[#00B4FF] transition-colors cursor-pointer w-full block" 
                        title={snap.name}
                        onClick={(e) => {
                           e.stopPropagation();
                           startRename(snap, 'snapshot');
                        }}
                      >
                        {snap.name}
                      </span>
                    )}
                  </div>
                ))
              ) : (
                <div className="col-span-2 py-4 flex flex-col items-center justify-center text-slate-400">
                  <ImageIcon className="w-8 h-8 mb-2 opacity-50" />
                  <span className="text-xs">{t('No snapshots found')}</span>
                </div>
              )}
            </div>
            </>
          );
        })()}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteConfirm.show && createPortal(
        <div
          className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px] z-[999999] flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setDeleteConfirm({ show: false, filePath: '', type: 'snapshot' })}
        >
          <div
            className="bg-white dark:bg-[#1E2126] border border-slate-200 dark:border-[#2F333B] w-full max-w-[340px] rounded-xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5">
              <h3 className="text-[14px] font-bold text-slate-800 dark:text-slate-100 mb-2 flex items-center gap-2">
                <Trash2 className="w-4 h-4 text-red-500 shrink-0" />
                <span>
                  {deleteConfirm.type === 'recording'
                    ? t('Delete Recording')
                    : (deleteConfirm.type === 'album' || deleteConfirm.type === 'albumMedia')
                      ? t('Delete Media')
                      : t('Delete Snapshot')}
                </span>
              </h3>
              <p className="text-[12px] leading-relaxed text-slate-500 dark:text-slate-400 mb-4">
                {deleteConfirm.type === 'recording'
                  ? t('Are you sure you want to permanently delete this recording? This action cannot be undone.')
                  : (deleteConfirm.type === 'album' || deleteConfirm.type === 'albumMedia')
                    ? t('Are you sure you want to permanently delete this item? This action cannot be undone.')
                    : t('Are you sure you want to permanently delete this snapshot? This action cannot be undone.')}
              </p>

              <label className="flex items-center gap-2 mb-5 cursor-pointer group w-fit">
                <div className={`w-4 h-4 rounded-[4px] border shrink-0 flex items-center justify-center transition-colors ${skipDeleteConfirm ? 'bg-[#00B4FF] border-[#00B4FF]' : 'border-slate-300 dark:border-[#3A3F48] bg-white dark:bg-[#272B31] group-hover:border-slate-400'}`}>
                  <input
                    type="checkbox"
                    checked={skipDeleteConfirm}
                    className="opacity-0 absolute w-0 h-0"
                    onChange={(e) => {
                      const val = e.target.checked;
                      setSkipDeleteConfirm(val);
                      localStorage.setItem('mystudio_skip_delete_confirm', val.toString());
                    }}
                  />
                  {skipDeleteConfirm && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
                </div>
                <span className="text-[11.5px] text-slate-500 dark:text-slate-400 select-none group-hover:text-slate-700 dark:group-hover:text-slate-200 transition-colors">
                  {t("Don't show this warning again")}
                </span>
              </label>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeleteConfirm({ show: false, filePath: '', type: 'snapshot' })}
                  className="px-4 py-1.5 rounded-lg text-[12px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#2A2E35] transition-colors cursor-pointer"
                >
                  {t('Cancel')}
                </button>
                <button
                  type="button"
                  onClick={() => executeDelete(deleteConfirm.filePath, deleteConfirm.type)}
                  className="px-4 py-1.5 rounded-lg text-[12px] font-semibold bg-red-500 text-white hover:bg-red-600 transition-colors shadow-sm shadow-red-500/30 cursor-pointer"
                >
                  {t('Delete')}
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Universal Media Viewer Modal (portaled to document.body so it stays centered over the whole window, never trapped inside the left sidebar) */}
      {universalViewer !== null && universalViewer.items[universalViewer.index] && createPortal(
        <div 
          className="fixed inset-0 z-[999999] flex items-center justify-center bg-black/45 p-4 animate-in fade-in duration-200"
          onClick={() => setUniversalViewer(null)}
        >
          <div 
            className="w-[700px] max-w-[90vw] h-[420px] max-h-[82vh] bg-black rounded-xl shadow-2xl flex flex-col ring-1 ring-white/10 overflow-hidden relative group"
            onClick={(e) => e.stopPropagation()} 
          >
            <div className="absolute top-0 left-0 right-0 p-4 bg-gradient-to-b from-black/80 to-transparent z-40 flex items-center justify-between opacity-0 group-hover:opacity-100 transition-opacity">
              <span className="text-white text-sm font-medium drop-shadow-md truncate">{universalViewer.items[universalViewer.index].name}</span>
              <div className="flex items-center space-x-2">
                <button 
                  onClick={() => {
                    const filePath = universalViewer.items[universalViewer.index].path;
                    if ((window as any).electronAPI?.openRecording) {
                       (window as any).electronAPI.openRecording(filePath);
                    } else {
                       console.log("Open path:", filePath);
                    }
                  }}
                  className="px-3 py-1 rounded bg-white/10 hover:bg-white/20 text-white text-xs font-medium transition-colors"
                  title={t('Open External')}
                >
                  {t('Open External')}
                </button>
                <button 
                  onClick={() => setUniversalViewer(null)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
                >
                  <X className="w-4 h-4 text-white" />
                </button>
              </div>
            </div>

            {universalViewer.index > 0 && (
              <button 
                onClick={() => setUniversalViewer({ ...universalViewer, index: universalViewer.index - 1 })}
                className="absolute left-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black text-white border border-white/10 opacity-0 group-hover:opacity-100 transition-all z-50 transform hover:scale-105"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
            )}
            
            <div className="flex-1 w-full h-full flex items-center justify-center bg-black">
               {(() => {
                 const item = universalViewer.items[universalViewer.index];
                 const path = item.path;
                 const isVideoFormat = path.match(/\.(mp4|webm|mkv|mov)$/i);
                 const isFlv = path.match(/\.(flv)$/i);
                 const isGif = path.match(/\.(gif)$/i);
                 
                 const toFileUrl = (p: string) => {
                   const normalized = p.replace(/\\/g, '/');
                   return normalized.startsWith('/') ? `file://${encodeURI(normalized)}` : `file:///${encodeURI(normalized)}`;
                 };
                 if (isFlv) {
                   return (
                     <div className="flex flex-col items-center justify-center text-white space-y-4">
                       <div className="w-16 h-16 rounded-full bg-slate-800 flex items-center justify-center">
                         <ImageIcon className="w-8 h-8 text-slate-400" />
                       </div>
                       <p className="text-sm font-medium text-slate-300">FLV format cannot be played inside the app.</p>
                       <p className="text-xs text-slate-500">Please use the "Open External" button above to view it in your system player.</p>
                     </div>
                   );
                 } else if (isGif || (!item.duration && !isVideoFormat)) {
                   return (
                     <img 
                        src={item.dataUrl || toFileUrl(path)} 
                        alt="Media"
                        className="max-w-full max-h-full object-contain drop-shadow-2xl"
                     />
                   );
                 } else {
                   return <ViewerVideoPlayer src={toFileUrl(path)} />;
                 }
               })()}
            </div>

            {universalViewer.index < universalViewer.items.length - 1 && (
              <button 
                onClick={() => setUniversalViewer({ ...universalViewer, index: universalViewer.index + 1 })}
                className="absolute right-4 top-1/2 -translate-y-1/2 p-2 rounded-full bg-black/60 hover:bg-black text-white border border-white/10 opacity-0 group-hover:opacity-100 transition-all z-50 transform hover:scale-105"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            )}
          </div>
        </div>,
        document.body
      )}

      <div className="h-8"></div>
    </PanelContainer>
  );
};
