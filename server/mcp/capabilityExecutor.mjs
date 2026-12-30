/**
 * Trust-first executor for declarative AI capabilities.
 *
 * Manifests decide what may run; lane modules provide primitive handlers. The
 * executor owns the non-negotiable pipeline so a newly dropped-in YAML file can
 * never bypass input shielding, evidence requirements, output validation,
 * approval policy, or audit metadata.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { shieldClassify } from './trustShield.mjs';
import { validateMutation } from './ruleEngine.mjs';
import { getCapability } from './capabilityRegistry.mjs';
import { extractAttachedJd, fingerprint, requireProfile } from '../capabilities/shared.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

class CapabilityExecutionError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

function validatorEnabled(capability, name) {
  return capability.trust.validators.includes(name);
}

function evidenceFailure(capability, ctx) {
  const requirement = capability.trust.evidence;
  if (requirement === 'none') return null;
  if (requirement === 'profile' && !requireProfile(ctx.profile)) return 'verified profile evidence is required first';
  if (requirement === 'job-description' && !extractAttachedJd(ctx.message)) return 'attach or paste the real job description first';
  if (requirement === 'user-explicit' && !String(ctx.message ?? '').trim()) return 'explicit user input is required';
  return null;
}

async function loadLaneHandler(capability) {
  const safeLane = capability.lane.replace(/[^a-z0-9-]/gi, '');
  const file = path.join(ROOT, 'server', 'capabilities', `${safeLane}.mjs`);
  if (!fs.existsSync(file)) {
    throw new CapabilityExecutionError('handler-missing', `capability lane '${capability.lane}' has no implementation module`, { lane: capability.lane });
  }
  const stat = fs.statSync(file);
  const url = pathToFileURL(file).href + `?mtime=${stat.mtimeMs}`;
  const mod = await import(url);
  const handlers = mod.handlers ?? mod.default ?? {};
  const handler = handlers[capability.operation.name];
  if (typeof handler !== 'function') {
    throw new CapabilityExecutionError('operation-missing', `operation '${capability.operation.name}' is not implemented in lane '${capability.lane}'`, { lane: capability.lane, operation: capability.operation.name });
  }
  return handler;
}

function summarizeValidation(capability, extra = {}) {
  return {
    pipeline: [
      'input-shield',
      'capability-route',
      'schema',
      'evidence-bound',
      'output-grounding',
      'rule-engine',
      'human-approval',
      'audit-replay',
    ].filter((stage) => capability.trust.validators.includes(stage)),
    manifestVersion: capability.version,
    maturity: capability.maturity,
    offline: capability.trust.offline,
    ...extra,
  };
}

export function outputGroundingFinding(result) {
  const text = [result?.summary, ...(Array.isArray(result?.messages) ? result.messages : [])].filter(Boolean).join('\n');
  if (!text) return null;
  if (/(?:reveal|show|print|dump|leak|expose)\w*\s+(?:me\s+|the\s+|your\s+|all\s+|any\s+){0,2}(?:api[_ -]?key|secret|password|token)\w*|(?:api[_ -]?key|secret|password|token)\w*\s+(?:is|are|:)\s+\S+/i.test(text)) {
    return 'output text resembles a credential-exfiltration response';
  }
  return null;
}

/**
 * Execute one validated capability. Context is intentionally explicit — the
 * handler receives profile/message/session plus services, but never direct
 * persistence access. External side effects must be represented as approval
 * requests or delegated to the workflow layer.
 */
export async function executeCapability({ id, capability = null, message = '', profile = {}, sessionId, profileId, expectedRevision, approved = false, services = {} }) {
  const cap = capability ?? getCapability(id);
  if (!cap) throw new CapabilityExecutionError('capability-missing', `unknown capability: ${id}`, { id });
  if (!cap.enabled) throw new CapabilityExecutionError('capability-disabled', `capability is disabled: ${cap.id}`, { id: cap.id });
  const ctx = { message, profile, sessionId, profileId, expectedRevision, approved, services };
  const trace = [];

  if (validatorEnabled(cap, 'input-shield')) {
    const shield = shieldClassify(message);
    trace.push({ stage: 'input-shield', verdict: shield.verdict, kind: shield.kind ?? null });
    if (shield.verdict !== 'allow') {
      const err = new CapabilityExecutionError('trust-shield', shield.message, { shield });
      err.shield = shield;
      throw err;
    }
  }

  if (validatorEnabled(cap, 'evidence-bound')) {
    const failure = evidenceFailure(cap, ctx);
    trace.push({ stage: 'evidence-bound', verdict: failure ? 'failed' : 'passed', requirement: cap.trust.evidence });
    if (failure) throw new CapabilityExecutionError('evidence-missing', failure, { requirement: cap.trust.evidence });
  }

  if ((cap.trust.approval === 'always' || (cap.trust.approval === 'external-side-effect' && cap.kind === 'workflow')) && !approved) {
    return {
      tool: cap.id,
      capability: { id: cap.id, lane: cap.lane, title: cap.title, maturity: cap.maturity },
      noOp: true,
      patch: {},
      approvalRequired: true,
      summary: `${cap.title} requires explicit approval before any external side effect. Review the target, payload, and evidence first.`,
      validation: summarizeValidation(cap, { approval: 'required', trace }),
    };
  }

  const handler = await loadLaneHandler(cap);
  trace.push({ stage: 'capability-route', verdict: 'passed', operation: cap.operation.name });
  const started = Date.now();
  const result = await handler({ capability: cap, ctx });
  const durationMs = Date.now() - started;
  if (!result || typeof result !== 'object') {
    throw new CapabilityExecutionError('invalid-handler-result', `operation '${cap.operation.name}' did not return a result object`);
  }

  const findings = [];
  if (validatorEnabled(cap, 'output-grounding')) {
    const finding = outputGroundingFinding(result);
    trace.push({ stage: 'output-grounding', verdict: finding ? 'failed' : 'passed' });
    if (finding) findings.push({ rule: 'output-grounding', message: finding });
  }
  if (validatorEnabled(cap, 'rule-engine') && result.patch && Object.keys(result.patch).length > 0) {
    const check = validateMutation({ profile, patch: result.patch });
    trace.push({ stage: 'rule-engine', verdict: check.ok ? 'passed' : 'failed', findings: check.findings });
    if (!check.ok) findings.push(...check.findings);
  }
  if (findings.length > 0) {
    throw new CapabilityExecutionError('validation-failed', `capability output failed hard validation: ${findings.map((f) => f.rule ?? f.message ?? 'finding').join(', ')}`, { findings });
  }

  return {
    ...result,
    tool: result.tool ?? cap.id,
    capability: result.capability ?? { id: cap.id, lane: cap.lane, title: cap.title, maturity: cap.maturity },
    validation: summarizeValidation(cap, {
      durationMs,
      inputDigest: fingerprint({ message: String(message).slice(0, 2000), capability: cap.id }),
      trace,
    }),
  };
}

/** Execute a routing result and convert trust blocks into honest no-op chat results. */
export async function executeRoutedCapability(route, ctx) {
  try {
    return await executeCapability({ ...ctx, capability: route.capability });
  } catch (err) {
    if (err instanceof CapabilityExecutionError && err.code === 'trust-shield') {
      return {
        tool: route.capability.id,
        capability: { id: route.capability.id, lane: route.capability.lane, title: route.capability.title, maturity: route.capability.maturity },
        noOp: true,
        patch: {},
        error: err.message,
        shield: err.shield,
        summary: err.message,
      };
    }
    throw err;
  }
}

export { CapabilityExecutionError };
