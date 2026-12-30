/**
 * Shared geographic matching (#230) — the ONE implementation both the
 * anti-rejection gate and the scan scorer use, so a job cannot read as
 * location-crushed in the ranking while the gate sees no mismatch (or the
 * reverse). Hardened through the gate's review rounds: aliases, hybrid
 * labels, multi-office listings, state abbreviations, region semantics,
 * unknown sentinels.
 */

export const CITY_ALIASES: Record<string, string> = {
  bangalore: 'bengaluru', bombay: 'mumbai', madras: 'chennai',
  calcutta: 'kolkata', gurgaon: 'gurugram', poona: 'pune',
};

export const UNKNOWN_LOCATIONS = new Set(['unspecified', 'unknown', 'n/a', 'na', 'tbd', '-', '']);

const US_STATES: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california',
  co: 'colorado', ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia',
  hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
  ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland',
  ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri',
  mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire', nj: 'new jersey',
  nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio',
  ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina',
  sd: 'south dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont',
  va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
};

const canonRegion = (region: string): string => US_STATES[region] ?? region;

export interface Place {
  city: string;
  region: string;
}

const splitOne = (segment: string): Place => {
  const parts = segment.split(',').map((p) => p.trim()).filter(Boolean);
  const city = parts[0] ?? '';
  return { city: CITY_ALIASES[city] ?? city, region: canonRegion(parts[1] ?? '') };
};

/**
 * Multi-office listings ('bengaluru / pune', 'austin & denver', 'mumbai or
 * pune') carry several candidate cities — the listing fits if ANY office
 * does. conjunction-or is recognized by what FOLLOWS it: a city letter.
 * 'portland, or' at the end of the segment is the Oregon abbreviation —
 * nothing follows — while 'bengaluru, hybrid, or pune' has a city after
 * the conjunction and must split.
 */
export const splitLocation = (raw: string): Place[] => {
  const cleaned = raw
    .toLowerCase()
    .replace(/\((?:hybrid|onsite|on-site|remote)\)/gi, ' ')
    // leading labels too: imported locations arrive as 'hybrid - london, uk'
    // and the dash-suffix pattern only fires with a preceding character —
    // an unstripped leading label poisons the city parse and demotes local
    // jobs in the scorer.
    .replace(/(?:^|[\s\u2013\u2014-]+)(?:hybrid|onsite|on-site)\b[\s\u2013\u2014-]*/gi, ' ')
    // collapse repeats: ',  or' would let the conjunction lookbehind start
    // matching at the second space and misread Oregon as a separator.
    .replace(/\s+/g, ' ')
    // ', or united states' → ', or': a trailing US country after a state
    // abbreviation is redundant granularity, and keeping it poisons the
    // region parse ('or united states' canonicalizes to nothing).
    .replace(/,\s*([a-z]{2}),?\s+(?:united states|usa|us)\b/gi, ', $1');
  // 'or' is genuinely ambiguous: the Oregon abbreviation and the multi-office
  // conjunction collide. the decidable rule: 'or' followed by a country or
  // region name — or by nothing — is Oregon ('portland, or united states',
  // 'portland, or'); 'or' followed by anything else is the conjunction
  // ('bengaluru, or pune' — 'pune' is no region).
  // Oregon only exists in the US: 'or' is the state abbreviation when what
  // follows is a US-country token or nothing at all. anything else —
  // including city-state collisions like 'paris or singapore' and office
  // lists like 'mumbai or pune, india' — is the conjunction.
  const REGION_TAIL = /^,?\s*(?:usa|united states|us)?\s*$/;
  const segments: string[] = [];
  for (const piece of cleaned.split(/\s*[\/|]\s*|\s*&\s*/)) {
    let rest = piece;
    let cursor = 0;
    const parts: string[] = [];
    // trailing whitespace must NOT be consumed: in 'or or' the first match's
    // trailing space is the second or's leading one — a lookahead keeps it available
    const re = /\s+or(?=\s+[a-z])/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(rest)) !== null) {
      const after = rest.slice(m.index + m[0].length).trim();
      // the decidable synthesis of five review rounds. 'or' is the Oregon
      // abbreviation only when ALL of: comma-preceded (region position —
      // 'portland, or', unlike the 'tel aviv or or yehuda' conjunction),
      // AND followed by end / a US-country tail / another 'or' (a conjunction
      // cannot precede itself). 'or' at the start of a segment is part of a
      // city name ('or yehuda' is a real city) — a conjunction cannot open
      // a segment. everything else is the conjunction.
      const commaPreceded = /,\s*$/.test(rest.slice(0, m.index));
      const stateCandidate = commaPreceded && (after === '' || REGION_TAIL.test(after) || /^or\s/i.test(after));
      if (stateCandidate) continue;
      const segmentStart = rest.slice(cursor, m.index).trim() === '';
      if (segmentStart) continue;
      parts.push(rest.slice(cursor, m.index));
      cursor = m.index + m[0].length;
    }
    parts.push(rest.slice(cursor));
    segments.push(...parts);
  }
  return segments
    .map((s) => s.trim())
    .filter(Boolean)
    .map(splitOne);
};

