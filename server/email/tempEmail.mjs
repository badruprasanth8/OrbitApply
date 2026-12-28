// Disposable temp email service: live mail.tm API + resilient local test inbox bus.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dataDir() {
  return process.env.ORBIT_DATA_DIR
    ? path.resolve(process.env.ORBIT_DATA_DIR)
    : path.join(__dirname, '..', '..', 'data');
}

function storeFile() {
  return path.join(dataDir(), 'temp-emails.json');
}

const inboxes = new Map(); // id -> inbox session
// Caps: inboxes and their messages persist to temp-emails.json on the host
// disk, outside the 8 MB workspace-state quota. Bounds keep long-lived
// automation from growing the file without limit.
const MAX_INBOXES = 200;
const MAX_MESSAGES_PER_INBOX = 50;
let storeLoaded = false;

function ensureDir() {
  if (!fs.existsSync(dataDir())) fs.mkdirSync(dataDir(), { recursive: true });
}

function loadStore() {
  if (storeLoaded) return;
  storeLoaded = true;
  ensureDir();
  try {
    if (fs.existsSync(storeFile())) {
      const arr = JSON.parse(fs.readFileSync(storeFile(), 'utf8'));
      for (const inbox of arr) {
        inbox.localMessages = inbox.localMessages ?? [];
        inboxes.set(inbox.id, inbox);
      }
    }
  } catch {
    // corrupted — start fresh
  }
}

function enforceCaps() {
  // Universal enforcement point: trimming only at creation or delivery time
  // leaves pre-upgrade oversized stores untouched forever, and concurrent
  // creators can both pass a pre-insert check. Enforcing here — the single
  // persistence funnel — covers existing data on first save after upgrade,
  // and any race is corrected by the very next save.
  if (inboxes.size > MAX_INBOXES) {
    const sorted = [...inboxes.values()].sort((x, y) => String(x.createdAt).localeCompare(String(y.createdAt)));
    for (const stale of sorted.slice(0, inboxes.size - MAX_INBOXES)) {
      inboxes.delete(stale.id);
    }
  }
  for (const inbox of inboxes.values()) {
    if ((inbox.localMessages?.length ?? 0) > MAX_MESSAGES_PER_INBOX) {
      inbox.localMessages.splice(0, inbox.localMessages.length - MAX_MESSAGES_PER_INBOX);
    }
  }
}

function saveStore() {
  ensureDir();
  enforceCaps();
  const arr = [...inboxes.values()].map((inbox) => ({
    ...inbox,
    token: undefined, // don't persist JWTs
  }));
  const file = storeFile();
  const tmp = `${file}.${process.pid}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(arr, null, 2));
  fs.renameSync(tmp, file);
}

async function mailTmFetch(pathname, options = {}) {
  const res = await fetch(`https://api.mail.tm${pathname}`, {
    ...options,
    signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`mail.tm HTTP ${res.status}`);
  return res.json();
}

export function disposableInboxWarning(provider, sandbox) {
  return /mail\.tm/.test(String(provider ?? '')) && sandbox !== true
    ? { warning: 'disposable-inbox-sandbox-only' }
    : {};
}

export async function createTempEmail(options = {}) {
  loadStore();
  const sandbox = options.sandbox === true;
  const rand = Math.random().toString(36).slice(2, 10);
  const id = `tmp-${Date.now().toString(36)}-${rand}`;

  // Try live mail.tm first
  try {
    const domainsData = await mailTmFetch('/domains');
    const domain = domainsData?.['hydra:member']?.[0]?.domain;
    if (!domain) throw new Error('no mail.tm domains');
    const address = `orbit_${rand}@${domain}`;
    const password = `orbit-${rand}-pass`;
    await mailTmFetch('/accounts', {
      method: 'POST',
      body: JSON.stringify({ address, password }),
    });
    const tokenData = await mailTmFetch('/token', {
      method: 'POST',
      body: JSON.stringify({ address, password }),
    });
    const inbox = {
      id,
      address,
      provider: 'mail.tm-live',
      token: tokenData.token,
      createdAt: new Date().toISOString(),
      localMessages: [],
    };
    inboxes.set(id, inbox);
    saveStore();
    return { id, address, provider: 'mail.tm-live', createdAt: inbox.createdAt, sandbox, ...disposableInboxWarning('mail.tm-live', sandbox) };
  } catch {
    // fall through to local test inbox
  }

  const address = `orbit_${rand}@temp.resume-scan.local`;
  const inbox = {
    id,
    address,
    provider: 'local-test-inbox',
    token: null,
    createdAt: new Date().toISOString(),
    localMessages: [],
  };
  inboxes.set(id, inbox);
  saveStore();
  return { id, address, provider: 'local-test-inbox', createdAt: inbox.createdAt, sandbox };
}

