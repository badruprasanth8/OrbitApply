// scan ranking — moved verbatim from server/index.mjs as part of the
// file-size decomposition (#160). pure move, zero behavior change.
// iso country aliases shared by positive location ranking and market-restriction
// matching — expansion must be identical in both directions or a job can be
// boosted and yet treated as restricted for the same user.
const countryAliases = {
  us: ['us', 'usa', 'united states', 'america'],
  gb: ['uk', 'gb', 'united kingdom', 'britain', 'england'],
  uk: ['uk', 'gb', 'united kingdom', 'britain', 'england'],
  in: ['in', 'india', 'bharat'],
  ae: ['ae', 'uae', 'emirates'],
  uae: ['ae', 'uae', 'emirates'],
  ca: ['ca', 'canada'],
  sg: ['sg', 'singapore'],
  au: ['au', 'australia'],
  de: ['de', 'germany', 'deutschland'],
  fr: ['fr', 'france'],
  nl: ['nl', 'netherlands', 'holland'],
  ie: ['ie', 'ireland'],
  jp: ['jp', 'japan'],
  br: ['br', 'brazil', 'brasil'],
};

// role/location/market/restriction scoring for normalized job listings,
// including the hard exclusion of restricted-market jobs for users whose
// evidence contradicts the restriction.

