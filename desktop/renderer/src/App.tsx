import { Header } from './components/layout/Header';
import { MainLayout } from './components/layout/MainLayout';
import { PreviewArea } from './components/preview/PreviewArea';
import { SourcePanel } from './components/sources/SourcePanel';
import { PropertiesPanel } from './components/sources/PropertiesPanel';
import { StudioPropertiesBar } from './components/sources/StudioPropertiesBar';
import { AudioMixer } from './components/audio/AudioMixer';
import { RecordingSettings } from './components/recording/RecordingSettings';
import { StreamingSettings } from './components/streaming/StreamingSettings';
import { PresetsPanel } from './components/sidebar/PresetsPanel';
import { EffectsPanel } from './components/effects/EffectsPanel';
import { TimePanel } from './components/time/TimePanel';
import { LowerThirdsPanel } from './components/effects/LowerThirdsPanel';
import { MagicEffectsPanel } from './components/effects/MagicEffectsPanel';
import { GalleryPanel } from './components/gallery/GalleryPanel';
import { ArrangementPanel } from './components/sidebar/ArrangementPanel';
import { Controls } from './components/controls/Controls';
import { SettingsModal } from './components/settings/SettingsModal';
import { AuthModal } from './components/auth/AuthModal';
import { v4 as uuidv4 } from 'uuid';
import { API_BASE_URL } from './config/api';
import { EditorWorkspace } from './editor/EditorWorkspace';
import { SceneAudioBridge } from './services/SceneAudioBridge';
import { SessionBridge } from './services/SessionBridge';
import {
  buildProjectFromSession,
  type EditorProject,
  type LiveSessionManifest,
} from '../../../shared/editor/browser';
import { SceneProvider } from './context/SceneContext';
import { AudioProvider } from './context/AudioContext';
import { RecordingProvider, useRecording } from './context/RecordingContext';
import { StreamingProvider, useStreaming } from './context/StreamingContext';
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

function LicenseLockGuard({
  lockReason,
  onRetry,
  onSignOut,
}: {
  lockReason: string | null;
  onRetry: () => void;
  onSignOut: () => void;
}) {
  const { isRecording, stopRecording } = useRecording();
  const { isStreaming, stopStreaming } = useStreaming();

  useEffect(() => {
    if (!lockReason) return;
    if (isStreaming) {
      Promise.resolve(stopStreaming()).catch(() => {});
    }
    if (isRecording) {
      Promise.resolve(stopRecording()).catch(() => {});
    }
  }, [lockReason, isRecording, isStreaming, stopRecording, stopStreaming]);

  if (!lockReason) return null;

  return (
    <div className="fixed inset-0 z-[9998] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2F333B] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <h2 className="text-[17px] font-bold text-red-600 dark:text-red-400">Studio Locked</h2>
        <p className="text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed">{lockReason}</p>
        <p className="text-[11.5px] text-slate-400">Any active recording or stream was stopped safely and your local projects and recordings are preserved.</p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onSignOut} className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-[#2F333B] text-[12px] font-medium cursor-pointer">
            Sign Out
          </button>
          <button type="button" onClick={onRetry} className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-semibold cursor-pointer">
            Retry Check
          </button>
        </div>
      </div>
    </div>
  );
}

