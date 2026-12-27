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
import { LanguageProvider } from './context/LanguageContext';
import { AiCopilotProvider } from './ai/AiCopilotContext';
import { AiCopilotDrawer } from './ai/AiCopilotDrawer';
import { useState, useEffect, useCallback, useRef } from 'react';

type SidebarTab = 'presets' | 'audio' | 'effects' | 'time' | 'background' | 'lowerthirds' | 'magic' | 'gallery' | 'arrangement' | 'sources' | 'settings' | 'streaming' | 'vcam' | null;

export interface AccountLicenseInfo {
  status: string;
  account_status?: 'Active' | 'Blocked';
  plan?: string;
  plan_status?: string;
  expiry_date?: string;
  user_name?: string;
  user_email?: string;
  user_phone?: string;
}

function getOrCreateDeviceId(): string {
  let deviceId = localStorage.getItem('device_id');
  if (!deviceId) {
    deviceId = 'DEV-' + Math.random().toString(36).substring(2, 12).toUpperCase();
    localStorage.setItem('device_id', deviceId);
  }
  return deviceId;
}

function App() {
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [leftSidebarTab, setLeftSidebarTab] = useState<SidebarTab>('presets');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('mystudio_theme') === 'dark';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDarkMode);
    localStorage.setItem('mystudio_theme', isDarkMode ? 'dark' : 'light');
    window.electronAPI?.savePersistedSession?.({ theme: isDarkMode ? 'dark' : 'light' }).catch(() => {});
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
  const [accountLicense, setAccountLicense] = useState<AccountLicenseInfo | null>(null);
  const activeUserIdRef = useRef<string | undefined>(user?.user_id);

  // Hydrate persisted auth user, theme, and device ID from Electron disk storage on startup
  useEffect(() => {
    let cancelled = false;
    window.electronAPI?.getPersistedSession?.().then((session) => {
      if (cancelled || !session) return;
      if (session.deviceId && !localStorage.getItem('device_id')) {
        localStorage.setItem('device_id', session.deviceId);
      } else if (!session.deviceId) {
        window.electronAPI?.savePersistedSession?.({ deviceId: getOrCreateDeviceId() }).catch(() => {});
      }

      if (session.theme && !localStorage.getItem('mystudio_theme')) {
        setIsDarkMode(session.theme === 'dark');
      }

      if (session.user && !localStorage.getItem('mystudio_user')) {
        activeUserIdRef.current = session.user.user_id;
        localStorage.setItem('mystudio_user', JSON.stringify(session.user));
        setUser(session.user);
      } else if (session.user === undefined) {
        const localRaw = localStorage.getItem('mystudio_user');
        if (localRaw) {
          try {
            const parsed = JSON.parse(localRaw);
            window.electronAPI?.savePersistedSession?.({ user: parsed }).catch(() => {});
          } catch {}
        }
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const handleSetUser = (newUser: { name: string, email?: string, phone?: string, user_id?: string } | null) => {
    activeUserIdRef.current = newUser?.user_id;
    setUser(newUser);
    setAccountLicense(null);
    if (newUser) {
      localStorage.setItem('mystudio_user', JSON.stringify(newUser));
    } else {
      localStorage.removeItem('mystudio_user');
    }
    window.electronAPI?.savePersistedSession?.({ user: newUser }).catch(() => {});
  };

  const refreshAccountStatus = useCallback(async () => {
    const currentUserId = user?.user_id;
    if (!currentUserId) {
      setAccountLicense(null);
      return null;
    }

    try {
      const res = await fetch('http://localhost:3001/v1/verify-license', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: currentUserId,
          device_id: getOrCreateDeviceId(),
          software_version: '1.0.0'
        })
      });
      if (!res.ok) return null;
      const data: AccountLicenseInfo = await res.json();
      if (activeUserIdRef.current !== currentUserId) return null;
      setAccountLicense(data);

      // Keep cached user profile details synced if updated on server
      if (data.user_name || data.user_email !== undefined || data.user_phone !== undefined) {
        setUser(prev => {
          if (!prev || prev.user_id !== currentUserId) return prev;
          const nextName = data.user_name || prev.name;
          const nextEmail = data.user_email ?? prev.email;
          const nextPhone = data.user_phone ?? prev.phone;
          if (nextName === prev.name && nextEmail === prev.email && nextPhone === prev.phone) {
            return prev;
          }
          const updated = { ...prev, name: nextName, email: nextEmail, phone: nextPhone };
          localStorage.setItem('mystudio_user', JSON.stringify(updated));
          window.electronAPI?.savePersistedSession?.({ user: updated }).catch(() => {});
          return updated;
        });
      }
      return data;
    } catch {
      return null;
    }
  }, [user?.user_id]);

  // Automatically sync account block/unblock & plan changes without manual refresh
  useEffect(() => {
    activeUserIdRef.current = user?.user_id;
    if (!user?.user_id) {
      setAccountLicense(user ? { status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License' } : null);
      return;
    }

    refreshAccountStatus();
    const pollInterval = window.setInterval(refreshAccountStatus, 3000);
    const handleWindowFocus = () => { refreshAccountStatus(); };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refreshAccountStatus();
    };
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(pollInterval);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.user_id, refreshAccountStatus]);

  const isAccountBlocked =
    accountLicense?.account_status === 'Blocked' ||
    accountLicense?.status === 'BLOCKED_BY_ADMIN';

  useEffect(() => {
    if (leftSidebarTab === 'sources') {
      setLeftSidebarTab('presets');
    }
  }, [leftSidebarTab]);

  useEffect(() => {
    const handleOpenMenu = () => {
      setLeftSidebarTab(prev => (prev === null || prev === 'sources') ? 'presets' : prev);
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
      <div className="hidden">
        <SourcePanel selectedSourceId={selectedSourceId} onSelectSource={setSelectedSourceId} onBack={() => setLeftSidebarTab('presets')} />
        <PropertiesPanel selectedSourceId={selectedSourceId} />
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
    <LanguageProvider>
      <VirtualCameraProvider>
      <StreamingProvider>
        <RecordingProvider>
          <AudioProvider>
            <SceneProvider>
              <TimeProvider>
                <FilterProvider>
                <AiCopilotProvider
                  selectedSourceId={selectedSourceId}
                  onSelectSource={setSelectedSourceId}
                  isDarkMode={isDarkMode}
                  setIsDarkMode={setIsDarkMode}
                  onOpenSettingsTab={(tab) => {
                    setSettingsTab(tab);
                    setIsSettingsModalOpen(true);
                  }}
                  onOpenSidebarTab={setLeftSidebarTab}
                >
                  <MainLayout
                    header={<Header
                      selectedSourceId={selectedSourceId}
                      user={user}
                      isBlocked={isAccountBlocked}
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
                    rightPanel={<AiCopilotDrawer />}
                  />
                  {isSettingsModalOpen && <SettingsModal
                    initialTab={settingsTab}
                    user={user}
                    externalLicenseInfo={accountLicense}
                    onRefreshLicense={refreshAccountStatus}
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
                </AiCopilotProvider>
              </FilterProvider>
            </TimeProvider>
          </SceneProvider>
        </AudioProvider>
        </RecordingProvider>
      </StreamingProvider>
      </VirtualCameraProvider>
    </LanguageProvider>
  );
}

export default App;
