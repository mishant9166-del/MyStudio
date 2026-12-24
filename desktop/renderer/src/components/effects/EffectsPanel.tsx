import React, { useState } from 'react';
import { PanelContainer, PanelSection, PanelDropdown, ColorDropdown } from '../ui/PanelComponents';
import { MousePointer2, Square, Undo, Redo, Move, Save, Folder, Eraser, PaintBucket, PenTool, Stamp, Circle, AlignLeft, AlignCenter, AlignRight, Underline, Strikethrough } from 'lucide-react';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import { v4 as uuidv4 } from 'uuid';
import type { TextSource, DrawSource, BlurSource } from '../../../../../shared/types';

const MAIN_FONTS = ["Roboto", "Arial", "Times New Roman", "Open Sans", "Lato", "Montserrat"];
const OTHER_FONTS = [
  "Abril Fatface", "Anton", "Arial Black", "Barlow", "Bebas Neue", "Cabin", "Cinzel", 
  "Comic Sans MS", "Concert One", "Courgette", "Courier New", "Crete Round", "Dancing Script", 
  "Exo 2", "Fira Sans", "Fjalla One", "Georgia", "Heebo", "Impact", "Inconsolata", 
  "Indie Flower", "Josefin Sans", "Karla", "Libre Baskerville", "Lucida Console", 
  "Lucida Sans Unicode", "Merriweather", "Mukta", "Mulish", "Noto Sans", "Nunito", 
  "Oswald", "Pacifico", "Palatino Linotype", "Permanent Marker", "Playfair Display", 
  "Prompt", "PT Sans", "Quicksand", "Raleway", "Righteous", "Rubik", "Satisfy", 
  "Shadows Into Light", "Slabo 27px", "Source Sans Pro", "Tahoma", "Titillium Web", 
  "Trebuchet MS", "Varela Round", "Verdana", "Work Sans"
].sort();

const FONTS = [...MAIN_FONTS, ...OTHER_FONTS];

