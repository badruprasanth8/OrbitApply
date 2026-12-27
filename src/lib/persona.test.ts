import { describe, it, expect } from 'vitest';
import { resolvePersona } from './persona';

const link = { persona: null, mode: null, cat: null, prompt: null };
describe('resolvePersona', () => {
  it('shows the chooser when nothing is known', () => expect(resolvePersona(link, null)).toBeNull());
  it('uses the remembered choice', () => expect(resolvePersona(link, 'employer')).toBe('employer'));
  it('ignores bad values', () => expect(resolvePersona({ ...link, persona: 'admin' }, 'x')).toBeNull());
  it('sends old ?mode= links to the candidate workspace', () =>
    expect(resolvePersona({ ...link, mode: 'ai-editor' }, 'employer')).toBe('candidate'));
  it('lets ?persona= win', () => expect(resolvePersona({ ...link, persona: 'employer', mode: 'status' }, 'candidate')).toBe('employer'));
});
