import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CreateFolderCard, PanelContainer } from '../ui/PanelComponents';
import {
  Wand2,
  Heart,
  Search,
  FolderPlus,
  Plus,
  Download,
  Folder,
  ChevronLeft,
  Pencil,
  Trash2,
  X,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useScenes } from '../../context/SceneContext';
import {
  applySingleFaceEffectSelection,
  getAllCatalogEffects,
  getApplicableControls,
  getNextStaggeredOffset,
  getVisibleFolders,
  isFaceEffectId,
  type MagicEffectDefinition,
} from '../../effects/magicEffectsCatalog';
import { checkFaceInActiveCameraNow } from '../../effects/faceTrackerEngine';
// Next version: uncomment to use the full WhatsApp-style Noto emoji picker
// import { loadNotoEmojiIndex, subscribeNotoEmojiIndex } from '../../effects/notoEmojiStore';
// import { NotoEmojiPicker } from './NotoEmojiPicker';
import { renderSingleMagicEffect } from '../../effects/magicEffectsRenderer';
import {
  addCustomBadgeMagicEffect,
  addCustomMagicFolder,
  deleteCustomMagicFolder,
  getMagicFolderDisplayName,
  importMagicEffectsWithDialog,
  renameMagicFolder,
  toggleFavoriteMagicEffect,
  useMagicEffectsLibrary,
} from '../../effects/magicEffectsStore';
import type { CustomMagicEffect, SelectedMagicEffect } from '../../../../../shared/types';
import { v4 as uuidv4 } from 'uuid';

type MagicTab = 'effects' | 'favourites' | 'emoji' | 'search';

const EffectThumbCanvas: React.FC<{
  effectId: string;
  customEffects: CustomMagicEffect[];
}> = ({ effectId, customEffects }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const draw = (now: number) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const isFaceEffect = effectId.startsWith('faceacc-') || effectId.startsWith('facemask-');

      if (effectId.startsWith('border-')) {
        // Uniform clean light studio backdrop for all borders (PNG & code-drawn)
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      } else if (isFaceEffect) {
        // Light studio backdrop + subtle face silhouette so dark masks/sunglasses are clearly visible
        const bg = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        bg.addColorStop(0, '#E2E8F0');
        bg.addColorStop(1, '#CBD5E1');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const cx = canvas.width * 0.5;
        const cy = canvas.height * 0.52;
        ctx.fillStyle = '#F1D2B6';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 16, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(30, 41, 59, 0.28)';
        ctx.beginPath();
        ctx.arc(cx - 6, cy - 2, 1.8, 0, Math.PI * 2);
        ctx.arc(cx + 6, cy - 2, 1.8, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Dark studio backdrop for glowing borders, overlays, filters, distortions, emojis, GIFs
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, '#1E293B');
        grad.addColorStop(1, '#0F172A');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        if (effectId.startsWith('filter-') || effectId.startsWith('distort-')) {
          ctx.fillStyle = '#38BDF8';
          ctx.beginPath();
          ctx.arc(canvas.width * 0.35, canvas.height * 0.55, 16, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#F43F5E';
          ctx.fillRect(canvas.width * 0.52, canvas.height * 0.3, 24, 24);
        }
      }

      renderSingleMagicEffect(ctx, effectId, customEffects, now, canvas.width, canvas.height, {
        size: 1.0,
        x: 0,
        y: 0,
        strength: 90,
      });
    };

    draw(performance.now());
    const isAnimated = effectId.startsWith('gif-') || effectId.startsWith('overlay-') || effectId.startsWith('custom-img-');
    if (!isAnimated) {
      if (effectId.startsWith('border-')) {
        const t1 = setTimeout(() => draw(performance.now()), 120);
        const t2 = setTimeout(() => draw(performance.now()), 450);
        return () => {
          clearTimeout(t1);
          clearTimeout(t2);
        };
      }
      return;
    }

    const timer = setInterval(() => draw(performance.now()), 120);
    return () => clearInterval(timer);
  }, [effectId, customEffects]);

  const isBorder = effectId.startsWith('border-');
  return (
    <canvas
      ref={canvasRef}
      width={isBorder ? 192 : 160}
      height={isBorder ? 108 : 90}
      className={isBorder ? 'w-full aspect-video rounded-md object-cover bg-slate-100' : 'w-full h-[86px] rounded-md object-cover bg-slate-900'}
    />
  );
};

