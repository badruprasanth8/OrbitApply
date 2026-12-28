import { describe, it, expect } from 'vitest';

describe('applications table bound', () => {
  it('insertApplication + saveWorkspaceState exercise the prune path without error', async () => {
    const { insertApplication, saveWorkspaceState, loadWorkspaceState } = await import('./store.mjs');
    insertApplication({ id: 'prune-smoke-1', jobTitle: 'smoke', appliedAt: new Date().toISOString() });
    await saveWorkspaceState({
      accounts: [], profile: null, applications: [{ id: 'prune-smoke-2', jobTitle: 'smoke2', appliedAt: new Date().toISOString() }], autoApplyConfig: {},
    });
    const state = await loadWorkspaceState();
    expect(state).toBeTruthy();
  });
});
