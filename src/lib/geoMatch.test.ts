import { describe, it, expect } from 'vitest';
import { locationsOverlap } from './geoMatch';

/**
 * The adversarial matrix — every row is a real failure mode caught in review
 * or production inventory. the oregon/conjunction collision, work-mode labels
 * in every position, multi-office separators, state abbreviations, city-state
 * collisions, unknown sentinels. if this suite fails, the scorer and the
 * apply-gate disagree with reality again.
 */
describe('locationsOverlap adversarial matrix', () => {
  const cases: Array<[string, string[], string, boolean, boolean | null]> = [
    // [name, prefs, jobLocation, remote, expected]
    ['bangalore alias + hybrid parens', ['bangalore'], 'Bengaluru (Hybrid), India', false, true],
    ['london not londonderry', ['london'], 'londonderry', false, false],
    ['portland-or vs portland-me', ['portland, or'], 'portland, me', false, false],
    ['portland-or vs portland-oregon', ['portland, or'], 'portland, oregon', false, true],
    ['tx abbreviation', ['austin, tx'], 'austin, texas', false, true],
    ['n/a sentinel no judgment', ['bengaluru'], 'n/a', false, null],
    ['empty no judgment', ['bengaluru'], '', false, null],
    ['remote never geo-judged', ['bengaluru'], 'berlin', true, null],
    ['leading hybrid label', ['london'], 'Hybrid - London, UK', false, true],
    ['trailing hybrid label', ['london'], 'london hybrid', false, true],
    ['onsite prefix munich', ['munich'], 'Onsite - Munich, Germany', false, true],
    ['mumbai or pune — pune user', ['pune'], 'Mumbai or Pune, India', false, true],
    ['mumbai or pune — mumbai user', ['mumbai'], 'Mumbai or Pune, India', false, true],
    ['mumbai or pune — chennai user', ['chennai'], 'Mumbai or Pune, India', false, false],
    ['paris or singapore — singapore', ['singapore'], 'Paris or Singapore', false, true],
    ['paris or singapore — paris', ['paris'], 'Paris or Singapore', false, true],
    ['oregon + us tail', ['portland, or'], 'Portland, OR - Hybrid - United States', false, true],
    ['oregon + us tail — maine user', ['portland, me'], 'Portland, OR - Hybrid - United States', false, false],
    ['double-or: state then conjunction, oregon user', ['portland, or'], 'Portland, OR or Seattle, United States', false, true],
    ['double-or: maine user rejected', ['portland, me'], 'Portland, OR or Seattle, United States', false, false],
    ['double-or: seattle user matched', ['seattle'], 'Portland, OR or Seattle, United States', false, true],
    ['slash multi-office', ['pune'], 'mumbai / pune', false, true],
    ['ampersand multi-office', ['denver'], 'austin & denver', false, true],
    ['bengaluru urban containment', ['bengaluru'], 'bengaluru urban, karnataka', false, true],
    ['or yehuda — city named Or', ['or yehuda'], 'Tel Aviv or Or Yehuda, Israel', false, true],
    ['or yehuda — tel aviv user also matched', ['tel aviv'], 'Tel Aviv or Or Yehuda, Israel', false, true],
    ['or yehuda — haifa user not', ['haifa'], 'Tel Aviv or Or Yehuda, Israel', false, false],
  ];
  for (const [name, prefs, loc, remote, expected] of cases) {
    it(name, () => {
      expect(locationsOverlap(prefs, loc, remote)).toBe(expected);
    });
  }
});
