export const nameKey = (name) => String(name ?? '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ');

export function extractContacts(text) {
  // pdf text extraction often inserts whitespace around the @ (proportional
  // font spacing artifacts) — emails never contain spaces, so collapsing
  // whitespace adjacent to the at-sign can only repair, never corrupt
  const source = String(text);
  // a clean match needs no judgment — trust it outright
  const clean = source.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() ?? null;
  const repaired = source.replace(/\s+@/g, '@').replace(/@\s+/g, '@');
  const candidate = repaired.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0]?.toLowerCase() ?? null;
  // …but a repair can also invent an address from a job-title line like
  // 'Senior Engineer @ Acme Corp' — that false signal merges distinct people
  // in decideIdentity, which is far worse than a missed email. so a match that
  // only exists after repair must prove itself: the local part carries a
  // non-alpha signal (digit, dot, dash, underscore — real personal addresses
  // almost always do) or the domain is a known mailbox provider
  const PROVIDERS = /^(gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|aol|live|msn|rediffmail)\./i;
  const plausible = candidate && (function () {
    const [local, domain] = candidate.split('@');
    return /[0-9._-]/.test(local) || PROVIDERS.test(domain);
  })();
  const email = clean ?? (plausible ? candidate : null);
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
