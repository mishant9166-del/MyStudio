import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { PanelContainer } from '../ui/PanelComponents';
import { 
  Plus, MapPin, Pencil, MoreHorizontal, XCircle, Lock, Unlock,
  Image as ImageIcon, FileText, Video, Monitor, Type, PlaySquare, Link2
} from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useRecording } from '../../context/RecordingContext';
import { useStreaming } from '../../context/StreamingContext';
import { useLanguage } from '../../context/LanguageContext';
import { TvStaticCanvas } from '../common/TvStaticCanvas';

interface Props {
  selectedSourceId?: string | null;
  onSelectSource?: (id: string | null) => void;
}

const getSourceIcon = (type: string) => {
  switch (type) {
    case 'camera': return <Video className="w-3.5 h-3.5 mr-2 text-blue-400" />;
    case 'screen': return <Monitor className="w-3.5 h-3.5 mr-2 text-indigo-400" />;
    case 'image': return <ImageIcon className="w-3.5 h-3.5 mr-2 text-green-500" />;
    case 'pdf': return <FileText className="w-3.5 h-3.5 mr-2 text-red-500" />;
    case 'youtube': return <PlaySquare className="w-3.5 h-3.5 mr-2 text-red-600" />;
    case 'web': return <Link2 className="w-3.5 h-3.5 mr-2 text-[#0066FF]" />;
    case 'text': return <Type className="w-3.5 h-3.5 mr-2 text-purple-500" />;
    default: return <MapPin className="w-3.5 h-3.5 mr-2 text-[#00B4FF]" strokeWidth={2.5} />;
  }
};

