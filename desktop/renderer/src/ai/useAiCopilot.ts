import { createContext, useContext } from 'react';
import type { TeleprompterState } from './TeleprompterOverlay';
import type { CreatorSuiteTab } from './AiCreatorSuiteModal';
import type { AiSmartPreset, AiVisualSettings } from './aiVisualState';

export interface AiAttachment {
  id: string;
  name: string;
  kind: 'image' | 'document' | 'text' | 'video' | 'audio';
  mimeType: string;
  data: string;
  previewUrl?: string;
  filePath?: string;
  duration?: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  isVoice?: boolean;
  isStreaming?: boolean;
  attachments?: AiAttachment[];
  actions?: string[];
  timestamp: number;
}

export interface AiConversation {
  id: string;
  title: string;
  autoTitled?: boolean;
  manuallyRenamed?: boolean;
  messages: AiChatMessage[];
  draftText: string;
  draftAttachments: AiAttachment[];
  previousInteractionId?: string;
  pinned?: boolean;
  unread?: boolean;
  archived?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface AiCopilotContextValue {
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  conversations: AiConversation[];
  activeConversationId: string;
  activeConversation: AiConversation;
  messages: AiChatMessage[];
  draftText: string;
  draftAttachments: AiAttachment[];
  setDraftText: (next: string | ((prev: string) => string)) => void;
  setDraftAttachments: (next: AiAttachment[] | ((prev: AiAttachment[]) => AiAttachment[])) => void;
  createNewConversation: () => void;
  selectConversation: (id: string) => void;
  renameConversation: (id: string, newTitle: string) => void;
  togglePinConversation: (id: string) => void;
  toggleUnreadConversation: (id: string) => void;
  toggleArchiveConversation: (id: string) => void;
  forkConversation: (id?: string) => void;
  deleteConversation: (id: string) => void;
  openSettings: (tab?: string) => void;
  addAttachmentToScene: (att: AiAttachment) => boolean;
  addAudioToPlaylist: (att: AiAttachment) => boolean;
  isLiveCallActive: boolean;
  isLiveCallConnecting: boolean;
  isLiveCallMuted: boolean;
  liveCallUserText: string;
  liveCallAiText: string;
  liveCallError: string | null;
  startLiveCall: () => Promise<void>;
  stopLiveCall: () => void;
  toggleLiveCallMute: () => void;
  isThinking: boolean;
  generationStatus: 'idle' | 'image' | 'video';
  isListening: boolean;
  isTranscribing: boolean;
  voiceLevels: number[];
  recordingSeconds: number;
  dictationNotice: string | null;
  voiceReplyEnabled: boolean;
  setVoiceReplyEnabled: (val: boolean) => void;
  hasApiKey: boolean;
  apiKeySource: 'env' | 'saved' | 'none';
  canUndo: boolean;
  teleprompter: TeleprompterState;
  setTeleprompter: (patch: Partial<TeleprompterState>) => void;
  aiVisual: AiVisualSettings;
  updateAiVisual: (patch: Partial<AiVisualSettings>) => void;
  applySmartPreset: (preset: AiSmartPreset) => void;
  openCreatorSuite: (tab?: CreatorSuiteTab, autoAnalyze?: boolean) => void;
  sendMessage: (text: string, attachments?: AiAttachment[]) => Promise<void>;
  editAndResendMessage: (messageId: string, newText: string) => Promise<void>;
  stopExecution: () => void;
  startVoiceCapture: (onDictation?: (text: string, isInterim?: boolean) => void) => Promise<void>;
  stopVoiceCapture: () => void;
  saveApiKey: (key: string) => Promise<boolean>;
  clearApiKey: () => Promise<void>;
  clearMessages: () => void;
  undoLastAiAction: () => void;
}

export const AiCopilotContext = createContext<AiCopilotContextValue | null>(null);

export function useAiCopilot(): AiCopilotContextValue {
  const ctx = useContext(AiCopilotContext);
  if (!ctx) throw new Error('useAiCopilot must be used within AiCopilotProvider');
  return ctx;
}
