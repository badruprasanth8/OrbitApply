// deterministic extraction spine — moved verbatim from server/index.mjs as
// part of the file-size decomposition (#160). pure move, zero behavior change.
// the spine anchors resume structure on date lines deterministically so small
// models can't merge distinct employers; reconcileExperienceSpine is the
// authority that rebuilds experience structure when the model's output
// diverges.

const SPINE_MONTH_STEM = '(?:jan|janv|ene|feb|févr|fev|mar|mär|apr|abr|avr|may|mai|jun|juin|jul|juil|aug|ago|août|sep|sept|set|oct|okt|nov|dec|dez|déc|dic)';
const SPINE_PRESENT_RE = '(?:present|current|now|today|heute|présent|actuel|presente|actualidad|atual|heden|huidig|nuvarande|obecnie|laufend|seit)';
// numeric-month prefixes (03/2022, 02.2022) are as common worldwide as named
// months — without them the spine misses anchors (production-validated dec-30:
// '07/2019 - 02/2022' matched nothing, the spine under-counted, and a silent
// role-drop + duration misassignment slipped through unreconciled). stem form
// needs the trailing space ('jun 2017'); numeric form is glued ('03/2022').
// numeric months constrained to 01-12: unconstrained, the us full-date form
// '05/15/2020' scans a false anchor at '15/2020' — an impossible month.
const SPINE_NUM_MONTH = '(?:1[0-2]|0?[1-9])';
const SPINE_MONTH_PREFIX = `(?:${SPINE_MONTH_STEM}[a-zà-ü]*\\.?\\s+|(?<![\\d\\/.])${SPINE_NUM_MONTH}[\\/\\.])`;
// year-first numeric (2021/03, 2021.03) is the standard ordering across east
// asia — the trailing month digits glue onto the year, so allow them after it.
const SPINE_YEAR = `(?:19|20)\\d{2}(?:[\\/\\.]${SPINE_NUM_MONTH})?`;
const SPINE_DATE_RE = new RegExp(
  `${SPINE_MONTH_PREFIX}?${SPINE_YEAR}\\s*[-–—]\\s*(?:${SPINE_MONTH_PREFIX}?${SPINE_YEAR}|${SPINE_PRESENT_RE})`,
  'i'
);
const SPINE_EDU_RE = /education|universit|college|bachelor|master'?s?\s|ph\.?d|degree|diploma|b\.?tech|m\.?tech|b\.?e\b|b\.?sc|m\.?sc|high school|secondary school|ausbildung|studium|hochschule|universität|université|universidad|formación|formation|educación|educação|escuela|école|licenciatura|maestría/i;

export const segmentExperienceSpine = (text) => {
  const lines = String(text).split(/\r?\n/);
  const anchors = [];
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.length <= 3 || !SPINE_DATE_RE.test(t)) return;
    if (/^[•▪◦‣*·]/.test(t)) return; // typographic bullets are highlights, not roles
    // education dates often sit on their own line — judge by the window above
    const context = lines.slice(Math.max(0, i - 3), i + 1).join(' ');
    if (!SPINE_EDU_RE.test(context)) anchors.push(i);
  });
  // dedupe strictly adjacent anchors — one role's dates sometimes wrap across
  // two lines. roles in compact resumes sit 2 lines apart, so the threshold
  // must be exactly 1: anything further is a distinct role, not a wrap.
  const deduped = anchors.filter((a, idx) => idx === 0 || a - anchors[idx - 1] > 1);
  // a single anchor is a valid spine: thin resumes with one job produce exactly
  // one, and when the model omits the experience key entirely (#154) that one
  // segment is the deterministic evidence the role existed. callers that need
  // count corroboration (noise-row dropping) test >= 2 explicitly.
  if (deduped.length < 1) return [];
  return deduped.map((lineIndex, idx) => ({
    lineIndex,
    endLine: idx + 1 < deduped.length ? deduped[idx + 1] : lines.length,
  }));
};

// section headers must never become roles — verified in production (v1.1.28,
// dec-30): 'EXPERIENCE' directly above a role line was picked as the role and
// the real role line demoted to company. known-section vocabulary, matched
// case-insensitively against the whole line (a bare header on its own line).
// bare 'WORK'/'EMPLOYMENT' included: two-column PDFs split 'WORK EXPERIENCE'
// across the column break and the first half lands on its own line (production
// dogfood, v1.1.52, dec-31: bare 'WORK' parsed as a role title — issue #303).
const isSectionHeader = (x) => /^(?:(?:work|professional|employment)\s+)?(?:experience|history|career)(?:\s+(?:summary|history))?$/i.test(x) || /^(?:work|employment)$/i.test(x) || /^(?:skills|summary|profile|objective|education|certifications?|projects?|achievements?|awards?|references?|languages?|interests?|erfahrung|berufserfahrung|ausbildung|studium|formation|formación|educación|educação|expérience|experiencia|compétences|habilidades|competenze|competências|kenntnisse|fähigkeiten)$/i.test(x);