function extractOtp(text) {
  const m = String(text ?? '').match(/\b(\d{6})\b/);
  return m ? m[1] : null;
}

function extractVerificationUrl(text) {
  const m = String(text ?? '').match(/https?:\/\/[^\s"'>]+\/verify[^\s"'>]*/i) ?? String(text ?? '').match(/https?:\/\/[^\s"'>]+/);
  return m ? m[0] : null;
}

function decorateMessage(msg) {
  const text = `${msg.subject ?? ''}\n${msg.body ?? ''}`;
  return {
    ...msg,
    otpCode: msg.otpCode ?? extractOtp(text),
    verificationUrl: msg.verificationUrl ?? extractVerificationUrl(msg.body),
  };
}

export function deliverLocalTestMessage(address, { from, subject, body, otpCode, receivedAt }) {
  loadStore();
  // enforce BEFORE the lookup: a first-save-after-upgrade eviction can remove
  // the very inbox being delivered to, and a delivery reported for an evicted
  // inbox is a false confirmation — the OTP poller never sees the code
  enforceCaps();
  // find inbox by address (any provider — local bus can deliver to live addresses too)
  const inbox = [...inboxes.values()].find((i) => i.address.toLowerCase() === String(address).toLowerCase());
  const message = {
    id: `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    from: from ?? 'noreply@ats-test.resume-scan.local',
    subject: subject ?? 'Your verification code',
    body: body ?? '',
    otpCode: otpCode ?? null,
    receivedAt: receivedAt ?? new Date().toISOString(),
    source: 'local-bus',
  };
  if (inbox) {
    inbox.localMessages.push(message);
    saveStore();
  }
  return { message, delivered: Boolean(inbox) };
}

function normalizeScopeToken(value) {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function senderDomain(from) {
  const match = String(from ?? '').toLowerCase().match(/@([^@>\s]+)/);
  return match ? match[1] : '';
}

function scopeEvaluation(message, scope = {}) {
  const reasons = [];
  const domain = senderDomain(message.from);
  const senderNeedle = normalizeScopeToken(scope.senderDomain);
  const portalNeedle = normalizeScopeToken(scope.portalKeyword);
  const companyNeedle = normalizeScopeToken(scope.companyKeyword);
  const normalizedDomain = normalizeScopeToken(domain);

  if (senderNeedle) {
    const rawDomain = String(scope.senderDomain).toLowerCase().replace(/^@/, '');
    const exactOrSubdomain = domain === rawDomain || domain.endsWith(`.${rawDomain}`);
    if (!exactOrSubdomain && !normalizedDomain.includes(senderNeedle)) reasons.push('sender_domain_mismatch');
  } else if (portalNeedle || companyNeedle) {
    const domainHit = [portalNeedle, companyNeedle].filter(Boolean).some((needle) => normalizedDomain.includes(needle));
    if (!domainHit) reasons.push('sender_domain_mismatch');
  }

  if (scope.notBefore) {
    const checkpoint = +new Date(scope.notBefore);
    const received = +new Date(message.receivedAt ?? 0);
    if (Number.isFinite(checkpoint) && !(received >= checkpoint)) reasons.push('received_before_fill_checkpoint');
  }

  if (companyNeedle) {
    const text = normalizeScopeToken(`${message.subject ?? ''} ${message.body ?? ''}`);
    if (!text.includes(companyNeedle)) reasons.push('company_keyword_missing');
  }

  return { accepted: reasons.length === 0, reasons, domain };
}

function applyOtpScope(messages, scope = {}) {
  const scoped = Boolean(scope.senderDomain || scope.portalKeyword || scope.companyKeyword || scope.notBefore);
  if (!scoped) return { messages, rejectedCandidates: [] };
  const accepted = [];
  const rejectedCandidates = [];
  for (const message of messages) {
    const evaluation = scopeEvaluation(message, scope);
    if (evaluation.accepted) {
      accepted.push(message);
    } else {
      const rejected = {
        messageId: message.id,
        from: message.from,
        subject: message.subject,
        receivedAt: message.receivedAt,
        senderDomain: evaluation.domain,
        reasons: evaluation.reasons,
      };
      rejectedCandidates.push(rejected);
      console.info(JSON.stringify({ event: 'otp_email_candidate_rejected', ...rejected, scope }));
    }
  }
  return { messages: accepted, rejectedCandidates };
}

export async function listTempEmailMessages(id, scope = {}) {
  loadStore();
  const inbox = inboxes.get(id);
  if (!inbox) return { error: 'inbox_not_found', messages: [], rejectedCandidates: [] };

  const messages = [];

  // Live mail.tm messages
  if (inbox.provider === 'mail.tm-live' && inbox.token) {
    try {
      const list = await mailTmFetch('/messages', {
        headers: { Authorization: `Bearer ${inbox.token}` },
      });
      const items = list?.['hydra:member'] ?? [];
      for (const item of items.slice(0, 15)) {
        let body = '';
        try {
          const full = await mailTmFetch(`/messages/${item.id}`, {
            headers: { Authorization: `Bearer ${inbox.token}` },
          });
          body = full.text ?? full.html?.join?.(' ') ?? '';
        } catch {
          // preview only
        }
        messages.push(
          decorateMessage({
            id: `mailtm-${item.id}`,
            from: item.from?.address ?? 'unknown',
            subject: item.subject ?? '',
            body,
            receivedAt: item.createdAt ?? new Date().toISOString(),
            source: 'mail.tm-live',
          })
        );
      }
    } catch {
      // mail.tm unreachable — local bus messages still returned
    }
  }

  for (const msg of inbox.localMessages) {
    messages.push(decorateMessage({ ...msg, otpCode: msg.otpCode }));
  }

  messages.sort((a, b) => +new Date(b.receivedAt) - +new Date(a.receivedAt));
  const scoped = applyOtpScope(messages, scope);
  return {
    messages: scoped.messages,
    rejectedCandidates: scoped.rejectedCandidates,
    scope: scope && Object.keys(scope).length > 0 ? scope : undefined,
    inbox: { id: inbox.id, address: inbox.address, provider: inbox.provider },
  };
}

/**
 * Poll an inbox for an OTP using strict lane scoping. Returns the first scoped
 * message containing an OTP plus every rejected candidate for observability.
 */
export async function fetchScopedOtpMessage(id, scope = {}, { attempts = 5, delayMs = 300 } = {}) {
  const rejectedCandidates = [];
  for (let attempt = 0; attempt < attempts; attempt++) {
    const result = await listTempEmailMessages(id, scope);
    rejectedCandidates.push(...(result.rejectedCandidates ?? []));
    const hit = (result.messages ?? []).find((m) => m.otpCode);
    if (hit) return { message: hit, otpCode: hit.otpCode, rejectedCandidates, attempts: attempt + 1 };
    if (attempt + 1 < attempts) await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
  return { message: null, otpCode: null, rejectedCandidates, attempts };
}

export function listTempInboxes() {
  loadStore();
  return [...inboxes.values()]
    .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt))
    .map((i) => ({
      id: i.id,
      address: i.address,
      provider: i.provider,
      createdAt: i.createdAt,
      messageCount: i.localMessages.length,
    }));
}

export function getTempInbox(id) {
  loadStore();
  return inboxes.get(id) ?? null;
}
