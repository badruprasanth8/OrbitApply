import { useEffect, useRef, useState, type ReactNode } from 'react';
import { MoreHorizontal, Lock } from 'lucide-react';

export interface BottomTabItem<T extends string> {
  id: T;
  label: string;
  icon: ReactNode;
  locked?: boolean;
  lockedHint?: string;
  badge?: number;
}

interface Props<T extends string> {
  /** Tabs shown directly in the bar — keep to 4 or 5 for phone widths. */
  items: Array<BottomTabItem<T>>;
  /** Remaining tabs, reachable through the "More" sheet. */
  moreItems?: Array<BottomTabItem<T>>;
  active: T;
  onSelect: (id: T) => void;
  ariaLabel: string;
}

/**
 * Kite-style bottom tab bar for phone widths — rendered as a normal flex child
 * at the end of the app column (no overlay, no padding hacks). Hidden at sm+
 * where the side rail takes over. Overflow sections live in the More sheet.
 */
export function BottomTabBar<T extends string>({ items, moreItems = [], active, onSelect, ariaLabel }: Props<T>) {
  const [moreOpen, setMoreOpen] = useState(false);
  const sheetRef = useRef<HTMLDivElement>(null);
  const moreTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    // Move focus into the sheet — otherwise Shift+Tab from the trigger reaches
    // background tabs that can be activated through the open dialog.
    sheetRef.current?.querySelector('button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMoreOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);

  const wasOpenRef = useRef(false);
  useEffect(() => {
    // Restore focus to the trigger only when the sheet actually closed — never on mount.
    if (!moreOpen && wasOpenRef.current) moreTriggerRef.current?.focus();
    wasOpenRef.current = moreOpen;
  }, [moreOpen]);

  const pick = (id: T, locked?: boolean) => {
    setMoreOpen(false);
    onSelect(id);
    void locked; // locked handling lives in the caller's onSelect (guardMode etc.)
  };

  const tabButton = (item: BottomTabItem<T>, inSheet = false) => (
    <button
      key={item.id}
      type="button"
      data-testid={`bottom-tab-${item.id}`}
      data-locked={item.locked || undefined}
      aria-current={active === item.id ? 'page' : undefined}
      title={item.locked ? item.lockedHint : item.label}
      onClick={() => pick(item.id, item.locked)}
      className={inSheet
        ? `flex w-full items-center gap-3 px-5 py-3.5 text-left text-sm font-medium ${item.locked ? 'text-[#0F172A]/30' : 'text-[#0F172A] hover:bg-[#F8FAFC]'}`
        : `relative flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 min-w-0 ${
            item.locked ? 'text-[#0F172A]/30' : active === item.id ? 'text-[#0052CC]' : 'text-[#0F172A]/60'
          }`}
    >
      <span className="relative">
        {item.icon}
        {item.locked && (
          <span className="absolute -top-1.5 -right-2.5 w-4 h-4 rounded-full bg-[#E2E8F0] border border-[#CBD5E1] flex items-center justify-center" aria-hidden="true">
            <Lock size={9} className="text-[#64748B]" strokeWidth={2.4} />
          </span>
        )}
        {!item.locked && item.badge != null && item.badge > 0 && (
          <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-0.5 rounded-full bg-[#F59E0B] text-white text-[9px] font-bold font-mono flex items-center justify-center" aria-hidden="true">
            {item.badge}
          </span>
        )}
      </span>
      <span className={inSheet ? '' : 'text-[9px] leading-tight truncate max-w-full'}>{item.label}</span>
    </button>
  );

  return (
    <>
      <nav aria-label={ariaLabel} className="sm:hidden shrink-0 flex items-stretch border-t border-[#E2E8F0] bg-white pb-[env(safe-area-inset-bottom)]">
        {items.map((item) => tabButton(item))}
        {moreItems.length > 0 && (
          <button
            ref={moreTriggerRef}
            type="button"
            data-testid="bottom-tab-more"
            aria-expanded={moreOpen}
            aria-label="More sections"
            onClick={() => setMoreOpen(true)}
            className={`flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 ${moreOpen ? 'text-[#0052CC]' : 'text-[#0F172A]/60'}`}
          >
            <MoreHorizontal size={22} />
            <span className="text-[9px] leading-tight">More</span>
          </button>
        )}
      </nav>
      {moreOpen && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-[#0F172A]/35 sm:hidden" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setMoreOpen(false); }}>
          <div
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-label="More sections"
            className="rounded-t-2xl bg-white pb-[calc(env(safe-area-inset-bottom)+8px)] pt-2 shadow-xl"
            onKeyDown={(e) => {
              if (e.key !== 'Tab' || !sheetRef.current) return;
              const focusables = Array.from(sheetRef.current.querySelectorAll<HTMLElement>('button'));
              if (!focusables.length) return;
              const first = focusables[0];
              const last = focusables[focusables.length - 1];
              if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
              else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }}
          >
            <div className="mx-auto mb-1 h-1 w-10 rounded-full bg-[#E2E8F0]" aria-hidden="true" />
            {moreItems.map((item) => tabButton(item, true))}
          </div>
        </div>
      )}
    </>
  );
}