function App() {
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(null);
  const [studioPropertiesOpen, setStudioPropertiesOpen] = useState(false);
  const [appMode, setAppMode] = useState<'studio' | 'editor'>('studio');
  const [hasOpenedEditor, setHasOpenedEditor] = useState<boolean>(false);
  const [isEditorRecordingVoice, setIsEditorRecordingVoice] = useState<boolean>(false);
  const [blockedStudioSwitchCount, setBlockedStudioSwitchCount] = useState<number>(0);
  const [leftSidebarTab, setLeftSidebarTab] = useState<SidebarTab>('presets');

  const handleChangeAppMode = useCallback((nextMode: 'studio' | 'editor') => {
    if (appMode === 'editor' && nextMode === 'studio' && isEditorRecordingVoice) {
      setBlockedStudioSwitchCount((n) => n + 1);
      return;
    }
    setAppMode(nextMode);
  }, [appMode, isEditorRecordingVoice]);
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
  const [recoverableRec, setRecoverableRec] = useState<{ id: string; targetPath: string; bytesWritten: number } | null>(null);
  const [recWarning, setRecWarning] = useState<{ level: 'warn' | 'error'; message: string } | null>(null);
  const [recSaveProgress, setRecSaveProgress] = useState<{ percent: number; encoder?: string } | null>(null);
  const [readySession, setReadySession] = useState<{ manifest: LiveSessionManifest; manifestPath: string } | null>(null);
  const [editorInitialProject, setEditorInitialProject] = useState<{ project: EditorProject; warnings: string[] } | null>(null);
  const [authModalConfig, setAuthModalConfig] = useState<{ isOpen: boolean, mode: 'login' | 'signup', notice?: string }>({ isOpen: false, mode: 'login' });

  useEffect(() => {
    if (appMode === 'editor' || editorInitialProject) {
      setHasOpenedEditor(true);
    }
  }, [appMode, editorInitialProject]);

  useEffect(() => {
    window.electronAPI?.listRecoverableRecordings?.().then((items) => {
      if (items && items.length > 0) setRecoverableRec(items[0]);
    }).catch(() => {});

    const onWarn = (e: Event) => {
      const detail = (e as CustomEvent).detail;
      if (detail?.message) setRecWarning({ level: detail.level || 'warn', message: detail.message });
    };
    window.addEventListener('recording-warning', onWarn);

    const onSessionReady = (e: Event) => {
      const detail = (e as CustomEvent)?.detail;
      if (detail?.manifest) {
        setReadySession({ manifest: detail.manifest, manifestPath: detail.manifestPath || '' });
      }
    };
    window.addEventListener('session-ready-for-editor', onSessionReady);

    const unsubSave = window.electronAPI?.onRecordingSaveProgress?.((payload) => {
      if (payload.status === 'saving') {
        setRecSaveProgress({ percent: payload.percent ?? 0, encoder: payload.encoder });
      } else {
        setRecSaveProgress(null);
      }
    });

    return () => {
      window.removeEventListener('recording-warning', onWarn);
      window.removeEventListener('session-ready-for-editor', onSessionReady);
      unsubSave?.();
    };
  }, []);
  const [user, setUser] = useState<{ name: string, email?: string, phone?: string, user_id?: string } | null>(() => {
    const stored = localStorage.getItem('mystudio_user');
    if (stored) {
      try { return JSON.parse(stored); } catch (e) { return null; }
    }
    return null;
  });
  const [accountLicense, setAccountLicense] = useState<AccountLicenseInfo | null>(null);
  const [licenseLockReason, setLicenseLockReason] = useState<string | null>(null);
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

    const deviceId = getOrCreateDeviceId();
    try {
      const token = (user as { token?: string } | null)?.token;
      const res = await fetch(`${API_BASE_URL}/v1/verify-license`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          user_id: currentUserId,
          device_id: deviceId,
          software_version: '1.0.0'
        })
      });
      if (res.status === 401 || res.status === 403) {
        if (activeUserIdRef.current !== currentUserId) return null;
        localStorage.removeItem('mystudio_offline_license');
        setUser(prev => {
          if (!prev || prev.user_id !== currentUserId) return prev;
          const updated = { ...prev, token: undefined };
          localStorage.setItem('mystudio_user', JSON.stringify(updated));
          window.electronAPI?.savePersistedSession?.({ user: updated }).catch(() => {});
          return updated;
        });
        setAuthModalConfig({
          isOpen: true,
          mode: 'login',
          notice: 'Your session expired or requires a password update. Please sign in again. Your local projects and recordings are safe.',
        });
        return null;
      }
      if (!res.ok) {
        throw new Error(`HTTP_${res.status}`);
      }
      const data: AccountLicenseInfo & { offline_token?: string; server_time_ms?: number } = await res.json();
      if (activeUserIdRef.current !== currentUserId) return null;
      setAccountLicense(data);

      if (data.status === 'BLOCKED_BY_ADMIN' || data.account_status === 'Blocked') {
        const reason = 'Your account or business has been blocked/suspended.';
        localStorage.removeItem('mystudio_offline_license');
        localStorage.setItem('mystudio_license_lock', JSON.stringify({ user_id: currentUserId, reason }));
        (window.electronAPI as any)?.setPersistedLicenseLock?.({ user_id: currentUserId, reason }).catch(() => {});
        setLicenseLockReason(reason);
      } else if (data.status === 'Expired' || data.plan_status === 'Expired') {
        const reason = 'Your license or business plan has expired.';
        localStorage.removeItem('mystudio_offline_license');
        localStorage.setItem('mystudio_license_lock', JSON.stringify({ user_id: currentUserId, reason }));
        (window.electronAPI as any)?.setPersistedLicenseLock?.({ user_id: currentUserId, reason }).catch(() => {});
        setLicenseLockReason(reason);
      } else if (data.plan_status === 'Paused' || data.plan_status === 'Cancelled') {
        const reason =
          data.plan_status === 'Paused'
            ? 'Your subscription is paused. Contact your business owner or admin.'
            : 'Your subscription has been cancelled. Contact your business owner or admin.';
        localStorage.removeItem('mystudio_offline_license');
        localStorage.setItem('mystudio_license_lock', JSON.stringify({ user_id: currentUserId, reason }));
        (window.electronAPI as any)?.setPersistedLicenseLock?.({ user_id: currentUserId, reason }).catch(() => {});
        setLicenseLockReason(reason);
      } else {
        localStorage.removeItem('mystudio_license_lock');
        (window.electronAPI as any)?.setPersistedLicenseLock?.(null).catch(() => {});
        (window.electronAPI as any)?.recordOnlineVerification?.(data.server_time_ms).catch(() => {});
        setLicenseLockReason(null);
        if (data.offline_token) {
          localStorage.setItem(
            'mystudio_offline_license',
            JSON.stringify({ user_id: currentUserId, offline_token: data.offline_token })
          );
        }
      }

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
      // Network or 5xx error: first check persisted Blocked/Expired lock
      try {
        const diskLock = await (window.electronAPI as any)?.getPersistedLicenseLock?.();
        const lsLockRaw = localStorage.getItem('mystudio_license_lock');
        const lsLock = lsLockRaw ? JSON.parse(lsLockRaw) : null;
        const activeLock = (diskLock?.user_id === currentUserId && diskLock) || (lsLock?.user_id === currentUserId && lsLock);
        if (activeLock?.reason) {
          setLicenseLockReason(activeLock.reason);
          return null;
        }

        const raw = localStorage.getItem('mystudio_offline_license');
        const cached = raw ? JSON.parse(raw) : null;
        const isBusinessCustomer = currentUserId.startsWith('CUST-');

        if (!cached || cached.user_id !== currentUserId || !cached.offline_token) {
          if (isBusinessCustomer) {
            setLicenseLockReason('Offline license token missing. Connect to the internet to verify your account.');
          }
          return null;
        }

        const verified = await (window.electronAPI as any)?.verifyOfflineLicenseToken?.(
          cached.offline_token,
          currentUserId,
          deviceId
        );
        if (verified?.valid && verified.payload) {
          setLicenseLockReason(null);
          setAccountLicense(verified.payload);
          return verified.payload;
        }
        if (verified && !verified.valid) {
          const msg =
            verified.reason === 'CLOCK_TAMPERED'
              ? 'System clock rollback detected. Connect to the internet to verify your license.'
              : verified.reason === 'GRACE_EXPIRED'
                ? 'Offline grace period (72 hours) expired. Connect to the internet to verify your license.'
                : 'Offline license token is invalid for this user or device. Connect to the internet to verify.';
          setLicenseLockReason(msg);
        }
      } catch {}
      return null;
    }
  }, [user?.user_id, (user as { token?: string } | null)?.token]);

  // Check license every 60 seconds (and restore persisted lock on startup)
  useEffect(() => {
    activeUserIdRef.current = user?.user_id;
    if (!user?.user_id) {
      setLicenseLockReason(null);
      setAccountLicense(user ? { status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License' } : null);
      return;
    }

    try {
      const lsLockRaw = localStorage.getItem('mystudio_license_lock');
      const lsLock = lsLockRaw ? JSON.parse(lsLockRaw) : null;
      if (lsLock?.user_id === user.user_id && lsLock?.reason) {
        setLicenseLockReason(lsLock.reason);
      }
      (window.electronAPI as any)?.getPersistedLicenseLock?.().then((diskLock: any) => {
        if (activeUserIdRef.current === user.user_id && diskLock?.user_id === user.user_id && diskLock?.reason) {
          setLicenseLockReason(diskLock.reason);
        }
      }).catch(() => {});
    } catch {}

    refreshAccountStatus();
    const pollInterval = window.setInterval(refreshAccountStatus, 60_000);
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
    const handleOpenProperties = (e: Event) => {
      const customEvent = e as CustomEvent<string | null | undefined>;
      if (customEvent.detail) {
        setSelectedSourceId(customEvent.detail);
      }
      setStudioPropertiesOpen(true);
    };
    window.addEventListener('open-source-menu', handleOpenMenu);
    window.addEventListener('select-source', handleSelectSource);
    window.addEventListener('mystudio-open-properties', handleOpenProperties);
    return () => {
      window.removeEventListener('open-source-menu', handleOpenMenu);
      window.removeEventListener('select-source', handleSelectSource);
      window.removeEventListener('mystudio-open-properties', handleOpenProperties);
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
              <SceneAudioBridge />
              <SessionBridge />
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
                  <div className={appMode === 'studio' ? 'flex flex-col h-screen' : 'hidden'}>
                    <MainLayout
                      header={<Header
                        selectedSourceId={selectedSourceId}
                        user={user}
                        isBlocked={isAccountBlocked}
                        isDarkMode={isDarkMode}
                        appMode={appMode}
                        onChangeAppMode={handleChangeAppMode}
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
                    preview={<PreviewArea selectedSourceId={selectedSourceId} onSelectSource={setSelectedSourceId} isVisible={appMode === 'studio'} />}
                    controls={<Controls
                      onOpenSettings={() => {
                        setSettingsTab('general');
                        setIsSettingsModalOpen(true);
                      }}
                      onOpenSidebarTab={setLeftSidebarTab}
                    />}
                    leftPanel={renderSidebarPanel(leftSidebarTab, () => setLeftSidebarTab(null))}
                    leftActiveTab={leftSidebarTab}
                    onLeftTabChange={setLeftSidebarTab}
                      rightPanel={<AiCopilotDrawer />}
                      propertiesOpen={studioPropertiesOpen && Boolean(selectedSourceId)}
                      propertiesPanel={
                        <StudioPropertiesBar
                          selectedSourceId={selectedSourceId}
                          onClose={() => setStudioPropertiesOpen(false)}
                        />
                      }
                    />
                  </div>
                  {(hasOpenedEditor || appMode === 'editor') && (
                    <div className={appMode === 'editor' ? 'flex flex-col h-screen bg-[#FFFFFF] dark:bg-[#121214]' : 'hidden'}>
                      <header
                        className="h-[44px] bg-white dark:bg-[#191A1D] border-b border-[#DCDCD8] dark:border-[#2A2C31] flex items-center justify-between px-0 shrink-0 z-50 relative"
                        style={{ WebkitAppRegion: 'drag' } as any}
                      >
                        <Header
                          selectedSourceId={selectedSourceId}
                          user={user}
                          isBlocked={isAccountBlocked}
                          isDarkMode={isDarkMode}
                          appMode={appMode}
                          onChangeAppMode={handleChangeAppMode}
                          onToggleTheme={() => setIsDarkMode(prev => !prev)}
                          onOpenAuth={(mode) => {
                            setIsSettingsModalOpen(false);
                            setAuthModalConfig({ isOpen: true, mode });
                          }}
                          onOpenSettings={(tab) => {
                            setSettingsTab(tab || 'general');
                            setIsSettingsModalOpen(true);
                          }}
                        />
                      </header>
                      <EditorWorkspace
                        isActive={appMode === 'editor'}
                        onRecordingActiveChange={setIsEditorRecordingVoice}
                        blockedStudioSwitchCount={blockedStudioSwitchCount}
                        initialProject={editorInitialProject?.project ?? null}
                        initialWarnings={editorInitialProject?.warnings}
                        onConsumeInitialProject={() => setEditorInitialProject(null)}
                      />
                    </div>
                  )}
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
                  {readySession && (
                    <div className="fixed bottom-4 left-4 z-[9998] max-w-sm rounded-xl bg-white dark:bg-[#1B1D21] border border-emerald-300 dark:border-emerald-700 shadow-2xl p-3.5 text-[12px] text-slate-800 dark:text-slate-100">
                      <p className="font-bold text-emerald-700 dark:text-emerald-300">Recording Saved</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-0.5 truncate">
                        {readySession.manifest.mainRecording.name || readySession.manifest.name}
                        {readySession.manifest.markers.length > 0 ? ` · ${readySession.manifest.markers.length} marker(s)` : ''}
                        {readySession.manifest.sceneSwitches.length > 1 ? ` · ${readySession.manifest.sceneSwitches.length} scenes` : ''}
                      </p>
                      <div className="flex gap-2 mt-2.5 justify-end">
                        <button
                          onClick={() => setReadySession(null)}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-[#2F333B] text-[11px] cursor-pointer"
                        >
                          Dismiss
                        </button>
                        <button
                          onClick={() => {
                            const built = buildProjectFromSession(readySession.manifest, uuidv4());
                            setEditorInitialProject(built);
                            setReadySession(null);
                            setAppMode('editor');
                          }}
                          className="px-2.5 py-1 rounded bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Open in Editor
                        </button>
                      </div>
                    </div>
                  )}
                  {recSaveProgress && (
                    <div className="fixed bottom-4 left-4 z-[9999] w-72 rounded-xl bg-white dark:bg-[#1B1D21] border border-blue-300 dark:border-cyan-700 shadow-2xl p-3 text-[11.5px] text-slate-800 dark:text-slate-100">
                      <div className="flex justify-between mb-1">
                        <span className="font-semibold">Saving recording ({recSaveProgress.encoder || 'H.264'})</span>
                        <span className="font-mono font-bold">{recSaveProgress.percent}%</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#2A2D34] overflow-hidden">
                        <div className="h-full bg-blue-600 dark:bg-[#00C4CC] transition-all duration-150" style={{ width: `${recSaveProgress.percent}%` }} />
                      </div>
                    </div>
                  )}
                  {recWarning && (
                    <div className={`fixed top-12 right-4 z-[9999] max-w-sm rounded-xl border shadow-xl p-3 text-[11.5px] flex items-start justify-between gap-3 ${
                      recWarning.level === 'error'
                        ? 'bg-red-50 dark:bg-red-950/90 border-red-300 dark:border-red-800 text-red-800 dark:text-red-200'
                        : 'bg-amber-50 dark:bg-amber-950/90 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                    }`}>
                      <span>{recWarning.message}</span>
                      <button onClick={() => setRecWarning(null)} className="font-bold opacity-70 hover:opacity-100 cursor-pointer">×</button>
                    </div>
                  )}
                  {recoverableRec && (
                    <div className="fixed bottom-4 right-4 z-[9999] max-w-sm rounded-xl bg-white dark:bg-[#1B1D21] border border-amber-300 dark:border-amber-700 shadow-2xl p-4 text-[12px] text-slate-800 dark:text-slate-100">
                      <p className="font-bold text-amber-700 dark:text-amber-300">Unfinished Recording Found</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-300 mt-1">
                        {(recoverableRec.bytesWritten / (1024 * 1024)).toFixed(1)} MB survived from an earlier close.
                      </p>
                      <div className="flex gap-2 mt-3 justify-end">
                        <button
                          onClick={async () => {
                            await window.electronAPI?.discardPartialRecording?.(recoverableRec.id);
                            setRecoverableRec(null);
                          }}
                          className="px-2.5 py-1 rounded border border-slate-200 dark:border-[#2F333B] text-[11px] cursor-pointer"
                        >
                          Discard
                        </button>
                        <button
                          onClick={async () => {
                            const res = await window.electronAPI?.recoverPartialRecording?.(recoverableRec.id);
                            if (res?.ok) {
                              window.alert(`Recovered recording saved to:\n${res.fullPath}`);
                              setRecoverableRec(null);
                            } else {
                              window.alert(res?.error || 'Could not recover recording.');
                            }
                          }}
                          className="px-2.5 py-1 rounded bg-blue-600 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          Recover
                        </button>
                      </div>
                    </div>
                  )}
                  {authModalConfig.isOpen && <AuthModal
                    initialMode={authModalConfig.mode}
                    notice={authModalConfig.notice}
                    onSuccess={(newUser) => {
                      handleSetUser(newUser);
                      setAuthModalConfig({ isOpen: false, mode: 'login', notice: undefined });
                    }}
                    onClose={() => setAuthModalConfig({ ...authModalConfig, isOpen: false, notice: undefined })}
                  />}
                  <LicenseLockGuard
                    lockReason={licenseLockReason}
                    onRetry={() => { refreshAccountStatus(); }}
                    onSignOut={() => {
                      localStorage.removeItem('mystudio_offline_license');
                      setLicenseLockReason(null);
                      handleSetUser(null);
                    }}
                  />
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
