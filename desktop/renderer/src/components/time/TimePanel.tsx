import React, { useState, useEffect, useRef } from 'react';
import { PanelContainer } from '../ui/PanelComponents';
import { Play, Pause, History, ArrowDown, ArrowUp, ChevronDown, Check } from 'lucide-react';
import { useTime, type TimeStyle } from '../../context/TimeContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  clampSegmentOnLeave,
  formatSegmentTwoDigits,
  hmsSegmentsToMs,
  msToHmsSegments,
  parsePastedTimeToMs,
  pushDigitFromRight,
  stepSegmentValue,
  type HmsSegment,
  type HmsSegments,
} from './timeInputUtils';

// ==========================================
// 1. FLAT SIZE SLIDER (4px track, 14px knob, Size + %)
// ==========================================
interface FlatSizeSliderProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  label?: string;
  className?: string;
}

export const WedgeSlider: React.FC<FlatSizeSliderProps> = ({
  value,
  min = 26,
  max = 150,
  onChange,
  label = 'Size',
  className = '',
}) => {
  const pct = Math.max(0, Math.min(100, Math.round(((value - min) / (max - min)) * 100)));

  return (
    <div className={`flex items-center gap-1.5 w-full min-w-0 select-none ${className}`}>
      <span className="text-[10.5px] font-medium text-[#2B3445] shrink-0">{label}</span>
      <div className="relative flex-1 min-w-0 h-4 flex items-center">
        <div className="w-full h-[3px] rounded-full bg-[#E2E6EE] overflow-hidden pointer-events-none">
          <div className="h-full bg-[#4DB2F8]" style={{ width: `${pct}%` }} />
        </div>
        <div
          className="absolute w-[11px] h-[11px] rounded-full bg-[#4DB2F8] border-[1.5px] border-white shadow-sm pointer-events-none -translate-x-1/2 top-1/2 -translate-y-1/2"
          style={{ left: `${pct}%` }}
        />
        <input
          type="range"
          min={min}
          max={max}
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          aria-label={label}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer focus-visible:opacity-100 focus-visible:outline-none"
        />
      </div>
      <span className="text-[10.5px] font-medium text-[#5A6578] tabular-nums w-7 text-right shrink-0">
        {pct}%
      </span>
    </div>
  );
};

// ==========================================
// 2. SEVEN-SEGMENT SVG DIGIT
// ==========================================
const SEG_MAP: Record<string, boolean[]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true],
};

const SevenSegmentDigit = ({ char, color }: { char: string; color: string }) => {
  const segs = SEG_MAP[char] || [false, false, false, false, false, false, false];
  const unlit = 'transparent';

  return (
    <svg width="10" height="16" viewBox="0 0 10 16" className="overflow-visible">
      <rect x="1.5" y="0.5" width="7" height="1.5" rx="0.3" fill={segs[0] ? color : unlit} />
      <rect x="8" y="1.5" width="1.5" height="5.5" rx="0.3" fill={segs[1] ? color : unlit} />
      <rect x="8" y="8.5" width="1.5" height="5.5" rx="0.3" fill={segs[2] ? color : unlit} />
      <rect x="1.5" y="14" width="7" height="1.5" rx="0.3" fill={segs[3] ? color : unlit} />
      <rect x="0.5" y="8.5" width="1.5" height="5.5" rx="0.3" fill={segs[4] ? color : unlit} />
      <rect x="0.5" y="1.5" width="1.5" height="5.5" rx="0.3" fill={segs[5] ? color : unlit} />
      <rect x="1.5" y="7.2" width="7" height="1.5" rx="0.3" fill={segs[6] ? color : unlit} />
    </svg>
  );
};

export const SevenSegmentTimeDisplay = ({ text = '12:43', color = '#EF5350' }: { text?: string; color?: string }) => {
  const parts = text.split('');
  return (
    <div className="flex items-center justify-center space-x-0.5 select-none">
      {parts.map((ch, idx) => {
        if (ch === ':') {
          return (
            <div key={idx} className="flex flex-col space-y-1 px-0.5">
              <div className="w-1 h-1 rounded-xs" style={{ backgroundColor: color }} />
              <div className="w-1 h-1 rounded-xs" style={{ backgroundColor: color }} />
            </div>
          );
        }
        return <SevenSegmentDigit key={idx} char={ch} color={color} />;
      })}
    </div>
  );
};

// ==========================================
// 3. FLIP TILES DISPLAY (COMPACT)
// ==========================================
export const FlipTilesTimeDisplay = ({ text = '12:43', color = '#EF5350' }: { text?: string; color?: string }) => {
  const parts = text.split('');

  return (
    <div className="flex items-center justify-center space-x-0.5 select-none">
      {parts.map((ch, idx) => {
        if (ch === ':') {
          return (
            <div key={idx} className="flex flex-col items-center justify-center space-y-1 px-0.5">
              <div className="w-1 h-1 rounded-xs" style={{ backgroundColor: color }} />
              <div className="w-1 h-1 rounded-xs" style={{ backgroundColor: color }} />
            </div>
          );
        }
        return (
          <div 
            key={idx}
            className="w-3.5 h-4.5 rounded-[2px] flex items-center justify-center relative shadow-xs overflow-hidden"
            style={{ backgroundColor: color }}
          >
            {/* Center horizontal divider line */}
            <div className="absolute inset-x-0 top-1/2 h-[1px] bg-black/25 pointer-events-none" />
            <span className="text-white font-mono font-bold leading-none z-10 text-[11px]">
              {ch}
            </span>
          </div>
        );
      })}
    </div>
  );
};

// ==========================================
// 4. COLOR MATH & PRESETS
// ==========================================
function hexToHsl(hex: string): { h: number; s: number; l: number } {
  let c = hex.replace('#', '');
  if (c.length === 3) c = c.split('').map(x => x + x).join('');
  const num = parseInt(c, 16) || 0;
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = ((g - b) / d + (g < b ? 6 : 0)) * 60; break;
      case g: h = ((b - r) / d + 2) * 60; break;
      case b: h = ((r - g) / d + 4) * 60; break;
    }
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

