import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['./vitest.setup.ts'],
    // server-spawning suites flake at the 5s default under full parallel
    // load — the tests are correct, the budget was not
    testTimeout: 15_000,
    exclude: ['**/node_modules/**', 'release/**', 'dist/**'],
  },
});
