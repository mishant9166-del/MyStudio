import React, { useState, useEffect, useRef } from 'react';
import { PanelContainer } from '../ui/PanelComponents';
import { 
  Plus, MapPin, Pencil, MoreHorizontal, XCircle, Lock, Unlock,
  Image as ImageIcon, FileText, Video, Monitor, Type, PlaySquare, Link2
} from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';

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

const PresetFolderIcon = ({ active }: { active: boolean }) => (
  <svg className="w-[18px] h-[18px] mr-2.5 shrink-0" viewBox="0 0 24 24" fill="none">
    {active ? (
      <>
        <path
          d="M3 7C3 5.89543 3.89543 5 5 5H9.17157C9.70201 5 10.2107 5.21071 10.5858 5.58579L12 7H19C20.1046 7 21 7.89543 21 9V17C21 18.1046 20.1046 19 19 19H5C3.89543 19 3 18.1046 3 17V7Z"
          className="fill-[#4338CA] dark:fill-[#00C4CC]"
        />
        <path d="M10.5 10.5L15.2 13L10.5 15.5V10.5Z" className="fill-white dark:fill-[#111315]" />
      </>
    ) : (
      <>
        <path
          d="M3 7C3 5.89543 3.89543 5 5 5H9.17157C9.70201 5 10.2107 5.21071 10.5858 5.58579L12 7H19C20.1046 7 21 7.89543 21 9V17C21 18.1046 20.1046 19 19 19H5C3.89543 19 3 18.1046 3 17V7Z"
          stroke="#64748B"
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
        <path d="M10.5 10.8L14.8 13L10.5 15.2V10.8Z" fill="#64748B" />
      </>
    )}
  </svg>
);

export const PresetsPanel = ({ selectedSourceId, onSelectSource }: Props) => {
  const { state, dispatch, activeScene } = useScenes();
  const { t } = useLanguage();
  const [editingSceneId, setEditingSceneId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [menuSceneId, setMenuSceneId] = useState<string | null>(null);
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
      window.dispatchEvent(new CustomEvent('open-source-menu', { detail: { x: rect.left, y: rect.bottom } }));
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

  const deletePreset = (e: React.MouseEvent, sceneId: string) => {
    e.stopPropagation();
    dispatch({ type: 'DELETE_SCENE', payload: { id: sceneId } });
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
      
      <div className="flex flex-col text-[11.5px] text-slate-700 dark:text-slate-200 py-1.5 space-y-0.5">
        {state.scenes.map(scene => {
          const isActive = activeScene?.id === scene.id;
          const isEditing = editingSceneId === scene.id;

          return (
            <div key={scene.id} className="flex flex-col">
              {/* Preset Header */}
              <div 
                onClick={() => dispatch({ type: 'SELECT_SCENE', payload: { id: scene.id } })}
                className={`group flex items-center cursor-pointer transition-all relative ${
                  isActive
                    ? 'mx-1.5 my-0.5 px-2 py-1.5 rounded-md bg-[#EEF0FF] dark:bg-[#23262B]'
                    : 'px-2.5 py-1.5 border-b border-slate-100/80 dark:border-[#2A2D34] hover:bg-slate-50 dark:hover:bg-[#23262B]/60'
                }`}
              >
                {isActive && <div className="absolute left-0 top-1 bottom-1 w-[4px] rounded-l-xl bg-[#3B49DF] dark:bg-[#00C4CC]"></div>}
                <PresetFolderIcon active={isActive} />
                
                {isEditing ? (
                  <input
                    autoFocus
                    className="flex-1 bg-white border border-[#4F46E5] px-2 py-0.5 rounded text-[13px] outline-none text-slate-800"
                    value={editName}
                    onChange={e => setEditName(e.target.value)}
                    onBlur={() => saveEdit(scene.id)}
                    onKeyDown={e => e.key === 'Enter' && saveEdit(scene.id)}
                    onClick={e => e.stopPropagation()}
                  />
                ) : (
                  <span className={`flex-1 truncate text-[11.5px] ${isActive ? 'text-slate-900 dark:text-white font-semibold' : 'text-slate-700 dark:text-slate-200 font-medium'}`}>
                    {scene.name}
                  </span>
                )}

                {/* Edit / More actions */}
                {!isEditing && (
                  <div className={`relative flex items-center space-x-1.5 opacity-0 group-hover:opacity-100 transition-opacity ${isActive || menuSceneId === scene.id ? 'opacity-100' : ''}`}>
                    <button 
                      onClick={(e) => startEditing(e, scene.id, scene.name)}
                      className="text-slate-500 hover:text-[#4338CA] p-1 rounded-md transition-colors"
                      title={t('Rename Preset')}
                    >
                      <Pencil className="w-3.5 h-3.5" strokeWidth={1.75} />
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuSceneId(menuSceneId === scene.id ? null : scene.id);
                      }}
                      className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${
                        isActive ? 'bg-[#DCE0FA] hover:bg-[#CBD2F8] text-slate-700 dark:bg-[#2F333B] dark:hover:bg-[#3A3F49] dark:text-slate-200' : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-[#23262B] dark:hover:bg-[#2F333B] dark:text-slate-300'
                      }`}
                      title={t('More options')}
                    >
                      <MoreHorizontal className="w-3 h-3" strokeWidth={2} />
                    </button>

                    {menuSceneId === scene.id && (
                      <div
                        ref={menuRef}
                        onClick={(e) => e.stopPropagation()}
                        className="absolute right-0 top-full mt-1 w-32 bg-white border border-slate-200 rounded-lg shadow-lg py-1 z-40 text-[12px]"
                      >
                        <button
                          onClick={(e) => {
                            setMenuSceneId(null);
                            startEditing(e, scene.id, scene.name);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-slate-50 dark:hover:bg-[#2A2D34] text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          {t('Rename')}
                        </button>
                        <button
                          onClick={(e) => {
                            setMenuSceneId(null);
                            deletePreset(e, scene.id);
                          }}
                          className="w-full text-left px-3 py-1.5 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 cursor-pointer"
                        >
                          {t('Delete')}
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
              
              {/* Children of Preset */}
              {isActive && (
                <div className="flex flex-col py-1.5 border-b border-slate-100 dark:border-[#2A2D34] space-y-0.5">
                  {/* Add New Layer Row */}
                  <div 
                    className="layer-add-btn flex items-center pl-7 pr-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-[#23262B]/60 cursor-pointer text-[11px] text-slate-600 dark:text-slate-300 transition-colors"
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
                      className={`group flex items-center pl-10 pr-4 py-1.5 cursor-pointer transition-colors ${
                        selectedSourceId === source.id 
                          ? 'bg-slate-200/50 text-[#00B4FF] font-medium' 
                          : 'hover:bg-slate-100 text-slate-500'
                      }`}
                    >
                      {getSourceIcon(source.type)}
                      <span className="truncate flex-1">{source.name}</span>
                      
                      {/* Hover actions for source */}
                      <div className="flex items-center space-x-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={(e) => toggleLock(e, scene.id, source.id, !!source.locked)}
                          className={`p-0.5 hover:text-slate-600 ${source.locked ? 'text-slate-500' : 'text-slate-400'}`}
                          title={source.locked ? t('Unlock layer') : t('Lock layer')}
                        >
                          {source.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button 
                          onClick={(e) => deleteSource(e, scene.id, source.id)}
                          className="text-slate-400 hover:text-red-500 p-0.5"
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
    </PanelContainer>
  );
};

