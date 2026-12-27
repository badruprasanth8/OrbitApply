/** Workflow lifecycle lane: reports durable state honestly and gates external automation mutations behind approval. */
import { capabilityText } from './shared.mjs';
import { getDbosStatus, listDurableWorkflows, listAwaitingHumanInputWorkflows, getDurableWorkflow, archiveWorkflows, createDeferredWorkflow } from '../workflows/dbosEngine.mjs';
import { getSchedulerStatus, getDailyUsage } from '../automation/applyScheduler.mjs';

function workflows() { try { return listDurableWorkflows(); } catch { return []; } }
function status() { try { return getDbosStatus(); } catch { return { mode: 'unavailable', counts: {} }; } }
function idFrom(ctx) { return String(ctx.message ?? '').match(/dbos-wf-[a-z0-9-]+/i)?.[0] ?? ctx.services?.workflowId ?? null; }
function summarize(w) { return { workflowId: w.workflowId, status: w.status, jobTitle: w.jobTitle, company: w.company, updatedAt: w.updatedAt, archived: Boolean(w.archived) }; }
function gate(capability, action, details = {}) {
  return capabilityText(capability, `${action} changes future automation or external application state, so it requires the explicit workflow approval UI. No side effect was performed from chat.`, { data: { action: 'approval-required', sideEffect: action, ...details } });
}

export const handlers = {
  'start-application-workflow': ({ capability, ctx }) => {
    const job = ctx.services?.job ?? null;
    if (!job) return gate(capability, 'start-application-workflow', { reason: 'job-required' });
    return capabilityText(capability, `Application workflow for ${job.title ?? 'the selected role'} is ready to start only after explicit approval. No browser automation was launched from chat.`, { data: { action: 'approval-required', job, sideEffect: 'start-application-workflow' } });
  },

  'pause-resume-checkpoint': ({ capability, ctx }) => {
    const id = idFrom(ctx);
    const wf = id ? getDurableWorkflow(id) : workflows().find((w) => /running|awaiting/.test(w.status));
    return capabilityText(capability, wf ? `Workflow ${wf.workflowId} is currently ${wf.status}; its durable checkpoints contain ${Array.isArray(wf.steps) ? wf.steps.length : 0} step record(s). I did not alter its state from chat.` : 'No active workflow checkpoint was found.', { data: { workflow: wf ? summarize(wf) : null, stepCount: wf?.steps?.length ?? 0 } });
  },

  'recover-crashed-run': ({ capability }) => {
    const crashed = workflows().filter((w) => ['awaiting_recovery', 'failed', 'running'].includes(w.status));
    return capabilityText(capability, crashed.length ? `Found ${crashed.length} workflow(s) needing recovery review: ${crashed.slice(0, 3).map((w) => `${w.workflowId} (${w.status})`).join(', ')}. Recovery must resume from durable checkpoints, not restart blindly.` : 'No crashed, failed, or stale running workflows are currently recorded.', { data: { workflows: crashed.map(summarize).slice(0, 10), recoveryPolicy: 'checkpoint-resume' } });
  },

  'schedule-autoapply': ({ capability, ctx }) => {
    const scheduler = getSchedulerStatus();
    if (!ctx.approved) return gate(capability, 'schedule-autoapply', { scheduler });
    const job = ctx.services?.job;
    if (!job) return capabilityText(capability, 'Approval is present, but no concrete job object was supplied, so no deferred workflow was created.', { data: { action: 'job-required' } });
    const workflow = createDeferredWorkflow({ job, profile: ctx.profile, account: ctx.services?.account, mode: 'auto', scheduledFor: ctx.services?.scheduledFor ?? new Date(Date.now() + 3600_000).toISOString() });
    return capabilityText(capability, `Created deferred workflow ${workflow.workflowId}; it remains paused until its schedule and approval gates allow execution.`, { data: { workflow: summarize(workflow), scheduler } });
  },

  'lane-concurrency-control': ({ capability }) => {
    const scheduler = getSchedulerStatus();
    const usage = getDailyUsage();
    return capabilityText(capability, `Automation concurrency is domain-serialized; scheduler mode is ${scheduler.mode ?? scheduler.status ?? 'unknown'}. Daily usage: ${usage.count ?? usage.used ?? 0}/${usage.limit ?? usage.cap ?? 'configured cap'}.`, { data: { scheduler, usage, invariant: 'one active automation per ATS domain' } });
  },

  'application-status-sync': ({ capability }) => {
    const rows = workflows();
    const counts = status().counts ?? {};
    return capabilityText(capability, `Workflow status sync inspected ${rows.length} durable record(s): ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ') || 'no counts available'}. Statuses are local evidence, not invented portal states.`, { data: { counts, workflows: rows.map(summarize).slice(0, 20) } });
  },

  'human-approval-gate': ({ capability }) => {
    const rows = listAwaitingHumanInputWorkflows();
    return capabilityText(capability, rows.length ? `${rows.length} workflow(s) are waiting for human approval/input: ${rows.slice(0, 3).map((w) => w.workflowId).join(', ')}. Automation remains paused.` : 'No workflows are currently waiting for human approval or input.', { data: { awaiting: rows.map(summarize), gate: 'hard-pause' } });
  },

  'workflow-audit-trail': ({ capability, ctx }) => {
    const id = idFrom(ctx);
    const wf = id ? getDurableWorkflow(id) : workflows()[0];
    if (!wf) return capabilityText(capability, 'No durable workflow records exist yet, so there is no audit trail to inspect.', { data: { action: 'empty' } });
    const steps = Array.isArray(wf.steps) ? wf.steps : [];
    return capabilityText(capability, `Audit trail for ${wf.workflowId}: ${steps.length} checkpointed step(s), current status ${wf.status}. The journal is append-only evidence; it is not rewritten when automation pauses.`, { data: { workflow: summarize(wf), steps: steps.slice(0, 30) } });
  },

  'retry-failed-step': ({ capability, ctx }) => {
    const id = idFrom(ctx);
    const wf = id ? getDurableWorkflow(id) : workflows().find((w) => w.status === 'failed');
    if (!wf) return capabilityText(capability, 'No failed workflow was found to retry.', { data: { action: 'not-found' } });
    return capabilityText(capability, `Workflow ${wf.workflowId} can only be retried from its last durable checkpoint through the approved recovery action. Chat did not retry or mutate it.`, { data: { action: 'approval-required', workflow: summarize(wf) } });
  },

  'archive-application': ({ capability, ctx }) => {
    if (!ctx.approved) return gate(capability, 'archive-application', { scope: 'finished-or-test' });
    const result = archiveWorkflows(/test|sandbox/.test(ctx.message) ? 'test' : 'finished');
    return capabilityText(capability, `Archived ${result.archived} workflow record(s) under scope ${result.scope}. Rows remain in the durable journal for audit; nothing was deleted.`, { data: result });
  },
};