export const MagicEffectsPanel = () => {
  const { t } = useLanguage();
  const { activeScene, dispatch } = useScenes();
  const library = useMagicEffectsLibrary();

  const [activeTab, setActiveTab] = useState<MagicTab>('effects');
  const [openFolder, setOpenFolder] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedInstanceId, setExpandedInstanceId] = useState<string | null>(null);

  // Add folder inline state
  const [showAddFolder, setShowAddFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [editingFolder, setEditingFolder] = useState<string | null>(null);
  const [editingFolderValue, setEditingFolderValue] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!actionError) return;
    const timer = window.setTimeout(() => setActionError(null), 2800);
    return () => window.clearTimeout(timer);
  }, [actionError]);
  const [selectedHeight, setSelectedHeight] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('mystudio_effects_selected_height'));
      if (Number.isFinite(saved) && saved >= 110 && saved <= 480) return saved;
    } catch { }
    return 220;
  });

  const handleStartResizeSelected = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = selectedHeight;
    let latestH = startH;
    const onMove = (ev: PointerEvent) => {
      latestH = Math.max(110, Math.min(480, Math.round(startH + (startY - ev.clientY))));
      setSelectedHeight(latestH);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      try {
        localStorage.setItem('mystudio_effects_selected_height', String(latestH));
      } catch { }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  // Next version: uncomment to refresh catalog when full Noto emoji index loads
  // const [notoVersion, setNotoVersion] = useState(0);
  // React.useEffect(() => {
  //   const unsub = subscribeNotoEmojiIndex(() => setNotoVersion((v) => v + 1));
  //   void loadNotoEmojiIndex();
  //   return unsub;
  // }, []);

  // Add custom effect inline state
  const [showAddEffect, setShowAddEffect] = useState(false);
  const [newEffectName, setNewEffectName] = useState('');
  const [newEffectFolder, setNewEffectFolder] = useState('Unordered');
  const [newEffectBadgeText, setNewEffectBadgeText] = useState('');
  const [newEffectColor, setNewEffectColor] = useState('#00B4FF');

  const selectedEffects = activeScene?.selectedEffects || [];
  const allEffects = useMemo(
    () => getAllCatalogEffects(library.customEffects),
    [library.customEffects]
  );
  const visibleFolders = useMemo(
    () => getVisibleFolders(library.customFolders, library.customEffects),
    [library.customFolders, library.customEffects]
  );

  const commitSelectedEffects = (next: SelectedMagicEffect[]) => {
    if (!activeScene) return;
    dispatch({
      type: 'SET_SCENE_EFFECTS',
      payload: { sceneId: activeScene.id, selectedEffects: next },
    });
  };

  const handleApplyEffect = async (def: MagicEffectDefinition) => {
    if (!activeScene) return;
    setActionError(null);

    // Face Accessories & Face Masks: only one active at a time, and never add when no face is detected
    if (isFaceEffectId(def.id)) {
      const existingSame = selectedEffects.some((ef) => ef.effectId === def.id);
      if (existingSame) {
        commitSelectedEffects(applySingleFaceEffectSelection(selectedEffects, def, uuidv4()));
        return;
      }
      const visibleCameraIds = activeScene.sources
        .filter((s) => s.type === 'camera' && s.visible)
        .map((s) => s.id);
      const faceCheck = await checkFaceInActiveCameraNow(visibleCameraIds);
      if (faceCheck === 'failed') {
        window.dispatchEvent(new CustomEvent('mystudio-face-effect-error', { detail: { type: 'failed' } }));
        return;
      }
      if (faceCheck === 'no-face') {
        window.dispatchEvent(new CustomEvent('mystudio-face-effect-error', { detail: { type: 'no-face' } }));
        return;
      }
      commitSelectedEffects(applySingleFaceEffectSelection(selectedEffects, def, uuidv4()));
      return;
    }

    // Borders: one per preset; clicking the same border again removes it; choosing another replaces it
    if (def.id.startsWith('border-')) {
      const existingSame = selectedEffects.some((ef) => ef.effectId === def.id);
      if (existingSame) {
        commitSelectedEffects(selectedEffects.filter((ef) => !ef.effectId.startsWith('border-')));
        return;
      }
      const withoutBorders = selectedEffects.filter((ef) => !ef.effectId.startsWith('border-'));
      const borderItem: SelectedMagicEffect = {
        instanceId: uuidv4(),
        effectId: def.id,
        name: def.name,
        folder: def.folder,
        enabled: true,
        size: def.defaultSize,
        x: 0,
        y: 0,
        strength: def.defaultStrength,
      };
      // Keep border below animals/emojis in Selected Effects list
      commitSelectedEffects([borderItem, ...withoutBorders]);
      return;
    }

    const offset =
      def.id.startsWith('animal-') ||
        def.id.startsWith('food-') ||
        def.id.startsWith('object-') ||
        def.id.startsWith('sport-') ||
        def.id.startsWith('emoji-') ||
        def.id.startsWith('noto-') ||
        def.id.startsWith('gif-') ||
        (def.id.startsWith('school-') && def.id !== 'school-blackboard')
        ? getNextStaggeredOffset(selectedEffects.length)
        : { x: 0, y: 0 };
    const item: SelectedMagicEffect = {
      instanceId: uuidv4(),
      effectId: def.id,
      name: def.name,
      folder: def.folder,
      enabled: true,
      size: def.defaultSize,
      x: offset.x,
      y: offset.y,
      strength: def.defaultStrength,
      rotation: 0,
      flipX: false,
    };
    commitSelectedEffects([...selectedEffects, item]);
    window.dispatchEvent(new CustomEvent('mystudio-select-effect', { detail: item.instanceId }));
  };

  const handleUpdateSelected = (instanceId: string, patch: Partial<SelectedMagicEffect>) => {
    commitSelectedEffects(
      selectedEffects.map((item) => (item.instanceId === instanceId ? { ...item, ...patch } : item))
    );
  };

  const handleRemoveSelected = (instanceId: string) => {
    commitSelectedEffects(selectedEffects.filter((item) => item.instanceId !== instanceId));
    if (expandedInstanceId === instanceId) setExpandedInstanceId(null);
  };

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const res = addCustomMagicFolder(newFolderName);
    if (!res.ok) {
      setActionError(res.error || 'Could not create folder.');
      return;
    }
    setActionError(null);
    setNewFolderName('');
    setShowAddFolder(false);
    if (res.name) {
      setActiveTab('effects');
      setOpenFolder(res.name);
      setNewEffectFolder(res.name);
    }
  };

  const handleCreateCustomEffect = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newEffectName.trim()) {
      setActionError('Effect name is required.');
      return;
    }
    setActionError(null);
    const created = addCustomBadgeMagicEffect({
      name: newEffectName,
      folder: newEffectFolder || openFolder || 'Unordered',
      badgeText: newEffectBadgeText || newEffectName,
      badgeColor: newEffectColor,
    });
    setNewEffectName('');
    setNewEffectBadgeText('');
    setShowAddEffect(false);
    setActiveTab('effects');
    setOpenFolder(created.folder);
  };

  const handleImportFiles = async () => {
    setActionError(null);
    try {
      const target = openFolder || 'Unordered';
      const res = await importMagicEffectsWithDialog(target);
      if (!res.canceled && res.effects.length > 0) {
        setActiveTab('effects');
        setOpenFolder(res.effects[0].folder);
      }
    } catch (err: any) {
      setActionError(err?.message || 'Failed to import effect files.');
    }
  };

  const renderEffectGrid = (items: MagicEffectDefinition[], emptyMessage: string) => {
    if (items.length === 0) {
      return (
        <div className="px-4 py-6 text-center text-[12px] text-slate-400 dark:text-slate-500">
          {emptyMessage}
        </div>
      );
    }

    return (
      <div className="grid grid-cols-2 gap-2 px-3 py-2 flex-1 min-h-0 overflow-y-auto scrollbar-thin content-start">
        {items.map((eff) => {
          const isFav = library.favorites.includes(eff.id);
          const activeCount = selectedEffects.filter((s) => s.effectId === eff.id && s.enabled).length;
          return (
            <div
              key={eff.id}
              data-effect-card={eff.id}
              className={`group relative rounded-lg border p-1.5 transition-colors ${activeCount > 0
                ? 'border-[#00B4FF] bg-[#00B4FF]/5 dark:bg-[#00B4FF]/10'
                : 'border-slate-200 dark:border-[#2F333B] hover:border-slate-300 dark:hover:border-slate-500 bg-white dark:bg-[#23262B]'
                }`}
            >
              <button
                type="button"
                onClick={() => handleApplyEffect(eff)}
                className="w-full text-left focus:outline-none"
                title={`Add ${eff.name}`}
              >
                {eff.assetPath && !eff.id.startsWith('border-') ? (
                  <div className="w-full h-[72px] rounded-md bg-slate-50 dark:bg-[#191C22] flex items-center justify-center overflow-hidden p-1.5">
                    <img
                      src={eff.assetPath}
                      alt={eff.name}
                      className="h-full w-full object-contain pointer-events-none"
                      draggable={false}
                    />
                  </div>
                ) : (
                  <EffectThumbCanvas effectId={eff.id} customEffects={library.customEffects} />
                )}
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="truncate text-[10.5px] font-medium text-slate-700 dark:text-slate-200">
                    {eff.name}
                  </span>
                  {activeCount > 0 && (
                    <span className="shrink-0 rounded-full bg-[#00B4FF] px-1.5 text-[10px] font-bold text-white">
                      {activeCount}
                    </span>
                  )}
                </div>
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFavoriteMagicEffect(eff.id);
                }}
                aria-label={isFav ? `Unfavourite ${eff.name}` : `Favourite ${eff.name}`}
                title={isFav ? 'Remove from Favourites' : 'Add to Favourites'}
                className={`absolute top-2.5 right-2.5 rounded-full p-1 transition-colors ${isFav
                  ? 'bg-rose-500 text-white shadow-sm'
                  : 'bg-slate-900/60 text-slate-200 opacity-0 group-hover:opacity-100 hover:bg-slate-900'
                  }`}
              >
                <Heart className={`w-3 h-3 ${isFav ? 'fill-current' : ''}`} />
              </button>
            </div>
          );
        })}
      </div>
    );
  };

  const folderItems = useMemo(() => {
    if (!openFolder) return [];
    return allEffects.filter((e) => e.folder === openFolder && !e.hidden);
  }, [allEffects, openFolder]);

  const favouriteItems = useMemo(
    () => allEffects.filter((e) => library.favorites.includes(e.id)),
    [allEffects, library.favorites]
  );

  const emojiItems = useMemo(
    () => allEffects.filter((e) => e.folder === 'Emojis' && !e.hidden),
    [allEffects]
  );

  const searchItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allEffects.filter((e) => !e.hidden && !e.id.startsWith('noto-')).slice(0, 60);
    return allEffects
      .filter((e) => !e.hidden && (e.name.toLowerCase().includes(q) || e.folder.toLowerCase().includes(q)))
      .slice(0, 80);
  }, [allEffects, searchQuery]);

  const tabBtnClass = (tab: MagicTab) =>
    `flex-1 h-9 flex items-center justify-center transition-colors ${activeTab === tab
      ? 'bg-[#00B4FF] text-white'
      : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
    }`;

  return (
    <PanelContainer>
      <div className="flex flex-col h-full min-h-0">
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Top Navigation Tabs / Gallery-style Inline Search */}
          <div className="flex border-b border-slate-100 dark:border-[#2A2E35] h-9 items-center shrink-0" role="tablist">
            {activeTab === 'search' ? (
              <div className="flex w-full items-center px-3" data-testid="effects-gallery-searchbar">
                <Search className="w-[16px] h-[16px] text-[#00B4FF] mr-2 shrink-0" strokeWidth={2.5} />
                <input
                  autoFocus
                  type="text"
                  placeholder={t('Search')}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 min-w-0 text-[12px] outline-none bg-transparent placeholder-slate-400 text-slate-700 dark:text-slate-200"
                />
                <button
                  type="button"
                  title="Close search"
                  aria-label="Close search"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTab('effects');
                  }}
                  className="ml-2 text-[#00B4FF] hover:text-slate-600 transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={2.8} />
                </button>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'effects'}
                  title="Effects"
                  onClick={() => setActiveTab('effects')}
                  className={tabBtnClass('effects')}
                >
                  <Wand2 className="w-[14px] h-[14px]" />
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'favourites'}
                  title="Favourites"
                  onClick={() => setActiveTab('favourites')}
                  className={tabBtnClass('favourites')}
                >
                  <Heart className="w-[14px] h-[14px]" />
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'emoji'}
                  title="Emoji"
                  onClick={() => setActiveTab('emoji')}
                  className={tabBtnClass('emoji')}
                >
                  <svg className="w-[14px] h-[14px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={false}
                  title="Search"
                  onClick={() => setActiveTab('search')}
                  className={tabBtnClass('search')}
                >
                  <Search className="w-[14px] h-[14px]" />
                </button>
              </>
            )}
          </div>

          {/* Header + Action Buttons */}
          <div className="flex items-center justify-between px-3 pt-2.5 pb-1.5">
            <div className="flex items-center gap-1 min-w-0">
              {activeTab === 'effects' && openFolder && (
                <button
                  type="button"
                  title="Back to folders"
                  aria-label="Back to folders"
                  onClick={() => setOpenFolder(null)}
                  className="-ml-1 p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
              )}
              <h2 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider truncate">
                {activeTab === 'effects' && (openFolder ? getMagicFolderDisplayName(openFolder) : t('EFFECTS'))}
                {activeTab === 'favourites' && 'FAVOURITES'}
                {activeTab === 'emoji' && 'EMOJIS'}
                {activeTab === 'search' && 'SEARCH'}
              </h2>
            </div>
            <div className="flex items-center space-x-2 text-slate-400">
              {activeTab === 'effects' &&
                openFolder &&
                visibleFolders.some((f) => f.name === openFolder && f.isCustomFolder) && (
                  <button
                    type="button"
                    title={`Delete folder ${openFolder}`}
                    data-delete-open-folder={openFolder}
                    onClick={() => {
                      deleteCustomMagicFolder(openFolder);
                      setOpenFolder(null);
                    }}
                    className="hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              {activeTab === 'effects' && !openFolder && (
                <button
                  type="button"
                  title="Add folder"
                  onClick={() => {
                    setShowAddFolder((v) => !v);
                    setShowAddEffect(false);
                    setActionError(null);
                  }}
                  className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              )}
          {activeTab === 'effects' && (
            <button
              type="button"
              title="Add effect"
              onClick={() => {
                setShowAddFolder(false);
                setShowAddEffect(false);
                void handleImportFiles();
              }}
              className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
          {/* Next version: uncomment for effect file import
          <button
            type="button"
            title="Import effect (PNG, WebP, GIF)"
            onClick={handleImportFiles}
            className="hover:text-slate-700 dark:hover:text-slate-200 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          */}
            </div>
          </div>

          {actionError && (
            <div
              data-testid="effects-error-toast"
              className="fixed bottom-4 left-12 z-50 rounded-full bg-slate-900/92 text-white px-3.5 py-1.5 text-[11.5px] font-medium shadow-lg border border-white/10 pointer-events-none"
            >
              {actionError}
            </div>
          )}

          {/* Inline Add Folder Form (top-level folder list only) */}
          {activeTab === 'effects' && !openFolder && showAddFolder && (
            <CreateFolderCard
              title="New folder"
              name={newFolderName}
              onNameChange={setNewFolderName}
              namePlaceholder="Folder name..."
              onSubmit={handleCreateFolder}
              onCancel={() => {
                setShowAddFolder(false);
                setNewFolderName('');
              }}
            />
          )}

          {/* Inline Add Effect Form */}
          {showAddEffect && (
            <form onSubmit={handleCreateCustomEffect} className="mx-3 mb-2 rounded-lg border border-slate-200 dark:border-[#2F333B] p-2 space-y-2 bg-slate-50 dark:bg-[#1E2126]">
              <input
                type="text"
                value={newEffectName}
                onChange={(e) => setNewEffectName(e.target.value)}
                placeholder="Effect name (e.g. Subscribe)"
                className="w-full rounded border border-slate-200 dark:border-[#3A3F48] bg-white dark:bg-[#272B31] px-2 py-1 text-[12px] text-slate-700 dark:text-slate-200 outline-none focus:border-[#00B4FF]"
                autoFocus
              />
              <input
                type="text"
                value={newEffectBadgeText}
                onChange={(e) => setNewEffectBadgeText(e.target.value)}
                placeholder="Badge text (optional)"
                className="w-full rounded border border-slate-200 dark:border-[#3A3F48] bg-white dark:bg-[#272B31] px-2 py-1 text-[12px] text-slate-700 dark:text-slate-200 outline-none focus:border-[#00B4FF]"
              />
              <div className="flex items-center gap-2">
                <select
                  value={newEffectFolder}
                  onChange={(e) => setNewEffectFolder(e.target.value)}
                  className="flex-1 rounded border border-slate-200 dark:border-[#3A3F48] bg-white dark:bg-[#272B31] px-2 py-1 text-[11px] text-slate-700 dark:text-slate-200 outline-none"
                >
                  {visibleFolders.map((f) => (
                    <option key={f.name} value={f.name}>{f.name}</option>
                  ))}
                  {!visibleFolders.some((f) => f.name === 'Unordered') && (
                    <option value="Unordered">Unordered</option>
                  )}
                </select>
                <input
                  type="color"
                  value={newEffectColor}
                  onChange={(e) => setNewEffectColor(e.target.value)}
                  title="Badge color"
                  className="h-6 w-8 cursor-pointer rounded border border-slate-200 bg-transparent p-0"
                />
              </div>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowAddEffect(false)}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded bg-[#00B4FF] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#009CE0]"
                >
                  <Check className="w-3 h-3" /> Add
                </button>
              </div>
            </form>
          )}

          {/* Tab Body */}
          {activeTab === 'effects' && (
            openFolder ? (
              // Next version: uncomment `openFolder === 'Emojis' ? <NotoEmojiPicker onSelectEmoji={handleApplyEffect} /> :`
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {renderEffectGrid(
                  folderItems,
                  'No effects in this folder yet. Click + or Import above.'
                )}
              </div>
            ) : (
              <div className="flex flex-col flex-1 min-h-0 text-[12px] text-slate-600 dark:text-slate-300 overflow-y-auto scrollbar-thin">
                {visibleFolders.map((folder) => {
                  const displayName = getMagicFolderDisplayName(folder.name);
                  const isRenaming = editingFolder === folder.name;
                  return (
                    <div
                      key={folder.name}
                      className="flex items-center justify-between px-3 py-1 hover:bg-slate-50 dark:hover:bg-[#23262B] w-full group"
                    >
                      {isRenaming ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const res = renameMagicFolder(folder.name, editingFolderValue, folder.isCustomFolder);
                            if (!res.ok) {
                              setActionError(res.error || 'Could not rename folder.');
                              return;
                            }
                            setActionError(null);
                            setEditingFolder(null);
                          }}
                          className="flex items-center gap-1 flex-1 min-w-0"
                        >
                          <input
                            autoFocus
                            type="text"
                            value={editingFolderValue}
                            onChange={(e) => setEditingFolderValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') setEditingFolder(null);
                            }}
                            className="flex-1 min-w-0 rounded border border-[#00B4FF] bg-white dark:bg-[#23262B] px-1.5 py-0.5 text-[11.5px] text-slate-700 dark:text-slate-200 outline-none"
                          />
                          <button
                            type="submit"
                            title="Save folder name"
                            className="p-0.5 text-[#00B4FF] hover:text-[#0096E6] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Cancel"
                            onClick={() => setEditingFolder(null)}
                            className="p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            data-effect-folder={folder.name}
                            onClick={() => {
                              setOpenFolder(folder.name);
                              setShowAddFolder(false);
                              setShowAddEffect(false);
                            }}
                            className="flex items-center flex-1 min-w-0 cursor-pointer text-left"
                          >
                            <Folder className="w-3.5 h-3.5 mr-2.5 shrink-0 text-slate-400 fill-slate-300/30" />
                            <span className="truncate">{t(displayName)}</span>
                          </button>
                          <div className="flex items-center gap-1.5 shrink-0 ml-2">
                            <span className="text-[10.5px] text-slate-400">{folder.count}</span>
                            <button
                              type="button"
                              title={`Rename folder ${displayName}`}
                              aria-label={`Rename folder ${displayName}`}
                              data-edit-folder={folder.name}
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingFolder(folder.name);
                                setEditingFolderValue(displayName);
                                setActionError(null);
                              }}
                              className="hidden group-hover:inline-flex group-focus-within:inline-flex p-0.5 rounded text-slate-400 hover:text-[#00B4FF] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                            {folder.isCustomFolder && (
                              <button
                                type="button"
                                title={`Delete folder ${displayName}`}
                                aria-label={`Delete folder ${displayName}`}
                                data-delete-folder={folder.name}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteCustomMagicFolder(folder.name);
                                  if (openFolder === folder.name) setOpenFolder(null);
                                }}
                                className="hidden group-hover:inline-flex group-focus-within:inline-flex p-0.5 rounded text-slate-400 hover:text-rose-500 transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {activeTab === 'favourites' &&
            renderEffectGrid(favouriteItems, 'No favourite effects yet. Hover an effect and click the heart icon.')}

          {/* Next version: uncomment `<NotoEmojiPicker onSelectEmoji={handleApplyEffect} />` for full emoji picker */}
          {activeTab === 'emoji' &&
            renderEffectGrid(emojiItems, 'No emoji effects available.')}

          {activeTab === 'search' && (
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              {renderEffectGrid(searchItems, 'No matching effects found.')}
            </div>
          )}
        </div>

        {/* Draggable Divider for SELECTED EFFECTS height */}
        <div
          role="separator"
          aria-orientation="horizontal"
          title="Drag to resize Selected Effects"
          data-testid="selected-effects-resizer"
          onPointerDown={handleStartResizeSelected}
          className="h-2 shrink-0 border-t border-slate-100 dark:border-[#2A2E35] bg-slate-50/60 dark:bg-[#17191D] hover:bg-[#00B4FF]/15 flex items-center justify-center cursor-ns-resize select-none transition-colors"
        >
          <span className="w-8 h-0.5 rounded-full bg-slate-300 dark:bg-slate-600" />
        </div>

        {/* SELECTED EFFECTS Section */}
        <div
          data-testid="selected-effects-section"
          style={{ height: `${selectedHeight}px` }}
          className="shrink-0 flex flex-col overflow-hidden"
        >
          <div className="flex items-center justify-between px-3 py-1.5 shrink-0">
            <h2 className="text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              {t('SELECTED EFFECTS')} ({selectedEffects.length})
            </h2>
            {selectedEffects.length > 0 && (
              <button
                type="button"
                title="Clear all selected effects"
                onClick={() => commitSelectedEffects([])}
                className="text-[10.5px] text-rose-500 hover:text-rose-600 font-medium"
              >
                Clear
              </button>
            )}
          </div>

          {selectedEffects.length === 0 ? (
            <div className="px-3 pb-2 text-[11px] text-slate-400 dark:text-slate-500 flex-1 overflow-y-auto">
              No effects applied to this preset.
            </div>
          ) : (
            <div className="flex flex-col space-y-1.5 px-3 pb-3 flex-1 min-h-0 overflow-y-auto scrollbar-thin">
              {selectedEffects.map((item) => {
                const isExpanded = expandedInstanceId === item.instanceId;
                const controls = getApplicableControls(item.effectId);
                const sliderBg = (pct: number) => ({
                  background: `linear-gradient(to right, #00B4FF 0%, #00B4FF ${pct}%, #CBD5E1 ${pct}%, #CBD5E1 100%)`,
                });
                return (
                  <div
                    key={item.instanceId}
                    data-selected-effect={item.effectId}
                    className="rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] p-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => window.dispatchEvent(new CustomEvent('mystudio-select-effect', { detail: item.instanceId }))}
                        className="text-left min-w-0 flex-1 text-[12px] font-medium leading-snug break-words text-slate-700 dark:text-slate-200 hover:text-[#00B4FF]"
                      >
                        {item.name}
                      </button>
                      <div className="flex items-center gap-1 shrink-0 text-slate-400">
                        <button
                          type="button"
                          title={item.enabled ? 'Hide effect' : 'Show effect'}
                          aria-label={item.enabled ? `Hide ${item.name}` : `Show ${item.name}`}
                          onClick={() => handleUpdateSelected(item.instanceId, { enabled: !item.enabled })}
                          className={`p-0.5 ${item.enabled ? 'hover:text-slate-700 dark:hover:text-slate-200' : 'text-amber-500'}`}
                        >
                          {item.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          title="Remove effect"
                          aria-label={`Remove ${item.name}`}
                          onClick={() => handleRemoveSelected(item.instanceId)}
                          className="p-0.5 hover:text-rose-500"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-[#2F333B] space-y-2 text-[11px] text-slate-600 dark:text-slate-300 min-w-0">
                        {controls.strength && (
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-12 shrink-0">Strength</span>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              value={item.strength}
                              onChange={(e) => handleUpdateSelected(item.instanceId, { strength: Number(e.target.value) })}
                              style={sliderBg(item.strength)}
                              className="flex-1 min-w-0 w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#00B4FF]"
                            />
                            <span className="w-9 shrink-0 text-right font-mono text-[10px]">{item.strength}%</span>
                          </div>
                        )}
                        {controls.size && (
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-12 shrink-0">Size</span>
                            <input
                              type="range"
                              min={20}
                              max={200}
                              value={Math.round(item.size * 100)}
                              onChange={(e) => handleUpdateSelected(item.instanceId, { size: Number(e.target.value) / 100 })}
                              style={sliderBg(((item.size * 100 - 20) / 180) * 100)}
                              className="flex-1 min-w-0 w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#00B4FF]"
                            />
                            <span className="w-9 shrink-0 text-right font-mono text-[10px]">{item.size.toFixed(1)}x</span>
                          </div>
                        )}
                        {controls.position && (
                          <>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-12 shrink-0">Pos X</span>
                              <input
                                type="range"
                                min={-45}
                                max={45}
                                value={Math.round(item.x * 100)}
                                onChange={(e) => handleUpdateSelected(item.instanceId, { x: Number(e.target.value) / 100 })}
                                style={sliderBg(((item.x * 100 + 45) / 90) * 100)}
                                className="flex-1 min-w-0 w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#00B4FF]"
                              />
                              <span className="w-9 shrink-0 text-right font-mono text-[10px]">{Math.round(item.x * 100)}%</span>
                            </div>
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-12 shrink-0">Pos Y</span>
                              <input
                                type="range"
                                min={-45}
                                max={45}
                                value={Math.round(item.y * 100)}
                                onChange={(e) => handleUpdateSelected(item.instanceId, { y: Number(e.target.value) / 100 })}
                                style={sliderBg(((item.y * 100 + 45) / 90) * 100)}
                                className="flex-1 min-w-0 w-full h-1.5 rounded-full appearance-none cursor-pointer accent-[#00B4FF]"
                              />
                              <span className="w-9 shrink-0 text-right font-mono text-[10px]">{Math.round(item.y * 100)}%</span>
                            </div>
                          </>
                        )}
                        <div className="flex justify-end pt-0.5">
                          <button
                            type="button"
                            onClick={() => handleUpdateSelected(item.instanceId, { size: 1, x: 0, y: 0, strength: 85 })}
                            className="inline-flex items-center gap-1 text-[10px] text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          >
                            <X className="w-3 h-3" /> Reset
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </PanelContainer>
  );
};
