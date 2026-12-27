/** Legacy hiring-hub geographic data — retained for market analytics grouping; the location picker is now search-first. */
export interface HiringHub {
  city: string;
  country: string;
  lat: number;
  lon: number;
  /** india hubs pulse emerald, global hubs pulse cobalt */
  region: 'india' | 'global';
}

export const HIRING_HUBS: HiringHub[] = [
  { city: 'Bengaluru', country: 'India', lat: 12.9716, lon: 77.5946, region: 'india' },
  { city: 'Mumbai', country: 'India', lat: 19.076, lon: 72.8777, region: 'india' },
  { city: 'Hyderabad', country: 'India', lat: 17.385, lon: 78.4867, region: 'india' },
  { city: 'Delhi NCR', country: 'India', lat: 28.6139, lon: 77.209, region: 'india' },
  { city: 'Pune', country: 'India', lat: 18.5204, lon: 73.8567, region: 'india' },
  { city: 'Chennai', country: 'India', lat: 13.0827, lon: 80.2707, region: 'india' },
  { city: 'San Francisco', country: 'United States', lat: 37.7749, lon: -122.4194, region: 'global' },
  { city: 'New York', country: 'United States', lat: 40.7128, lon: -74.006, region: 'global' },
  { city: 'London', country: 'United Kingdom', lat: 51.5074, lon: -0.1278, region: 'global' },
  { city: 'Berlin', country: 'Germany', lat: 52.52, lon: 13.405, region: 'global' },
  { city: 'Singapore', country: 'Singapore', lat: 1.3521, lon: 103.8198, region: 'global' },
  { city: 'Dubai', country: 'UAE', lat: 25.2048, lon: 55.2708, region: 'global' },
];

export const REMOTE_OPTIONS = ['Remote (India)', 'Remote (Global)'] as const;
export const WORK_MODES = ['Remote', 'Hybrid', 'Onsite', 'Both'] as const;
