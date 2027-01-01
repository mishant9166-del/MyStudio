import { useState, useEffect, useRef } from 'react';
import { startBrowserOAuth, type OAuthProvider } from '../../services/oauthService';
import { useLanguage } from '../../context/LanguageContext';
import { useVirtualCamera } from '../../context/VirtualCameraContext';
import { API_BASE_URL } from '../../config/api';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '../../i18n/translations';
import {
  loadGeneralSettings,
  saveGeneralSettings,
  type GeneralSettingsState,
} from '../../utils/generalSettings';
import { 
  X, Info, HelpCircle, User, Award, Image as ImageIcon, Video, Camera, 
  Volume2, Globe, Gamepad2, Monitor, Radio, Server, Cctv, PersonStanding, 
  Keyboard, AppWindow, Plus, Search, RefreshCw, LogOut, Pencil,
  Bot, Sparkles, Sun, Eye, Focus, Captions, ScrollText, ListOrdered, FileText, Scissors
} from 'lucide-react';
import { useAiCopilot } from '../../ai/useAiCopilot';
import type { AiSmartPreset, AutoFrameStrength } from '../../ai/aiVisualState';

interface LicenseStatusInfo {
  status: string;
  account_status?: 'Active' | 'Blocked';
  plan?: string;
  plan_status?: string;
}

interface Props {
  onClose: () => void;
  onOpenAuth?: (mode: 'login' | 'signup') => void;
  initialTab?: string;
  user?: { name: string, email?: string, phone?: string, user_id?: string, token?: string } | null;
  externalLicenseInfo?: LicenseStatusInfo | null;
  onRefreshLicense?: () => Promise<LicenseStatusInfo | null>;
  onSuccess?: (user: { name: string, email?: string, phone?: string, user_id?: string, token?: string } | null) => void;
}

const TAB_GROUPS = [
  {
    title: 'WORKSPACE',
    items: [
      { id: 'general', label: 'General', icon: AppWindow },
      { id: 'account', label: 'Account', icon: User },
      { id: 'subscriptions', label: 'Subscriptions', icon: Award },
      { id: 'chatbot', label: 'Chatbot', icon: Bot },
    ],
  },
  {
    title: 'CAPTURE & FILES',
    items: [
      { id: 'snapshots', label: 'Snapshots', icon: ImageIcon },
      { id: 'recordings', label: 'Recordings', icon: Video },
      { id: 'video', label: 'Video', icon: Camera },
      { id: 'audio', label: 'Audio', icon: Volume2 },
    ],
  },
  {
    title: 'INPUTS & STREAMING',
    items: [
      { id: 'game', label: 'Game', icon: Gamepad2 },
      { id: 'desktop', label: 'Desktop', icon: Monitor },
      { id: 'rtmp-streaming', label: 'RTMP Streaming', icon: Radio },
      { id: 'rtmp-server', label: 'RTMP Server', icon: Server },
      { id: 'ip-camera', label: 'IP Camera', icon: Cctv },
      { id: 'motion', label: 'Motion Detection', icon: PersonStanding },
    ],
  },
  {
    title: 'CONTROL',
    items: [
      { id: 'hotkeys', label: 'Hotkeys', icon: Keyboard },
    ],
  },
];

