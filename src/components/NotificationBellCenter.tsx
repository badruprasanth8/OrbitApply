import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, Check, AlertTriangle, Puzzle, Mail, Sparkles, X } from 'lucide-react';

export type BellItemState = {
  plugin: boolean;
  email: boolean;
  ai: boolean;
};

/**
 * Ringing Bell Action Center — a whisper-clean top-bar bell that rings
 * (pendulum) whenever any of the 3 core readiness items needs attention,
 * and expands into a crisp popover with direct fix actions.
 */
export function NotificationBellCenter({
  pluginConnected,
  emailConnected,
  onConnectEmail,
  onConfigureAi,
  onGetPlugin,
}: {
  pluginConnected: boolean;
  emailConnected: boolean;
  onConnectEmail: () => void;
  onConfigureAi: () => void;
  onGetPlugin: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      try {
        const res = await fetch('/api/ai/provider-status').then((r) => r.json());
        if (!cancelled) setAiConfigured(Boolean(res?.connected));
      } catch {
        if (!cancelled) setAiConfigured(false);
      }
    };
    void check();
    const t = window.setInterval(check, 20000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, []);

  // Close on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    // capture-phase click listener in addition to mousedown: covers tab/rail
    // navigation clicks, synthetic .click() activations, and any path where
    // a mousedown target gets re-targed before reaching the document
    const onClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('click', onClickOutside, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('click', onClickOutside, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const items = [
    {
      id: 'plugin',
      icon: Puzzle,
      title: 'Chrome Plugin',
      ok: pluginConnected,
      okText: 'Connected — fills forms in your browser',
      missingText: 'Not connected — install to fill applications in 1 click',
      actionLabel: 'Download & Pair Plugin',
      action: () => {
        setOpen(false);
        onGetPlugin();
      },
      testid: 'bell-plugin',
    },
    {
      id: 'email',
      icon: Mail,
      title: 'Email & OTP Inbox',
      ok: emailConnected,
      okText: 'Connected — verification codes arrive automatically',
      missingText: 'Not connected — OTP codes cannot reach you yet',
      actionLabel: 'Connect Email',
      action: () => {
        setOpen(false);
        onConnectEmail();
      },
      testid: 'bell-email',
    },
    {
      id: 'ai',
      icon: Sparkles,
      title: 'AI / LLM Model',
      ok: aiConfigured === true,
      okText: 'Configured — tailoring and polish powered on',
      missingText: aiConfigured === null ? 'Checking…' : 'AI Model Provider Not Connected — AI Editor cannot edit until a model is reachable',
      actionLabel: 'Connect AI',
      action: () => {
        setOpen(false);
        onConfigureAi();
      },
      testid: 'bell-ai',
    },
  ];

  const missingCount = items.filter((i) => !i.ok).length;

  return (
    <div className="relative" ref={wrapRef}>
      <button
        onClick={() => setOpen((v) => !v)}
        data-testid="notification-bell"
        className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${
          missingCount > 0 ? 'text-[#B45309] hover:bg-[#FFFBEB]' : 'text-[#475569] hover:bg-[#F1F5F9]'
        }`}
        title={missingCount > 0 ? `${missingCount} setup item${missingCount > 1 ? 's' : ''} need attention` : 'All systems connected'}
      >
        <motion.span
          animate={missingCount > 0 ? { rotate: [0, -14, 14, -10, 10, -5, 5, 0] } : { rotate: 0 }}
          transition={missingCount > 0 ? { duration: 1.1, repeat: Infinity, repeatDelay: 3.2, ease: 'easeInOut' } : { duration: 0.2 }}
          style={{ transformOrigin: 'top center', display: 'inline-flex' }}
        >
          <Bell size={16} />
        </motion.span>
        {missingCount > 0 && (
          <motion.span
            data-testid="bell-badge"
            className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#F59E0B] text-white text-[9px] font-bold flex items-center justify-center border border-white"
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 500, damping: 18 }}
          >
            {missingCount}
          </motion.span>
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            data-testid="bell-popover"
            className="absolute right-0 top-full mt-2 w-[340px] max-w-[calc(100vw-16px)] rounded-xl bg-white border border-[#E2E8F0] shadow-[0_12px_40px_-8px_rgba(15,23,42,0.18)] z-[60] overflow-hidden"
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#F1F5F9]">
              <span className="text-xs font-bold text-[#0F172A]">Setup &amp; Connections</span>
              <button onClick={() => setOpen(false)} className="p-1 rounded-md text-[#94A3B8] hover:text-[#0F172A] hover:bg-[#F1F5F9]">
                <X size={13} />
              </button>
            </div>
            <div className="p-2.5 space-y-1.5">
              {items.map((item, i) => {
                const Icon = item.icon;
                return (
                  <motion.div
                    key={item.id}
                    data-testid={item.testid}
                    className={`rounded-lg border px-3 py-2.5 ${item.ok ? 'border-[#E2E8F0] bg-white' : 'border-[#F59E0B]/40 bg-[#FFFBEB]'}`}
                    initial={{ opacity: 0, x: -8 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.05 * i }}
                  >
                    <div className="flex items-center gap-2.5">
                      <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${item.ok ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#F59E0B]/15 text-[#B45309]'}`}>
                        <Icon size={14} />
                      </span>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-[#0F172A]">{item.title}</span>
                          {item.ok ? (
                            <Check size={12} className="text-emerald-600" />
                          ) : (
                            <AlertTriangle size={11} className="text-[#B45309]" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#64748B] leading-snug mt-0.5">{item.ok ? item.okText : item.missingText}</div>
                      </div>
                    </div>
                    {!item.ok && (
                      <button
                        onClick={item.action}
                        data-testid={`${item.testid}-action`}
                        className="mt-2 w-full px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] transition-colors"
                      >
                        {item.actionLabel}
                      </button>
                    )}
                  </motion.div>
                );
              })}
            </div>
            {missingCount === 0 && (
              <div className="px-4 pb-3.5 text-center text-[11px] text-[#047857] font-medium">
                Everything connected — you are fully set up
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
