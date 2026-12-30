/**
 * Delisting-closure detection (#256). When a posting the user applied to
 * stops appearing across consecutive scans — while its source still returns
 * other inventory — the silence is information: the role was most likely
 * filled or closed. Honest closure beats indefinite false hope.
 *
 * The noise problem is real: scan inventory is partial, sources rotate, and
 * a filter change wipes everything. Two guards keep the signal honest:
 *   1. absence only counts when the job's SOURCE still returns inventory in
 *      the same scan — the scan demonstrably covered that source.
 *   2. nothing surfaces before 2 consecutive covered absences.
 */

const KEY = 'resume-scan-scan-absence';

interface AbsenceState {
  /** jobId -> consecutive covered-absence count */
  absences: Record<string, number>;
  /** jobId -> source, remembered so coverage checks survive inventory turnover */
  sources: Record<string, string>;
}

function read(): AbsenceState {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      absences: parsed.absences && typeof parsed.absences === 'object' ? parsed.absences : {},
      sources: parsed.sources && typeof parsed.sources === 'object' ? parsed.sources : {},
    };
  } catch {
    return { absences: {}, sources: {} };
  }
}

/**
 * Fold one completed scan into the absence state. `trackedIds` are the job
 * ids worth watching (applied/queued tracker entries); a scan that never
 * tracked a job tells us nothing about it.
 */
export function recordScanResults(scanJobs: Array<{ id: string; source?: string }>, trackedIds: string[], watchedPresent?: string[], scannedSources?: string[]): void {
  try {
    const state = read();
    // server-verified presence (pre-truncation inventory) outranks the
    // ranked cut wherever available: a posting ranked out of the top 60 is
    // still open.
    const serverVerified = Array.isArray(watchedPresent);
    const presentIds = serverVerified
      ? new Set([...scanJobs.map((j) => j.id), ...watchedPresent])
      : new Set(scanJobs.map((j) => j.id));
    const coveredSources = new Set(scannedSources ?? scanJobs.map((j) => String(j.source ?? '')).filter(Boolean));
    for (const id of trackedIds) {
      if (presentIds.has(id)) {
        delete state.absences[id];
        continue;
      }
      const source = state.sources[id];
      // first time we learn the job's source is when it IS present — recordScan
      // callers pass tracked ids from inventory originally, so remember source
      // from the scan itself when available.
      const scanned = scanJobs.find((j) => j.id === id);
      if (scanned?.source) state.sources[id] = String(scanned.source);
      if (!source) continue; // never seen in inventory — no baseline, no signal
      // coverage is ALWAYS required — a board that failed or returned nothing
      // proves nothing about its postings. the difference is only the evidence:
      // server-verified scans report coverage from the full inventory, so
      // rank-truncation can't blind it; legacy falls back to the ranked cut.
      if (!coveredSources.has(source)) continue;
      state.absences[id] = (state.absences[id] ?? 0) + 1;
    }
    // jobs present in the scan teach us their sources even before tracking
    for (const j of scanJobs) {
      if (j.source && !state.sources[j.id]) state.sources[j.id] = String(j.source);
    }
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch { /* quota — non-fatal */ }
}

/** consecutive covered absences for a job — 0 when present or never tracked */
export function coveredAbsences(jobId: string): number {
  return read().absences[jobId] ?? 0;
}

/** the honest closure threshold: 2+ consecutive covered absences */
export function isLikelyDelisted(jobId: string): boolean {
  return coveredAbsences(jobId) >= 2;
}
