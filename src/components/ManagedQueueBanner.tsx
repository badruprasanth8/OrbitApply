import { useEffect, useState } from 'react';
import { Clock, KeyRound } from 'lucide-react';

interface QueueStatus {
  running: number;
  waiting: number;
  myPosition: number | null;
  managed: boolean;
}

/**
 * Managed-inference queue banner — hosted free-tier only.
 *
 * The hosted cloud service enforces one-at-a-time inference for free
 * accounts because the shared hardware physically cannot parallelize small
 * models. Without surfacing it, a queued request looks like a broken
 * spinner. This banner polls the service-layer status endpoint and makes
 * the wait honest: your position, plus the way out (your own API key —
 * BYO-key tenants bypass both the queue and the meter entirely).
 *
 * Self-hosted / desktop: the endpoint does not exist on the OSS backend,
 * the probe fails, and the banner never renders — zero noise where the
 * concept doesn't apply.
 */
export function ManagedQueueBanner({ onOpenAiSettings }: { onOpenAiSettings: () => void }) {
  const [status, setStatus] = useState<QueueStatus | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | null = null;
    const probe = async () => {
      try {
        const res = await fetch('/api/queue/status');
        // a 404 is a permanent condition, not a transient failure: the OSS
        // backend never gains this route at runtime, so continuing to poll
        // is 17k requests/day of pure console+network noise on self-hosted
        // installs (mobile-verified: the spam dominates the devtools log).
        if (res.status === 404) {
          if (timer) clearInterval(timer);
          return;
        }
        if (!res.ok) return; // transient upstream failure — keep probing
        const body = await res.json();
        // an explicit managed:false is as permanent as a 404 (self-hosted
        // backends answering honestly): retire instead of polling forever.
        if (body && body.managed === false) {
          if (timer) clearInterval(timer);
          if (alive) setStatus(null);
          return;
        }
        // validate at the trust boundary: the hosted service is upstream of
        // this UI, and an unexpected shape must degrade to hidden, never render
        if (
          alive
          && body
          && body.managed === true
          && Number.isFinite(body.running)
          && Number.isFinite(body.waiting)
          && (body.myPosition === null || Number.isFinite(body.myPosition))
        ) {
          setStatus({ running: body.running, waiting: body.waiting, myPosition: body.myPosition, managed: true });
        } else if (alive) setStatus(null);
      } catch {
        /* self-hosted or offline — hidden */
      }
    };
    void probe();
    timer = setInterval(probe, 5000);
    return () => { alive = false; if (timer) clearInterval(timer); };
  }, []);

  if (!status) return null;
  const queued = status.myPosition !== null && status.myPosition > 0;
  const busy = status.waiting > 0 || status.running > 0;
  if (!queued && !busy) return null;

  return (
    <div
      data-testid="managed-queue-banner"
      className="mx-4 mt-2 flex items-center gap-3 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-2.5 text-xs text-[#92400E]"
    >
      <Clock size={15} className="shrink-0" />
      <span className="flex-1">
        {queued ? (
          <>
            <strong>Your AI request is queued</strong> — position {status.myPosition} of {status.waiting}.
            Free-tier inference shares one small model, one at a time.
          </>
        ) : (
          <>
            <strong>Free-tier AI is busy</strong> — {status.waiting + status.running} request{status.waiting + status.running === 1 ? '' : 's'} on the shared model right now; yours may wait a moment.
          </>
        )}
      </span>
      <button
        data-testid="queue-byok-cta"
        onClick={onOpenAiSettings}
        className="flex items-center gap-1.5 rounded-md border border-[#F59E0B] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#B45309] hover:bg-[#FEF3C7] transition-colors shrink-0"
      >
        <KeyRound size={12} />
        Skip the queue — use your own key
      </button>
    </div>
  );
}
