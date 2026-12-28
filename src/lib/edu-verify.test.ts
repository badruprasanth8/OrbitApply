import { describe, it, expect } from 'vitest';
import { parseUploadedResumeText } from './resumeParser';

describe('education extraction', () => {
  it('extracts the EDUCATION section body verbatim', () => {
    const text = 'Badru Prasanth\nEngineer\n\nEXPERIENCE\nDev at X\n\nEDUCATION\nB.Tech Computer Science, 2024\nSome University\n\nSKILLS\nTypeScript';
    const out = parseUploadedResumeText(text, { education: '', skills: [], experience: [] } as never);
    expect(out.education).toContain('B.Tech Computer Science');
    expect(out.education).toContain('Some University');
    expect(out.education).not.toContain('TypeScript');
  });
  it('stops at the next section header', () => {
    const text = 'EDUCATION\nB.Tech CS 2024\nCERTIFICATIONS\nAWS SA';
    const out = parseUploadedResumeText(text, { education: '', skills: [], experience: [] } as never);
    expect(out.education).not.toContain('AWS');
  });
});