export function rankJobsForUser(jobs, body) {
  const roles = (body.targetRoles || []).map((r) => r.toLowerCase());
  const userSkills = new Set((body.skills || []).map((s) => s.toLowerCase()));
  const minSalary = body.minSalary || 0;
  const workMode = body.workMode || 'any';
  // location tokens the user actually asked for — without this the 60-job cut
  // filled with whatever the western boards happened to return, and a
  // bengaluru user's scan results were berlin-shaped before scoring ever ran.
  const placeTokens = (body.preferredLocations || [])
    .flatMap((loc) => String(loc).toLowerCase().split(/[\s,\/]+/))
    .filter((t) => t.length > 2 && !['the', 'and', 'any'].includes(t));
  // the controlled country field is positive location evidence too, not just
  // restriction evidence: a scan with country=IN and no free-text locations
  // ranked remote-us rows above bangalore inventory (verified live on the
  // hosted service, dec-31). long-form aliases only — bare two-letter codes
  // substring-match half the world's cities ('in' inside 'berlin').
  const countryPlaceTokens = (countryAliases[String(body.country ?? '').trim().toLowerCase()] ?? [])
    .filter((t) => t.length > 2);
  const allPlaceTokens = [...placeTokens, ...countryPlaceTokens];

  const scored = jobs.map((job) => {
    let rank = 0;
    const titleLower = job.title.toLowerCase();
    if (roles.some((r) => r && (titleLower.includes(r) || r.split(/\s+/).some((w) => w.length > 3 && titleLower.includes(w))))) rank += 30;
    rank += job.requiredSkills.filter((s) => userSkills.has(s)).length * 8;
    if (workMode === 'remote' && job.remote) rank += 12;
    if (workMode === 'onsite' && !job.remote) rank += 6;
    if (minSalary > 0 && job.salaryMin >= minSalary) rank += 10;
    const jobPlace = `${job.location ?? ''}`.toLowerCase();
    // structured country evidence first: 'bangalore, in' carries no 'india'
    // substring, and bare two-letter codes cannot substring-match safely —
    // without this the exact-match bangalore posting ranked 53/57 for an
    // india user below worldwide-remote noise (verified live, dec-31).
    const userIso = String(body.country ?? '').trim().toLowerCase();
    const structuredHit = userIso.length === 2 && typeof job.countryCode === 'string' && job.countryCode === userIso;
    if (structuredHit || allPlaceTokens.some((t) => jobPlace.includes(t))) rank += 15;
    else if (job.remote && allPlaceTokens.length > 0) rank += 4;
    // restricted-market listings: "us only", "uk only", "usa only" are hard
    // eligibility constraints, not preferences — a bengaluru user legally
    // cannot take a us-only remote role, yet title matches ranked them above
    // genuinely open worldwide inventory (verified live: every remoteok hit
    // on an india scan was us-only). when the user's own market tokens don't
    // intersect the restriction, the job is noise for them regardless of fit.
    const restriction = jobPlace.match(/\b([a-z]{2,10})\s*only\b/);
    if (restriction) {
      const restrictedTo = restriction[1];
      // iso-expansion on BOTH sides: the profile stores iso codes ('GB',
      // 'IN', 'AE') but restriction text says 'uk only'/'india only' —
      // unidirectional matching dropped eligible local jobs for exactly the
      // users the feature exists for (devin-review, dec-30).
      const rawUserText = [body.country ?? '', ...(body.preferredLocations ?? [])]
        .join(' ')
        .toLowerCase();
      // trailing comma-suffix iso codes in free text are country-position
      // evidence ('london, uk') — users write locations that way constantly.
      // residual ambiguity: us-city postal codes share the shape ('fort
      // wayne, in') — accepted, since silent job loss for the common case
      // is worse than a few extra listings in the rare one.
      // us-state collisions: 'in'/'ca'/'de' are indiana/california/delaware
      // in us addresses as often as they are india/canada/germany — trailing
      // suffix evidence for those codes is meaningless and must be ignored.
      const US_STATE_ISO_COLLISIONS = new Set(['in', 'ca', 'de']);
      const trailingIso = (body.preferredLocations ?? [])
        .map((loc) => String(loc).toLowerCase().match(/,\s*([a-z]{2})\s*$/)?.[1])
        .filter((code) => code && !US_STATE_ISO_COLLISIONS.has(code));
      // word-boundary matching against the ORIGINAL text — three failure
      // modes in the naive version, all verified by devin-review: substring
      // matching finds 'ae' inside 'israel' and 'us' inside 'austin';
      // set-scrambling dedupes 'united' out of 'united kingdom'+'united
      // states'; and free-text locations carry postal collisions ('fort
      // wayne, in' is indiana, not india — iso expansion only applies to
      // the controlled country field, never to free-text locations).
      const isoEvidence = [String(body.country ?? '').trim().toLowerCase(), ...trailingIso];
      const expandedText = [
        rawUserText,
        ...isoEvidence.flatMap((code) => countryAliases[code] ?? []),
      ].join(' ');
      // matching: long-form tokens use word-boundary regex against the
      // expanded text; bare two-letter tokens match ONLY against the iso
      // evidence (country field or trailing comma-suffix), never free text —
      // kills the substring class ('israel' contains 'ae') and the worst of
      // the postal collisions while 'london, uk' still matches uk-only.
      const tokens = countryAliases[restrictedTo] ?? [restrictedTo];
      const userInMarket = tokens.some((t) => {
        if (t.length <= 2) return isoEvidence.includes(t) || isoEvidence.some((code) => (countryAliases[code] ?? []).includes(t));
        return new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}\\b`).test(expandedText);
      });
      // hard exclusion, not a penalty: a job the user legally cannot take is
      // not a worse match, it is no match at all — verified live that even
      // -40 left strong skill/title matches ranked positive (9 restricted
      // listings survived a software-engineer scan with plenty of open
      // inventory). users with no location preference keep everything — the
      // restriction only bites when they told us where they can work.
      // country alone must activate this — verified live on production
      // (dec-30): an india scan with country:'IN' but no preferredLocations
      // kept 5 'us only' listings because placeTokens was empty. telling us
      // your country IS telling us where you can work.
      const userDeclaredMarket = placeTokens.length > 0 || Boolean(String(body.country ?? '').trim());
      if (!userInMarket && userDeclaredMarket) return { job, rank: -1000, restricted: true };
    }
    return { job, rank };
  });
  scored.sort((a, b) => b.rank - a.rank);
  // relevance floor: a zero-rank job shares not one title word, skill, or
  // location token with what the user asked for — it is noise the loose
  // board search APIs leak in (verified live: 'HR Operations' returned a
  // german-language business-operations internship). when genuinely relevant
  // inventory exists, the noise must not dilute it; when nothing relevant
  // exists the noise stays — an empty scan reads as broken, an honest
  // thin-result scan at least shows what the market carried.
  const positive = scored.filter((s) => s.rank > 0);
  const cut = positive.length >= 10 ? positive : scored;
  // eligibility-incompatible listings never survive, even in the thin-scan
  // fallback: relevance noise is tolerable when inventory is thin (it shows
  // what the market carried), but a job the user legally cannot take is
  // never information.
  return cut.filter((s) => !s.restricted).map((s) => s.job);
}
