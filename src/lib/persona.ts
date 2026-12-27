import { deepLink } from './deepLink';

export type Persona = 'candidate' | 'employer';

const KEY = 'resume-scan-workspace';
const isPersona = (v: unknown): v is Persona => v === 'candidate' || v === 'employer';

/** Order: explicit ?persona=, then an existing candidate ?mode= link, then the remembered choice. null shows the chooser. */
export function resolvePersona(
  link: { persona: string | null; mode: string | null; cat: string | null; prompt: string | null },
  remembered: string | null,
): Persona | null {
  if (isPersona(link.persona)) return link.persona;
  if (link.mode || link.cat || link.prompt) return 'candidate';
  return isPersona(remembered) ? remembered : null;
}

export function initialPersona(): Persona | null {
  let remembered: string | null = null;
  try { remembered = localStorage.getItem(KEY); } catch { /* storage unavailable */ }
  return resolvePersona(deepLink, remembered);
}

export function rememberPersona(persona: Persona | null): void {
  try {
    if (persona) localStorage.setItem(KEY, persona);
    else localStorage.removeItem(KEY);
  } catch { /* storage unavailable */ }
}
