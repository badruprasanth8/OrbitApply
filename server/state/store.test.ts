import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Isolate the store in a temp data dir. ORBIT_DATA_DIR must be set BEFORE the
// store module is imported (it resolves paths at module scope), so we use
// dynamic imports throughout.
let tmpDir: string;
let store: typeof import('./store.mjs');

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-store-test-'));
  process.env.ORBIT_DATA_DIR = tmpDir;
  store = await import('./store.mjs');
});

afterAll(() => {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch { /* windows file locking — best effort */ }
  delete process.env.ORBIT_DATA_DIR;
});

describe('state store', () => {
  it('uses the sqlite backend when better-sqlite3 loads', async () => {
    const kind = await store.getStoreKind();
    expect(['sqlite', 'json-fallback']).toContain(kind);
    // better-sqlite3 is a declared dependency and prebuilt binaries exist on CI/dev machines
    expect(kind).toBe('sqlite');
  });

  it('blob round-trips workspace state', async () => {
    expect(await store.loadWorkspaceState()).toBeNull();
    const state = {
      accounts: [{ id: 'acc-1', email: 'a@b.c' }],
      profile: { fullName: 'Ada' },
      applications: [],
      autoApplyConfig: { minMatchScore: 80 },
    };
    await store.saveWorkspaceState(state);
    const loaded = await store.loadWorkspaceState();
    expect(loaded).toEqual(state);
    // overwrite partial
    await store.saveWorkspaceState({ ...state, accounts: [] });
    expect((await store.loadWorkspaceState())?.accounts).toEqual([]);
  });

  it('migrates legacy workspace-state.json into sqlite and renames the backup', async () => {
    // Simulate a fresh store in a new dir with a pre-existing legacy JSON file.
    const migDir = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-migrate-test-'));
    const legacyState = {
      accounts: [{ id: 'legacy-acc' }],
      profile: null,
      applications: [
        { id: 'app-legacy-1', jobId: 'j1', jobTitle: 'Eng', company: 'Co', source: 'Remotive', matchScore: 90, accountId: 'legacy-acc', status: 'submitted', appliedAt: '2024-01-01T00:00:00.000Z', confirmationCode: 'ORB-AAAA', tailoredCoverNote: '' },
      ],
      autoApplyConfig: { minMatchScore: 70 },
    };
    fs.writeFileSync(path.join(migDir, 'workspace-state.json'), JSON.stringify(legacyState));

    process.env.ORBIT_DATA_DIR = migDir;
    // Re-import with a fresh module graph so module-scope DATA_DIR re-resolves.
    vi.resetModules();
    const fresh = await import('./store.mjs');
    const loaded = await fresh.loadWorkspaceState();
    expect(loaded?.accounts?.[0]?.id).toBe('legacy-acc');
    expect(fs.existsSync(path.join(migDir, 'workspace-state.json'))).toBe(false);
    expect(fs.existsSync(path.join(migDir, 'workspace-state.json.migrated-backup'))).toBe(true);
    // typed application rows were projected during migration
    const apps = await fresh.listApplications();
    expect(apps.some((a: any) => a.id === 'app-legacy-1')).toBe(true);

    process.env.ORBIT_DATA_DIR = tmpDir;
    vi.resetModules();
    store = await import('./store.mjs');
    try { fs.rmSync(migDir, { recursive: true, force: true }); } catch { /* best effort */ }
  });

  it('inserts and queries typed application rows', async () => {
    const app = {
      id: 'app-test-1',
      jobId: 'job-1',
      jobTitle: 'Senior Engineer',
      company: 'Acme',
      source: 'Remotive',
      matchScore: 88,
      accountId: 'acc-1',
      status: 'submitted',
      appliedAt: new Date().toISOString(),
      confirmationCode: 'ORB-TEST',
      tailoredCoverNote: 'note',
    };
    await store.insertApplication(app);
    const fetched = await store.getApplication('app-test-1');
    expect(fetched).toEqual(app);
    const all = await store.listApplications();
    expect(all.some((a: any) => a.id === 'app-test-1')).toBe(true);
    // upsert updates status without duplicating
    await store.insertApplication({ ...app, status: 'completed' });
    expect((await store.getApplication('app-test-1'))?.status).toBe('completed');
  });

  it('blob save projects applications rows automatically', async () => {
    await store.saveWorkspaceState({
      accounts: [],
      profile: null,
      applications: [
        { id: 'app-proj-1', jobId: 'j', jobTitle: 'T', company: 'C', source: 'S', matchScore: 1, accountId: 'a', status: 'submitted', appliedAt: 'x', confirmationCode: 'c', tailoredCoverNote: '' },
      ],
      autoApplyConfig: {},
    });
    expect(await store.getApplication('app-proj-1')).toBeTruthy();
  });

  it('writes and reads immutable snapshots incl. pdf bytes', async () => {
    const pdfBytes = Buffer.from('%PDF-1.4 fake-pdf-bytes-for-test');
    const meta = await store.persistApplicationSnapshot(
      { id: 'app-test-1', confirmationCode: 'ORB-TEST' },
      { pdfBase64: pdfBytes.toString('base64'), coverLetter: 'Dear hiring team', confirmationCode: 'ORB-TEST' }
    );
    expect(meta?.applicationId).toBe('app-test-1');
    expect(meta?.confirmationCode).toBe('ORB-TEST');
    expect(meta?.coverLetter).toBe('Dear hiring team');
    expect(typeof meta?.pdfPath).toBe('string');
    const onDisk = fs.readFileSync(meta!.pdfPath as string);
    expect(onDisk.equals(pdfBytes)).toBe(true);

    const fetched = await store.getApplicationSnapshot('app-test-1');
    expect(fetched?.applicationId).toBe('app-test-1');
    // no pdf — metadata-only snapshot
    const metaOnly = await store.persistApplicationSnapshot({ id: 'app-nopdf' }, { coverLetter: 'x' });
    expect(metaOnly?.pdfPath).toBeNull();
  });

  it('upserts workflow step checkpoints', async () => {
    await store.upsertWorkflowStep({ workflowId: 'wf-1', stepName: 'fill-form', status: 'done' });
    await store.upsertWorkflowStep({ workflowId: 'wf-1', stepName: 'fill-form', status: 'verified' });
    const steps = await store.listWorkflowSteps('wf-1');
    expect(steps).toHaveLength(1);
    expect(steps[0].status).toBe('verified');
  });
});
