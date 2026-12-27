import { v4 as uuidv4 } from 'uuid';
import type { AiAttachment, AiChatMessage, AiConversation } from './useAiCopilot';

export const CHAT_STORE_LOCAL_KEY = 'mystudio_ai_chat_store_v1';

export const WELCOME_MESSAGE_TEXT =
  'Hi! Ask me any question or tell me what to adjust in MyStudio (scenes, Smart Cam, captions, teleprompter, or recording).';

export interface AiChatStore {
  activeConversationId: string;
  conversations: AiConversation[];
}

export function createEmptyConversation(): AiConversation {
  const now = Date.now();
  return {
    id: uuidv4(),
    title: 'New Conversation',
    autoTitled: false,
    manuallyRenamed: false,
    messages: [
      {
        id: 'welcome',
        role: 'assistant',
        text: WELCOME_MESSAGE_TEXT,
        timestamp: now,
      },
    ],
    draftText: '',
    draftAttachments: [],
    pinned: false,
    unread: false,
    archived: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function deriveAutoTitle(text?: string, attachments?: AiAttachment[]): string {
  const cleaned = (text || '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned && cleaned !== 'Please analyze the attached item.') {
    const stripped = cleaned
      .replace(/^(please|can you please|could you please|hey mystudio|hi|hello)\s+/i, '')
      .trim();
    const source = stripped || cleaned;
    if (source.length <= 44) {
      return source.charAt(0).toUpperCase() + source.slice(1);
    }
    const sliced = source.slice(0, 44);
    const lastSpace = sliced.lastIndexOf(' ');
    const compact = (lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced).trim();
    return compact.charAt(0).toUpperCase() + compact.slice(1);
  }

  if (attachments && attachments.length > 0) {
    const firstName = attachments[0].name.replace(/\.[^/.]+$/, '').slice(0, 32);
    return `Analyze ${firstName || 'attachment'}`;
  }

  return 'Voice Conversation';
}

export function normalizeLoadedStore(raw: any): AiChatStore | null {
  if (!raw || !Array.isArray(raw.conversations) || raw.conversations.length === 0) {
    return null;
  }

  const normalizedConvs: AiConversation[] = raw.conversations
    .filter((c: any) => c && typeof c.id === 'string')
    .map((c: any) => {
      const msgs: AiChatMessage[] = Array.isArray(c.messages) && c.messages.length > 0
        ? c.messages.map((m: any) => ({
            ...m,
            isStreaming: false,
          }))
        : [
            {
              id: 'welcome',
              role: 'assistant' as const,
              text: WELCOME_MESSAGE_TEXT,
              timestamp: c.createdAt || Date.now(),
            },
          ];
      return {
        id: c.id,
        title: typeof c.title === 'string' && c.title.trim() ? c.title : 'New Conversation',
        autoTitled: Boolean(c.autoTitled),
        manuallyRenamed: Boolean(c.manuallyRenamed),
        messages: msgs,
        draftText: typeof c.draftText === 'string' ? c.draftText : '',
        draftAttachments: Array.isArray(c.draftAttachments) ? c.draftAttachments : [],
        previousInteractionId: typeof c.previousInteractionId === 'string' ? c.previousInteractionId : undefined,
        pinned: Boolean(c.pinned),
        unread: Boolean(c.unread),
        archived: Boolean(c.archived),
        createdAt: typeof c.createdAt === 'number' ? c.createdAt : Date.now(),
        updatedAt: typeof c.updatedAt === 'number' ? c.updatedAt : Date.now(),
      };
    });

  if (normalizedConvs.length === 0) return null;

  const activeExists = normalizedConvs.some((c) => c.id === raw.activeConversationId);
  return {
    activeConversationId: activeExists ? raw.activeConversationId : normalizedConvs[0].id,
    conversations: normalizedConvs,
  };
}

export function loadLocalChatStore(): AiChatStore {
  try {
    const raw = localStorage.getItem(CHAT_STORE_LOCAL_KEY);
    if (raw) {
      const parsed = normalizeLoadedStore(JSON.parse(raw));
      if (parsed) return parsed;
    }
  } catch {}
  const fresh = createEmptyConversation();
  return {
    activeConversationId: fresh.id,
    conversations: [fresh],
  };
}

export function sanitizeStoreForPersistence(store: AiChatStore, compact = false): AiChatStore {
  return {
    activeConversationId: store.activeConversationId,
    conversations: store.conversations.map((conv) => ({
      ...conv,
      messages: conv.messages.map((m) => ({
        ...m,
        isStreaming: false,
        attachments: compact
          ? m.attachments?.map((a) => ({
              ...a,
              data: a.data && a.data.length > 60_000 ? '' : a.data,
              previewUrl: a.previewUrl && a.previewUrl.length > 120_000 ? undefined : a.previewUrl,
            }))
          : m.attachments,
      })),
      draftAttachments: compact
        ? conv.draftAttachments.map((a) => ({
            ...a,
            data: a.data && a.data.length > 180_000 ? '' : a.data,
            previewUrl: a.previewUrl && a.previewUrl.length > 220_000 ? undefined : a.previewUrl,
          }))
        : conv.draftAttachments,
    })),
  };
}

export function saveLocalChatStore(store: AiChatStore): void {
  try {
    const serialized = JSON.stringify(sanitizeStoreForPersistence(store, false));
    if (serialized.length < 3_500_000) {
      localStorage.setItem(CHAT_STORE_LOCAL_KEY, serialized);
      return;
    }
  } catch {}
  try {
    const compact = JSON.stringify(sanitizeStoreForPersistence(store, true));
    localStorage.setItem(CHAT_STORE_LOCAL_KEY, compact);
  } catch {}
}

export function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return 'now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d`;
  const diffMo = Math.floor(diffDay / 30);
  if (diffMo < 12) return `${diffMo}mo`;
  return `${Math.floor(diffMo / 12)}y`;
}
