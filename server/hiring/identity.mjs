export const nameKey = (name) => String(name ?? '').normalize('NFKD')
  // joiners are intra-word connectors in Persian/Arabic/Indic orthography —
  // dropping them JOINS the word correctly, while the punctuation pass below
  // would split it into false separate tokens and key the same person twice
  .replace(/[\u200C\u200D]/g, '')
  .replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean).sort().join(' ');

export function extractContacts(text) {
  // pdf text extraction often inserts whitespace around the @ (proportional
  // font spacing artifacts) — emails never contain spaces, so collapsing
  // whitespace adjacent to the at-sign can only repair, never corrupt
  const source = String(text);
  // RFC 5321 bounds: local part max 64 chars, domain max 255. The unbounded
  // '+' quantifiers were a quadratic-time trap: on any long alphanumeric run
  // (a large resume text) the engine consumed the whole run at every scan
  // position — a 500KB upload blocked the event loop for minutes, hanging
  // the server for every user. Bounded quantifiers make scanning linear.
  const EMAIL_RE = /(?<![A-Z0-9._%+-])[A-Z0-9._%+-]{1,64}@[A-Z0-9.-]{1,255}\.[A-Z]{2,}(?![A-Z0-9-])/i;
  const PROVIDERS = /^(gmail|yahoo|hotmail|outlook|icloud|proton|protonmail|aol|live|msn|rediffmail)\./i;
  // pdf extraction inserts whitespace around the @ of real addresses — but a
  // global regex repair destroys token boundaries and invents addresses from
  // headlines like 'Co-Founder @ acme.io' (each review round found a new
  // shape). so repair is token-based: for every whitespace-adjacent @, the
  // local part must be the maximal contiguous email-char run ending exactly
  // at the gap and the domain the maximal run starting exactly after it.
  // 'Senior Engineer @ Acme Corp' fails because 'Acme' has no TLD; a run
  // containing a second @ fails the domain charset, so no scan position is
  // ever consumed and a following intact email is never hidden
  const candidates = [];
  for (const m of source.matchAll(new RegExp(EMAIL_RE, 'gi'))) {
    candidates.push({ at: m.index, value: m[0].toLowerCase(), clean: true });
  }
  for (const m of source.matchAll(/@/g)) {
    // bounded windows: slicing the whole source per at-sign is quadratic on
    // at-dense adversarial text. An email spans at most 64+1+255 chars, so
    // 400 each side covers every real address with margin
    const before = source.slice(Math.max(0, m.index - 400), m.index);
    const after = source.slice(m.index + 1, m.index + 401);
    if (!/\s$/.test(before) && !/^\s/.test(after)) continue; // intact — already collected
    // the lookbehind anchors the local part at a real token boundary: a match
    // starting mid-token is rejected because the preceding character is an
    // email character. One gap remains at the window edge itself: if the
    // candidate starts exactly where the clipped window starts, nothing
    // precedes it inside the window — but the token may continue beyond what
    // we can see, and accepting the visible suffix would FABRICATE an address
    // that exists nowhere in the resume. Reject unless the window genuinely
    // reaches the start of the document.
    const windowStart = Math.max(0, m.index - 400);
    const trimmed = before.replace(/\s+$/, '');
    const localMatch = trimmed.match(/(?<![A-Z0-9._%+-])([A-Z0-9._%+-]{1,64})$/i);
    const touchesClippedEdge = localMatch != null && windowStart > 0
      && trimmed.length - (localMatch[1]?.length ?? 0) === 0;
    const local = touchesClippedEdge ? null : localMatch?.[1];
    const domain = after.replace(/^\s+/, '').match(/^([A-Z0-9][A-Z0-9.-]{0,254}\.[A-Z]{2,})(?![A-Z0-9-])/i)?.[1];
    if (!local || !domain) continue;
    const value = `${local}@${domain}`.toLowerCase();
    candidates.push({ at: m.index - local.length, value, clean: false });
  }
  // scan in document order — the candidate's own address sits in the header,
  // referees' and managers' deeper down. intact matches need no judgment; a
  // repaired one must still prove itself, because even token-exact repair can
  // coincidence-match a headline like 'ceo-fio @ acme.io': the local part
  // must carry a non-alpha signal (digit, dot, dash, underscore — real
  // personal addresses almost always have one) or use a known mailbox
  // provider. a missed email degrades to the review queue (safe); a false one
  // merges distinct people (unsafe)
  const email = candidates
    .sort((a, b) => a.at - b.at)
    .find((c) => {
      if (c.clean) return true;
      const [local, domain] = c.value.split('@');
      // hyphen deliberately excluded: hyphenated words are everywhere in
      // English headlines ('Co-Founder @ acme.io'), so a hyphen proves
      // nothing. digits, dots, underscores do — headlines don't look like
      // that, personal addresses do
      return /[0-9._]/.test(local) || PROVIDERS.test(domain);
    })?.value ?? null;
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
