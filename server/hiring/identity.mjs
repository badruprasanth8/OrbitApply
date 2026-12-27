export const nameKey = (name) => String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ');

export function extractContacts(text) {
  // pdf text extraction often inserts whitespace around the @ (proportional
  // font spacing artifacts) — emails never contain spaces, so collapsing
  // whitespace adjacent to the at-sign can only repair, never corrupt
  const source = String(text);
  const PROVIDERS = /^(gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|aol|live|msn|rediffmail)\./i;
  const lowered = source.toLowerCase();
  const repaired = source.replace(/\s+@/g, '@').replace(/@\s+/g, '@');
  // scan in document order — the candidate's own address sits in the header,
  // referees' and managers' deeper down. a match that also exists verbatim in
  // the original text needs no judgment; one that only exists after repair
  // must prove itself, because repair can invent an address from a job-title
  // line like 'Senior Engineer @ Acme Corp' — a false merge signal, far worse
  // than a missed email. proof: non-alpha signal in the local part (digit,
  // dot, dash, underscore — real personal addresses almost always have one)
  // or a known mailbox provider
  const email = [...repaired.matchAll(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi)]
    .map((m) => m[0].toLowerCase())
    .find((candidate) => {
      if (lowered.includes(candidate)) return true;
      const [local, domain] = candidate.split('@');
      return /[0-9._-]/.test(local) || PROVIDERS.test(domain);
    }) ?? null;
  const phone = [...String(text).matchAll(/\+?\d[\d\s().-]{8,16}\d/g)].map((m) => m[0].replace(/\D/g, ''))
    .find((d) => d.length >= 10 && d.length <= 15);
  return { email, phoneKey: phone ? phone.slice(-10) : null };
}

export function guessName(text, fileName) {
  const line = String(text ?? '').split('\n').map((value) => value.trim()).filter(Boolean).slice(0, 6)
    .find((value) => {
      const words = value.split(/\s+/);
      return words.length >= 2 && words.length <= 4
        && value.length <= 40
        && !/\d|@/.test(value)
        && !/resume|curriculum|vitae|profile|summary/i.test(value);
    });
  if (line) return line;
  return String(fileName ?? '').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Unknown candidate';
}

/** matches: existing candidates sharing the email, phone or name. Never merges on one signal alone. */
/**
 * Decide whether an incoming resume is a new candidate, an update to an
 * existing one, or ambiguous enough to need human review. Same-email-
 * different-name and similar-name collisions route to the duplicates queue
 * rather than merging silently — identity decisions are never undone cheaply.
 */
export function decideIdentity(incoming, matches) {
  const contact = (c) => (incoming.email && c.email === incoming.email) || (incoming.phoneKey && c.phoneKey === incoming.phoneKey);
  const sameName = (c) => Boolean(incoming.nameKey) && c.nameKey === incoming.nameKey;
  const sure = matches.filter((c) => contact(c) && sameName(c));
  if (sure.length === 1) return { action: 'attach', candidateId: sure[0].id };
  const maybe = sure[0] ?? matches.find((c) => contact(c) || sameName(c));
  if (!maybe) return { action: 'create' };
  return { action: 'review', candidateId: maybe.id, reason: contact(maybe) ? 'same-contact-different-name' : 'same-name-different-contact' };
}
