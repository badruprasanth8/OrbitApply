/**
 * 7-day follow-up nudges.
 *
 * Applications submitted >= 7 days ago with no status movement and no reply
 * surface on the Overview with a 1-click "Draft Follow-Up Note" action.
 * Applications already in terminal/active states (interviewing, offer,
 * rejected, withdrawn) never nudge.
 */

export type NudgeInput = {
  id: string;
  company: string;
  role: string;
  status: string;              // submitted | interviewing | offer | rejected | ...
  submittedAt: string;         // ISO date
  lastActivityAt?: string | null;
  hasReply?: boolean;
};

export type FollowUpNudge = {
  id: string;
  company: string;
  role: string;
  daysWaiting: number;
  submittedAt: string;
};

export const FOLLOW_UP_AFTER_DAYS = 7;

const QUIET_STATUSES = new Set(['submitted', 'applied', 'sent', 'delivered', 'viewed']);
const TERMINAL_STATUSES = new Set(['interviewing', 'interview', 'offer', 'rejected', 'withdrawn', 'archived', 'hired']);

export function computeFollowUpNudges(applications: NudgeInput[], now: Date = new Date()): FollowUpNudge[] {
  const nudges: FollowUpNudge[] = [];
  for (const app of applications) {
    if (!app.submittedAt) continue;
    const status = (app.status ?? '').toLowerCase();
    if (TERMINAL_STATUSES.has(status)) continue;
    if (!QUIET_STATUSES.has(status) && !TERMINAL_STATUSES.has(status) && status !== '') {
      // unknown/custom statuses still qualify if quiet — fall through
    }
    if (app.hasReply) continue;
    const t = Date.parse(app.submittedAt);
    if (Number.isNaN(t)) continue;
    // any activity after submission means the thread is alive — no nudge
    if (app.lastActivityAt && Date.parse(app.lastActivityAt) > t) continue;
    const daysWaiting = Math.floor((now.getTime() - t) / 86_400_000);
    if (daysWaiting >= FOLLOW_UP_AFTER_DAYS) {
      nudges.push({ id: app.id, company: app.company, role: app.role, daysWaiting, submittedAt: app.submittedAt });
    }
  }
  return nudges.sort((a, b) => b.daysWaiting - a.daysWaiting);
}

/** Plain-English follow-up note draft — strictly facts the user already knows. */
export function draftFollowUpNote(nudge: FollowUpNudge, applicantName: string): string {
  return [
    `Hi ${nudge.company} team,`,
    '',
    `I applied for the ${nudge.role} position ${nudge.daysWaiting} days ago and remain very interested in the role.`,
    `I'd welcome any update on the timeline or next steps, and I'm happy to provide anything further that would help.`,
    '',
    `Thank you for your time,`,
    applicantName || 'Best regards',
  ].join('\n');
}
