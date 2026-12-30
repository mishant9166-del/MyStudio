import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Mic,
  Square,
  X,
  RotateCcw,
  Check,
  Film,
  FileText,
  Copy,
  Pencil,
  Plus,
  ArrowRight,
  Paperclip,
  Download,
  Minus,
  Play,
  List,
  MoreVertical,
  Pin,
  Archive,
  GitFork,
  Trash2,
  Settings,
  Search,
  ChevronRight,
  PhoneCall,
  PhoneOff,
  MicOff,
  Volume2,
  ArrowLeft,
  Image as ImageIcon,
  ArrowUp,
  ArrowDown,
  LifeBuoy,
} from 'lucide-react';
import { v4 as uuidv4 } from 'uuid';
import { useAiCopilot, type AiAttachment } from './useAiCopilot';
import { AiHelpDiagnosticsPanel } from './AiHelpDiagnosticsPanel';
import { FormattedMessage } from './FormattedMessage';
import { formatRelativeTime } from './chatHistoryStore';

const getSmartFollowUpSuggestions = (
  userText: string,
  aiText: string,
  hasAttachments: boolean
): Array<{ label: string; prompt: string }> => {
  const u = userText.trim();
  const a = aiText.trim();

  // No suggestions for greetings, small talk, or short acknowledgements
  if (
    /^(hi|hello|hey|yo|hola|namaste|good morning|good afternoon|good evening|how are you|who are you|what is your name|what's your name|thanks|thank you|thx|ok|okay|cool|nice|great|sure|bye|goodbye)[!.,?\s]*$/i.test(
      u
    )
  ) {
    return [];
  }

  // Code responses
  if (a.includes('```')) {
    const isWebUi = /```(?:html|htm|css|jsx|tsx)|<!doctype|<html/i.test(a);
    if (isWebUi) {
      return [
        { label: 'Explain this', prompt: 'Explain how this code works step by step' },
        { label: 'Make responsive', prompt: 'Make this responsive for mobile and desktop' },
        { label: 'Add interactivity', prompt: 'Add interactive JavaScript features to this' },
        { label: 'Add dark mode', prompt: 'Add a dark mode toggle to this' },
      ];
    }
    return [
      { label: 'Explain this code', prompt: 'Explain how this code works step by step' },
      { label: 'Optimize it', prompt: 'Optimize this code and improve edge-case handling' },
    ];
  }

  // Generated media responses
  if (hasAttachments) {
    return [
      { label: 'Try another style', prompt: 'Generate another variation in a different style' },
      { label: 'Refine lighting', prompt: 'Refine this with more cinematic lighting and detail' },
    ];
  }

  // Skip short conversational replies that don't need follow-ups
  if (a.length < 90) {
    return [];
  }

  // Studio-specific contextual suggestions
  const lower = `${u} ${a}`.toLowerCase();
  if (/\b(mic|microphone|audio|volume|sound)\b/.test(lower)) {
    return [
      { label: 'Check audio settings', prompt: 'Help me configure my microphone and audio settings' },
      { label: 'Noise suppression', prompt: 'How can I reduce background noise in MyStudio?' },
    ];
  }
  if (/\b(scene|overlay|camera|smart cam|blur|background)\b/.test(lower)) {
    return [
      { label: 'Adjust Smart Cam', prompt: 'Help me tune Smart Cam framing and background' },
      { label: 'Switch scene', prompt: 'Show my scenes and help me switch' },
    ];
  }

  // Longer explanatory answers
  if (a.length > 220) {
    return [
      { label: 'Summarize briefly', prompt: 'Summarize that in a few short bullet points' },
      { label: 'Give an example', prompt: 'Give me a practical example of this' },
    ];
  }

  return [];
};

const AnimatedAssistantMessage: React.FC<{
  text: string;
  isStreaming?: boolean;
  animate: boolean;
}> = ({ text, isStreaming, animate }) => {
  const [revealedLen, setRevealedLen] = useState<number>(() =>
    animate ? 0 : text.length
  );

  useEffect(() => {
    if (!animate && !isStreaming) {
      setRevealedLen(text.length);
      return;
    }
    if (revealedLen >= text.length) return;

    const timer = window.setInterval(() => {
      setRevealedLen((prev) => {
        if (prev >= text.length) return prev;
        const remaining = text.slice(prev);
        const words = remaining.match(/\S+\s*/g);
        if (!words || words.length <= 1) return text.length;
        const stepWords = Math.max(1, Math.min(4, Math.ceil(words.length / 12)));
        let advance = 0;
        for (let i = 0; i < stepWords && i < words.length; i++) {
          advance += words[i].length;
        }
        return Math.min(text.length, prev + Math.max(1, advance));
      });
    }, 18);

    return () => window.clearInterval(timer);
  }, [text, animate, isStreaming, revealedLen]);

  const isRevealing = revealedLen < text.length;
  const visibleText = isRevealing ? text.slice(0, revealedLen) : text;

  return (
    <FormattedMessage
      text={visibleText}
      isUser={false}
      isStreaming={Boolean(isStreaming || isRevealing)}
    />
  );
};

export const AiCopilotDrawer: React.FC = () => {
  const {
    isOpen,
    conversations,
    activeConversationId,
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
    canUndo,
    sendMessage,
    editAndResendMessage,
    stopExecution,
    startVoiceCapture,
    stopVoiceCapture,
    undoLastAiAction,
  } = useAiCopilot();

  const input = draftText;
  const setInput = setDraftText;
  const attachments = draftAttachments;
  const setAttachments = setDraftAttachments;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpMode, setHelpMode] = useState(false);
  const [historySearch, setHistorySearch] = useState('');
  const [showArchivedHistory, setShowArchivedHistory] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [copySubmenuOpen, setCopySubmenuOpen] = useState(false);
  const [isRenamingHeader, setIsRenamingHeader] = useState(false);
  const [renameHeaderDraft, setRenameHeaderDraft] = useState('');
  const [renamingHistoryId, setRenamingHistoryId] = useState<string | null>(null);
  const [renameHistoryDraft, setRenameHistoryDraft] = useState('');
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [savedMsgId, setSavedMsgId] = useState<string | null>(null);
  const [addedSceneAttId, setAddedSceneAttId] = useState<string | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const headerMenuRef = useRef<HTMLDivElement>(null);
  const renameHeaderInputRef = useRef<HTMLInputElement>(null);
  const [previewImage, setPreviewImage] = useState<{
    src: string;
    name: string;
    kind?: 'image' | 'video';
    mimeType?: string;
    data?: string;
    filePath?: string;
    duration?: string;
  } | null>(null);
  const [previewZoom, setPreviewZoom] = useState(1);
  const [previewPan, setPreviewPan] = useState({ x: 0, y: 0 });
  const [previewCopied, setPreviewCopied] = useState(false);
  const [previewDownloaded, setPreviewDownloaded] = useState(false);
  const panDragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const drawerRootRef = useRef<HTMLDivElement>(null);
  const didPanRef = useRef(false);
  const listEndRef = useRef<HTMLDivElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const [scrollNav, setScrollNav] = useState({ canUp: false, canDown: false });
  const prevOpenForScrollRef = useRef(isOpen);
  const prevConvForScrollRef = useRef(activeConversationId);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const inputBeforeDictationRef = useRef<string>('');

  useEffect(() => {
    if (!previewImage) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setPreviewImage(null);
    };
    const onOutsidePointerDown = (ev: PointerEvent) => {
      const targetEl = ev.target as HTMLElement | null;
      if (targetEl?.closest?.('[data-ai-sidebar-resize="true"]')) return;
      if (drawerRootRef.current && !drawerRootRef.current.contains(targetEl)) {
        setPreviewImage(null);
      }
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onOutsidePointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onOutsidePointerDown, true);
    };
  }, [previewImage]);

  useEffect(() => {
    if (!headerMenuOpen && !rowMenuId) return;
    const onPointerDown = (ev: PointerEvent) => {
      const target = ev.target as Node | null;
      if (headerMenuOpen && headerMenuRef.current && !headerMenuRef.current.contains(target)) {
        setHeaderMenuOpen(false);
        setCopySubmenuOpen(false);
      }
      if (rowMenuId && !(target as HTMLElement | null)?.closest?.('[data-history-row-menu="true"]')) {
        setRowMenuId(null);
      }
    };
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setHeaderMenuOpen(false);
        setCopySubmenuOpen(false);
        setRowMenuId(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [headerMenuOpen, rowMenuId]);

  const visibleMessages = messages.filter((m) => m.id !== 'welcome');
  const isNewConversation = visibleMessages.length === 0 && !isThinking;

  const lastAnimatedConvRef = useRef<string | null>(null);
  const preExistingMsgIdsRef = useRef<Set<string>>(new Set());
  if (lastAnimatedConvRef.current !== activeConversationId) {
    lastAnimatedConvRef.current = activeConversationId;
    preExistingMsgIdsRef.current = new Set(messages.map((m) => m.id));
  }

  let userFirstName = '';
  try {
    const rawUser = localStorage.getItem('mystudio_user');
    if (rawUser) {
      const parsedUser = JSON.parse(rawUser);
      if (typeof parsedUser?.name === 'string' && parsedUser.name.trim()) {
        userFirstName = parsedUser.name.trim().split(/\s+/)[0];
      }
    }
  } catch {
    userFirstName = '';
  }

  const startHeaderRename = () => {
    setHeaderMenuOpen(false);
    setCopySubmenuOpen(false);
    setRenameHeaderDraft(activeConversation.title);
    setIsRenamingHeader(true);
    window.setTimeout(() => {
      renameHeaderInputRef.current?.focus();
      renameHeaderInputRef.current?.select();
    }, 20);
  };

  const commitHeaderRename = () => {
    if (renameHeaderDraft.trim()) {
      renameConversation(activeConversationId, renameHeaderDraft.trim());
    }
    setIsRenamingHeader(false);
  };

  const handleCopyConversationText = (mode: 'last' | 'full') => {
    const msgs = activeConversation.messages.filter((m) => m.id !== 'welcome');
    let textToCopy = '';
    if (mode === 'last') {
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant');
      textToCopy = lastAssistant?.text || activeConversation.messages[activeConversation.messages.length - 1]?.text || '';
    } else {
      textToCopy = activeConversation.messages
        .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`)
        .join('\n\n');
    }
    if (textToCopy) {
      navigator.clipboard.writeText(textToCopy).catch(() => {});
    }
    setHeaderMenuOpen(false);
    setCopySubmenuOpen(false);
  };

  const openImagePreview = (
    src: string,
    name: string,
    meta?: {
      kind?: 'image' | 'video';
      mimeType?: string;
      data?: string;
      filePath?: string;
      duration?: string;
    }
  ) => {
    setPreviewZoom(1);
    setPreviewPan({ x: 0, y: 0 });
    setPreviewCopied(false);
    setPreviewDownloaded(false);
    setPreviewImage({
      src,
      name,
      kind: meta?.kind || 'image',
      mimeType: meta?.mimeType,
      data: meta?.data,
      filePath: meta?.filePath,
      duration: meta?.duration,
    });
  };

  const setBoundedPreviewZoom = (nextZoom: number) => {
    const clamped = Math.max(0.5, Math.min(3, Number(nextZoom.toFixed(2))));
    setPreviewZoom(clamped);
    if (clamped <= 1) {
      setPreviewPan({ x: 0, y: 0 });
    }
  };

  const srcToPngDataUrl = async (src: string): Promise<string | null> => {
    try {
      const img = new Image();
      if (src.startsWith('http://') || src.startsWith('https://')) {
        img.crossOrigin = 'anonymous';
      }
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = src;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width || 1;
      canvas.height = img.naturalHeight || img.height || 1;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0);
      return canvas.toDataURL('image/png');
    } catch {
      return src.startsWith('data:image/') ? src : null;
    }
  };

  const dataUrlToBlob = (dataUrl: string): Blob | null => {
    const match = /^data:([^;]+);base64,(.+)$/s.exec(dataUrl);
    if (!match) return null;
    const byteString = atob(match[2]);
    const bytes = new Uint8Array(byteString.length);
    for (let i = 0; i < byteString.length; i++) {
      bytes[i] = byteString.charCodeAt(i);
    }
    return new Blob([bytes], { type: match[1] || 'image/png' });
  };

  const handleCopyPreviewImage = async () => {
    if (!previewImage) return;
    try {
      let copied = false;

      if (previewImage.kind === 'video') {
        if (previewImage.filePath && window.electronAPI?.aiCopyFile) {
          const res = await window.electronAPI.aiCopyFile(previewImage.filePath);
          if (res?.success) copied = true;
        }
        if (!copied && previewImage.src) {
          const pngDataUrl = await srcToPngDataUrl(previewImage.src);
          if (pngDataUrl && window.electronAPI?.aiCopyImage) {
            const res = await window.electronAPI.aiCopyImage(pngDataUrl);
            if (res?.success) copied = true;
          }
        }
        if (!copied && previewImage.filePath && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(previewImage.filePath);
          copied = true;
        }
      } else {
        const pngDataUrl =
          (await srcToPngDataUrl(previewImage.src)) ||
          (previewImage.data
            ? `data:${previewImage.mimeType || 'image/png'};base64,${previewImage.data}`
            : null);
        if (!pngDataUrl) return;

        if (window.electronAPI?.aiCopyImage) {
          const res = await window.electronAPI.aiCopyImage(pngDataUrl);
          if (res?.success) copied = true;
        }
        if (!copied && typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
          const blob = dataUrlToBlob(pngDataUrl);
          if (blob) {
            await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
            copied = true;
          }
        }
      }

      if (copied) {
        setPreviewCopied(true);
        window.setTimeout(() => setPreviewCopied(false), 1400);
      }
    } catch (err) {
      console.error('[MyStudio AI] Copy failed:', err);
    }
  };

  const handleDownloadPreviewImage = async () => {
    if (!previewImage) return;
    try {
      if (previewImage.kind === 'video') {
        if (window.electronAPI?.aiDownloadVideo) {
          const res = await window.electronAPI.aiDownloadVideo({
            filePath: previewImage.filePath,
            dataBase64: previewImage.data,
            suggestedName: previewImage.name || 'mystudio-video.mp4',
            mimeType: previewImage.mimeType,
          });
          if (res?.canceled) return;
          if (res?.success) {
            setPreviewDownloaded(true);
            window.setTimeout(() => setPreviewDownloaded(false), 1500);
            return;
          }
        }
        if (previewImage.data) {
          const blob = dataUrlToBlob(
            `data:${previewImage.mimeType || 'video/mp4'};base64,${previewImage.data}`
          );
          if (blob) {
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = previewImage.name || 'mystudio-video.mp4';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            setPreviewDownloaded(true);
            window.setTimeout(() => setPreviewDownloaded(false), 1500);
          }
        }
        return;
      }

      const rawDataUrl = previewImage.src.startsWith('data:image/')
        ? previewImage.src
        : await srcToPngDataUrl(previewImage.src);
      if (!rawDataUrl) return;

      if (window.electronAPI?.aiDownloadImage) {
        const res = await window.electronAPI.aiDownloadImage(
          rawDataUrl,
          previewImage.name || 'mystudio-image.png'
        );
        if (res?.canceled) return;
        if (res?.success) {
          setPreviewDownloaded(true);
          window.setTimeout(() => setPreviewDownloaded(false), 1500);
          return;
        }
      }

      const blob = dataUrlToBlob(rawDataUrl);
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const ext = blob.type.includes('jpeg')
        ? '.jpg'
        : blob.type.includes('webp')
          ? '.webp'
          : blob.type.includes('gif')
            ? '.gif'
            : '.png';
      const base = previewImage.name || 'mystudio-image';
      const hasExt = /\.(png|jpe?g|webp|gif)$/i.test(base);
      const a = document.createElement('a');
      a.href = url;
      a.download = hasExt ? base : `${base}${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setPreviewDownloaded(true);
      window.setTimeout(() => setPreviewDownloaded(false), 1500);
    } catch (err) {
      console.error('[MyStudio AI] Download failed:', err);
    }
  };

  useEffect(() => {
    if (!historyOpen || !isOpen) {
      setShowArchivedHistory(false);
    }
  }, [historyOpen, isOpen]);

  const updateScrollNav = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const canUp = el.scrollTop > 36;
    const canDown = el.scrollHeight - el.scrollTop - el.clientHeight > 36;
    setScrollNav((prev) =>
      prev.canUp === canUp && prev.canDown === canDown ? prev : { canUp, canDown }
    );
  };

  useEffect(() => {
    const justOpened = isOpen && !prevOpenForScrollRef.current;
    const convChanged = activeConversationId !== prevConvForScrollRef.current;
    prevOpenForScrollRef.current = isOpen;
    prevConvForScrollRef.current = activeConversationId;

    if (!isOpen) return;

    const el = chatScrollRef.current;
    if (justOpened || convChanged) {
      if (el) {
        el.scrollTop = el.scrollHeight;
        requestAnimationFrame(() => {
          if (chatScrollRef.current) {
            chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
            updateScrollNav();
          }
        });
      } else {
        listEndRef.current?.scrollIntoView({ behavior: 'auto' });
      }
      return;
    }

    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const t = window.setTimeout(updateScrollNav, 120);
    return () => window.clearTimeout(t);
  }, [messages, isThinking, isOpen, activeConversationId]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 96)}px`;
  }, [input]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if ((!input.trim() && attachments.length === 0) || isThinking) return;
    const msg = input;
    const attached = attachments;
    setInput('');
    setAttachments([]);
    void sendMessage(msg, attached);
  };

  const handlePickAttachments = async () => {
    if (window.electronAPI?.aiPickChatAttachments) {
      const picked = await window.electronAPI.aiPickChatAttachments();
      if (!picked.canceled && picked.items.length > 0) {
        const enriched = await Promise.all(
          picked.items.map(async (item) => {
            let previewUrl = item.previewUrl;
            let duration: string | undefined = item.duration;
            if (item.kind === 'video' && item.filePath && !previewUrl) {
              try {
                const thumb = await window.electronAPI?.getVideoThumbnail?.(item.filePath);
                if (thumb?.dataUrl) previewUrl = thumb.dataUrl;
                if (thumb?.durationStr) duration = thumb.durationStr;
              } catch {}
            }
            return { ...item, previewUrl, duration, id: uuidv4() };
          })
        );
        setAttachments((prev) => [...prev, ...enriched]);
      }
      return;
    }
    fileInputRef.current?.click();
  };

  const guessMimeFromName = (fileName: string, fallback: string) => {
    const ext = fileName.toLowerCase().split('.').pop() || '';
    if (ext === 'png') return 'image/png';
    if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
    if (ext === 'webp') return 'image/webp';
    if (ext === 'gif') return 'image/gif';
    if (ext === 'mov') return 'video/quicktime';
    if (ext === 'webm') return 'video/webm';
    if (ext === 'mkv') return 'video/x-matroska';
    if (ext === 'mp4') return 'video/mp4';
    return fallback;
  };

  const readDroppedFiles = async (files: File[]) => {
    const nextList: AiAttachment[] = [];
    const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
    const VIDEO_EXTS = ['.mp4', '.mov', '.webm', '.mkv'];

    for (const file of files.slice(0, 8)) {
      const mime = file.type || 'application/octet-stream';
      const lowerName = file.name.toLowerCase();
      const nativePath = (file as any).path as string | undefined;

      if (mime.startsWith('video/') || VIDEO_EXTS.some((ext) => lowerName.endsWith(ext))) {
        let previewUrl: string | undefined;
        let duration: string | undefined;
        let data = '';
        if (nativePath && window.electronAPI?.getVideoThumbnail) {
          try {
            const thumb = await window.electronAPI.getVideoThumbnail(nativePath);
            if (thumb?.dataUrl) previewUrl = thumb.dataUrl;
            if (thumb?.durationStr) duration = thumb.durationStr;
          } catch {}
        } else if (file.size <= 25 * 1024 * 1024) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.readAsDataURL(file);
          });
          data = dataUrl.split(',')[1] || '';
        }
        nextList.push({
          id: uuidv4(),
          name: file.name,
          kind: 'video',
          mimeType: mime.startsWith('video/') ? mime : guessMimeFromName(file.name, 'video/mp4'),
          data,
          previewUrl,
          filePath: nativePath,
          duration,
        });
        continue;
      }

      if (file.size > 15 * 1024 * 1024) continue;
      if (mime.startsWith('image/') || IMAGE_EXTS.some((ext) => lowerName.endsWith(ext))) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.split(',')[1] || '';
        if (base64) {
          nextList.push({
            id: uuidv4(),
            name: file.name,
            kind: 'image',
            mimeType: mime.startsWith('image/') ? mime : 'image/png',
            data: base64,
            previewUrl: dataUrl,
          });
        }
      } else if (mime === 'application/pdf' || lowerName.endsWith('.pdf')) {
        const buf = await file.arrayBuffer();
        const bytes = new Uint8Array(buf);
        let bin = '';
        for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
        nextList.push({
          id: uuidv4(),
          name: file.name,
          kind: 'document',
          mimeType: 'application/pdf',
          data: btoa(bin),
        });
      } else if (file.size > 0 || mime.startsWith('text/') || /\.(txt|md|json|csv|js|ts|tsx|jsx|py|html|css|xml|yaml|yml|log)$/i.test(lowerName)) {
        const txt = await file.text();
        nextList.push({
          id: uuidv4(),
          name: file.name,
          kind: 'text',
          mimeType: mime || 'text/plain',
          data: txt.slice(0, 30_000),
        });
      }
    }

    if (nextList.length > 0) {
      setAttachments((prev) => [...prev, ...nextList]);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await readDroppedFiles(Array.from(files));
    e.target.value = '';
  };

  const collectFilesFromEntry = async (entry: any): Promise<File[]> => {
    if (!entry) return [];
    if (entry.isFile) {
      return new Promise<File[]>((resolve) => {
        entry.file(
          (f: File) => resolve([f]),
          () => resolve([])
        );
      });
    }
    if (entry.isDirectory) {
      const reader = entry.createReader();
      const entries = await new Promise<any[]>((resolve) => {
        reader.readEntries(
          (res: any[]) => resolve(res || []),
          () => resolve([])
        );
      });
      const collected: File[] = [];
      for (const child of entries.slice(0, 10)) {
        const sub = await collectFilesFromEntry(child);
        collected.push(...sub);
      }
      return collected;
    }
    return [];
  };

  const handleComposerDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    if (previewImage) {
      setPreviewImage(null);
    }
    if (isThinking) return;

    const dt = e.dataTransfer;
    if (!dt) return;

    // 0a. Dragged media from MyStudio Gallery panel (Snapshots, Recordings, or Albums)
    const galleryPayload = dt.getData('application/x-mystudio-gallery-media');
    if (galleryPayload) {
      try {
        const parsed = JSON.parse(galleryPayload);
        const mediaPath = parsed?.path ? String(parsed.path) : '';
        const mediaName = parsed?.name ? String(parsed.name) : 'media';
        const kind: 'image' | 'video' = parsed?.kind === 'video' ? 'video' : 'image';

        if (kind === 'video') {
          let previewUrl = parsed?.previewUrl ? String(parsed.previewUrl) : undefined;
          let duration = parsed?.duration ? String(parsed.duration) : undefined;
          if (!previewUrl && mediaPath && window.electronAPI?.getVideoThumbnail) {
            try {
              const thumb = await window.electronAPI.getVideoThumbnail(mediaPath);
              if (thumb?.dataUrl) previewUrl = thumb.dataUrl;
              if (!duration && thumb?.durationStr) duration = thumb.durationStr;
            } catch {}
          }
          setAttachments((prev) => [
            ...prev,
            {
              id: uuidv4(),
              name: mediaName,
              kind: 'video',
              mimeType: guessMimeFromName(mediaName, 'video/mp4'),
              data: '',
              previewUrl,
              filePath: mediaPath,
              duration,
            },
          ]);
          inputRef.current?.focus();
          return;
        }

        let dataUrl = parsed?.previewUrl ? String(parsed.previewUrl) : '';
        if (!dataUrl && mediaPath && window.electronAPI?.readImageFile) {
          dataUrl = (await window.electronAPI.readImageFile(mediaPath)) || '';
        }
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
        const mimeType =
          (/^data:([^;]+);/.exec(dataUrl)?.[1]) ||
          guessMimeFromName(mediaName, 'image/png');
        if (base64 || mediaPath) {
          setAttachments((prev) => [
            ...prev,
            {
              id: uuidv4(),
              name: mediaName,
              kind: 'image',
              mimeType,
              data: base64,
              previewUrl: dataUrl || undefined,
              filePath: mediaPath || undefined,
            },
          ]);
          inputRef.current?.focus();
          return;
        }
      } catch {}
    }

    // 0b. Internal drag of an existing chat/preview image or video attachment
    const internalPayload = dt.getData('application/x-mystudio-attachment');
    if (internalPayload) {
      try {
        const parsed = JSON.parse(internalPayload);
        const kind: 'image' | 'video' = parsed?.kind === 'video' ? 'video' : 'image';
        if (parsed?.name && (parsed?.src || parsed?.filePath)) {
          const dataUrl = parsed.src ? String(parsed.src) : '';
          const base64 = parsed.data || (dataUrl.includes(',') ? dataUrl.split(',')[1] : '');
          const mimeType =
            parsed.mimeType ||
            (/^data:([^;]+);/.exec(dataUrl)?.[1] ||
              guessMimeFromName(String(parsed.name), kind === 'video' ? 'video/mp4' : 'image/png'));
          if (base64 || parsed.filePath) {
            setAttachments((prev) => [
              ...prev,
              {
                id: uuidv4(),
                name: String(parsed.name),
                kind,
                mimeType,
                data: base64,
                previewUrl: dataUrl || undefined,
                filePath: parsed.filePath ? String(parsed.filePath) : undefined,
                duration: parsed.duration ? String(parsed.duration) : undefined,
              },
            ]);
            inputRef.current?.focus();
            return;
          }
        }
      } catch {}
    }

    // Capture entries, FileList, and text SYNCHRONOUSLY before any await (Chromium clears DataTransfer after await)
    const items = dt.items ? Array.from(dt.items) : [];
    const syncEntries = items
      .map((item) => (item as any).webkitGetAsEntry?.())
      .filter(Boolean);
    const syncFiles = dt.files ? Array.from(dt.files) : [];
    const droppedText = dt.getData('text/plain');

    // 1. Traverse dropped files or folders via webkitGetAsEntry when available
    if (syncEntries.length > 0) {
      const entryFiles: File[] = [];
      for (const entry of syncEntries) {
        const res = await collectFilesFromEntry(entry);
        entryFiles.push(...res);
      }
      if (entryFiles.length > 0) {
        await readDroppedFiles(entryFiles);
        inputRef.current?.focus();
        return;
      }
    }

    if (syncFiles.length > 0) {
      await readDroppedFiles(syncFiles);
      inputRef.current?.focus();
      return;
    }

    if (droppedText && droppedText.trim()) {
      setInput((prev) => (prev ? `${prev} ${droppedText.trim()}` : droppedText.trim()));
      inputRef.current?.focus();
    }
  };

  const handleToggleDictation = () => {
    if (isListening) {
      stopVoiceCapture();
      inputRef.current?.focus();
      return;
    }
    inputBeforeDictationRef.current = input.trim();
    void startVoiceCapture((spokenText) => {
      const prefix = inputBeforeDictationRef.current;
      setInput(prefix ? `${prefix} ${spokenText}` : spokenText);
      inputRef.current?.focus();
    });
  };

  return (
    <div
      ref={drawerRootRef}
      className="relative h-full w-full flex flex-col bg-white dark:bg-[#1B1D21] overflow-hidden select-text"
    >
      {/* Conversation Header: History | Auto Title | ⋮ Menu | + New */}
      <div className="relative px-2.5 py-2 border-b border-slate-200 dark:border-[#2A2D34] flex items-center gap-1.5 bg-white dark:bg-[#1B1D21] shrink-0">
        <button
          type="button"
          onClick={() => {
            setHeaderMenuOpen(false);
            setHistoryOpen((v) => !v);
          }}
          title="Conversations history"
          className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
            historyOpen
              ? 'bg-slate-200/80 dark:bg-[#2A2E38] text-slate-900 dark:text-white'
              : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]'
          }`}
        >
          <List className="w-4 h-4" />
        </button>

        <div className="flex-1 min-w-0">
          {isRenamingHeader ? (
            <input
              ref={renameHeaderInputRef}
              autoFocus
              value={renameHeaderDraft}
              onChange={(e) => setRenameHeaderDraft(e.target.value)}
              onBlur={commitHeaderRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitHeaderRename();
                } else if (e.key === 'Escape') {
                  setIsRenamingHeader(false);
                }
              }}
              className="w-full px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#262A34] border border-[#0095F6] text-[12.5px] font-medium text-slate-800 dark:text-slate-100 outline-none"
            />
          ) : (
            <button
              type="button"
              onDoubleClick={startHeaderRename}
              title={activeConversation.title}
              className="w-full text-left truncate text-[12.5px] font-medium text-slate-800 dark:text-slate-100 px-1 py-0.5 rounded hover:bg-slate-100/70 dark:hover:bg-[#252830]/60 transition-colors cursor-text"
            >
              {activeConversation.title}
            </button>
          )}
        </div>

        <div ref={headerMenuRef} className="relative flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setCopySubmenuOpen(false);
              setHeaderMenuOpen((v) => !v);
            }}
            title="More actions"
            className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
              headerMenuOpen
                ? 'bg-slate-200/80 dark:bg-[#2A2E38] text-slate-900 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]'
            }`}
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setHeaderMenuOpen(false);
              setHistoryOpen(false);
              createNewConversation();
              window.setTimeout(() => inputRef.current?.focus(), 40);
            }}
            title="New Conversation"
            className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830] transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setHeaderMenuOpen(false);
              setHistoryOpen(false);
              setHelpMode((prev) => !prev);
            }}
            title="Help & Read-Only Diagnostics"
            className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
              helpMode
                ? 'bg-blue-600 text-white'
                : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]'
            }`}
          >
            <LifeBuoy className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              setHeaderMenuOpen(false);
              setHistoryOpen(false);
              openSettings('chatbot');
            }}
            title="Chatbot Settings"
            className="w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]"
          >
            <Settings className="w-4 h-4" />
          </button>

          {/* Three-Dot Dropdown Menu */}
          {headerMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-48 py-1 rounded-xl border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#22252C] shadow-2xl z-50 text-[12px] text-slate-700 dark:text-slate-200">
              <button
                type="button"
                onClick={startHeaderRename}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
              >
                <Pencil className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Rename</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  togglePinConversation(activeConversationId);
                  setHeaderMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
              >
                <Pin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{activeConversation.pinned ? 'Unpin' : 'Pin'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  toggleArchiveConversation(activeConversationId);
                  setHeaderMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
              >
                <Archive className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>{activeConversation.archived ? 'Unarchive' : 'Archive'}</span>
              </button>

              <div className="my-1 border-t border-slate-100 dark:border-[#2E323D]" />

              <button
                type="button"
                onClick={() => setCopySubmenuOpen((v) => !v)}
                className="w-full px-3 py-1.5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
              >
                <span className="flex items-center gap-2.5">
                  <Copy className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Copy</span>
                </span>
                <ChevronRight
                  className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                    copySubmenuOpen ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {copySubmenuOpen && (
                <div className="bg-slate-50/80 dark:bg-[#1B1D23] py-0.5 border-y border-slate-100 dark:border-[#2E323D]">
                  <button
                    type="button"
                    onClick={() => handleCopyConversationText('last')}
                    className="w-full pl-9 pr-3 py-1 text-[11.5px] text-left hover:bg-slate-100 dark:hover:bg-[#2C303A] cursor-pointer"
                  >
                    Copy Last Answer
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCopyConversationText('full')}
                    className="w-full pl-9 pr-3 py-1 text-[11.5px] text-left hover:bg-slate-100 dark:hover:bg-[#2C303A] cursor-pointer"
                  >
                    Copy Full Chat
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  forkConversation(activeConversationId);
                  setHeaderMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
              >
                <GitFork className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>Fork</span>
              </button>

              {canUndo && (
                <button
                  type="button"
                  onClick={() => {
                    undoLastAiAction();
                    setHeaderMenuOpen(false);
                  }}
                  className="w-full px-3 py-1.5 flex items-center gap-2.5 hover:bg-slate-100 dark:hover:bg-[#2C303A] transition-colors cursor-pointer text-left"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>Undo AI Action</span>
                </button>
              )}

              <div className="my-1 border-t border-slate-100 dark:border-[#2E323D]" />

              <button
                type="button"
                onClick={() => {
                  deleteConversation(activeConversationId);
                  setHeaderMenuOpen(false);
                }}
                className="w-full px-3 py-1.5 flex items-center gap-2.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors cursor-pointer text-left"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>Delete</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {helpMode ? (
        <AiHelpDiagnosticsPanel />
      ) : (
        <>
      {/* Conversations History Slide-Over Drawer */}
      {historyOpen && (() => {
        const q = historySearch.trim().toLowerCase();
        const archivedCount = conversations.filter((c) => c.archived).length;
        const visibleConvs = conversations
          .filter((c) => (showArchivedHistory ? Boolean(c.archived) : !c.archived))
          .filter((c) => !q || c.title.toLowerCase().includes(q))
          .sort((a, b) => {
            if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
            return b.updatedAt - a.updatedAt;
          });

        return (
          <div
            onClick={() => {
              setHistoryOpen(false);
              setRowMenuId(null);
            }}
            className="absolute inset-0 z-40 bg-black/25 flex"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-[254px] max-w-[90%] h-full bg-white dark:bg-[#181A1F] border-r border-slate-200 dark:border-[#2A2D34] shadow-2xl flex flex-col"
            >
              {/* Top Close + New Conversation */}
              <div className="px-3 pt-2.5 pb-2 space-y-2 shrink-0">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setHistoryOpen(false);
                      setRowMenuId(null);
                    }}
                    title="Close history"
                    className="w-7 h-7 rounded-md flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830] transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                  {(archivedCount > 0 || showArchivedHistory) && (
                    <button
                      type="button"
                      onClick={() => setShowArchivedHistory((v) => !v)}
                      title={showArchivedHistory ? 'Back to Conversations' : `Archived (${archivedCount})`}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                        showArchivedHistory
                          ? 'w-7 h-7 px-0 py-0 justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#252830]'
                      }`}
                    >
                      {showArchivedHistory ? (
                        <ArrowLeft className="w-4 h-4" />
                      ) : (
                        <>
                          <Archive className="w-3 h-3" />
                          <span>{archivedCount}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    createNewConversation();
                    setHistoryOpen(false);
                    window.setTimeout(() => inputRef.current?.focus(), 40);
                  }}
                  className="w-full py-1.5 px-3 rounded-lg border border-slate-300 dark:border-[#343844] hover:bg-slate-100 dark:hover:bg-[#242730] text-[12px] font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Conversation</span>
                </button>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={(e) => setHistorySearch(e.target.value)}
                    placeholder="Search conversations..."
                    className="w-full pl-8 pr-2.5 py-1 rounded-lg bg-slate-100/80 dark:bg-[#22252D] border border-transparent focus:border-slate-300 dark:focus:border-[#3A3F4D] text-[11.5px] text-slate-700 dark:text-slate-200 placeholder-slate-400 outline-none"
                  />
                </div>
              </div>

              {/* Conversations Section Label */}
              <div className="px-3 py-1 flex items-center justify-between text-[11px] font-medium text-slate-400 shrink-0">
                <span>{showArchivedHistory ? 'Archived' : 'Conversations'}</span>
              </div>

              {/* Conversations List */}
              <div className="flex-1 overflow-y-auto px-2 py-1 space-y-0.5">
                {visibleConvs.length === 0 ? (
                  <div className="px-2 py-6 text-center text-[11.5px] text-slate-400">
                    {showArchivedHistory ? 'No archived conversations' : 'No matching conversations'}
                  </div>
                ) : (
                  visibleConvs.map((conv) => {
                    const isActive = conv.id === activeConversationId;
                    const hasDraft = Boolean(conv.draftText.trim() || conv.draftAttachments.length > 0);
                    return (
                      <div
                        key={conv.id}
                        className={`group relative rounded-lg flex items-center gap-1.5 px-2.5 py-1.5 transition-colors ${
                          isActive
                            ? 'bg-slate-200/75 dark:bg-[#252832] text-slate-900 dark:text-white'
                            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#20232B]'
                        }`}
                      >
                        {renamingHistoryId === conv.id ? (
                          <input
                            autoFocus
                            value={renameHistoryDraft}
                            onChange={(e) => setRenameHistoryDraft(e.target.value)}
                            onBlur={() => {
                              if (renameHistoryDraft.trim()) {
                                renameConversation(conv.id, renameHistoryDraft.trim());
                              }
                              setRenamingHistoryId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                if (renameHistoryDraft.trim()) {
                                  renameConversation(conv.id, renameHistoryDraft.trim());
                                }
                                setRenamingHistoryId(null);
                              } else if (e.key === 'Escape') {
                                setRenamingHistoryId(null);
                              }
                            }}
                            className="flex-1 min-w-0 px-1.5 py-0.5 rounded bg-white dark:bg-[#16181E] border border-[#0095F6] text-[12px] outline-none"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              selectConversation(conv.id);
                              setHistoryOpen(false);
                              setRowMenuId(null);
                            }}
                            className="flex-1 min-w-0 flex items-center gap-1.5 text-left cursor-pointer"
                          >
                            {conv.pinned && (
                              <Pin className="w-3 h-3 text-[#0095F6] shrink-0" />
                            )}
                            <span className="truncate text-[12px] font-medium">
                              {conv.title}
                            </span>
                            {hasDraft && (
                              <span
                                title="Unsent draft saved"
                                className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                              />
                            )}
                          </button>
                        )}

                        {/* Time / Unread dot / Hover Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          <div className="flex items-center gap-1 group-hover:hidden">
                            {conv.unread ? (
                              <span className="w-2 h-2 rounded-full bg-[#0095F6]" />
                            ) : (
                              <span className="text-[10.5px] text-slate-400 tabular-nums">
                                {formatRelativeTime(conv.updatedAt)}
                              </span>
                            )}
                          </div>

                          <div
                            data-history-row-menu="true"
                            className="hidden group-hover:flex items-center gap-0.5 relative"
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleArchiveConversation(conv.id);
                              }}
                              title={conv.archived ? 'Unarchive' : 'Archive'}
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#323642] text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <Archive className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRowMenuId((prev) => (prev === conv.id ? null : conv.id));
                              }}
                              title="Conversation options"
                              className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#323642] text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                            >
                              <MoreVertical className="w-3 h-3" />
                            </button>

                            {rowMenuId === conv.id && (
                              <div className="absolute right-0 top-full mt-1 w-40 py-1 rounded-xl border border-slate-200 dark:border-[#323642] bg-white dark:bg-[#22252C] shadow-2xl z-50 text-[11.5px] text-slate-700 dark:text-slate-200">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRowMenuId(null);
                                    setRenameHistoryDraft(conv.title);
                                    setRenamingHistoryId(conv.id);
                                  }}
                                  className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2C303A] cursor-pointer text-left"
                                >
                                  <Pencil className="w-3 h-3 text-slate-400" />
                                  <span>Rename</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    togglePinConversation(conv.id);
                                    setRowMenuId(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2C303A] cursor-pointer text-left"
                                >
                                  <Pin className="w-3 h-3 text-slate-400" />
                                  <span>{conv.pinned ? 'Unpin' : 'Pin'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    forkConversation(conv.id);
                                    setRowMenuId(null);
                                    setHistoryOpen(false);
                                  }}
                                  className="w-full px-2.5 py-1.5 flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-[#2C303A] cursor-pointer text-left"
                                >
                                  <GitFork className="w-3 h-3 text-slate-400" />
                                  <span>Fork</span>
                                </button>
                                <div className="my-1 border-t border-slate-100 dark:border-[#2E323D]" />
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteConversation(conv.id);
                                    setRowMenuId(null);
                                  }}
                                  className="w-full px-2.5 py-1.5 flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 cursor-pointer text-left"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Delete</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Drawer Bottom Settings Row */}
              <div className="p-2.5 border-t border-slate-200 dark:border-[#2A2D34] shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setHistoryOpen(false);
                    openSettings('chatbot');
                  }}
                  className="w-full px-2.5 py-1.5 rounded-lg flex items-center gap-2.5 text-[12px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#22252D] transition-colors cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-slate-400" />
                  <span>Settings</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* CHAT VIEW */}
      <div className="relative flex-1 min-h-0 flex flex-col bg-gradient-to-b from-slate-50/40 to-white dark:from-[#181A20] dark:to-[#1B1D21]">
        <div
          ref={chatScrollRef}
          onScroll={updateScrollNav}
          className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3.5"
        >
            {isNewConversation ? (
              <div className="h-full min-h-[260px] flex flex-col items-center justify-center text-center px-4 pb-6 select-none">
                {/* Subtle centered MyStudio brand mark */}
                <div className="mb-4 text-slate-300 dark:text-[#353945]">
                  <svg className="w-14 h-14" viewBox="0 0 64 64" fill="none" aria-hidden="true">
                    <path
                      d="M17.5 9.2C13.6 6.9 8.8 9.7 8.8 14.3V49.7C8.8 54.3 13.6 57.1 17.5 54.8L51.4 37.1C55.7 34.9 55.7 29.1 51.4 26.9L17.5 9.2Z"
                      fill="currentColor"
                      fillOpacity="0.16"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinejoin="round"
                    />
                    <circle cx="27.5" cy="32" r="11.5" stroke="currentColor" strokeWidth="2" />
                    <path d="M27.5 20.5L32.8 29.6" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M37.5 26.3L29.6 34.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M37.5 37.7L26.2 37.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M27.5 43.5L22.2 34.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M17.5 37.7L25.4 29.7" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <path d="M17.5 26.3L28.8 26.3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                    <circle cx="27.5" cy="32" r="3.4" fill="currentColor" fillOpacity="0.3" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </div>

                <h2 className="text-[17px] font-medium tracking-[-0.015em] text-slate-800 dark:text-slate-100 leading-snug">
                  {userFirstName ? `Good to see you, ${userFirstName}. What's next?` : "Good to see you. What's next?"}
                </h2>
                <p className="mt-1.5 max-w-[260px] text-[11.5px] leading-relaxed text-slate-400 dark:text-slate-500">
                  Ask anything or adjust scenes, Smart Cam, captions, teleprompter, or recording.
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-1.5 max-w-[290px]">
                  {[
                    { label: 'Adjust Smart Cam', prompt: 'Help me adjust Smart Cam settings' },
                    { label: 'Switch scene', prompt: 'Show my scenes and help me switch' },
                    { label: 'Enable captions', prompt: 'Turn on live captions' },
                    { label: 'Check audio', prompt: 'Check my audio and mic levels' },
                  ].map((chip) => (
                    <button
                      key={chip.label}
                      type="button"
                      onClick={() => void sendMessage(chip.prompt)}
                      className="px-2.5 py-1 rounded-full text-[11px] font-medium border border-slate-200/80 dark:border-[#2C303A] bg-white/80 dark:bg-[#22252C]/80 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-[#3D4250] hover:bg-slate-50 dark:hover:bg-[#282C35] transition-colors cursor-pointer"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
            visibleMessages.map((m, mIdx) => (
              <div key={m.id} className={`group flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                {m.role === 'user' && editingMsgId !== m.id && m.attachments && m.attachments.length > 0 && (
                  <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 max-w-[92%]">
                    {m.attachments.map((att) =>
                      att.kind === 'video' || att.previewUrl ? (
                        <button
                          key={att.id}
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'copy';
                            e.dataTransfer.setData(
                              'application/x-mystudio-attachment',
                              JSON.stringify({
                                name: att.name,
                                kind: att.kind,
                                mimeType: att.mimeType,
                                data: att.data,
                                src: att.previewUrl || '',
                                filePath: att.filePath,
                                duration: att.duration,
                              })
                            );
                          }}
                          onClick={() =>
                            openImagePreview(att.previewUrl || '', att.name, {
                              kind: att.kind === 'video' ? 'video' : 'image',
                              mimeType: att.mimeType,
                              data: att.data,
                              filePath: att.filePath,
                              duration: att.duration,
                            })
                          }
                          title={att.name}
                          className="relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 dark:border-[#3A3F4B] bg-slate-900 shadow-xs hover:ring-2 hover:ring-[#0095F6]/70 transition-all cursor-pointer"
                        >
                          {att.previewUrl ? (
                            <img
                              src={att.previewUrl}
                              alt={att.name}
                              draggable={false}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300">
                              <Film className="w-5 h-5" />
                            </div>
                          )}
                          {att.kind === 'video' && (
                            <>
                              <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                                <span className="w-5 h-5 rounded-full bg-black/65 flex items-center justify-center">
                                  <Play className="w-2.5 h-2.5 text-white fill-white ml-0.5" />
                                </span>
                              </span>
                              {att.duration && (
                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[8px] font-medium text-white leading-tight">
                                  {att.duration}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      ) : (
                        <div
                          key={att.id}
                          title={att.name}
                          className="w-12 h-12 rounded-xl border border-slate-200 dark:border-[#3A3F4B] bg-slate-100 dark:bg-[#23262E] flex flex-col items-center justify-center px-1 text-slate-600 dark:text-slate-300 shadow-xs"
                        >
                          <FileText className="w-4 h-4 text-[#0095F6]" />
                          <span className="text-[8.5px] mt-0.5 max-w-full truncate font-medium">
                            {att.name}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                )}
                {m.role === 'user' && editingMsgId === m.id ? (
                  <div className="w-[92%] rounded-2xl border border-[#2563EB]/50 bg-blue-50/80 dark:bg-[#1E2638] p-2.5 shadow-sm space-y-2">
                    <textarea
                      autoFocus
                      rows={2}
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingMsgId(null);
                        } else if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          if (editingText.trim()) {
                            const updated = editingText;
                            setEditingMsgId(null);
                            void editAndResendMessage(m.id, updated);
                          }
                        }
                      }}
                      className="w-full resize-none rounded-lg border border-blue-200 dark:border-slate-600 bg-white dark:bg-[#151821] px-2.5 py-1.5 text-[12px] text-slate-800 dark:text-slate-100 outline-none focus:border-[#2563EB]"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="px-2.5 py-1 rounded-md text-[10.5px] font-medium text-slate-500 hover:text-slate-700 dark:text-slate-300 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/60 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!editingText.trim()}
                        onClick={() => {
                          if (!editingText.trim()) return;
                          const updated = editingText;
                          setEditingMsgId(null);
                          void editAndResendMessage(m.id, updated);
                        }}
                        className="px-2.5 py-1 rounded-md text-[10.5px] font-semibold bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white cursor-pointer"
                      >
                        Save & Send
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`transition-all ${
                      m.role === 'user'
                        ? 'max-w-[88%] px-3.5 py-2.5 rounded-xl bg-slate-100/90 dark:bg-[#262930] text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-[#343842]'
                        : 'w-full py-0.5 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {m.isVoice && (
                      <span className="inline-flex items-center gap-1 text-[10px] opacity-75 mb-1">
                        <Mic className="w-3 h-3" /> Voice
                      </span>
                    )}
                    {m.role === 'assistant' ? (
                      <AnimatedAssistantMessage
                        text={m.text}
                        isStreaming={m.isStreaming}
                        animate={!preExistingMsgIdsRef.current.has(m.id)}
                      />
                    ) : (
                      <FormattedMessage
                        text={m.text}
                        isUser={false}
                        isStreaming={m.isStreaming}
                      />
                    )}
                    {m.role === 'assistant' && m.attachments && m.attachments.length > 0 && (
                      <div className="mt-2.5 space-y-2">
                        {m.attachments.map((att) => (
                          <div
                            key={att.id}
                            className="rounded-xl overflow-hidden border border-slate-200 dark:border-[#343946] bg-slate-50 dark:bg-[#17191F]"
                          >
                            {att.kind === 'audio' && att.filePath ? (
                              <div className="p-2.5 space-y-1.5">
                                <div className="flex items-center gap-2 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                  <Volume2 className="w-3.5 h-3.5 text-[#0095F6] shrink-0" />
                                  <span className="truncate">{att.name}</span>
                                </div>
                                <audio
                                  src={(() => {
                                    const normalized = att.filePath.replace(/\\/g, '/');
                                    return normalized.startsWith('/')
                                      ? `file://${encodeURI(normalized)}`
                                      : `file:///${encodeURI(normalized)}`;
                                  })()}
                                  controls
                                  className="w-full h-8 outline-none"
                                />
                              </div>
                            ) : att.kind === 'video' && att.filePath ? (
                              <video
                                src={(() => {
                                  const normalized = att.filePath.replace(/\\/g, '/');
                                  return normalized.startsWith('/')
                                    ? `file://${encodeURI(normalized)}`
                                    : `file:///${encodeURI(normalized)}`;
                                })()}
                                controls
                                className="w-full max-h-52 bg-black block outline-none"
                              />
                            ) : att.previewUrl ? (
                              <button
                                type="button"
                                draggable
                                onDragStart={(e) => {
                                  e.dataTransfer.effectAllowed = 'copy';
                                  e.dataTransfer.setData(
                                    'application/x-mystudio-attachment',
                                    JSON.stringify({
                                      name: att.name,
                                      kind: att.kind,
                                      mimeType: att.mimeType,
                                      data: att.data,
                                      src: att.previewUrl,
                                      filePath: att.filePath,
                                    })
                                  );
                                }}
                                onClick={() =>
                                  openImagePreview(att.previewUrl!, att.name, {
                                    kind: 'image',
                                    mimeType: att.mimeType,
                                    data: att.data,
                                    filePath: att.filePath,
                                  })
                                }
                                title="Click to preview or drag into composer to edit"
                                className="w-full block cursor-pointer hover:opacity-95 transition-opacity"
                              >
                                <img
                                  src={att.previewUrl}
                                  alt={att.name}
                                  draggable={false}
                                  className="w-full max-h-56 object-contain bg-black/5 dark:bg-black/30"
                                />
                              </button>
                            ) : null}

                            <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-t border-slate-200/80 dark:border-[#2C303B] text-[10.5px]">
                              <div className="flex items-center gap-2">
                                {att.kind !== 'audio' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openImagePreview(att.previewUrl || '', att.name, {
                                        kind: att.kind === 'video' ? 'video' : 'image',
                                        mimeType: att.mimeType,
                                        data: att.data,
                                        filePath: att.filePath,
                                        duration: att.duration,
                                      })
                                    }
                                    className="text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
                                  >
                                    Preview
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (att.kind === 'audio') {
                                      void window.electronAPI?.aiDownloadAudio?.({
                                        filePath: att.filePath,
                                        suggestedName: att.name,
                                        mimeType: att.mimeType,
                                      });
                                    } else if (att.kind === 'video') {
                                      void window.electronAPI?.aiDownloadVideo?.({
                                        filePath: att.filePath,
                                        suggestedName: att.name,
                                        mimeType: att.mimeType,
                                      });
                                    } else if (att.previewUrl) {
                                      void window.electronAPI?.aiDownloadImage?.(
                                        att.previewUrl,
                                        att.name
                                      );
                                    }
                                  }}
                                  className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium cursor-pointer"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Save</span>
                                </button>
                              </div>

                              {(att.filePath || att.previewUrl) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const added =
                                      att.kind === 'audio'
                                        ? addAudioToPlaylist(att)
                                        : addAttachmentToScene(att);
                                    if (added) {
                                      setAddedSceneAttId(att.id);
                                      window.setTimeout(() => setAddedSceneAttId(null), 1600);
                                    }
                                  }}
                                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                                    addedSceneAttId === att.id
                                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                      : 'bg-[#0095F6]/10 hover:bg-[#0095F6]/20 text-[#0095F6]'
                                  }`}
                                >
                                  {addedSceneAttId === att.id ? (
                                    <>
                                      <Check className="w-3 h-3" />
                                      <span>Added</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3 h-3" />
                                      <span>{att.kind === 'audio' ? 'Add to Music' : 'Add to Scene'}</span>
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {m.role === 'assistant' && !m.isStreaming && m.id !== 'welcome' && (
                  <div className="mt-1.5 flex items-center gap-2.5 opacity-60 group-hover:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(m.text).catch(() => {});
                        setCopiedMsgId(m.id);
                        setTimeout(() => setCopiedMsgId(null), 1400);
                      }}
                      className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="Copy response"
                    >
                      {copiedMsgId === m.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <Copy className="w-3 h-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.electronAPI?.aiSaveMarkdownFile?.(
                          'mystudio-response.md',
                          m.text
                        );
                        if (res?.success) {
                          setSavedMsgId(m.id);
                          setTimeout(() => setSavedMsgId(null), 1400);
                        }
                      }}
                      className="inline-flex items-center gap-1 text-[10.5px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="Save response as Markdown file"
                    >
                      {savedMsgId === m.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Saved</span>
                        </>
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                    </button>
                  </div>
                )}

                {m.role === 'assistant' &&
                  !m.isStreaming &&
                  !isThinking &&
                  m.id !== 'welcome' &&
                  mIdx === visibleMessages.length - 1 &&
                  (() => {
                    const prevUserMsg = [...visibleMessages]
                      .slice(0, mIdx)
                      .reverse()
                      .find((prev) => prev.role === 'user');
                    const suggestions = getSmartFollowUpSuggestions(
                      prevUserMsg?.text || '',
                      m.text,
                      Boolean(m.attachments && m.attachments.length > 0)
                    );
                    if (suggestions.length === 0) return null;
                    return (
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                        {suggestions.map((chip) => (
                          <button
                            key={chip.label}
                            type="button"
                            onClick={() => void sendMessage(chip.prompt)}
                            className="px-2.5 py-1 rounded-full text-[10.5px] font-medium border border-slate-200/80 dark:border-[#2C303A] bg-white/80 dark:bg-[#22252C]/80 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:border-slate-300 dark:hover:border-[#3D4250] hover:bg-slate-50 dark:hover:bg-[#282C35] transition-colors cursor-pointer"
                          >
                            {chip.label}
                          </button>
                        ))}
                      </div>
                    );
                  })()}

                {m.role === 'user' && editingMsgId !== m.id && (
                  <div className="mt-1 flex items-center gap-2.5 opacity-0 group-hover:opacity-100 transition-opacity px-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(m.text).catch(() => {});
                        setCopiedMsgId(m.id);
                        setTimeout(() => setCopiedMsgId(null), 1400);
                      }}
                      className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      title="Copy prompt"
                    >
                      {copiedMsgId === m.id ? (
                        <>
                          <Check className="w-2.5 h-2.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-2.5 h-2.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(m.id);
                        setEditingText(m.text);
                      }}
                      className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-[#2563EB] dark:hover:text-[#00C4CC] cursor-pointer"
                      title="Edit prompt"
                    >
                      <Pencil className="w-2.5 h-2.5" />
                      <span>Edit</span>
                    </button>
                  </div>
                )}
              </div>
            ))
            )}

            {isThinking && !messages.some((m) => m.isStreaming) && (
              generationStatus === 'image' ? (
                <div className="w-full py-1">
                  <div className="relative overflow-hidden rounded-xl border border-slate-200/90 dark:border-[#2F3440] bg-gradient-to-br from-slate-100 via-sky-50/70 to-indigo-50/60 dark:from-[#1E222B] dark:via-[#222836] dark:to-[#1B1F2A] aspect-[16/10] flex flex-col items-center justify-center gap-2.5 p-4">
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/40 dark:via-white/5 to-transparent animate-pulse" />
                    <div className="relative flex items-center justify-center">
                      <span className="absolute w-12 h-12 rounded-full bg-[#00C4CC]/20 animate-ping" />
                      <div className="relative w-10 h-10 rounded-full bg-white/90 dark:bg-[#272C38] border border-slate-200/80 dark:border-[#383E4E] flex items-center justify-center shadow-sm">
                        <ImageIcon className="w-4.5 h-4.5 text-[#0284c7] dark:text-[#00C4CC] animate-pulse" />
                      </div>
                    </div>
                    <div className="relative text-center">
                      <p className="text-[12px] font-medium text-slate-700 dark:text-slate-200">
                        Generating image...
                      </p>
                      <p className="text-[10.5px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Crafting composition &amp; details
                      </p>
                    </div>
                  </div>
                </div>
              ) : generationStatus === 'video' ? (
                <div className="w-full py-1">
                  <div className="relative overflow-hidden rounded-xl border border-slate-200/90 dark:border-[#2F3440] bg-gradient-to-br from-slate-100 via-indigo-50/60 to-cyan-50/60 dark:from-[#1B1F2A] dark:via-[#232736] dark:to-[#19222C] aspect-video flex flex-col items-center justify-center gap-2.5 p-4">
                    <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/35 dark:via-white/5 to-transparent animate-pulse" />
                    <div className="relative flex items-center justify-center">
                      <span className="absolute w-12 h-12 rounded-full bg-indigo-500/20 animate-ping" />
                      <div className="relative w-10 h-10 rounded-full bg-white/90 dark:bg-[#272C38] border border-slate-200/80 dark:border-[#383E4E] flex items-center justify-center shadow-sm">
                        <Film className="w-4.5 h-4.5 text-indigo-500 dark:text-[#00C4CC] animate-pulse" />
                      </div>
                    </div>
                    <div className="relative text-center">
                      <p className="text-[12px] font-medium text-slate-700 dark:text-slate-200">
                        Generating video...
                      </p>
                      <p className="text-[10.5px] text-slate-400 dark:text-slate-500 mt-0.5">
                        Synthesizing motion &amp; frames
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-start py-1">
                  <span className="text-[11.5px] text-slate-400 dark:text-slate-500 animate-pulse">
                    Thinking...
                  </span>
                </div>
              )
            )}
            <div ref={listEndRef} />
        </div>

        {!isNewConversation && scrollNav.canUp && (
          <button
            type="button"
            onClick={() => chatScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
            className="absolute top-2.5 left-1/2 -translate-x-1/2 z-20 w-7 h-7 rounded-full bg-white/95 dark:bg-[#262932]/95 border border-slate-200 dark:border-[#363B48] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shadow-md flex items-center justify-center transition-all hover:scale-105 cursor-pointer"
            title="Jump to top"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
        )}

        {!isNewConversation && scrollNav.canDown && (
          <button
            type="button"
            onClick={() =>
              chatScrollRef.current?.scrollTo({
                top: chatScrollRef.current.scrollHeight,
                behavior: 'smooth',
              })
            }
            className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-20 w-7 h-7 rounded-full bg-white/95 dark:bg-[#262932]/95 border border-slate-200 dark:border-[#363B48] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shadow-md flex items-center justify-center transition-all hover:scale-105 cursor-pointer"
            title="Jump to bottom"
          >
            <ArrowDown className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

          {/* Clean 2-row Composer Card */}
          <div className="p-2.5 bg-white dark:bg-[#1B1D21] border-t border-slate-200 dark:border-[#2A2D34]">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*,video/*,.pdf,.txt,.md,.json,.csv,.js,.ts,.py"
              onChange={handleFileChange}
              className="hidden"
            />
            {/* Live Two-Way Voice Call HUD */}
            {(isLiveCallActive || isLiveCallConnecting || liveCallError) && (
              <div className="mb-2 rounded-xl border border-slate-200 dark:border-[#323642] bg-slate-50 dark:bg-[#22252C] px-3 py-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isLiveCallActive
                          ? 'bg-emerald-500 animate-pulse'
                          : isLiveCallConnecting
                            ? 'bg-amber-400 animate-pulse'
                            : 'bg-red-500'
                      }`}
                    />
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                      {isLiveCallConnecting
                        ? 'Connecting live voice...'
                        : isLiveCallActive
                          ? isLiveCallMuted
                            ? 'Live Call (Muted)'
                            : 'Live Voice Call'
                          : liveCallError}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {(isLiveCallActive || isLiveCallConnecting) && (
                      <>
                        <button
                          type="button"
                          onClick={toggleLiveCallMute}
                          title={isLiveCallMuted ? 'Unmute mic' : 'Mute mic'}
                          className={`p-1 rounded-md transition-colors cursor-pointer ${
                            isLiveCallMuted
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white'
                          }`}
                        >
                          {isLiveCallMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={stopLiveCall}
                          title="End voice call"
                          className="p-1 rounded-md bg-red-500 hover:bg-red-600 text-white transition-colors cursor-pointer"
                        >
                          <PhoneOff className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
                {(liveCallUserText || liveCallAiText) && (
                  <div className="text-[10.5px] text-slate-500 dark:text-slate-400 space-y-0.5 max-h-14 overflow-y-auto">
                    {liveCallUserText && (
                      <div className="truncate">
                        <span className="font-medium text-slate-700 dark:text-slate-300">You: </span>
                        {liveCallUserText}
                      </div>
                    )}
                    {liveCallAiText && (
                      <div className="truncate">
                        <span className="font-medium text-[#0095F6]">AI: </span>
                        {liveCallAiText}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
            <form
              onSubmit={handleSubmit}
              onDragEnter={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!isDragOver) setIsDragOver(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setIsDragOver(false);
                }
              }}
              onDrop={handleComposerDrop}
              className={`relative rounded-2xl border px-3 pt-2.5 pb-2 shadow-xs transition-all ${
                isDragOver
                  ? 'border-[#0095F6] ring-2 ring-[#0095F6]/25 bg-blue-50/70 dark:bg-[#1E2738]'
                  : 'border-slate-200 dark:border-[#323642] bg-slate-50/90 dark:bg-[#22252C] focus-within:border-[#0095F6]/70'
              }`}
            >
              {/* Pending Attachment Thumbnails (square card + floating corner ×, click to preview) */}
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2 pb-2 mb-2 border-b border-slate-200/80 dark:border-[#323642]">
                  {attachments.map((att) => (
                    <div key={att.id} className="relative group shrink-0">
                      {att.kind === 'video' || att.previewUrl ? (
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'copy';
                            e.dataTransfer.setData(
                              'application/x-mystudio-attachment',
                              JSON.stringify({
                                name: att.name,
                                kind: att.kind,
                                mimeType: att.mimeType,
                                data: att.data,
                                src: att.previewUrl || '',
                                filePath: att.filePath,
                                duration: att.duration,
                              })
                            );
                          }}
                          onClick={() =>
                            openImagePreview(att.previewUrl || '', att.name, {
                              kind: att.kind === 'video' ? 'video' : 'image',
                              mimeType: att.mimeType,
                              data: att.data,
                              filePath: att.filePath,
                              duration: att.duration,
                            })
                          }
                          title={att.name}
                          className="relative w-11 h-11 rounded-xl overflow-hidden border border-slate-200 dark:border-[#3C414F] bg-slate-900 block shadow-xs hover:ring-2 hover:ring-[#0095F6]/70 transition-all cursor-pointer"
                        >
                          {att.previewUrl ? (
                            <img
                              src={att.previewUrl}
                              alt={att.name}
                              draggable={false}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-slate-300">
                              <Film className="w-4 h-4" />
                            </div>
                          )}
                          {att.kind === 'video' && (
                            <>
                              <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                                <span className="w-4 h-4 rounded-full bg-black/65 flex items-center justify-center">
                                  <Play className="w-2 h-2 text-white fill-white ml-0.5" />
                                </span>
                              </span>
                              {att.duration && (
                                <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 text-[7.5px] font-medium text-white leading-tight">
                                  {att.duration}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      ) : (
                        <div
                          title={att.name}
                          className="w-11 h-11 rounded-xl border border-slate-200 dark:border-[#3C414F] bg-white dark:bg-[#181A20] flex flex-col items-center justify-center px-1 text-slate-600 dark:text-slate-300 shadow-xs"
                        >
                          <Paperclip className="w-3.5 h-3.5 text-[#0095F6]" />
                          <span className="text-[8px] mt-0.5 max-w-full truncate font-medium">
                            {att.name}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setAttachments((prev) => prev.filter((x) => x.id !== att.id));
                        }}
                        aria-label="Remove attachment"
                        className="absolute -top-1.5 -right-1.5 w-[18px] h-[18px] rounded-full bg-[#3A3D45] hover:bg-red-500 text-white border border-black/20 shadow flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" strokeWidth={2.5} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Input Field */}
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onPaste={(e) => {
                  const files = e.clipboardData?.files
                    ? Array.from(e.clipboardData.files)
                    : [];
                  if (files.length > 0) {
                    e.preventDefault();
                    void readDroppedFiles(files);
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                }}
                onDrop={handleComposerDrop}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && isThinking) {
                    stopExecution();
                  } else if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if ((input.trim() || attachments.length > 0) && !isThinking) {
                      const msg = input;
                      const attached = attachments;
                      setInput('');
                      setAttachments([]);
                      void sendMessage(msg, attached);
                    }
                  }
                }}
                placeholder={
                  isDragOver
                    ? 'Drop images, files, folder, or text here...'
                    : 'Ask anything...'
                }
                className="w-full resize-none max-h-24 bg-transparent text-[12.5px] text-slate-800 dark:text-slate-100 placeholder-slate-400 outline-none leading-relaxed"
              />

              {/* Bottom Action Bar (+ on left, live recording wave in center, Mic & Send on right) */}
              <div className="mt-1.5 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handlePickAttachments()}
                  disabled={isThinking || isListening}
                  title="Add images, files, or folder"
                  className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#303440] transition-colors cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                </button>

                {/* Recording / Transcribing Indicator between + and Mic */}
                <div className="flex-1 flex items-center justify-center min-w-0 px-1.5 overflow-hidden">
                  {isListening ? (
                    <div className="flex items-center justify-center gap-2 h-7 max-w-full">
                      <div className="flex items-center justify-center gap-[2.5px] h-5 overflow-hidden">
                        {voiceLevels.map((lvl, idx) => (
                          <span
                            key={idx}
                            className="w-[2px] rounded-full bg-slate-700 dark:bg-slate-200 transition-[height] duration-75 ease-out shrink-0"
                            style={{ height: `${Math.round(3 + lvl * 14)}px` }}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                        {Math.floor(recordingSeconds / 60)}:{String(recordingSeconds % 60).padStart(2, '0')}
                      </span>
                    </div>
                  ) : isTranscribing ? (
                    <div className="flex items-center gap-2 h-7 text-slate-500 dark:text-slate-400">
                      <div className="flex items-center gap-[3px] h-3.5">
                        {[0, 1, 2, 3].map((i) => (
                          <span
                            key={i}
                            className="w-[2px] h-3.5 rounded-full bg-slate-500 dark:bg-slate-400 animate-voice-transcribe"
                            style={{ animationDelay: `${i * 140}ms` }}
                          />
                        ))}
                      </div>
                      <span className="text-[11px] font-medium tracking-tight">Transcribing</span>
                    </div>
                  ) : dictationNotice ? (
                    <span className="text-[10.5px] text-amber-600 dark:text-amber-400 truncate">
                      {dictationNotice}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (isLiveCallActive || isLiveCallConnecting) {
                        stopLiveCall();
                      } else {
                        void startLiveCall();
                      }
                    }}
                    disabled={isListening || isTranscribing}
                    title={isLiveCallActive ? 'End live voice call' : 'Start live two-way voice call'}
                    aria-label="Live voice call"
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                      isLiveCallActive || isLiveCallConnecting
                        ? 'bg-emerald-500 hover:bg-emerald-600 text-white'
                        : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#303440]'
                    }`}
                  >
                    {isLiveCallActive || isLiveCallConnecting ? (
                      <PhoneOff className="w-3.5 h-3.5" />
                    ) : (
                      <PhoneCall className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleDictation}
                    disabled={isThinking || isTranscribing}
                    aria-label="Voice input"
                    className={`w-7 h-7 rounded-full flex items-center justify-center transition-colors cursor-pointer disabled:cursor-default ${
                      isListening
                        ? 'bg-red-500 hover:bg-red-600 text-white'
                        : isTranscribing
                          ? 'text-slate-300 dark:text-slate-600'
                          : 'text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:text-white dark:hover:bg-[#303440]'
                    }`}
                  >
                    {isListening ? (
                      <Square className="w-3 h-3 fill-current" />
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>

                  {isThinking ? (
                    <button
                      type="button"
                      onClick={stopExecution}
                      className="w-7 h-7 rounded-full bg-red-500 hover:bg-red-600 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors cursor-pointer"
                      title="Stop"
                    >
                      <Square className="w-3 h-3 fill-current" />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={!input.trim() && attachments.length === 0}
                      className="w-7 h-7 rounded-full bg-[#0095F6] hover:bg-[#0081D6] disabled:bg-slate-200 dark:disabled:bg-[#303440] disabled:text-slate-400 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors cursor-pointer"
                      title="Send"
                    >
                      <ArrowRight className="w-3.5 h-3.5" strokeWidth={2.4} />
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>

      {/* Chat-Box Image Preview Overlay (no blur on chat background) */}
      {previewImage && (
        <div
          onClick={() => {
            if (didPanRef.current) {
              didPanRef.current = false;
              return;
            }
            setPreviewImage(null);
          }}
          onDragEnter={(e) => {
            if (e.dataTransfer?.types && e.dataTransfer.types.length > 0) {
              e.preventDefault();
              setPreviewImage(null);
              setIsDragOver(true);
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onDrop={(e) => {
            setPreviewImage(null);
            void handleComposerDrop(e);
          }}
          onWheel={(e) => {
            e.stopPropagation();
            if (e.ctrlKey) {
              e.preventDefault();
              setBoundedPreviewZoom(previewZoom + (e.deltaY < 0 ? 0.15 : -0.15));
            }
          }}
          className="absolute inset-0 z-50 bg-black/55 flex flex-col overflow-hidden select-none"
        >
          {/* Top-right Copy, Download & Close controls (shown for both images & videos) */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-3.5 right-3.5 flex items-center gap-2 z-20"
          >
            <button
              type="button"
              onClick={() => void handleCopyPreviewImage()}
              aria-label="Copy"
              className={`w-8 h-8 rounded-full border flex items-center justify-center shadow-lg cursor-pointer transition-all duration-200 ease-out active:scale-90 ${
                previewCopied
                  ? 'bg-[#32363F] border-white/35 text-emerald-400'
                  : 'bg-[#24262B]/90 hover:bg-[#343740] border-white/15 text-slate-100'
              }`}
            >
              {previewCopied ? (
                <span key="copied" className="animate-icon-spring animate-check-draw flex items-center justify-center">
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
              ) : (
                <span key="copy" className="transition-transform duration-150 flex items-center justify-center">
                  <Copy className="w-3.5 h-3.5" />
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPreviewImage()}
              aria-label="Download"
              className={`w-8 h-8 rounded-full border flex items-center justify-center shadow-lg cursor-pointer transition-all duration-200 ease-out active:scale-90 ${
                previewDownloaded
                  ? 'bg-[#32363F] border-white/35 text-emerald-400'
                  : 'bg-[#24262B]/90 hover:bg-[#343740] border-white/15 text-slate-100'
              }`}
            >
              {previewDownloaded ? (
                <span key="downloaded" className="animate-icon-spring animate-check-draw flex items-center justify-center">
                  <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                </span>
              ) : (
                <span key="download" className="transition-transform duration-150 flex items-center justify-center">
                  <Download className="w-3.5 h-3.5" />
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              aria-label="Close"
              className="w-8 h-8 rounded-full bg-[#24262B]/90 hover:bg-[#343740] text-slate-100 border border-white/15 flex items-center justify-center transition-all duration-150 active:scale-90 shadow-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Centered Preview Viewport (outside clicks fall through to close overlay) */}
          <div
            onDoubleClick={(e) => {
              if (e.target !== e.currentTarget && previewImage.kind !== 'video') {
                setBoundedPreviewZoom(previewZoom > 1 ? 1 : 2);
              }
            }}
            onPointerDown={(e) => {
              didPanRef.current = false;
              if (previewImage.kind === 'video' || previewZoom <= 1) return;
              panDragRef.current = {
                active: true,
                startX: e.clientX,
                startY: e.clientY,
                origX: previewPan.x,
                origY: previewPan.y,
              };
              (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (!panDragRef.current.active) return;
              const dx = e.clientX - panDragRef.current.startX;
              const dy = e.clientY - panDragRef.current.startY;
              if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
                didPanRef.current = true;
              }
              setPreviewPan({
                x: panDragRef.current.origX + dx,
                y: panDragRef.current.origY + dy,
              });
            }}
            onPointerUp={(e) => {
              panDragRef.current.active = false;
              if ((e.currentTarget as HTMLDivElement).hasPointerCapture(e.pointerId)) {
                (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
              }
            }}
            onPointerCancel={() => {
              panDragRef.current.active = false;
            }}
            className={`flex-1 w-full h-full flex items-center justify-center px-5 pt-14 pb-16 overflow-hidden ${
              previewImage.kind !== 'video' && previewZoom > 1
                ? 'cursor-grab active:cursor-grabbing'
                : 'cursor-default'
            }`}
          >
            {previewImage.kind === 'video' && previewImage.filePath ? (
              <video
                onClick={(e) => e.stopPropagation()}
                src={(() => {
                  const normalized = previewImage.filePath.replace(/\\/g, '/');
                  return normalized.startsWith('/')
                    ? `file://${encodeURI(normalized)}`
                    : `file:///${encodeURI(normalized)}`;
                })()}
                controls
                autoPlay
                className="max-w-full max-h-full rounded-lg shadow-[0_12px_36px_rgba(0,0,0,0.6)] bg-black outline-none"
              />
            ) : (
              <img
                onClick={(e) => e.stopPropagation()}
                src={previewImage.src}
                alt={previewImage.name}
                draggable={previewZoom <= 1}
                onDragStart={(e) => {
                  if (previewZoom > 1) {
                    e.preventDefault();
                    return;
                  }
                  e.dataTransfer.effectAllowed = 'copy';
                  e.dataTransfer.setData(
                    'application/x-mystudio-attachment',
                    JSON.stringify({
                      name: previewImage.name,
                      kind: previewImage.kind || 'image',
                      mimeType: previewImage.mimeType,
                      data: previewImage.data,
                      src: previewImage.src,
                    })
                  );
                  window.setTimeout(() => setPreviewImage(null), 40);
                }}
                style={{
                  transform: `translate(${previewPan.x}px, ${previewPan.y}px) scale(${previewZoom})`,
                  transformOrigin: 'center center',
                }}
                className="max-w-full max-h-full rounded-lg shadow-[0_12px_36px_rgba(0,0,0,0.6)] object-contain transition-transform duration-100 ease-out"
              />
            )}
          </div>

          {/* Bottom Centered Zoom Bar (images only) */}
          {previewImage.kind !== 'video' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 h-8 px-3 rounded-full bg-[#24262B]/95 border border-white/15 text-white flex items-center gap-3 shadow-2xl z-20"
            >
              <button
                type="button"
                onClick={() => setBoundedPreviewZoom(previewZoom - 0.25)}
                className="p-1 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
                title="Zoom out"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setBoundedPreviewZoom(1)}
                className="text-[11.5px] font-medium tabular-nums min-w-[40px] text-center hover:text-[#00C4CC] cursor-pointer"
                title="Reset zoom"
              >
                {Math.round(previewZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setBoundedPreviewZoom(previewZoom + 0.25)}
                className="p-1 rounded-full hover:bg-white/15 transition-colors cursor-pointer"
                title="Zoom in"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
};