const spineRoleFromSegment = (lines, seg) => {
  // header = the anchor line's pre-date text plus up to 2 lines above it
  const anchorLine = (lines[seg.lineIndex] ?? '').trim();
  const dateAt = anchorLine.search(SPINE_DATE_RE);
  const inline = dateAt > 0 ? anchorLine.slice(0, dateAt).trim() : '';
  const above = [];
  for (let k = seg.lineIndex - 1; k >= 0 && k >= seg.lineIndex - 2; k--) {
    const t = (lines[k] ?? '').trim();
    if (!t) continue;
    if (SPINE_DATE_RE.test(t)) break;
    if (t.length > 60) break; // a long line is a highlight, not a header
    if (/[.;]$/.test(t)) continue; // sentences end in punctuation — headers don't
    if (/^[•\-*\u2022\u25CF\u00B7]/.test(t)) continue; // bullets are highlights
    if (k < 3) continue; // name/contact block
    if (isSectionHeader(t)) continue; // section titles are not roles
    above.unshift(t);
  }
  const candidates = [...above, inline].filter((c) => c && !isSectionHeader(c));
  if (candidates.length === 0) return null;
  const durationMatch = anchorLine.match(SPINE_DATE_RE);
  const duration = durationMatch ? durationMatch[0].trim() : '';
  let role = ''; let company = '';
  if (candidates.length >= 2) {
    role = candidates[0];
    company = candidates[candidates.length - 1] === role ? '' : candidates[candidates.length - 1];
  } else {
    // single line — try the common "role — company" / "role, company" / "role at company" splits
    const single = candidates[0];
    const split = single.split(/\s[-–—|]\s|\s+at\s+|,\s*/).map((x) => x.trim()).filter(Boolean);
    if (split.length >= 2) { role = split[0]; company = split.slice(1).join(', '); }
    else role = single;
  }
  if (!role && !company) return null;
  return { role: role.slice(0, 120), company: company.slice(0, 120), duration };
};

// returns { experience, rescued } — when the deterministic spine is strictly
// richer than the llm's experience list, rebuild roles from the spine and
// graft llm highlights onto the segment they best overlap with.
// single-line "Role — Company, City" headers are the commonest resume
// layout worldwide; small models regularly copy the whole line into the
// role field even when they separately extract the company. when the
// company corroborates the tail, split deterministically. verified on a
// german resume: every role arrived as 'Personalreferentin — Siemens AG,
// Berlin' with company 'Siemens AG' corroborating.
const cleanRoleTitle = (role, company) => {
  const m = String(role ?? '').match(/^(.{3,60}?)\s+[—–-]\s+(.+)$/);
  if (!m) return String(role ?? '');
  const tail = m[2].split(',')[0].trim().toLowerCase();
  const co = String(company ?? '').trim().toLowerCase();
  if (co && tail && (tail.startsWith(co) || co.startsWith(tail))) return m[1].trim();
  return String(role ?? '');
};

const EDU_ROW_RE = /^(ausbildung|education|formation|formación|educación|educação|studium|qualification|academic)\s*[—–-]/i;