export const SettingsModal = ({ onClose, onOpenAuth, initialTab = 'general', user, externalLicenseInfo, onRefreshLicense, onSuccess }: Props) => {
  const { language, setLanguage, t } = useLanguage();
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const {
    aiVisual,
    updateAiVisual,
    applySmartPreset,
    teleprompter,
    setTeleprompter,
    openCreatorSuite,
    voiceReplyEnabled,
    setVoiceReplyEnabled,
  } = useAiCopilot();
  const [searchQuery, setSearchQuery] = useState('');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [oauthWaiting, setOauthWaiting] = useState(false);
  const [error, setError] = useState('');
  const oauthCancelRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      oauthCancelRef.current?.();
      oauthCancelRef.current = null;
    };
  }, []);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [accountView, setAccountView] = useState<'profile' | 'devices'>('profile');
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [passwordSuccess, setPasswordSuccess] = useState('');
  const [isAddingPhone, setIsAddingPhone] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [snapshotPath, setSnapshotPath] = useState(
    (window as any).electronAPI?.platform === 'win32' ? 'C:\\Users\\Default\\Pictures\\MyStudio' : ''
  );
  const [recordingPath, setRecordingPath] = useState(
    (window as any).electronAPI?.platform === 'win32' ? 'C:\\Users\\Default\\Videos\\MyStudio' : ''
  );

  useEffect(() => {
    const isMac = (window as any).electronAPI?.platform === 'darwin' || navigator.userAgent.includes('Mac');
    
    const savedSnapshot = localStorage.getItem('mystudio_snapshot_path');
    if (savedSnapshot && !(isMac && /^[a-zA-Z]:\\/.test(savedSnapshot))) {
      setSnapshotPath(savedSnapshot);
    } else if ((window as any).electronAPI?.getPicturesPath) {
      (window as any).electronAPI.getPicturesPath().then(setSnapshotPath).catch(() => {});
    }

    const savedRec = localStorage.getItem('mystudio_recording_path');
    if (savedRec && !(isMac && /^[a-zA-Z]:\\/.test(savedRec))) {
      setRecordingPath(savedRec);
    } else if ((window as any).electronAPI?.getVideosPath) {
      (window as any).electronAPI.getVideosPath().then(setRecordingPath).catch(() => {});
    }
  }, []);

  const handleSelectSnapshotFolder = async () => {
    if ((window as any).electronAPI?.selectOutputFolder) {
      const folder = await (window as any).electronAPI.selectOutputFolder();
      if (folder) {
        setSnapshotPath(folder);
        localStorage.setItem('mystudio_snapshot_path', folder);
      }
    }
  };

  const handleSelectRecordingFolder = async () => {
    if ((window as any).electronAPI?.selectOutputFolder) {
      const folder = await (window as any).electronAPI.selectOutputFolder();
      if (folder) {
        setRecordingPath(folder);
        localStorage.setItem('mystudio_recording_path', folder);
        try {
          const s = localStorage.getItem('videoStudio_recordingSettings');
          const parsed = s ? JSON.parse(s) : {};
          parsed.outputFolder = folder;
          localStorage.setItem('videoStudio_recordingSettings', JSON.stringify(parsed));
        } catch {}
      }
    }
  };

  const [isSaveCopyEnabled, setIsSaveCopyEnabled] = useState(() => localStorage.getItem('mystudio_save_copy') === 'true');
  const [copyPaths, setCopyPaths] = useState<string[]>(() => {
    const saved = localStorage.getItem('mystudio_copy_paths');
    return saved ? JSON.parse(saved) : [];
  });
  const [snapshotPrefix, setSnapshotPrefix] = useState(() => localStorage.getItem('mystudio_snapshot_prefix') || 'My Snapshot');
  const [shutterDelay, setShutterDelay] = useState(() => {
    const saved = localStorage.getItem('mystudio_shutter_delay');
    return saved ? parseInt(saved, 10) : 0;
  });
  const [playShutterSound, setPlayShutterSound] = useState(() => localStorage.getItem('mystudio_shutter_sound') !== 'false');
  
  const handleAddCopyPath = async () => {
    if ((window as any).electronAPI?.selectOutputFolder) {
      const folder = await (window as any).electronAPI.selectOutputFolder();
      if (folder && !copyPaths.includes(folder)) {
        const newPaths = [...copyPaths, folder];
        setCopyPaths(newPaths);
        localStorage.setItem('mystudio_copy_paths', JSON.stringify(newPaths));
      }
    }
  };
  const [isAddingEmail, setIsAddingEmail] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [licenseInfo, setLicenseInfo] = useState<LicenseStatusInfo | null>(null);

  const [isRecordingSaveCopyEnabled, setIsRecordingSaveCopyEnabled] = useState(() => localStorage.getItem('mystudio_recording_save_copy') === 'true');
  const [recordingCopyPaths, setRecordingCopyPaths] = useState<string[]>(() => {
    const saved = localStorage.getItem('mystudio_recording_copy_paths');
    return saved ? JSON.parse(saved) : [];
  });
  const [recordingPrefix, setRecordingPrefix] = useState(() => localStorage.getItem('mystudio_recording_prefix') || 'My Recording');

  const handleAddRecordingCopyPath = async () => {
    if ((window as any).electronAPI?.selectOutputFolder) {
      const folder = await (window as any).electronAPI.selectOutputFolder();
      if (folder && !recordingCopyPaths.includes(folder)) {
        const newPaths = [...recordingCopyPaths, folder];
        setRecordingCopyPaths(newPaths);
        localStorage.setItem('mystudio_recording_copy_paths', JSON.stringify(newPaths));
      }
    }
  };

  const [recordingFormat, setRecordingFormat] = useState(() => localStorage.getItem('mystudio_recording_format') || 'MP4');
  const [recordingEncoder, setRecordingEncoder] = useState(() => localStorage.getItem('mystudio_recording_encoder') || 'Intel Quick Sync (Hardware)');
  const [bitrateType, setBitrateType] = useState(() => localStorage.getItem('mystudio_recording_bitrate_type') || 'CBR');
  const [videoBitrate, setVideoBitrate] = useState(() => localStorage.getItem('mystudio_recording_video_bitrate') || '3000');
  const [maxBitrate, setMaxBitrate] = useState(() => localStorage.getItem('mystudio_recording_max_bitrate') || '20000');
  const [useRecommendedBitrate, setUseRecommendedBitrate] = useState(() => localStorage.getItem('mystudio_recording_use_recommended_bitrate') !== 'false'); // default true
  const [recordingPreset, setRecordingPreset] = useState(() => localStorage.getItem('mystudio_recording_preset') || 'Quality');
  const [recordingFramerate, setRecordingFramerate] = useState(() => localStorage.getItem('mystudio_recording_framerate') || '30');
  const [audioBitrate, setAudioBitrate] = useState(() => localStorage.getItem('mystudio_recording_audio_bitrate') || '128');

  // Reset transient account state cleanly whenever switching or logging out of accounts
  useEffect(() => {
    setLicenseInfo(null);
    setAccountView('profile');
    setIsUpdatingPassword(false);
    setIsAddingEmail(false);
    setIsAddingPhone(false);
    setError('');
  }, [user?.user_id]);

  useEffect(() => {
    if (!user || activeTab !== 'account' || externalLicenseInfo) return;

    if (!user.user_id) {
      setLicenseInfo({ status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License' });
      return;
    }

    let cancelled = false;
    let deviceId = localStorage.getItem('device_id');
    if (!deviceId) {
      deviceId = 'DEV-' + Math.random().toString(36).substring(2, 12).toUpperCase();
      localStorage.setItem('device_id', deviceId);
    }

    const token = (user as { token?: string } | null)?.token;
    fetch(`${API_BASE_URL}/v1/verify-license`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ user_id: user.user_id, device_id: deviceId, software_version: '1.0.0' })
    })
      .then(res => res.json())
      .then(data => {
        if (!cancelled) setLicenseInfo(data);
      })
      .catch(err => {
        console.error("Failed to fetch license", err);
        if (!cancelled) {
          setLicenseInfo({ status: 'No License', account_status: 'Active', plan: 'No Active Plan', plan_status: 'No License' });
        }
      });

    return () => { cancelled = true; };
  }, [user, activeTab, externalLicenseInfo]);

  const handleOAuth = (provider: OAuthProvider) => {
    oauthCancelRef.current?.();
    setError('');
    setOauthWaiting(true);

    oauthCancelRef.current = startBrowserOAuth(provider, {
      onSuccess: (userData) => {
        oauthCancelRef.current = null;
        setOauthWaiting(false);
        onSuccess?.(userData);
      },
      onError: (message) => {
        oauthCancelRef.current = null;
        setOauthWaiting(false);
        setError(message || 'Authentication failed');
      }
    });
  };

  const handleCancelOAuth = () => {
    oauthCancelRef.current?.();
    oauthCancelRef.current = null;
    setOauthWaiting(false);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      if (onRefreshLicense) {
        const refreshed = await onRefreshLicense();
        if (refreshed) setLicenseInfo(refreshed);
      } else if (user?.user_id) {
        let deviceId = localStorage.getItem('device_id');
        if (!deviceId) {
          deviceId = 'DEV-' + Math.random().toString(36).substring(2, 12).toUpperCase();
          localStorage.setItem('device_id', deviceId);
        }
        const token = (user as { token?: string } | null)?.token;
        const res = await fetch(`${API_BASE_URL}/v1/verify-license`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ user_id: user.user_id, device_id: deviceId, software_version: '1.0.0' })
        });
        if (res.ok) {
          const data = await res.json();
          setLicenseInfo(data);
        }
      } else {
        await new Promise(r => setTimeout(r, 400));
      }
    } catch {
      // Keep current licenseInfo if offline
    } finally {
      setIsRefreshing(false);
    }
  };

  const activeLicense = externalLicenseInfo ?? licenseInfo;
  const isAccountBlocked =
    activeLicense?.account_status === 'Blocked' ||
    activeLicense?.status === 'BLOCKED_BY_ADMIN';

  // Persisted General Settings state
  const [generalSettings, setGeneralSettings] = useState<GeneralSettingsState>(() => loadGeneralSettings());
  const {
    cameras: virtualCameras,
    activeCameraIds,
    isToggling: isVcamToggling,
    lastError: vcamError,
    toggleVirtualCamera,
    renameVirtualCamera,
  } = useVirtualCamera();
  const [editingVcamId, setEditingVcamId] = useState<string | null>(null);
  const [editingVcamName, setEditingVcamName] = useState('');
  const [graphicsInfo, setGraphicsInfo] = useState<{
    platform: string;
    activeStatusLabel: string;
    availableAccelModes: string[];
    devices: string[];
    bootHwAccelMode: string;
    bootVideoDevice: string;
    restartRequired: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (window as any).electronAPI?.getGraphicsInfo?.()
      .then((info: any) => {
        if (!cancelled && info) setGraphicsInfo(info);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const updateGeneralSetting = <K extends keyof GeneralSettingsState>(key: K, value: GeneralSettingsState[K]) => {
    setGeneralSettings(prev => {
      const next = { ...prev, [key]: value };
      saveGeneralSettings(next);
      return next;
    });
  };

  const toggle = (key: 'asyncFrame' | 'keepSources' | 'overlayMode' | 'showLogo') => {
    updateGeneralSetting(key, !generalSettings[key]);
  };

  const isMacPlatform = graphicsInfo
    ? graphicsInfo.platform === 'darwin'
    : navigator.userAgent.includes('Mac');
  const accelModes = graphicsInfo?.availableAccelModes?.length
    ? graphicsInfo.availableAccelModes
    : isMacPlatform
      ? ['Auto (Use when available)', 'Disable', 'OpenGL (Hardware)', 'Metal (Hardware)']
      : ['Auto (Use when available)', 'Disable', 'OpenGL (Hardware)', 'DirectX 11 (Hardware)'];
  const accelStatusLabel = graphicsInfo?.activeStatusLabel
    || (isMacPlatform ? 'Enabled (Metal)' : 'Enabled (DirectX 11)');
  const bufferModes = ['Single Buffer', 'Double Buffer (recommended)', 'Triple Buffer'];
  const detectedDevices = graphicsInfo?.devices || [];
  const videoDeviceOptions = [
    '<System Default>',
    ...detectedDevices,
    ...(generalSettings.videoDevice !== '<System Default>' && !detectedDevices.includes(generalSettings.videoDevice)
      ? [generalSettings.videoDevice]
      : []),
  ];
  const graphicsRestartNeeded = Boolean(
    graphicsInfo && (
      generalSettings.hwAccelMode !== graphicsInfo.bootHwAccelMode ||
      generalSettings.videoDevice !== graphicsInfo.bootVideoDevice
    )
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredGroups = TAB_GROUPS.map(group => ({
    ...group,
    items: group.items.filter(item =>
      !normalizedQuery ||
      item.label.toLowerCase().includes(normalizedQuery) ||
      t(item.label).toLowerCase().includes(normalizedQuery) ||
      group.title.toLowerCase().includes(normalizedQuery) ||
      t(group.title).toLowerCase().includes(normalizedQuery)
    ),
  })).filter(group => group.items.length > 0);

  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] z-[9999] flex items-center justify-center p-4">
      <div className="bg-white w-[840px] max-w-[95vw] h-[610px] max-h-[90vh] rounded-xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden relative">
        
        {/* Full-width Top Header Bar */}
        <div className="h-[48px] shrink-0 bg-white border-b border-slate-200 px-5 flex items-center justify-between">
          <div>
            <h2 className="text-[13.5px] font-semibold text-slate-800 leading-tight">{t('Settings')}</h2>
            <p className="text-[10.5px] font-normal text-slate-400 leading-tight">MyStudio</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            title={t('Close Settings')}
          >
            <X className="w-4 h-4" strokeWidth={2} />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Grouped Studio Sidebar */}
          <aside className="w-[188px] shrink-0 bg-[#F8FAFC] border-r border-slate-200 flex flex-col">
            <div className="px-2.5 pt-2.5 pb-2">
              <div className="relative">
                <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('Search settings...')}
                  className="w-full bg-white border border-slate-200 rounded-md pl-7 pr-6 py-1 text-[11px] text-slate-700 placeholder-slate-400 outline-none focus:border-[#2563EB] focus:ring-2 focus:ring-[#2563EB]/10 transition-all"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    title={t('Clear')}
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-2 pb-2.5 space-y-2">
              {filteredGroups.map(group => (
                <div key={group.title}>
                  <div className="px-2 mb-0.5 text-[9.5px] font-semibold tracking-wider text-slate-400 uppercase select-none">
                    {t(group.title)}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map(tab => {
                      const Icon = tab.icon;
                      const isActive = activeTab === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`w-full flex items-center space-x-2 px-2 py-[4.5px] rounded-md text-[11.5px] transition-colors relative cursor-pointer ${
                            isActive
                              ? 'bg-[#EBF4FF] text-[#1D4ED8] font-medium'
                              : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                          }`}
                        >
                          {isActive && (
                            <span className="absolute left-0 top-1 bottom-1 w-[2.5px] rounded-r bg-[#2563EB]" />
                          )}
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#2563EB]' : 'text-slate-400'}`} strokeWidth={1.9} />
                          <span className="truncate">{t(tab.label)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              {filteredGroups.length === 0 && (
                <div className="px-2 py-6 text-center text-[11px] text-slate-400">
                  {t('No matching settings')}
                </div>
              )}
            </div>
          </aside>

          {/* Content Area */}
          <div className="flex-1 flex flex-col h-full overflow-y-auto bg-[#F9FAFB] px-6 py-5">
          
          {/* Dynamic Content based on activeTab */}
          {activeTab === 'general' && (
            <div className="font-sans antialiased space-y-6 max-w-[600px]">
              <div className="flex items-center justify-between">
                <h1 className="text-[15.5px] font-semibold text-slate-800">{t('General Settings')}</h1>
                <div className="flex items-center space-x-5 mr-4">
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('mystudio-open-info'))}
                    className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-[11.5px] font-medium cursor-pointer"
                  >
                    <Info className="w-3.5 h-3.5 fill-current text-white" strokeWidth={1.2} />
                    <span>{t('About MyStudio')}</span>
                  </button>
                  <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-[11.5px] font-medium cursor-pointer">
                    <HelpCircle className="w-3.5 h-3.5 fill-current text-white" strokeWidth={1.2} />
                    <span>{t('Help Center')}</span>
                  </button>
                </div>
              </div>
              {/* Language */}
              <div>
                <label className="block text-[11.5px] font-medium text-slate-500 mb-2">{t('Language')}</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value as LanguageCode)}
                  className="w-[280px] bg-white border border-slate-300 rounded-md px-3 py-1.5 text-[12px] font-normal text-slate-700 outline-none focus:border-[#00a9eb] cursor-pointer"
                >
                  {SUPPORTED_LANGUAGES.map(lang => (
                    <option key={lang.code} value={lang.code}>{lang.label}</option>
                  ))}
                </select>
              </div>

              {/* Toggles */}
              <div className="space-y-3.5 py-1">
                {[
                  { key: 'asyncFrame', label: 'Asynchronous frame transmission' },
                  { key: 'keepSources', label: 'Keep my video sources connected when MyStudio is hidden' },
                  { key: 'overlayMode', label: 'Switch to Overlay Mode when MyStudio is hidden' },
                  { key: 'showLogo', label: 'Show MyStudio Logo' },
                ].map((item) => {
                  const isOn = generalSettings[item.key as 'asyncFrame' | 'keepSources' | 'overlayMode' | 'showLogo'];
                  return (
                    <label key={item.key} className="flex items-center space-x-3 cursor-pointer group">
                      <div className={`w-7 h-4 rounded-full relative transition-colors shrink-0 ${isOn ? 'bg-[#00a9eb]' : 'bg-slate-300'}`}>
                        <div className={`absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full shadow-xs transition-transform ${isOn ? 'translate-x-3' : 'translate-x-0'}`}></div>
                      </div>
                      <span className="text-[12px] font-normal tracking-[0.01em] text-slate-600 group-hover:text-slate-900 leading-relaxed">{t(item.label)}</span>
                      <input type="checkbox" className="hidden" checked={isOn} onChange={() => toggle(item.key as 'asyncFrame' | 'keepSources' | 'overlayMode' | 'showLogo')} />
                    </label>
                  );
                })}
              </div>

              {/* Hardware Acceleration */}
              <div>
                <label className="block text-[11.5px] font-medium text-slate-500 mb-2">
                  {t('Hardware Acceleration')} <span className="font-normal italic text-slate-400 ml-1.5">{t(accelStatusLabel)}</span>
                </label>
                <div className="flex space-x-3">
                  <select
                    value={generalSettings.hwAccelMode}
                    onChange={(e) => updateGeneralSetting('hwAccelMode', e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded-md px-3 py-1.5 text-[12px] font-normal text-slate-700 outline-none focus:border-[#00a9eb] cursor-pointer"
                  >
                    {accelModes.map((opt) => (
                      <option key={opt} value={opt}>{t(opt)}</option>
                    ))}
                  </select>
                  <select
                    value={generalSettings.hwBufferMode}
                    onChange={(e) => updateGeneralSetting('hwBufferMode', e.target.value)}
                    className="flex-1 bg-white border border-slate-300 rounded-md px-3 py-1.5 text-[12px] font-normal text-slate-700 outline-none focus:border-[#00a9eb] cursor-pointer"
                  >
                    {bufferModes.map((opt) => (
                      <option key={opt} value={opt}>{t(opt)}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Use Video Device */}
              <div>
                <label className="block text-[11.5px] font-medium text-slate-500 mb-2">{t('Use Video Device:')}</label>
                <select
                  value={generalSettings.videoDevice}
                  onChange={(e) => updateGeneralSetting('videoDevice', e.target.value)}
                  className="w-[280px] bg-white border border-slate-300 rounded-md px-3 py-1.5 text-[12px] font-normal text-slate-700 outline-none focus:border-[#00a9eb] cursor-pointer"
                >
                  {videoDeviceOptions.map((dev) => (
                    <option key={dev} value={dev}>{dev === '<System Default>' ? t('<System Default>') : dev}</option>
                  ))}
                </select>
                {graphicsRestartNeeded && (
                  <div className="mt-2.5 flex items-center gap-2 text-[11.5px] text-slate-500">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                    <span>{t('Restart required to apply graphics changes')}</span>
                    <button
                      type="button"
                      onClick={() => (window as any).electronAPI?.relaunchApp?.()}
                      className="inline-flex items-center gap-1 font-medium text-[#00a9eb] hover:text-[#0092cc] transition-colors cursor-pointer ml-0.5"
                    >
                      <RefreshCw className="w-3 h-3" strokeWidth={2.2} />
                      <span>{t('Restart Now')}</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="h-px bg-slate-200 w-full my-5"></div>

              {/* Virtual Webcams */}
              <div>
                <label className="block text-[11.5px] font-medium text-slate-500 mb-3">{t('Virtual Webcams')}</label>

                {(() => {
                  const cam = virtualCameras[0] || { id: 'vcam-1', name: 'MyStudio Virtual Webcam', builtIn: true };
                  const isActive = activeCameraIds.includes(cam.id);
                  const isEditing = editingVcamId === cam.id;

                  return (
                    <div
                      className={`group rounded-lg px-3.5 py-2.5 flex justify-between items-center bg-white shadow-xs transition-colors border ${
                        isActive ? 'border-[#00a9eb]' : 'border-slate-300'
                      }`}
                    >
                      <div className="flex items-center space-x-2 min-w-0 flex-1 pr-3">
                        {isEditing ? (
                          <input
                            type="text"
                            autoFocus
                            value={editingVcamName}
                            onChange={(e) => setEditingVcamName(e.target.value)}
                            onBlur={() => {
                              renameVirtualCamera(cam.id, editingVcamName);
                              setEditingVcamId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                renameVirtualCamera(cam.id, editingVcamName);
                                setEditingVcamId(null);
                              } else if (e.key === 'Escape') {
                                setEditingVcamId(null);
                              }
                            }}
                            className="w-full max-w-[260px] bg-white border border-[#00a9eb] rounded px-2 py-0.5 text-[12px] text-slate-700 outline-none"
                          />
                        ) : (
                          <>
                            <span
                              onDoubleClick={() => {
                                setEditingVcamId(cam.id);
                                setEditingVcamName(cam.name);
                              }}
                              className="text-slate-700 text-[12px] font-normal tracking-[0.01em] truncate cursor-text"
                              title={t('Rename Virtual Camera')}
                            >
                              {cam.name === 'MyStudio Virtual Webcam' ? t('MyStudio Virtual Webcam') : cam.name}
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingVcamId(cam.id);
                                setEditingVcamName(cam.name);
                              }}
                              title={t('Rename Virtual Camera')}
                              className="text-slate-400 hover:text-slate-600 transition-colors cursor-pointer shrink-0"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </>
                        )}
                      </div>

                      <div className="flex items-center shrink-0">
                        <label
                          className={`flex items-center ${isVcamToggling ? 'opacity-60 cursor-wait' : 'cursor-pointer'}`}
                          title={isActive ? t('Stop Virtual Camera') : t('Start Virtual Camera')}
                        >
                          <div className={`w-7 h-4 rounded-full relative transition-colors shrink-0 ${isActive ? 'bg-[#00a9eb]' : 'bg-slate-300'}`}>
                            <div className={`absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full shadow-xs transition-transform ${isActive ? 'translate-x-3' : 'translate-x-0'}`}></div>
                          </div>
                          <input
                            type="checkbox"
                            className="hidden"
                            disabled={isVcamToggling}
                            checked={isActive}
                            onChange={() => toggleVirtualCamera(cam.id)}
                          />
                        </label>
                      </div>
                    </div>
                  );
                })()}
                {vcamError && (
                  <p className="mt-2 text-[11px] text-amber-600">{vcamError}</p>
                )}
              </div>
            </div>
          )}

          {activeTab === 'account' && (
            user ? (
              <div className="w-full space-y-3.5">
                <div>
                  <h2 className="text-[16px] font-semibold text-slate-800 leading-tight">{t('Account')}</h2>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">{t('Manage your MyStudio profile, plan, and security')}</p>
                </div>

                {/* Account Hero Card */}
                <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-xs flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center space-x-3 min-w-0">
                    <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#3B82F6] to-[#4F46E5] text-white flex items-center justify-center text-lg font-bold shadow-sm shrink-0">
                      {user.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[14px] font-bold text-slate-800 truncate capitalize leading-snug">{user.name}</h3>
                      {activeLicense ? (() => {
                        const planStatus =
                          activeLicense.plan_status ||
                          (activeLicense.status === 'BLOCKED_BY_ADMIN' ? 'No License' : activeLicense.status);
                        const planName = activeLicense.plan || '';
                        const isNoPlan =
                          planStatus === 'No License' ||
                          planName === 'No Active Plan' ||
                          (planStatus === 'Inactive' && !planName);
                        const badgeText = isNoPlan
                          ? t('NO ACTIVE PLAN')
                          : planName
                            ? `${planName} ${t(planStatus)}`
                            : t(planStatus);
                        return (
                          <span className={`inline-block px-2 py-0.5 text-[10px] font-bold rounded-md mt-1 tracking-wide uppercase ${
                            planStatus === 'Active' ? 'bg-sky-50 text-sky-600 border border-sky-100' :
                            isNoPlan ? 'bg-slate-100 text-slate-500' :
                            'bg-amber-50 text-amber-700 border border-amber-100'
                          }`}>
                            {badgeText}
                          </span>
                        );
                      })() : (
                        <span className="inline-block px-2 py-0.5 bg-slate-100 text-slate-400 text-[10px] font-semibold rounded-md mt-1 uppercase animate-pulse">
                          {t('Loading...')}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={() => setActiveTab('subscriptions')}
                      className="px-3.5 py-1.5 bg-[#2563EB] hover:bg-[#1D4ED8] text-white text-xs font-medium rounded-lg transition-colors shadow-xs cursor-pointer"
                    >
                      {t('Upgrade')}
                    </button>
                    <button
                      type="button"
                      onClick={handleRefresh}
                      disabled={isRefreshing}
                      className="px-2.5 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg transition-colors flex items-center space-x-1.5 disabled:opacity-60 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-slate-500 ${isRefreshing ? 'animate-spin' : ''}`} />
                      <span>{t('Refresh')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountView(accountView === 'profile' ? 'devices' : 'profile')}
                      className={`px-2.5 py-1.5 border text-xs font-medium rounded-lg transition-colors flex items-center space-x-1.5 cursor-pointer ${
                        accountView === 'devices'
                          ? 'bg-[#EBF4FF] border-blue-200 text-[#1D4ED8]'
                          : 'bg-white hover:bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <Monitor className="w-3.5 h-3.5 text-slate-500" />
                      <span>{accountView === 'profile' ? t('Devices') : t('Profile')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onSuccess?.(null)}
                      className="px-2.5 py-1.5 bg-white hover:bg-red-50 border border-slate-200 hover:border-red-200 text-slate-700 hover:text-red-600 text-xs font-medium rounded-lg transition-colors flex items-center space-x-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5 text-slate-500" />
                      <span>{t('Logout')}</span>
                    </button>
                  </div>
                </div>

                {accountView === 'profile' ? (
                  <>
                    {/* Profile Details Card */}
                    <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                      <h4 className="text-[13.5px] font-semibold text-slate-800 mb-4">{t('Profile Details')}</h4>

                      <div className="grid grid-cols-2 gap-x-8 gap-y-4">
                        <div>
                          <div className="text-[11px] text-slate-400 font-medium mb-1">{t('Email')}</div>
                          {(!user.email || user.email.includes('@oauth.mystudio.com')) ? (
                            isAddingEmail ? (
                              <div className="flex flex-col space-y-1.5 mt-0.5 max-w-[220px]">
                                <input
                                  type="email"
                                  value={newEmail}
                                  onChange={e => { setNewEmail(e.target.value); setEmailError(''); }}
                                  placeholder={t('Email address')}
                                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[12px] text-slate-800 outline-none focus:border-[#2563EB]"
                                />
                                {emailError && <span className="text-[10px] text-red-500 leading-tight">{t(emailError)}</span>}
                                <div className="flex space-x-1.5 pt-0.5">
                                  <button
                                    disabled={loading}
                                    onClick={async () => {
                                      if (!newEmail || !newEmail.includes('@')) return setEmailError('Invalid email');
                                      setEmailError('');
                                      setLoading(true);
                                      try {
                                        const token = (user as { token?: string } | null)?.token;
                                        const res = await fetch(`${API_BASE_URL}/v1/auth/email`, {
                                          method: 'POST',
                                          headers: {
                                            'Content-Type': 'application/json',
                                            ...(token ? { Authorization: `Bearer ${token}` } : {}),
                                          },
                                          body: JSON.stringify({ email: user.email || user.name, new_email: newEmail })
                                        });
                                        const data = await res.json();
                                        if (!res.ok || data.error) throw new Error(data.error || 'Failed to add email');
                                        if (onSuccess) onSuccess({ ...user, email: newEmail });
                                        setIsAddingEmail(false);
                                      } catch (err: any) {
                                        setEmailError(err.message || 'Error saving email');
                                      } finally {
                                        setLoading(false);
                                      }
                                    }}
                                    className="px-2.5 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-md text-[11px] font-medium transition-colors"
                                  >
                                    {t('Save')}
                                  </button>
                                  <button onClick={() => setIsAddingEmail(false)} className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md text-[11px] font-medium transition-colors">
                                    {t('Cancel')}
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => { setIsAddingEmail(true); setEmailError(''); setNewEmail(''); }}
                                className="text-[12.5px] text-[#2563EB] font-medium hover:text-[#1D4ED8] hover:underline flex items-center cursor-pointer"
                              >
                                <Plus className="w-3.5 h-3.5 mr-1" />
                                {t('Add Email')}
                              </button>
                            )
                          ) : (
                            <div className="text-[13px] text-slate-700 font-medium truncate" title={user.email}>
                              {user.email}
                            </div>
                          )}
                        </div>

                        <div>
                          <div className="text-[11px] text-slate-400 font-medium mb-1">{t('Phone Number')}</div>
                          {user.phone ? (
                            <div className="text-[13px] text-slate-700 font-medium truncate">
                              {user.phone.length === 10 ? `+91 ${user.phone}` : user.phone}
                            </div>
                          ) : isAddingPhone ? (
                            <div className="flex flex-col space-y-1.5 mt-0.5 max-w-[200px]">
                              <input
                                type="text"
                                value={newPhone}
                                onChange={e => { setNewPhone(e.target.value.replace(/\D/g, '').slice(0, 10)); setPhoneError(''); }}
                                placeholder={t('10-digit number')}
                                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-[12px] text-slate-800 outline-none focus:border-[#2563EB]"
                              />
                              {phoneError && <span className="text-[10px] text-red-500 leading-tight">{t(phoneError)}</span>}
                              <div className="flex space-x-1.5 pt-0.5">
                                <button
                                  disabled={loading}
                                  onClick={async () => {
                                    if (newPhone.length !== 10) return setPhoneError('Must be 10 digits');
                                    setPhoneError('');
                                    setLoading(true);
                                    try {
                                      const token = (user as { token?: string } | null)?.token;
                                      const res = await fetch(`${API_BASE_URL}/v1/auth/phone`, {
                                        method: 'POST',
                                        headers: {
                                          'Content-Type': 'application/json',
                                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                                        },
                                        body: JSON.stringify({ email: user.email || user.name, phone: newPhone })
                                      });
                                      const data = await res.json();
                                      if (!res.ok || data.error) throw new Error(data.error || 'Failed to add phone');
                                      if (onSuccess) onSuccess({ ...user, phone: newPhone });
                                      setIsAddingPhone(false);
                                    } catch (err: any) {
                                      setPhoneError(err.message || 'Error saving phone');
                                    } finally {
                                      setLoading(false);
                                    }
                                  }}
                                  className="px-2.5 py-1 bg-[#2563EB] hover:bg-[#1D4ED8] text-white rounded-md text-[11px] font-medium transition-colors"
                                >
                                  {t('Save')}
                                </button>
                                <button onClick={() => setIsAddingPhone(false)} className="px-2.5 py-1 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-md text-[11px] font-medium transition-colors">
                                  {t('Cancel')}
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => { setIsAddingPhone(true); setPhoneError(''); setNewPhone(''); }}
                              className="text-[12.5px] text-[#2563EB] font-medium hover:text-[#1D4ED8] hover:underline flex items-center cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5 mr-1" />
                              {t('Add Number')}
                            </button>
                          )}
                        </div>

                        <div>
                          <div className="text-[11px] text-slate-400 font-medium mb-1">{t('Account Status')}</div>
                          {isAccountBlocked ? (
                            <div className="text-[13px] text-red-600 font-medium flex items-center">
                              <span className="w-2 h-2 rounded-full bg-red-500 mr-2"></span>
                              {t('Blocked')}
                            </div>
                          ) : (
                            <div className="text-[13px] text-emerald-600 font-medium flex items-center">
                              <span className="w-2 h-2 rounded-full bg-emerald-500 mr-2"></span>
                              {t('Active')}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Security & Password Card (only for email/userId & password accounts) */}
                    {user.user_id?.startsWith('TR-U') && (
                      <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                        <h4 className="text-[13.5px] font-semibold text-slate-800">{t('Security & Password')}</h4>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {t('Keep your MyStudio account protected with a strong password')}
                        </p>

                        {isUpdatingPassword ? (
                          <div className="mt-4 pt-4 border-t border-slate-100 space-y-3 max-w-[320px]">
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">{t('Current Password')}</label>
                              <input type="password" value={currentPassword} onChange={e => { setCurrentPassword(e.target.value); setPasswordError(''); setPasswordSuccess(''); }} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB]" />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">{t('New Password')}</label>
                              <input type="password" value={newPassword} onChange={e => { setNewPassword(e.target.value); setPasswordError(''); setPasswordSuccess(''); }} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB]" />
                            </div>
                            <div>
                              <label className="block text-[11px] font-semibold text-slate-500 mb-1">{t('Confirm New Password')}</label>
                              <input type="password" value={confirmPassword} onChange={e => { setConfirmPassword(e.target.value); setPasswordError(''); setPasswordSuccess(''); }} className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-[12.5px] text-slate-800 outline-none focus:border-[#2563EB]" />
                            </div>

                            {passwordError && <div className="text-[11px] font-medium text-red-500 bg-red-50 p-2 rounded-lg border border-red-100">{t(passwordError)}</div>}
                            {passwordSuccess && <div className="text-[11px] font-medium text-emerald-600 bg-emerald-50 p-2 rounded-lg border border-emerald-100">{t(passwordSuccess)}</div>}

                            <div className="flex space-x-2 pt-1">
                              <button
                                disabled={loading}
                                onClick={async () => {
                                  if (!currentPassword || !newPassword || !confirmPassword) return setPasswordError('Please fill all fields');
                                  if (newPassword !== confirmPassword) return setPasswordError('New passwords do not match');

                                  setPasswordError('');
                                  setPasswordSuccess('');
                                  setLoading(true);

                                  try {
                                    const token = (user as { token?: string } | null)?.token;
                                    const res = await fetch(`${API_BASE_URL}/v1/auth/password`, {
                                      method: 'POST',
                                      headers: {
                                        'Content-Type': 'application/json',
                                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                                      },
                                      body: JSON.stringify({ email: user?.email || user?.name, current_password: currentPassword, new_password: newPassword })
                                    });
                                    const data = await res.json();
                                    if (!res.ok || data.error) throw new Error(data.error || 'Failed to update password');
                                    if (data.token && onSuccess) {
                                      onSuccess({ ...user, token: data.token });
                                    }

                                    setPasswordSuccess('Password updated successfully!');
                                    setCurrentPassword('');
                                    setNewPassword('');
                                    setConfirmPassword('');
                                    setTimeout(() => setIsUpdatingPassword(false), 2000);
                                  } catch (err: any) {
                                    setPasswordError(err.message || 'Network error');
                                  } finally {
                                    setLoading(false);
                                  }
                                }}
                                className={`px-4 py-1.5 text-white rounded-lg text-xs font-medium transition-colors flex items-center space-x-1.5 ${loading ? 'bg-slate-400 cursor-not-allowed' : 'bg-[#2563EB] hover:bg-[#1D4ED8]'}`}
                              >
                                {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                                <span>{loading ? t('Saving...') : t('Save Password')}</span>
                              </button>
                              <button
                                disabled={loading}
                                onClick={() => setIsUpdatingPassword(false)}
                                className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-xs font-medium transition-colors"
                              >
                                {t('Cancel')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => { setIsUpdatingPassword(true); setPasswordError(''); setPasswordSuccess(''); }}
                            className="mt-3.5 px-3.5 py-1.5 border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-medium transition-colors bg-white cursor-pointer"
                          >
                            {t('Update Password')}
                          </button>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[13.5px] font-semibold text-slate-800">{t('Connected Devices')}</h4>
                      <button
                        type="button"
                        onClick={() => setAccountView('profile')}
                        className="text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
                      >
                        {t('Back to Profile')}
                      </button>
                    </div>
                    <div className="border border-slate-200 rounded-lg p-3.5 flex items-center justify-between bg-slate-50/70">
                      <div className="flex items-center space-x-3 text-slate-700">
                        <Monitor className="w-4 h-4 text-slate-400" />
                        <span className="text-[13px] font-medium">{user.name.split('@')[0]}-desktop</span>
                      </div>
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-50 text-emerald-600">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mr-1.5" />
                        {t('Online')}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full space-y-3.5">
                <div>
                  <h2 className="text-[16px] font-semibold text-slate-800 leading-tight">{t('Account')}</h2>
                  <p className="text-[11.5px] text-slate-500 mt-0.5">{t('Sign in to link your devices and sync your MyStudio plan')}</p>
                </div>

              {/* OAuth Card */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs">
                <h4 className="text-[13px] font-semibold text-slate-800 mb-3">{t('Use existing account')}</h4>
                <div className="grid grid-cols-3 gap-3">
                  <button disabled={loading || oauthWaiting} onClick={() => handleOAuth('facebook')} className="flex items-center justify-center space-x-2 bg-[#3b5998] hover:bg-[#2d4373] disabled:opacity-60 text-white rounded-lg py-2 transition-colors shadow-xs cursor-pointer">
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>
                    <span className="text-xs font-medium">Facebook</span>
                  </button>
                  <button disabled={loading || oauthWaiting} onClick={() => handleOAuth('twitter')} className="flex items-center justify-center space-x-2 bg-[#00aced] hover:bg-[#008fca] disabled:opacity-60 text-white rounded-lg py-2 transition-colors shadow-xs cursor-pointer">
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24"><path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/></svg>
                    <span className="text-xs font-medium">Twitter</span>
                  </button>
                  <button disabled={loading || oauthWaiting} onClick={() => handleOAuth('google')} className="flex items-center justify-center space-x-2 bg-[#5484ea] hover:bg-[#3d6ed7] disabled:opacity-60 text-white rounded-lg py-2 transition-colors shadow-xs cursor-pointer">
                    <div className="bg-white p-0.5 rounded-sm flex items-center justify-center">
                      <svg className="w-3.5 h-3.5" viewBox="0 0 24 24"><path d="M23.49 12.275c0-.79-.07-1.54-.19-2.275H12v4.51h6.476a5.556 5.556 0 01-2.413 3.64v3.013h3.9c2.285-2.106 3.601-5.207 3.601-8.628z" fill="#4285F4"/><path d="M12 24c3.24 0 5.95-1.076 7.925-2.915l-3.9-3.012c-1.08.723-2.454 1.15-4.025 1.15-3.09 0-5.712-2.087-6.643-4.896H1.31v3.111C3.284 21.365 7.29 24 12 24z" fill="#34A853"/><path d="M5.357 14.327a7.2 7.2 0 01-.378-2.327c0-.81.14-1.59.378-2.327V6.562H1.31A11.968 11.968 0 000 12c0 1.93.456 3.754 1.25 5.378l4.107-3.051z" fill="#FBBC05"/><path d="M12 4.776c1.76 0 3.34.606 4.584 1.79l3.44-3.44C17.946 1.19 15.236 0 12 0 7.29 0 3.284 2.635 1.31 6.562l4.047 3.11C6.288 6.863 8.91 4.776 12 4.776z" fill="#EA4335"/></svg>
                    </div>
                    <span className="text-xs font-medium">Google</span>
                  </button>
                </div>
                {oauthWaiting && (
                  <div className="mt-3 flex items-center justify-between text-xs text-sky-700 bg-sky-50 border border-sky-100 rounded-lg px-3 py-2">
                    <span>{t('Complete sign-in in your browser...')}</span>
                    <button type="button" onClick={handleCancelOAuth} className="font-semibold hover:underline ml-3">{t('Cancel')}</button>
                  </div>
                )}
              </div>

              {/* Email Login Card */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (loading || oauthWaiting) return;
                  if (!accountEmail.trim() || !accountPassword) {
                    setError('Please enter your email and password');
                    return;
                  }
                  try {
                    setLoading(true);
                    setError('');
                    const res = await fetch(`${API_BASE_URL}/v1/auth/login`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ email_or_phone: accountEmail.trim(), password: accountPassword })
                    });
                    const data = await res.json();
                    if (!res.ok || data.error) {
                      setError(data.error || 'Login failed');
                    } else {
                      onSuccess?.({ name: data.name, email: data.email || accountEmail.trim().toLowerCase(), phone: data.phone, user_id: data.user_id, token: data.token });
                    }
                  } catch {
                    setError('Network error. Is the server running?');
                  } finally {
                    setLoading(false);
                  }
                }}
                className="bg-white border border-slate-200 rounded-xl p-5 shadow-xs space-y-4"
              >
                <h4 className="text-[13px] font-semibold text-slate-800">{t('Sign in with Email')}</h4>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1.5">{t('E-mail')}</label>
                    <input
                      type="email"
                      value={accountEmail}
                      onChange={(e) => {
                        setAccountEmail(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder="live.mystudio@gmail.com"
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-700 outline-none focus:border-[#2563EB] placeholder-slate-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 mb-1.5">{t('Password')}</label>
                    <input
                      type="password"
                      value={accountPassword}
                      onChange={(e) => {
                        setAccountPassword(e.target.value);
                        if (error) setError('');
                      }}
                      placeholder={t('Password')}
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-[12.5px] text-slate-700 outline-none focus:border-[#2563EB] placeholder-slate-400"
                    />
                  </div>
                </div>

                {error && (
                  <div className="text-red-500 text-xs font-medium bg-red-50 border border-red-100 rounded-lg px-3 py-2">
                    {error}
                  </div>
                )}

                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center space-x-4 text-xs">
                    <button type="button" className="text-slate-500 hover:text-[#2563EB] font-medium cursor-pointer">{t('Forgot password')}</button>
                    <button type="button" onClick={() => { onClose(); onOpenAuth?.('signup'); }} className="text-[#2563EB] hover:text-[#1D4ED8] font-medium cursor-pointer">{t('Create account')}</button>
                  </div>

                  <button
                    type="submit"
                    disabled={loading || oauthWaiting}
                    className={`px-5 py-2 text-white rounded-lg text-xs font-medium transition-colors shadow-xs flex items-center space-x-2 cursor-pointer ${loading ? 'bg-slate-400 cursor-not-allowed' : 'bg-[#2563EB] hover:bg-[#1D4ED8]'}`}
                  >
                    {loading && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    <span>{loading ? t('Logging in...') : t('Login')}</span>
                  </button>
                </div>
              </form>
            </div>
            )
          )}

          {activeTab === 'subscriptions' && (
            <div className="space-y-8 max-w-[600px]">
              <div className="flex items-center justify-between mb-8">
                <h1 className="text-lg font-light text-slate-600">{t('Subscription Management')}</h1>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  <HelpCircle className="w-4 h-4 fill-current text-white" strokeWidth={1} />
                  <span>{t('Features & Pricing')}</span>
                </button>
              </div>

              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-500">{t('Your subscriptions')}</label>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                  <span>{t('Refresh')}</span>
                </button>
              </div>

              <div className="mt-12">
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Have a promo code?')}</label>
                <div className="flex space-x-3">
                  <input type="text" placeholder={t('Enter your code')} className="flex-1 bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] placeholder-slate-400" />
                  <button className="bg-[#00a9eb] hover:bg-[#0092cc] text-white px-6 py-1.5 rounded text-xs font-medium transition-colors">{t('Apply')}</button>
                </div>
              </div>
            </div>
          )}



          {activeTab === 'recordings' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Recording Settings')}</h1>
              
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Save to')}</label>
                <div className="flex space-x-2">
                  <input 
                    type="text" 
                    value={recordingPath} 
                    onChange={(e) => setRecordingPath(e.target.value)}
                    placeholder={t('Select recordings folder...')}
                    className="flex-1 bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" 
                  />
                  <button 
                    onClick={handleSelectRecordingFolder}
                    className="px-3 border border-slate-300 rounded text-slate-500 hover:bg-slate-50 transition-colors"
                  >
                    ...
                  </button>
                </div>
              </div>

              <label className="flex items-center space-x-3 cursor-pointer group">
                <div className={`w-10 h-5 rounded-full relative transition-colors ${isRecordingSaveCopyEnabled ? 'bg-[#00a9eb]' : 'bg-slate-300'}`}>
                  <div className={`absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform ${isRecordingSaveCopyEnabled ? 'translate-x-5' : 'translate-x-0'}`}></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Save Copy')}</span>
                <input type="checkbox" className="hidden" checked={isRecordingSaveCopyEnabled} onChange={(e) => {
                  setIsRecordingSaveCopyEnabled(e.target.checked);
                  localStorage.setItem('mystudio_recording_save_copy', String(e.target.checked));
                }} />
              </label>

              {isRecordingSaveCopyEnabled && (
                <div className="pl-6 space-y-2">
                  {recordingCopyPaths.map((cp, idx) => (
                    <div key={idx} className="flex items-center space-x-2">
                      <div className="flex-1 bg-slate-50 border border-slate-200 rounded px-3 py-1.5 text-xs text-slate-600 truncate">{cp}</div>
                      <button onClick={() => {
                        const newPaths = recordingCopyPaths.filter((_, i) => i !== idx);
                        setRecordingCopyPaths(newPaths);
                        localStorage.setItem('mystudio_recording_copy_paths', JSON.stringify(newPaths));
                      }} className="p-1.5 text-slate-400 hover:text-red-500 transition-colors"><X className="w-4 h-4" /></button>
                    </div>
                  ))}
                  <button onClick={handleAddRecordingCopyPath} className="text-xs text-[#00a9eb] hover:text-[#0092cc] font-medium flex items-center space-x-1">
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('Add location')}</span>
                  </button>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Output File Naming')}</label>
                <div className="flex items-center space-x-3">
                  <input type="text" value={recordingPrefix} onChange={(e) => {
                    setRecordingPrefix(e.target.value);
                    localStorage.setItem('mystudio_recording_prefix', e.target.value);
                  }} className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                  <span className="text-xs text-slate-500">+ 1, 2, 3 ...</span>
                </div>
              </div>

              <div className="h-px bg-slate-200 w-full my-6"></div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Recording Format')}</label>
                <select value={recordingFormat} onChange={(e) => {
                  setRecordingFormat(e.target.value);
                  localStorage.setItem('mystudio_recording_format', e.target.value);
                }} className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option value="MP4">MP4</option>
                  {/* <option value="GIF">GIF</option> */}
                  {/* <option value="FLV">FLV</option> */}
                  <option value="MKV">MKV</option>
                  <option value="MOV">MOV</option>
                </select>
              </div>

              <div className={recordingFormat === 'GIF' ? 'opacity-40 pointer-events-none select-none transition-opacity' : 'transition-opacity'}>
                <div className="space-y-6">
                  <div>
                    <label className="flex items-center text-xs font-semibold text-slate-500 mb-2">
                      <span>{t('Encoder')}</span>
                      <HelpCircle className="w-3.5 h-3.5 ml-1 text-[#00a9eb]" />
                </label>
                <select value={recordingEncoder} disabled={recordingFormat === 'GIF'} onChange={(e) => {
                  setRecordingEncoder(e.target.value);
                  localStorage.setItem('mystudio_recording_encoder', e.target.value);
                }} className={`w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${recordingFormat === 'GIF' ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`}>
                  <option value="Software H.264 Encoder">Software H.264 Encoder</option>
                  <option value="Intel Quick Sync (Hardware)">Intel Quick Sync (Hardware)</option>
                  <option value="NVidia Encoder (Hardware)">NVidia Encoder (Hardware)</option>
                  <option value="AMD VCE (Hardware)">AMD VCE (Hardware)</option>
                  <option value="Cisco OpenH264">Cisco OpenH264</option>
                </select>
              </div>

              <div className={`flex space-x-6 ${useRecommendedBitrate && recordingFormat !== 'GIF' ? 'opacity-40 pointer-events-none select-none transition-opacity' : 'transition-opacity'}`}>
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Bitrate type')}</label>
                  <select value={bitrateType} disabled={useRecommendedBitrate || recordingFormat === 'GIF'} onChange={(e) => {
                    setBitrateType(e.target.value);
                    localStorage.setItem('mystudio_recording_bitrate_type', e.target.value);
                  }} className={`w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${useRecommendedBitrate || recordingFormat === 'GIF' ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`}>
                    <option value="CBR">CBR</option>
                    <option value="VBR">VBR</option>
                  </select>
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Video bitrate (Kbit/s)')}</label>
                  <input type="text" disabled={recordingFormat === 'GIF'} value={videoBitrate} onChange={(e) => {
                    let val = e.target.value.replace(/\D/g, '');
                    if (val !== '') {
                      const num = parseInt(val, 10);
                      if (num > 99999) val = '99999';
                    }
                    setVideoBitrate(val);
                    localStorage.setItem('mystudio_recording_video_bitrate', val || '3000');
                  }} onBlur={(e) => {
                    let val = e.target.value;
                    if (val === '' || parseInt(val, 10) < 1) {
                      setVideoBitrate('1');
                      localStorage.setItem('mystudio_recording_video_bitrate', '1');
                    }
                  }} className={`w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${recordingFormat === 'GIF' ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`} />
                </div>
                {bitrateType === 'VBR' && (
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Max bitrate (Kbit/s)')}</label>
                    <input type="text" value={maxBitrate} onChange={(e) => {
                      let val = e.target.value.replace(/\D/g, '');
                      if (val !== '') {
                        const num = parseInt(val, 10);
                        if (num > 99999) val = '99999';
                      }
                      setMaxBitrate(val);
                      localStorage.setItem('mystudio_recording_max_bitrate', val || '20000');
                    }} onBlur={(e) => {
                      let val = e.target.value;
                      if (val === '' || parseInt(val, 10) < 1) {
                        setMaxBitrate('1');
                        localStorage.setItem('mystudio_recording_max_bitrate', '1');
                      }
                    }} disabled={useRecommendedBitrate} className={`w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${useRecommendedBitrate ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`} />
                  </div>
                )}
              </div>

                <label className="flex items-center space-x-3 cursor-pointer group">
                  <div className={`w-10 h-5 rounded-full relative transition-colors ${useRecommendedBitrate ? 'bg-[#00a9eb]' : 'bg-slate-300'}`}>
                    <div className={`absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform ${useRecommendedBitrate ? 'translate-x-5' : 'translate-x-0'}`}></div>
                  </div>
                  <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Use recommended bitrate settings')}</span>
                  <input type="checkbox" disabled={recordingFormat === 'GIF'} className="hidden" checked={useRecommendedBitrate} onChange={(e) => {
                  const checked = e.target.checked;
                  setUseRecommendedBitrate(checked);
                  localStorage.setItem('mystudio_recording_use_recommended_bitrate', String(checked));
                  if (checked) {
                    setVideoBitrate('3000');
                    localStorage.setItem('mystudio_recording_video_bitrate', '3000');
                    setMaxBitrate('20000');
                    localStorage.setItem('mystudio_recording_max_bitrate', '20000');
                    setBitrateType('CBR');
                    localStorage.setItem('mystudio_recording_bitrate_type', 'CBR');
                  }
                }} />
              </label>

                <div>
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Preset')}</label>
                  <select value={recordingPreset} disabled={recordingFormat === 'GIF'} onChange={(e) => {
                    setRecordingPreset(e.target.value);
                    localStorage.setItem('mystudio_recording_preset', e.target.value);
                  }} className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option value="Quality">{t('Quality')}</option>
                  <option value="Balanced">{t('Balanced')}</option>
                  <option value="Speed">{t('Speed')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Audio bitrate (Kbit/s)')}</label>
                <select value={audioBitrate} disabled={recordingFormat === 'GIF'} onChange={(e) => {
                  setAudioBitrate(e.target.value);
                  localStorage.setItem('mystudio_recording_audio_bitrate', e.target.value);
                }} className={`w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${recordingFormat === 'GIF' ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`}>
                  <option value="96">96</option>
                  <option value="128">128</option>
                  <option value="160">160</option>
                  <option value="192">192</option>
                </select>
              </div>
            </div>
            </div>
            </div>
          )}

          {activeTab === 'video' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Video Settings')}</h1>
              
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-4">{t('Select the resolutions you want to make available on the MyStudio Main Window')}</label>
                
                <div className="grid grid-cols-3 gap-y-4 gap-x-2 mb-6">
                  {/* Col 1 */}
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">160x120</span></label>
                  {/* Col 2 */}
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">512x384</span></label>
                  {/* Col 3 */}
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-[#00a9eb]"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-4"></div></div><span className="text-xs text-slate-600">1280x720</span></label>

                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">176x144</span></label>
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-[#00a9eb]"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-4"></div></div><span className="text-xs text-slate-600">640x360</span></label>
                  <label className="flex items-center space-x-2 opacity-50 cursor-not-allowed group"><svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="5" y="11" width="14" height="10" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></svg><span className="text-xs text-slate-600">1280x960</span></label>

                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">320x180</span></label>
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-[#00a9eb]"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-4"></div></div><span className="text-xs text-slate-600">640x480</span></label>
                  <label className="flex items-center space-x-2 opacity-50 cursor-not-allowed group"><svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="5" y="11" width="14" height="10" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></svg><span className="text-xs text-slate-600">1600x1200</span></label>

                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-[#00a9eb]"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-4"></div></div><span className="text-xs text-slate-600">320x240</span></label>
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">800x600</span></label>
                  <label className="flex items-center space-x-2 opacity-50 cursor-not-allowed group"><svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="5" y="11" width="14" height="10" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></svg><span className="text-xs text-slate-600">1920x1080</span></label>

                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">352x288</span></label>
                  <label className="flex items-center space-x-2 cursor-pointer group"><div className="w-8 h-4 rounded-full relative transition-colors bg-slate-300"><div className="absolute top-0.5 left-0.5 bg-white w-3 h-3 rounded-full transition-transform translate-x-0"></div></div><span className="text-xs text-slate-600">1024x768</span></label>
                  <label className="flex items-center space-x-2 opacity-50 cursor-not-allowed group"><svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="5" y="11" width="14" height="10" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></svg><span className="text-xs text-slate-600">1920x1440</span></label>

                  <div className="col-span-2"></div>
                  <label className="flex items-center space-x-2 opacity-50 cursor-not-allowed group"><svg className="w-4 h-4 text-amber-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><rect x="5" y="11" width="14" height="10" rx="2" ry="2" /><path d="M7 11V7a5 5 0 0110 0v4" /></svg><span className="text-xs text-slate-600">3840x2160</span></label>
                </div>

                <div className="flex items-center space-x-8 mb-8 mt-4 border-b border-slate-200 pb-4">
                  <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                    <span>{t('Select All')}</span>
                  </button>
                  <button className="flex items-center space-x-1.5 text-slate-400 hover:text-slate-600 text-xs font-medium">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                    <span>{t('Clear All')}</span>
                  </button>
                  <div className="flex-1 text-right">
                    <button className="text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">{t('Reset to default')}</button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Frames per second (FPS)')}</label>
                <select value={recordingFramerate} disabled={recordingFormat === 'GIF'} onChange={(e) => {
                  setRecordingFramerate(e.target.value);
                  localStorage.setItem('mystudio_recording_framerate', e.target.value);
                }} className={`w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] ${recordingFormat === 'GIF' ? 'opacity-70 bg-slate-50 cursor-not-allowed' : ''}`}>
                  <option>30</option>
                  <option>60</option>
                </select>
              </div>

              <div className="h-px bg-slate-200 w-full my-6"></div>

              <label className="flex items-center space-x-3 cursor-pointer group">
                <div className="w-10 h-5 rounded-full relative transition-colors bg-[#00a9eb]">
                  <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-5"></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Enable antialiasing for live preview rendering')}</span>
              </label>

              <div className="h-px bg-slate-200 w-full my-6"></div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Multimedia framework for video files')}</label>
                <select className="w-[400px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>{t('Prefer Media Foundation (Hardware)')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Web-camera MJPEG decoder')}</label>
                <select className="w-[400px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>{t('Auto')}</option>
                </select>
              </div>
            </div>
          )}

          {activeTab === 'audio' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Audio Settings')}</h1>
              
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Audio Playback Device')}</label>
                <select className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>{t('Default playback device')}</option>
                </select>
              </div>

              <label className="flex items-center space-x-3 cursor-pointer group mt-6">
                <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300">
                  <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Listen to the Sound From Your Microphones')}</span>
              </label>

              <p className="text-xs text-slate-400 italic font-light">
                {t('Note: All added microphones and system sounds will be played back through the audio playback device for testing.')}
              </p>

              <div className="mt-8">
                <label className="flex items-center space-x-3 cursor-pointer group mb-4">
                  <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300">
                    <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                  </div>
                  <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Noise Suppression')}</span>
                </label>

                <div className="flex items-center space-x-4">
                  <span className="text-xs text-slate-500">0 dB</span>
                  <div className="flex-1 h-1 bg-slate-200 rounded-full relative">
                    <div className="absolute left-0 top-0 h-full bg-[#00a9eb] rounded-full w-[10%]"></div>
                    <div className="absolute top-1/2 -translate-y-1/2 left-[10%] w-3 h-3 bg-[#00a9eb] rounded-full shadow cursor-pointer"></div>
                  </div>
                  <span className="text-xs text-slate-500">-50 dB</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'network' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Network Settings')}</h1>
              
              <label className="flex items-center space-x-3 cursor-pointer group mb-6">
                <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300">
                  <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Use proxy settings')}</span>
              </label>

              <div className="flex space-x-4">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Address')}</label>
                  <input type="text" placeholder="http://" className="w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] placeholder-slate-400" />
                </div>
                <div className="w-24">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Port')}</label>
                  <input type="text" defaultValue="0" className="w-full bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Username')}</label>
                <input type="text" placeholder={t('Optional')} className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] placeholder-slate-400" />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Password')}</label>
                <input type="text" placeholder={t('Optional')} className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb] placeholder-slate-400" />
              </div>
            </div>
          )}

          {activeTab === 'game' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Game Settings')}</h1>
              
              <label className="flex items-center space-x-3 cursor-pointer group mb-2">
                <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300">
                  <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Launch game when choosing it as a video source')}</span>
              </label>

              <p className="text-xs text-slate-400 italic font-light mb-4">
                {t('Add System sound as an audio input to capture game audio')}
              </p>

              <div className="h-px bg-slate-200 w-full mb-6 mt-4"></div>

              <button className="flex items-center space-x-2 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>{t('Add Game')}</span>
              </button>
            </div>
          )}

          {activeTab === 'desktop' && (
            <div className="space-y-6 max-w-[600px]">
              <div className="flex items-center justify-between mb-8">
                <h1 className="text-lg font-light text-slate-600">{t('Desktop Settings')}</h1>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  {/* <HelpCircle className="w-4 h-4 fill-current text-white" strokeWidth={1} /> */}
                  {/* <span>Learn how to use Desktop Capture</span> */}
                </button>
              </div>
              
              <div className="space-y-4">
                {[
                  { id: 'desktop1', label: 'Capture cursor', checked: true },
                  { id: 'desktop2', label: 'Capture layered windows', checked: false },
                  { id: 'desktop3', label: 'Animate mouse clicks', checked: true },
                  { id: 'desktop4', label: 'Show rectangle around cursor', checked: true },
                  { id: 'desktop5', label: 'Stick rectangle to mouse cursor', checked: false },
                  { id: 'desktop6', label: 'Accelerated capturing (Windows 8.1 or higher)', checked: true },
                  { id: 'desktop7', label: 'Capture Hardware Accelerated Windows (Windows 8.1 or higher)', checked: false },
                ].map(item => (
                  <label key={item.id} className="flex items-center space-x-3 cursor-pointer group">
                    <div className={`w-10 h-5 rounded-full relative transition-colors ${item.checked ? 'bg-[#00a9eb]' : 'bg-slate-300'}`}>
                      <div className={`absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform ${item.checked ? 'translate-x-5' : 'translate-x-0'}`}></div>
                    </div>
                    <span className="text-xs text-slate-600 group-hover:text-slate-900">{t(item.label)}</span>
                  </label>
                ))}
              </div>

              <div className="h-px bg-slate-200 w-full my-6"></div>

              <div className="space-y-6">
                <div className="flex items-center space-x-6">
                  <span className="text-xs font-semibold text-slate-500 w-20">{t('Zoom in:')}</span>
                  <div className="flex items-center space-x-3">
                    <div className="bg-slate-100 border border-slate-200 text-slate-400 font-medium px-4 py-1.5 rounded text-xs min-w-[50px] text-center">Alt</div>
                    <Plus className="w-4 h-4 text-slate-400" />
                    <div className="bg-white border border-slate-300 text-slate-600 font-medium px-4 py-1.5 rounded text-xs min-w-[50px] text-center shadow-sm">A</div>
                  </div>
                </div>

                <div className="flex items-center space-x-6">
                  <span className="text-xs font-semibold text-slate-500 w-20">{t('Zoom out:')}</span>
                  <div className="flex items-center space-x-3">
                    <div className="bg-slate-100 border border-slate-200 text-slate-400 font-medium px-4 py-1.5 rounded text-xs min-w-[50px] text-center">Alt</div>
                    <Plus className="w-4 h-4 text-slate-400" />
                    <div className="bg-white border border-slate-300 text-slate-600 font-medium px-4 py-1.5 rounded text-xs min-w-[50px] text-center shadow-sm">S</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rtmp-streaming' && (
            <div className="space-y-6 max-w-[600px] relative">
              <div className="flex items-center justify-between mb-8">
                <h1 className="text-lg font-light text-slate-600">{t('RTMP Streaming Settings')}</h1>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  <HelpCircle className="w-4 h-4 fill-current text-white" strokeWidth={1} />
                  <span>{t('Learn how to use RTMP')}</span>
                </button>
              </div>

              <div>
                <label className="flex items-center text-xs font-semibold text-slate-500 mb-2">
                  <span>{t('Encoder')}</span>
                  <HelpCircle className="w-3.5 h-3.5 ml-1 text-[#00a9eb]" />
                </label>
                <select className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>{t('Intel Quick Sync (Hardware)')}</option>
                </select>
              </div>

              <div className="flex space-x-6">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Bitrate type')}</label>
                  <select disabled className="w-full bg-slate-50 text-slate-400 border border-slate-200 rounded px-3 py-1.5 text-xs outline-none cursor-not-allowed">
                    <option>CBR</option>
                  </select>
                </div>
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Video bitrate (Kbit/s)')}</label>
                  <input type="text" disabled defaultValue="3000" className="w-full bg-slate-50 text-slate-400 border border-slate-200 rounded px-3 py-1.5 text-xs outline-none cursor-not-allowed" />
                </div>
              </div>

              <label className="flex items-center space-x-3 cursor-pointer group">
                <div className="w-10 h-5 rounded-full relative transition-colors bg-[#00a9eb]">
                  <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-5"></div>
                </div>
                <span className="text-xs text-slate-600 group-hover:text-slate-900">{t('Use recommended bitrate settings')}</span>
              </label>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Preset')}</label>
                <select className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>{t('Quality')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Audio bitrate (Kbit/s)')}</label>
                <select className="w-[300px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]">
                  <option>128</option>
                </select>
              </div>

              <div className="absolute bottom-0 right-0">
                <button className="text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">{t('Reset to default')}</button>
              </div>
            </div>
          )}

          {activeTab === 'snapshots' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-[22px] font-light text-slate-500 tracking-wide mb-8">{t('Snapshot Settings')}</h1>
              
              {/* Save to */}
              <div className="space-y-2">
                <label className="block text-[13px] font-semibold text-slate-500">{t('Save to')}</label>
                <div className="flex space-x-2">
                  <input 
                    type="text" 
                    value={snapshotPath} 
                    readOnly
                    className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded text-[13px] text-slate-600 focus:outline-none"
                  />
                  <button 
                    onClick={handleSelectSnapshotFolder}
                    className="px-3 py-1.5 bg-white border border-slate-300 rounded text-slate-500 hover:bg-slate-50 transition-colors"
                  >
                    ...
                  </button>
                </div>
              </div>

              {/* Save Copy */}
              <div className="flex flex-col space-y-3 pt-1 pb-2">
                <div className="flex items-center space-x-3">
                  <button 
                    onClick={() => {
                      setIsSaveCopyEnabled(!isSaveCopyEnabled);
                      localStorage.setItem('mystudio_save_copy', (!isSaveCopyEnabled).toString());
                    }}
                    className={`w-10 h-5 rounded-full relative transition-colors duration-200 ease-in-out focus:outline-none ${isSaveCopyEnabled ? 'bg-[#00B4FF]' : 'bg-slate-200'}`}
                  >
                    <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 left-0.5 shadow-sm transition-transform duration-200 ease-in-out ${isSaveCopyEnabled ? 'translate-x-5 border-transparent' : 'translate-x-0 border border-slate-200'}`}></div>
                  </button>
                  <span className="text-[13px] text-slate-600">{t('Save Copy')}</span>
                </div>
                
                {isSaveCopyEnabled && (
                  <div className="pl-[52px] flex flex-col space-y-3">
                    {copyPaths.map((path, idx) => (
                      <div key={idx} className="flex space-x-2">
                        <input 
                          type="text" 
                          value={path} 
                          readOnly
                          className="flex-1 px-3 py-1.5 bg-white border border-slate-300 rounded text-[13px] text-slate-600 focus:outline-none"
                        />
                        <button 
                          onClick={() => {
                            const newPaths = copyPaths.filter((_, i) => i !== idx);
                            setCopyPaths(newPaths);
                            localStorage.setItem('mystudio_copy_paths', JSON.stringify(newPaths));
                          }}
                          className="px-3 py-1.5 bg-white border border-slate-300 rounded text-slate-500 hover:text-red-500 hover:bg-slate-50 transition-colors focus:outline-none"
                          title={t('Remove')}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                    <button 
                      onClick={handleAddCopyPath}
                      className="flex items-center space-x-2 text-[#00B4FF] hover:text-[#0092cc] text-[13px] font-medium w-fit focus:outline-none"
                    >
                      <Plus className="w-4 h-4" strokeWidth={2.5} />
                      <span>{t('Add path')}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Output File Naming */}
              <div className="space-y-2 pb-4">
                <label className="block text-[13px] font-semibold text-slate-500">{t('Output File Naming')}</label>
                <div className="flex items-center space-x-3">
                  <input 
                    type="text" 
                    value={snapshotPrefix}
                    onChange={(e) => {
                      setSnapshotPrefix(e.target.value);
                      localStorage.setItem('mystudio_snapshot_prefix', e.target.value);
                    }}
                    className="w-[300px] px-3 py-1.5 bg-white border border-slate-300 rounded text-[13px] text-slate-600 focus:outline-none focus:border-[#00B4FF]"
                  />
                  <span className="text-[13px] text-slate-500">+ 1, 2, 3 ...</span>
                </div>
              </div>

              <div className="h-[1px] bg-slate-100 w-full mb-6 mt-2"></div>

              {/* Shutter Delay and Sound */}
              <div className="space-y-3">
                <label className="block text-[13px] font-semibold text-slate-500">{t('Shutter Delay and Sound')}</label>
                <select 
                  value={shutterDelay}
                  onChange={(e) => {
                    setShutterDelay(parseInt(e.target.value, 10));
                    localStorage.setItem('mystudio_shutter_delay', e.target.value);
                  }}
                  className="w-[300px] px-3 py-1.5 bg-white border border-[#00B4FF] rounded text-[13px] text-slate-600 focus:outline-none"
                >
                  <option value={0}>{t('Immediate')}</option>
                  <option value={3}>{t('3 seconds')}</option>
                  <option value={5}>{t('5 seconds')}</option>
                </select>

                <div className="flex items-center space-x-3 pt-4">
                  <button 
                    onClick={() => {
                      setPlayShutterSound(!playShutterSound);
                      localStorage.setItem('mystudio_shutter_sound', (!playShutterSound).toString());
                    }}
                    className={`w-10 h-5 rounded-full relative transition-colors duration-200 ease-in-out focus:outline-none ${playShutterSound ? 'bg-[#00B4FF]' : 'bg-slate-200'}`}
                  >
                    <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 left-0.5 shadow-sm transition-transform duration-200 ease-in-out ${playShutterSound ? 'translate-x-5 border-transparent' : 'translate-x-0 border border-slate-200'}`}></div>
                  </button>
                  <span className="text-[13px] text-slate-600">{t('Play shutter sound')}</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'rtmp-server' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('RTMP Server Settings')}</h1>
              
              <button className="flex items-center space-x-2 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>{t('Add RTMP server')}</span>
              </button>
            </div>
          )}

          {activeTab === 'ip-camera' && (
            <div className="space-y-6 max-w-[600px]">
              <div className="flex items-center justify-between mb-8">
                <h1 className="text-lg font-light text-slate-600">{t('IP Camera Settings')}</h1>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  <HelpCircle className="w-4 h-4 fill-current text-white" strokeWidth={1} />
                  <span>{t('Learn how to use an IP camera')}</span>
                </button>
              </div>
              
              <button className="flex items-center space-x-2 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                <Plus className="w-4 h-4" strokeWidth={2.5} />
                <span>{t('Add IP Camera')}</span>
              </button>
            </div>
          )}

          {activeTab === 'motion' && (
            <div className="space-y-6 max-w-[600px]">
              <h1 className="text-lg font-light text-slate-600 mb-8">{t('Motion Detection')}</h1>
              
              <button className="flex items-center space-x-2 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z" /></svg>
                <span>{t('Edit Preset Rules')}</span>
              </button>
            </div>
          )}

          {activeTab === 'hotkeys' && (
            <div className="flex flex-col h-full max-w-[650px] relative">
              <div className="flex items-center justify-between mb-6 shrink-0">
                <h1 className="text-lg font-light text-slate-600">{t('Hotkeys')}</h1>
                <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                  <HelpCircle className="w-4 h-4 fill-current text-white" strokeWidth={1} />
                  <span>{t('Learn more about hotkeys')}</span>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pr-4 pb-20 space-y-6">
                
                {/* 1 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Transition between presets (1 - 10):')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Alt" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="bg-slate-50 border border-slate-200 text-slate-400 font-medium px-4 py-1.5 rounded text-xs min-w-[60px] text-center">1..0</div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 2 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Cut between presets (1 - 10):')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="bg-slate-50 border border-slate-200 text-slate-400 font-medium px-4 py-1.5 rounded text-xs min-w-[60px] text-center">1..0</div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 3 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Preview preset (1 - 10):')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="bg-slate-50 border border-slate-200 text-slate-400 font-medium px-4 py-1.5 rounded text-xs min-w-[60px] text-center">1..0</div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 4 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Transition to next/previous preset:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="flex bg-slate-50 border border-slate-200 rounded text-slate-400 h-[34px]">
                        <button className="px-3 border-r border-slate-200 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>
                        </button>
                        <button className="px-3 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/></svg>
                        </button>
                      </div>
                      <button className="text-slate-400 hover:text-slate-600 ml-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                      </button>
                      <button className="text-slate-400 hover:text-slate-600">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 5 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Cut to next/previous preset:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="flex bg-slate-50 border border-slate-200 rounded text-slate-400 h-[34px]">
                        <button className="px-3 border-r border-slate-200 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>
                        </button>
                        <button className="px-3 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/></svg>
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 6 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Next/Previous playlist item:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="flex bg-slate-50 border border-slate-200 rounded text-slate-400 h-[34px]">
                        <button className="px-3 border-r border-slate-200 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>
                        </button>
                        <button className="px-3 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/></svg>
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 7 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Next/Previous presentation slide:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[180px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <Plus className="w-4 h-4 text-slate-400" />
                      <div className="flex bg-slate-50 border border-slate-200 rounded text-slate-400 h-[34px]">
                        <button className="px-3 border-r border-slate-200 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M15.41 16.59L10.83 12l4.58-4.59L14 6l-6 6 6 6 1.41-1.41z"/></svg>
                        </button>
                        <button className="px-3 hover:bg-slate-100 flex items-center justify-center">
                          <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 24 24"><path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z"/></svg>
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 8 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Show/Hide all effects:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 9 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Show/Hide MyStudio to notification area:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 10 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Show/Hide Video Overlay:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+Shift+V" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-[#00a9eb] cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-5"></div>
                    </div>
                  </div>
                </div>

                {/* 11 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Mute all sounds:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 12 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Mute active preset:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 13 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Start/Stop recording:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 14 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Pause/Resume recording:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 15 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Stop RTMP streaming:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 16 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Pause/Resume RTMP streaming:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 17 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Pause/Resume driver streams:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <button className="text-slate-400 hover:text-slate-600 ml-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                      </button>
                      <button className="text-slate-400 hover:text-slate-600">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 18 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Take snapshot:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 19 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Quit from MyStudio:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+Q" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <button className="text-slate-400 hover:text-slate-600 ml-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                      </button>
                      <button className="text-slate-400 hover:text-slate-600">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 20 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Draw: Show/Hide overlay:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 21 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Draw: Clear overlay:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 22 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Draw: Move video layers:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 23 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Draw: Stamps tool:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <button className="text-slate-400 hover:text-slate-600 ml-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                      </button>
                      <button className="text-slate-400 hover:text-slate-600">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 24 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Draw: Shapes tool:')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 25 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Add new layer')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+N" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 26 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Clear layer')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Shift+Del" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 27 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Bring layer to front')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+Shift+[" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 28 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Send layer backward')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+]" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                      <button className="text-slate-400 hover:text-slate-600 ml-2">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                      </button>
                      <button className="text-slate-400 hover:text-slate-600">
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 29 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Send layer to back')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+Shift+]" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 30 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Fit layer to screen')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>

                {/* 31 */}
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <label className="block text-xs font-semibold text-slate-500 mb-2">{t('Lock/Unlock layer')}</label>
                    <div className="flex items-center space-x-3">
                      <input type="text" defaultValue="Ctrl+Shift+L" className="w-[200px] bg-white border border-slate-300 rounded px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#00a9eb]" />
                    </div>
                  </div>
                  <div className="flex items-center space-x-3 mt-6">
                    <span className="text-xs text-slate-600">{t('Global')}</span>
                    <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                      <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Sticky Action Bar */}
              <div className="absolute bottom-0 left-0 right-0 bg-white pt-4 pb-2 border-t border-slate-200 flex items-center justify-between pr-4 z-10">
                <div className="flex items-center space-x-8">
                  <button className="flex items-center space-x-1.5 text-slate-400 hover:text-slate-600 text-xs font-medium">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" /></svg>
                    <span className="text-[#00a9eb]">{t('Clear All')}</span>
                  </button>
                  <button className="flex items-center space-x-1.5 text-[#00a9eb] hover:text-[#0092cc] text-xs font-medium">
                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>
                    <span>{t('Reset to default')}</span>
                  </button>
                </div>
                <div className="flex items-center space-x-3">
                  <span className="text-xs text-slate-600 font-medium">{t('Set all to Global')}</span>
                  <div className="w-10 h-5 rounded-full relative transition-colors bg-slate-300 cursor-pointer">
                    <div className="absolute top-0.5 left-0.5 bg-white w-4 h-4 rounded-full transition-transform translate-x-0"></div>
                  </div>
                </div>
              </div>
            </div>
          )}
          {/* Chatbot Tab */}
          {activeTab === 'chatbot' && (
            <div className="space-y-6">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Chatbot</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Configure MyStudio AI voice replies, Smart Cam presets, overlays, and creator tools
                </p>
              </div>

              {/* 1-Click Studio Modes */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-blue-600" />
                      1-Click Studio Modes
                    </h3>
                    <p className="text-xs text-slate-500">Apply coordinated framing, lighting, and overlay presets</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => applySmartPreset('none')}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    Reset All
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'podcast', label: 'Podcast', desc: 'Auto-frame + key-light + soft focus' },
                      { id: 'lowlight', label: 'Low-Light Fix', desc: 'Strong key-light + eye catchlight' },
                      { id: 'presentation', label: 'Presentation', desc: 'Subtle frame + live captions' },
                      { id: 'shorts_ready', label: 'Shorts 9:16', desc: 'Tight center track + captions' },
                    ] as { id: AiSmartPreset; label: string; desc: string }[]
                  ).map((p) => {
                    const active = aiVisual.smartPreset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => applySmartPreset(active ? 'none' : p.id)}
                        className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                          active
                            ? 'bg-blue-50 border-blue-500 text-blue-900 ring-1 ring-blue-500/20'
                            : 'bg-slate-50/70 border-slate-200 hover:bg-slate-100/70 text-slate-700'
                        }`}
                      >
                        <div className="text-xs font-semibold">{p.label}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{p.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Smart Cam, Overlays & Voice */}
              <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                {/* Spoken Replies */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Volume2 className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-slate-900">Spoken Replies on Voice Commands</div>
                      <div className="text-xs text-slate-500">Speak assistant answers aloud when triggered by voice</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={voiceReplyEnabled}
                    onClick={() => setVoiceReplyEnabled(!voiceReplyEnabled)}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      voiceReplyEnabled ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        voiceReplyEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* AI Auto-Framing */}
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Focus className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">AI Auto-Framing (Center Stage)</div>
                        <div className="text-xs text-slate-500">Smooth digital pan & zoom to keep the speaker centered</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={aiVisual.autoFraming}
                      onClick={() => updateAiVisual({ autoFraming: !aiVisual.autoFraming })}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        aiVisual.autoFraming ? 'bg-blue-600' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          aiVisual.autoFraming ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  {aiVisual.autoFraming && (
                    <div className="pl-7 flex items-center gap-2">
                      <span className="text-xs text-slate-500">Tightness:</span>
                      {(['subtle', 'medium', 'tight'] as AutoFrameStrength[]).map((s) => (
                        <button
                          key={s}
                          type="button"
                          onClick={() => updateAiVisual({ autoFramingStrength: s })}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                            aiVisual.autoFramingStrength === s
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Virtual Studio Key-Light */}
                <div className="p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-start gap-3">
                      <Sun className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                      <div>
                        <div className="text-sm font-medium text-slate-900">Virtual Studio Key-Light</div>
                        <div className="text-xs text-slate-500">Enhance facial exposure and warmth in low-light rooms</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={aiVisual.relighting}
                      onClick={() => updateAiVisual({ relighting: !aiVisual.relighting })}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                        aiVisual.relighting ? 'bg-blue-600' : 'bg-slate-200'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                          aiVisual.relighting ? 'translate-x-4' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  {aiVisual.relighting && (
                    <div className="pl-7 flex items-center gap-3">
                      <span className="text-xs text-slate-500 w-16">Intensity</span>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={aiVisual.relightingIntensity}
                        onChange={(e) => updateAiVisual({ relightingIntensity: Number(e.target.value) })}
                        className="flex-1 max-w-xs accent-blue-600 cursor-pointer"
                      />
                      <span className="text-xs font-medium text-slate-700 w-9 text-right">
                        {aiVisual.relightingIntensity}%
                      </span>
                    </div>
                  )}
                </div>

                {/* Eye-Contact Catchlight */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Eye className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-slate-900">Eye-Contact Catchlight</div>
                      <div className="text-xs text-slate-500">Subtle upper-face illumination for natural eye clarity</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiVisual.eyeContactGlow}
                    onClick={() => updateAiVisual({ eyeContactGlow: !aiVisual.eyeContactGlow })}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      aiVisual.eyeContactGlow ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        aiVisual.eyeContactGlow ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Soft Portrait Focus */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Camera className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-slate-900">Soft Portrait Focus</div>
                      <div className="text-xs text-slate-500">Gentle skin soften and subtle edge vignette</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiVisual.portraitFocusBlur || aiVisual.skinSmooth}
                    onClick={() => {
                      const next = !(aiVisual.portraitFocusBlur || aiVisual.skinSmooth);
                      updateAiVisual({ portraitFocusBlur: next, skinSmooth: next, smartPreset: 'none' });
                    }}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      aiVisual.portraitFocusBlur || aiVisual.skinSmooth ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        aiVisual.portraitFocusBlur || aiVisual.skinSmooth ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Live Captions & Translation */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <Captions className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-slate-900">Live Captions & Translation</div>
                      <div className="text-xs text-slate-500">Real-time multilingual subtitles on preview & burn-in</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={aiVisual.liveCaptions}
                    onClick={() => updateAiVisual({ liveCaptions: !aiVisual.liveCaptions })}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      aiVisual.liveCaptions ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        aiVisual.liveCaptions ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* Voice-Synced Teleprompter */}
                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <ScrollText className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                    <div>
                      <div className="text-sm font-medium text-slate-900">Voice-Synced Teleprompter</div>
                      <div className="text-xs text-slate-500">Floating script overlay that scrolls at speaking pace</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={teleprompter.open}
                    onClick={() => setTeleprompter({ open: !teleprompter.open })}
                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                      teleprompter.open ? 'bg-blue-600' : 'bg-slate-200'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                        teleprompter.open ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Creator Tools */}
              <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Creator Tools</h3>
                  <p className="text-xs text-slate-500">Post-recording AI workflows powered by Gemini</p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openCreatorSuite('chapters', false);
                    }}
                    className="p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
                  >
                    <ListOrdered className="w-4 h-4 text-blue-600 mb-1.5" />
                    <div className="text-xs font-semibold text-slate-900">Auto YouTube Chapters</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Timestamped chapters</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openCreatorSuite('notes', false);
                    }}
                    className="p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-blue-600 mb-1.5" />
                    <div className="text-xs font-semibold text-slate-900">Meeting / Lecture Notes</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Markdown & PDF notes</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openCreatorSuite('shorts', false);
                    }}
                    className="p-3 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-left transition-colors cursor-pointer"
                  >
                    <Scissors className="w-4 h-4 text-blue-600 mb-1.5" />
                    <div className="text-xs font-semibold text-slate-900">AI Highlights & 9:16 Shorts</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Extract vertical clips</div>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    openCreatorSuite('shorts', true);
                  }}
                  className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Analyze Latest Recording Now
                </button>
              </div>
            </div>
          )}

          </div>
        </div>
      </div>
    </div>
  );
};
