import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('application HTML branding', () => {
  it.each(['index.html', 'index.rsbuild.html'])('%s uses the resume-scan identity', (file) => {
    const html = fs.readFileSync(file, 'utf8');
    expect(html).toContain('<title>resume-scan — Local AI Resume & Application Editor</title>');
    expect(html).toContain('href="/resume-scan-logo.svg"');
    expect(html).not.toContain('resume-scan —');
  });
});
