/**
 * Recruiter-thread tracking — anti-ghosting for inbound interest (#213).
 *
 * The decaying-opportunity truth: a recruiter message unanswered for days
 * rarely converts. Threads are user-logged (paste the inbound, or just the
 * facts) — the product tracks age honestly and surfaces what is decaying.
 * No scraping, no invented data: the user logs what they received.
 */

export interface RecruiterThread {
  id: string;
  recruiterName: string;
  company: string;
  channel: string;
  /** when the recruiter's latest inbound message arrived — user-declared,
   * because logging time is not arrival time: an already-cold message must
   * not start warm just because it was logged today */
  lastInboundAt: string;
  /** when the user last replied — null means never */
  lastReplyAt: string | null;
  note: string;
  createdAt: string;
  /** mutation clock for cross-tab merge — newest version of an id wins */
  updatedAt: string;
  /** tombstone: deleted threads stay in storage so a stale tab cannot
   * resurrect them by merging its older copy back in */
  deleted?: boolean;
}

const KEY = 'resume-scan-recruiter-threads';

function readAll(): RecruiterThread[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((t) => t && typeof t.id === 'string' && typeof t.lastInboundAt === 'string') : [];
  } catch {
    return [];
  }
}

/** live threads — tombstones filtered */
export function loadThreads(): RecruiterThread[] {
  return readAll().filter((t) => !t.deleted);
}

/**
 * Merge-write, never blind-replace: the stored list may carry threads another
 * tab logged since this one loaded. newest updatedAt wins per id; tombstones
 * win over non-tombstones at equal-or-newer timestamps so deletes propagate.
 * Returns false when storage rejects the write — the caller must surface
 * that honestly instead of letting the edit look saved.
 */
export function persistThreads(local: RecruiterThread[]): boolean {
  try {
    const stored = readAll();
    const byId = new Map<string, RecruiterThread>();
    for (const t of stored) byId.set(t.id, t);
    for (const t of local) {
      const prev = byId.get(t.id);
      // a tombstone always wins: there is no un-delete in the product, so a
      // newer non-deleted copy can only come from a tab that never saw the
      // deletion — letting it win would resurrect what the user removed.
      if (prev?.deleted) continue;
      if (!prev || String(t.updatedAt ?? '') >= String(prev.updatedAt ?? '')) {
        byId.set(t.id, t);
      }
    }
    // stored threads this tab never knew about survive the write
    for (const t of stored) {
      if (!local.some((l) => l.id === t.id)) byId.set(t.id, t);
    }
    localStorage.setItem(KEY, JSON.stringify([...byId.values()]));
    return true;
  } catch {
    return false;
  }
}

/** hours since the recruiter's last inbound that the user has not answered */
export function unansweredHours(t: RecruiterThread, now = Date.now()): number {
  const inbound = Date.parse(t.lastInboundAt);
  if (Number.isNaN(inbound)) return 0;
  // a reply after the inbound closes the loop — nothing is decaying
  if (t.lastReplyAt && Date.parse(t.lastReplyAt) >= inbound) return 0;
  return Math.max(0, (now - inbound) / 3_600_000);
}

export type ThreadUrgency = 'fresh' | 'decaying' | 'cold';

export function threadUrgency(t: RecruiterThread): ThreadUrgency {
  const h = unansweredHours(t);
  if (h === 0) return 'fresh';
  if (h >= 72) return 'cold';
  if (h >= 24) return 'decaying';
  return 'fresh';
}

/**
 * Post-reply silence — the other half of ghosting (#214). You answered the
 * recruiter's screening questions and then: nothing. The loop is closed on
 * your side, so `unansweredHours` reads zero — but the OPPORTUNITY is still
 * decaying, now on their side. This measures hours since your last reply
 * with no newer inbound. The honest next step at 3+ days is exactly one
 * polite follow-up — then the thread deprioritizes itself; chasing beyond
 * that does not convert.
 */
export function postReplySilenceHours(t: RecruiterThread, now = Date.now()): number {
  if (!t.lastReplyAt) return 0;
  const reply = Date.parse(t.lastReplyAt);
  const inbound = Date.parse(t.lastInboundAt);
  if (Number.isNaN(reply) || Number.isNaN(inbound)) return 0;
  // only counts when your reply actually closed the loop on their last message
  if (reply < inbound) return 0;
  return Math.max(0, (now - reply) / 3_600_000);
}

/**
 * Reply speed — the stat that predicts whether a thread converts (#255).
 * Hours between the recruiter's last inbound and the reply that closed that
 * loop. null when the loop is still open. Honest approximation: only the
 * latest inbound/reply pair survives in the data model, so multi-cycle
 * threads measure the most recent cycle — stated, not hidden.
 */
export function responseHours(t: RecruiterThread): number | null {
  if (!t.lastReplyAt) return null;
  const reply = Date.parse(t.lastReplyAt);
  const inbound = Date.parse(t.lastInboundAt);
  if (Number.isNaN(reply) || Number.isNaN(inbound) || reply < inbound) return null;
  const synthetic = (iso: string) => /T12:00:00(?:\.000)?Z?$/.test(iso);
  if (synthetic(t.lastInboundAt) || synthetic(t.lastReplyAt)) {
    const DAY = 86_400_000;
    return (Math.floor(reply / DAY) - Math.floor(inbound / DAY)) * 24;
  }
  return (reply - inbound) / 3_600_000;
}

/** median response hours across closed loops — null under 2 samples */
export function medianResponseHours(threads: RecruiterThread[]): number | null {
  const samples = threads.filter((t) => !t.deleted).map(responseHours).filter((h): h is number => h !== null).sort((a, b) => a - b);
  if (samples.length < 2) return null;
  const mid = Math.floor(samples.length / 2);
  return samples.length % 2 ? samples[mid] : (samples[mid - 1] + samples[mid]) / 2;
}
