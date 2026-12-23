import { Header } from './components/layout/Header';
import { MainLayout } from './components/layout/MainLayout';
import { ScenePanel } from './components/scenes/ScenePanel';
import { PreviewArea } from './components/preview/PreviewArea';
import { SourcePanel } from './components/sources/SourcePanel';
import { PropertiesPanel } from './components/sources/PropertiesPanel';
import { AudioMixer } from './components/audio/AudioMixer';
import { RecordingSettings } from './components/recording/RecordingSettings';
import { StreamingSettings } from './components/streaming/StreamingSettings';
import { PresetsPanel } from './components/sidebar/PresetsPanel';
import { EffectsPanel } from './components/effects/EffectsPanel';
import { TimePanel } from './components/time/TimePanel';
import { BackgroundPanel } from './components/effects/BackgroundPanel';
import { LowerThirdsPanel } from './components/effects/LowerThirdsPanel';
import { MagicEffectsPanel } from './components/effects/MagicEffectsPanel';
import { GalleryPanel } from './components/gallery/GalleryPanel';
import { ArrangementPanel } from './components/sidebar/ArrangementPanel';
import { Controls } from './components/controls/Controls';
import { SettingsModal } from './components/settings/SettingsModal';
import { AuthModal } from './components/auth/AuthModal';
import { SceneProvider } from './context/SceneContext';
import { AudioProvider } from './context/AudioContext';
import { RecordingProvider } from './context/RecordingContext';
import { StreamingProvider } from './context/StreamingContext';
import { VirtualCameraProvider } from './context/VirtualCameraContext';
import { FilterProvider } from './context/FilterContext';
import { TimeProvider } from './context/TimeContext';
import { useState, useEffect } from 'react';

type SidebarTab = 'presets' | 'audio' | 'effects' | 'time' | 'background' | 'lowerthirds' | 'magic' | 'gallery' | 'arrangement' | 'sources' | 'settings' | 'streaming' | 'vcam' | null;

function App() {
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [leftSidebarTab, setLeftSidebarTab] = useState<SidebarTab>('presets');
  const [rightSidebarTab, setRightSidebarTab] = useState<SidebarTab>('presets');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('mystudio_theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    localStorage.setItem('mystudio_theme', isDarkMode ? 'dark' : 'light');
  }, [isDarkMode]);



  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState('general');
  const [authModalConfig, setAuthModalConfig] = useState<{ isOpen: boolean, mode: 'login' | 'signup' }>({ isOpen: false, mode: 'login' });
  const [user, setUser] = useState<{ name: string, email?: string, phone?: string, user_id?: string } | null>(() => {
    const stored = localStorage.getItem('mystudio_user');
    if (stored) {
      try { return JSON.parse(stored); } catch (e) { return null; }
    }
    return null;
  });

  const handleSetUser = (newUser: { name: string, email?: string, phone?: string, user_id?: string } | null) => {
    setUser(newUser);
    if (newUser) {
      localStorage.setItem('mystudio_user', JSON.stringify(newUser));
    } else {
      localStorage.removeItem('mystudio_user');
    }
  };

  useEffect(() => {
    const handleOpenMenu = () => {
      setRightSidebarTab('sources');
    };
    const handleSelectSource = (e: Event) => {
      const customEvent = e as CustomEvent;
      setSelectedSourceId(customEvent.detail);
    };
    window.addEventListener('open-source-menu', handleOpenMenu);
    window.addEventListener('select-source', handleSelectSource);
    return () => {
      window.removeEventListener('open-source-menu', handleOpenMenu);
      window.removeEventListener('select-source', handleSelectSource);
    };
  }, []);

  const renderSidebarPanel = (tab: SidebarTab, onClose: () => void) => (
    <>
      <div className={`flex-col h-full bg-white ${tab === 'sources' ? 'flex' : 'hidden'}`}>
        <div className="flex-1 overflow-hidden flex flex-col border-b border-slate-100">
          <SourcePanel selectedSourceId={selectedSourceId} onSelectSource={setSelectedSourceId} />
        </div>
        <div className="flex-1 overflow-hidden flex flex-col bg-slate-50">
          <PropertiesPanel selectedSourceId={selectedSourceId} />
        </div>
      </div>

      {tab === 'settings' && <RecordingSettings onClose={onClose} />}
      {tab === 'streaming' && <StreamingSettings onClose={onClose} />}
      {tab === 'presets' && <PresetsPanel selectedSourceId={selectedSourceId} onSelectSource={setSelectedSourceId} />}
      {tab === 'audio' && <AudioMixer />}
      {tab === 'effects' && <EffectsPanel selectedSourceId={selectedSourceId} />}
      {tab === 'time' && <TimePanel />}
      {tab === 'background' && <BackgroundPanel />}
      {tab === 'lowerthirds' && <LowerThirdsPanel />}
      {tab === 'magic' && <MagicEffectsPanel />}
      {tab === 'gallery' && <GalleryPanel />}
      {tab === 'arrangement' && <ArrangementPanel />}
    </>
  );

  return (
    <VirtualCameraProvider>
      <StreamingProvider>
        <RecordingProvider>
          <AudioProvider>
            <SceneProvider>
              <TimeProvider>
                <FilterProvider>
                <MainLayout 
                  header={<Header 
                    selectedSourceId={selectedSourceId} 
                    user={user}
                    isDarkMode={isDarkMode}
                    onToggleTheme={() => setIsDarkMode(prev => !prev)}
                    onOpenAuth={(mode) => {
                      setIsSettingsModalOpen(false);
                      setAuthModalConfig({ isOpen: true, mode });
                    }} 
                    onOpenSettings={(tab) => {
                      setSettingsTab(tab || 'general');
                      setIsSettingsModalOpen(true);
                    }}
                  />}
                  preview={<PreviewArea selectedSourceId={selectedSourceId} onSelectSource={setSelectedSourceId} />}
                  controls={<Controls onOpenSettings={() => {
                    setSettingsTab('general');
                    setIsSettingsModalOpen(true);
                  }} />}
                  scenes={<ScenePanel />}
                  leftPanel={renderSidebarPanel(leftSidebarTab, () => setLeftSidebarTab(null))}
                  leftActiveTab={leftSidebarTab}
                  onLeftTabChange={setLeftSidebarTab}
                  rightPanel={renderSidebarPanel(rightSidebarTab, () => setRightSidebarTab(null))}
                  rightActiveTab={rightSidebarTab}
                  onRightTabChange={setRightSidebarTab}
                />
                {isSettingsModalOpen && <SettingsModal 
                  initialTab={settingsTab}
                  user={user}
                  onSuccess={handleSetUser}
                  onClose={() => setIsSettingsModalOpen(false)} 
                  onOpenAuth={(mode) => {
                    setIsSettingsModalOpen(false);
                    setAuthModalConfig({ isOpen: true, mode });
                  }}
                />}
                {authModalConfig.isOpen && <AuthModal 
                  initialMode={authModalConfig.mode} 
                  onSuccess={(newUser) => {
                    handleSetUser(newUser);
                    setAuthModalConfig({ ...authModalConfig, isOpen: false });
                  }}
                  onClose={() => setAuthModalConfig({ ...authModalConfig, isOpen: false })} 
                />}
              </FilterProvider>
            </TimeProvider>
          </SceneProvider>
        </AudioProvider>
        </RecordingProvider>
      </StreamingProvider>
    </VirtualCameraProvider>
  );
}

export default App;