function hslToHex(h: number, s: number, l: number): string {
  s /= 100;
  l /= 100;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

function parseColor(input: string): { baseHex: string; alpha: number; h: number; s: number; l: number } {
  let c = (input || '#00B4FF').trim();
  let alpha = 1;
  let baseHex = '#00B4FF';

  if (c.startsWith('#')) {
    let raw = c.replace('#', '');
    if (raw.length === 8) {
      alpha = parseInt(raw.slice(6, 8), 16) / 255;
      baseHex = `#${raw.slice(0, 6)}`;
    } else if (raw.length === 4) {
      alpha = parseInt(raw[3] + raw[3], 16) / 255;
      baseHex = `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
    } else if (raw.length === 3) {
      baseHex = `#${raw[0]}${raw[0]}${raw[1]}${raw[1]}${raw[2]}${raw[2]}`;
    } else if (raw.length === 6) {
      baseHex = `#${raw}`;
    }
  } else if (c.startsWith('rgba') || c.startsWith('rgb')) {
    const match = c.match(/rgba?\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
    if (match) {
      const r = parseInt(match[1], 10).toString(16).padStart(2, '0');
      const g = parseInt(match[2], 10).toString(16).padStart(2, '0');
      const b = parseInt(match[3], 10).toString(16).padStart(2, '0');
      baseHex = `#${r}${g}${b}`;
      if (match[4] !== undefined) {
        alpha = parseFloat(match[4]);
      }
    }
  }

  const hsl = hexToHsl(baseHex);
  return { baseHex: baseHex.toUpperCase(), alpha: Math.max(0, Math.min(1, alpha)), h: hsl.h, s: hsl.s, l: hsl.l };
}

function formatColorWithAlpha(baseHex: string, alpha: number): string {
  const cleanHex = baseHex.startsWith('#') ? baseHex.slice(1, 7) : baseHex.slice(0, 6);
  if (alpha >= 0.999) {
    return `#${cleanHex}`.toUpperCase();
  }
  const aHex = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0').toUpperCase();
  return `#${cleanHex}${aHex}`;
}

const COLOR_PRESETS = [
  '#FF3700',
  '#000000', 
  '#EF5350', 
  '#E5E5E5', 
  '#FFFFFF', 
  '#9AD5FF', 
  '#97E797', 
  '#FFE69A'  
];

// Clock date format options matching dropdown design
const CLOCK_DATE_OPTIONS = [
  'Do not show',
  'DD/MM/YY',
  'MM/DD/YY',
  'DD/MM/YYYY',
  'MM/DD/YYYY',
];

// ==========================================
// 5. COLOR PICKER POPOVER (COMPACT WITH OPACITY)
// ==========================================
interface ColorPickerPopoverProps {
  color: string;
  onChange: (hex: string) => void;
  onClose: () => void;
  openUpward?: boolean;
}

const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({ color, onChange, openUpward = false }) => {
  const { t } = useLanguage();
  const initial = parseColor(color);
  const [hue, setHue] = useState(initial.h);
  const [alpha, setAlpha] = useState(initial.alpha);
  const [baseColor, setBaseColor] = useState(initial.baseHex);

  useEffect(() => {
    const p = parseColor(color);
    setHue(p.h);
    setAlpha(p.alpha);
    setBaseColor(p.baseHex);
  }, [color]);

  const handleHueChange = (newHue: number) => {
    setHue(newHue);
    const currentHsl = hexToHsl(baseColor);
    const s = currentHsl.s < 10 ? 85 : currentHsl.s;
    const l = currentHsl.l < 10 || currentHsl.l > 90 ? 50 : currentHsl.l;
    const newBase = hslToHex(newHue, s, l);
    setBaseColor(newBase);
    onChange(formatColorWithAlpha(newBase, alpha));
  };

  const handleAlphaChange = (newAlpha: number) => {
    setAlpha(newAlpha);
    onChange(formatColorWithAlpha(baseColor, newAlpha));
  };

  const nativeColorInputRef = useRef<HTMLInputElement>(null);

  const handleNativeColorInput = (e: React.FormEvent<HTMLInputElement>) => {
    const newHex = (e.target as HTMLInputElement).value;
    const p = parseColor(newHex);
    setBaseColor(p.baseHex);
    setHue(p.h);
    onChange(formatColorWithAlpha(p.baseHex, alpha));
  };

  const handlePresetSelect = (presetHex: string) => {
    const p = parseColor(presetHex);
    setBaseColor(p.baseHex);
    setHue(p.h);
    const targetAlpha = presetHex.length === 9 ? p.alpha : alpha;
    setAlpha(targetAlpha);
    onChange(formatColorWithAlpha(p.baseHex, targetAlpha));
  };

  return (
    <div className={`absolute ${openUpward ? 'bottom-8' : 'top-8'} left-0 right-0 z-50 w-full bg-white border border-[#E2E6EE] rounded-xl shadow-xl p-2.5 select-none animate-in fade-in zoom-in-95 duration-100`}>
      {/* Beak / arrow */}
      <div className={`absolute ${openUpward ? '-bottom-1.5 border-b border-r' : '-top-1.5 border-t border-l'} right-6 w-2.5 h-2.5 bg-white border-[#E2E6EE] rotate-45 transform`} />

      {/* Row 1: Header */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-[11px] font-semibold text-slate-700">{t('Color')}</span>
        <div className="flex items-center space-x-1.5">
          <span className="font-mono text-[10px] font-semibold text-slate-600 uppercase tracking-wide">
            {color.toUpperCase()}
          </span>
          <div 
            className="w-6 h-4 rounded-sm shadow-xs border border-black/10 overflow-hidden relative"
            style={{
              backgroundImage: `linear-gradient(${color}, ${color}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
              backgroundSize: '100% 100%, 6px 6px'
            }}
          />
        </div>
      </div>

      {/* Row 2: Hue Slider with Clickable Color Wheel */}
      <div className="flex items-center space-x-1.5 mb-1.5">
        <label 
          className="relative w-3.5 h-3.5 rounded-full shrink-0 shadow-xs border border-black/10 cursor-pointer transition-transform hover:scale-110 active:scale-95 group overflow-hidden"
          style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }}
          title="Click to open system color panel"
        >
          <input 
            ref={nativeColorInputRef}
            type="color"
            value={baseColor.length === 7 ? baseColor : '#00B4FF'}
            onInput={handleNativeColorInput}
            onChange={handleNativeColorInput}
            className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
          />
        </label>
        <div className="relative flex-1 h-3 flex items-center">
          <input 
            type="range"
            min={0}
            max={360}
            value={hue}
            onChange={(e) => handleHueChange(Number(e.target.value))}
            className="w-full h-1.5 rounded-full appearance-none outline-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00B4FF] [&::-webkit-slider-thumb]:shadow-sm [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#00B4FF] [&::-moz-range-thumb]:border-0"
            style={{
              background: 'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)'
            }}
          />
        </div>
      </div>

      {/* Row 3: Opacity / Alpha Slider */}
      <div className="flex items-center space-x-1.5 mb-2">
        <div className="w-3.5 h-3.5 shrink-0" />
        <div className="relative flex-1 h-3 flex items-center">
          <input 
            type="range"
            min={0}
            max={100}
            value={Math.round(alpha * 100)}
            onChange={(e) => handleAlphaChange(Number(e.target.value) / 100)}
            className="w-full h-1.5 rounded-full appearance-none outline-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00B4FF] [&::-webkit-slider-thumb]:shadow-sm [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:h-3 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#00B4FF] [&::-moz-range-thumb]:border-0"
            style={{
              backgroundImage: `linear-gradient(to right, transparent, ${baseColor}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
              backgroundSize: '100% 100%, 6px 6px'
            }}
          />
        </div>
      </div>

      {/* Row 4: 8 Preset Swatches */}
      <div className="grid grid-cols-8 gap-1">
        {COLOR_PRESETS.map((presetHex) => {
          const isSelected = color.toUpperCase() === presetHex.toUpperCase() || baseColor.toUpperCase() === presetHex.toUpperCase();
          return (
            <button
              key={presetHex}
              type="button"
              onClick={() => handlePresetSelect(presetHex)}
              style={{
                backgroundImage: `linear-gradient(${presetHex}, ${presetHex}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                backgroundSize: '100% 100%, 4px 4px'
              }}
              className={`w-4 h-4 rounded-[4px] border shadow-xs transition-transform hover:scale-110 active:scale-95 cursor-pointer ${
                isSelected ? 'ring-2 ring-[#00B4FF] ring-offset-1 border-slate-400' : 'border-black/10'
              }`}
              title={presetHex}
            />
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 6. STYLE DROPDOWN POPOVER (TIGHT & COMPACT)
// ==========================================
interface StyleMenuPopoverProps {
  currentStyle: TimeStyle;
  color: string;
  onSelect: (style: TimeStyle) => void;
  openUpward?: boolean;
}

const StyleMenuPopover: React.FC<StyleMenuPopoverProps> = ({ currentStyle, color, onSelect, openUpward = false }) => {
  return (
    <div className={`absolute ${openUpward ? 'bottom-8' : 'top-8'} left-0 right-0 z-50 w-full bg-white border border-[#E2E6EE] rounded-xl shadow-xl p-1 select-none animate-in fade-in zoom-in-95 duration-100`}>
      {/* Option 1: Digital 7-Segment LED */}
      <div 
        onClick={() => onSelect('digital')}
        className={`py-1.5 px-2 rounded-lg cursor-pointer transition-all flex items-center justify-center mb-1 ${
          currentStyle === 'digital' || currentStyle === 'clean'
            ? 'bg-blue-50/70 border border-[#00B4FF]' 
            : 'bg-slate-50 hover:bg-slate-100 border border-transparent'
        }`}
      >
        <SevenSegmentTimeDisplay text="12:43" color={color} />
      </div>

      {/* Option 2: Flip Tiles */}
      <div 
        onClick={() => onSelect('tiles')}
        className={`py-1.5 px-2 rounded-lg cursor-pointer transition-all flex items-center justify-center ${
          currentStyle === 'tiles' || currentStyle === 'badge-red' || currentStyle === 'badge-dark'
            ? 'bg-blue-50/70 border border-[#00B4FF]' 
            : 'bg-slate-50 hover:bg-slate-100 border border-transparent'
        }`}
      >
        <FlipTilesTimeDisplay text="12:43" color={color} />
      </div>
    </div>
  );
};

// ==========================================
// 6. SEGMENTED TIMER INPUT & STOPWATCH DISPLAY
// ==========================================
const SEGMENTS: HmsSegment[] = ['hh', 'mm', 'ss'];

const StopwatchDisplayBox: React.FC<{ valueMs: number }> = ({ valueMs }) => {
  const seg = msToHmsSegments(valueMs);
  return (
    <div
      data-testid="stopwatch-display"
      aria-label="Stopwatch time"
      className="flex-1 min-w-0 flex items-center border border-[#E2E6EE] rounded-[6px] px-1.5 h-7 bg-white select-none"
    >
      <ArrowUp className="w-3 h-3 text-[#4DB2F8] mr-1 shrink-0" />
      <div className="flex-1 flex items-center justify-center font-mono tabular-nums text-[12px] font-semibold text-[#2B3445] leading-none">
        <span className="w-[19px] text-center">{formatSegmentTwoDigits(seg.hh)}</span>
        <span className="px-[1px] text-[#7A8699]">:</span>
        <span className="w-[19px] text-center">{formatSegmentTwoDigits(seg.mm)}</span>
        <span className="px-[1px] text-[#7A8699]">:</span>
        <span className="w-[19px] text-center">{formatSegmentTwoDigits(seg.ss)}</span>
      </div>
    </div>
  );
};

interface SegmentedTimerInputProps {
  valueMs: number;
  isRunning: boolean;
  onSaveMs: (newMs: number) => void;
  blinkActive: boolean;
}

const SegmentedTimerInput: React.FC<SegmentedTimerInputProps> = ({
  valueMs,
  isRunning,
  onSaveMs,
  blinkActive,
}) => {
  const [activeSeg, setActiveSeg] = useState<HmsSegment | null>(null);
  const [draft, setDraft] = useState<HmsSegments>(() => msToHmsSegments(valueMs));
  const [typedCount, setTypedCount] = useState(0);
  const originalMsRef = useRef<number>(valueMs);
  const skipBlurCommitRef = useRef<boolean>(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const segRefs = useRef<Record<HmsSegment, HTMLButtonElement | null>>({
    hh: null,
    mm: null,
    ss: null,
  });

  useEffect(() => {
    if (activeSeg === null || isRunning) {
      setDraft(msToHmsSegments(valueMs));
    }
  }, [valueMs, activeSeg, isRunning]);

  const commitDraft = (nextDraft: HmsSegments) => {
    const clamped: HmsSegments = {
      hh: clampSegmentOnLeave('hh', nextDraft.hh),
      mm: clampSegmentOnLeave('mm', nextDraft.mm),
      ss: clampSegmentOnLeave('ss', nextDraft.ss),
    };
    setDraft(clamped);
    onSaveMs(hmsSegmentsToMs(clamped));
  };

  const focusSegment = (seg: HmsSegment, currentDraft?: HmsSegments) => {
    if (isRunning) return;
    if (activeSeg === null) {
      originalMsRef.current = valueMs;
      setDraft(msToHmsSegments(valueMs));
    } else if (activeSeg !== seg && currentDraft) {
      const clampedVal = clampSegmentOnLeave(activeSeg, currentDraft[activeSeg]);
      if (clampedVal !== currentDraft[activeSeg]) {
        setDraft({ ...currentDraft, [activeSeg]: clampedVal });
      }
    }
    setActiveSeg(seg);
    setTypedCount(0);
    requestAnimationFrame(() => {
      segRefs.current[seg]?.focus();
    });
  };

  const handleContainerBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (containerRef.current && e.relatedTarget && containerRef.current.contains(e.relatedTarget as Node)) {
      return;
    }
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false;
      setActiveSeg(null);
      setTypedCount(0);
      return;
    }
    if (activeSeg !== null && !isRunning) {
      commitDraft(draft);
    }
    setActiveSeg(null);
    setTypedCount(0);
  };

  const handleSegmentKeyDown = (seg: HmsSegment, e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (isRunning) return;

    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(draft);
      setActiveSeg(null);
      setTypedCount(0);
      e.currentTarget.blur();
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      skipBlurCommitRef.current = true;
      setDraft(msToHmsSegments(originalMsRef.current));
      setActiveSeg(null);
      setTypedCount(0);
      e.currentTarget.blur();
      return;
    }

    if (e.key === 'Tab') {
      const idx = SEGMENTS.indexOf(seg);
      if (!e.shiftKey && idx < SEGMENTS.length - 1) {
        e.preventDefault();
        focusSegment(SEGMENTS[idx + 1], draft);
      } else if (e.shiftKey && idx > 0) {
        e.preventDefault();
        focusSegment(SEGMENTS[idx - 1], draft);
      }
      return;
    }

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const idx = SEGMENTS.indexOf(seg);
      if (idx < SEGMENTS.length - 1) focusSegment(SEGMENTS[idx + 1], draft);
      return;
    }

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const idx = SEGMENTS.indexOf(seg);
      if (idx > 0) focusSegment(SEGMENTS[idx - 1], draft);
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      const nextVal = stepSegmentValue(seg, draft[seg], 1);
      setDraft({ ...draft, [seg]: nextVal });
      setTypedCount(0);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      const nextVal = stepSegmentValue(seg, draft[seg], -1);
      setDraft({ ...draft, [seg]: nextVal });
      setTypedCount(0);
      return;
    }

    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      setDraft({ ...draft, [seg]: 0 });
      setTypedCount(0);
      return;
    }

    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      const currentText = formatSegmentTwoDigits(draft[seg]);
      const res = pushDigitFromRight(currentText, e.key, typedCount);
      const updated = { ...draft, [seg]: res.nextValue };
      setDraft(updated);
      setTypedCount(res.nextTypedCount);
      if (res.shouldAdvance) {
        const idx = SEGMENTS.indexOf(seg);
        if (idx < SEGMENTS.length - 1) {
          focusSegment(SEGMENTS[idx + 1], updated);
        } else {
          // Clamp SS if > 59 after 2nd digit on SS
          const clampedSS = clampSegmentOnLeave('ss', updated.ss);
          if (clampedSS !== updated.ss) {
            setDraft({ ...updated, ss: clampedSS });
          }
        }
      }
      return;
    }

    // Block all non-digit printable keys
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
    }
  };

  const handleSegmentWheel = (seg: HmsSegment, e: React.WheelEvent<HTMLButtonElement>) => {
    if (isRunning || activeSeg !== seg || document.activeElement !== e.currentTarget) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 1 : -1;
    const nextVal = stepSegmentValue(seg, draft[seg], delta);
    setDraft({ ...draft, [seg]: nextVal });
    setTypedCount(0);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (isRunning) return;
    e.preventDefault();
    const pasted = e.clipboardData.getData('text');
    const ms = parsePastedTimeToMs(pasted);
    if (ms !== null) {
      const nextSegs = msToHmsSegments(ms);
      setDraft(nextSegs);
      setTypedCount(0);
      onSaveMs(hmsSegmentsToMs(nextSegs));
    }
  };

  const shown = isRunning ? msToHmsSegments(valueMs) : draft;

  return (
    <div
      ref={containerRef}
      data-testid="timer-input-box"
      onBlur={handleContainerBlur}
      onPaste={handlePaste}
      className={`flex-1 min-w-0 flex items-center border rounded-[6px] px-1.5 h-7 bg-white transition-all ${
        isRunning
          ? 'border-[#E2E6EE] cursor-default'
          : 'border-[#E2E6EE] hover:border-[#C5CCDA] focus-within:ring-2 focus-within:ring-[#4DB2F8] focus-within:border-[#4DB2F8]'
      }`}
    >
      <ArrowDown className="w-3 h-3 text-[#4DB2F8] mr-1 shrink-0" />
      <div
        className={`flex-1 flex items-center justify-center font-mono tabular-nums text-[12px] font-semibold leading-none ${
          blinkActive ? 'animate-pulse text-red-500' : 'text-[#2B3445]'
        }`}
      >
        {SEGMENTS.map((seg, idx) => {
          const isSelected = !isRunning && activeSeg === seg;
          return (
            <React.Fragment key={seg}>
              {idx > 0 && <span className="px-[1px] text-[#7A8699] select-none">:</span>}
              <button
                ref={(el) => {
                  segRefs.current[seg] = el;
                }}
                type="button"
                data-testid={`timer-seg-${seg}`}
                tabIndex={isRunning ? -1 : 0}
                aria-label={seg === 'hh' ? 'Hours' : seg === 'mm' ? 'Minutes' : 'Seconds'}
                onClick={() => focusSegment(seg, draft)}
                onFocus={() => {
                  if (!isRunning && activeSeg !== seg) focusSegment(seg, draft);
                }}
                onKeyDown={(e) => handleSegmentKeyDown(seg, e)}
                onWheel={(e) => handleSegmentWheel(seg, e)}
                className={`w-[19px] h-5 rounded-[4px] text-center outline-none transition-colors ${
                  isRunning
                    ? 'cursor-default text-[#2B3445]'
                    : isSelected
                      ? 'bg-[#DBEAFE] text-[#1E40AF] cursor-text'
                      : 'text-[#2B3445] hover:bg-slate-100 cursor-text'
                }`}
              >
                {formatSegmentTwoDigits(shown[seg])}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};

// ==========================================
// 7. MAIN TIME PANEL
// ==========================================
export const TimePanel = () => {
  const { t } = useLanguage();
  const {
    state,
    setClockEnabled,
    setClockDateFormat,
    setClockFormat,
    setClockSeconds,
    setClockScale,
    setClockStyle,
    setClockColor,
    setStopwatchEnabled,
    setStopwatchElapsed,
    toggleStopwatch,
    resetStopwatch,
    setStopwatchScale,
    setStopwatchStyle,
    setStopwatchColor,
    setTimerEnabled,
    setTimerDuration,
    toggleTimer,
    resetTimer,
    setTimerScale,
    setTimerStyle,
    setTimerColor
  } = useTime();

  // Active popover state
  const [activePopover, setActivePopover] = useState<'clock-date' | 'clock-format' | 'clock-style' | 'clock-color' | 'sw-style' | 'sw-color' | 'timer-style' | 'timer-color' | null>(null);
  const [timerBlinkCount, setTimerBlinkCount] = useState(0);
  const prevTimerRunningRef = useRef<boolean>(state.timer.isRunning);
  const containerRef = useRef<HTMLDivElement>(null);

  // Detect timer reaching 00:00:00 and blink 3 times
  useEffect(() => {
    const wasRunning = prevTimerRunningRef.current;
    prevTimerRunningRef.current = state.timer.isRunning;
    if (wasRunning && !state.timer.isRunning && state.timer.remainingMs <= 0) {
      setTimerBlinkCount(6); // 3 full on/off blink cycles
    }
  }, [state.timer.isRunning, state.timer.remainingMs]);

  useEffect(() => {
    if (timerBlinkCount <= 0) return;
    const tid = window.setTimeout(() => {
      setTimerBlinkCount((c) => Math.max(0, c - 1));
    }, 260);
    return () => window.clearTimeout(tid);
  }, [timerBlinkCount]);

  // Close popovers on click outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setActivePopover(null);
      }
    };
    if (activePopover) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [activePopover]);

  const timerDisplayMs = state.timer.isRunning ? state.timer.remainingMs : state.timer.remainingMs;
  const isTimerZero = Math.floor(timerDisplayMs / 1000) <= 0 && !state.timer.isRunning;
  const fieldClass =
    'h-7 rounded-[6px] border border-[#E2E6EE] hover:border-[#C5CCDA] bg-white text-[11px] text-[#2B3445] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8] transition-colors';

  const renderToggle = (checked: boolean, onClick: () => void, label: string, small = false) => (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onClick}
      className={`${small ? 'w-[26px] h-[14px]' : 'w-[28px] h-[16px]'} rounded-full relative transition-colors duration-200 cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8] ${
        checked ? 'bg-[#4DB2F8]' : 'bg-[#CBD2DE]'
      }`}
    >
      <span
        className={`absolute top-[2px] left-[2px] ${small ? 'w-[10px] h-[10px]' : 'w-3 h-3'} rounded-full bg-white shadow-xs transition-transform duration-200 ${
          checked ? (small ? 'translate-x-3' : 'translate-x-3') : 'translate-x-0'
        }`}
      />
    </button>
  );

  const normalizedDateFormat =
    !state.clock.dateFormat || state.clock.dateFormat === 'No date'
      ? 'Do not show'
      : state.clock.dateFormat;

  return (
    <PanelContainer>
      <div ref={containerRef} className="relative bg-white text-[11px] text-[#2B3445] overflow-x-hidden">

        {/* ========================================================================= */}
        {/* ============================= CLOCK SECTION ============================= */}
        {/* ========================================================================= */}
        <div className={`px-2.5 py-2.5 border-b border-[#EEF0F5] flex flex-col gap-1.5 relative ${
          activePopover?.startsWith('clock-') ? 'z-40' : 'z-10'
        }`}>
          {/* Row 1: Title + Toggle */}
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[12px] text-[#2B3445] select-none">{t('Clock')}</h3>
            {renderToggle(state.clock.enabled, () => setClockEnabled(!state.clock.enabled), t('Clock'))}
          </div>

          <div className="flex flex-col gap-1.5">
            {/* Row 2: Custom Date dropdown & 12hr/24hr dropdown */}
            <div className={`relative flex gap-1.5 transition-opacity ${
              !state.clock.enabled && activePopover !== 'clock-date' && activePopover !== 'clock-format' ? 'opacity-60' : 'opacity-100'
            } ${activePopover === 'clock-date' || activePopover === 'clock-format' ? 'z-30' : ''}`}>
              <div className="flex-[3] min-w-0 relative">
                <button
                  type="button"
                  data-testid="clock-date-trigger"
                  aria-label={t('Date format')}
                  onClick={() => setActivePopover(activePopover === 'clock-date' ? null : 'clock-date')}
                  className={`w-full flex items-center justify-between px-2 text-[10.5px] cursor-pointer ${fieldClass} ${
                    activePopover === 'clock-date' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                  }`}
                >
                  <span className="truncate">{t(CLOCK_DATE_OPTIONS.includes(normalizedDateFormat) ? normalizedDateFormat : 'Do not show')}</span>
                  <ChevronDown className={`w-3 h-3 text-slate-400 shrink-0 ml-1 transition-transform ${activePopover === 'clock-date' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </button>
                {activePopover === 'clock-date' && (
                  <div
                    data-testid="clock-date-menu"
                    className="absolute top-8 left-0 z-50 min-w-[132px] bg-white border border-[#E2E6EE] rounded-lg shadow-xl py-1 select-none"
                  >
                    {CLOCK_DATE_OPTIONS.map((opt) => {
                      const selected = (CLOCK_DATE_OPTIONS.includes(normalizedDateFormat) ? normalizedDateFormat : 'Do not show') === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setClockDateFormat(opt);
                            if (opt !== 'Do not show') setClockEnabled(true);
                            setActivePopover(null);
                          }}
                          className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-[11px] text-left cursor-pointer transition-colors ${
                            selected ? 'bg-[#EFF6FF] text-[#2B3445] font-medium' : 'text-[#2B3445] hover:bg-slate-50'
                          }`}
                        >
                          <span className="w-3.5 flex items-center justify-center shrink-0">
                            {selected && <Check className="w-3 h-3 text-[#4DB2F8]" strokeWidth={2.5} />}
                          </span>
                          <span className="whitespace-nowrap">{t(opt)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex-[2] min-w-0 relative">
                <button
                  type="button"
                  data-testid="clock-format-trigger"
                  aria-label={t('Time format')}
                  onClick={() => setActivePopover(activePopover === 'clock-format' ? null : 'clock-format')}
                  className={`w-full flex items-center justify-between px-2 text-[10.5px] cursor-pointer ${fieldClass} ${
                    activePopover === 'clock-format' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                  }`}
                >
                  <span className="truncate">{t(state.clock.format === '12hr' ? '12 hr' : '24 hr')}</span>
                  <ChevronDown className={`w-3 h-3 text-slate-400 shrink-0 ml-1 transition-transform ${activePopover === 'clock-format' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </button>
                {activePopover === 'clock-format' && (
                  <div
                    data-testid="clock-format-menu"
                    className="absolute top-8 right-0 z-50 min-w-[84px] bg-white border border-[#E2E6EE] rounded-lg shadow-xl py-1 select-none"
                  >
                    {['12 hr', '24 hr'].map((opt) => {
                      const selected = (state.clock.format === '12hr' ? '12 hr' : '24 hr') === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => {
                            setClockFormat(opt === '12 hr' ? '12hr' : '24hr');
                            setActivePopover(null);
                          }}
                          className={`w-full flex items-center gap-1.5 px-2 py-1.5 text-[11px] text-left cursor-pointer transition-colors ${
                            selected ? 'bg-[#EFF6FF] text-[#2B3445] font-medium' : 'text-[#2B3445] hover:bg-slate-50'
                          }`}
                        >
                          <span className="w-3.5 flex items-center justify-center shrink-0">
                            {selected && <Check className="w-3 h-3 text-[#4DB2F8]" strokeWidth={2.5} />}
                          </span>
                          <span className="whitespace-nowrap">{t(opt)}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* Row 3: Size slider, then "Seconds" with its toggle */}
            <div className={`flex items-center gap-1.5 min-w-0 transition-opacity ${state.clock.enabled ? 'opacity-100' : 'opacity-60'}`}>
              <div className="flex-1 min-w-0">
                <WedgeSlider
                  value={state.clock.scale}
                  min={26}
                  max={150}
                  onChange={setClockScale}
                  label={t('Size')}
                />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <span className="text-[10.5px] font-medium text-[#2B3445]">{t('Seconds')}</span>
                {renderToggle(state.clock.showSeconds, () => setClockSeconds(!state.clock.showSeconds), t('Seconds'), true)}
              </div>
            </div>

            {/* Row 4: Clock style dropdown & colour dropdown, equal width */}
            <div className={`relative grid grid-cols-2 gap-1.5 transition-opacity ${
              !state.clock.enabled && activePopover !== 'clock-style' && activePopover !== 'clock-color' ? 'opacity-60' : 'opacity-100'
            } ${activePopover === 'clock-style' || activePopover === 'clock-color' ? 'z-30' : ''}`}>
              <button
                type="button"
                aria-label={t('Clock style')}
                onClick={() => setActivePopover(activePopover === 'clock-style' ? null : 'clock-style')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'clock-style' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-0.5 min-w-0 scale-90">
                  {state.clock.style === 'tiles' ? (
                    <FlipTilesTimeDisplay text="12:43" color={state.clock.color || '#00B4FF'} />
                  ) : (
                    <SevenSegmentTimeDisplay text="12:43" color={state.clock.color || '#00B4FF'} />
                  )}
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'clock-style' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              <button
                type="button"
                aria-label={t('Clock colour')}
                onClick={() => setActivePopover(activePopover === 'clock-color' ? null : 'clock-color')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'clock-color' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div
                    className="w-4 h-[11px] rounded-[3px] border border-black/10 overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.clock.color || '#00B4FF'}, ${state.clock.color || '#00B4FF'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px',
                    }}
                  />
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'clock-color' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              {activePopover === 'clock-style' && (
                <StyleMenuPopover
                  currentStyle={state.clock.style}
                  color={state.clock.color || '#00B4FF'}
                  onSelect={(style) => {
                    setClockStyle(style);
                    setActivePopover(null);
                  }}
                />
              )}

              {activePopover === 'clock-color' && (
                <ColorPickerPopover
                  color={state.clock.color || '#00B4FF'}
                  onChange={setClockColor}
                  onClose={() => setActivePopover(null)}
                />
              )}
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* =========================== STOPWATCH SECTION =========================== */}
        {/* ========================================================================= */}
        <div className={`px-2.5 py-2.5 border-b border-[#EEF0F5] flex flex-col gap-1.5 relative ${
          activePopover?.startsWith('sw-') ? 'z-40' : 'z-10'
        }`}>
          {/* Row 1: Title + Toggle */}
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[12px] text-[#2B3445] select-none">{t('Stopwatch')}</h3>
            {renderToggle(state.stopwatch.enabled, () => setStopwatchEnabled(!state.stopwatch.enabled), t('Stopwatch'))}
          </div>

          <div className="flex flex-col gap-1.5">
            {/* Row 2: Read-only time display, Start/Pause 28x28, Reset 28x28 */}
            <div className={`flex items-center gap-1 min-w-0 transition-opacity ${state.stopwatch.enabled ? 'opacity-100' : 'opacity-60'}`}>
              <StopwatchDisplayBox valueMs={state.stopwatch.elapsedMs} />
              <button
                type="button"
                data-testid="stopwatch-start-pause"
                onClick={toggleStopwatch}
                className={`w-7 h-7 shrink-0 flex items-center justify-center rounded-[6px] border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8] ${
                  state.stopwatch.isRunning
                    ? 'border-[#4DB2F8] text-[#4DB2F8] bg-blue-50/50'
                    : 'border-[#E2E6EE] hover:border-[#C5CCDA] text-[#5A6578] hover:text-[#2B3445] bg-white'
                }`}
                title={state.stopwatch.isRunning ? t('Pause') : t('Start')}
                aria-label={state.stopwatch.isRunning ? t('Pause') : t('Start')}
              >
                {state.stopwatch.isRunning ? (
                  <Pause className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
              </button>
              <button
                type="button"
                data-testid="stopwatch-reset"
                onClick={resetStopwatch}
                className="w-7 h-7 shrink-0 flex items-center justify-center rounded-[6px] border border-[#E2E6EE] hover:border-[#C5CCDA] text-[#5A6578] hover:text-[#2B3445] bg-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8]"
                title={t('Reset')}
                aria-label={t('Reset')}
              >
                <History className="w-3 h-3" />
              </button>
            </div>

            {/* Row 3: Size slider */}
            <div className={`transition-opacity ${state.stopwatch.enabled ? 'opacity-100' : 'opacity-60'}`}>
              <WedgeSlider
                value={state.stopwatch.scale}
                min={26}
                max={150}
                onChange={setStopwatchScale}
                label={t('Size')}
              />
            </div>

            {/* Row 4: Style & colour, equal width */}
            <div className={`relative grid grid-cols-2 gap-1.5 transition-opacity ${
              !state.stopwatch.enabled && activePopover !== 'sw-style' && activePopover !== 'sw-color' ? 'opacity-60' : 'opacity-100'
            } ${activePopover === 'sw-style' || activePopover === 'sw-color' ? 'z-30' : ''}`}>
              <button
                type="button"
                aria-label={t('Stopwatch style')}
                onClick={() => setActivePopover(activePopover === 'sw-style' ? null : 'sw-style')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'sw-style' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-0.5 min-w-0 scale-90">
                  {state.stopwatch.style === 'tiles' ? (
                    <FlipTilesTimeDisplay text="12:43" color={state.stopwatch.color || '#334155'} />
                  ) : (
                    <SevenSegmentTimeDisplay text="12:43" color={state.stopwatch.color || '#334155'} />
                  )}
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'sw-style' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              <button
                type="button"
                aria-label={t('Stopwatch colour')}
                onClick={() => setActivePopover(activePopover === 'sw-color' ? null : 'sw-color')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'sw-color' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div
                    className="w-4 h-[11px] rounded-[3px] border border-black/10 overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.stopwatch.color || '#334155'}, ${state.stopwatch.color || '#334155'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px',
                    }}
                  />
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'sw-color' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              {activePopover === 'sw-style' && (
                <StyleMenuPopover
                  currentStyle={state.stopwatch.style}
                  color={state.stopwatch.color || '#334155'}
                  onSelect={(style) => {
                    setStopwatchStyle(style);
                    setActivePopover(null);
                  }}
                />
              )}

              {activePopover === 'sw-color' && (
                <ColorPickerPopover
                  color={state.stopwatch.color || '#334155'}
                  onChange={setStopwatchColor}
                  onClose={() => setActivePopover(null)}
                />
              )}
            </div>
          </div>
        </div>

        {/* ========================================================================= */}
        {/* ============================= TIMER SECTION ============================= */}
        {/* ========================================================================= */}
        <div className={`px-2.5 py-2.5 border-b border-[#EEF0F5] flex flex-col gap-1.5 relative ${
          activePopover?.startsWith('timer-') ? 'z-40' : 'z-10'
        }`}>
          {/* Row 1: Title + Toggle */}
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-[12px] text-[#2B3445] select-none">{t('Timer')}</h3>
            {renderToggle(state.timer.enabled, () => setTimerEnabled(!state.timer.enabled), t('Timer'))}
          </div>

          <div className="flex flex-col gap-1.5">
            {/* Row 2: Segmented Timer Input, Start/Pause 28x28, Reset 28x28 */}
            <div className={`flex items-center gap-1 min-w-0 transition-opacity ${state.timer.enabled ? 'opacity-100' : 'opacity-60'}`}>
              <SegmentedTimerInput
                valueMs={timerDisplayMs}
                isRunning={state.timer.isRunning}
                onSaveMs={setTimerDuration}
                blinkActive={timerBlinkCount % 2 === 1}
              />

              <button
                type="button"
                data-testid="timer-start-pause"
                disabled={isTimerZero}
                onClick={toggleTimer}
                className={`w-7 h-7 shrink-0 flex items-center justify-center rounded-[6px] border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8] disabled:opacity-45 disabled:cursor-not-allowed ${
                  state.timer.isRunning
                    ? 'border-[#4DB2F8] text-[#4DB2F8] bg-blue-50/50 cursor-pointer'
                    : 'border-[#E2E6EE] hover:border-[#C5CCDA] text-[#5A6578] hover:text-[#2B3445] bg-white cursor-pointer'
                }`}
                title={state.timer.isRunning ? t('Pause') : t('Start')}
                aria-label={state.timer.isRunning ? t('Pause') : t('Start')}
              >
                {state.timer.isRunning ? (
                  <Pause className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
              </button>

              <button
                type="button"
                data-testid="timer-reset"
                onClick={resetTimer}
                className="w-7 h-7 shrink-0 flex items-center justify-center rounded-[6px] border border-[#E2E6EE] hover:border-[#C5CCDA] text-[#5A6578] hover:text-[#2B3445] bg-white transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8]"
                title={t('Reset Timer')}
                aria-label={t('Reset Timer')}
              >
                <History className="w-3 h-3" />
              </button>
            </div>

            {/* Row 2b: Quick buttons 1m, 5m, 10m, 15m (height 22px, equal width, 10.5px) */}
            <div className={`grid grid-cols-4 gap-1 transition-opacity ${state.timer.enabled ? 'opacity-100' : 'opacity-60'}`}>
              {[
                { label: '1m', ms: 60 * 1000 },
                { label: '5m', ms: 5 * 60 * 1000 },
                { label: '10m', ms: 10 * 60 * 1000 },
                { label: '15m', ms: 15 * 60 * 1000 },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  data-testid={`timer-quick-${preset.label}`}
                  onClick={() => setTimerDuration(preset.ms)}
                  className="h-[22px] rounded-[6px] border border-[#E2E6EE] hover:border-[#C5CCDA] bg-white text-[10.5px] font-medium text-[#2B3445] transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#4DB2F8]"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {/* Row 3: Size slider */}
            <div className={`transition-opacity ${state.timer.enabled ? 'opacity-100' : 'opacity-60'}`}>
              <WedgeSlider
                value={state.timer.scale}
                min={26}
                max={150}
                onChange={setTimerScale}
                label={t('Size')}
              />
            </div>

            {/* Row 4: Style & colour, equal width */}
            <div className={`relative grid grid-cols-2 gap-1.5 transition-opacity ${
              !state.timer.enabled && activePopover !== 'timer-style' && activePopover !== 'timer-color' ? 'opacity-60' : 'opacity-100'
            } ${activePopover === 'timer-style' || activePopover === 'timer-color' ? 'z-30' : ''}`}>
              <button
                type="button"
                aria-label={t('Timer style')}
                onClick={() => setActivePopover(activePopover === 'timer-style' ? null : 'timer-style')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'timer-style' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-0.5 min-w-0 scale-90">
                  {state.timer.style === 'digital' ? (
                    <SevenSegmentTimeDisplay text="12:43" color={state.timer.color || '#EF5350'} />
                  ) : (
                    <FlipTilesTimeDisplay text="12:43" color={state.timer.color || '#EF5350'} />
                  )}
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'timer-style' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              <button
                type="button"
                aria-label={t('Timer colour')}
                onClick={() => setActivePopover(activePopover === 'timer-color' ? null : 'timer-color')}
                className={`flex items-center overflow-hidden select-none cursor-pointer ${fieldClass} ${
                  activePopover === 'timer-color' ? 'border-[#4DB2F8] ring-2 ring-[#4DB2F8]/30' : ''
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div
                    className="w-4 h-[11px] rounded-[3px] border border-black/10 overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.timer.color || '#EF5350'}, ${state.timer.color || '#EF5350'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px',
                    }}
                  />
                </div>
                <div className="w-5 h-full flex items-center justify-center border-l border-[#E2E6EE] text-slate-400 shrink-0">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'timer-color' ? 'rotate-180 text-[#4DB2F8]' : ''}`} />
                </div>
              </button>

              {activePopover === 'timer-style' && (
                <StyleMenuPopover
                  openUpward
                  currentStyle={state.timer.style}
                  color={state.timer.color || '#EF5350'}
                  onSelect={(style) => {
                    setTimerStyle(style);
                    setActivePopover(null);
                  }}
                />
              )}

              {activePopover === 'timer-color' && (
                <ColorPickerPopover
                  openUpward
                  color={state.timer.color || '#EF5350'}
                  onChange={setTimerColor}
                  onClose={() => setActivePopover(null)}
                />
              )}
            </div>
          </div>
        </div>

      </div>
    </PanelContainer>
  );
};
