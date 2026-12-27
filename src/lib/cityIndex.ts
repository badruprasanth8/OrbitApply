/** Searchable city index for the location picker — curated tech hiring cities
 *  across India and the world, ordered by hiring-market relevance. */

export interface CityEntry {
  city: string;
  country: string;
  region: 'india' | 'global';
  /** popular entries surface as quick-picks before the user types */
  popular?: boolean;
}

export const CITY_INDEX: CityEntry[] = [
  // India — major hubs first
  { city: 'Bengaluru', country: 'India', region: 'india', popular: true },
  { city: 'Hyderabad', country: 'India', region: 'india', popular: true },
  { city: 'Mumbai', country: 'India', region: 'india', popular: true },
  { city: 'Delhi NCR', country: 'India', region: 'india', popular: true },
  { city: 'Pune', country: 'India', region: 'india', popular: true },
  { city: 'Chennai', country: 'India', region: 'india', popular: true },
  { city: 'Gurugram', country: 'India', region: 'india' },
  { city: 'Noida', country: 'India', region: 'india' },
  { city: 'Kolkata', country: 'India', region: 'india' },
  { city: 'Ahmedabad', country: 'India', region: 'india' },
  { city: 'Kochi', country: 'India', region: 'india' },
  { city: 'Thiruvananthapuram', country: 'India', region: 'india' },
  { city: 'Jaipur', country: 'India', region: 'india' },
  { city: 'Indore', country: 'India', region: 'india' },
  { city: 'Coimbatore', country: 'India', region: 'india' },
  { city: 'Chandigarh', country: 'India', region: 'india' },
  { city: 'Nagpur', country: 'India', region: 'india' },
  { city: 'Bhubaneswar', country: 'India', region: 'india' },
  { city: 'Visakhapatnam', country: 'India', region: 'india' },
  { city: 'Mysuru', country: 'India', region: 'india' },
  // United States
  { city: 'San Francisco', country: 'United States', region: 'global', popular: true },
  { city: 'New York', country: 'United States', region: 'global', popular: true },
  { city: 'Seattle', country: 'United States', region: 'global' },
  { city: 'Austin', country: 'United States', region: 'global' },
  { city: 'Boston', country: 'United States', region: 'global' },
  { city: 'Los Angeles', country: 'United States', region: 'global' },
  { city: 'Chicago', country: 'United States', region: 'global' },
  { city: 'Denver', country: 'United States', region: 'global' },
  { city: 'San Jose', country: 'United States', region: 'global' },
  { city: 'San Diego', country: 'United States', region: 'global' },
  { city: 'Atlanta', country: 'United States', region: 'global' },
  { city: 'Dallas', country: 'United States', region: 'global' },
  { city: 'Raleigh', country: 'United States', region: 'global' },
  { city: 'Portland', country: 'United States', region: 'global' },
  { city: 'Phoenix', country: 'United States', region: 'global' },
  { city: 'Miami', country: 'United States', region: 'global' },
  { city: 'Washington DC', country: 'United States', region: 'global' },
  // Canada
  { city: 'Toronto', country: 'Canada', region: 'global' },
  { city: 'Vancouver', country: 'Canada', region: 'global' },
  { city: 'Montreal', country: 'Canada', region: 'global' },
  { city: 'Ottawa', country: 'Canada', region: 'global' },
  { city: 'Calgary', country: 'Canada', region: 'global' },
  { city: 'Waterloo', country: 'Canada', region: 'global' },
  // United Kingdom & Ireland
  { city: 'London', country: 'United Kingdom', region: 'global', popular: true },
  { city: 'Manchester', country: 'United Kingdom', region: 'global' },
  { city: 'Edinburgh', country: 'United Kingdom', region: 'global' },
  { city: 'Cambridge', country: 'United Kingdom', region: 'global' },
  { city: 'Dublin', country: 'Ireland', region: 'global' },
  // Europe
  { city: 'Berlin', country: 'Germany', region: 'global', popular: true },
  { city: 'Munich', country: 'Germany', region: 'global' },
  { city: 'Hamburg', country: 'Germany', region: 'global' },
  { city: 'Frankfurt', country: 'Germany', region: 'global' },
  { city: 'Amsterdam', country: 'Netherlands', region: 'global', popular: true },
  { city: 'Eindhoven', country: 'Netherlands', region: 'global' },
  { city: 'Paris', country: 'France', region: 'global' },
  { city: 'Zurich', country: 'Switzerland', region: 'global' },
  { city: 'Geneva', country: 'Switzerland', region: 'global' },
  { city: 'Stockholm', country: 'Sweden', region: 'global' },
  { city: 'Copenhagen', country: 'Denmark', region: 'global' },
  { city: 'Oslo', country: 'Norway', region: 'global' },
  { city: 'Helsinki', country: 'Finland', region: 'global' },
  { city: 'Barcelona', country: 'Spain', region: 'global' },
  { city: 'Madrid', country: 'Spain', region: 'global' },
  { city: 'Lisbon', country: 'Portugal', region: 'global' },
  { city: 'Warsaw', country: 'Poland', region: 'global' },
  { city: 'Krakow', country: 'Poland', region: 'global' },
  { city: 'Prague', country: 'Czech Republic', region: 'global' },
  { city: 'Vienna', country: 'Austria', region: 'global' },
  { city: 'Milan', country: 'Italy', region: 'global' },
  { city: 'Tallinn', country: 'Estonia', region: 'global' },
  { city: 'Bucharest', country: 'Romania', region: 'global' },
  // Middle East
  { city: 'Dubai', country: 'UAE', region: 'global' },
  { city: 'Abu Dhabi', country: 'UAE', region: 'global' },
  { city: 'Tel Aviv', country: 'Israel', region: 'global' },
  { city: 'Riyadh', country: 'Saudi Arabia', region: 'global' },
  { city: 'Doha', country: 'Qatar', region: 'global' },
  // Asia-Pacific
  { city: 'Singapore', country: 'Singapore', region: 'global', popular: true },
  { city: 'Tokyo', country: 'Japan', region: 'global' },
  { city: 'Osaka', country: 'Japan', region: 'global' },
  { city: 'Seoul', country: 'South Korea', region: 'global' },
  { city: 'Hong Kong', country: 'Hong Kong', region: 'global' },
  { city: 'Taipei', country: 'Taiwan', region: 'global' },
  { city: 'Kuala Lumpur', country: 'Malaysia', region: 'global' },
  { city: 'Bangkok', country: 'Thailand', region: 'global' },
  { city: 'Jakarta', country: 'Indonesia', region: 'global' },
  { city: 'Ho Chi Minh City', country: 'Vietnam', region: 'global' },
  { city: 'Manila', country: 'Philippines', region: 'global' },
  { city: 'Shanghai', country: 'China', region: 'global' },
  { city: 'Beijing', country: 'China', region: 'global' },
  { city: 'Shenzhen', country: 'China', region: 'global' },
  // Oceania
  { city: 'Sydney', country: 'Australia', region: 'global' },
  { city: 'Melbourne', country: 'Australia', region: 'global' },
  { city: 'Brisbane', country: 'Australia', region: 'global' },
  { city: 'Auckland', country: 'New Zealand', region: 'global' },
  // Africa & Latin America
  { city: 'Cape Town', country: 'South Africa', region: 'global' },
  { city: 'Johannesburg', country: 'South Africa', region: 'global' },
  { city: 'Nairobi', country: 'Kenya', region: 'global' },
  { city: 'Lagos', country: 'Nigeria', region: 'global' },
  { city: 'Sao Paulo', country: 'Brazil', region: 'global' },
  { city: 'Mexico City', country: 'Mexico', region: 'global' },
  { city: 'Buenos Aires', country: 'Argentina', region: 'global' },
  { city: 'Santiago', country: 'Chile', region: 'global' },
  { city: 'Bogota', country: 'Colombia', region: 'global' },
];

/** Prefix/substring search over the index. Empty query returns popular
 *  entries when `popularOnly` is set, else an empty list. */
export function searchCities(query: string, limit = 8, popularOnly = false): CityEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return popularOnly ? CITY_INDEX.filter((c) => c.popular).slice(0, limit || 10) : [];
  const startsWith: CityEntry[] = [];
  const contains: CityEntry[] = [];
  for (const c of CITY_INDEX) {
    const name = c.city.toLowerCase();
    if (name.startsWith(q)) startsWith.push(c);
    else if (name.includes(q) || c.country.toLowerCase().includes(q)) contains.push(c);
  }
  return [...startsWith, ...contains].slice(0, limit);
}
