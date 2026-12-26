import { describe, it, expect } from 'vitest';
// @ts-expect-error mjs module without types
import { allowedResumeExportRequest } from './services/parametricExporter.mjs';

describe('parametric PDF export network policy', () => {
  it('allows inline assets and pinned font hosts only', () => {
    expect(allowedResumeExportRequest('data:image/png;base64,aaaa')).toBe(true);
    expect(allowedResumeExportRequest('blob:https://example.test/asset')).toBe(true);
    expect(allowedResumeExportRequest('https://fonts.googleapis.com/css2?family=Inter')).toBe(true);
    expect(allowedResumeExportRequest('https://fonts.gstatic.com/s/inter/font.woff2')).toBe(true);
  });

  it('blocks caller-controlled server-side requests', () => {
    expect(allowedResumeExportRequest('http://169.254.169.254/latest/meta-data')).toBe(false);
    expect(allowedResumeExportRequest('http://127.0.0.1:4177/api/health')).toBe(false);
    expect(allowedResumeExportRequest('https://attacker.example/photo.jpg')).toBe(false);
    expect(allowedResumeExportRequest('file:///etc/passwd')).toBe(false);
  });
});
