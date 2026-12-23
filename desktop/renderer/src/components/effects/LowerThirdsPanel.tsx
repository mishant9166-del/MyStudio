import React, { useState, useRef, useEffect } from 'react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { X, ChevronDown /*, Edit2 */ } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import type { LowerThirdSource } from '../../../../../shared/types';
import { v4 as uuidv4 } from 'uuid';
// import { LowerThirdEditor } from './LowerThirdEditor';
import { LOWER_THIRD_THEMES, renderThemePreview } from './LowerThirdTemplates';

export const LowerThirdsPanel = () => {
  const { activeScene, dispatch } = useScenes();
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
        <div className="p-4 text-slate-400 text-[13px]">No scene selected.</div>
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
      <PanelSection title="Lower Thirds">
        <div className="flex flex-col space-y-3" ref={dropdownContainerRef}>
          {lowerThirds.map((lt, index) => {
            const isDropdownOpen = openDropdownId === lt.id;
            const titleAtLimit = (lt.title || '').length >= 42;
            const subtitleAtLimit = (lt.subtitle || '').length >= 52;
            const displayLabel = `Lower Third ${index + 1}`;

            return (
              <div key={lt.id} className="border border-slate-200 rounded-[6px] bg-white shadow-sm">
                {/* Card Header */}
                <div className="flex items-center justify-between px-3 py-2 border-b border-slate-100 bg-slate-50/70 rounded-t-[6px]">
                  <span className="text-slate-600 text-[12.5px] font-semibold truncate max-w-[130px]">
                    {displayLabel}
                  </span>
                  <div className="flex items-center space-x-2">
                    {/* Edit button commented out for now
                    <button type="button" onClick={() => handleEdit(lt)} className="text-slate-400 hover:text-[#00B4FF] transition-colors" title="Edit">
                      <Edit2 className="w-3 h-3" strokeWidth={2.5} />
                    </button>
                    */}
                    <button
                      type="button"
                      onClick={() => updateSource(lt.id, { visible: !lt.visible })}
                      className={`w-8 h-4 rounded-full relative transition-colors duration-200 cursor-pointer shrink-0 ${
                        lt.visible ? 'bg-[#00B4FF]' : 'bg-slate-300'
                      }`}
                      title="Toggle Visibility"
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                          lt.visible ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeSource(lt.id)}
                      className="w-4 h-4 rounded-full bg-[#ff6b6b] hover:bg-[#ef4444] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      title="Delete"
                    >
                      <X className="w-2.5 h-2.5" strokeWidth={3} />
                    </button>
                  </div>
                </div>

                {/* Card Body */}
                <div className="p-3 flex flex-col space-y-2.5">
                  {/* Title Input */}
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11.5px] font-medium text-slate-600">Title</label>
                      <span className={`text-[11px] font-medium tabular-nums ${titleAtLimit ? 'text-red-500' : 'text-slate-400'}`}>
                        {(lt.title || '').length}/42
                      </span>
                    </div>
                    <input
                      type="text"
                      maxLength={42}
                      placeholder="Enter title..."
                      className="w-full border border-slate-200 rounded-[4px] px-2.5 py-1.5 text-[12.5px] text-slate-700 bg-white focus:outline-none focus:border-[#00B4FF] transition-colors"
                      value={lt.title || ''}
                      onChange={e => updateSource(lt.id, { title: e.target.value })}
                    />
                  </div>

                  {/* Subtitle Input */}
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11.5px] font-medium text-slate-600">Subtitle</label>
                      <span className={`text-[11px] font-medium tabular-nums ${subtitleAtLimit ? 'text-red-500' : 'text-slate-400'}`}>
                        {(lt.subtitle || '').length}/52
                      </span>
                    </div>
                    <textarea
                      maxLength={52}
                      placeholder="Enter subtitle..."
                      className="w-full border border-slate-200 rounded-[4px] px-2.5 py-1.5 text-[12.5px] leading-[1.35] text-slate-700 bg-white focus:outline-none focus:border-[#00B4FF] transition-colors h-[58px] resize-none"
                      value={lt.subtitle || ''}
                      onChange={e => updateSource(lt.id, { subtitle: e.target.value })}
                    />
                  </div>

                  {/* Theme Selector Dropdown */}
                  <div className="relative pt-0.5">
                    <button
                      type="button"
                      onClick={() => setOpenDropdownId(isDropdownOpen ? null : lt.id)}
                      className={`w-full bg-[#343d46] hover:bg-[#3d4752] border rounded-[5px] px-1.5 py-1 flex items-center justify-between cursor-pointer transition-colors ${
                        isDropdownOpen ? 'border-[#00B4FF]' : 'border-slate-300'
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
                      <div className="absolute left-0 right-0 top-full mt-1 bg-[#313a43] border border-[#46515c] rounded-[4px] shadow-xl py-1 z-50 space-y-0.5 max-h-72 overflow-y-auto">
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
                              className={`w-full px-2 py-1 flex items-center transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-[#535d67]'
                                  : 'bg-transparent hover:bg-[#424c56]'
                              }`}
                              title={theme.name}
                            >
                              {renderThemePreview(theme.id)}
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
            <div className="text-center py-6 text-slate-400 text-[12.5px] border-2 border-dashed border-slate-200 rounded-[6px]">
              No lower thirds added yet.
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleAdd}
          className="w-full mt-3 py-2 bg-[#00B4FF] hover:bg-[#009ce0] text-white text-[13px] font-medium rounded-[4px] shadow-sm transition-colors cursor-pointer"
        >
          Add a new Lower Third
        </button>
      </PanelSection>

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
