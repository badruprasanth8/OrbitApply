import { useEffect, useState } from 'react';
import { KeyRound, X, Zap } from 'lucide-react';
import { useHostedMode } from './HostedAccountMenu';

const DISMISS_KEY = 'resume-scan-byok-onboarding-dismissed';

/**
 * First-run BYOK onboarding — hosted mode only.
 *
 * Every hosted user starts on the free shared model: a FIFO queue with a
 * daily operation cap, because one small model physically serves everyone.
 * Users who never open Settings only discover the limits when they hit the
 * cap — by then the product feels broken. This card makes the business model
 * explicit on day one: bring your own key (unlimited, no queue) or stay on
 * the free tier knowingly. Dismissal persists per browser; the card never
 * shows for users who already configured their own provider, and never in
 * self-hosted/desktop mode where the concept doesn't exist.
 */
export function ByokOnboarding({ onOpenAiSettings }: { onOpenAiSettings: () => void }) {
  const hosted = useHostedMode();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!hosted) return;
    // browsers with DOM storage disabled throw on any access — a blocked
    // storage API must never crash the workspace, the card just re-shows
    try { if (localStorage.getItem(DISMISS_KEY) === '1') return; } catch { /* storage disabled */ }
    let alive = true;
    (async () => {
      try {
        const res = await fetch('/api/ai/provider-status');
        if (!res.ok) return;
        const body = await res.json();
        // the hosted free tier provisions the shared local model server; any
        // other provider means the user already brought their own key — nothing
        // to onboard. validate the shape at the trust boundary before trusting it.
        if (alive && body && typeof body.providerId === 'string') {
          const shared = ['local_model_server', 'lmstudio', 'ollama'].some((x) => body.providerId.includes(x));
          if (shared) setVisible(true);
        }
      } catch {
        /* provider probe failing must never block the workspace — stay hidden */
      }
    })();
    return () => { alive = false; };
  }, [hosted]);

  if (!visible) return null;
  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* storage disabled — dismiss for this session only */ }
    setVisible(false);
  };

  return (
    <div
      data-testid="byok-onboarding"
      className="mx-4 mt-2 flex items-start gap-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-3 text-xs text-[#1E3A8A]"
    >
      <Zap size={15} className="shrink-0 mt-0.5" />
      <span className="flex-1">
        <strong>You're on the free shared AI</strong> — one small model serves everyone, first-in-first-out,
        10 operations a day. Connect your own provider key (OpenAI, Claude, others) for unlimited use with no queue —
        your key never leaves your workspace.
      </span>
      <button
        data-testid="byok-connect-cta"
        onClick={() => { onOpenAiSettings(); dismiss(); }}
        className="flex items-center gap-1.5 rounded-md border border-[#3B82F6] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] hover:bg-[#DBEAFE] transition-colors shrink-0"
      >
        <KeyRound size={12} />
        Connect your key
      </button>
      <button
        data-testid="byok-dismiss"
        onClick={dismiss}
        aria-label="Stay on the free tier"
        className="shrink-0 rounded p-0.5 text-[#3B82F6] hover:bg-[#DBEAFE]"
      >
        <X size={13} />
      </button>
    </div>
  );
}
