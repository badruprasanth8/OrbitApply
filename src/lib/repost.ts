/**
 * Repost detection (#253). When a posting vanishes and returns with a fresh
 * date, the employer cleared the pipeline — the earlier application is dead
 * even though nobody said so. That is also the ONE moment a re-application
 * is legitimate: fresh posting, fresh queue.
 *
 * Identity is normalized title+company — canonical URLs rotate across
 * reposts precisely because the platform treats them as new postings.
 * postedAt provenance matters: adapter-unknown dates can't establish
 * newness, so they never trigger.
 */

const KEY = 'resume-scan-repost-signatures';

interface SignatureState {
  /** normKey -> { postedAt (ms), jobId } of the newest version seen */
  seen: Record<string, { postedAt: number; jobId: string }>;
  /** normKey -> true once a repost has been surfaced — surfacing repeats would nag */
  surfaced: Record<string, boolean>;
}

function read(): SignatureState {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      seen: parsed.seen && typeof parsed.seen === 'object' ? parsed.seen : {},
      surfaced: parsed.surfaced && typeof parsed.surfaced === 'object' ? parsed.surfaced : {},
    };
  } catch {
    return { seen: {}, surfaced: {} };
  }
}

export function normalizeSignature(title: string, company: string): string {
  return `${company}::${title}`.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Fold one scan into the signature state. Returns the normKeys freshly
 * detected as reposts in THIS scan — the caller surfaces them once.
 * Only jobs with adapter-provenance dates participate; unknown dates can
 * establish neither the baseline nor the newness.
 */
export function detectReposts(
  scanJobs: Array<{ id: string; title: string; company: string; postedAt?: string | null; postedAtSource?: string }>,
): string[] {
  try {
    const state = read();
    const fresh: string[] = [];
    // within-scan duplicates are not reposts: staffing agencies relist the
    // same role concurrently, and pair-ordering inside one scan must never
    // manufacture churn. aggregate the scan's max per signature first —
    // only the scan's newest version of a role compares against history.
    const scanMax = new Map<string, { ms: number; jobId: string }>();
    for (const j of scanJobs) {
      if (!j.postedAt || j.postedAtSource !== 'adapter') continue;
      const ms = Date.parse(j.postedAt);
      if (Number.isNaN(ms)) continue;
      const key = normalizeSignature(j.title, j.company);
      const cur = scanMax.get(key);
      if (!cur || ms > cur.ms) scanMax.set(key, { ms, jobId: j.id });
    }
    for (const [key, { ms, jobId }] of scanMax) {
      const prev = state.seen[key];
      // a repost is strictly newer-dated — reposting churn re-dates the same role
      if (prev && ms > prev.postedAt + 12 * 3_600_000 && !state.surfaced[key]) {
        fresh.push(key);
        state.surfaced[key] = true;
      }
      if (!prev || ms > prev.postedAt) state.seen[key] = { postedAt: ms, jobId };
    }
    localStorage.setItem(KEY, JSON.stringify(state));
    return fresh;
  } catch {
    return [];
  }
}

/** has this title+company pair been detected as a repost? */
export function isReposted(title: string, company: string): boolean {
  return Boolean(read().surfaced[normalizeSignature(title, company)]);
}

/** is this job the NEWEST version of its role? the repost welcome applies
 * only to the fresh posting — the older listing is never a fresh queue */
export function isNewestVersion(jobId: string, title: string, company: string): boolean {
  const entry = read().seen[normalizeSignature(title, company)];
  return Boolean(entry && entry.jobId === jobId);
}
