import React, { useState, useEffect, useRef } from 'react';
import { PanelContainer } from '../ui/PanelComponents';
import { Play, Pause, History, ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';
import { useTime, type TimeStyle } from '../../context/TimeContext';
import { useLanguage } from '../../context/LanguageContext';
import { formatTimeHMS, parseTimeToMs } from './TimeRenderer';

// ==========================================
// 1. TAPERED WEDGE SLIDER (PRONOUNCED WEDGE)
// ==========================================
interface WedgeSliderProps {
  value: number;
  min?: number;
  max?: number;
  onChange: (val: number) => void;
  className?: string;
}

export const WedgeSlider: React.FC<WedgeSliderProps> = ({
  value,
  min = 16,
  max = 72,
  onChange,
  className = ''
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const isDragging = useRef(false);

  const pct = Math.max(0, Math.min(1, (value - min) / (max - min)));

  const updateFromPointer = (clientX: number) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const rawPct = (clientX - rect.left) / rect.width;
    const clampedPct = Math.max(0, Math.min(1, rawPct));
    const newVal = Math.round(min + clampedPct * (max - min));
    onChange(newVal);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    isDragging.current = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    updateFromPointer(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDragging.current) {
      updateFromPointer(e.clientX);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    if (isDragging.current) {
      isDragging.current = false;
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {}
    }
  };

  return (
    <div 
      ref={trackRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      className={`relative w-full h-6 flex items-center cursor-pointer select-none touch-none ${className}`}
    >
      {/* Tapered wedge SVG track: starts thin on left (height 2px), flares wide on right (height 15px) */}
      <svg 
        className="w-full h-4 overflow-visible pointer-events-none" 
        viewBox="0 0 200 16" 
        preserveAspectRatio="none"
      >
        <path
          d="M 4 7 L 194 0.5 C 197 0.5 199.5 3.5 199.5 8 C 199.5 12.5 197 15.5 194 15.5 L 4 9 C 1.5 9 0 8 0 8 C 0 8 1.5 7 4 7 Z"
          fill="#e0f2fe"
        />
      </svg>

      {/* Blue circular knob */}
      <div 
        className="absolute w-3.5 h-3.5 rounded-full bg-[#00B4FF] shadow-sm pointer-events-none transition-transform -translate-x-1/2 top-1/2 -translate-y-1/2"
        style={{ left: `${pct * 100}%` }}
      />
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

// Exact options for Clock date format from Reference Screenshot 3
const CLOCK_DATE_OPTIONS = [
  'Do not show',
  'DD/MM/YY',
  'MM/DD/YY',
  'DD/MM/YYYY',
  'MM/DD/YYYY'
];

// ==========================================
// 5. COLOR PICKER POPOVER (COMPACT WITH OPACITY)
// ==========================================
interface ColorPickerPopoverProps {
  color: string;
  onChange: (hex: string) => void;
  onClose: () => void;
}

const ColorPickerPopover: React.FC<ColorPickerPopoverProps> = ({ color, onChange }) => {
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
    <div className="absolute top-9 right-0 z-50 w-56 bg-white border border-slate-200/90 rounded-xl shadow-xl p-3 select-none animate-in fade-in zoom-in-95 duration-100">
      {/* Top beak / arrow */}
      <div className="absolute -top-1.5 right-7 w-3 h-3 bg-white border-t border-l border-slate-200 rotate-45 transform" />

      {/* Row 1: Header */}
      <div className="flex items-center justify-between mb-2.5">
        <span className="text-[12px] font-semibold text-slate-700">{t('Color')}</span>
        <div className="flex items-center space-x-2">
          <span className="font-mono text-[11px] font-semibold text-slate-600 uppercase tracking-wide">
            {color.toUpperCase()}
          </span>
          <div 
            className="w-8 h-5 rounded-md shadow-xs border border-black/10 overflow-hidden relative"
            style={{
              backgroundImage: `linear-gradient(${color}, ${color}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
              backgroundSize: '100% 100%, 6px 6px'
            }}
          />
        </div>
      </div>

      {/* Row 2: Hue Slider with Clickable Color Wheel */}
      <div className="flex items-center space-x-2 mb-2">
        <label 
          className="relative w-4 h-4 rounded-full shrink-0 shadow-xs border border-black/10 cursor-pointer transition-transform hover:scale-125 active:scale-95 group overflow-hidden"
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
            className="w-full h-1.5 rounded-full appearance-none outline-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00B4FF] [&::-webkit-slider-thumb]:shadow-sm [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#00B4FF] [&::-moz-range-thumb]:border-0"
            style={{
              background: 'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)'
            }}
          />
        </div>
      </div>

      {/* Row 3: Opacity / Alpha Slider */}
      <div className="flex items-center space-x-2 mb-3">
        <div className="w-4 h-4 shrink-0" />
        <div className="relative flex-1 h-3 flex items-center">
          <input 
            type="range"
            min={0}
            max={100}
            value={Math.round(alpha * 100)}
            onChange={(e) => handleAlphaChange(Number(e.target.value) / 100)}
            className="w-full h-1.5 rounded-full appearance-none outline-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3.5 [&::-webkit-slider-thumb]:h-3.5 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-[#00B4FF] [&::-webkit-slider-thumb]:shadow-sm [&::-moz-range-thumb]:w-3.5 [&::-moz-range-thumb]:h-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[#00B4FF] [&::-moz-range-thumb]:border-0"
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
              className={`w-5 h-5 rounded-md border shadow-xs transition-transform hover:scale-110 active:scale-95 ${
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
}

const StyleMenuPopover: React.FC<StyleMenuPopoverProps> = ({ currentStyle, color, onSelect }) => {
  return (
    <div className="absolute top-9 left-0 z-50 w-42 bg-white border border-slate-200/90 rounded-xl shadow-xl p-1 select-none animate-in fade-in zoom-in-95 duration-100">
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
// 6. TIME INPUT BOX COMPONENT (IN-PLACE MASKED OVERTYPE)
// ==========================================
interface TimeInputBoxProps {
  valueMs: number;
  isRunning?: boolean;
  onChangeTime: (newMs: number) => void;
  icon: 'up' | 'down';
  placeholder?: string;
  defaultFallbackMs?: number;
  title?: string;
}

function getNextDigitPos(pos: number): number {
  if (pos < 1) return 1;
  if (pos < 3) return 3;
  if (pos < 4) return 4;
  if (pos < 6) return 6;
  if (pos < 7) return 7;
  return 7;
}

function getPrevDigitPos(pos: number): number {
  if (pos > 6) return 6;
  if (pos > 4) return 4;
  if (pos > 3) return 3;
  if (pos > 1) return 1;
  if (pos > 0) return 0;
  return 0;
}

function normalizePos(pos: number): number {
  if (pos === 2) return 3;
  if (pos === 5) return 6;
  if (pos >= 8) return 7;
  if (pos < 0) return 0;
  return pos;
}

const TimeInputBox: React.FC<TimeInputBoxProps> = ({
  valueMs,
  isRunning = false,
  onChangeTime,
  icon,
  defaultFallbackMs = 0,
  title = "Click to edit time (HH:MM:SS)"
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [text, setText] = useState(() => formatTimeHMS(valueMs));
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) {
      setText(formatTimeHMS(valueMs));
    }
  }, [valueMs, isEditing]);

  const selectDigit = (pos: number) => {
    const input = inputRef.current;
    if (!input) return;
    const p = normalizePos(pos);
    requestAnimationFrame(() => {
      input.setSelectionRange(p, p + 1);
    });
  };

  const updateTime = (newStr: string) => {
    setText(newStr);
    const ms = parseTimeToMs(newStr);
    onChangeTime(ms);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const input = inputRef.current;
    if (!input) return;

    if (e.key === 'Enter') {
      input.blur();
      return;
    }
    if (e.key === 'Tab' || e.key === 'Escape') {
      return;
    }
    if (e.metaKey || e.ctrlKey) {
      if (e.key === 'c' || e.key === 'C') return;
      if (e.key === 'a' || e.key === 'A') return;
    }

    e.preventDefault();
    setIsEditing(true);

    const selStart = input.selectionStart ?? 0;
    const currentPos = normalizePos(selStart);
    const chars = (text.length === 8 ? text : formatTimeHMS(valueMs)).split('');
    chars[2] = ':';
    chars[5] = ':';

    // 1. Arrow Right
    if (e.key === 'ArrowRight') {
      const next = getNextDigitPos(currentPos);
      selectDigit(next);
      return;
    }

    // 2. Arrow Left
    if (e.key === 'ArrowLeft') {
      const prev = getPrevDigitPos(currentPos);
      selectDigit(prev);
      return;
    }

    // 3. Arrow Up (Increment current digit)
    if (e.key === 'ArrowUp') {
      const curDigit = parseInt(chars[currentPos], 10) || 0;
      const maxVal = (currentPos === 3 || currentPos === 6) ? 5 : 9;
      const nextDigit = curDigit >= maxVal ? 0 : curDigit + 1;
      chars[currentPos] = String(nextDigit);
      const newStr = chars.join('');
      updateTime(newStr);
      selectDigit(currentPos);
      return;
    }

    // 4. Arrow Down (Decrement current digit)
    if (e.key === 'ArrowDown') {
      const curDigit = parseInt(chars[currentPos], 10) || 0;
      const maxVal = (currentPos === 3 || currentPos === 6) ? 5 : 9;
      const prevDigit = curDigit <= 0 ? maxVal : curDigit - 1;
      chars[currentPos] = String(prevDigit);
      const newStr = chars.join('');
      updateTime(newStr);
      selectDigit(currentPos);
      return;
    }

    // 5. Backspace (Reset current digit to '0' and move back)
    if (e.key === 'Backspace') {
      chars[currentPos] = '0';
      const newStr = chars.join('');
      updateTime(newStr);
      const prev = getPrevDigitPos(currentPos);
      selectDigit(prev);
      return;
    }

    // 6. Delete (Reset current digit to '0' and stay)
    if (e.key === 'Delete') {
      chars[currentPos] = '0';
      const newStr = chars.join('');
      updateTime(newStr);
      selectDigit(currentPos);
      return;
    }

    // 7. Digit 0-9 (Overtype/update in-place and advance to next digit)
    if (/^[0-9]$/.test(e.key)) {
      chars[currentPos] = e.key;
      const newStr = chars.join('');
      updateTime(newStr);
      const next = getNextDigitPos(currentPos);
      selectDigit(next);
      return;
    }
  };

  const handleMouseUp = () => {
    const input = inputRef.current;
    if (!input) return;
    setIsEditing(true);
    const selStart = input.selectionStart ?? 0;
    selectDigit(selStart);
  };

  const handleFocus = () => {
    setIsEditing(true);
    const input = inputRef.current;
    if (input) {
      const selStart = input.selectionStart ?? 7;
      selectDigit(selStart);
    }
  };

  const handleBlur = () => {
    setIsEditing(false);
    const ms = parseTimeToMs(text);
    if (ms >= 0) {
      setText(formatTimeHMS(ms));
      onChangeTime(ms);
    } else {
      const fallback = defaultFallbackMs || 0;
      setText(formatTimeHMS(fallback));
      onChangeTime(fallback);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pasteData = e.clipboardData.getData('text');
    const ms = parseTimeToMs(pasteData);
    if (ms >= 0) {
      const formatted = formatTimeHMS(ms);
      updateTime(formatted);
      selectDigit(0);
    }
  };

  return (
    <div className="flex-1 flex items-center border border-slate-200 rounded-md px-2 h-7.5 bg-white shadow-xs focus-within:border-[#00B4FF] focus-within:ring-1 focus-within:ring-[#00B4FF]/20 transition-all">
      {icon === 'up' ? (
        <ArrowUp className="w-3.5 h-3.5 text-[#00B4FF] mr-1.5 shrink-0" />
      ) : (
        <ArrowDown className="w-3.5 h-3.5 text-[#00B4FF] mr-1.5 shrink-0" />
      )}
      <input
        ref={inputRef}
        type="text"
        inputMode="numeric"
        value={text}
        onFocus={handleFocus}
        onMouseUp={handleMouseUp}
        onKeyDown={handleKeyDown}
        onBlur={handleBlur}
        onPaste={handlePaste}
        onChange={() => {}} // Controlled via keydown overtype
        className="flex-1 w-full h-full font-mono text-[13px] font-semibold text-slate-700 tracking-wider focus:outline-none bg-transparent select-all selection:bg-slate-700 selection:text-white"
        title={title}
      />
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
  const [activePopover, setActivePopover] = useState<'clock-style' | 'clock-color' | 'sw-style' | 'sw-color' | 'timer-style' | 'timer-color' | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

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

  return (
    <PanelContainer>
      <div ref={containerRef} className="relative text-[12px] text-slate-600">

        {/* ========================================================================= */}
        {/* ============================= CLOCK SECTION ============================= */}
        {/* ========================================================================= */}
        <div className="border-b border-slate-100">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2">
            <h3 className="font-semibold text-[13px] text-slate-700 select-none">{t('Clock')}</h3>
            <button 
              type="button"
              onClick={() => setClockEnabled(!state.clock.enabled)}
              className={`w-8 h-4 rounded-full relative transition-colors duration-200 cursor-pointer ${state.clock.enabled ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white shadow-xs transition-transform duration-200 ${state.clock.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="px-3.5 pb-3 flex flex-col space-y-2">
            {/* Row 1: Date Format & Time Format (from Reference Image 3) */}
            <div className="flex space-x-1.5">
              <div className="flex-[3] relative">
                <select
                  value={state.clock.dateFormat || 'Do not show'}
                  onChange={(e) => {
                    setClockDateFormat(e.target.value);
                    if (e.target.value !== 'Do not show') {
                      setClockEnabled(true);
                    }
                  }}
                  className="w-full h-7.5 appearance-none bg-white border border-slate-200 rounded-md px-2 text-[12px] text-slate-600 focus:outline-none focus:border-[#00B4FF] pr-6 shadow-xs"
                >
                  {CLOCK_DATE_OPTIONS.map(opt => (
                    <option key={opt} value={opt}>{opt === 'Do not show' ? t('Do not show') : opt}</option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-1.5 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </div>
              </div>

              <div className="flex-[2] relative">
                <select
                  value={state.clock.format === '12hr' ? '12 hr' : '24 hr'}
                  onChange={(e) => setClockFormat(e.target.value === '12 hr' ? '12hr' : '24hr')}
                  className="w-full h-7.5 appearance-none bg-white border border-slate-200 rounded-md px-2 text-[12px] text-slate-600 focus:outline-none focus:border-[#00B4FF] pr-6 shadow-xs"
                >
                  {['12 hr', '24 hr'].map(opt => (
                    <option key={opt} value={opt}>{t(opt)}</option>
                  ))}
                </select>
                <div className="absolute inset-y-0 right-1.5 flex items-center pointer-events-none text-slate-400">
                  <ChevronDown className="w-3.5 h-3.5" />
                </div>
              </div>
            </div>

            {/* Row 2: Tapered Wedge Slider & Seconds */}
            <div className="flex items-center justify-between space-x-2">
              <div className="flex-1">
                <WedgeSlider 
                  value={state.clock.scale} 
                  min={26} 
                  max={150} 
                  onChange={setClockScale} 
                />
              </div>
              <div className="flex items-center space-x-1.5 shrink-0">
                <span className="text-[11px] font-semibold text-slate-500">{t('Seconds')}</span>
                <button 
                  type="button"
                  onClick={() => setClockSeconds(!state.clock.showSeconds)} 
                  className={`w-7 h-3.5 rounded-full relative transition-colors duration-200 cursor-pointer ${state.clock.showSeconds ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${state.clock.showSeconds ? 'translate-x-3.5' : 'translate-x-0'}`} />
                </button>
              </div>
            </div>

            {/* Row 3: Style & Color Box */}
            <div className="relative flex space-x-1.5">
              {/* Style Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'clock-style' ? null : 'clock-style')}
                className={`flex-[3] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'clock-style' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-1">
                  {state.clock.style === 'tiles' ? (
                    <FlipTilesTimeDisplay text="12:43" color={state.clock.color || '#00B4FF'} />
                  ) : (
                    <SevenSegmentTimeDisplay text="12:43" color={state.clock.color || '#00B4FF'} />
                  )}
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'clock-style' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Color Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'clock-color' ? null : 'clock-color')}
                className={`flex-[2] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'clock-color' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div 
                    className="w-4.5 h-3.5 rounded-xs border border-black/10 shadow-xs overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.clock.color || '#00B4FF'}, ${state.clock.color || '#00B4FF'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px'
                    }}
                  />
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'clock-color' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Style Menu Popover */}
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

              {/* Color Picker Popover */}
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
        <div className="border-b border-slate-100">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2">
            <h3 className="font-semibold text-[13px] text-slate-700 select-none">{t('Stopwatch')}</h3>
            <button 
              type="button"
              onClick={() => setStopwatchEnabled(!state.stopwatch.enabled)}
              className={`w-8 h-4 rounded-full relative transition-colors duration-200 cursor-pointer ${state.stopwatch.enabled ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white shadow-xs transition-transform duration-200 ${state.stopwatch.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="px-3.5 pb-3 flex flex-col space-y-2">
            {/* Row 1: Time display & buttons */}
            <div className="flex space-x-1.5">
              <TimeInputBox 
                valueMs={state.stopwatch.elapsedMs}
                isRunning={state.stopwatch.isRunning}
                onChangeTime={setStopwatchElapsed}
                icon="up"
                placeholder="00:00:00"
                defaultFallbackMs={0}
                title="00:00:00"
              />
              <button 
                type="button"
                onClick={toggleStopwatch} 
                className={`w-7.5 h-7.5 flex items-center justify-center border rounded-md transition-colors ${
                  state.stopwatch.isRunning 
                    ? 'border-[#00B4FF] text-[#00B4FF] bg-blue-50/40' 
                    : 'border-slate-200 text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                }`}
                title={state.stopwatch.isRunning ? t('Pause') : t('Start')}
              >
                {state.stopwatch.isRunning ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </button>
              <button 
                type="button"
                onClick={resetStopwatch} 
                className="w-7.5 h-7.5 flex items-center justify-center border border-slate-200 text-slate-500 rounded-md hover:text-slate-700 hover:bg-slate-50 transition-colors shadow-xs"
                title={t('Reset')}
              >
                <History className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Row 2: Tapered Wedge Slider */}
            <WedgeSlider 
              value={state.stopwatch.scale} 
              min={26} 
              max={150} 
              onChange={setStopwatchScale} 
            />

            {/* Row 3: Style & Color Box */}
            <div className="relative flex space-x-1.5">
              {/* Style Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'sw-style' ? null : 'sw-style')}
                className={`flex-[3] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'sw-style' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-1">
                  {state.stopwatch.style === 'tiles' ? (
                    <FlipTilesTimeDisplay text="12:43" color={state.stopwatch.color || '#334155'} />
                  ) : (
                    <SevenSegmentTimeDisplay text="12:43" color={state.stopwatch.color || '#334155'} />
                  )}
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'sw-style' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Color Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'sw-color' ? null : 'sw-color')}
                className={`flex-[2] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'sw-color' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div 
                    className="w-4.5 h-3.5 rounded-xs border border-black/10 shadow-xs overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.stopwatch.color || '#334155'}, ${state.stopwatch.color || '#334155'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px'
                    }}
                  />
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'sw-color' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Style Menu Popover */}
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

              {/* Color Picker Popover */}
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
        <div className="border-b border-slate-100">
          {/* Header */}
          <div className="flex items-center justify-between px-3.5 py-2">
            <h3 className="font-semibold text-[13px] text-slate-700 select-none">{t('Timer')}</h3>
            <button 
              type="button"
              onClick={() => setTimerEnabled(!state.timer.enabled)}
              className={`w-8 h-4 rounded-full relative transition-colors duration-200 cursor-pointer ${state.timer.enabled ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
            >
              <span className={`absolute top-0.5 left-0.5 w-3 h-3 rounded-full bg-white shadow-xs transition-transform duration-200 ${state.timer.enabled ? 'translate-x-4' : 'translate-x-0'}`} />
            </button>
          </div>

          <div className="px-3.5 pb-3 flex flex-col space-y-2">
            {/* Row 1: Time box & buttons */}
            <div className="flex space-x-1.5">
              <TimeInputBox 
                valueMs={state.timer.isRunning ? state.timer.remainingMs : state.timer.durationMs}
                isRunning={state.timer.isRunning}
                onChangeTime={setTimerDuration}
                icon="down"
                placeholder="00:00:00"
                defaultFallbackMs={state.timer.durationMs || 5 * 60 * 1000}
                title="00:00:00"
              />

              <button 
                type="button"
                onClick={toggleTimer} 
                className={`w-7.5 h-7.5 flex items-center justify-center border rounded-md transition-colors ${
                  state.timer.isRunning 
                    ? 'border-[#00B4FF] text-[#00B4FF] bg-blue-50/40' 
                    : 'border-slate-200 text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                }`}
                title={state.timer.isRunning ? t('Pause') : t('Start')}
              >
                {state.timer.isRunning ? (
                  <Pause className="w-3.5 h-3.5 fill-current" />
                ) : (
                  <Play className="w-3.5 h-3.5 fill-current" />
                )}
              </button>

              <button 
                type="button"
                onClick={resetTimer} 
                className="w-7.5 h-7.5 flex items-center justify-center border border-slate-200 text-slate-500 rounded-md hover:text-slate-700 hover:bg-slate-50 transition-colors shadow-xs"
                title={t('Reset Timer')}
              >
                <History className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Row 2: Tapered Wedge Slider */}
            <WedgeSlider 
              value={state.timer.scale} 
              min={26} 
              max={150} 
              onChange={setTimerScale} 
            />

            {/* Row 3: Style & Color Box */}
            <div className="relative flex space-x-1.5">
              {/* Style Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'timer-style' ? null : 'timer-style')}
                className={`flex-[3] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'timer-style' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center px-1">
                  {state.timer.style === 'digital' ? (
                    <SevenSegmentTimeDisplay text="12:43" color={state.timer.color || '#EF5350'} />
                  ) : (
                    <FlipTilesTimeDisplay text="12:43" color={state.timer.color || '#EF5350'} />
                  )}
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'timer-style' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Color Trigger */}
              <div 
                onClick={() => setActivePopover(activePopover === 'timer-color' ? null : 'timer-color')}
                className={`flex-[2] flex border rounded-md overflow-hidden h-7.5 bg-white cursor-pointer shadow-xs select-none transition-colors ${
                  activePopover === 'timer-color' ? 'border-[#00B4FF]' : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex-1 flex items-center justify-center">
                  <div 
                    className="w-4.5 h-3.5 rounded-xs border border-black/10 shadow-xs overflow-hidden"
                    style={{
                      backgroundImage: `linear-gradient(${state.timer.color || '#EF5350'}, ${state.timer.color || '#EF5350'}), repeating-conic-gradient(#cbd5e1 0% 25%, #ffffff 0% 50%)`,
                      backgroundSize: '100% 100%, 4px 4px'
                    }}
                  />
                </div>
                <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white text-slate-400">
                  <ChevronDown className={`w-3 h-3 transition-transform ${activePopover === 'timer-color' ? 'rotate-180 text-[#00B4FF]' : ''}`} />
                </div>
              </div>

              {/* Style Menu Popover (Decreased Box Sizing from Image 1) */}
              {activePopover === 'timer-style' && (
                <StyleMenuPopover 
                  currentStyle={state.timer.style} 
                  color={state.timer.color || '#EF5350'} 
                  onSelect={(style) => {
                    setTimerStyle(style);
                    setActivePopover(null);
                  }} 
                />
              )}

              {/* Color Picker Popover */}
              {activePopover === 'timer-color' && (
                <ColorPickerPopover 
                  color={state.timer.color || '#EF5350'} 
                  onChange={setTimerColor} 
                  onClose={() => setActivePopover(null)} 
                />
              )}
            </div>
          </div>
        </div>

      </div>

      <div className="h-6"></div>
    </PanelContainer>
  );
};