export const sameCity = (a: string, b: string): boolean => {
  if (!a || !b) return false;
  if (a === b) return true;
  // word-boundary prefix only: 'bengaluru urban' matches 'bengaluru',
  // 'londonderry' does not match 'london'.
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return long.startsWith(short) && /^\s/.test(long.slice(short.length));
};

// regions are only comparable when both are the same kind — real postings
// mix granularity ('bengaluru, india' the country vs 'bengaluru urban,
// karnataka' the state). a country-named region carries no city-level
// information, so it never invalidates; two differing non-country regions
// mean genuinely different cities (portland, oregon vs portland, maine).
const COUNTRY_REGIONS = new Set([
  'india', 'usa', 'united states', 'us', 'uk', 'united kingdom', 'germany',
  'canada', 'australia', 'singapore', 'uae', 'united arab emirates',
  'france', 'netherlands', 'ireland', 'japan', 'brazil', 'mexico',
]);

/**
 * Do the user's preferred locations overlap this job's location? Shared
 * primitive: the gate uses it for the confirm dialog, the scorer for the
 * geography grade. Remote jobs and unknowable locations return null — the
 * honest answer to insufficient information is no judgment either way.
 */
export function locationsOverlap(preferredLocations: string[], jobLocation: string, jobRemote: boolean): boolean | null {
  const jobLoc = (jobLocation ?? '').toLowerCase();
  if (!jobLoc) return null;
  if (jobRemote || /\bremote\b|anywhere|work from home/.test(jobLoc)) return null;
  // unknown sentinels must be judged on the whole string BEFORE splitting —
  // 'n/a' itself contains the office separator and would otherwise shred
  // into single letters that look like cities.
  const cleanedWhole = jobLoc.replace(/\((?:hybrid|onsite|on-site|remote)\)/gi, ' ').trim();
  if (UNKNOWN_LOCATIONS.has(cleanedWhole)) return null;
  const jobParts = splitLocation(jobLoc).filter((p) => p.city.length > 1);
  if (!jobParts.length || jobParts.every((p) => UNKNOWN_LOCATIONS.has(p.city))) return null;
  const prefs = preferredLocations.flatMap(splitLocation).filter((p) => p.city);
  if (!prefs.length) return null;
  return jobParts.some((jp) => prefs.some((pref) => {
    if (!sameCity(pref.city, jp.city)) return false;
    if (
      pref.region && jp.region &&
      pref.region !== jp.region &&
      !COUNTRY_REGIONS.has(pref.region) && !COUNTRY_REGIONS.has(jp.region)
    ) return false;
    return true;
  }));
}
