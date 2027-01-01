import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useScenes } from '../../context/SceneContext';
import { useLanguage } from '../../context/LanguageContext';
import type { Crop, LayoutSlot, SceneSource, CameraDevice, DisplayDevice, Transform } from '../../../../../shared/types';
import { computeSplitScreenLayout, type SplitScreenLayoutType } from '../../utils/splitScreen';
import { v4 as uuidv4 } from 'uuid';

import { ContextMenu } from '../ui/ContextMenu';
import type { ContextMenuItem } from '../ui/ContextMenu';
import { 
  ArrowLeft,
  Image as ImageIcon, 
  Presentation, 
  FileText, 
  Network, 
  Smartphone, 
  Video, 
  Monitor, 
  PlaySquare, 
  Palette, 
  Link2, 
  Radio, 
  Gamepad2, 
  PlusSquare, 
  Layers, 
  Settings,
  Trash2,
  Undo2,
  Columns2,
  Rows2,
  PictureInPicture2,
  PanelRight,
  LayoutGrid,
  ArrowLeftRight,
  Type 
} from 'lucide-react';

interface Props {
  selectedSourceId: string | null;
  onSelectSource: (id: string | null) => void;
  onBack?: () => void;
}

export const SourcePanel = ({ selectedSourceId, onSelectSource, onBack }: Props) => {
  const { dispatch, activeScene } = useScenes();
  const { t } = useLanguage();
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const [menuVariant, setMenuVariant] = useState<'legacy' | 'preview'>('legacy');
  const [cameras, setCameras] = useState<CameraDevice[]>([]);
  const [displays, setDisplays] = useState<DisplayDevice[]>([]);
  const [windows, setWindows] = useState<Array<{ id: string; name: string }>>([]);
  const [showYoutubeModal, setShowYoutubeModal] = useState(false);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState('');
  const [youtubeError, setYoutubeError] = useState('');
  const [showWebModal, setShowWebModal] = useState(false);
  const [webUrlInput, setWebUrlInput] = useState('');
  const [webError, setWebError] = useState('');
  const [showColorModal, setShowColorModal] = useState(false);
  const [colorInput, setColorInput] = useState('#1E293B');
  const [sourceNotice, setSourceNotice] = useState<string | null>(null);
  const [confirmRemoveAll, setConfirmRemoveAll] = useState(false);
  const [lastRemoved, setLastRemoved] = useState<{
    sceneId: string;
    label: string;
    kind: 'remove';
    sources: SceneSource[];
  } | {
    sceneId: string;
    label: string;
    kind: 'layout';
    patches: Array<{ sourceId: string; transform: Transform; layoutSlot: LayoutSlot | null; crop: Crop }>;
  } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const onRemoveSourceById = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (!id || !activeScene) return;
      const target = activeScene.sources.find((s) => s.id === id);
      if (target) {
        removeSourcesWithUndo([target], target.name);
      }
    };
    window.addEventListener('mystudio-remove-source', onRemoveSourceById);
    return () => window.removeEventListener('mystudio-remove-source', onRemoveSourceById);
  });

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    window.electronAPI.getCameras().then(setCameras).catch(() => {});
    window.electronAPI.getDisplays().then(setDisplays).catch(() => {});
    window.electronAPI.listWindows?.().then(setWindows).catch(() => {});

    const handleOpenMenu = (e: Event) => {
      const customEvent = e as CustomEvent<{ x: number; y: number; variant?: 'legacy' | 'preview' }>;
      setMenuVariant(customEvent.detail?.variant === 'preview' ? 'preview' : 'legacy');
      setMenuPos({ x: customEvent.detail.x, y: customEvent.detail.y });
      window.electronAPI.listWindows?.().then(setWindows).catch(() => {});
    };
    window.addEventListener('open-source-menu', handleOpenMenu);
    return () => window.removeEventListener('open-source-menu', handleOpenMenu);
  }, []);

  if (!activeScene) {
    return <div className="p-4 text-slate-400 text-sm">{t('Select a preset first.')}</div>;
  }

  const handleAddCamera = (device: CameraDevice) => {
    const newId = uuidv4();
    let crop = { left: 0, right: 0, top: 0, bottom: 0 };
    
    const nameLower = device.name.toLowerCase();
    const flipX = false;

    if (nameLower.includes("manycam")) {
      crop = { left: 0, right: 0, top: 59, bottom: 60 };
    }
    
    dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: { id: newId, type: 'camera', name: device.name, deviceId: device.id, deviceName: device.name, visible: true, locked: false, zIndex: 0, opacity: 1, flipX, transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 }, crop } as any } });
    onSelectSource(newId);
  };

  const handleAddDisplay = (device: DisplayDevice) => {
    const newId = uuidv4();
    dispatch({ type: 'ADD_SOURCE', payload: { sceneId: activeScene.id, source: { id: newId, type: 'screen', name: device.name, displayId: device.id, captureMode: 'display', visible: true, locked: false, zIndex: 0, opacity: 1, transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 }, crop: { left: 0, right: 0, top: 0, bottom: 0 } } } });
    onSelectSource(newId);
  };

  const handleAddWindow = (win: { id: string; name: string }) => {
    const newId = uuidv4();
    dispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: newId,
          type: 'screen',
          name: win.name,
          displayId: win.id,
          captureMode: 'window',
          windowSourceId: win.id,
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 }
        }
      }
    });
    onSelectSource(newId);
  };

  const handleAddScreenArea = async () => {
    const res = await window.electronAPI.selectScreenArea?.();
    if (!res) return;
    const newId = uuidv4();
    dispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: newId,
          type: 'screen',
          name: `Custom Area (${res.widthPx}×${res.heightPx})`,
          displayId: res.displayId,
          captureMode: 'area',
          areaNorm: res.areaNorm,
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 }
        }
      }
    });
    onSelectSource(newId);
  };

  const handleAddImage = async () => {
    const filePath = await window.electronAPI.selectImageFile();
    if (filePath) {
      const fileName = filePath.split(/[/\\]/).pop() || 'Image';
      const newId = uuidv4();
      dispatch({
        type: 'ADD_SOURCE',
        payload: {
          sceneId: activeScene.id,
          source: {
            id: newId,
            type: 'image',
            name: fileName,
            filePath,
            visible: true,
            locked: false,
            zIndex: 0,
            opacity: 1,
            transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
            crop: { left: 0, right: 0, top: 0, bottom: 0 }
          }
        }
      });
      onSelectSource(newId);
    }
  };

  const handleAddPdf = async () => {
    const filePath = await window.electronAPI.selectDocumentFile();
    if (filePath) {
      const fileName = filePath.split(/[/\\]/).pop() || 'PDF Document';
      const newId = uuidv4();
      
      dispatch({ 
        type: 'ADD_SOURCE', 
        payload: { 
          sceneId: activeScene.id, 
          source: { 
            id: newId, 
            type: 'pdf', 
            name: fileName, 
            file: filePath, 
            currentPage: 1, 
            totalPages: 1, 
            scrollOffset: 0, 
            visible: true, 
            locked: false, 
            zIndex: 10, 
            opacity: 1, 
            zoom: 1.5,
            transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 }, 
            crop: { left: 0, right: 0, top: 0, bottom: 0 } 
          } 
        } 
      });
      
      onSelectSource(newId);
    }
  };

  const handleAddPowerPoint = async () => {
    const filePath = await (window as any).electronAPI.selectPowerPointFile();
    if (filePath) {
      const fileName = filePath.split(/[/\\]/).pop() || 'PowerPoint Presentation';
      const newId = uuidv4();
      dispatch({ 
        type: 'ADD_SOURCE', 
        payload: { 
          sceneId: activeScene.id, 
          source: { 
            id: newId, 
            type: 'powerpoint', 
            name: fileName, 
            file: filePath, 
            visible: true, 
            locked: false, 
            zIndex: 10, 
            opacity: 1, 
            transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 }, 
            crop: { left: 10, right: 10, top: 48, bottom: 10 } 
          }  
        } 
      });
      onSelectSource(newId);
    }
  };

  const extractYouTubeId = (rawUrl: string): string | null => {
    try {
      const trimmed = rawUrl.trim();
      if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      if (url.hostname.includes('youtu.be')) {
        return url.pathname.split('/').filter(Boolean)[0] || null;
      }
      const vParam = url.searchParams.get('v');
      if (vParam) return vParam;
      const parts = url.pathname.split('/').filter(Boolean);
      if (['embed', 'live', 'shorts', 'v'].includes(parts[0]) && parts[1]) {
        return parts[1];
      }
    } catch {}
    return null;
  };

  const handleConfirmAddYouTube = (e: React.FormEvent) => {
    e.preventDefault();
    const videoId = extractYouTubeId(youtubeUrlInput);
    if (!videoId) {
      setYoutubeError('Please enter a valid YouTube URL or 11-character video ID.');
      return;
    }
    const newId = uuidv4();
    dispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: newId,
          type: 'youtube',
          name: `YouTube (${videoId})`,
          url: youtubeUrlInput.trim(),
          videoId,
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 }
        }
      }
    });
    onSelectSource(newId);
    setYoutubeUrlInput('');
    setYoutubeError('');
    setShowYoutubeModal(false);
  };

  const handleConfirmAddWeb = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = webUrlInput.trim();
    if (!trimmed) {
      setWebError('Please enter a website URL.');
      return;
    }
    const withScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed) ? trimmed : `https://${trimmed}`;
    let parsed: URL;
    try {
      parsed = new URL(withScheme);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      setWebError('Please enter a valid http:// or https:// URL.');
      return;
    }
    const newId = uuidv4();
    dispatch({
      type: 'ADD_SOURCE',
      payload: {
        sceneId: activeScene.id,
        source: {
          id: newId,
          type: 'web',
          name: parsed.hostname || 'Web Source',
          url: parsed.toString(),
          visible: true,
          locked: false,
          zIndex: 0,
          opacity: 1,
          transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
          crop: { left: 0, right: 0, top: 0, bottom: 0 }
        }
      }
    });
    onSelectSource(newId);
    setWebUrlInput('');
    setWebError('');
    setShowWebModal(false);
  };



  const toggleVisibility = (source: SceneSource, e: React.MouseEvent) => {
    e.stopPropagation();
    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: source.id, updates: { visible: !source.visible } } });
  };

  const toggleLock = (source: SceneSource, e: React.MouseEvent) => {
    e.stopPropagation();
    dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: source.id, updates: { locked: !source.locked } } });
  };

  const removeSourcesWithUndo = (sourcesToRemove: SceneSource[], label: string) => {
    if (sourcesToRemove.length === 0) return;
    const snapshots = sourcesToRemove.map((s) => JSON.parse(JSON.stringify(s)) as SceneSource);
    const removedIds = new Set(snapshots.map((s) => s.id));
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setLastRemoved({ sceneId: activeScene.id, kind: 'remove', sources: snapshots, label });
    undoTimerRef.current = window.setTimeout(() => {
      setLastRemoved(null);
    }, 12000);
    snapshots.forEach((s) => {
      dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: s.id } });
    });
    if (selectedSourceId && removedIds.has(selectedSourceId)) {
      onSelectSource(null);
    }
  };

  const applySplitScreen = (layout: SplitScreenLayoutType, label: string) => {
    const result = computeSplitScreenLayout(activeScene.sources, layout);
    if (result.warnings.length > 0) {
      setSourceNotice(result.warnings.join(' '));
    } else {
      setSourceNotice(null);
    }
    if (result.patches.length === 0) return;

    const affectedIds = new Set(result.patches.map((p) => p.sourceId));
    const prevPatches = activeScene.sources
      .filter((s) => affectedIds.has(s.id))
      .map((s) => ({
        sourceId: s.id,
        transform: { ...s.transform },
        layoutSlot: s.layoutSlot ? { ...s.layoutSlot } : null,
        crop: { ...s.crop },
      }));

    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    setLastRemoved({ sceneId: activeScene.id, kind: 'layout', patches: prevPatches, label });
    undoTimerRef.current = window.setTimeout(() => {
      setLastRemoved(null);
    }, 12000);

    dispatch({
      type: 'APPLY_SOURCE_PATCHES',
      payload: { sceneId: activeScene.id, patches: result.patches },
    });
  };

  const handleUndoRemove = () => {
    if (!lastRemoved) return;
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    if (lastRemoved.kind === 'remove') {
      dispatch({
        type: 'RESTORE_SOURCES',
        payload: { sceneId: lastRemoved.sceneId, sources: lastRemoved.sources },
      });
      if (lastRemoved.sources.length === 1 && lastRemoved.sceneId === activeScene.id) {
        onSelectSource(lastRemoved.sources[0].id);
      }
    } else {
      dispatch({
        type: 'APPLY_SOURCE_PATCHES',
        payload: { sceneId: lastRemoved.sceneId, patches: lastRemoved.patches },
      });
    }
    setLastRemoved(null);
  };

  const getSourceMenuIcon = (source: SceneSource) => {
    switch (source.type) {
      case 'camera':
        return <Video className="text-[#0088FF]" />;
      case 'screen':
        return <Monitor className="text-[#0088FF]" />;
      case 'image':
        return <ImageIcon className="text-emerald-500" />;
      case 'pdf':
        return <FileText className="text-red-500" />;
      case 'powerpoint':
        return <Presentation className="text-orange-500" />;
      case 'youtube':
        return <PlaySquare className="text-red-600" />;
      case 'web':
        return <Link2 className="text-[#0066FF]" />;
      case 'text':
        return <Type className="text-slate-500" />;
      default:
        return <Palette className="text-indigo-500" />;
    }
  };

  const deleteSource = (sourceId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const target = activeScene.sources.find((s) => s.id === sourceId);
    if (target) {
      removeSourcesWithUndo([target], target.name);
    }
  };

  const reorder = (sourceId: string, direction: 'up' | 'down', e: React.MouseEvent) => {
    e.stopPropagation();
    dispatch({ type: 'REORDER_SOURCE', payload: { sceneId: activeScene.id, sourceId, direction } });
  };

  const sortedSources = [...activeScene.sources].filter(s => s.type !== 'lower-third').sort((a, b) => b.zIndex - a.zIndex);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setMenuVariant('legacy');
    setMenuPos({ x: e.clientX, y: e.clientY });
  };

  // Placeholder menu items are hidden from the UI while keeping their definitions intact.
  const addSubmenuItems: ContextMenuItem[] = [
    {
      id: 'cat-media',
      label: t('MEDIA'),
      type: 'category'
    },
    {
      id: 'images',
      label: t('Images & Videos'),
      icon: <ImageIcon className="text-emerald-500" />,
      showChevron: true,
      onClick: handleAddImage
    },
    {
      id: 'powerpoint',
      label: t('PowerPoint'),
      icon: <Presentation className="text-orange-500" />,
      showChevron: true,
      onClick: handleAddPowerPoint
    },
    {
      id: 'pdf',
      label: t('PDF'),
      icon: <FileText className="text-red-500" />,
      showChevron: true,
      onClick: handleAddPdf
    },
    { id: 'sep-media', label: '-', type: 'separator' },
    {
      id: 'cat-live',
      label: t('LIVE INPUTS'),
      type: 'category'
    },
    {
      id: 'ndi',
      label: t('NDI® Input'),
      icon: <Network className="text-slate-400" />,
      badge: t('Coming soon'),
      disabled: true,
    },
    {
      id: 'mobile',
      label: t('Mobile Device'),
      icon: <Smartphone className="text-slate-400" />,
      badge: t('Coming soon'),
      disabled: true,
    },
    {
      id: 'ip-cameras',
      label: t('IP Cameras'),
      icon: <Video className="text-[#0066FF]" />,
      items: [{
        id: 'ip-add-url',
        label: t('Add IP Camera Stream URL...'),
        onClick: () => {
          setWebError('');
          setWebUrlInput('http://');
          setShowWebModal(true);
        }
      }]
    },
    {
      id: 'cameras',
      label: t('Cameras'),
      icon: <Video className="text-[#0088FF]" />,
      items: cameras.length ? cameras.map(c => ({
        id: c.id,
        label: c.name,
        onClick: () => handleAddCamera(c)
      })) : [{ id: 'no-cam', label: t('No cameras found') }]
    },
    {
      id: 'desktop',
      label: t('Desktop'),
      icon: <Monitor className="text-[#0088FF]" />,
      items: [
        {
          id: 'desktop-area',
          label: t('Custom Area...'),
          onClick: () => { void handleAddScreenArea(); }
        },
        {
          id: 'desktop-windows',
          label: t('App Window'),
          items: windows.length
            ? windows.map(w => ({
                id: `win-${w.id}`,
                label: w.name,
                onClick: () => handleAddWindow(w)
              }))
            : [{ id: 'no-win', label: t('No windows found') }]
        },
        { id: 'sep-desktop-disp', label: '-', type: 'separator' as const },
        ...(displays.length
          ? displays.map(d => ({
              id: d.id,
              label: d.name,
              onClick: () => handleAddDisplay(d)
            }))
          : [{ id: 'no-disp', label: t('No displays found') }])
      ]
    },
    { id: 'sep-live', label: '-', type: 'separator' },
    {
      id: 'cat-streaming',
      label: t('STREAMING'),
      type: 'category'
    },
    {
      id: 'youtube',
      label: t('YouTube URL'),
      icon: <PlaySquare className="text-red-600" />,
      showChevron: true,
      onClick: () => {
        setYoutubeError('');
        setYoutubeUrlInput('');
        setShowYoutubeModal(true);
      }
    },
    {
      id: 'web',
      label: t('Web Source URL'),
      icon: <Link2 className="text-[#0066FF]" />,
      showChevron: true,
      onClick: () => {
        setWebError('');
        setWebUrlInput('');
        setShowWebModal(true);
      }
    },
    {
      id: 'rtmp',
      label: t('RTMP Servers'),
      icon: <Radio className="text-slate-400" />,
      badge: t('Coming soon'),
      disabled: true,
    },
    {
      id: 'game',
      label: t('Game'),
      icon: <Gamepad2 className="text-slate-400" />,
      badge: t('Coming soon'),
      disabled: true,
    },
    { id: 'sep-streaming', label: '-', type: 'separator' },
    {
      id: 'cat-other',
      label: t('OTHER'),
      type: 'category'
    },
    {
      id: 'color',
      label: t('Color Source'),
      icon: <Palette className="text-indigo-500" />,
      items: [{
        id: 'solid-color',
        label: t('Solid Color'),
        onClick: () => setShowColorModal(true)
      }]
    }
  ];

  const onScreenSources = [...activeScene.sources].sort((a, b) => b.zIndex - a.zIndex);

  const removeSubmenuItems: ContextMenuItem[] = onScreenSources.length > 0
    ? [
        {
          id: 'cat-on-screen',
          label: t('ON SCREEN NOW'),
          type: 'category'
        },
        ...onScreenSources.map((src) => ({
          id: `remove-${src.id}`,
          label: src.name,
          icon: getSourceMenuIcon(src),
          onClick: () => removeSourcesWithUndo([src], src.name)
        })),
        { id: 'sep-remove-all', label: '-', type: 'separator' },
        {
          id: 'remove-all',
          label: t('Remove all…'),
          icon: <Trash2 className="text-red-500" />,
          onClick: () => setConfirmRemoveAll(true)
        }
      ]
    : [
        {
          id: 'no-on-screen',
          label: t('Nothing on screen'),
          disabled: true
        }
      ];

  const unlockedVisibleCount = activeScene.sources.filter((s) => s.visible && !s.locked).length;
  const splitDisabled = unlockedVisibleCount < 2;

  const splitScreenSubmenuItems: ContextMenuItem[] = [
    {
      id: 'cat-split-layout',
      label: t('LAYOUT'),
      type: 'category'
    },
    {
      id: 'split-side-by-side',
      label: t('Side by side'),
      badge: '50 / 50',
      icon: <Columns2 className="text-[#0088FF] dark:text-[#00C4CC]" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('side-by-side', t('Side by side'))
    },
    {
      id: 'split-top-bottom',
      label: t('Top and bottom'),
      badge: '50 / 50',
      icon: <Rows2 className="text-[#0088FF] dark:text-[#00C4CC]" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('top-bottom', t('Top and bottom'))
    },
    {
      id: 'split-pip',
      label: t('Picture in picture'),
      badge: t('Corner'),
      icon: <PictureInPicture2 className="text-[#0088FF] dark:text-[#00C4CC]" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('pip', t('Picture in picture'))
    },
    {
      id: 'split-main-sidebar',
      label: t('Main and sidebar'),
      badge: '70 / 30',
      icon: <PanelRight className="text-[#0088FF] dark:text-[#00C4CC]" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('main-sidebar', t('Main and sidebar'))
    },
    {
      id: 'split-grid',
      label: t('Grid'),
      badge: t('Up to 4'),
      icon: <LayoutGrid className="text-[#0088FF] dark:text-[#00C4CC]" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('grid', t('Grid'))
    },
    { id: 'sep-split-swap', label: '-', type: 'separator' },
    {
      id: 'split-swap',
      label: t('Swap positions'),
      icon: <ArrowLeftRight className="text-slate-600 dark:text-slate-300" />,
      disabled: splitDisabled,
      onClick: () => applySplitScreen('swap', t('Swap positions'))
    }
  ];

  // Pre-Stage-1 flat menu used by the Presets panel ("Add new layer" / Sources panel)
  const legacyMenuItems: ContextMenuItem[] = [
    ...addSubmenuItems,
    { id: 'sep-other', label: '-', type: 'separator' },
    {
      id: 'manage',
      label: t('Manage Layers'),
      icon: <Layers className="text-slate-600 dark:text-slate-300" />,
      items: [{
        id: 'clear',
        label: t('Clear all layers'),
        onClick: () => {
          activeScene.sources.forEach((s) => {
            dispatch({ type: 'REMOVE_SOURCE', payload: { sceneId: activeScene.id, sourceId: s.id } });
          });
          onSelectSource(null);
        }
      }]
    },
    {
      id: 'props',
      label: t('Properties'),
      icon: <Settings className="text-slate-600 dark:text-slate-300" />,
      showChevron: true,
      onClick: () => {
        if (selectedSourceId) {
          window.dispatchEvent(new CustomEvent('mystudio-open-sidebar-tab', { detail: 'effects' }));
        } else {
          setSourceNotice(t('Select a layer first to view its properties.'));
        }
      }
    }
  ];

  // Preview canvas right-click menu: Add, Remove, Split screen, Manage Layers, Properties.
  const previewMenuItems: ContextMenuItem[] = [
    {
      id: 'add',
      label: t('Add'),
      icon: <PlusSquare className="text-[#0088FF] dark:text-[#00C4CC]" />,
      items: addSubmenuItems
    },
    {
      id: 'remove',
      label: t('Remove'),
      icon: <Trash2 className="text-red-500" />,
      items: removeSubmenuItems
    },
    {
      id: 'split-screen',
      label: t('Split screen'),
      icon: <Columns2 className="text-[#0088FF] dark:text-[#00C4CC]" />,
      items: splitScreenSubmenuItems
    },
    { id: 'sep-manage', label: '-', type: 'separator' },
    {
      id: 'manage',
      label: t('Manage Layers'),
      icon: <Layers className="text-slate-600 dark:text-slate-300" />,
      items: [{
        id: 'clear',
        label: t('Clear all layers'),
        onClick: () => setConfirmRemoveAll(true)
      }]
    },
    {
      id: 'props',
      label: t('Properties'),
      icon: <Settings className="text-slate-600 dark:text-slate-300" />,
      onClick: () => {
        if (selectedSourceId) {
          window.dispatchEvent(new CustomEvent('mystudio-open-properties', { detail: selectedSourceId }));
        } else if (activeScene.sources.length > 0) {
          const topSource = [...activeScene.sources].sort((a, b) => b.zIndex - a.zIndex)[0];
          onSelectSource(topSource.id);
          window.dispatchEvent(new CustomEvent('mystudio-open-properties', { detail: topSource.id }));
        } else {
          setSourceNotice(t('Select a layer first to view its properties.'));
        }
      }
    }
  ];
  const menuItems: ContextMenuItem[] = menuVariant === 'preview' ? previewMenuItems : legacyMenuItems;

  return (
    <div 
      className="p-4 flex flex-col h-full bg-white relative"
      onContextMenu={handleContextMenu}
    >
      <div className="flex justify-between items-center mb-4">
        <div className="flex items-center gap-1.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="p-1 -ml-1 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-[#252830] transition-colors cursor-pointer"
              title="Back to Presets"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <h2 className="text-slate-700 dark:text-slate-200 font-bold tracking-wide text-sm">SOURCES &amp; LAYERS</h2>
        </div>
        <button 
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setMenuVariant('legacy');
            setMenuPos({ x: rect.left, y: rect.bottom });
          }}
          className="text-xs text-[#00B4FF] font-semibold hover:text-blue-500 transition-colors flex items-center"
        >
          <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" /></svg>
          Add layer
        </button>
      </div>

      {menuPos && (
        <ContextMenu
          x={menuPos.x}
          y={menuPos.y}
          items={menuItems}
          onClose={() => setMenuPos(null)}
        />
      )}

      {sourceNotice && (
        <div className="mb-3 px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
          <span>{sourceNotice}</span>
          <button
            type="button"
            onClick={() => setSourceNotice(null)}
            className="text-[10px] font-semibold underline shrink-0 cursor-pointer"
          >
            {t('Dismiss')}
          </button>
        </div>
      )}

      {confirmRemoveAll && createPortal(
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[10000] flex items-center justify-center p-4"
          onMouseDown={() => setConfirmRemoveAll(false)}
        >
          <div
            className="bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] rounded-xl shadow-2xl w-full max-w-[340px] p-4 space-y-3"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <h3 className="text-[13px] font-semibold text-slate-800 dark:text-slate-100">
              {t('Remove all items from screen?')}
            </h3>
            <p className="text-[12px] text-slate-600 dark:text-slate-300">
              {t('This clears the current preset screen. Files on disk will not be deleted, and you can undo right after.')}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmRemoveAll(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const toClear = [...activeScene.sources];
                  setConfirmRemoveAll(false);
                  removeSourcesWithUndo(toClear, t(`${toClear.length} items`));
                }}
                className="px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11.5px] font-semibold cursor-pointer"
              >
                {t('Remove all')}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {lastRemoved && createPortal(
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-[10001] flex items-center gap-3 px-4 py-2 rounded-lg bg-[#1B1D21] text-slate-100 border border-[#2F333B] shadow-2xl text-[12px]"
        >
          <span className="truncate max-w-[260px]">
            {lastRemoved.kind === 'remove' ? t('Removed') : t('Applied')} <strong>{lastRemoved.label}</strong>
          </span>
          <button
            type="button"
            onClick={handleUndoRemove}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0088FF] hover:bg-[#0077E6] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] font-semibold text-[11.5px] cursor-pointer shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
            {t('Undo')}
          </button>
          <button
            type="button"
            onClick={() => {
              if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
              setLastRemoved(null);
            }}
            className="text-slate-400 hover:text-white text-[11px] cursor-pointer shrink-0"
            aria-label={t('Dismiss')}
          >
            ✕
          </button>
        </div>,
        document.body
      )}

      {showColorModal && createPortal(
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[10000] flex items-center justify-center p-4"
          onMouseDown={() => setShowColorModal(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const newId = uuidv4();
              dispatch({
                type: 'ADD_SOURCE',
                payload: {
                  sceneId: activeScene.id,
                  source: {
                    id: newId,
                    type: 'color',
                    name: `Color (${colorInput})`,
                    color: colorInput,
                    visible: true,
                    locked: false,
                    zIndex: activeScene.sources.length,
                    opacity: 1,
                    transform: { x: 0, y: 0, width: 1920, height: 1080, rotation: 0 },
                    crop: { left: 0, right: 0, top: 0, bottom: 0 },
                  } as any,
                },
              });
              onSelectSource(newId);
              setShowColorModal(false);
            }}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-[300px] rounded-xl bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-2xl p-4 space-y-3"
          >
            <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">{t('Add Solid Color Layer')}</h3>
            <div className="flex items-center gap-3">
              <input
                type="color"
                value={colorInput}
                onChange={(e) => setColorInput(e.target.value)}
                className="w-10 h-10 rounded cursor-pointer border-0 bg-transparent"
              />
              <input
                type="text"
                value={colorInput}
                onChange={(e) => setColorInput(e.target.value)}
                className="flex-1 h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] text-xs font-mono text-slate-800 dark:text-slate-100"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowColorModal(false)}
                className="px-3 py-1.5 rounded-lg text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-[#252830] cursor-pointer"
              >
                {t('Cancel')}
              </button>
              <button
                type="submit"
                className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#00B4FF] text-white hover:opacity-90 cursor-pointer"
              >
                {t('Add Layer')}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {showYoutubeModal && createPortal(
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[10000] flex items-center justify-center p-4 animate-backdrop-in"
          onMouseDown={() => setShowYoutubeModal(false)}
        >
          <form
            onSubmit={handleConfirmAddYouTube}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-[340px] rounded-xl bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-2xl p-4 space-y-3 animate-modal-in"
          >
            <div className="flex items-center gap-2">
              <PlaySquare className="w-4 h-4 text-red-600 shrink-0" />
              <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">Add YouTube URL</h3>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Paste a YouTube watch, live, short, or share URL to play it inside this preset.
            </p>
            <div>
              <input
                autoFocus
                type="text"
                value={youtubeUrlInput}
                onChange={(e) => {
                  setYoutubeUrlInput(e.target.value);
                  if (youtubeError) setYoutubeError('');
                }}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] text-[12px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC]"
              />
              {youtubeError && (
                <p className="text-[10.5px] text-red-500 mt-1">{youtubeError}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowYoutubeModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#0088FF] hover:bg-[#0077E6] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] text-[11.5px] font-semibold cursor-pointer"
              >
                Add Video
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      {showWebModal && createPortal(
        <div
          className="fixed inset-0 bg-black/50 backdrop-blur-[2px] z-[10000] flex items-center justify-center p-4 animate-backdrop-in"
          onMouseDown={() => setShowWebModal(false)}
        >
          <form
            onSubmit={handleConfirmAddWeb}
            onMouseDown={(e) => e.stopPropagation()}
            className="w-[340px] rounded-xl bg-white dark:bg-[#1B1D21] border border-slate-200 dark:border-[#2A2D34] shadow-2xl p-4 space-y-3 animate-modal-in"
          >
            <div className="flex items-center gap-2">
              <Link2 className="w-4 h-4 text-[#0066FF] shrink-0" />
              <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white">Add Web Source URL</h3>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Enter any webpage or overlay URL (supports transparent browser widgets).
            </p>
            <div>
              <input
                autoFocus
                type="text"
                value={webUrlInput}
                onChange={(e) => {
                  setWebUrlInput(e.target.value);
                  if (webError) setWebError('');
                }}
                placeholder="https://example.com"
                className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-[#2F333B] bg-white dark:bg-[#23262B] text-[12px] text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:border-[#0088FF] dark:focus:border-[#00C4CC]"
              />
              {webError && (
                <p className="text-[10.5px] text-red-500 mt-1">{webError}</p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowWebModal(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#2F333B] text-[11.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#252830] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-[#0088FF] hover:bg-[#0077E6] dark:bg-[#00C4CC] dark:hover:bg-[#00AEB5] text-white dark:text-[#111315] text-[11.5px] font-semibold cursor-pointer"
              >
                Add Web Source
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}

      <div className="flex-1 overflow-y-auto space-y-1 pr-1">
        {sortedSources.length === 0 ? (
          <div className="text-sm text-slate-400 italic text-center mt-8">No layers in this preset.</div>
        ) : sortedSources.map(source => (
          <div key={source.id} className="flex flex-col">
            <div 
              onClick={() => onSelectSource(source.id)}
              className={`group flex items-center px-3 py-2.5 rounded-md cursor-pointer transition-colors border ${
                selectedSourceId === source.id 
                  ? 'bg-[#F2F7F9] border-[#00B4FF] shadow-sm' 
                  : 'bg-white border-transparent hover:bg-slate-50'
              }`}
            >
              {/* Toggles */}
              <button onClick={(e) => toggleVisibility(source, e)} className={`w-6 flex justify-center mr-1 ${source.visible ? 'text-slate-600 hover:text-[#00B4FF]' : 'text-slate-300'}`}>
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
              </button>
              <button onClick={(e) => toggleLock(source, e)} className={`w-6 flex justify-center mr-2 ${source.locked ? 'text-[#00B4FF]' : 'text-slate-300 group-hover:text-slate-400'}`}>
                {source.locked ? '🔒' : '🔓'}
              </button>

              <span className={`flex-1 text-sm truncate font-medium ${selectedSourceId === source.id ? 'text-[#00B4FF]' : 'text-slate-700'}`}>{source.name}</span>

              {/* Actions (visible on hover) */}
              <div className="opacity-0 group-hover:opacity-100 flex space-x-0.5 transition-opacity bg-slate-50/90 rounded px-1">
                <button onClick={(e) => reorder(source.id, 'up', e)} className="text-slate-400 hover:text-[#00B4FF] p-1"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 15l7-7 7 7" /></svg></button>
                <button onClick={(e) => reorder(source.id, 'down', e)} className="text-slate-400 hover:text-[#00B4FF] p-1"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" /></svg></button>
                <button onClick={(e) => deleteSource(source.id, e)} className="text-slate-400 hover:text-red-500 p-1"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M6 18L18 6M6 6l12 12" /></svg></button>
              </div>
            </div>
            
            {source.type === 'pdf' && selectedSourceId === source.id && (
              <div className="flex items-center justify-between px-3 py-2 bg-slate-100 border-x border-b border-[#00B4FF]/30 rounded-b-md mb-1 -mt-1 text-xs text-slate-600 shadow-sm">
                 <button 
                   disabled={!source.currentPage || source.currentPage <= 1} 
                   onClick={() => dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: source.id, updates: { currentPage: (source.currentPage || 1) - 1 } } })}
                   className="px-2 py-1 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed">Previous Page</button>
                 <span className="font-medium">Page {source.currentPage || 1} / {source.totalPages || 1}</span>
                 <button 
                   disabled={!source.totalPages || (source.currentPage || 1) >= source.totalPages} 
                   onClick={() => dispatch({ type: 'UPDATE_SOURCE', payload: { sceneId: activeScene.id, sourceId: source.id, updates: { currentPage: (source.currentPage || 1) + 1 } } })}
                   className="px-2 py-1 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed">Next Page</button>
              </div>
            )}
          </div>
        ))}
      </div>
      
    </div>
  );
};

