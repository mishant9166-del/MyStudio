import React, { useState, useRef, useEffect, type ReactNode } from 'react';
import { ChevronDown, Plus, Check } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

export const PanelContainer = ({ children, title, onAdd }: { children: ReactNode, title?: string, onAdd?: () => void }) => (
  <div className="flex flex-col h-full bg-white dark:bg-[#1B1D21] font-sans text-[11px] text-slate-700 dark:text-slate-200 select-none [&_input]:select-text [&_textarea]:select-text">
    {title && (
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-slate-100 dark:border-[#2A2D34] bg-[#f8fafc] dark:bg-[#181A1E]">
        <h2 className="text-[10.5px] font-semibold text-slate-800 dark:text-slate-100 uppercase tracking-wider">{title}</h2>
        {onAdd && (
          <button onClick={onAdd} className="text-slate-400 hover:text-slate-600 transition-colors">
            <Plus className="w-4 h-4" />
          </button>
        )}
      </div>
    )}
    <div className="flex-1 overflow-y-auto scrollbar-thin animate-panel-in">
      {children}
    </div>
  </div>
);

export const CreateFolderCard = ({
  title,
  name,
  onNameChange,
  namePlaceholder,
  onSubmit,
  onCancel,
  cancelLabel = 'Cancel',
  submitLabel = 'Create',
}: {
  title: string;
  name: string;
  onNameChange: (val: string) => void;
  namePlaceholder: string;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  cancelLabel?: string;
  submitLabel?: string;
}) => (
  <form
    onSubmit={onSubmit}
    className="mx-3 mb-2 rounded-lg border border-slate-200 dark:border-[#2F333B] p-2.5 space-y-2 bg-slate-50 dark:bg-[#1E2126]"
  >
    <div className="text-[10px] font-bold text-slate-400 dark:text-slate-400 uppercase tracking-wider">
      {title}
    </div>
    <input
      type="text"
      value={name}
      onChange={(e) => onNameChange(e.target.value)}
      placeholder={namePlaceholder}
      className="w-full rounded border border-slate-200 dark:border-[#3A3F48] bg-white dark:bg-[#272B31] px-2 py-1 text-[12px] text-slate-700 dark:text-slate-200 outline-none focus:border-[#00B4FF]"
      autoFocus
    />
    <div className="flex justify-end gap-1.5">
      <button
        type="button"
        onClick={onCancel}
        className="px-2 py-1 text-[11px] text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
      >
        {cancelLabel}
      </button>
      <button
        type="submit"
        className="inline-flex items-center gap-1 rounded bg-[#00B4FF] px-2.5 py-1 text-[11px] font-medium text-white hover:bg-[#009CE0] cursor-pointer"
      >
        <Check className="w-3 h-3" /> {submitLabel}
      </button>
    </div>
  </form>
);

export const PanelSection = ({ children, title, toggle, onToggle, headerRight }: { children?: ReactNode, title: string, toggle?: boolean, onToggle?: (val: boolean) => void, headerRight?: ReactNode }) => (
  <div className="border-b border-slate-100 last:border-b-0 relative">
    <div className="flex items-center justify-between px-3 py-2.5">
      <h3
        onClick={() => onToggle && onToggle(!toggle)}
        className={`font-semibold text-[11.5px] text-slate-800 dark:text-slate-100 select-none ${onToggle ? 'cursor-pointer hover:text-slate-950 dark:hover:text-white' : ''}`}
      >
        {title}
      </h3>
      <div className="flex items-center space-x-2">
        {headerRight}
        {onToggle !== undefined && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggle(!toggle);
            }}
            className={`w-6 h-3.5 rounded-full relative transition-colors duration-200 focus:outline-none cursor-pointer shrink-0 ${toggle ? 'bg-[#00B4FF]' : 'bg-slate-300'}`}
          >
            <span
              className={`absolute top-0.5 left-0.5 w-2.5 h-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-in-out ${toggle ? 'translate-x-2.5' : 'translate-x-0'}`}
            />
          </button>
        )}
      </div>
    </div>
    {children && <div className="px-3 pb-3.5 space-y-2">{children}</div>}
  </div>
);

