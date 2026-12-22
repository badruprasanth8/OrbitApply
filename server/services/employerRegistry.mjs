/**
 * Open employer registry loader — validates and merges community-contributed
 * JSON files from employers/ into the company directory seed. Invalid files
 * are skipped with warnings; they never break seeding.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REGISTRY_DIR = path.join(__dirname, '..', '..', 'employers');

const VALID_PORTALS = new Set(['greenhouse', 'lever', 'workday', 'smartrecruiters', 'ashby', 'taleo', 'icims', 'custom']);
const REQUIRED = ['name', 'city', 'country', 'careersUrl'];

/** Validate one registry entry — returns { valid, errors[] }. */
export function validateEmployerEntry(entry) {
  const errors = [];
  if (!entry || typeof entry !== 'object') return { valid: false, errors: ['not an object'] };
  for (const key of REQUIRED) {
    if (!entry[key] || typeof entry[key] !== 'string' || !entry[key].trim()) {
      errors.push(`missing required field: ${key}`);
    }
  }
  if (entry.careersUrl && typeof entry.careersUrl === 'string') {
    try {
      const url = new URL(entry.careersUrl);
      if (!/^https?:$/.test(url.protocol)) errors.push('careersUrl must be http(s)');
      if (/linkedin\.com|indeed\.com|glassdoor\.(com|co)/.test(url.hostname)) {
        errors.push('careersUrl must be a direct ATS/careers board, not an aggregator');
      }
    } catch {
      errors.push('careersUrl is not a valid URL');
    }
  }
  if (entry.atsPortal && !VALID_PORTALS.has(entry.atsPortal)) {
    errors.push(`atsPortal must be one of: ${[...VALID_PORTALS].join(', ')}`);
  }
  return { valid: errors.length === 0, errors };
}

/** Load all valid entries from a registry directory. Returns { entries, skipped }. */
export function loadEmployerRegistry(dir = REGISTRY_DIR) {
  const entries = [];
  const skipped = [];
  let files = [];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  } catch {
    return { entries, skipped };
  }
  for (const file of files) {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8').replace(/^\uFEFF/, ''));
      const { valid, errors } = validateEmployerEntry(raw);
      if (valid) {
        entries.push({
          name: raw.name.trim(),
          city: raw.city.trim(),
          country: raw.country.trim(),
          industry: (raw.industry ?? '').trim(),
          size: (raw.size ?? '').trim(),
          atsPortal: raw.atsPortal ?? 'custom',
          careersUrl: raw.careersUrl.trim(),
        });
      } else {
        skipped.push({ file, errors });
      }
    } catch (err) {
      skipped.push({ file, errors: [`invalid JSON: ${String(err).slice(0, 80)}`] });
    }
  }
  return { entries, skipped };
}
