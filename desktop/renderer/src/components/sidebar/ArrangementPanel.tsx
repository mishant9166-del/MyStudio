import React, { useState } from 'react';
import { PanelContainer, PanelSection } from '../ui/PanelComponents';
import { useLanguage } from '../../context/LanguageContext';

export const ArrangementPanel = () => {
  const { t } = useLanguage();
  const [presetAudio, setPresetAudio] = useState(true);

  return (
    <PanelContainer>
      <PanelSection 
        title={t('Preset Audio')} 
        toggle={presetAudio} 
        onToggle={setPresetAudio} 
        headerRight={
          <div className="text-orange-400 w-3 h-3 grid grid-cols-2 gap-[1px]">
            <div className="bg-current rounded-sm"></div>
            <div className="bg-current rounded-sm"></div>
            <div className="bg-current rounded-sm"></div>
            <div className="bg-current rounded-sm"></div>
          </div>
        } 
      />
    </PanelContainer>
  );
};