export const reconcileExperienceSpine = (profile, text) => {
  const rawExpAll = Array.isArray(profile.experience) ? profile.experience : [];
  // education rows misfiled as experience — small models copy the section
  // header into the role ('Ausbildung — Bachelor of...', verified on the
  // german corpus). no genuine job title starts with an education keyword.
  const filteredExp = rawExpAll.filter((e) => !EDU_ROW_RE.test(String(e?.role ?? '').trim()));
  const rawExp = filteredExp.length === rawExpAll.length ? rawExpAll : filteredExp;
  let titlesMutated = false;
  const mappedExp = rawExp.map((e) => {
    const cleaned = cleanRoleTitle(e?.role, e?.company);
    if (cleaned === String(e?.role ?? '')) return e;
    titlesMutated = true;
    return { ...e, role: cleaned };
  });
  const llmExpPre = titlesMutated ? mappedExp : rawExp;
  const segments = segmentExperienceSpine(text);
  // rows whose 'role' is a bare section header are model noise — but the
  // row often carries the real job in its other fields (production dec-30:
  // role='EXPERIENCE', company='HR Operations Manager — Flipkart, Bengaluru').
  // salvage before dropping: the company field holding an em-dash role line
  // splits into the real role+company, and the row's highlights survive for
  // grafting. only unsalvageable rows are dropped, and only when the spine
  // has the anchors to rebuild — otherwise dirty data beats no data.
  // rows whose 'role' is a bare section header are model noise, not jobs.
  // no salvage heuristics: keyword classification is unbounded ('ticketmaster'
  // contains 'master', 'information' contains 'formation', employers named
  // 'Experience' exist) — every repair rule invents a new wrong answer. the
  // deterministic spine is the authority: noise rows drop, the count gap
  // lets the rebuild fire, and roles come back from the date-anchored text
  // itself. rows the spine genuinely can't anchor (dateless jobs) never
  // reach here — drops require segments >= 2 by construction.
  let llmExp = llmExpPre;
  if (segments.length >= 2) {
    const dedupeKey = (e) => (String(e?.role ?? '') + '|' + String(e?.company ?? '') + '|' + String(e?.duration ?? '')).toLowerCase().replace(/\s+/g, ' ');
    const seenRows = new Set();
    const cleaned = llmExpPre.filter((e) => {
      if (isSectionHeader(String(e?.role ?? '').trim())) return false;
      const key = dedupeKey(e);
      if (seenRows.has(key)) return false;
      seenRows.add(key);
      return true;
    });
    if (cleaned.length !== llmExpPre.length) llmExp = cleaned;
  }
  const lines = String(text).split(/\r?\n/);
  const seen = new Set();
  const spineRoles = segments.map((seg) => spineRoleFromSegment(lines, seg)).filter(Boolean)
    .filter((sr) => {
      const key = (sr.role + '|' + sr.company + '|' + sr.duration).toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  const tokenOverlap = (a, b) => {
    const ta = new Set(String(a).toLowerCase().split(/\W+/).filter((w) => w.length > 2));
    const tb = new Set(String(b).toLowerCase().split(/\W+/).filter((w) => w.length > 2));
    let n = 0;
    for (const w of ta) if (tb.has(w)) n++;
    return n;
  };
  // even when role counts agree, small models truncate dates — 'January
  // 2021 - Present' extracted as just 'Present', verified on the production
  // 0.5b model across the locale matrix. when the model's duration carries
  // no year at all and the best-overlapping spine segment's does, the
  // spine's is strictly better. conservative: never overwrite a duration
  // that already has a year, never pair on weak overlap.
  // rows whose duration was borrowed from the spine are tracked: borrowed
  // years are spine evidence, not model evidence — counting them again in
  // grafting is circular (review-caught: a wrong borrow suppresses the
  // correct pairing downstream).
  const borrowedYears = new Set();
  if (spineRoles.length > 0) {
    let repaired = false;
    const repairedExp = llmExp.map((le, li) => {
      const dur = String(le?.duration ?? '');
      if (/(19|20)\d{2}/.test(dur)) return le;
      let best = null; let bestScore = 0; let tied = false;
      for (const sr of spineRoles) {
        const score = tokenOverlap(sr.role + ' ' + sr.company, String(le?.role ?? '') + ' ' + String(le?.company ?? ''));
        if (score > bestScore) { bestScore = score; best = sr; tied = false; }
        else if (score === bestScore && score > 0) tied = true;
      }
      if (!best || bestScore < 2 || tied || !/(19|20)\d{2}/.test(String(best.duration ?? ''))) return le;
      repaired = true;
      borrowedYears.add(li);
      return { ...le, duration: best.duration };
    });
    if (repaired) llmExp = repairedExp;
  }
  if (spineRoles.length <= llmExp.length) return { experience: llmExp, rescued: false };
  // highlight grafting is a matching problem, not per-role best-pick: one
  // model row's highlights belong to exactly one job, so a row consumed by
  // one spine role must never graft onto another (review-caught: repeat
  // stints at the same employer both copied the first stint's highlights).
  // greedy assignment by overlap score, ties broken by shared duration years
  // — a model row whose years corroborate the segment's is the likelier pair.
  // written-year-set comparison misfires on ranges: a bare '2019' inside a
  // '2018 - 2020' stint is the same job, but the endpoint sets are disjoint.
  // compare as intervals instead — first to last written year, open-ended
  // when the range runs to present.
  const yearRange = (d) => {
    const ys = (String(d ?? '').match(/(?:19|20)\d{2}/g) ?? []).map(Number);
    if (ys.length === 0) return null;
    const open = /present|current|now|today|heute|présent|actuel|presente|actualidad|atual|heden|huidig|nuvarande|obecnie|laufend/i.test(String(d ?? ''));
    return [Math.min(...ys), open ? 9999 : Math.max(...ys)];
  };
  const rangesOverlap = (a, b) => {
    if (!a || !b) return true; // unknown never excludes
    return a[0] <= b[1] && b[0] <= a[1];
  };
  // how much of the model's interval sits inside the spine's, 0..1 — the
  // pairing discriminator when token overlap ties across same-title stints.
  // contiguous stints share boundary years, so a binary overlap check can't
  // rank them; an exact date match must beat a boundary-touching neighbor.
  const CURRENT_YEAR = new Date().getFullYear() + 1;
  const overlapCoverage = (spine, model) => {
    if (!spine || !model) return 0;
    const sHi = Math.min(spine[1], CURRENT_YEAR); const mHi = Math.min(model[1], CURRENT_YEAR);
    const overlap = Math.max(0, Math.min(sHi, mHi) - Math.max(spine[0], model[0]) + 1);
    const modelLen = Math.max(1, mHi - model[0] + 1);
    return overlap / modelLen;
  };
  const pairs = [];
  spineRoles.forEach((sr, si) => {
    llmExp.forEach((le, li) => {
      const score = tokenOverlap(sr.role + ' ' + sr.company, String(le?.role ?? '') + ' ' + String(le?.company ?? ''));
      if (score < 2) return;
      // disjoint date intervals can never be the same job — token overlap
      // across promotions at one employer is strong (shared company words)
      // and would otherwise pair a row with the wrong stint. rows whose
      // years were borrowed from the spine contribute no evidence either way.
      const lr = borrowedYears.has(li) ? null : yearRange(le?.duration);
      if (!rangesOverlap(yearRange(sr.duration), lr)) return;
      // open/closed concordance ranks before coverage: a model row running
      // to present IS the current stint — long closed stints otherwise win
      // on coverage alone and current work lands under a former job.
      const openRe = /present|current|now|today|heute|présent|actuel|presente|actualidad|atual|heden|huidig|nuvarande|obecnie|laufend/i;
      const concordant = openRe.test(String(le?.duration ?? '')) === openRe.test(String(sr.duration ?? '')) ? 1 : 0;
      pairs.push({ si, li, score, years: concordant + overlapCoverage(yearRange(sr.duration), lr) });
    });
  });
  pairs.sort((a, b) => b.score - a.score || b.years - a.years);
  const graft = new Map();
  const usedS = new Set(); const usedL = new Set();
  for (const p of pairs) {
    if (usedS.has(p.si) || usedL.has(p.li)) continue;
    graft.set(p.si, llmExp[p.li]);
    usedS.add(p.si); usedL.add(p.li);
  }
  const rescued = spineRoles.map((sr, si) => {
    const best = graft.get(si) ?? null;
    // unmatched spine roles can still be missing fields the model did find —
    // a non-exclusive weak-overlap fallback fills role/company/duration only
    // (never highlights: those need the strong exclusive pairing above).
    let fallback = null;
    if (!best && (!sr.role || !sr.company || !sr.duration)) {
      // same discipline as duration repair: a strictly unique best, and never
      // a donor whose dates conflict — a wrong employer is corruption, a
      // blank one is honest.
      let fbScore = 0; let fbTied = false;
      llmExp.forEach((le, li) => {
        const lr = borrowedYears.has(li) ? null : yearRange(le?.duration);
        if (!rangesOverlap(yearRange(sr.duration), lr)) return;
        const score = tokenOverlap(sr.role + ' ' + sr.company, String(le?.role ?? '') + ' ' + String(le?.company ?? ''));
        if (score > fbScore) { fbScore = score; fallback = le; fbTied = false; }
        else if (score === fbScore && score > 0) fbTied = true;
      });
      if (fbTied) fallback = null;
    }
    const donor = best ?? fallback;
    return {
      role: sr.role || (donor?.role ?? ''),
      company: sr.company || (donor?.company ?? ''),
      duration: sr.duration || (donor?.duration ?? ''),
      highlights: Array.isArray(best?.highlights) ? best.highlights : [],
    };
  });
  return { experience: rescued, rescued: true };
};