export const PanelDropdown = ({ value, options, onChange }: { value: string, options: string[], onChange?: (val: string) => void }) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative w-full" ref={ref}>
      <div
        onClick={() => setIsOpen(!isOpen)}
        className={`w-full flex items-center justify-between bg-white border rounded px-2.5 py-1 text-[12px] h-7 cursor-pointer select-none transition-colors ${isOpen ? 'border-[#00B4FF] text-[#00B4FF]' : 'border-slate-200 text-slate-500'}`}
      >
        <span className="truncate pr-2">{t(value)}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
      </div>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 min-w-[130px] max-h-60 overflow-y-auto bg-white border border-slate-100 rounded shadow-lg z-50 py-1.5 shadow-slate-200">
          {options.map(opt => (
            <div
              key={opt}
              onClick={() => {
                onChange?.(opt);
                setIsOpen(false);
              }}
              className={`flex items-center px-2 py-1.5 hover:bg-[#f0f8fb] cursor-pointer text-[12px] transition-colors ${value === opt ? 'text-slate-700' : 'text-slate-600'}`}
            >
              <div className="w-6 flex items-center justify-center shrink-0">
                {value === opt && <Check className="w-3.5 h-3.5 text-[#00B4FF]" strokeWidth={3} />}
              </div>
              <span className="truncate">{t(opt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
export const FontDropdown = ({ value, onChange, activeColor, activeBg }: { value: string, onChange: (val: string) => void, activeColor: string, activeBg: string }) => {
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div className="relative flex-[3]" ref={ref}>
      <div
        onClick={() => setIsOpen(!isOpen)}
        className={`flex border rounded overflow-hidden h-7 cursor-pointer transition-colors ${isOpen ? 'border-[#00B4FF]' : 'border-slate-200'} ${value === 'digital' ? activeBg : 'bg-white'}`}
      >
        {value === 'digital' ? (
          <div className="flex-1 flex items-center justify-center font-mono tracking-[0.1em] text-[13px] font-semibold opacity-90 whitespace-nowrap" style={{ color: activeColor }}>
            1 2 : 4 3
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center font-mono tracking-widest text-[13px] text-white font-bold whitespace-nowrap" style={{ backgroundColor: activeColor }}>
            12:43
          </div>
        )}
        <div className="w-6 flex items-center justify-center border-l border-slate-200 bg-white">
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </div>
      </div>

      {isOpen && (
        <div className="absolute top-full left-0 mt-1 w-full bg-white border border-slate-200 rounded-lg shadow-xl z-50 p-1.5 shadow-slate-200 space-y-1.5">
          <div
            onClick={() => { onChange('digital'); setIsOpen(false); }}
            className={`w-full h-11 flex items-center justify-center rounded cursor-pointer transition-colors border ${value === 'digital' ? 'bg-[#f0f8fb] border-[#00B4FF]' : 'bg-[#f8f9fa] border-transparent hover:bg-[#f0f4f8]'}`}
          >
            <span className="font-mono tracking-[0.2em] text-[15px] font-semibold text-[#d48a42]">1 2 : 4 3</span>
          </div>
          <div
            onClick={() => { onChange('blocky'); setIsOpen(false); }}
            className={`w-full h-11 flex items-center justify-center rounded cursor-pointer transition-colors border ${value === 'blocky' ? 'bg-[#f0f8fb] border-[#00B4FF]' : 'bg-[#f4f5f7] border-transparent hover:bg-[#f0f4f8]'}`}
          >
            <div className="flex space-x-[3.5px] items-center">
              <div className="w-[18px] h-[24px] rounded-[4px] flex items-center justify-center text-white font-mono text-[13px] font-bold bg-[#5f5f5f]">1</div>
              <div className="w-[18px] h-[24px] rounded-[4px] flex items-center justify-center text-white font-mono text-[13px] font-bold bg-[#5f5f5f]">2</div>
              <div className="w-2 flex items-center justify-center text-[13px] font-bold text-[#5f5f5f]">:</div>
              <div className="w-[18px] h-[24px] rounded-[4px] flex items-center justify-center text-white font-mono text-[13px] font-bold bg-[#5f5f5f]">4</div>
              <div className="w-[18px] h-[24px] rounded-[4px] flex items-center justify-center text-white font-mono text-[13px] font-bold bg-[#5f5f5f]">3</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

function hexToHSLA(H: string) {
  let r = 0, g = 0, b = 0, a = 1;
  if (H.length >= 9) {
    r = parseInt(H.substring(1, 3), 16);
    g = parseInt(H.substring(3, 5), 16);
    b = parseInt(H.substring(5, 7), 16);
    a = parseInt(H.substring(7, 9), 16) / 255;
  } else if (H.length >= 7) {
    r = parseInt(H.substring(1, 3), 16);
    g = parseInt(H.substring(3, 5), 16);
    b = parseInt(H.substring(5, 7), 16);
  } else if (H.length === 5) {
    r = parseInt(H[1] + H[1], 16);
    g = parseInt(H[2] + H[2], 16);
    b = parseInt(H[3] + H[3], 16);
    a = parseInt(H[4] + H[4], 16) / 255;
  } else if (H.length === 4) {
    r = parseInt(H[1] + H[1], 16);
    g = parseInt(H[2] + H[2], 16);
    b = parseInt(H[3] + H[3], 16);
  } else {
    return { h: 0, s: 0, l: 50, a: 1 };
  }
  r /= 255; g /= 255; b /= 255;
  let cmin = Math.min(r, g, b), cmax = Math.max(r, g, b), delta = cmax - cmin, h = 0, s = 0, l = 0;
  if (delta == 0) h = 0;
  else if (cmax == r) h = ((g - b) / delta) % 6;
  else if (cmax == g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  h = Math.round(h * 60);
  if (h < 0) h += 360;
  l = (cmax + cmin) / 2;
  s = delta == 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  return { h, s: +(s * 100).toFixed(1), l: +(l * 100).toFixed(1), a };
}

function hslaToHex(h: number, s: number, l: number, a: number) {
  s /= 100; l /= 100;
  let c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2, r = 0, g = 0, b = 0;
  if (0 <= h && h < 60) { r = c; g = x; b = 0; }
  else if (60 <= h && h < 120) { r = x; g = c; b = 0; }
  else if (120 <= h && h < 180) { r = 0; g = c; b = x; }
  else if (180 <= h && h < 240) { r = 0; g = x; b = c; }
  else if (240 <= h && h < 300) { r = x; g = 0; b = c; }
  else if (300 <= h && h < 360) { r = c; g = 0; b = x; }
  r = Math.round((r + m) * 255); g = Math.round((g + m) * 255); b = Math.round((b + m) * 255);
  let alphaHex = Math.round(a * 255).toString(16).padStart(2, '0').toUpperCase();
  if (alphaHex === 'FF') alphaHex = '';
  return "#" + (1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1).toUpperCase() + alphaHex;
}

export const ColorDropdown = ({ value, onChange, position = 'bottom', align = 'left', iconType = 'default' }: { value: string, onChange: (val: string) => void, position?: 'top' | 'bottom', align?: 'left' | 'right' | 'center', iconType?: 'default' | 'text' | 'background' }) => {
  const { t } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const PRESETS = ['#84E160', '#666666', '#E0E0E0', '#FFFFFF', '#00B4FF', '#A0E885', '#FFD166', '#EF4444'];

  const [hsl, setHsl] = useState(() => hexToHSLA(value));

  useEffect(() => {
    const newHsl = hexToHSLA(value);
    if (hslaToHex(newHsl.h, newHsl.s, newHsl.l, newHsl.a).toUpperCase() !== hslaToHex(hsl.h, hsl.s, hsl.l, hsl.a).toUpperCase()) {
      setHsl(newHsl);
    }
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleHueChange = (newH: number) => {
    const nextHsl = { ...hsl, h: newH };
    setHsl(nextHsl);
    onChange(hslaToHex(nextHsl.h, nextHsl.s === 0 ? 100 : nextHsl.s, nextHsl.l === 0 || nextHsl.l === 100 ? 50 : nextHsl.l, nextHsl.a));
  };

  const handleAlphaChange = (newA: number) => {
    const nextHsl = { ...hsl, a: newA };
    setHsl(nextHsl);
    onChange(hslaToHex(nextHsl.h, nextHsl.s, nextHsl.l, nextHsl.a));
  };

  return (
    <div className="relative flex-[2]" ref={ref}>
      <div
        onClick={() => setIsOpen(!isOpen)}
        className={`flex border rounded overflow-hidden h-7 bg-white cursor-pointer transition-colors ${isOpen ? 'border-[#00B4FF]' : 'border-slate-200'}`}
      >
        <div className="flex-1 flex items-center justify-center">
          {iconType === 'text' ? (
            <div className="flex flex-col items-center justify-center mt-0.5">
              <span className="font-serif text-[15px] leading-none text-slate-400">A</span>
              <div className="w-4 h-[3px] mt-[1px]" style={{ backgroundColor: value }}></div>
            </div>
          ) : iconType === 'background' ? (
            <div className={`w-3.5 h-3.5 rounded-sm ${value === 'transparent' ? 'border-[1.5px] border-slate-200' : ''}`} style={{ backgroundColor: value === 'transparent' ? 'transparent' : value }}></div>
          ) : (
            <div className="w-3.5 h-3.5 rounded-sm" style={{ backgroundColor: value }}></div>
          )}
        </div>
        <div className="w-6 flex items-center justify-center border-l border-slate-200">
          <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
        </div>
      </div>

      {isOpen && (
        <div className={`absolute ${position === 'top' ? 'bottom-full mb-1' : 'top-full mt-1'} ${align === 'right' ? 'right-0' : align === 'center' ? 'left-1/2 -translate-x-21' : 'left-0'} w-[220px] bg-white border border-slate-100 rounded shadow-xl z-50 p-3 shadow-slate-200`}>
          <div className="flex items-center justify-between mb-4">
            <span className="text-[12px] font-semibold text-slate-600">{t('Color')}</span>
            <span className="text-[11px] font-mono text-slate-500 bg-slate-50 px-1.5 py-0.5 rounded">{value.toUpperCase()}</span>
            <div className="w-6 h-6 rounded border border-slate-200" style={{ backgroundColor: value }}></div>
          </div>

          <div className="space-y-4 mb-5">
            <div className="flex items-center space-x-3">
              <div className="relative w-5 h-5 rounded-full overflow-hidden shrink-0 cursor-pointer shadow-sm border border-slate-200" style={{ background: 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)' }}>
                <input
                  type="color"
                  value={value.substring(0, 7)}
                  onChange={(e) => onChange(e.target.value)}
                  className="absolute inset-0 opacity-0 w-[200%] h-[200%] cursor-pointer -translate-x-1/4 -translate-y-1/4"
                />
              </div>
              <div className="relative flex-1 h-1.5 rounded-full" style={{ background: 'linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)' }}>
                <input
                  type="range" min="0" max="360" value={hsl.h}
                  onChange={(e) => handleHueChange(Number(e.target.value))}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none bg-transparent m-0 [&::-webkit-slider-thumb]:w-[12px] [&::-webkit-slider-thumb]:h-[12px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-transparent"
                />
                <div className="absolute top-1/2 -translate-y-1/2 w-3 h-3 bg-white border border-slate-300 rounded-full shadow-sm pointer-events-none" style={{ left: `calc(${hsl.h / 360 * 100}% - ${12 * (hsl.h / 360)}px)` }}></div>
              </div>
            </div>

            <div className="flex items-center space-x-3">
              {/* <div className="w-5 shrink-0 flex items-center justify-center">
                 <div className="w-full border-t-[1.5px] border-dashed" style={{ borderColor: hslaToHex(hsl.h, hsl.s, hsl.l, 1), opacity: 0.4 }}></div>
               </div> */}
              <div className="relative flex-1 h-3 flex items-center">
                <div className="absolute left-0 h-[2px] w-full border-t-[1.5px] border-dashed z-0" style={{ borderColor: hslaToHex(hsl.h, hsl.s, hsl.l, 1), opacity: 0.4 }}></div>
                <div className="absolute right-0 h-[2px] z-0" style={{ backgroundColor: hslaToHex(hsl.h, hsl.s, hsl.l, 1), width: `calc(${100 - hsl.a * 100}% + ${12 * hsl.a - 6}px)` }}></div>
                <input
                  type="range" min="0" max="1" step="0.01" value={hsl.a}
                  onChange={(e) => handleAlphaChange(Number(e.target.value))}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer appearance-none bg-transparent m-0 z-10 [&::-webkit-slider-thumb]:w-[12px] [&::-webkit-slider-thumb]:h-[12px] [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:bg-transparent"
                />
                <div className="absolute top-1/2 -translate-y-1/2 w-[12px] h-[12px] rounded-full shadow-sm pointer-events-none z-10" style={{ backgroundColor: hslaToHex(hsl.h, hsl.s, hsl.l, 1), left: `calc(${hsl.a * 100}% - ${12 * hsl.a}px)` }}></div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between">
            {PRESETS.map(color => (
              <div
                key={color}
                onClick={() => onChange(color)}
                className={`w-4 h-4 rounded-[3px] cursor-pointer border ${value.toUpperCase() === color.toUpperCase() ? 'border-slate-400 scale-125 shadow-sm' : 'border-slate-200 hover:scale-110 transition-transform'}`}
                style={{ backgroundColor: color }}
              ></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
export const PanelSlider = ({ value, min = 0, max = 100, onChange, rightLabel }: { value: number, min?: number, max?: number, onChange?: (val: number) => void, rightLabel?: string }) => (
  <div className="flex items-center space-x-3 w-full">
    <input
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange?.(Number(e.target.value))}
      className="flex-1 h-1.5 bg-slate-200 rounded-full appearance-none outline-none accent-[#00B4FF]"
    />
    {rightLabel && <span className="text-[11px] text-slate-500 w-8 text-right shrink-0">{rightLabel}</span>}
  </div>
);
