import { describe, it, expect } from 'vitest';

describe('applications table bound', () => {
  it('insertApplication + saveWorkspaceState exercise the prune path without error', async () => {
    const { insertApplication, saveWorkspaceState, loadWorkspaceState } = await import('./store.mjs');
    // preserve whatever workspace blob exists — a dev running the suite with
    // ORBIT_DATA_DIR pointed at a real workspace must not lose it to a smoke test.
    const prior = await loadWorkspaceState();
    try {
      insertApplication({ id: 'prune-smoke-1', jobTitle: 'smoke', appliedAt: new Date().toISOString() });
      await saveWorkspaceState({
        accounts: [], profile: null, applications: [{ id: 'prune-smoke-2', jobTitle: 'smoke2', appliedAt: new Date().toISOString() }], autoApplyConfig: {},
      });
      const state = await loadWorkspaceState();
      expect(state).toBeTruthy();
    } finally {
      if (prior) await saveWorkspaceState(prior);
    }
  });
});
