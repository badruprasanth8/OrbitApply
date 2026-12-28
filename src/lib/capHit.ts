/**
 * Free-tier cap-hit surfacing.
 *
 * The cloud service meters AI operations on the shared free tier and answers
 * 429 with `{ error, used, limit }` when the daily cap is hit. Callers see an
 * exception — but nothing in the UI explains WHY everything suddenly fails,
 * so the product looks broken exactly when the business model should be
 * speaking. This observer wraps window.fetch once, watches for the cap-shape
 * 429 without consuming the response, and broadcasts an event the banner
 * listens for. It never alters requests or responses.
 */
export const CAP_HIT_EVENT = 'resume-scan:cap-hit';

export interface CapHitDetail {
  message: string;
  used?: number;
  limit?: number;
}

export function installCapHitObserver(): void {
  if (typeof globalThis.fetch !== 'function') return;
  const marker = '__capHitInstalled';
  const w = globalThis as unknown as Record<string, unknown>;
  if (w[marker]) return;
  w[marker] = true;
  const original = globalThis.fetch.bind(globalThis);
  globalThis.fetch = async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const res = await original(...args);
    if (res.status === 429) {
      // clone before reading — the caller owns the real body
      try {
        const body = (await res.clone().json()) as Record<string, unknown> | null;
        if (body && typeof body.limit === 'number' && /free-tier/i.test(String(body.error ?? ''))) {
          const detail: CapHitDetail = {
            message: String(body.error),
            used: typeof body.used === 'number' ? body.used : undefined,
            limit: body.limit,
          };
          globalThis.dispatchEvent(new CustomEvent<CapHitDetail>(CAP_HIT_EVENT, { detail }));
        }
      } catch {
        /* non-json 429s are rate limits, not cap hits */
      }
    }
    return res;
  };
}
