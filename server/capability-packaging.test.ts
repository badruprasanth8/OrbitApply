import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('capability catalog packaging', () => {
  it('ships declarative manifests and template metadata in Docker and Electron runtimes', () => {
    const dockerfile = fs.readFileSync('backend.Dockerfile', 'utf8');
    const electron = fs.readFileSync('electron-builder.yml', 'utf8');
    expect(dockerfile).toContain('COPY capabilities ./capabilities');
    expect(dockerfile).toContain('COPY templates ./templates');
    expect(electron).toContain('- capabilities/**/*');
    expect(electron).toContain('- templates/**/*');
  });
});
