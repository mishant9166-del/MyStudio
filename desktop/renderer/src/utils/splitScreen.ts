import type { Crop, LayoutSlot, SceneSource, Transform } from '../../../../shared/types';

export const SPLIT_LOGICAL_WIDTH = 1920;
export const SPLIT_LOGICAL_HEIGHT = 1080;

export type SplitScreenLayoutType =
  | 'side-by-side'
  | 'top-bottom'
  | 'pip'
  | 'main-sidebar'
  | 'grid'
  | 'swap';

export interface SplitScreenSourcePatch {
  sourceId: string;
  transform: Transform;
  layoutSlot?: LayoutSlot | null;
  crop?: Crop;
}

export interface SplitScreenResult {
  patches: SplitScreenSourcePatch[];
  warnings: string[];
  skippedLockedCount: number;
  unplacedCount: number;
}

interface SlotRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

function fitRectPreservingAspect(source: SceneSource, slot: SlotRect): Transform {
  const srcW = source.transform.width > 0 ? source.transform.width : SPLIT_LOGICAL_WIDTH;
  const srcH = source.transform.height > 0 ? source.transform.height : SPLIT_LOGICAL_HEIGHT;
  const srcAr = srcW / srcH;
  const slotAr = slot.width / slot.height;

  let width: number;
  let height: number;
  if (slotAr > srcAr) {
    height = slot.height;
    width = height * srcAr;
  } else {
    width = slot.width;
    height = width / srcAr;
  }

  return {
    x: slot.x + (slot.width - width) / 2,
    y: slot.y + (slot.height - height) / 2,
    width,
    height,
    rotation: source.transform.rotation || 0,
  };
}

function getSlotsForLayout(layout: Exclude<SplitScreenLayoutType, 'swap'>, count: number): SlotRect[] {
  const W = SPLIT_LOGICAL_WIDTH;
  const H = SPLIT_LOGICAL_HEIGHT;

  switch (layout) {
    case 'side-by-side':
      return [
        { x: 0, y: 0, width: W / 2, height: H },
        { x: W / 2, y: 0, width: W / 2, height: H },
      ];
    case 'top-bottom':
      return [
        { x: 0, y: 0, width: W, height: H / 2 },
        { x: 0, y: H / 2, width: W, height: H / 2 },
      ];
    case 'pip':
      return [
        { x: 0, y: 0, width: W, height: H },
        { x: W - Math.round(W * 0.26) - 36, y: H - Math.round(H * 0.26) - 36, width: Math.round(W * 0.26), height: Math.round(H * 0.26) },
      ];
    case 'main-sidebar': {
      const mainW = Math.round(W * 0.7); // 1344
      return [
        { x: 0, y: 0, width: mainW, height: H },
        { x: mainW, y: 0, width: W - mainW, height: H },
      ];
    }
    case 'grid': {
      if (count <= 2) {
        return [
          { x: 0, y: 0, width: W / 2, height: H },
          { x: W / 2, y: 0, width: W / 2, height: H },
        ];
      }
      return [
        { x: 0, y: 0, width: W / 2, height: H / 2 },
        { x: W / 2, y: 0, width: W / 2, height: H / 2 },
        { x: 0, y: H / 2, width: W / 2, height: H / 2 },
        { x: W / 2, y: H / 2, width: W / 2, height: H / 2 },
      ];
    }
  }
}

function getEffectiveSlot(source: SceneSource): SlotRect {
  if (
    source.layoutSlot &&
    source.layoutSlot.width > 0 &&
    source.layoutSlot.height > 0
  ) {
    return {
      x: source.layoutSlot.x,
      y: source.layoutSlot.y,
      width: source.layoutSlot.width,
      height: source.layoutSlot.height,
    };
  }
  return {
    x: source.transform.x,
    y: source.transform.y,
    width: source.transform.width,
    height: source.transform.height,
  };
}

/**
 * Pure split-screen layout calculator for Studio sources.
 * - Never stretches, hides, or removes any source silently.
 * - Leaves locked layers untouched and reports them in `warnings`.
 * - Warns when there are more items than the layout's slot limit (max 4 for Grid, 2 for others).
 */
export function computeSplitScreenLayout(
  sources: SceneSource[],
  layout: SplitScreenLayoutType
): SplitScreenResult {
  const visible = sources.filter((s) => s.visible);
  const lockedVisible = visible.filter((s) => s.locked);
  const eligible = visible
    .filter((s) => !s.locked)
    .sort((a, b) => b.zIndex - a.zIndex);

  const warnings: string[] = [];
  const skippedLockedCount = lockedVisible.length;

  if (skippedLockedCount > 0) {
    warnings.push(
      `Left ${skippedLockedCount} locked ${skippedLockedCount === 1 ? 'layer' : 'layers'} unchanged.`
    );
  }

  if (eligible.length < 2) {
    warnings.push('Need at least 2 unlocked visible layers for split screen.');
    return { patches: [], warnings, skippedLockedCount, unplacedCount: 0 };
  }

  if (layout === 'swap') {
    const first = eligible[0];
    const second = eligible[1];
    const firstSlot = getEffectiveSlot(first);
    const secondSlot = getEffectiveSlot(second);
    return {
      patches: [
        {
          sourceId: first.id,
          layoutSlot: { ...secondSlot },
          transform: fitRectPreservingAspect(first, secondSlot),
        },
        {
          sourceId: second.id,
          layoutSlot: { ...firstSlot },
          transform: fitRectPreservingAspect(second, firstSlot),
        },
      ],
      warnings,
      skippedLockedCount,
      unplacedCount: Math.max(0, eligible.length - 2),
    };
  }

  const maxSlots = layout === 'grid' ? 4 : 2;
  const slots = getSlotsForLayout(layout, Math.min(eligible.length, maxSlots));
  const placed = eligible.slice(0, slots.length);
  const unplacedCount = Math.max(0, eligible.length - slots.length);

  if (unplacedCount > 0) {
    const noun = unplacedCount === 1 ? 'extra item was' : 'extra items were';
    warnings.push(
      layout === 'grid'
        ? `Grid supports up to 4 items; ${unplacedCount} ${noun} left unchanged.`
        : `This layout arranges the top ${slots.length} unlocked items; ${unplacedCount} ${noun} left unchanged.`
    );
  }

  const patches: SplitScreenSourcePatch[] = placed.map((src, idx) => ({
    sourceId: src.id,
    layoutSlot: { ...slots[idx] },
    transform: fitRectPreservingAspect(src, slots[idx]),
  }));

  return { patches, warnings, skippedLockedCount, unplacedCount };
}