export const EffectsPanel = ({ selectedSourceId }: { selectedSourceId?: string | null }) => {
  const { activeScene, dispatch } = useScenes();
  const { t } = useLanguage();

  const textSource = (activeScene?.sources.find(s => s.id === selectedSourceId && s.type === 'text') as TextSource | undefined)
    || (activeScene?.sources.find(s => s.type === 'text') as TextSource | undefined);
  const drawSource = activeScene?.sources.find(s => s.type === 'draw') as DrawSource | undefined;
  const blurSource = activeScene?.sources.find(s => s.type === 'blur') as BlurSource | undefined;
  const textSources = activeScene?.sources.filter(s => s.type === 'text') as TextSource[] || [];
  const text = textSources.some(ts => ts.visible);
  const draw = drawSource ? drawSource.visible : false;
  const blur = blurSource ? blurSource.visible : false;

  const handleToggleText = (active: boolean) => {
    if (!activeScene) return;
    if (active) {
      if (textSource) {
        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: textSource.id, updates: { visible: true } } });
        setTimeout(() => window.dispatchEvent(new CustomEvent('select-source', { detail: textSource.id })), 50);
      } else {
        handleAddText();
      }
    } else {
      if (textSource) {
        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: textSource.id, updates: { visible: false } } });
      }
    }
  };

  const updateTextSource = (id: string, updates: Partial<TextSource>) => {
    if (activeScene) {
      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: id, updates } });
    }
  };

  const handleAddText = () => {
    if (!activeScene) return;
    const textCount = activeScene.sources.filter(s => s.type === 'text').length;
    const newY = Math.max(50, 1080 - 100 - (textCount * 110));
    
    const newSource: TextSource = {
      id: uuidv4(),
      type: 'text',
      name: `Text Overlay ${textCount + 1}`,
      visible: true,
      locked: false,
      zIndex: 100 + textCount,
      transform: { x: 50, y: newY, width: 1820, height: 100, rotation: 0 },
      crop: { top: 0, right: 0, bottom: 0, left: 0 },
      opacity: 1,
      text: 'Sample Text',
      fontSize: 14,
      fontFamily: 'Roboto',
      color: '#000000',
      backgroundColor: 'transparent',
      fontWeight: 'Regular',
      textAlign: 'center'
    };
    dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: newSource } });
    
    // Ensure we switch text toggle on if it was off
    if (!textCount) {
       // it's the first one, nothing extra needed.
    }
    setTimeout(() => window.dispatchEvent(new CustomEvent('select-source', { detail: newSource.id })), 50);
  };

  const handleClearFormatting = (id: string) => {
    if (activeScene) {
      updateTextSource(id, {
        fontFamily: 'Roboto',
        fontSize: 10,
        fontWeight: 'Regular',
        textAlign: 'center',
        textDecoration: 'none',
        color: '#000000',
        backgroundColor: 'transparent',
        scrollDirection: 'No Scrolling',
        scrollSpeed: 50,
        opacity: 1,
        transform: { x: 50, y: 1080 - 100, width: 1820, height: 100, rotation: 0 }
      });
    }
  };

  const handleToggleBlur = (active: boolean) => {
    if (!activeScene) return;
    if (active) {
      if (blurSource) {
        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: blurSource.id, updates: { visible: true } } });
      } else {
        const newSource: BlurSource = {
          id: uuidv4(),
          type: 'blur',
          name: 'Blur Effect',
          visible: true,
          locked: false,
          zIndex: 99,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
          opacity: 1,
          blurAmount: 10,
          paths: [],
          activeTool: 'pointer',
          activeSize: 30
        };
        dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: newSource } });
      }
    } else if (blurSource) {
      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: blurSource.id, updates: { visible: false } } });
    }
  };

  const handleToggleDraw = (active: boolean) => {
    if (!activeScene) return;
    if (active) {
      if (drawSource) {
        dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: drawSource.id, updates: { visible: true } } });
      } else {
        const newSource: DrawSource = {
          id: uuidv4(),
          type: 'draw',
          name: 'Draw Layer',
          visible: true,
          locked: false,
          zIndex: 101,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { top: 0, right: 0, bottom: 0, left: 0 },
          opacity: 1,
          paths: []
        };
        dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: newSource } });
      }
    } else if (drawSource) {
      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: drawSource.id, updates: { visible: false } } });
    }
  };

  // Local state for Draw tool settings
  const activeDrawTool = drawSource?.activeTool || 'pointer';
  const drawColor = drawSource?.activeColor || '#FF0000';
  const drawSize = drawSource?.activeSize || 5;

  const updateDrawSource = (updates: Partial<DrawSource>) => {
    if (activeScene && drawSource) {
      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: drawSource.id, updates } });
    }
  };

  const activeBlurTool = blurSource?.activeTool || 'pointer';
  const blurSize = blurSource?.activeSize || 30;

  const updateBlurSource = (updates: Partial<BlurSource>) => {
    if (activeScene && blurSource) {
      dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: blurSource.id, updates } });
    }
  };

  return (
    <PanelContainer>
      <PanelSection title={t('Blur')} toggle={blur} onToggle={handleToggleBlur}>
        <div className="flex flex-col space-y-3 mt-2">
          <div className="flex space-x-2">
            <button onClick={() => updateBlurSource({ activeTool: 'pointer' })} className={`w-8 h-8 flex items-center justify-center border rounded ${activeBlurTool === 'pointer' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}>
              <MousePointer2 className="w-4 h-4" />
            </button>
            <button onClick={() => updateBlurSource({ activeTool: 'pen' })} className={`w-8 flex items-center justify-center border rounded h-8 ${activeBlurTool === 'pen' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-500'}`}>
              <PenTool className="w-5 h-5" /> 
            </button>
            <button onClick={() => updateBlurSource({ activeTool: 'eraser' })} className={`w-8 h-8 flex items-center justify-center border rounded ${activeBlurTool === 'eraser' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}>
              <Eraser className="w-4 h-4" />
            </button>
            <button onClick={() => updateBlurSource({ paths: [] })} className="px-4 ml-6.5 mr-0 h-8 flex items-center justify-center bg-[#fff0f0] text-red-600 rounded text-[13px] hover:bg-[#ffe0e0] transition-colors">
              {t('Clear')}
            </button>
          </div>
          {activeBlurTool !== 'pointer' && (
            <div className="flex items-center space-x-3 pt-1">
              <span className="text-slate-500 text-[11px] w-12">{activeBlurTool === 'eraser' ? t('Eraser Size') : t('Brush Size')}</span>
              <input type="range" min="10" max="100" value={blurSize} onChange={e => updateBlurSource({ activeSize: parseInt(e.target.value) })} className="flex-1 h-1.5 bg-slate-200 rounded-full appearance-none accent-[#00B4FF]" />
              <span className="text-slate-500 text-[11px] w-8 text-right">{blurSize}px</span>
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection title={t('Draw')} toggle={draw} onToggle={handleToggleDraw} headerRight={<div className="flex space-x-2 mr-2 text-slate-400"><Undo onClick={(e) => { e.stopPropagation(); if (drawSource && drawSource.paths && drawSource.paths.length > 0) { updateDrawSource({ paths: drawSource.paths.slice(0, -1) }); } }} className="w-4 h-4 cursor-pointer hover:text-slate-600" /><Redo className="w-4 h-4 cursor-pointer hover:text-slate-600 opacity-50" /></div>}>
        <div className="flex flex-col space-y-3 mt-2">
          <div className="flex space-x-2">
            <button onClick={() => updateDrawSource({ activeTool: 'pointer' })} className={`w-8 h-8 flex items-center justify-center border rounded ${activeDrawTool === 'pointer' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}>
              <MousePointer2 className="w-4 h-4" />
            </button>
            <button className="w-8 h-8 flex items-center justify-center border border-slate-200 text-slate-400 rounded">
              <Move className="w-4 h-4" />
            </button>
            <div className="flex-1"></div>
            <button className="w-8 h-8 flex items-center justify-center border border-slate-200 text-slate-400 rounded">
              <Save className="w-4 h-4" />
            </button>
            <button className="w-8 h-8 flex items-center justify-center border border-slate-200 text-slate-400 rounded">
              <Folder className="w-4 h-4" />
            </button>
          </div>
          <div className="flex space-x-2">
            <button onClick={() => updateDrawSource({ activeTool: 'eraser' })} className={`w-8 h-8 flex items-center justify-center border rounded ${activeDrawTool === 'eraser' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}>
              <Eraser className="w-4 h-4" />
            </button>
            <button className="w-8 h-8 flex items-center justify-center border border-slate-200 text-slate-400 rounded">
              <PaintBucket className="w-4 h-4" />
            </button>
            <button onClick={() => updateDrawSource({ paths: [] })} className="flex-1 h-8 flex items-center justify-center bg-[#fff0f0] text-red-600 rounded text-[13px] hover:bg-[#ffe0e0] transition-colors">
              {t('Clear')}
            </button>
          </div>

          <div className="flex space-x-2 pt-1">
            <button onClick={() => updateDrawSource({ activeTool: 'pen' })} className={`flex-1 flex items-center justify-center border rounded h-8 ${activeDrawTool === 'pen' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-500'}`}>
              <PenTool className="w-4 h-4 mr-1" /><ChevronDown className="w-3 h-3" />
            </button>
            <button onClick={() => updateDrawSource({ activeTool: 'stamp' })} className={`flex-1 flex items-center justify-center border rounded h-8 ${activeDrawTool === 'stamp' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-500'}`}>
              <Stamp className="w-4 h-4 mr-1" /><ChevronDown className="w-3 h-3" />
            </button>
            <button onClick={() => updateDrawSource({ activeTool: 'circle' })} className={`flex-1 flex items-center justify-center border rounded h-8 ${activeDrawTool === 'circle' || activeDrawTool === 'square' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-500'}`}>
              <Circle className="w-4 h-4 mr-1" /><ChevronDown className="w-3 h-3" />
            </button>
          </div>

          {activeDrawTool !== 'pointer' && (
            <div className="flex items-center space-x-3 pt-1">
              <input type="range" min="1" max="50" value={drawSize} onChange={e => updateDrawSource({ activeSize: parseInt(e.target.value) })} className="flex-1 h-1.5 bg-slate-200 rounded-full appearance-none accent-[#00B4FF]" />
              <div className="w-20">
                <ColorDropdown value={drawColor} onChange={c => updateDrawSource({ activeColor: c })} position="top" />
              </div>
            </div>
          )}
        </div>
      </PanelSection>

      <PanelSection title={t('Text')} toggle={text} onToggle={handleToggleText}>
        <div className="flex flex-col space-y-3 mt-2">
          {textSources.map((txtSrc, index) => {
            const isSelected = selectedSourceId === txtSrc.id;
            return (
              <div key={txtSrc.id} className="-mx-4 border-y border-slate-200 bg-white overflow-hidden shadow-sm">
                <div 
                  className="flex justify-between items-center bg-slate-50 px-4 py-2 cursor-pointer hover:bg-slate-100 transition-colors"
                  onClick={() => window.dispatchEvent(new CustomEvent('select-source', { detail: txtSrc.id }))}
                >
                  <span className="font-medium text-[13px] text-slate-600">{t('Text')} {index + 1}</span>
                  <div className="flex items-center space-x-2">
                     <button type="button" onClick={(e) => { e.stopPropagation(); dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene!.id, sourceId: txtSrc.id, updates: { visible: !txtSrc.visible } } }) }} className={`w-6 h-3.5 rounded-full relative transition-colors ${txtSrc.visible ? 'bg-[#00B4FF]' : 'bg-slate-300'}`} title={t('Toggle Visibility')}>
                       <div className={`absolute top-[2px] left-[2px] w-2.5 h-2.5 rounded-full bg-white transition-transform ${txtSrc.visible ? 'translate-x-2.5' : 'translate-x-0'}`}></div>
                     </button>
                     <button onClick={(e) => { e.stopPropagation(); dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene!.id, sourceId: txtSrc.id } }); }} className="text-white bg-red-400 hover:bg-red-500 rounded-full p-0.5 transition-colors">
                       <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                     </button>
                  </div>
                </div>
                
                {isSelected && (
                  <div className="px-4 py-3 border-t border-slate-200 flex flex-col space-y-2">
                    <PanelDropdown 
                      value={txtSrc.fontFamily || 'Roboto'} 
                      options={FONTS} 
                      onChange={val => updateTextSource(txtSrc.id, { fontFamily: val })}
                    />
                    <div className="flex space-x-2">
                      <div className="w-24">
                        <PanelDropdown 
                          value={txtSrc.fontSize?.toString() || '48'} 
                          options={['6', '7', '8', '9', '10', '11', '12', '14', '16', '18', '20', '22', '24', '26', '28', '36', '48', '72']} 
                          onChange={val => updateTextSource(txtSrc.id, { fontSize: parseInt(val) })}
                        />
                      </div>
                      <div className="flex-1">
                        <PanelDropdown 
                          value={txtSrc.fontWeight || 'Regular'} 
                          options={['Bold', 'Italic', 'Light', 'Medium', 'Regular']} 
                          onChange={val => updateTextSource(txtSrc.id, { fontWeight: val })}
                        />
                      </div>
                    </div>
                    
                    <div className="flex space-x-2 pt-1">
                      <button onClick={() => updateTextSource(txtSrc.id, { textAlign: 'left' })} className={`w-8 h-8 flex items-center justify-center border rounded ${txtSrc.textAlign === 'left' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}><AlignLeft className="w-4 h-4" /></button>
                      <button onClick={() => updateTextSource(txtSrc.id, { textAlign: 'center' })} className={`w-8 h-8 flex items-center justify-center border rounded ${txtSrc.textAlign === 'center' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}><AlignCenter className="w-4 h-4" /></button>
                      <button onClick={() => updateTextSource(txtSrc.id, { textAlign: 'right' })} className={`w-8 h-8 flex items-center justify-center border rounded ${txtSrc.textAlign === 'right' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}><AlignRight className="w-4 h-4" /></button>
                      <button onClick={() => updateTextSource(txtSrc.id, { textDecoration: txtSrc.textDecoration === 'underline' ? 'none' : 'underline' })} className={`w-8 h-8 flex items-center justify-center border rounded ${txtSrc.textDecoration === 'underline' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}><Underline className="w-4 h-4" /></button>
                      <button onClick={() => updateTextSource(txtSrc.id, { textDecoration: txtSrc.textDecoration === 'line-through' ? 'none' : 'line-through' })} className={`w-8 h-8 flex items-center justify-center border rounded ${txtSrc.textDecoration === 'line-through' ? 'border-[#00B4FF] bg-[#e6f7ff] text-[#00B4FF]' : 'border-slate-200 text-slate-400'}`}><Strikethrough className="w-4 h-4" /></button>
                    </div>

                    <div className="flex space-x-2 pt-1 items-center">
                      <div className="w-14">
                        <ColorDropdown 
                          value={txtSrc.color || '#000000'} 
                          onChange={val => updateTextSource(txtSrc.id, { color: val })} 
                          iconType="text"
                        />
                      </div>
                      <div className="w-14">
                        <ColorDropdown 
                          value={txtSrc.backgroundColor || 'transparent'} 
                          onChange={val => updateTextSource(txtSrc.id, { backgroundColor: val })} 
                          iconType="background"
                          align="center"
                        />
                      </div>
                      <div className="flex-1"></div>
                      <button 
                        onClick={() => handleClearFormatting(txtSrc.id)}
                        className="w-8 h-8 flex items-center justify-center border border-slate-200 text-slate-400 hover:text-[#00B4FF] hover:border-[#00B4FF] rounded transition-colors"
                        title={t('Clear Formatting')}
                      >
                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M4 7V4h14v3"/>
                          <path d="M11 4v16"/>
                          <line x1="4" y1="4" x2="20" y2="20"/>
                        </svg>
                      </button>
                    </div>

                    <div className="flex items-center space-x-3 pt-1">
                      <div className="w-32">
                        <PanelDropdown 
                          value={txtSrc.scrollDirection === 'None' ? 'No Scrolling' : (txtSrc.scrollDirection || 'No Scrolling')} 
                          options={['No Scrolling', 'Left to right', 'Right to left', 'Top to bottom', 'Bottom to top']} 
                          onChange={val => updateTextSource(txtSrc.id, { scrollDirection: val as any })}
                        />
                      </div>
                      <input 
                        type="range" 
                        min="10" max="1300" 
                        value={txtSrc.scrollSpeed || 50}
                        onChange={e => updateTextSource(txtSrc.id, { scrollSpeed: parseInt(e.target.value) })}
                        className="w-[70px] h-0.5 bg-slate-200 rounded-full appearance-none accent-[#00B4FF] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-2 [&::-webkit-slider-thumb]:h-2 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00B4FF]" 
                      />
                    </div>

                    <textarea 
                      className="w-full h-24 mt-2 p-2 border border-slate-200 rounded resize-none focus:outline-none focus:border-[#00B4FF] text-slate-600"
                      value={txtSrc.text || ''}
                      onChange={e => updateTextSource(txtSrc.id, { text: e.target.value })}
                      placeholder={t('Enter text here...')}
                    ></textarea>
                  </div>
                )}
              </div>
            );
          })}
          
          <button 
            onClick={handleAddText}
            className="w-full py-2 bg-[#00B4FF] hover:bg-sky-400 text-white font-medium rounded transition-colors text-[13px] shadow-sm flex items-center justify-center"
          >
            {t('Add a new Text layer')}
          </button>
        </div>
      </PanelSection>
      
      <div className="h-8"></div>
    </PanelContainer>
  );
};

const ChevronDown = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
  </svg>
);
