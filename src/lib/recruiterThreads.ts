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
  /** when the recruiter's latest inbound message arrived */
  lastInboundAt: string;
  /** when the user last replied — null means never */
  lastReplyAt: string | null;
  note: string;
  createdAt: string;
}

const KEY = 'resume-scan-recruiter-threads';

export function loadThreads(): RecruiterThread[] {
  try {
    const raw = localStorage.getItem(KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((t) => t && typeof t.id === 'string' && typeof t.lastInboundAt === 'string') : [];
  } catch {
    return [];
  }
}

export function persistThreads(threads: RecruiterThread[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(threads));
  } catch {
    /* storage full — the list just doesn't persist */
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
