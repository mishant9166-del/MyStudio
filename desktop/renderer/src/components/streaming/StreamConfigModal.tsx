import React, { useState } from 'react';
import { X, HelpCircle, Settings, Plus } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

interface Props {
  onClose: () => void;
}

export const StreamConfigModal = ({ onClose }: Props) => {
  const { t } = useLanguage();
  const [facebookEnabled, setFacebookEnabled] = useState(false);
  const [youtubeEnabled, setYoutubeEnabled] = useState(false);
  const [twitchEnabled, setTwitchEnabled] = useState(false);
  const [ndiEnabled, setNdiEnabled] = useState(false);

  // Auth states (mocked for now)
  const [facebookAuth, setFacebookAuth] = useState<any>(null);
  const [youtubeAuth, setYoutubeAuth] = useState<any>(null);
  const [twitchAuth, setTwitchAuth] = useState<any>(null);
  const [isStreaming, setIsStreaming] = useState(false);

  const handleOAuth = (provider: string) => {
    // Open in external default browser
    window.electronAPI.openExternal(`http://localhost:3001/v1/auth/${provider}`);
    
    // Poll the backend to see if authentication was completed
    const pollInterval = setInterval(async () => {
      try {
        const response = await fetch(`http://localhost:3001/v1/auth/${provider}/poll`);
        if (response.ok) {
          const data = await response.json();
          if (data.success) {
            clearInterval(pollInterval);
            if (provider === 'facebook') setFacebookAuth(data.user);
            if (provider === 'youtube') setYoutubeAuth(data.user);
            if (provider === 'twitch') setTwitchAuth(data.user);
          }
        }
      } catch (e) {
        // Ignore network errors while polling
      }
    }, 1000);
  };

  const handleStartStream = async () => {
    setIsStreaming(true);
    try {
      // Mock passing a stream key based on toggles
      // In reality, this would pass the actual keys or use saved settings
      await window.electronAPI.startStreaming('dummy-oauth-stream-key');
    } catch (e) {
      console.error('Failed to start stream:', e);
      setIsStreaming(false);
    }
  };

  const handleStopStream = async () => {
    setIsStreaming(false);
    try {
      await window.electronAPI.stopStreaming();
    } catch (e) {
      console.error('Failed to stop stream:', e);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[9999]" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-2xl w-[500px] flex flex-col overflow-hidden" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between p-6 pb-2">
          <h2 className="text-[22px] text-slate-600 font-normal">{t('Configure & Start Stream')}</h2>
          <div className="flex items-center space-x-6">
            <a href="#" className="flex items-center text-[#00a9eb] text-[13px] hover:underline">
              <HelpCircle className="w-4 h-4 mr-1.5" />
              {t('Learn how to use RTMP')}
            </a>
            <button onClick={onClose} className="text-slate-400 hover:text-slate-600 transition-colors">
              <X className="w-5 h-5" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        {/* Sub header */}
        <div className="px-6 py-2">
          <button className="flex items-center text-[#00a9eb] text-[14px]">
            <Settings className="w-4 h-4 mr-2" />
            {t('Streaming Settings')}
          </button>
        </div>

        <div className="px-6 py-4 flex-1">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-[14px] font-medium text-slate-500">{t('RTMP Channels')}</h3>
            <button className="flex items-center text-[#00a9eb] text-[13px] hover:underline">
              <Plus className="w-4 h-4 mr-1" />
              {t('Add custom server')}
            </button>
          </div>

          <div className="space-y-3">
            {/* Facebook */}
            <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between bg-white">
              <div className="flex items-center space-x-3">
                <div className="w-8 h-8 bg-[#3b5998] rounded-md flex items-center justify-center text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.469h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.469h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                  </svg>
                </div>
                <span className="text-[14px] text-slate-700">Facebook</span>
              </div>
              {facebookAuth ? (
                <div className="flex items-center space-x-4">
                  <span className="text-[12px] text-slate-500">{facebookAuth.name || facebookAuth.email}</span>
                  <button onClick={() => { setFacebookAuth(null); setFacebookEnabled(false); }} className="text-[13px] text-slate-400 hover:text-slate-600 underline">{t('Logout')}</button>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input type="checkbox" className="sr-only peer" checked={facebookEnabled} onChange={(e) => setFacebookEnabled(e.target.checked)} />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#00a9eb]"></div>
                  </label>
                </div>
              ) : (
                <button onClick={() => handleOAuth('facebook')} className="text-[#00a9eb] text-[13px] hover:underline">
                  {t('Login')}
                </button>
              )}
            </div>

            {/* YouTube */}
            <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between bg-white">
              <div className="flex items-center space-x-3">
                <div className="w-8 h-8 bg-[#ff0000] rounded-md flex items-center justify-center text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                    <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                  </svg>
                </div>
                <span className="text-[14px] text-slate-700">YouTube</span>
              </div>
              {youtubeAuth ? (
                <div className="flex items-center space-x-4">
                  <span className="text-[12px] text-slate-500">{youtubeAuth.name || youtubeAuth.email}</span>
                  <button onClick={() => { setYoutubeAuth(null); setYoutubeEnabled(false); }} className="text-[13px] text-slate-400 hover:text-slate-600 underline">{t('Logout')}</button>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input type="checkbox" className="sr-only peer" checked={youtubeEnabled} onChange={(e) => setYoutubeEnabled(e.target.checked)} />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#00a9eb]"></div>
                  </label>
                </div>
              ) : (
                <button onClick={() => handleOAuth('youtube')} className="text-[#00a9eb] text-[13px] hover:underline">
                  {t('Login')}
                </button>
              )}
            </div>

            {/* Twitch */}
            <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between bg-white">
              <div className="flex items-center space-x-3">
                <div className="w-8 h-8 bg-[#9146FF] rounded-md flex items-center justify-center text-white">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                    <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z"/>
                  </svg>
                </div>
                <span className="text-[14px] text-slate-700">Twitch</span>
              </div>
              {twitchAuth ? (
                <div className="flex items-center space-x-4">
                  <span className="text-[12px] text-slate-500">{twitchAuth.name || twitchAuth.email}</span>
                  <button onClick={() => { setTwitchAuth(null); setTwitchEnabled(false); }} className="text-[13px] text-slate-400 hover:text-slate-600 underline">{t('Logout')}</button>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input type="checkbox" className="sr-only peer" checked={twitchEnabled} onChange={(e) => setTwitchEnabled(e.target.checked)} />
                    <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#00a9eb]"></div>
                  </label>
                </div>
              ) : (
                <button onClick={() => handleOAuth('twitch')} className="text-[#00a9eb] text-[13px] hover:underline">
                  {t('Login')}
                </button>
              )}
            </div>
          </div>

          <div className="h-px bg-slate-200 my-5"></div>

          {/* NDI */}
          <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between bg-white mb-6">
            <div className="flex items-center space-x-3">
              <div className="w-8 h-8 bg-[#2d3748] rounded-md flex items-center justify-center text-white font-bold text-lg">
                N
              </div>
              <span className="text-[14px] text-slate-700">{t('Allow NDI® Output')}</span>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" className="sr-only peer" checked={ndiEnabled} onChange={(e) => setNdiEnabled(e.target.checked)} />
              <div className="w-9 h-5 bg-slate-300 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-[#00a9eb]"></div>
            </label>
          </div>
        </div>

        {/* Footer with Start Streaming Button */}
        <div className="p-6 pt-0 border-t border-slate-100 bg-slate-50 mt-auto">
          <button 
            onClick={isStreaming ? handleStopStream : handleStartStream}
            className={`w-full py-3 rounded-lg text-white font-medium transition-colors ${
              isStreaming 
                ? "bg-red-500 hover:bg-red-600" 
                : "bg-[#00a9eb] hover:bg-[#0091d1]"
            }`}
          >
            {isStreaming ? t('Stop Streaming') : t('Start Streaming')}
          </button>
        </div>
      </div>
    </div>
  );
};
