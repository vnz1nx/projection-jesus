import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type ContextMenuItemVariant = 'default' | 'highlight' | 'live' | 'preview' | 'danger';

export interface ContextMenuActionItem {
  id?: string;
  type?: 'item';
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  variant?: ContextMenuItemVariant;
  disabled?: boolean;
  onSelect: () => void;
}

export interface ContextMenuDividerItem {
  id?: string;
  type: 'divider';
}

export type ContextMenuItem = ContextMenuActionItem | ContextMenuDividerItem;

export interface ContextMenuPosition {
  x: number;
  y: number;
}

export interface ContextMenuProps {
  position: ContextMenuPosition | null;
  items: ContextMenuItem[];
  header?: string;
  onClose: () => void;
}

const VIEWPORT_MARGIN = 8;

function getVariantClasses(variant: ContextMenuItemVariant | undefined): string {
  switch (variant) {
    case 'live':
      return 'text-tally-live hover:bg-tally-live/15 focus-visible:bg-tally-live/15';
    case 'preview':
      return 'text-tally-preview hover:bg-tally-preview/15 focus-visible:bg-tally-preview/15';
    case 'highlight':
      return 'text-gold hover:bg-gold/15 focus-visible:bg-gold/15';
    case 'danger':
      return 'text-tally-live/90 hover:bg-tally-live/15 hover:text-tally-live focus-visible:bg-tally-live/15';
    case 'default':
    default:
      return 'text-ink hover:bg-elevated focus-visible:bg-elevated';
  }
}

export const ContextMenu = React.memo<ContextMenuProps>(({ position, items, header, onClose }) => {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<ContextMenuPosition | null>(position);
  const [positioned, setPositioned] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);

  const actionableIndices = React.useMemo(() => {
    const indices: number[] = [];
    items.forEach((item, idx) => {
      if (item.type !== 'divider' && !item.disabled) {
        indices.push(idx);
      }
    });
    return indices;
  }, [items]);

  // Recalcula posição clampeada dentro da viewport sem piscar
  useLayoutEffect(() => {
    if (!position) {
      setCoords(null);
      setPositioned(false);
      setActiveIndex(-1);
      return;
    }

    const menuEl = menuRef.current;
    if (!menuEl) {
      setCoords(position);
      setPositioned(true);
      return;
    }

    const rect = menuEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const clampedX = Math.max(
      VIEWPORT_MARGIN,
      Math.min(position.x, vw - rect.width - VIEWPORT_MARGIN)
    );
    const clampedY = Math.max(
      VIEWPORT_MARGIN,
      Math.min(position.y, vh - rect.height - VIEWPORT_MARGIN)
    );

    setCoords({ x: clampedX, y: clampedY });
    setPositioned(true);
    setActiveIndex(-1);
  }, [position, items.length, header]);

  // Fecha com Esc, clique fora, scroll externo ou resize/blur + navegação por setas
  useEffect(() => {
    if (!position) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }

      if (actionableIndices.length === 0) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => {
          const pos = actionableIndices.indexOf(prev);
          const nextPos = pos === -1 || pos >= actionableIndices.length - 1 ? 0 : pos + 1;
          return actionableIndices[nextPos];
        });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((prev) => {
          const pos = actionableIndices.indexOf(prev);
          const nextPos = pos <= 0 ? actionableIndices.length - 1 : pos - 1;
          return actionableIndices[nextPos];
        });
      } else if (e.key === 'Home') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex(actionableIndices[0]);
      } else if (e.key === 'End') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex(actionableIndices[actionableIndices.length - 1]);
      } else if ((e.key === 'Enter' || e.key === ' ') && activeIndex >= 0) {
        const chosen = items[activeIndex];
        if (chosen && chosen.type !== 'divider' && !chosen.disabled) {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          chosen.onSelect();
        }
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    const handleScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      onClose();
    };

    const handleWindowDismiss = () => {
      onClose();
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('mousedown', handleMouseDown, true);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleWindowDismiss);
    window.addEventListener('blur', handleWindowDismiss);

    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('mousedown', handleMouseDown, true);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleWindowDismiss);
      window.removeEventListener('blur', handleWindowDismiss);
    };
  }, [position, actionableIndices, activeIndex, items, onClose]);

  if (!position || items.length === 0 || typeof document === 'undefined') {
    return null;
  }

  const renderX = coords?.x ?? position.x;
  const renderY = coords?.y ?? position.y;

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={header || 'Menu de contexto'}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        left: `${renderX}px`,
        top: `${renderY}px`,
        visibility: positioned ? 'visible' : 'hidden',
      }}
      className="fixed z-[100] min-w-[216px] max-w-[280px] overflow-hidden rounded-lg border border-white/15 bg-surface py-1 text-xs shadow-2xl"
    >
      {header && (
        <div className="truncate border-b border-white/10 bg-chassis/75 px-3 py-1.5 text-[11px] font-semibold text-ink-secondary">
          {header}
        </div>
      )}

      <div className="py-0.5">
        {items.map((item, idx) => {
          if (item.type === 'divider') {
            return (
              <div
                key={item.id ?? `divider-${idx}`}
                role="separator"
                className="my-1 h-px bg-white/10"
              />
            );
          }

          const isActive = idx === activeIndex;
          return (
            <button
              key={item.id ?? `${item.label}-${idx}`}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              aria-disabled={item.disabled || undefined}
              onMouseEnter={() => {
                if (!item.disabled) setActiveIndex(idx);
              }}
              onClick={() => {
                if (item.disabled) return;
                onClose();
                item.onSelect();
              }}
              className={`flex w-full items-center justify-between gap-2.5 px-3 py-1.5 text-left font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${getVariantClasses(
                item.variant
              )} ${isActive ? 'bg-elevated/90' : ''}`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {item.icon && (
                  <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </span>
              {item.shortcut && (
                <span className="shrink-0 font-mono text-[10px] text-ink-muted">
                  {item.shortcut}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>,
    document.body
  );
});
