import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'declarative-registry-test-'));
process.env.ORBIT_DATA_DIR = TMP;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const registry: any = await import('./mcp/declarativeRegistry.mjs');

describe('declarative registry persistent user overlay', () => {
  it('loads bundled subagents and role packs', () => {
    expect(registry.listSubagents().length).toBeGreaterThanOrEqual(5);
    expect(registry.listRoles().length).toBeGreaterThanOrEqual(5);
    expect(registry.listSubagents().every((a: any) => a.builtin)).toBe(true);
    expect(registry.listRoles().every((r: any) => r.builtin)).toBe(true);
  });

  it('writes custom subagents into the data dir and shadows on the next read', () => {
    registry.writeSubagent('zz-custom-agent', {
      name: 'zz-custom-agent',
      title: 'Custom Agent',
      description: 'Custom test agent',
      allowedActions: ['read'],
      guardrails: 'Use only evidenced facts.',
    });
    const file = path.join(TMP, 'subagents', 'zz-custom-agent.md');
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(path.resolve('subagents', 'zz-custom-agent.md'))).toBe(false);
    const item = registry.getSubagent('zz-custom-agent');
    expect(item?.builtin).toBe(false);
    expect(item?.guardrails).toContain('evidenced facts');
  });

  it('writes custom role packs into the data dir', () => {
    registry.writeRole('zz-custom-role', {
      id: 'zz-custom-role',
      title: 'Custom Role',
      keywords: ['custom'],
      scoringWeights: {},
      expectedSections: [],
      gapCoachingRules: [],
    });
    const file = path.join(TMP, 'roles', 'zz-custom-role.yaml');
    expect(fs.existsSync(file)).toBe(true);
    expect(fs.existsSync(path.resolve('roles', 'zz-custom-role.yaml'))).toBe(false);
    const item = registry.listRoles().find((r: any) => r.id === 'zz-custom-role');
    expect(item?.builtin).toBe(false);
  });
});