export const PresetsPanel = ({ selectedSourceId, onSelectSource }: Props) => {
  const { state, dispatch, activeScene } = useScenes();
  const { isRecording } = useRecording();
  const { isStreaming } = useStreaming();
  const { t } = useLanguage();
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [menuSceneId, setMenuSceneId] = useState<string | null>(null);
  const [pendingDeleteScene, setPendingDeleteScene] = useState<{ id: string; name: string } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuSceneId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleAddNewLayer = (e: React.MouseEvent, sceneId: string) => {
    e.stopPropagation();
    if (activeScene?.id !== sceneId) {
      dispatch({ type: 'SELECT_SCENE', payload: { id: sceneId } });
    }
    setTimeout(() => {
      const rect = (e.target as HTMLElement).closest('.layer-add-btn')!.getBoundingClientRect();
      window.dispatchEvent(new CustomEvent('open-source-menu', { detail: { x: rect.left, y: rect.bottom, variant: 'legacy' } }));
    }, 10);
  };

  const handleAddPreset = () => {
    dispatch({ type: 'ADD_SCENE', payload: { name: `Preset ${state.scenes.length + 1}` } });
  };

  const startEditing = (e: React.MouseEvent, sceneId: string, currentName: string) => {
    e.stopPropagation();
    setEditingSceneId(sceneId);
    setEditName(currentName);
  };

  const saveEdit = (sceneId: string) => {
    if (editName.trim()) {
      dispatch({ type: 'RENAME_SCENE', payload: { id: sceneId, name: editName.trim() } });
    }
    setEditingSceneId(null);
  };

  const deletePreset = (e: React.MouseEvent, sceneId: string, sceneName: string) => {
    e.stopPropagation();
    if (state.scenes.length <= 1) return;
    if (sceneId === activeScene?.id && (isRecording || isStreaming)) {
      setPendingDeleteScene({ id: sceneId, name: sceneName });
      return;
    }
    dispatch({ type: 'DELETE_SCENE', payload: { id: sceneId } });
  };

  const confirmDeletePreset = () => {
    if (!pendingDeleteScene) return;
    if (state.scenes.length > 1) {
      dispatch({ type: 'DELETE_SCENE', payload: { id: pendingDeleteScene.id } });
    }
    setPendingDeleteScene(null);
  };

  const toggleLock = (e: React.MouseEvent, sceneId: string, sourceId: string, locked: boolean) => {
    e.stopPropagation();
    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId, sourceId, updates: { locked: !locked } } });
  };

  const deleteSource = (e: React.MouseEvent, sceneId: string, sourceId: string) => {
    e.stopPropagation();
    dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId, sourceId } });
    if (selectedSourceId === sourceId) onSelectSource?.(null);
  };

  return (
    <PanelContainer>
      {/* PRESETS SECTION HEADER */}
      <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-100 dark:border-[#2A2D34]">
        <h2 className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-100 uppercase tracking-wider">{t('PRESETS')}</h2>
        <button onClick={handleAddPreset} className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white transition-colors p-0.5 rounded-md hover:bg-slate-100 dark:hover:bg-[#252830] cursor-pointer" title={t('Add Preset')}>
          <Plus className="w-3.5 h-3.5" strokeWidth={2.2} />
        </button>
      </div>
      
      <div className="flex flex-col text-[11.5px] text-slate-700 dark:text-slate-200 py-2 px-2 space-y-2">
        {state.scenes.map((scene, index) => {
          const isActive = activeScene?.id === scene.id;
          const isEditing = editingSceneId === scene.id;
          const hasVisibleLayer = scene.sources.some((s) => s.visible);

          return (
            <div key={scene.id} className="flex flex-col">
              {/* Preset Thumbnail Card */}
              <div
                data-preset-box={scene.id}
                onClick={() => dispatch({ type: 'SELECT_SCENE', payload: { id: scene.id } })}
                className={`group flex flex-col rounded-lg cursor-pointer transition-all relative overflow-visible border ${
                  isActive
                    ? 'border-[#0088FF] dark:border-[#00C4CC] bg-[#EEF0FF]/60 dark:bg-[#23262B] shadow-sm ring-1 ring-[#0088FF]/30 dark:ring-[#00C4CC]/30'
                    : 'border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#1E2025] hover:border-slate-300 dark:hover:border-slate-500'
                }`}
              >
                {/* Live 16:9 Thumbnail Preview */}
                <div className="relative w-full aspect-video rounded-t-[7px] overflow-hidden bg-[#0E1117]">
                  {!hasVisibleLayer ? (
                    <TvStaticCanvas
                      data-testid="empty-preset-thumb"
                      className="absolute inset-0 w-full h-full pointer-events-none"
                    />
                  ) : (
                    <canvas
                      data-preset-canvas={scene.id}
                      width={320}
                      height={180}
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                    />
                  )}

                  {/* Preset Number Badge */}
                  <div
                    className={`absolute top-1 left-1 text-[10px] font-bold leading-none px-1.5 py-0.5 rounded z-10 ${
                      isActive
                        ? 'bg-[#0088FF] dark:bg-[#00C4CC] text-white dark:text-[#111315]'
                        : 'bg-black/65 text-white'
                    }`}
                  >
                    {index + 1}
                  </div>
                </div>

                {/* Card Footer: Name + Rename / More menu */}
                <div className="flex items-center gap-1 px-2 py-1.5 min-w-0">
                  {isEditing ? (
                    <input
                      autoFocus
                      className="flex-1 min-w-0 bg-white dark:bg-[#141518] border border-[#0088FF] dark:border-[#00C4CC] px-1.5 py-0.5 rounded text-[11.5px] outline-none text-slate-800 dark:text-slate-100"
                      value={editName}
                      onChange={e => setEditName(e.target.value)}
                      onBlur={() => saveEdit(scene.id)}
                      onKeyDown={e => {
                        if (e.key === 'Enter') saveEdit(scene.id);
                        if (e.key === 'Escape') setEditingSceneId(null);
                      }}
                      onClick={e => e.stopPropagation()}
                    />
                  ) : (
                    <span className={`flex-1 min-w-0 truncate text-[11.5px] ${isActive ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-700 dark:text-slate-200 font-medium'}`}>
                      {scene.name}
                    </span>
                  )}

                  {!isEditing && (
                    <div className={`relative flex items-center space-x-1 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity ${isActive || menuSceneId === scene.id ? 'opacity-100' : ''}`}>
                      <button
                        type="button"
                        onClick={(e) => startEditing(e, scene.id, scene.name)}
                        className="text-slate-500 hover:text-[#0088FF] dark:hover:text-[#00C4CC] p-0.5 rounded transition-colors cursor-pointer"
                        title={t('Rename Preset')}
                        aria-label={t('Rename Preset')}
                      >
                        <Pencil className="w-3 h-3" strokeWidth={1.75} />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenuSceneId(menuSceneId === scene.id ? null : scene.id);
                        }}
                        className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                          isActive ? 'bg-[#DCE0FA] hover:bg-[#CBD2F8] text-slate-700 dark:bg-[#2F333B] dark:hover:bg-[#3A3F49] dark:text-slate-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-[#23262B] dark:hover:bg-[#2F333B] dark:text-slate-300'
                        }`}
                        title={t('More options')}
                        aria-label={t('More options')}
                      >
                        <MoreHorizontal className="w-3 h-3" strokeWidth={2} />
                      </button>

                      {menuSceneId === scene.id && (
                        <div
                          ref={menuRef}
                          onClick={(e) => e.stopPropagation()}
                          className="absolute right-0 top-full mt-1 w-32 bg-white dark:bg-[#1E2028] border border-slate-200 dark:border-[#2E323D] rounded-lg shadow-lg py-1 z-40 text-[12px]"
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              setMenuSceneId(null);
                              startEditing(e, scene.id, scene.name);
                            }}
                            className="w-full text-left px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-[#2A2D34] text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            {t('Rename')}
                          </button>
                          <button
                            type="button"
                            disabled={state.scenes.length <= 1}
                            onClick={(e) => {
                              setMenuSceneId(null);
                              deletePreset(e, scene.id, scene.name);
                            }}
                            className={`w-full text-left px-3 py-1.5 ${
                              state.scenes.length <= 1
                                ? 'text-slate-300 dark:text-slate-600 cursor-not-allowed'
                                : 'hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 cursor-pointer'
                            }`}
                          >
                            {t('Delete')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
              
              {/* Children of Preset */}
              {isActive && (
                <div className="flex flex-col py-1.5 mt-1 border-b border-slate-100 dark:border-[#2A2D34] space-y-0.5">
                  {/* Add New Layer Row */}
                  <div 
                    className="layer-add-btn flex items-center pl-2 pr-2 py-1.5 rounded hover:bg-slate-50 dark:hover:bg-[#23262B]/60 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300 transition-colors"
                    onClick={(e) => handleAddNewLayer(e, scene.id)}
                  >
                    <div className="w-3.5 h-3.5 mr-1.5 border-[1.5px] border-[#4F46E5] dark:border-[#00C4CC] rounded-[4px] flex items-center justify-center text-[#4F46E5] dark:text-[#00C4CC] bg-indigo-50/40 dark:bg-cyan-500/10">
                      <Plus className="w-2.5 h-2.5" strokeWidth={2.5} />
                    </div>
                    <span>{t('Add new layer')}</span>
                  </div>
                  
                  {/* Layers List */}
                  {[...scene.sources].filter(s => !['lower-third', 'blur', 'draw', 'text', 'time'].includes(s.type)).sort((a, b) => b.zIndex - a.zIndex).map(source => (
                    <div 
                      key={source.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSource?.(source.id);
                      }}
                      className={`group flex items-center pl-4 pr-2 py-1.5 rounded cursor-pointer transition-colors ${
                        selectedSourceId === source.id 
                          ? 'bg-slate-200/50 dark:bg-[#252830] text-[#0088FF] dark:text-[#00C4CC] font-medium' 
                          : 'hover:bg-slate-100 dark:hover:bg-[#23262B]/60 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {getSourceIcon(source.type)}
                      <span className="truncate flex-1">{source.name}</span>
                      
                      {/* Hover actions for source */}
                      <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button 
                          type="button"
                          onClick={(e) => toggleLock(e, scene.id, source.id, !!source.locked)}
                          className={`p-0.5 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer ${source.locked ? 'text-slate-500' : 'text-slate-400'}`}
                          title={source.locked ? t('Unlock layer') : t('Lock layer')}
                        >
                          {source.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button 
                          type="button"
                          onClick={(e) => deleteSource(e, scene.id, source.id)}
                          className="text-slate-400 hover:text-red-500 p-0.5 cursor-pointer"
                          title={t('Delete layer')}
                        >
                          <XCircle className="w-4 h-4 fill-current text-white" strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {pendingDeleteScene && createPortal(
        <div
          data-testid="confirm-delete-active-preset"
          className="fixed inset-0 z-[9999] bg-black/50 flex items-center justify-center p-4"
          onClick={() => setPendingDeleteScene(null)}
        >
          <div
            className="w-full max-w-sm rounded-xl bg-white dark:bg-[#1E2028] border border-slate-200 dark:border-[#2E323D] shadow-2xl p-4 text-slate-800 dark:text-slate-100"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold mb-1.5">
              {t('Delete active preset?')}
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 mb-4 leading-relaxed">
              {isRecording && isStreaming
                ? `"${pendingDeleteScene.name}" is currently live while recording and streaming. Deleting it will switch output to another preset immediately.`
                : isRecording
                  ? `"${pendingDeleteScene.name}" is currently active while recording. Deleting it will switch recording output to another preset immediately.`
                  : `"${pendingDeleteScene.name}" is currently active while streaming. Deleting it will switch stream output to another preset immediately.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteScene(null)}
                className="h-8 px-3 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-[#2A2D37] dark:hover:bg-[#353946] text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                data-testid="confirm-delete-preset-btn"
                onClick={confirmDeletePreset}
                className="h-8 px-3 rounded-lg text-xs font-semibold bg-red-500 hover:bg-red-600 text-white cursor-pointer"
              >
                {t('Delete Preset')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </PanelContainer>
  );
};

