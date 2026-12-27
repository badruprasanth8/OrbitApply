import { describe, it, expect } from 'vitest';
import { searchCities, CITY_INDEX } from './cityIndex';

describe('cityIndex search', () => {
  it('prefix matches rank before substring matches', () => {
    const r = searchCities('ben', 8);
    expect(r[0].city).toBe('Bengaluru');
    const r2 = searchCities('bang', 8);
    expect(r2[0].city).toBe('Bangkok');
  });

  it('matches country names too', () => {
    const r = searchCities('india', 30);
    expect(r.length).toBeGreaterThan(5);
    expect(r.every((c) => c.country === 'India' || c.city.toLowerCase().includes('india'))).toBe(true);
  });

  it('empty query returns nothing unless popularOnly', () => {
    expect(searchCities('', 8)).toEqual([]);
    expect(searchCities('', 8, true).length).toBeGreaterThan(0);
    expect(searchCities('', 8, true).every((c) => c.popular)).toBe(true);
  });

  it('is case-insensitive', () => {
    expect(searchCities('BERLIN', 5)[0].city).toBe('Berlin');
  });

  it('index has no duplicate cities', () => {
    const names = CITY_INDEX.map((c) => c.city.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });
});
