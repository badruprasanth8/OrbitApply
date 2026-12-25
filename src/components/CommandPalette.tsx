import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Search, Lock, CornerDownLeft } from 'lucide-react';

export interface PaletteCommand {
  id: string;
  title: string;
  hint?: string;
  group: string;
  icon?: ReactNode;
  locked?: boolean;
  run: () => void;
}

export function CommandPalette({
  open,
  commands,
  onClose,
}: {
  open: boolean;
  commands: PaletteCommand[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (c) => c.title.toLowerCase().includes(q) || (c.hint ?? '').toLowerCase().includes(q) || c.group.toLowerCase().includes(q),
    );
  }, [commands, query]);

  const groups = useMemo(() => {
    const out: Array<{ name: string; items: PaletteCommand[] }> = [];
    for (const c of filtered) {
      const g = out[out.length - 1];
      if (g && g.name === c.group) g.items.push(c);
      else out.push({ name: c.group, items: [c] });
    }
    return out;
  }, [filtered]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCursor(0);
    }
  }, [open]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => Math.min(c + 1, filtered.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => Math.max(c - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const cmd = filtered[cursor];
        if (cmd) {
          onClose();
          cmd.run();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, filtered, cursor, onClose]);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  let flat = 0;

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            aria-label="Close command palette"
            className="fixed inset-0 z-[80] cursor-default bg-[#0F172A]/40 backdrop-blur-[2px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.div
            data-testid="command-palette"
            initial={{ opacity: 0, y: -10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="fixed left-1/2 top-[15vh] z-[85] w-[min(580px,calc(100vw-32px))] -translate-x-1/2 rounded-2xl border border-[#E2E8F0] bg-white overflow-hidden"
            style={{ boxShadow: '0 24px 64px -16px rgba(15,23,42,0.28), 0 4px 16px -4px rgba(15,23,42,0.08)' }}
          >
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#EEF2F7]">
              <Search size={15} className="text-[#94A3B8] shrink-0" />
              <input
                data-testid="palette-input"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a command or search…"
                className="flex-1 bg-transparent text-[14px] text-[#0F172A] placeholder-[#94A3B8] outline-none"
              />
              <kbd className="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[#E2E8F0] bg-[#F8FAFC] text-[10px] font-mono text-[#64748B]">
                esc
              </kbd>
            </div>

            <div ref={listRef} className="max-h-[46vh] overflow-y-auto py-1.5">
              {groups.length === 0 && (
                <div className="px-4 py-6 text-center text-xs text-[#94A3B8]">No commands match “{query}”.</div>
              )}
              {groups.map((g) => (
                <div key={g.name}>
                  <div className="px-4 pt-2.5 pb-1 font-mono text-[9px] font-bold tracking-[0.14em] uppercase text-[#94A3B8]">
                    {g.name}
                  </div>
                  {g.items.map((c) => {
                    const idx = flat++;
                    const active = idx === cursor;
                    return (
                      <button
                        key={c.id}
                        data-testid={`palette-cmd-${c.id}`}
                        data-active={active}
                        onMouseEnter={() => setCursor(idx)}
                        onClick={() => {
                          onClose();
                          c.run();
                        }}
                        className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                          active ? 'bg-[#F1F5F9]' : 'bg-white'
                        }`}
                      >
                        <span className={`w-5 flex items-center justify-center shrink-0 ${c.locked ? 'text-[#94A3B8]' : 'text-[#475569]'}`}>
                          {c.icon}
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className={`block text-[13px] truncate ${c.locked ? 'text-[#94A3B8]' : 'text-[#0F172A]'}`}>
                            {c.title}
                          </span>
                          {c.hint && (
                            <span className="block text-[11px] text-[#94A3B8] truncate">{c.hint}</span>
                          )}
                        </span>
                        {c.locked ? (
                          <Lock size={12} className="text-[#CBD5E1] shrink-0" aria-label="Locked" />
                        ) : (
                          active && <CornerDownLeft size={12} className="text-[#94A3B8] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="flex items-center gap-3 px-4 py-2 border-t border-[#EEF2F7] bg-[#FBFCFE] text-[10px] font-mono text-[#94A3B8]">
              <span><kbd className="px-1 rounded border border-[#E2E8F0] bg-white">↑↓</kbd> navigate</span>
              <span><kbd className="px-1 rounded border border-[#E2E8F0] bg-white">↵</kbd> run</span>
              <span><kbd className="px-1 rounded border border-[#E2E8F0] bg-white">esc</kbd> close</span>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
