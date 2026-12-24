import React, { useState, useRef, useEffect } from 'react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { X, ChevronDown, GripVertical, Plus, Check /*, Edit2 */ } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import type { LowerThirdSource } from '../../../../../shared/types';
import { v4 as uuidv4 } from 'uuid';
// import { LowerThirdEditor } from './LowerThirdEditor';
import { LOWER_THIRD_THEMES, renderThemePreview } from './LowerThirdTemplates';

export const LowerThirdsPanel = () => {
  const { activeScene, dispatch } = useScenes();
  const { t } = useLanguage();
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const dropdownContainerRef = useRef<HTMLDivElement | null>(null);

  /* Edit modal state commented out for now to keep workflow fast
  const [editingSourceId, setEditingSourceId] = useState<string | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [originalSnapshot, setOriginalSnapshot] = useState<LowerThirdSource | null>(null);
  */

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownContainerRef.current && !dropdownContainerRef.current.contains(event.target as Node)) {
        setOpenDropdownId(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!activeScene) {
    return (
      <PanelContainer>
        <div className="p-4 text-slate-400 text-[13px]">{t('No scene selected.')}</div>
      </PanelContainer>
    );
  }

  const lowerThirds = activeScene.sources.filter((s): s is LowerThirdSource => s.type === 'lower-third');

  const handleAdd = () => {
    const newSource: LowerThirdSource = {
      id: uuidv4(),
      type: 'lower-third',
      name: `Lower Third ${lowerThirds.length + 1}`,
      visible: true,
      isShowing: true,
      locked: false,
      zIndex: 10,
      opacity: 1,
      title: 'Title',
      subtitle: 'Subtitle',
      theme: LOWER_THIRD_THEMES[0].id,
      transform: { x: 0, y: 580, width: 1920, height: 600, rotation: 0 },
      crop: { left: 0, right: 0, top: 0, bottom: 0 }
    };
    dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: newSource } });
    /* Modal editor disabled for now
    setIsCreatingNew(true);
    setEditingSourceId(newSource.id);
    */
  };

  /* Modal edit handler commented out for now
  const handleEdit = (lt: LowerThirdSource) => {
    setOriginalSnapshot(JSON.parse(JSON.stringify(lt)));
    setEditingSourceId(lt.id);
    setIsCreatingNew(false);
  };
  */

  const updateSource = (sourceId: string, updates: Partial<LowerThirdSource>) => {
    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId, updates } });
  };

  const removeSource = (sourceId: string) => {
    if (openDropdownId === sourceId) setOpenDropdownId(null);
    dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId } });
    const remaining = lowerThirds.filter(item => item.id !== sourceId);
    remaining.forEach((item, idx) => {
      const nextName = `Lower Third ${idx + 1}`;
      if (item.name !== nextName) {
        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: item.id, updates: { name: nextName } } });
      }
    });
  };

  return (
    <PanelContainer>
      <div className="p-2.5 flex flex-col space-y-2.5" ref={dropdownContainerRef}>
        <h2 className="text-[12.5px] font-semibold tracking-tight text-slate-900 dark:text-white px-0.5 pt-0.5">
          {t('Lower Thirds')}
        </h2>

        <div className="flex flex-col space-y-2.5">
          {lowerThirds.map((lt, index) => {
            const isDropdownOpen = openDropdownId === lt.id;
            const titleAtLimit = (lt.title || '').length >= 42;
            const subtitleAtLimit = (lt.subtitle || '').length >= 52;
            const displayLabel = `${t('Lower Thirds')} ${index + 1}`;

            return (
              <div key={lt.id} className="border border-slate-200 dark:border-[#2A2D34] rounded-lg bg-white dark:bg-[#1B1D21]">
                {/* Card Header */}
                <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-100 dark:border-[#2A2D34]">
                  <div className="flex items-center gap-1 min-w-0">
                    <GripVertical className="w-3 h-3 text-slate-300 dark:text-slate-600 shrink-0" />
                    <span className="text-slate-800 dark:text-slate-100 text-[11px] font-semibold truncate">
                      {displayLabel}
                    </span>
                  </div>
                  <div className="flex items-center space-x-1.5">
                    <button
                      type="button"
                      onClick={() => updateSource(lt.id, { visible: !lt.visible })}
                      className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 cursor-pointer shrink-0 ${
                        lt.visible ? 'bg-[#0088FF] dark:bg-[#00C4CC]' : 'bg-slate-300 dark:bg-slate-600'
                      }`}
                      title={t('Toggle Visibility')}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                          lt.visible ? 'translate-x-2.5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSource(lt.id)}
                      className="w-3.5 h-3.5 rounded-full bg-[#ff5f5f] hover:bg-[#ef4444] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title={t('Delete')}
                    >
                      <X className="w-2 h-2" strokeWidth={2.75} />
                    </button>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-2.5 flex flex-col space-y-2.5">
                  {/* Title Input */}
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-200">{t('Title')}</label>
                      <span className={`text-[10px] font-medium tabular-nums ${titleAtLimit ? 'text-red-500' : 'text-slate-400'}`}>
                        {(lt.title || '').length}/42
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={42}
                      placeholder={t('Enter title...')}
                      className="w-full h-6 border border-slate-200 dark:border-[#2F333B] rounded-md px-2 text-[11px] text-slate-800 dark:text-slate-100 bg-white dark:bg-[#23262B] focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC] transition-colors"
                      value={lt.title || ''}
                      onChange={e => updateSource(lt.id, { title: e.target.value })}
                    />
                  </div>

                  {/* Subtitle Input */}
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-200">{t('Subtitle')}</label>
                      <span className={`text-[10px] font-medium tabular-nums ${subtitleAtLimit ? 'text-red-500' : 'text-slate-400'}`}>
                        {(lt.subtitle || '').length}/52
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={52}
                      placeholder={t('Enter subtitle...')}
                      className="w-full h-6 border border-slate-200 dark:border-[#2F333B] rounded-md px-2 text-[11px] text-slate-800 dark:text-slate-100 bg-white dark:bg-[#23262B] focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC] transition-colors"
                      value={lt.subtitle || ''}
                      onChange={e => updateSource(lt.id, { subtitle: e.target.value })}
                    />
                  </div>

                  {/* Theme Selector Dropdown */}
                  <div className="relative pt-0.5">
                    <label className="block text-[10.5px] font-semibold text-slate-800 dark:text-slate-200 mb-1">{t('Style')}</label>
                    <button
                      type="button"
                      onClick={() => setOpenDropdownId(isDropdownOpen ? null : lt.id)}
                      className={`w-full bg-[#2C3A47] hover:bg-[#354655] border rounded-lg px-2 py-1.5 flex items-center justify-between cursor-pointer transition-colors ${
                        isDropdownOpen ? 'border-[#0088FF] dark:border-[#00C4CC]' : 'border-[#3B4A58]'
                      }`}
                      title="Select Lower Third Theme"
                    >
                      <div className="flex-1 min-w-0 pr-1.5">
                        {renderThemePreview(lt.theme)}
                      </div>
                      <ChevronDown
                        className={`w-4 h-4 text-slate-200 shrink-0 transition-transform duration-150 ${
                          isDropdownOpen ? 'rotate-180' : ''
                        }`}
                        strokeWidth={2.5}
                      />
                    </button>

                    {isDropdownOpen && (
                      <div className="absolute left-0 right-0 top-full mt-1.5 bg-[#2A3642] border border-[#3E4C5A] rounded-xl shadow-2xl p-1.5 z-50 space-y-1 max-h-72 overflow-y-auto scrollbar-thin animate-dropdown-in">
                        {LOWER_THIRD_THEMES.map(theme => {
                          const isSelected = lt.theme === theme.id;
                          return (
                            <button
                              key={theme.id}
                              type="button"
                              onClick={() => {
                                updateSource(lt.id, { theme: theme.id });
                                setOpenDropdownId(null);
                              }}
                              className={`w-full px-1.5 py-1 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer border ${
                                isSelected
                                  ? 'border-[#0088FF] dark:border-[#00C4CC] bg-[#334250]'
                                  : 'border-transparent bg-transparent hover:bg-[#384756]'
                              }`}
                              title={theme.name}
                            >
                              <div className="flex-1 min-w-0">
                                {renderThemePreview(theme.id)}
                              </div>
                              {isSelected && (
                                <span className="w-4 h-4 rounded-full bg-[#0088FF] dark:bg-[#00C4CC] text-white dark:text-[#111315] flex items-center justify-center shrink-0">
                                  <Check className="w-2.5 h-2.5" strokeWidth={3} />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {lowerThirds.length === 0 && (
            <div className="text-center py-6 text-slate-400 text-[12.5px] border-2 border-dashed border-slate-200 dark:border-[#2A2D34] rounded-xl">
              {t('No lower thirds added yet.')}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleAdd}
          className="w-full py-1 h-6 bg-[#0099FF] hover:bg-[#0084E0] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] text-[10.5px] font-semibold rounded-md shadow-sm transition-all active:scale-[0.98] cursor-pointer flex items-center justify-center gap-1"
        >
          <Plus className="w-2.5 h-2.5" strokeWidth={2.5} />
          <span>{t('Add Lower Third')}</span>
        </button>
      </div>

      <div className="h-24" />

      {/* Edit Modal commented out for now
      {editingSourceId && (
        <LowerThirdEditor
          sourceId={editingSourceId}
          isNew={isCreatingNew}
          onSave={() => {
            setEditingSourceId(null);
            setIsCreatingNew(false);
            setOriginalSnapshot(null);
          }}
          onCancel={() => {
            if (isCreatingNew) {
              removeSource(editingSourceId);
            } else if (originalSnapshot) {
              updateSource(editingSourceId, originalSnapshot);
            }
            setEditingSourceId(null);
            setIsCreatingNew(false);
            setOriginalSnapshot(null);
          }}
          onClose={() => {
            if (isCreatingNew) {
              removeSource(editingSourceId);
            } else if (originalSnapshot) {
              updateSource(editingSourceId, originalSnapshot);
            }
            setEditingSourceId(null);
            setIsCreatingNew(false);
            setOriginalSnapshot(null);
          }}
        />
      )}
      */}
    </PanelContainer>
  );
};
