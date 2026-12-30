import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';

export interface ContextMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  shortcut?: string;
  badge?: string;
  disabled?: boolean;
  onClick?: () => void;
  items?: ContextMenuItem[]; // For submenus
  type?: 'item' | 'separator' | 'header' | 'category';
  showChevron?: boolean;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
  className?: string;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose, className = '' }) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<{ id: string, rect: DOMRect } | null>(null);
  const hoverTimer = useRef<number | null>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onClose();
      }
    };

    // Use mousedown instead of click to close sooner
    document.addEventListener('mousedown', handleClickOutside);
    // Also close on escape key
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    };
  }, [onClose]);

  // Adjust position to not go off-screen
  const [position, setPosition] = useState({ x, y });
  
  useEffect(() => {
    if (menuRef.current) {
      const rect = menuRef.current.getBoundingClientRect();
      let newX = x;
      let newY = y;

      if (x + rect.width > window.innerWidth) {
        newX = window.innerWidth - rect.width - 5;
      }
      if (y + rect.height > window.innerHeight) {
        newY = y - rect.height;
        if (newY < 0) {
          newY = window.innerHeight - rect.height - 5;
        }
      }
      
      setPosition({ 
        x: Math.max(5, newX), 
        y: Math.max(5, newY) 
      });
    }
  }, [x, y]);

  const isSubmenu = className.includes('!relative');

  const menuContent = (
    <div
      ref={menuRef}
      className={`fixed z-[9999] bg-white dark:bg-[#1B1D21] border border-slate-200/90 dark:border-[#2A2D34] shadow-2xl rounded-xl py-1.5 px-1.5 min-w-[228px] max-w-[320px] text-[12.5px] text-slate-700 dark:text-slate-200 overflow-y-auto overflow-x-hidden scrollbar-thin animate-dropdown-in ${className}`}
      style={isSubmenu ? { maxHeight: 'calc(100vh - 20px)' } : { left: position.x, top: position.y, maxHeight: 'calc(100vh - 10px)' }}
      onContextMenu={(e) => e.preventDefault()} // Prevent native context menu from opening on top
    >
      {items.map((item, index) => {
        if (item.type === 'separator') {
          return <div key={`sep-${index}`} className="h-px bg-slate-100 dark:bg-[#2A2D34] my-1.5 mx-1.5" />;
        }

        if (item.type === 'category') {
          return (
            <div
              key={item.id}
              className="px-2.5 pt-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 select-none"
            >
              {item.label}
            </div>
          );
        }
        
        if (item.type === 'header') {
          return (
            <div key={item.id} className="px-2.5 py-1.5 mb-1 text-slate-700 dark:text-slate-200 font-semibold text-center bg-[#EEF3FF] dark:bg-[#23262B] rounded-lg text-[12px]">
              {item.label}
            </div>
          );
        }

        const hasSubmenu = item.items && item.items.length > 0;
        const isActive = activeSubmenu?.id === item.id;

        return (
          <div
            key={item.id}
            className="relative"
            onMouseEnter={(e) => {
              if (hoverTimer.current) clearTimeout(hoverTimer.current);
              setActiveSubmenu({ id: item.id, rect: e.currentTarget.getBoundingClientRect() });
            }}
            onMouseLeave={() => {
              if (hoverTimer.current) clearTimeout(hoverTimer.current);
              hoverTimer.current = window.setTimeout(() => {
                setActiveSubmenu(null);
              }, 300);
            }}
          >
            <button
              disabled={item.disabled}
              onClick={(e) => {
                if (item.disabled) return;
                if (hasSubmenu) {
                  e.stopPropagation();
                } else {
                  item.onClick?.();
                  onClose();
                }
              }}
              className={`w-full flex items-center px-2.5 py-1.5 rounded-lg transition-colors ${
                item.disabled
                  ? 'opacity-45 text-slate-400 dark:text-slate-500 cursor-not-allowed'
                  : 'hover:bg-slate-100 dark:hover:bg-[#252830] hover:text-slate-900 dark:hover:text-white cursor-pointer'
              }`}
            >
              {item.icon && (
                <div className="w-5 flex justify-center mr-2.5 shrink-0 [&>svg]:w-4 [&>svg]:h-4">
                  {item.icon}
                </div>
              )}
              <span className="flex-1 text-left font-medium truncate">{item.label}</span>

              {item.badge && (
                <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#252830] text-slate-400 dark:text-slate-500 ml-2 shrink-0">
                  {item.badge}
                </span>
              )}

              {item.shortcut && (
                <span className="text-slate-400 text-[10px] ml-3">{item.shortcut}</span>
              )}
              
              {(hasSubmenu || item.showChevron) && (
                <ChevronRight className="w-3.5 h-3.5 text-slate-400 ml-2 shrink-0" />
              )}
            </button>

            {hasSubmenu && isActive && activeSubmenu && (
              <div 
                className="fixed z-[10000]"
                style={{
                  left: Math.min(activeSubmenu.rect.right - 2, window.innerWidth - 240),
                  top: Math.max(8, Math.min(activeSubmenu.rect.top, window.innerHeight - 280))
                }}
                onMouseEnter={() => {
                  if (hoverTimer.current) clearTimeout(hoverTimer.current);
                }}
              >
                <ContextMenu
                  x={0}
                  y={0}
                  items={item.items!}
                  onClose={onClose}
                  className="!relative shadow-xl"
                />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );

  // If this is a submenu (indicated by !relative className), don't use a portal for it, 
  // so it stays nested in the parent's DOM for layout and hover logic.
  if (className.includes('!relative')) {
    return menuContent;
  }

  return createPortal(menuContent, document.body);
};
