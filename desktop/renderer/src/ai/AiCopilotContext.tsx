import React, { useCallback, useEffect, useRef, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import {
  AiCopilotContext,
  type AiAttachment,
  type AiChatMessage,
  type AiConversation,
} from './useAiCopilot';
import {
  createEmptyConversation,
  deriveAutoTitle,
  loadLocalChatStore,
  normalizeLoadedStore,
  sanitizeStoreForPersistence,
  saveLocalChatStore,
  WELCOME_MESSAGE_TEXT,
  type AiChatStore,
} from './chatHistoryStore';
import { useScenes } from '../context/SceneContext';
import { useAudio } from '../context/AudioContext';
import { callServerAiAssist, getDesktopAuthToken, getDesktopServerBaseUrl } from './serverAiClient';
import { useFilters } from '../context/FilterContext';
import { useTime } from '../context/TimeContext';
import { useRecording } from '../context/RecordingContext';
import { useStreaming } from '../context/StreamingContext';
import { useVirtualCamera } from '../context/VirtualCameraContext';
import { useLanguage } from '../context/LanguageContext';
import type { LanguageCode } from '../i18n/translations';
import { loadGeneralSettings, saveGeneralSettings } from '../utils/generalSettings';
import { STUDIO_AI_TOOLS, type StudioToolContextSnapshot } from './studioTools';
import {
  findEffectByIdOrName,
  getAllCatalogEffects,
  getNextStaggeredOffset,
  getVisibleFolders,
} from '../effects/magicEffectsCatalog';
import {
  getMagicEffectsLibrarySnapshot,
  initMagicEffectsLibrary,
  setFavoriteMagicEffect,
} from '../effects/magicEffectsStore';
import {
  isDisallowedAiTool,
  requiresUserConfirmation,
  resolveTargetPreset,
} from './studioActionGuards';
import { parseLocalCommand } from './localFallbackParser';
import { TeleprompterOverlay, type TeleprompterState } from './TeleprompterOverlay';
import { AiCreatorSuiteModal, type CreatorSuiteTab } from './AiCreatorSuiteModal';
import {
  AI_VISUAL_EVENT,
  applyAiSmartPreset,
  getAiVisualSettings,
  updateAiVisualSettings,
  type AiSmartPreset,
  type AiVisualSettings,
} from './aiVisualState';
import type { SidebarTab } from '../components/layout/MainLayout';

const INITIAL_WAVE_LEVELS = new Array(16).fill(0);

const SYSTEM_INSTRUCTION = `You are "MyStudio AI", the built-in assistant for the MyStudio desktop app.

CRITICAL RULES:
1. Answer ALL Questions Freely (General & Software): Users can ask you ANYTHING — general knowledge, science, coding, math, YouTube/content ideas, scripts, translations, daily advice, or casual chat that is NOT related to MyStudio. Answer general questions directly, clearly, and fast WITHOUT calling any tools and without forcing MyStudio into the answer.
2. Multilingual Understanding & Reply: Understand ANY language the user types or speaks (English, Hindi, Hinglish, Spanish, French, German, Arabic, Japanese, Korean, Chinese, etc.). ALWAYS reply in the exact same language/script the user used.
3. Answer Quality & Structure:
   - Never open with filler ("Sure!", "Great question!", "Of course!"). Start immediately with the real answer.
   - For simple factual questions, give a crisp 1-2 sentence answer.
   - For explanations, how-tos, comparisons, or coding: open with a 1-sentence core takeaway, then use clean bold-labeled bullet points, numbered steps, a Markdown table (for comparisons), or a runnable code block. Keep answers focused, accurate, and high-signal without bloated padding.
4. Media Generation & Editing: You can generate/edit images (generate_image), generate/animate/edit videos (generate_video), compose music/beats (generate_music), and create speech voiceovers (generate_voiceover) directly in chat.
5. Live Web Search: Call web_search whenever the user asks about live news, current events, real-time prices/weather/sports, recent releases, or website links. Cite returned source links when helpful.
6. Studio Commands: Only when the user asks to control or inspect MyStudio (scenes/presets, layers, local files/PDFs/videos/images from Downloads/Desktop/Documents via list_user_files & add_file_to_preset, audio, filters, AI camera, captions, teleprompter, recording, streaming, virtual camera, settings, creator tools, or adding generated media), call the provided tool(s) immediately and confirm concisely.
7. Safety: Never invent tool actions that did not run or claim to have generated/found something if a tool failed.`;

interface Props {
  children: React.ReactNode;
  selectedSourceId: string | null;
  onSelectSource: (id: string | null) => void;
  isDarkMode: boolean;
  setIsDarkMode: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenSettingsTab: (tab: string) => void;
  onOpenSidebarTab: (tab: SidebarTab) => void;
}

export const AiCopilotProvider: React.FC<Props> = ({
  children,
  selectedSourceId,
  onSelectSource,
  isDarkMode,
  setIsDarkMode,
  onOpenSettingsTab,
  onOpenSidebarTab,
}) => {
  const { state: sceneState, activeScene, dispatch: sceneDispatch } = useScenes();
  const { state: audioState, dispatch: audioDispatch } = useAudio();
  const { sourceFilters, addFilter, updateFilter, removeFilter } = useFilters();
  const {
    state: timeState,
    setClockEnabled,
    setClockPosition,
    setClockFormat,
    setStopwatchEnabled,
    setStopwatchPosition,
    toggleStopwatch,
    resetStopwatch,
    setTimerEnabled,
    setTimerPosition,
    setTimerDuration,
    toggleTimer,
    resetTimer,
  } = useTime();
  const { isRecording, isPaused, startRecording, stopRecording, pauseRecording, resumeRecording } = useRecording();
  const { isStreaming, startStreaming, stopStreaming } = useStreaming();
  const { cameras, isVCamActive, startVirtualCamera, stopVirtualCamera, renameVirtualCamera } = useVirtualCamera();
  const { language, setLanguage } = useLanguage();

  const [isOpen, setIsOpen] = useState(false);
  const [chatStore, setChatStore] = useState<AiChatStore>(() => loadLocalChatStore());
  const activeConversation =
    chatStore.conversations.find((c) => c.id === chatStore.activeConversationId) ||
    chatStore.conversations[0];
  const messages = activeConversation.messages;
  const draftText = activeConversation.draftText;
  const draftAttachments = activeConversation.draftAttachments;

  const chatStoreRef = useRef<AiChatStore>(chatStore);
  chatStoreRef.current = chatStore;
  const activeConvIdRef = useRef<string>(activeConversation.id);
  activeConvIdRef.current = activeConversation.id;
  const streamingConvIdRef = useRef<string>(activeConversation.id);
  const hasLocalModificationRef = useRef(false);
  const saveElectronTimerRef = useRef<number | null>(null);

  const [isThinking, setIsThinking] = useState(false);
  const [generationStatus, setGenerationStatus] = useState<'idle' | 'image' | 'video'>('idle');
  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [voiceLevels, setVoiceLevels] = useState<number[]>(INITIAL_WAVE_LEVELS);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [dictationNotice, setDictationNotice] = useState<string | null>(null);
  const [isLiveCallActive, setIsLiveCallActive] = useState(false);
  const [isLiveCallConnecting, setIsLiveCallConnecting] = useState(false);
  const [isLiveCallMuted, setIsLiveCallMuted] = useState(false);
  const [liveCallUserText, setLiveCallUserText] = useState('');
  const [liveCallAiText, setLiveCallAiText] = useState('');
  const [liveCallError, setLiveCallError] = useState<string | null>(null);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [hasApiKey, setHasApiKey] = useState(false);
  const [apiKeySource, setApiKeySource] = useState<'env' | 'saved' | 'none'>('none');
  const [undoStack, setUndoStack] = useState<Array<() => void>>([]);
  const [teleprompter, setTeleprompterState] = useState<TeleprompterState>({
    open: false,
    script: '',
    voiceSync: true,
    scrolling: true,
    mirror: false,
    fontSize: 22,
    scrollSpeed: 1.4,
  });
  const [aiVisual, setAiVisualState] = useState<AiVisualSettings>(() => getAiVisualSettings());
  const [creatorSuiteOpen, setCreatorSuiteOpen] = useState(false);
  const [creatorSuiteTab, setCreatorSuiteTab] = useState<CreatorSuiteTab>('chapters');
  const [autoAnalyzeLatest, setAutoAnalyzeLatest] = useState(false);

  useEffect(() => {
    const onVisualChange = (e: Event) => {
      const detail = (e as CustomEvent<AiVisualSettings>).detail;
      if (detail) setAiVisualState({ ...detail });
    };
    window.addEventListener(AI_VISUAL_EVENT, onVisualChange);
    return () => window.removeEventListener(AI_VISUAL_EVENT, onVisualChange);
  }, []);

  const updateAiVisual = useCallback((patch: Partial<AiVisualSettings>) => {
    setAiVisualState(updateAiVisualSettings(patch));
  }, []);

  const applySmartPreset = useCallback((preset: AiSmartPreset) => {
    setAiVisualState(applyAiSmartPreset(preset));
  }, []);

  const openCreatorSuite = useCallback((tab: CreatorSuiteTab = 'chapters', autoAnalyze = false) => {
    setCreatorSuiteTab(tab);
    setAutoAnalyzeLatest(autoAnalyze);
    setCreatorSuiteOpen(true);
  }, []);

  const previousInteractionIdRef = useRef<string | undefined>(activeConversation.previousInteractionId);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const audioStreamRef = useRef<MediaStream | null>(null);
  const liveAudioCtxRef = useRef<AudioContext | null>(null);
  const waveRafRef = useRef<number | null>(null);
  const waveTimerRef = useRef<number | null>(null);
  const activeTurnTokenRef = useRef<number>(0);
  const activeRequestIdRef = useRef<string | null>(null);
  const streamingMsgIdRef = useRef<string | null>(null);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const turnAttachmentsRef = useRef<AiAttachment[]>([]);
  const turnGeneratedMediaRef = useRef<AiAttachment[]>([]);

  // Hydrate full chat store from Electron userData file on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await window.electronAPI?.aiLoadChatStore?.();
        if (cancelled || hasLocalModificationRef.current || !res?.store) return;
        const normalized = normalizeLoadedStore(res.store);
        if (normalized) {
          setChatStore(normalized);
          const active =
            normalized.conversations.find((c) => c.id === normalized.activeConversationId) ||
            normalized.conversations[0];
          previousInteractionIdRef.current = active?.previousInteractionId;
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist chat store (localStorage immediately + Electron JSON debounced & on unload)
  useEffect(() => {
    saveLocalChatStore(chatStore);
    if (saveElectronTimerRef.current !== null) {
      window.clearTimeout(saveElectronTimerRef.current);
    }
    saveElectronTimerRef.current = window.setTimeout(() => {
      window.electronAPI?.aiSaveChatStore?.(sanitizeStoreForPersistence(chatStore, false)).catch(() => {});
    }, 200);
    return () => {
      if (saveElectronTimerRef.current !== null) {
        window.clearTimeout(saveElectronTimerRef.current);
      }
    };
  }, [chatStore]);

  useEffect(() => {
    const flushOnUnload = () => {
      saveLocalChatStore(chatStoreRef.current);
      void window.electronAPI?.aiSaveChatStore?.(
        sanitizeStoreForPersistence(chatStoreRef.current, false)
      );
    };
    window.addEventListener('beforeunload', flushOnUnload);
    return () => window.removeEventListener('beforeunload', flushOnUnload);
  }, []);

  const updateConvMessages = useCallback(
    (convId: string, updater: (prev: AiChatMessage[]) => AiChatMessage[]) => {
      hasLocalModificationRef.current = true;
      setChatStore((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === convId
            ? {
                ...c,
                messages: updater(c.messages),
                updatedAt: Date.now(),
              }
            : c
        ),
      }));
    },
    []
  );

  const setMessages = useCallback(
    (updater: React.SetStateAction<AiChatMessage[]>) => {
      const targetId = activeConvIdRef.current;
      updateConvMessages(targetId, (prev) =>
        typeof updater === 'function' ? updater(prev) : updater
      );
    },
    [updateConvMessages]
  );

  const setConvPreviousInteractionId = useCallback((convId: string, interactionId?: string) => {
    if (convId === activeConvIdRef.current) {
      previousInteractionIdRef.current = interactionId;
    }
    setChatStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId ? { ...c, previousInteractionId: interactionId } : c
      ),
    }));
  }, []);

  const autoTitleConversationIfNeeded = useCallback(
    (convId: string, promptText?: string, attachments?: AiAttachment[]) => {
      const current = chatStoreRef.current.conversations.find((c) => c.id === convId);
      if (!current || current.autoTitled || current.manuallyRenamed) return;

      const immediateTitle = deriveAutoTitle(promptText, attachments);
      setChatStore((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === convId && !c.manuallyRenamed
            ? { ...c, title: immediateTitle, autoTitled: true }
            : c
        ),
      }));

      const rawPrompt = (promptText || '').trim();
      if (rawPrompt && rawPrompt !== 'Please analyze the attached item.' && rawPrompt.length > 18) {
        window.electronAPI
          ?.aiGenerateTitle?.(rawPrompt)
          .then((res) => {
            if (!res?.success || !res.title) return;
            setChatStore((prev) => ({
              ...prev,
              conversations: prev.conversations.map((c) =>
                c.id === convId && !c.manuallyRenamed ? { ...c, title: res.title } : c
              ),
            }));
          })
          .catch(() => {});
      }
    },
    []
  );

  const setDraftText = useCallback((next: string | ((prev: string) => string)) => {
    hasLocalModificationRef.current = true;
    const convId = activeConvIdRef.current;
    setChatStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === convId
          ? {
              ...c,
              draftText: typeof next === 'function' ? next(c.draftText) : next,
            }
          : c
      ),
    }));
  }, []);

  const setDraftAttachments = useCallback(
    (next: AiAttachment[] | ((prev: AiAttachment[]) => AiAttachment[])) => {
      hasLocalModificationRef.current = true;
      const convId = activeConvIdRef.current;
      setChatStore((prev) => ({
        ...prev,
        conversations: prev.conversations.map((c) =>
          c.id === convId
            ? {
                ...c,
                draftAttachments:
                  typeof next === 'function' ? next(c.draftAttachments) : next,
              }
            : c
        ),
      }));
    },
    []
  );

  const createNewConversation = useCallback(() => {
    hasLocalModificationRef.current = true;
    const current = chatStoreRef.current.conversations.find(
      (c) => c.id === chatStoreRef.current.activeConversationId
    );
    if (
      current &&
      !current.autoTitled &&
      !current.manuallyRenamed &&
      current.messages.length <= 1 &&
      !current.draftText.trim() &&
      current.draftAttachments.length === 0
    ) {
      if (current.archived) {
        setChatStore((prev) => ({
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === current.id ? { ...c, archived: false } : c
          ),
        }));
      }
      previousInteractionIdRef.current = current.previousInteractionId;
      return;
    }

    const fresh = createEmptyConversation();
    previousInteractionIdRef.current = undefined;
    setChatStore((prev) => ({
      activeConversationId: fresh.id,
      conversations: [fresh, ...prev.conversations],
    }));
  }, []);

  const selectConversation = useCallback((id: string) => {
    hasLocalModificationRef.current = true;
    const target = chatStoreRef.current.conversations.find((c) => c.id === id);
    if (!target) return;
    previousInteractionIdRef.current = target.previousInteractionId;
    setChatStore((prev) => ({
      ...prev,
      activeConversationId: id,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, unread: false, archived: false } : c
      ),
    }));
  }, []);

  const renameConversation = useCallback((id: string, newTitle: string) => {
    const cleaned = newTitle.trim();
    if (!cleaned) return;
    hasLocalModificationRef.current = true;
    setChatStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id
          ? { ...c, title: cleaned, manuallyRenamed: true, autoTitled: true }
          : c
      ),
    }));
  }, []);

  const togglePinConversation = useCallback((id: string) => {
    hasLocalModificationRef.current = true;
    setChatStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, pinned: !c.pinned } : c
      ),
    }));
  }, []);

  const toggleUnreadConversation = useCallback((id: string) => {
    hasLocalModificationRef.current = true;
    setChatStore((prev) => ({
      ...prev,
      conversations: prev.conversations.map((c) =>
        c.id === id ? { ...c, unread: !c.unread } : c
      ),
    }));
  }, []);

  const toggleArchiveConversation = useCallback((id: string) => {
    hasLocalModificationRef.current = true;
    setChatStore((prev) => {
      const nextConvs = prev.conversations.map((c) =>
        c.id === id ? { ...c, archived: !c.archived } : c
      );
      const toggled = nextConvs.find((c) => c.id === id);
      if (toggled?.archived && prev.activeConversationId === id) {
        const remaining = nextConvs.find((c) => !c.archived && c.id !== id);
        if (remaining) {
          previousInteractionIdRef.current = remaining.previousInteractionId;
          return { activeConversationId: remaining.id, conversations: nextConvs };
        }
        const fresh = createEmptyConversation();
        previousInteractionIdRef.current = undefined;
        return { activeConversationId: fresh.id, conversations: [fresh, ...nextConvs] };
      }
      return { ...prev, conversations: nextConvs };
    });
  }, []);

  const forkConversation = useCallback((id?: string) => {
    hasLocalModificationRef.current = true;
    const targetId = id || activeConvIdRef.current;
    const source = chatStoreRef.current.conversations.find((c) => c.id === targetId);
    if (!source) return;
    const now = Date.now();
    const forked: AiConversation = {
      ...source,
      id: uuidv4(),
      title: source.title.endsWith('(Fork)') ? source.title : `${source.title} (Fork)`,
      manuallyRenamed: true,
      autoTitled: true,
      pinned: false,
      unread: false,
      archived: false,
      createdAt: now,
      updatedAt: now,
      messages: source.messages.map((m) => ({ ...m, id: uuidv4(), isStreaming: false })),
      draftAttachments: [...source.draftAttachments],
    };
    previousInteractionIdRef.current = forked.previousInteractionId;
    setChatStore((prev) => ({
      activeConversationId: forked.id,
      conversations: [forked, ...prev.conversations],
    }));
  }, []);

  const deleteConversation = useCallback((id: string) => {
    hasLocalModificationRef.current = true;
    setChatStore((prev) => {
      const remaining = prev.conversations.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh = createEmptyConversation();
        previousInteractionIdRef.current = undefined;
        return { activeConversationId: fresh.id, conversations: [fresh] };
      }
      if (prev.activeConversationId === id) {
        const nextActive = remaining.find((c) => !c.archived) || remaining[0];
        previousInteractionIdRef.current = nextActive.previousInteractionId;
        return { activeConversationId: nextActive.id, conversations: remaining };
      }
      return { ...prev, conversations: remaining };
    });
  }, []);

  const setTeleprompter = useCallback((patch: Partial<TeleprompterState>) => {
    setTeleprompterState(prev => ({ ...prev, ...patch }));
  }, []);

  const refreshAiStatus = useCallback(async () => {
    try {
      const status = await window.electronAPI?.aiGetStatus?.();
      if (status) {
        setHasApiKey(status.hasKey);
        setApiKeySource(status.source);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (isOpen) {
      window.electronAPI?.aiWarmUp?.().catch(() => {});
    }
  }, [isOpen]);

  useEffect(() => {
    refreshAiStatus();
  }, [refreshAiStatus]);

  const buildStateSnapshot = useCallback((): StudioToolContextSnapshot => {
    const gs = loadGeneralSettings();
    return {
      activePresetId: sceneState.activeSceneId,
      activePresetName: activeScene?.name || '',
      presets: sceneState.scenes.map(s => ({ id: s.id, name: s.name, sourceCount: s.sources.length })),
      resolution: sceneState.resolution,
      fps: sceneState.fps,
      selectedSourceId,
      sources: (activeScene?.sources || []).map(s => ({
        id: s.id,
        name: s.name,
        type: s.type,
        visible: s.visible,
        locked: s.locked,
        opacity: s.opacity,
        cornerRadius: s.cornerRadius || 0,
        transform: s.transform,
        ...('title' in s && s.title ? { title: s.title } : {}),
        ...('subtitle' in s && s.subtitle ? { subtitle: s.subtitle } : {}),
        ...('theme' in s && s.theme ? { theme: s.theme } : {}),
      })),
      audio: {
        globalSound: audioState.globalSound,
        audioMonitoring: audioState.audioMonitoring,
        isPlayingMusic: audioState.isPlaying,
        inputs: audioState.sources.map(a => ({
          id: a.id,
          name: a.name,
          muted: a.muted,
          volume: a.volume,
          noiseSuppression: !!a.noiseSuppression,
        })),
      },
      recording: { isRecording, isPaused },
      streaming: { isStreaming },
      virtualCamera: { isActive: isVCamActive, name: cameras[0]?.name || 'MyStudio Virtual Webcam' },
      time: {
        clockEnabled: timeState.clock.enabled,
        stopwatchEnabled: timeState.stopwatch.enabled,
        stopwatchRunning: timeState.stopwatch.isRunning,
        timerEnabled: timeState.timer.enabled,
        timerRunning: timeState.timer.isRunning,
      },
      app: {
        language,
        theme: isDarkMode ? 'dark' : 'light',
        showLogo: gs.showLogo,
        overlayMode: gs.overlayMode,
        keepSources: gs.keepSources,
        hwAccelMode: gs.hwAccelMode,
        hwBufferMode: gs.hwBufferMode,
      },
      teleprompter: {
        open: teleprompter.open,
        voiceSync: teleprompter.voiceSync,
        mirror: teleprompter.mirror,
      },
      aiVisual: {
        autoFraming: aiVisual.autoFraming,
        autoFramingStrength: aiVisual.autoFramingStrength,
        relighting: aiVisual.relighting,
        relightingIntensity: aiVisual.relightingIntensity,
        eyeContactGlow: aiVisual.eyeContactGlow,
        skinSmooth: aiVisual.skinSmooth,
        portraitFocusBlur: aiVisual.portraitFocusBlur,
        liveCaptions: aiVisual.liveCaptions,
        liveCaptionLanguage: aiVisual.liveCaptionLanguage,
        smartPreset: aiVisual.smartPreset,
      },
      sourceErrors: sourceErrorsRef.current,
    } as any;
  }, [
    sceneState,
    activeScene,
    selectedSourceId,
    audioState,
    isRecording,
    isPaused,
    isStreaming,
    isVCamActive,
    cameras,
    timeState,
    language,
    isDarkMode,
    teleprompter,
    aiVisual,
  ]);

  const findTargetSource = useCallback(
    (target?: string) => {
      const list = activeScene?.sources || [];
      if (!target) {
        return list.find(s => s.id === selectedSourceId) || list[0];
      }
      const q = target.toLowerCase();
      return (
        list.find(s => s.id === target) ||
        list.find(s => s.name.toLowerCase() === q) ||
        list.find(s => s.name.toLowerCase().includes(q)) ||
        list.find(s => s.type.toLowerCase() === q)
      );
    },
    [activeScene, selectedSourceId]
  );

  const stopSpeaking = useCallback(() => {
    try {
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current.currentTime = 0;
        activeAudioRef.current = null;
      }
    } catch {}
    try {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {}
  }, []);

  const speakText = useCallback(
    async (text: string) => {
      if (!voiceReplyEnabled || !text.trim()) return;
      stopSpeaking();
      try {
        const tts = await window.electronAPI?.aiSpeak?.(text);
        if (tts?.success && tts.data) {
          const audio = new Audio(`data:${tts.mimeType || 'audio/wav'};base64,${tts.data}`);
          activeAudioRef.current = audio;
          await audio.play();
          return;
        }
      } catch {}

      try {
        if ('speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = language;
          window.speechSynthesis.speak(utter);
        }
      } catch {}
    },
    [voiceReplyEnabled, language, stopSpeaking]
  );

  useEffect(() => {
    const unsubscribe = window.electronAPI?.onAiStreamDelta?.((data) => {
      if (!data?.requestId || data.requestId !== activeRequestIdRef.current) return;
      const msgId = streamingMsgIdRef.current;
      const convId = streamingConvIdRef.current;
      if (!msgId || !convId) return;
      updateConvMessages(convId, prev => {
        const exists = prev.some(m => m.id === msgId);
        if (!exists) {
          return [
            ...prev,
            { id: msgId, role: 'assistant', text: data.textDelta, isStreaming: true, timestamp: Date.now() },
          ];
        }
        return prev.map(m => (m.id === msgId ? { ...m, text: m.text + data.textDelta } : m));
      });
    });
    return () => {
      unsubscribe?.();
    };
  }, [updateConvMessages]);

  const executeToolCall = useCallback(
    async (
      name: string,
      args: Record<string, any>,
      undoActions: Array<() => void>
    ): Promise<{ summary: string; payload: any }> => {
      if (isDisallowedAiTool(name)) {
        return {
          summary: `Blocked disallowed action: ${name}`,
          payload: {
            ok: false,
            error: 'Free file browsing, shell commands, camera/screen viewing, and account/payment changes are disabled. Use add_source with pick_image, pick_pdf, or pick_powerpoint so the user picks the file.',
          },
        };
      }

      const confirmCheck = requiresUserConfirmation(name, args || {});
      if (confirmCheck.required) {
        return {
          summary: `Confirmation required: ${confirmCheck.reason}`,
          payload: {
            ok: false,
            requiresConfirmation: true,
            message: confirmCheck.reason,
          },
        };
      }

      switch (name) {
        case 'get_studio_state': {
          return { summary: 'Inspected studio state', payload: buildStateSnapshot() };
        }

        case 'manage_preset': {
          const action = args.action as string;
          const target = args.presetNameOrId as string | undefined;
          const resolved = resolveTargetPreset(sceneState.scenes, activeScene, target);
          const matched = resolved.preset;

          if (action === 'create') {
            const newName = args.newName || `Preset ${sceneState.scenes.length + 1}`;
            sceneDispatch({ type: 'ADD_SCENE', payload: { name: newName } });
            return { summary: `Created preset ${newName}`, payload: { ok: true, name: newName } };
          }
          if (!matched) {
            return {
              summary: resolved.error || 'Preset not found',
              payload: { ok: false, error: resolved.error, askUser: true },
            };
          }
          if (action === 'select') {
            const prevId = sceneState.activeSceneId;
            sceneDispatch({ type: 'SELECT_SCENE', payload: { id: matched.id } });
            if (prevId) undoActions.push(() => sceneDispatch({ type: 'SELECT_SCENE', payload: { id: prevId } }));
            return { summary: `Switched to ${matched.name}`, payload: { ok: true, id: matched.id, name: matched.name } };
          }
          if (action === 'rename' && args.newName) {
            const prevName = matched.name;
            sceneDispatch({ type: 'RENAME_SCENE', payload: { id: matched.id, name: args.newName } });
            undoActions.push(() => sceneDispatch({ type: 'RENAME_SCENE', payload: { id: matched.id, name: prevName } }));
            return { summary: `Renamed ${prevName} to ${args.newName}`, payload: { ok: true } };
          }
          if (action === 'delete') {
            if (sceneState.scenes.length <= 1) {
              return { summary: 'Cannot delete last preset', payload: { ok: false, error: 'Cannot delete the last preset' } };
            }
            sceneDispatch({ type: 'DELETE_SCENE', payload: { id: matched.id } });
            return { summary: `Deleted ${matched.name}`, payload: { ok: true } };
          }
          if (action === 'clear_layers') {
            const prevSources = [...matched.sources];
            prevSources.forEach((s) =>
              sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: matched.id, sourceId: s.id } })
            );
            undoActions.push(() => {
              prevSources.forEach((s) =>
                sceneDispatch({ type: 'ADD_SOURCE', payload: { sceneId: matched.id, source: s } })
              );
            });
            return { summary: `Cleared all layers in ${matched.name}`, payload: { ok: true, cleared: prevSources.length } };
          }
          return { summary: 'Preset action failed', payload: { ok: false, error: 'Invalid preset action or missing newName' } };
        }

        case 'update_layer': {
          if (!activeScene) return { summary: 'No active preset', payload: { ok: false } };
          const src = findTargetSource(args.target);
          if (!src) return { summary: 'Layer not found', payload: { ok: false, error: 'No matching layer found' } };

          const prevSnapshot = { ...src, transform: { ...src.transform } };
          const updates: any = {};
          const nextTransform = { ...src.transform };

          if (typeof args.visible === 'boolean') updates.visible = args.visible;
          if (typeof args.locked === 'boolean') updates.locked = args.locked;
          if (typeof args.opacity === 'number') updates.opacity = Math.max(0, Math.min(1, args.opacity));
          if (typeof args.cornerRadius === 'number') updates.cornerRadius = Math.max(0, Math.min(100, args.cornerRadius));
          if (typeof args.flipX === 'boolean') updates.flipX = args.flipX;
          if (typeof args.flipY === 'boolean') updates.flipY = args.flipY;
          if (typeof args.title === 'string') updates.title = args.title;
          if (typeof args.subtitle === 'string') updates.subtitle = args.subtitle;
          if (typeof args.theme === 'string') updates.theme = args.theme;

          if (typeof args.x === 'number') nextTransform.x = args.x;
          if (typeof args.y === 'number') nextTransform.y = args.y;
          if (typeof args.deltaX === 'number') nextTransform.x += args.deltaX;
          if (typeof args.deltaY === 'number') nextTransform.y += args.deltaY;
          if (typeof args.width === 'number') nextTransform.width = Math.max(40, args.width);
          if (typeof args.height === 'number') nextTransform.height = Math.max(40, args.height);
          if (typeof args.scalePercent === 'number' && args.scalePercent > 0) {
            const factor = args.scalePercent / 100;
            const cx = nextTransform.x + nextTransform.width / 2;
            const cy = nextTransform.y + nextTransform.height / 2;
            nextTransform.width = Math.round(nextTransform.width * factor);
            nextTransform.height = Math.round(nextTransform.height * factor);
            nextTransform.x = Math.round(cx - nextTransform.width / 2);
            nextTransform.y = Math.round(cy - nextTransform.height / 2);
          }
          if (typeof args.rotation === 'number') nextTransform.rotation = args.rotation;
          if (args.fitToScreen) {
            nextTransform.x = 0;
            nextTransform.y = 0;
            nextTransform.width = 1920;
            nextTransform.height = 1080;
          }
          if (args.center) {
            nextTransform.x = Math.round((1920 - nextTransform.width) / 2);
            nextTransform.y = Math.round((1080 - nextTransform.height) / 2);
          }
          updates.transform = nextTransform;

          sceneDispatch({
            type: 'UPDATE_SOURCE',
            payload: { sceneId: activeScene.id, sourceId: src.id, updates },
          });
          if (args.reorder) {
            sceneDispatch({
              type: 'REORDER_SOURCE',
              payload: { sceneId: activeScene.id, sourceId: src.id, direction: args.reorder },
            });
          }
          onSelectSource(src.id);
          undoActions.push(() =>
            sceneDispatch({
              type: 'UPDATE_SOURCE',
              payload: { sceneId: activeScene.id, sourceId: src.id, updates: prevSnapshot },
            })
          );
          return { summary: `Updated ${src.name}`, payload: { ok: true, id: src.id, name: src.name } };
        }

        case 'add_lower_third': {
          if (!activeScene) return { summary: 'No active preset', payload: { ok: false } };
          const id = uuidv4();
          const title = args.title || 'Live Broadcast';
          const subtitle = args.subtitle || '';
          const theme = args.theme || 'modern-blue';
          sceneDispatch({
            type: 'ADD_SOURCE',
            payload: {
              sceneId: activeScene.id,
              source: {
                id,
                type: 'lower-third',
                name: title,
                visible: true,
                locked: false,
                zIndex: (activeScene.sources.length || 0) + 1,
                opacity: 1,
                transform: { x: 80, y: 840, width: 760, height: 150, rotation: 0 },
                crop: { left: 0, right: 0, top: 0, bottom: 0 },
                title,
                subtitle,
                theme,
              },
            },
          });
          undoActions.push(() =>
            sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: id } })
          );
          return { summary: `Added Lower Third "${title}"`, payload: { ok: true, id } };
        }

        case 'remove_layer': {
          if (!activeScene) return { summary: 'No active preset', payload: { ok: false } };
          const src = findTargetSource(args.target);
          if (!src) return { summary: 'Layer not found', payload: { ok: false } };
          sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: src.id } });
          undoActions.push(() =>
            sceneDispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: src } })
          );
          return { summary: `Removed ${src.name}`, payload: { ok: true } };
        }

        case 'control_audio': {
          const act = args.action as string;
          const targetMic = args.targetMic as string | undefined;
          const mic = targetMic
            ? audioState.sources.find(
                s => s.id === targetMic || s.name.toLowerCase().includes(targetMic.toLowerCase())
              )
            : audioState.sources[0];

          if (act === 'mute_all') {
            audioDispatch({ type: 'SET_GLOBAL_SOUND', payload: false });
            undoActions.push(() => audioDispatch({ type: 'SET_GLOBAL_SOUND', payload: true }));
            return { summary: 'Muted global audio', payload: { ok: true } };
          }
          if (act === 'unmute_all') {
            audioDispatch({ type: 'SET_GLOBAL_SOUND', payload: true });
            undoActions.push(() => audioDispatch({ type: 'SET_GLOBAL_SOUND', payload: false }));
            return { summary: 'Unmuted global audio', payload: { ok: true } };
          }
          if ((act === 'mute_mic' || act === 'unmute_mic') && mic) {
            const muted = act === 'mute_mic';
            audioDispatch({ type: 'SET_MUTE', payload: { sourceId: mic.id, muted } });
            undoActions.push(() => audioDispatch({ type: 'SET_MUTE', payload: { sourceId: mic.id, muted: !muted } }));
            return { summary: `${muted ? 'Muted' : 'Unmuted'} ${mic.name}`, payload: { ok: true } };
          }
          if (act === 'set_mic_volume' && mic && typeof args.volumeDb === 'number') {
            const prevVol = mic.volume;
            audioDispatch({ type: 'SET_VOLUME', payload: { sourceId: mic.id, volumeDb: args.volumeDb } });
            undoActions.push(() => audioDispatch({ type: 'SET_VOLUME', payload: { sourceId: mic.id, volumeDb: prevVol } }));
            return { summary: `Set ${mic.name} volume to ${args.volumeDb} dB`, payload: { ok: true } };
          }
          if (act === 'set_noise_suppression' && mic) {
            const enabled = typeof args.enabled === 'boolean' ? args.enabled : true;
            audioDispatch({ type: 'SET_SOURCE_NOISE_SUPPRESSION', payload: { sourceId: mic.id, enabled } });
            return { summary: `${enabled ? 'Enabled' : 'Disabled'} noise suppression`, payload: { ok: true } };
          }
          if (act === 'toggle_monitoring') {
            const next = typeof args.enabled === 'boolean' ? args.enabled : !audioState.audioMonitoring;
            audioDispatch({ type: 'SET_AUDIO_MONITORING', payload: next });
            return { summary: `${next ? 'Enabled' : 'Disabled'} audio monitoring`, payload: { ok: true } };
          }
          if (act === 'play_music') {
            audioDispatch({ type: 'PLAY_TRACK' });
            return { summary: 'Playing playlist track', payload: { ok: true } };
          }
          if (act === 'pause_music') {
            audioDispatch({ type: 'PAUSE_TRACK' });
            return { summary: 'Paused playlist', payload: { ok: true } };
          }
          if (act === 'next_track') {
            audioDispatch({ type: 'NEXT_TRACK' });
            return { summary: 'Skipped to next track', payload: { ok: true } };
          }
          if (act === 'prev_track') {
            audioDispatch({ type: 'PREV_TRACK' });
            return { summary: 'Went to previous track', payload: { ok: true } };
          }
          return { summary: 'Audio target not found', payload: { ok: false } };
        }

        case 'control_filters': {
          const src = findTargetSource(args.target);
          if (!src) return { summary: 'No source found for filter', payload: { ok: false } };
          const existing = sourceFilters[src.id] || [];

          if (args.reset) {
            existing.forEach(f => removeFilter(src.id, f.id));
            return { summary: `Reset filters on ${src.name}`, payload: { ok: true } };
          }

          if (
            typeof args.brightness === 'number' ||
            typeof args.contrast === 'number' ||
            typeof args.saturation === 'number'
          ) {
            const colorFilter = existing.find(f => f.type === 'color');
            if (colorFilter) {
              updateFilter(src.id, colorFilter.id, {
                enabled: true,
                ...(typeof args.brightness === 'number' ? { brightness: args.brightness } : {}),
                ...(typeof args.contrast === 'number' ? { contrast: args.contrast } : {}),
                ...(typeof args.saturation === 'number' ? { saturation: args.saturation } : {}),
              });
            } else {
              addFilter(src.id, {
                id: uuidv4(),
                type: 'color',
                name: 'Color Correction',
                enabled: true,
                brightness: args.brightness ?? 0,
                contrast: args.contrast ?? 1,
                saturation: args.saturation ?? 1,
                gamma: 1,
                hue: 0,
              });
            }
          }

          if (typeof args.blur === 'number') {
            const blurFilter = existing.find(f => f.type === 'blur');
            if (blurFilter) {
              updateFilter(src.id, blurFilter.id, { enabled: args.blur > 0, amount: args.blur });
            } else {
              addFilter(src.id, {
                id: uuidv4(),
                type: 'blur',
                name: 'Blur',
                enabled: true,
                amount: args.blur,
              });
            }
          }

          return { summary: `Updated filters on ${src.name}`, payload: { ok: true } };
        }

        case 'control_time_overlay': {
          const { kind, action, durationSeconds, position, format12h } = args;
          if (kind === 'clock') {
            if (position) setClockPosition(position);
            if (typeof format12h === 'boolean') setClockFormat(format12h ? '12hr' : '24hr');
            setClockEnabled(action === 'show' || action === 'start');
            return { summary: `Updated Clock overlay (${action})`, payload: { ok: true } };
          }
          if (kind === 'stopwatch') {
            if (position) setStopwatchPosition(position);
            if (action === 'hide') setStopwatchEnabled(false);
            else if (action === 'show') setStopwatchEnabled(true);
            else if (action === 'reset') resetStopwatch();
            else if (action === 'start' || action === 'pause') {
              setStopwatchEnabled(true);
              if ((action === 'start') !== timeState.stopwatch.isRunning) toggleStopwatch();
            }
            return { summary: `Updated Stopwatch (${action})`, payload: { ok: true } };
          }
          if (kind === 'timer') {
            if (position) setTimerPosition(position);
            if (typeof durationSeconds === 'number' && durationSeconds > 0) {
              setTimerDuration(durationSeconds * 1000);
            }
            if (action === 'hide') setTimerEnabled(false);
            else if (action === 'show') setTimerEnabled(true);
            else if (action === 'reset') resetTimer();
            else if (action === 'start' || action === 'pause') {
              setTimerEnabled(true);
              if ((action === 'start') !== timeState.timer.isRunning) toggleTimer();
            }
            return { summary: `Updated Timer (${action})`, payload: { ok: true } };
          }
          return { summary: 'Invalid time overlay', payload: { ok: false } };
        }

        case 'control_capture': {
          const act = args.action as string;
          if (act === 'start_recording') { await startRecording(); return { summary: 'Started recording', payload: { ok: true } }; }
          if (act === 'stop_recording') { await stopRecording(); return { summary: 'Stopped recording', payload: { ok: true } }; }
          if (act === 'pause_recording') { await pauseRecording(); return { summary: 'Paused recording', payload: { ok: true } }; }
          if (act === 'resume_recording') { await resumeRecording(); return { summary: 'Resumed recording', payload: { ok: true } }; }
          if (act === 'take_snapshot') {
            window.dispatchEvent(new CustomEvent('mystudio-take-snapshot'));
            return { summary: 'Saved snapshot', payload: { ok: true } };
          }
          if (act === 'toggle_fullscreen') {
            await window.electronAPI?.toggleFullscreen?.();
            return { summary: 'Toggled fullscreen', payload: { ok: true } };
          }
          if (act === 'start_stream') { await startStreaming(); return { summary: 'Started streaming', payload: { ok: true } }; }
          if (act === 'stop_stream') { await stopStreaming(); return { summary: 'Stopped streaming', payload: { ok: true } }; }
          if (act === 'start_vcam') { const ok = await startVirtualCamera(); return { summary: ok ? 'Started Virtual Camera' : 'Virtual Camera failed', payload: { ok } }; }
          if (act === 'stop_vcam') { await stopVirtualCamera(); return { summary: 'Stopped Virtual Camera', payload: { ok: true } }; }
          if (act === 'rename_vcam' && args.name) {
            const targetCam = cameras[0];
            if (targetCam) {
              const prevName = targetCam.name;
              renameVirtualCamera(targetCam.id, args.name);
              undoActions.push(() => renameVirtualCamera(targetCam.id, prevName));
              return { summary: `Renamed Virtual Camera to ${args.name}`, payload: { ok: true } };
            }
          }
          return { summary: 'Capture command failed', payload: { ok: false } };
        }

        case 'add_source': {
          const resolved = resolveTargetPreset(sceneState.scenes, activeScene, args.presetNameOrId);
          if (!resolved.preset) {
            return { summary: resolved.error || 'Preset not found', payload: { ok: false, error: resolved.error, askUser: true } };
          }
          const targetScene = resolved.preset;
          const stype = String(args.sourceType || '');
          const newId = uuidv4();
          const zIndex = (targetScene.sources?.length || 0) + 1;
          const baseTransform = { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 };
          const baseCrop = { left: 0, right: 0, top: 0, bottom: 0 };

          if (stype === 'pick_image' || stype === 'pick_pdf' || stype === 'pick_powerpoint') {
            let picked: string | null = null;
            if (stype === 'pick_image') picked = await window.electronAPI?.selectImageFile?.();
            if (stype === 'pick_pdf') picked = await window.electronAPI?.selectDocumentFile?.();
            if (stype === 'pick_powerpoint') picked = await window.electronAPI?.selectPowerPointFile?.();
            if (!picked) {
              return { summary: 'File selection cancelled', payload: { ok: false, cancelled: true, error: 'User cancelled file selection' } };
            }
            const fileName = picked.split(/[/\\]/).pop() || 'Source';
            const source: any =
              stype === 'pick_image'
                ? { id: newId, type: 'image', name: fileName, filePath: picked, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop }
                : stype === 'pick_pdf'
                  ? { id: newId, type: 'pdf', name: fileName, file: picked, currentPage: 1, totalPages: 1, scrollOffset: 0, zoom: 1.5, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop }
                  : { id: newId, type: 'powerpoint', name: fileName, file: picked, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: { left: 10, right: 10, top: 48, bottom: 10 } };
            sceneDispatch({ type: 'ADD_SOURCE', payload: { sceneId: targetScene.id, source } });
            return { summary: `Added ${fileName} to ${targetScene.name}`, payload: { ok: true, id: newId, fileName, presetName: targetScene.name } };
          }
          if (stype === 'camera') {
            const dev = cameras.find((c) => !args.deviceNameOrId || c.id === args.deviceNameOrId || c.name.toLowerCase().includes(String(args.deviceNameOrId).toLowerCase())) || cameras[0];
            if (!dev) return { summary: 'No camera found', payload: { ok: false, error: 'No camera devices available' } };
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: targetScene.id,
                source: { id: newId, type: 'camera', name: args.name || dev.name, deviceId: dev.id, deviceName: dev.name, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop } as any,
              },
            });
            return { summary: `Added camera ${dev.name} to ${targetScene.name}`, payload: { ok: true, id: newId, deviceName: dev.name } };
          }
          if (stype === 'screen') {
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: targetScene.id,
                source: { id: newId, type: 'screen', name: args.name || 'Screen Capture', displayId: args.deviceNameOrId || '0', captureMode: 'display', visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop },
              },
            });
            return { summary: `Added screen capture to ${targetScene.name}`, payload: { ok: true, id: newId } };
          }
          if (stype === 'color') {
            const color = args.color || '#1E293B';
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: targetScene.id,
                source: { id: newId, type: 'color', name: args.name || `Color (${color})`, color, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop } as any,
              },
            });
            return { summary: `Added color layer (${color}) to ${targetScene.name}`, payload: { ok: true, id: newId, color } };
          }
          if (stype === 'text') {
            const text = args.text || args.name || 'Text';
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: targetScene.id,
                source: { id: newId, type: 'text', name: text, text, fontSize: 48, fontFamily: 'Arial', color: args.color || '#ffffff', fontWeight: 'bold', visible: true, locked: false, zIndex, opacity: 1, transform: { x: 160, y: 160, width: 640, height: 140, rotation: 0 }, crop: baseCrop } as any,
              },
            });
            return { summary: `Added text "${text}" to ${targetScene.name}`, payload: { ok: true, id: newId } };
          }
          if ((stype === 'youtube' || stype === 'web') && args.url) {
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: targetScene.id,
                source: { id: newId, type: stype, name: args.name || args.url, url: args.url, visible: true, locked: false, zIndex, opacity: 1, transform: baseTransform, crop: baseCrop } as any,
              },
            });
            return { summary: `Added ${stype} source to ${targetScene.name}`, payload: { ok: true, id: newId, url: args.url } };
          }
          return { summary: `Failed to add source (${stype})`, payload: { ok: false, error: 'Unsupported or incomplete source parameters' } };
        }

        case 'change_app_settings': {
          const applied: string[] = [];
          if (args.theme === 'dark' || args.theme === 'light') {
            const prev = isDarkMode;
            setIsDarkMode(args.theme === 'dark');
            undoActions.push(() => setIsDarkMode(prev));
            applied.push(`${args.theme} mode`);
          }
          if (args.language) {
            const prevLang = language;
            setLanguage(args.language as LanguageCode);
            undoActions.push(() => setLanguage(prevLang));
            applied.push(`language=${args.language}`);
          }
          if (args.resolution) {
            const prevRes = sceneState.resolution;
            sceneDispatch({ type: 'SET_RESOLUTION', payload: { resolution: args.resolution } });
            undoActions.push(() => sceneDispatch({ type: 'SET_RESOLUTION', payload: { resolution: prevRes } }));
            applied.push(args.resolution);
          }
          if (typeof args.fps === 'number') {
            const prevFps = sceneState.fps;
            sceneDispatch({ type: 'SET_FPS', payload: { fps: args.fps } });
            undoActions.push(() => sceneDispatch({ type: 'SET_FPS', payload: { fps: prevFps } }));
            applied.push(`${args.fps}fps`);
          }
          const gsKeys = ['showLogo', 'overlayMode', 'keepSources', 'asyncFrame', 'hwBufferMode'] as const;
          const gsPatch: Record<string, any> = {};
          for (const k of gsKeys) {
            if (args[k] !== undefined) gsPatch[k] = args[k];
          }
          if (Object.keys(gsPatch).length > 0) {
            const prevGs = loadGeneralSettings();
            saveGeneralSettings({ ...prevGs, ...gsPatch });
            undoActions.push(() => saveGeneralSettings(prevGs));
            applied.push(...Object.keys(gsPatch));
          }
          if (args.openSettingsTab) {
            onOpenSettingsTab(args.openSettingsTab);
            applied.push(`opened Settings:${args.openSettingsTab}`);
          }
          if (args.openSidebarTab) {
            onOpenSidebarTab(args.openSidebarTab as SidebarTab);
            applied.push(`opened ${args.openSidebarTab}`);
          }
          return { summary: `Updated ${applied.join(', ') || 'settings'}`, payload: { ok: true, applied } };
        }

        case 'control_teleprompter': {
          const prevTp = { ...teleprompter };
          const patch: Partial<TeleprompterState> = {};
          if (typeof args.open === 'boolean') patch.open = args.open;
          else if (typeof args.script === 'string' || typeof args.mirror === 'boolean' || typeof args.voiceSync === 'boolean') {
            patch.open = true;
          }
          if (typeof args.script === 'string') patch.script = args.script;
          if (typeof args.voiceSync === 'boolean') patch.voiceSync = args.voiceSync;
          if (typeof args.scrolling === 'boolean') patch.scrolling = args.scrolling;
          if (typeof args.mirror === 'boolean') patch.mirror = args.mirror;
          if (typeof args.fontSize === 'number') patch.fontSize = Math.max(14, Math.min(40, args.fontSize));
          if (typeof args.scrollSpeed === 'number') patch.scrollSpeed = Math.max(0.4, Math.min(4, args.scrollSpeed));
          setTeleprompter(patch);
          undoActions.push(() => setTeleprompterState(prevTp));
          return { summary: patch.open === false ? 'Closed Teleprompter' : 'Updated Teleprompter', payload: { ok: true } };
        }

        case 'control_virtual_background': {
          const prev = getAiVisualSettings();
          const mode = String(args.mode || 'blur').toLowerCase() as 'blur' | 'replace' | 'chroma' | 'off';
          const patch: Partial<AiVisualSettings> =
            mode === 'off'
              ? { virtualBgEnabled: false }
              : {
                  virtualBgEnabled: true,
                  virtualBgMode: mode === 'replace' || mode === 'chroma' ? mode : 'blur',
                  ...(mode === 'replace' && prev.virtualBgReplacePreset === 'custom' && !prev.virtualBgCustomImage
                    ? { virtualBgReplacePreset: 'office' as any }
                    : {}),
                };
          if (typeof args.blurAmount === 'number') {
            patch.virtualBgBlurAmount = Math.max(0, Math.min(100, args.blurAmount));
          }
          const next = updateAiVisualSettings(patch);
          undoActions.push(() => updateAiVisualSettings(prev));
          return {
            summary: next.virtualBgEnabled
              ? `Virtual Background ON (${next.virtualBgMode})`
              : 'Virtual Background OFF',
            payload: {
              ok: true,
              virtualBgEnabled: next.virtualBgEnabled,
              virtualBgMode: next.virtualBgMode,
              virtualBgBlurAmount: next.virtualBgBlurAmount,
            },
          };
        }

        case 'control_ai_camera': {
          const prevVisual = getAiVisualSettings();
          if (args.smartPreset) {
            const next = applyAiSmartPreset(args.smartPreset as AiSmartPreset);
            setAiVisualState(next);
            undoActions.push(() => setAiVisualState(updateAiVisualSettings(prevVisual)));
            return { summary: `Applied ${args.smartPreset} AI Camera preset`, payload: { ok: true, aiVisual: next } };
          }
          const patch: Partial<AiVisualSettings> = {};
          if (typeof args.autoFraming === 'boolean') patch.autoFraming = args.autoFraming;
          if (args.autoFramingStrength) patch.autoFramingStrength = args.autoFramingStrength;
          if (typeof args.relighting === 'boolean') patch.relighting = args.relighting;
          if (typeof args.relightingIntensity === 'number') {
            patch.relightingIntensity = Math.max(0, Math.min(100, args.relightingIntensity));
          }
          if (typeof args.eyeContactGlow === 'boolean') patch.eyeContactGlow = args.eyeContactGlow;
          if (typeof args.skinSmooth === 'boolean') patch.skinSmooth = args.skinSmooth;
          if (typeof args.portraitFocusBlur === 'boolean') patch.portraitFocusBlur = args.portraitFocusBlur;
          const next = updateAiVisualSettings(patch);
          setAiVisualState(next);
          undoActions.push(() => setAiVisualState(updateAiVisualSettings(prevVisual)));
          return { summary: 'Updated AI Camera enhancements', payload: { ok: true, aiVisual: next } };
        }

        case 'control_live_captions': {
          const prevVisual = getAiVisualSettings();
          const patch: Partial<AiVisualSettings> = {};
          if (typeof args.enabled === 'boolean') patch.liveCaptions = args.enabled;
          else if (args.targetLanguage) patch.liveCaptions = true;
          if (args.targetLanguage) patch.liveCaptionLanguage = args.targetLanguage;
          if (typeof args.burnIntoCanvas === 'boolean') patch.burnCaptionsIntoCanvas = args.burnIntoCanvas;
          const next = updateAiVisualSettings(patch);
          setAiVisualState(next);
          undoActions.push(() => setAiVisualState(updateAiVisualSettings(prevVisual)));
          return {
            summary: next.liveCaptions
              ? `Live Captions ON (${next.liveCaptionLanguage})`
              : 'Turned off Live Captions',
            payload: { ok: true, aiVisual: next },
          };
        }

        case 'open_creator_suite': {
          const tab = (args.tab || 'chapters') as CreatorSuiteTab;
          openCreatorSuite(tab, Boolean(args.autoAnalyzeLatest));
          return { summary: `Opened AI Creator Suite (${tab})`, payload: { ok: true, tab } };
        }

        case 'control_magic_effects': {
          await initMagicEffectsLibrary();
          const lib = getMagicEffectsLibrarySnapshot();
          const action = String(args.action || 'list');

          const resolveTargetScene = () => {
            const rawTarget = typeof args.presetNameOrId === 'string' ? args.presetNameOrId.trim() : '';
            if (!rawTarget) return sceneState.scenes.find((s) => s.id === sceneState.activeSceneId) || null;
            const byId = sceneState.scenes.find((s) => s.id === rawTarget);
            if (byId) return byId;
            const byName = sceneState.scenes.find((s) => s.name.toLowerCase() === rawTarget.toLowerCase());
            if (byName) return byName;
            const numMatch = rawTarget.match(/^(?:preset\s*)?(\d+)$/i);
            if (numMatch) {
              const idx = Number(numMatch[1]) - 1;
              if (idx >= 0 && idx < sceneState.scenes.length) return sceneState.scenes[idx];
            }
            return null;
          };

          const targetScene = resolveTargetScene();
          if (args.presetNameOrId && !targetScene) {
            return {
              summary: `Preset "${args.presetNameOrId}" not found`,
              payload: { ok: false, error: `Preset "${args.presetNameOrId}" does not exist.` },
            };
          }

          if (action === 'list') {
            const folderFilter = typeof args.folder === 'string' ? args.folder.trim().toLowerCase() : '';
            const all = getAllCatalogEffects(lib.customEffects);
            const filtered = folderFilter
              ? all.filter((e) => e.folder.toLowerCase() === folderFilter)
              : all;
            const folders = getVisibleFolders(lib.customFolders, lib.customEffects);
            return {
              summary: `Listed ${filtered.length} effects`,
              payload: {
                ok: true,
                folders,
                effects: filtered.map((e) => ({ id: e.id, name: e.name, folder: e.folder })),
                favorites: lib.favorites,
                selectedEffects: targetScene?.selectedEffects || [],
              },
            };
          }

          await (await import('../effects/notoEmojiStore')).loadNotoEmojiIndex();
          const query = String(args.effectNameOrId || '').trim();
          if (!query) {
            return { summary: 'Missing effectNameOrId', payload: { ok: false, error: 'Please specify an effect name or ID.' } };
          }
          const def = findEffectByIdOrName(query, lib.customEffects);

          if (action === 'favourite' || action === 'unfavourite') {
            if (!def) {
              return { summary: `Effect "${query}" not found`, payload: { ok: false, error: `Effect "${query}" not found.` } };
            }
            const fav = action === 'favourite';
            setFavoriteMagicEffect(def.id, fav);
            return {
              summary: `${fav ? 'Favourited' : 'Unfavourited'} ${def.name}`,
              payload: { ok: true, effectId: def.id, name: def.name, favorite: fav },
            };
          }

          if (!targetScene) {
            return { summary: 'No active preset', payload: { ok: false, error: 'No active preset found.' } };
          }

          const current = [...(targetScene.selectedEffects || [])];

          if (action === 'apply') {
            if (!def) {
              return { summary: `Effect "${query}" not found`, payload: { ok: false, error: `Effect "${query}" not found.` } };
            }
            if (def.id.startsWith('faceacc-') || def.id.startsWith('facemask-')) {
              const { checkFaceInActiveCameraNow } = await import('../effects/faceTrackerEngine');
              const visibleCamIds = targetScene.sources
                .filter((s) => s.type === 'camera' && s.visible)
                .map((s) => s.id);
              const faceCheck = await checkFaceInActiveCameraNow(visibleCamIds);
              if (faceCheck === 'failed') {
                window.dispatchEvent(new CustomEvent('mystudio-face-effect-error', { detail: { type: 'failed' } }));
                return { summary: 'Face effects are not available', payload: { ok: false, error: 'Face effects are not available.' } };
              }
              if (faceCheck === 'no-face') {
                window.dispatchEvent(new CustomEvent('mystudio-face-effect-error', { detail: { type: 'no-face' } }));
                return { summary: 'No face detected. Look at the camera.', payload: { ok: false, error: 'No face detected. Look at the camera.' } };
              }
              const { applySingleFaceEffectSelection } = await import('../effects/magicEffectsCatalog');
              const nextEffects = applySingleFaceEffectSelection(current, def, uuidv4());
              sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: nextEffects } });
              undoActions.push(() =>
                sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: current } })
              );
              return { summary: `Applied ${def.name} to ${targetScene.name}`, payload: { ok: true, preset: targetScene.name, effectId: def.id, name: def.name, selectedEffects: nextEffects } };
            }
            const stagger =
              (def.id.startsWith('animal-') ||
                def.id.startsWith('food-') ||
                def.id.startsWith('object-') ||
                def.id.startsWith('sport-') ||
                def.id.startsWith('emoji-') ||
                def.id.startsWith('noto-') ||
                def.id.startsWith('gif-') ||
                (def.id.startsWith('school-') && def.id !== 'school-blackboard'))
              ? getNextStaggeredOffset(current.length)
              : { x: 0, y: 0 };
            const nextItem = {
              instanceId: uuidv4(),
              effectId: def.id,
              name: def.name,
              folder: def.folder,
              enabled: true,
              size: typeof args.size === 'number' ? Math.max(0.2, Math.min(2.0, args.size)) : def.defaultSize,
              x: typeof args.x === 'number' ? Math.max(-0.45, Math.min(0.45, args.x)) : stagger.x,
              y: typeof args.y === 'number' ? Math.max(-0.45, Math.min(0.45, args.y)) : stagger.y,
              strength: typeof args.strength === 'number' ? Math.max(0, Math.min(100, args.strength)) : def.defaultStrength,
              rotation: 0,
              flipX: false,
            };
            const nextList = def.id.startsWith('border-')
              ? [nextItem, ...current.filter((e) => !e.effectId.startsWith('border-'))]
              : [...current, nextItem];
            sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: nextList } });
            undoActions.push(() =>
              sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: current } })
            );
            return {
              summary: `Applied ${def.name} to ${targetScene.name}`,
              payload: { ok: true, preset: targetScene.name, applied: nextItem, selectedEffects: nextList },
            };
          }

          const idx = current.findIndex(
            (e) =>
              e.instanceId === query ||
              e.effectId.toLowerCase() === query.toLowerCase() ||
              e.name.toLowerCase() === query.toLowerCase() ||
              e.name.toLowerCase().includes(query.toLowerCase())
          );
          if (idx === -1) {
            return {
              summary: `Effect "${query}" is not applied to ${targetScene.name}`,
              payload: { ok: false, error: `Effect "${query}" is not currently applied to ${targetScene.name}.` },
            };
          }

          if (action === 'remove') {
            const removed = current[idx];
            const nextList = current.filter((_, i) => i !== idx);
            sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: nextList } });
            undoActions.push(() =>
              sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: current } })
            );
            return {
              summary: `Removed ${removed.name} from ${targetScene.name}`,
              payload: { ok: true, preset: targetScene.name, removed: removed.name, selectedEffects: nextList },
            };
          }

          if (action === 'reorder') {
            const dir = args.direction === 'down' ? 'down' : 'up';
            const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
            if (swapIdx < 0 || swapIdx >= current.length) {
              return {
                summary: `Cannot move ${current[idx].name} ${dir}`,
                payload: { ok: false, error: `Cannot move ${current[idx].name} further ${dir}.` },
              };
            }
            const nextList = [...current];
            const [moved] = nextList.splice(idx, 1);
            nextList.splice(swapIdx, 0, moved);
            sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: nextList } });
            undoActions.push(() =>
              sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: current } })
            );
            return {
              summary: `Moved ${moved.name} ${dir} in ${targetScene.name}`,
              payload: { ok: true, preset: targetScene.name, selectedEffects: nextList },
            };
          }

          if (action === 'adjust') {
            const prev = current[idx];
            const updated = {
              ...prev,
              size: typeof args.size === 'number' ? Math.max(0.2, Math.min(2.0, args.size)) : prev.size,
              x: typeof args.x === 'number' ? Math.max(-0.45, Math.min(0.45, args.x)) : prev.x,
              y: typeof args.y === 'number' ? Math.max(-0.45, Math.min(0.45, args.y)) : prev.y,
              strength: typeof args.strength === 'number' ? Math.max(0, Math.min(100, args.strength)) : prev.strength,
              enabled: typeof args.enabled === 'boolean' ? args.enabled : prev.enabled,
            };
            const nextList = current.map((item, i) => (i === idx ? updated : item));
            sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: nextList } });
            undoActions.push(() =>
              sceneDispatch({ type: 'SET_SCENE_EFFECTS', payload: { sceneId: targetScene.id, selectedEffects: current } })
            );
            return {
              summary: `Adjusted ${updated.name} on ${targetScene.name}`,
              payload: { ok: true, preset: targetScene.name, adjusted: updated, selectedEffects: nextList },
            };
          }

          return { summary: `Unknown action: ${action}`, payload: { ok: false, error: `Unsupported action "${action}".` } };
        }

        case 'generate_image': {
          const prompt = String(args.prompt || '').trim();
          if (!prompt || !window.electronAPI?.aiGenerateImage) {
            return { summary: 'Image generation unavailable', payload: { ok: false, error: 'Image generator unavailable' } };
          }
          const imgReqId = `img_${Date.now()}`;
          const prevReqId = activeRequestIdRef.current;
          activeRequestIdRef.current = imgReqId;
          const refImages = turnAttachmentsRef.current
            .filter((a) => a.kind === 'image')
            .map((a) => ({ mimeType: a.mimeType, data: a.data, filePath: a.filePath }));
          setGenerationStatus('image');
          let res: Awaited<ReturnType<NonNullable<NonNullable<typeof window.electronAPI>['aiGenerateImage']>>> | undefined;
          try {
            res = await window.electronAPI.aiGenerateImage({
              requestId: imgReqId,
              prompt,
              aspectRatio: args.aspectRatio,
              imageSize: args.imageSize,
              transparent: Boolean(args.transparent),
              ...(refImages.length > 0 ? { referenceImages: refImages } : {}),
            });
          } finally {
            setGenerationStatus('idle');
          }
          activeRequestIdRef.current = prevReqId;
          if (!res?.success || !res.data) {
            return {
              summary: 'Image generation failed',
              payload: { ok: false, cancelled: Boolean(res?.cancelled), error: res?.error || 'Failed to generate image' },
            };
          }
          const generatedAtt: AiAttachment = {
            id: uuidv4(),
            name: res.name || 'generated-image.png',
            kind: 'image',
            mimeType: res.mimeType || 'image/png',
            data: res.data,
            previewUrl: res.previewUrl || `data:${res.mimeType || 'image/png'};base64,${res.data}`,
            filePath: res.filePath,
          };
          turnGeneratedMediaRef.current.push(generatedAtt);

          let addedToScene = false;
          if (args.addToScene && activeScene && generatedAtt.filePath) {
            const srcId = uuidv4();
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: activeScene.id,
                source: {
                  id: srcId,
                  type: 'image',
                  name: generatedAtt.name,
                  visible: true,
                  locked: false,
                  zIndex: (activeScene.sources.length || 0) + 1,
                  opacity: 1,
                  transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
                  crop: { left: 0, right: 0, top: 0, bottom: 0 },
                  filePath: generatedAtt.filePath,
                },
              },
            });
            addedToScene = true;
            undoActions.push(() =>
              sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: srcId } })
            );
          }
          return {
            summary: addedToScene ? `Generated image & added to ${activeScene?.name}` : 'Generated image',
            payload: { ok: true, name: generatedAtt.name, modelUsed: res.modelUsed, addedToScene },
          };
        }

        case 'generate_video': {
          const prompt = String(args.prompt || '').trim();
          if (!prompt || !window.electronAPI?.aiGenerateVideo) {
            return { summary: 'Video generation unavailable', payload: { ok: false, error: 'Video generator unavailable' } };
          }
          const vidReqId = `vid_${Date.now()}`;
          const prevReqId = activeRequestIdRef.current;
          activeRequestIdRef.current = vidReqId;
          const refImages = turnAttachmentsRef.current
            .filter((a) => a.kind === 'image')
            .map((a) => ({ mimeType: a.mimeType, data: a.data, filePath: a.filePath }));
          const refVideo = turnAttachmentsRef.current.find((a) => a.kind === 'video' && a.filePath);
          setGenerationStatus('video');
          let res: Awaited<ReturnType<NonNullable<NonNullable<typeof window.electronAPI>['aiGenerateVideo']>>> | undefined;
          try {
            res = await window.electronAPI.aiGenerateVideo({
              requestId: vidReqId,
              prompt,
              aspectRatio: args.aspectRatio,
              resolution: args.resolution,
              durationSeconds: typeof args.durationSeconds === 'number' ? args.durationSeconds : undefined,
              ...(refImages.length > 0 ? { referenceImages: refImages } : {}),
              ...(refVideo?.filePath ? { sourceVideoPath: refVideo.filePath } : {}),
            });
          } finally {
            setGenerationStatus('idle');
          }
          activeRequestIdRef.current = prevReqId;
          if (!res?.success || !res.filePath) {
            return {
              summary: 'Video generation failed',
              payload: { ok: false, cancelled: Boolean(res?.cancelled), error: res?.error || 'Failed to generate video' },
            };
          }
          const generatedAtt: AiAttachment = {
            id: uuidv4(),
            name: res.name || 'generated-video.mp4',
            kind: 'video',
            mimeType: res.mimeType || 'video/mp4',
            data: '',
            previewUrl: res.previewUrl,
            filePath: res.filePath,
            duration: res.duration,
          };
          turnGeneratedMediaRef.current.push(generatedAtt);

          let addedToScene = false;
          if (args.addToScene && activeScene && generatedAtt.filePath) {
            const srcId = uuidv4();
            sceneDispatch({
              type: 'ADD_SOURCE',
              payload: {
                sceneId: activeScene.id,
                source: {
                  id: srcId,
                  type: 'image',
                  name: generatedAtt.name,
                  visible: true,
                  locked: false,
                  zIndex: (activeScene.sources.length || 0) + 1,
                  opacity: 1,
                  transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
                  crop: { left: 0, right: 0, top: 0, bottom: 0 },
                  filePath: generatedAtt.filePath,
                },
              },
            });
            addedToScene = true;
            undoActions.push(() =>
              sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: srcId } })
            );
          }
          return {
            summary: addedToScene ? `Generated video & added to ${activeScene?.name}` : 'Generated video',
            payload: { ok: true, name: generatedAtt.name, duration: generatedAtt.duration, addedToScene },
          };
        }

        case 'generate_music': {
          const prompt = String(args.prompt || '').trim();
          if (!prompt || !window.electronAPI?.aiGenerateMusic) {
            return { summary: 'Music generation unavailable', payload: { ok: false, error: 'Music generator unavailable' } };
          }
          const musReqId = `mus_${Date.now()}`;
          const prevReqId = activeRequestIdRef.current;
          activeRequestIdRef.current = musReqId;
          const refImages = turnAttachmentsRef.current
            .filter((a) => a.kind === 'image')
            .map((a) => ({ mimeType: a.mimeType, data: a.data, filePath: a.filePath }));
          const res = await window.electronAPI.aiGenerateMusic({
            requestId: musReqId,
            prompt,
            format: args.format === 'wav' ? 'wav' : 'mp3',
            clipOnly: Boolean(args.clipOnly),
            ...(refImages.length > 0 ? { referenceImages: refImages } : {}),
          });
          activeRequestIdRef.current = prevReqId;
          if (!res?.success || !res.filePath) {
            return {
              summary: 'Music generation failed',
              payload: { ok: false, cancelled: Boolean(res?.cancelled), error: res?.error || 'Failed to generate music' },
            };
          }
          const generatedAtt: AiAttachment = {
            id: uuidv4(),
            name: res.name || 'generated-music.mp3',
            kind: 'audio',
            mimeType: res.mimeType || 'audio/mpeg',
            data: '',
            filePath: res.filePath,
          };
          turnGeneratedMediaRef.current.push(generatedAtt);

          let addedToPlaylist = false;
          if (args.addToPlaylist) {
            const norm = res.filePath.replace(/\\/g, '/');
            const fileUrl = norm.startsWith('/') ? `file://${encodeURI(norm)}` : `file:///${encodeURI(norm)}`;
            audioDispatch({
              type: 'ADD_PLAYLIST_ITEMS',
              payload: [{ id: uuidv4(), name: generatedAtt.name, url: fileUrl, filePath: res.filePath }],
            });
            addedToPlaylist = true;
          }
          return {
            summary: addedToPlaylist ? 'Generated music & added to playlist' : 'Generated music track',
            payload: { ok: true, name: generatedAtt.name, modelUsed: res.modelUsed, addedToPlaylist },
          };
        }

        case 'generate_voiceover': {
          const textToSpeak = String(args.text || '').trim();
          if (!textToSpeak || !window.electronAPI?.aiGenerateVoiceover) {
            return { summary: 'Voiceover generation unavailable', payload: { ok: false, error: 'Voiceover generator unavailable' } };
          }
          const ttsReqId = `tts_${Date.now()}`;
          const prevReqId = activeRequestIdRef.current;
          activeRequestIdRef.current = ttsReqId;
          const res = await window.electronAPI.aiGenerateVoiceover({
            requestId: ttsReqId,
            text: textToSpeak,
            voice: args.voice,
          });
          activeRequestIdRef.current = prevReqId;
          if (!res?.success || !res.filePath) {
            return {
              summary: 'Voiceover generation failed',
              payload: { ok: false, cancelled: Boolean(res?.cancelled), error: res?.error || 'Failed to generate voiceover' },
            };
          }
          const generatedAtt: AiAttachment = {
            id: uuidv4(),
            name: res.name || 'generated-voiceover.wav',
            kind: 'audio',
            mimeType: res.mimeType || 'audio/wav',
            data: '',
            filePath: res.filePath,
          };
          turnGeneratedMediaRef.current.push(generatedAtt);

          let addedToPlaylist = false;
          if (args.addToPlaylist) {
            const norm = res.filePath.replace(/\\/g, '/');
            const fileUrl = norm.startsWith('/') ? `file://${encodeURI(norm)}` : `file:///${encodeURI(norm)}`;
            audioDispatch({
              type: 'ADD_PLAYLIST_ITEMS',
              payload: [{ id: uuidv4(), name: generatedAtt.name, url: fileUrl, filePath: res.filePath }],
            });
            addedToPlaylist = true;
          }
          return {
            summary: addedToPlaylist ? 'Generated voiceover & added to playlist' : 'Generated voiceover',
            payload: { ok: true, name: generatedAtt.name, addedToPlaylist },
          };
        }

        case 'web_search': {
          const query = String(args.query || '').trim();
          if (!query || !window.electronAPI?.aiWebSearch) {
            return { summary: 'Web search unavailable', payload: { ok: false, error: 'Web search unavailable' } };
          }
          const webReqId = `web_${Date.now()}`;
          const prevReqId = activeRequestIdRef.current;
          activeRequestIdRef.current = webReqId;
          const res = await window.electronAPI.aiWebSearch({ requestId: webReqId, query });
          activeRequestIdRef.current = prevReqId;
          if (!res?.success) {
            return {
              summary: 'Web search failed',
              payload: { ok: false, error: res?.error || 'Web search failed' },
            };
          }
          return {
            summary: `Searched web for "${query}"`,
            payload: { ok: true, answer: res.answer, sources: res.sources || [] },
          };
        }

        case 'list_user_files': {
          const listFn = (window.electronAPI as any)?.aiListFolderFiles;
          if (!listFn) {
            return { summary: 'File listing unavailable', payload: { ok: false, error: 'File listing API unavailable' } };
          }
          const folder = String(args.folder || 'downloads').trim();
          const extensions = Array.isArray(args.extensions) ? args.extensions : undefined;
          const query = typeof args.query === 'string' ? args.query : undefined;
          const res = await listFn({ folder, extensions, query });
          if (!res?.success) {
            return {
              summary: `Failed to list files in ${folder}`,
              payload: { ok: false, error: res?.error || 'Failed to list files', folderPath: res?.folderPath },
            };
          }
          return {
            summary: `Found ${res.files.length} file(s) in ${res.folderPath}`,
            payload: { ok: true, folderPath: res.folderPath, files: res.files },
          };
        }

        case 'add_file_to_preset': {
          const filePath = String(args.filePath || '').trim();
          if (!filePath) {
            return { summary: 'Missing file path', payload: { ok: false, error: 'filePath is required' } };
          }
          const resolved = resolveTargetPreset(sceneState.scenes, activeScene, args.presetNameOrId);
          if (!resolved.preset) {
            return {
              summary: resolved.error || 'Preset not found',
              payload: { ok: false, error: resolved.error, askUser: true },
            };
          }
          const targetScene = resolved.preset;

          const fileName = filePath.split(/[/\\]/).pop() || 'Source File';
          const ext = (fileName.split('.').pop() || '').toLowerCase();
          const newId = uuidv4();
          let sourcePayload: any;

          if (ext === 'pdf') {
            sourcePayload = {
              id: newId,
              type: 'pdf',
              name: fileName,
              file: filePath,
              currentPage: 1,
              totalPages: 1,
              scrollOffset: 0,
              visible: true,
              locked: false,
              zIndex: (targetScene.sources.length || 0) + 10,
              opacity: 1,
              zoom: 1.5,
              transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
              crop: { left: 0, right: 0, top: 0, bottom: 0 },
            };
          } else if (ext === 'ppt' || ext === 'pptx') {
            sourcePayload = {
              id: newId,
              type: 'powerpoint',
              name: fileName,
              file: filePath,
              visible: true,
              locked: false,
              zIndex: (targetScene.sources.length || 0) + 10,
              opacity: 1,
              transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
              crop: { left: 10, right: 10, top: 48, bottom: 10 },
            };
          } else if (['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'].includes(ext)) {
            sourcePayload = {
              id: newId,
              type: 'video',
              name: fileName,
              filePath,
              file: filePath,
              visible: true,
              locked: false,
              zIndex: (targetScene.sources.length || 0) + 10,
              opacity: 1,
              transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
              crop: { left: 0, right: 0, top: 0, bottom: 0 },
            };
          } else if (['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg'].includes(ext)) {
            sourcePayload = {
              id: newId,
              type: 'image',
              name: fileName,
              filePath,
              file: filePath,
              visible: true,
              locked: false,
              zIndex: (targetScene.sources.length || 0) + 10,
              opacity: 1,
              transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
              crop: { left: 0, right: 0, top: 0, bottom: 0 },
            };
          } else {
            return {
              summary: `Unsupported file type: .${ext}`,
              payload: { ok: false, error: `Unsupported file extension ".${ext}". Supported: pdf, ppt, pptx, images, videos.` },
            };
          }

          sceneDispatch({
            type: 'ADD_SOURCE',
            payload: { sceneId: targetScene.id, source: sourcePayload },
          });
          undoActions.push(() =>
            sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: targetScene.id, sourceId: newId } })
          );

          const prevActiveId = sceneState.activeSceneId;
          if (args.switchToPreset && targetScene.id !== prevActiveId) {
            sceneDispatch({ type: 'SELECT_SCENE', payload: { id: targetScene.id } });
            if (prevActiveId) {
              undoActions.push(() => sceneDispatch({ type: 'SELECT_SCENE', payload: { id: prevActiveId } }));
            }
          }

          return {
            summary: `Added ${fileName} to ${targetScene.name}`,
            payload: {
              ok: true,
              fileName,
              filePath,
              sourceType: sourcePayload.type,
              presetName: targetScene.name,
              presetId: targetScene.id,
              switchedToPreset: Boolean(args.switchToPreset),
            },
          };
        }

        default:
          return { summary: `Unknown tool: ${name}`, payload: { ok: false } };
      }
    },
    [
      buildStateSnapshot,
      sceneState,
      activeScene,
      sceneDispatch,
      findTargetSource,
      onSelectSource,
      audioState,
      audioDispatch,
      sourceFilters,
      addFilter,
      updateFilter,
      removeFilter,
      setClockEnabled,
      setClockPosition,
      setClockFormat,
      setStopwatchEnabled,
      setStopwatchPosition,
      toggleStopwatch,
      resetStopwatch,
      setTimerEnabled,
      setTimerPosition,
      setTimerDuration,
      toggleTimer,
      resetTimer,
      timeState,
      startRecording,
      stopRecording,
      pauseRecording,
      resumeRecording,
      startStreaming,
      stopStreaming,
      startVirtualCamera,
      stopVirtualCamera,
      cameras,
      renameVirtualCamera,
      isDarkMode,
      setIsDarkMode,
      language,
      setLanguage,
      onOpenSettingsTab,
      onOpenSidebarTab,
      teleprompter,
      setTeleprompter,
      openCreatorSuite,
    ]
  );

  const cancelActiveRequestOnly = useCallback(() => {
    activeTurnTokenRef.current += 1;
    const reqId = activeRequestIdRef.current;
    activeRequestIdRef.current = null;
    streamingMsgIdRef.current = null;
    if (reqId) {
      window.electronAPI?.aiCancelInteraction?.(reqId).catch(() => {});
    } else {
      window.electronAPI?.aiCancelInteraction?.().catch(() => {});
    }
    stopSpeaking();
    setGenerationStatus('idle');
    setIsThinking(false);
  }, [stopSpeaking]);

  const stopExecution = useCallback(() => {
    const streamId = streamingMsgIdRef.current || uuidv4();
    const targetConvId = streamingConvIdRef.current || activeConvIdRef.current;
    cancelActiveRequestOnly();
    updateConvMessages(targetConvId, prev => {
      const exists = prev.some(m => m.id === streamId);
      if (exists) {
        return prev.map(m =>
          m.id === streamId
            ? {
                ...m,
                isStreaming: false,
                text: m.text
                  ? `${m.text}\n\nUser cancelled the execution.`
                  : 'User cancelled the execution.',
              }
            : m
        );
      }
      return [
        ...prev,
        {
          id: streamId,
          role: 'assistant',
          text: 'User cancelled the execution.',
          timestamp: Date.now(),
        },
      ];
    });
  }, [cancelActiveRequestOnly, updateConvMessages]);

  const mightNeedStudioTools = (text?: string, hasAttachments?: boolean): boolean => {
    if (!text || hasAttachments) return true;
    // Non-ASCII (Hindi/Japanese/etc.) could be studio commands, media generation, or live search queries
    if (Array.from(text).some((ch) => ch.charCodeAt(0) > 127)) {
      return /(माइक|रिकॉर्ड|थीम|डार्क|लाइट|कैमरा|सीन|टेलीप्रॉम्प्टर|कैप्शन|भाषा|बंद|शुरू|बदलो|लगाओ|चालू|बनाओ|फोटो|इमेज|वीडियो|चित्र|तस्वीर|गाना|संगीत|आवाज़|आवाज|खोजो|ताज़ा|आज)/i.test(text);
    }
    return /\b(scene|preset|cam|camera|mic|microphone|audio|mute|unmute|volume|music|song|track|beat|bgm|jingle|voiceover|narrat|tts|speech|speak|filter|blur|bright|contrast|saturation|sharpen|crop|zoom|rotate|flip|layer|source|text|lower\s*third|clock|timer|stopwatch|record|recording|stream|streaming|virtual|vcam|webcam|theme|dark|light|language|fps|1080|720|4k|logo|overlay|settings|teleprompter|caption|captions|subtitle|relight|key\s*light|eye\s*contact|auto\s*fram|center\s*stage|portrait|podcast|shorts|chapter|chapters|summary|notes|screen|pdf|ppt|powerpoint|download|downloads|desktop|documents|folder|file|youtube|snapshot|reset|hide|show|open|close|start|stop|pause|resume|turn\s+on|turn\s+off|switch|enable|disable|rename|move|resize|mystudio|studio|generate|create|draw|design|render|paint|sketch|illustrate|animate|make\s+an?\s+(image|photo|picture|video|clip|logo|thumbnail|banner|wallpaper|sticker|song|music|track|voiceover)|image|picture|photo|thumbnail|wallpaper|sticker|banner|video|clip|reel|search|google|latest|today|current|news|weather|price|stock|score|who\s+won|website|2026|2027)\b/i.test(
      text
    );
  };

  const runInteractionTurn = useCallback(
    async (opts: {
      text?: string;
      audioBase64?: string;
      audioMimeType?: string;
      attachments?: AiAttachment[];
      convId?: string;
    }) => {
      const turnToken = ++activeTurnTokenRef.current;
      const targetConvId = opts.convId || activeConvIdRef.current;
      streamingConvIdRef.current = targetConvId;
      turnAttachmentsRef.current = opts.attachments || [];
      turnGeneratedMediaRef.current = [];
      const undoActions: Array<() => void> = [];
      const executedSummaries: string[] = [];

      // Instant local fast-path for pure short greetings & direct Studio shortcuts (typed text stays silent)
      if (opts.text && !opts.audioBase64 && (!opts.attachments || opts.attachments.length === 0)) {
        if (/^(hi|hello|hey|hii+|yo|namaste|good morning|good evening)[!.?]*$/i.test(opts.text.trim())) {
          const greet = 'Hi! Ask me anything or tell me what to adjust in MyStudio.';
          updateConvMessages(targetConvId, prev => [
            ...prev,
            { id: uuidv4(), role: 'assistant', text: greet, timestamp: Date.now() },
          ]);
          return;
        }
        const local = parseLocalCommand(opts.text);
        if (local) {
          const out = await executeToolCall(local.tool, local.args, undoActions);
          executedSummaries.push(out.summary);
          if (undoActions.length > 0) {
            setUndoStack(prev => [...prev, () => undoActions.reverse().forEach(fn => fn())]);
          }
          updateConvMessages(targetConvId, prev => [
            ...prev,
            {
              id: uuidv4(),
              role: 'assistant',
              text: local.reply,
              actions: executedSummaries,
              timestamp: Date.now(),
            },
          ]);
          return;
        }
      }

      setIsThinking(true);
      const streamMsgId = uuidv4();
      streamingMsgIdRef.current = streamMsgId;

      try {
        const hasAttachments = Boolean(opts.attachments && opts.attachments.length > 0);
        const includeTools = Boolean(opts.audioBase64) || mightNeedStudioTools(opts.text, hasAttachments);
        let contextPrompt = opts.text || '';

        if (includeTools) {
          const snap = buildStateSnapshot();
          const compactStudioSummary = JSON.stringify({
            preset: snap.activePresetName,
            presets: snap.presets.map(p => p.name),
            res: `${snap.resolution}@${snap.fps}`,
            selected: snap.selectedSourceId,
            sources: snap.sources.map(s => ({ id: s.id, name: s.name, type: s.type, visible: s.visible })),
            mics: snap.audio.inputs.map(i => ({ name: i.name, muted: i.muted, vol: i.volume })),
            rec: snap.recording.isRecording,
            stream: snap.streaming.isStreaming,
            vcam: snap.virtualCamera.isActive,
            theme: snap.app.theme,
            lang: snap.app.language,
            tp: snap.teleprompter.open,
            aiCam: snap.aiVisual,
          });
          contextPrompt = opts.text
            ? `${opts.text}\n\n[Studio Context: ${compactStudioSummary}]`
            : `[Studio Context: ${compactStudioSummary}]`;
        }

        const reqId = uuidv4();
        activeRequestIdRef.current = reqId;
        const targetConv = chatStoreRef.current.conversations.find(c => c.id === targetConvId);
        let convPrevId = targetConv?.previousInteractionId;

        let usedServerAssist = false;
        let res: any = null;

        if (hasApiKey) {
          res = await window.electronAPI?.aiRunInteraction?.({
            requestId: reqId,
            text: contextPrompt,
            audioBase64: opts.audioBase64,
            audioMimeType: opts.audioMimeType,
            attachments: opts.attachments?.map(a => ({
              kind: a.kind,
              mimeType: a.mimeType,
              data: a.data,
              name: a.name,
              filePath: a.filePath,
            })),
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: includeTools ? STUDIO_AI_TOOLS : [],
            previousInteractionId: convPrevId,
            stream: true,
          });
        }

        if (!res || res.errorCode === 'NO_API_KEY') {
          usedServerAssist = true;
          res = await callServerAiAssist({
            text: contextPrompt,
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: includeTools ? STUDIO_AI_TOOLS : [],
          });
        }

        if (turnToken !== activeTurnTokenRef.current || res?.cancelled) {
          return;
        }

        if (!res?.success) {
          const ownKeyHint = res?.quota?.allow_own_key
            ? ' You can add your own Gemini API key in Help & Diagnostics (stored locally in safeStorage).'
            : '';
          updateConvMessages(targetConvId, prev => [
            ...prev.filter(m => m.id !== streamMsgId),
            {
              id: uuidv4(),
              role: 'assistant',
              text: (res?.error || 'Could not reach AI service.') + ownKeyHint,
              timestamp: Date.now(),
            },
          ]);
          return;
        }

        if (res.interactionId) {
          convPrevId = res.interactionId;
          setConvPreviousInteractionId(targetConvId, res.interactionId);
        }

        // Handle multi-turn tool calls cleanly (up to 5 rounds)
        let rounds = 0;
        while (res?.success && res.functionCalls && res.functionCalls.length > 0 && rounds < 5) {
          if (turnToken !== activeTurnTokenRef.current) return;
          rounds += 1;
          const functionResults: Array<{ callId: string; name: string; result: string; isError?: boolean }> = [];
          for (const fc of res.functionCalls) {
            try {
              const out = await executeToolCall(fc.name, fc.arguments || {}, undoActions);
              executedSummaries.push(out.summary);
              functionResults.push({
                callId: fc.id,
                name: fc.name,
                result: JSON.stringify(out.payload),
              });
            } catch (err: any) {
              functionResults.push({
                callId: fc.id,
                name: fc.name,
                result: err?.message || 'Tool execution error',
                isError: true,
              });
            }
          }

          if (usedServerAssist) {
            break;
          }

          const followUpId = uuidv4();
          activeRequestIdRef.current = followUpId;
          res = await window.electronAPI?.aiRunInteraction?.({
            requestId: followUpId,
            systemInstruction: SYSTEM_INSTRUCTION,
            tools: STUDIO_AI_TOOLS,
            previousInteractionId: res.interactionId || convPrevId,
            functionResults,
            stream: true,
          });
          if (turnToken !== activeTurnTokenRef.current || res?.cancelled) return;
          if (res?.interactionId) {
            convPrevId = res.interactionId;
            setConvPreviousInteractionId(targetConvId, res.interactionId);
          }
        }

        if (undoActions.length > 0) {
          setUndoStack(prev => [...prev, () => undoActions.reverse().forEach(fn => fn())]);
        }

        const generatedAttachments = [...turnGeneratedMediaRef.current];
        const finalReply =
          res?.outputText ||
          (executedSummaries.length > 0 ? `Done: ${executedSummaries.join(', ')}.` : 'Done.');

        updateConvMessages(targetConvId, prev => {
          const hasStreamedBubble = prev.some(m => m.id === streamMsgId);
          if (hasStreamedBubble) {
            return prev.map(m =>
              m.id === streamMsgId
                ? {
                    ...m,
                    text: finalReply,
                    isStreaming: false,
                    ...(generatedAttachments.length > 0 ? { attachments: generatedAttachments } : {}),
                    actions: executedSummaries.length > 0 ? executedSummaries : undefined,
                  }
                : m
            );
          }
          return [
            ...prev,
            {
              id: streamMsgId,
              role: 'assistant',
              text: finalReply,
              ...(generatedAttachments.length > 0 ? { attachments: generatedAttachments } : {}),
              actions: executedSummaries.length > 0 ? executedSummaries : undefined,
              timestamp: Date.now(),
            },
          ];
        });

        // Only speak replies aloud when the user spoke via voice mic (and voice replies are enabled)
        if (opts.audioBase64 && voiceReplyEnabled) {
          void speakText(finalReply);
        }
      } finally {
        if (turnToken === activeTurnTokenRef.current) {
          activeRequestIdRef.current = null;
          streamingMsgIdRef.current = null;
          setGenerationStatus('idle');
          setIsThinking(false);
        }
      }
    },
    [buildStateSnapshot, executeToolCall, setConvPreviousInteractionId, speakText, updateConvMessages, voiceReplyEnabled]
  );

  const sendMessage = useCallback(
    async (text: string, attachments?: AiAttachment[]) => {
      const trimmed = text.trim();
      const hasAtt = Boolean(attachments && attachments.length > 0);
      if ((!trimmed && !hasAtt) || isThinking) return;
      const targetConvId = activeConvIdRef.current;
      const promptText = trimmed || 'Please analyze the attached item.';
      autoTitleConversationIfNeeded(targetConvId, promptText, attachments);
      updateConvMessages(targetConvId, prev => [
        ...prev,
        {
          id: uuidv4(),
          role: 'user',
          text: promptText,
          ...(hasAtt ? { attachments } : {}),
          timestamp: Date.now(),
        },
      ]);
      await runInteractionTurn({ text: promptText, attachments, convId: targetConvId });
    },
    [autoTitleConversationIfNeeded, isThinking, runInteractionTurn, updateConvMessages]
  );

  const editAndResendMessage = useCallback(
    async (messageId: string, newText: string) => {
      const trimmed = newText.trim();
      if (!trimmed) return;
      const targetConvId = activeConvIdRef.current;
      cancelActiveRequestOnly();
      setConvPreviousInteractionId(targetConvId, undefined);
      autoTitleConversationIfNeeded(targetConvId, trimmed);
      updateConvMessages(targetConvId, prev => {
        const idx = prev.findIndex(m => m.id === messageId);
        if (idx === -1) return prev;
        const head = prev.slice(0, idx);
        return [...head, { ...prev[idx], text: trimmed, isVoice: false, timestamp: Date.now() }];
      });
      await runInteractionTurn({ text: trimmed, convId: targetConvId });
    },
    [autoTitleConversationIfNeeded, cancelActiveRequestOnly, runInteractionTurn, setConvPreviousInteractionId, updateConvMessages]
  );

  const cleanupLiveAudioPipeline = useCallback(() => {
    if (waveRafRef.current !== null) {
      cancelAnimationFrame(waveRafRef.current);
      waveRafRef.current = null;
    }
    if (waveTimerRef.current !== null) {
      window.clearInterval(waveTimerRef.current);
      waveTimerRef.current = null;
    }
    try {
      if (liveAudioCtxRef.current && liveAudioCtxRef.current.state !== 'closed') {
        void liveAudioCtxRef.current.close();
      }
    } catch {}
    liveAudioCtxRef.current = null;
    setVoiceLevels(INITIAL_WAVE_LEVELS);
  }, []);

  const stopVoiceCapture = useCallback(() => {
    cleanupLiveAudioPipeline();
    setIsListening(false);
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== 'inactive') {
      // Allow trailing 120ms syllable to flush cleanly into MediaRecorder before stopping
      window.setTimeout(() => {
        try {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        } catch {}
      }, 120);
    }
  }, [cleanupLiveAudioPipeline]);

  const startVoiceCapture = useCallback(
    async (onDictation?: (text: string, isInterim?: boolean) => void) => {
      if (isListening || isThinking || isTranscribing) return;
      setDictationNotice(null);
      setRecordingSeconds(0);

      try {
        // Use native mic sample rate (48kHz) for Opus without forcing 16kHz resampling lag
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        });
        audioStreamRef.current = stream;

        // Track real vocal energy across the recording to prevent transcribing silence
        let analyzerActive = false;
        let speechFrames = 0;
        let maxRms = 0;
        let maxPeak = 0;

        // Start MediaRecorder FIRST before resuming AudioContext so initial syllables are never clipped
        const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';
        const recorder = preferredMime
          ? new MediaRecorder(stream, { mimeType: preferredMime, audioBitsPerSecond: 64000 })
          : new MediaRecorder(stream, { audioBitsPerSecond: 64000 });
        recordedChunksRef.current = [];
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) recordedChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          audioStreamRef.current?.getTracks().forEach(t => t.stop());
          audioStreamRef.current = null;
          const actualMime = recorder.mimeType || preferredMime || 'audio/webm';
          const baseMime = actualMime.split(';')[0] || 'audio/webm';
          const blob = new Blob(recordedChunksRef.current, { type: actualMime });
          recordedChunksRef.current = [];

          // Pure silence or ultra-short tap: write nothing into the input field
          const hadVocalSound = !analyzerActive || speechFrames >= 2 || maxRms >= 0.012 || maxPeak >= 0.035;
          if (blob.size < 150 || !hadVocalSound) {
            return;
          }

          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = '';
          for (let i = 0; i < bytes.length; i++) {
            binary += String.fromCharCode(bytes[i]);
          }
          const base64 = btoa(binary);

          if (onDictation) {
            setDictationNotice(null);
            setIsTranscribing(true);
            try {
              let transcript = '';
              let dictStatus: 'ok' | 'no_speech' | 'unintelligible' | 'error' = 'ok';

              if (window.electronAPI?.aiTranscribeDictation) {
                const res = await window.electronAPI.aiTranscribeDictation(base64, baseMime);
                if (res?.status) {
                  dictStatus = res.status;
                } else if (!res?.success) {
                  dictStatus = 'error';
                }
                if (res?.success && res.text) {
                  transcript = res.text;
                }
              } else if (window.electronAPI?.aiRunInteraction) {
                const fallback = await window.electronAPI.aiRunInteraction({
                  requestId: `dict_${Date.now()}`,
                  audioBase64: base64,
                  audioMimeType: baseMime,
                  text: 'Transcribe clearly spoken words only, or return [[NO_SPEECH]] / [[UNINTELLIGIBLE]].',
                  systemInstruction:
                    'You are a strict multilingual speech-to-text transcriber. If silence/noise only, return [[NO_SPEECH]]. If human voice is unclear/unintelligible, return [[UNINTELLIGIBLE]]. Never hallucinate words.',
                  tools: [],
                  stream: false,
                });
                if (fallback?.success && fallback.outputText) {
                  const raw = fallback.outputText.trim();
                  const low = raw.toLowerCase();
                  if (low.includes('[[no_speech]]')) dictStatus = 'no_speech';
                  else if (low.includes('[[unintelligible]]')) dictStatus = 'unintelligible';
                  else transcript = raw;
                } else if (!fallback?.success) {
                  dictStatus = 'error';
                }
              }

              const cleaned = transcript.replace(/^["'\s]+|["'\s]+$/g, '').trim();
              if (cleaned) {
                onDictation(cleaned, false);
              } else if (dictStatus === 'no_speech') {
                // Silent / no speech detected — write nothing
                setDictationNotice(null);
              } else {
                // Heard sound / speech, but couldn't recognize clear words
                setDictationNotice("Couldn't recognize speech");
                window.setTimeout(() => setDictationNotice(null), 3000);
              }
            } catch {
              setDictationNotice("Couldn't recognize speech");
              window.setTimeout(() => setDictationNotice(null), 3000);
            } finally {
              setIsTranscribing(false);
            }
            return;
          }

          setMessages(prev => [
            ...prev,
            { id: uuidv4(), role: 'user', text: 'Voice command', isVoice: true, timestamp: Date.now() },
          ]);
          await runInteractionTurn({ audioBase64: base64, audioMimeType: baseMime });
        };

        recorder.start(100);
        setIsListening(true);

        const startedAt = Date.now();
        waveTimerRef.current = window.setInterval(() => {
          setRecordingSeconds(Math.floor((Date.now() - startedAt) / 1000));
        }, 250);

        // Real-time AnalyserNode rolling waveform meter driven by actual mic input
        try {
          const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
          if (audioCtx.state === 'suspended') {
            await audioCtx.resume();
          }
          liveAudioCtxRef.current = audioCtx;
          const sourceNode = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.35;

          // Keep audio graph actively pulled without audible mic loopback
          const silentGain = audioCtx.createGain();
          silentGain.gain.value = 0;
          sourceNode.connect(analyser);
          analyser.connect(silentGain);
          silentGain.connect(audioCtx.destination);
          analyzerActive = true;

          const floatData = new Float32Array(analyser.fftSize);
          const freqBins = new Uint8Array(analyser.frequencyBinCount);
          const rollingBars = new Array(16).fill(0.05);
          let smoothedAmp = 0.05;
          let lastSampleTime = 0;

          const updateWave = (now: number) => {
            analyser.getFloatTimeDomainData(floatData);
            analyser.getByteFrequencyData(freqBins);

            let sumSq = 0;
            let peak = 0;
            for (let i = 0; i < floatData.length; i++) {
              const s = floatData[i];
              sumSq += s * s;
              const abs = s < 0 ? -s : s;
              if (abs > peak) peak = abs;
            }
            let freqSum = 0;
            const voiceBins = Math.min(freqBins.length, 16);
            for (let i = 1; i < voiceBins; i++) {
              freqSum += freqBins[i];
            }
            const voiceEnergy = voiceBins > 1 ? freqSum / ((voiceBins - 1) * 255) : 0;

            const rms = Math.sqrt(sumSq / floatData.length);
            if (rms > maxRms) maxRms = rms;
            if (peak > maxPeak) maxPeak = peak;
            if (rms >= 0.011 || peak >= 0.032) {
              speechFrames += 1;
            }

            const rawSignal = Math.max(0, Math.max(rms * 26 + peak * 4.5, voiceEnergy * 1.4) - 0.025);
            const normalized = Math.min(1, Math.max(0.05, Math.pow(rawSignal, 0.65)));
            smoothedAmp = Math.max(normalized, smoothedAmp * 0.72);

            if (now - lastSampleTime >= 52) {
              lastSampleTime = now;
              rollingBars.shift();
              rollingBars.push(smoothedAmp);
              smoothedAmp = 0.05;
              setVoiceLevels([...rollingBars]);
            }
            waveRafRef.current = requestAnimationFrame(updateWave);
          };
          waveRafRef.current = requestAnimationFrame(updateWave);
        } catch {}
      } catch {
        cleanupLiveAudioPipeline();
        setMessages(prev => [
          ...prev,
          {
            id: uuidv4(),
            role: 'assistant',
            text: 'Microphone access is required for voice dictation.',
            timestamp: Date.now(),
          },
        ]);
      }
    },
    [isListening, isThinking, isTranscribing, runInteractionTurn, cleanupLiveAudioPipeline, setMessages]
  );

  const saveApiKey = useCallback(
    async (key: string): Promise<boolean> => {
      const res = await window.electronAPI?.aiSaveKey?.(key);
      await refreshAiStatus();
      return Boolean(res?.success);
    },
    [refreshAiStatus]
  );

  const clearApiKey = useCallback(async () => {
    await window.electronAPI?.aiClearKey?.();
    await refreshAiStatus();
  }, [refreshAiStatus]);

  const clearMessages = useCallback(() => {
    const targetConvId = activeConvIdRef.current;
    cancelActiveRequestOnly();
    setConvPreviousInteractionId(targetConvId, undefined);
    updateConvMessages(targetConvId, () => [
      {
        id: 'welcome',
        role: 'assistant',
        text: WELCOME_MESSAGE_TEXT,
        timestamp: Date.now(),
      },
    ]);
  }, [cancelActiveRequestOnly, setConvPreviousInteractionId, updateConvMessages]);

  const openSettings = useCallback(
    (tab = 'general') => {
      onOpenSettingsTab(tab);
    },
    [onOpenSettingsTab]
  );

  const addAttachmentToScene = useCallback(
    (att: AiAttachment): boolean => {
      if (!activeScene) return false;
      const sourcePath = att.filePath || att.previewUrl;
      if (!sourcePath) return false;
      const srcId = uuidv4();
      sceneDispatch({
        type: 'ADD_SOURCE',
        payload: {
          sceneId: activeScene.id,
          source: {
            id: srcId,
            type: 'image',
            name: att.name || 'Generated Media',
            visible: true,
            locked: false,
            zIndex: (activeScene.sources.length || 0) + 1,
            opacity: 1,
            transform: { x: 0, y: 0, width: 1280, height: 720, rotation: 0 },
            crop: { left: 0, right: 0, top: 0, bottom: 0 },
            filePath: sourcePath,
          },
        },
      });
      onSelectSource(srcId);
      setUndoStack(prev => [
        ...prev,
        () => sceneDispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: srcId } }),
      ]);
      return true;
    },
    [activeScene, sceneDispatch, onSelectSource]
  );

  const addAudioToPlaylist = useCallback(
    (att: AiAttachment): boolean => {
      const targetPath = att.filePath;
      if (!targetPath) return false;
      const norm = targetPath.replace(/\\/g, '/');
      const fileUrl = norm.startsWith('/') ? `file://${encodeURI(norm)}` : `file:///${encodeURI(norm)}`;
      audioDispatch({
        type: 'ADD_PLAYLIST_ITEMS',
        payload: [{ id: uuidv4(), name: att.name || 'Generated Audio', url: fileUrl, filePath: targetPath }],
      });
      return true;
    },
    [audioDispatch]
  );

  // Bidirectional Live Voice Call Refs & Handlers
  const liveCallStreamRef = useRef<MediaStream | null>(null);
  const liveCallCaptureCtxRef = useRef<AudioContext | null>(null);
  const liveCallProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const liveCallPlayCtxRef = useRef<AudioContext | null>(null);
  const liveCallNextPlayRef = useRef<number>(0);
  const liveCallSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const liveCallMutedRef = useRef(false);
  const liveCallUserBufRef = useRef('');
  const liveCallAiBufRef = useRef('');
  const liveCallUnsubRef = useRef<(() => void) | null>(null);
  const sourceErrorsRef = useRef<Record<string, any>>({});

  useEffect(() => {
    const onStatusChanged = (e: Event) => {
      const detail = (e as CustomEvent<Record<string, any>>).detail;
      if (detail && typeof detail === 'object') {
        sourceErrorsRef.current = detail;
      }
    };
    window.addEventListener('mystudio-source-status-changed', onStatusChanged);
    return () => window.removeEventListener('mystudio-source-status-changed', onStatusChanged);
  }, []);

  const flushLivePlaybackQueue = useCallback(() => {
    liveCallSourcesRef.current.forEach((src) => {
      try {
        src.stop();
      } catch {}
    });
    liveCallSourcesRef.current.clear();
    if (liveCallPlayCtxRef.current) {
      liveCallNextPlayRef.current = liveCallPlayCtxRef.current.currentTime;
    }
  }, []);

  const stopLiveCall = useCallback(() => {
    liveCallUnsubRef.current?.();
    liveCallUnsubRef.current = null;
    try {
      liveCallProcessorRef.current?.disconnect();
    } catch {}
    liveCallProcessorRef.current = null;
    try {
      if (liveCallCaptureCtxRef.current && liveCallCaptureCtxRef.current.state !== 'closed') {
        void liveCallCaptureCtxRef.current.close();
      }
    } catch {}
    liveCallCaptureCtxRef.current = null;
    liveCallStreamRef.current?.getTracks().forEach((t) => t.stop());
    liveCallStreamRef.current = null;
    flushLivePlaybackQueue();
    try {
      if (liveCallPlayCtxRef.current && liveCallPlayCtxRef.current.state !== 'closed') {
        void liveCallPlayCtxRef.current.close();
      }
    } catch {}
    liveCallPlayCtxRef.current = null;
    void window.electronAPI?.aiLiveCallStop?.();
    liveCallMutedRef.current = false;
    setIsLiveCallMuted(false);
    setIsLiveCallConnecting(false);
    setIsLiveCallActive(false);
  }, [flushLivePlaybackQueue]);

  useEffect(() => {
    return () => {
      stopLiveCall();
    };
  }, [stopLiveCall]);

  const toggleLiveCallMute = useCallback(() => {
    setIsLiveCallMuted((prev) => {
      const next = !prev;
      liveCallMutedRef.current = next;
      return next;
    });
  }, []);

  const startLiveCall = useCallback(async () => {
    if (isLiveCallActive || isLiveCallConnecting) return;
    if (!window.electronAPI?.aiLiveCallStart || !window.electronAPI?.onAiLiveCallEvent) {
      setLiveCallError('Live voice call requires running in Electron.');
      return;
    }

    setLiveCallError(null);
    setLiveCallUserText('');
    setLiveCallAiText('');
    liveCallUserBufRef.current = '';
    liveCallAiBufRef.current = '';
    setIsLiveCallConnecting(true);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      liveCallStreamRef.current = stream;

      const playCtx = new (window.AudioContext || (window as any).webkitAudioContext)({
        sampleRate: 24000,
      });
      if (playCtx.state === 'suspended') {
        await playCtx.resume();
      }
      liveCallPlayCtxRef.current = playCtx;
      liveCallNextPlayRef.current = playCtx.currentTime;

      const unsub = window.electronAPI.onAiLiveCallEvent((ev) => {
        if (ev.type === 'audio' && ev.data && liveCallPlayCtxRef.current) {
          const ctx = liveCallPlayCtxRef.current;
          const bin = atob(ev.data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const pcm = new Int16Array(bytes.buffer);
          const floatBuf = new Float32Array(pcm.length);
          for (let i = 0; i < pcm.length; i++) floatBuf[i] = pcm[i] / 32768;

          const audioBuf = ctx.createBuffer(1, floatBuf.length, 24000);
          audioBuf.copyToChannel(floatBuf, 0);
          const src = ctx.createBufferSource();
          src.buffer = audioBuf;
          src.connect(ctx.destination);

          const startAt = Math.max(ctx.currentTime + 0.02, liveCallNextPlayRef.current);
          src.start(startAt);
          liveCallNextPlayRef.current = startAt + audioBuf.duration;
          liveCallSourcesRef.current.add(src);
          src.onended = () => {
            liveCallSourcesRef.current.delete(src);
          };
        } else if (ev.type === 'input-transcript' && ev.text) {
          liveCallUserBufRef.current = `${liveCallUserBufRef.current} ${ev.text}`.trim();
          setLiveCallUserText(liveCallUserBufRef.current);
        } else if (ev.type === 'output-transcript' && ev.text) {
          liveCallAiBufRef.current = `${liveCallAiBufRef.current} ${ev.text}`.trim();
          setLiveCallAiText(liveCallAiBufRef.current);
        } else if (ev.type === 'interrupted') {
          flushLivePlaybackQueue();
        } else if (ev.type === 'turn-complete') {
          const userSpoken = liveCallUserBufRef.current.trim();
          const aiSpoken = liveCallAiBufRef.current.trim();
          const convId = activeConvIdRef.current;
          if (userSpoken || aiSpoken) {
            updateConvMessages(convId, (prev) => {
              const additions: AiChatMessage[] = [];
              if (userSpoken) {
                additions.push({
                  id: uuidv4(),
                  role: 'user',
                  text: userSpoken,
                  isVoice: true,
                  timestamp: Date.now(),
                });
              }
              if (aiSpoken) {
                additions.push({
                  id: uuidv4(),
                  role: 'assistant',
                  text: aiSpoken,
                  timestamp: Date.now(),
                });
              }
              return [...prev, ...additions];
            });
            liveCallUserBufRef.current = '';
            liveCallAiBufRef.current = '';
          }
        } else if ((ev as any).type === 'tool-call' && Array.isArray((ev as any).functionCalls)) {
          const calls = (ev as any).functionCalls as Array<{ id?: string; name: string; args?: Record<string, any>; arguments?: Record<string, any> }>;
          (async () => {
            const undoBatch: Array<() => void> = [];
            const functionResponses: Array<{ id?: string; name: string; response: Record<string, any> }> = [];
            for (const fc of calls) {
              try {
                const out = await executeToolCall(fc.name, fc.args || fc.arguments || {}, undoBatch);
                functionResponses.push({
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fc.name,
                  response: out.payload || { ok: true, summary: out.summary },
                });
              } catch (err: any) {
                functionResponses.push({
                  ...(fc.id ? { id: fc.id } : {}),
                  name: fc.name,
                  response: { ok: false, error: err?.message || String(err) },
                });
              }
            }
            if (undoBatch.length > 0) {
              setUndoStack((prev) => [...prev, () => undoBatch.forEach((fn) => { try { fn(); } catch {} })]);
            }
            await (window.electronAPI as any)?.aiLiveCallToolResponse?.(functionResponses);
          })();
        } else if (ev.type === 'error') {
          setLiveCallError(ev.error || 'Live call error');
          stopLiveCall();
        } else if (ev.type === 'closed') {
          stopLiveCall();
        }
      });
      liveCallUnsubRef.current = unsub;

      const started = await window.electronAPI.aiLiveCallStart({
        serverUrl: getDesktopServerBaseUrl(),
        authToken: getDesktopAuthToken() || '',
        systemInstruction: 'You are MyStudio AI on a live voice call. Respond naturally and concisely in the user\'s language. You MUST use the provided Studio tools to read state or execute actions. Never say "done" if a tool returns ok:false. Never fall back to another preset if the requested preset does not exist. Always ask for confirmation before Go Live, stopping recording/stream, or deleting anything.',
        tools: STUDIO_AI_TOOLS,
      } as any);
      if (!started?.success) {
        setLiveCallError(started?.error || 'Could not start live voice call.');
        stopLiveCall();
        return;
      }

      const capCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
      if (capCtx.state === 'suspended') {
        await capCtx.resume();
      }
      liveCallCaptureCtxRef.current = capCtx;
      const source = capCtx.createMediaStreamSource(stream);
      const processor = capCtx.createScriptProcessor(4096, 1, 1);
      liveCallProcessorRef.current = processor;

      const silentGain = capCtx.createGain();
      silentGain.gain.value = 0;

      processor.onaudioprocess = (audioEv) => {
        if (liveCallMutedRef.current) return;
        const inputData = audioEv.inputBuffer.getChannelData(0);
        const ratio = capCtx.sampleRate / 16000;
        const outLen = Math.max(1, Math.floor(inputData.length / ratio));
        const pcm16 = new Int16Array(outLen);
        for (let i = 0; i < outLen; i++) {
          const srcIdx = Math.min(inputData.length - 1, Math.floor(i * ratio));
          const s = Math.max(-1, Math.min(1, inputData[srcIdx]));
          pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
        }
        const bytes = new Uint8Array(pcm16.buffer);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        window.electronAPI?.aiLiveCallChunk?.(btoa(bin));
      };

      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(capCtx.destination);

      setIsLiveCallConnecting(false);
      setIsLiveCallActive(true);
    } catch (err: any) {
      setLiveCallError(err?.message || 'Microphone access failed for live voice call.');
      stopLiveCall();
    }
  }, [flushLivePlaybackQueue, isLiveCallActive, isLiveCallConnecting, stopLiveCall, updateConvMessages]);

  const undoLastAiAction = useCallback(() => {
    setUndoStack(prev => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      try { last(); } catch {}
      return prev.slice(0, -1);
    });
  }, []);

  return (
    <AiCopilotContext.Provider
      value={{
        isOpen,
        setIsOpen,
        conversations: chatStore.conversations,
        activeConversationId: activeConversation.id,
        activeConversation,
        messages,
        draftText,
        draftAttachments,
        setDraftText,
        setDraftAttachments,
        createNewConversation,
        selectConversation,
        renameConversation,
        togglePinConversation,
        toggleUnreadConversation,
        toggleArchiveConversation,
        forkConversation,
        deleteConversation,
        openSettings,
        addAttachmentToScene,
        addAudioToPlaylist,
        isLiveCallActive,
        isLiveCallConnecting,
        isLiveCallMuted,
        liveCallUserText,
        liveCallAiText,
        liveCallError,
        startLiveCall,
        stopLiveCall,
        toggleLiveCallMute,
        isThinking,
        generationStatus,
        isListening,
        isTranscribing,
        voiceLevels,
        recordingSeconds,
        dictationNotice,
        voiceReplyEnabled,
        setVoiceReplyEnabled,
        hasApiKey,
        apiKeySource,
        canUndo: undoStack.length > 0,
        teleprompter,
        setTeleprompter,
        aiVisual,
        updateAiVisual,
        applySmartPreset,
        openCreatorSuite,
        sendMessage,
        editAndResendMessage,
        stopExecution,
        startVoiceCapture,
        stopVoiceCapture,
        saveApiKey,
        clearApiKey,
        clearMessages,
        undoLastAiAction,
      }}
    >
      {children}
      <TeleprompterOverlay state={teleprompter} onChange={setTeleprompter} />
      <AiCreatorSuiteModal
        isOpen={creatorSuiteOpen}
        onClose={() => {
          setCreatorSuiteOpen(false);
          setAutoAnalyzeLatest(false);
        }}
        initialTab={creatorSuiteTab}
        autoAnalyzeLatest={autoAnalyzeLatest}
      />
    </AiCopilotContext.Provider>
  );
};
