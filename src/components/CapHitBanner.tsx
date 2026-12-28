import { useEffect, useState } from 'react';
import { KeyRound, X } from 'lucide-react';
import { CAP_HIT_EVENT, type CapHitDetail } from '../lib/capHit';
import { useHostedMode } from './HostedAccountMenu';

/**
 * Free-tier cap-hit banner — hosted mode only.
 *
 * When the daily free-tier AI cap is hit, every AI operation starts failing
 * with 429. Without this banner the failure is indistinguishable from the
 * product being broken. The banner repeats the server's honest message and
 * offers the two real choices: connect your own key (unlimited) or wait for
 * the daily reset. Dismissal is session-only — a persistent dismissal would
 * hide the next cap hit, which is exactly the information the user needs.
 */
export function CapHitBanner({ onOpenAiSettings }: { onOpenAiSettings: () => void }) {
  const hosted = useHostedMode();
  const [detail, setDetail] = useState<CapHitDetail | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!hosted) return;
    const onHit = (ev: Event) => {
      const d = (ev as CustomEvent<CapHitDetail>).detail;
      if (d && typeof d.message === 'string') {
        setDetail(d);
        setDismissed(false);
      }
    };
    window.addEventListener(CAP_HIT_EVENT, onHit);
    return () => window.removeEventListener(CAP_HIT_EVENT, onHit);
  }, [hosted]);

  if (!detail || dismissed) return null;

  return (
    <div
      data-testid="cap-hit-banner"
      className="mx-4 mt-2 flex items-start gap-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E]"
    >
      <KeyRound size={15} className="shrink-0 mt-0.5" />
      <span className="flex-1">
        <strong>Daily free-tier limit reached.</strong> {detail.message}{' '}
        AI features resume at midnight UTC — or connect your own provider key for unlimited use with no queue.
      </span>
      <button
        type="button"
        onClick={onOpenAiSettings}
        className="shrink-0 rounded-md bg-[#92400E] px-2.5 py-1 font-semibold text-white hover:bg-[#78350F]"
      >
        Connect a key
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setDismissed(true)}
        className="shrink-0 text-[#92400E]/60 hover:text-[#92400E]"
      >
        <X size={14} />
      </button>
    </div>
  );
}
