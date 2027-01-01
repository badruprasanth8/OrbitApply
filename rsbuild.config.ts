import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';
import { readFileSync } from 'node:fs';

const appVersion = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')).version as string;

const apiTarget = process.env.ORBIT_API_TARGET ?? 'http://127.0.0.1:4177';

export default defineConfig({
  plugins: [pluginReact()],
  source: {
    entry: { index: './src/main.tsx' },
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
    },
  },
  html: {
    template: './index.rsbuild.html',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': apiTarget,
      '/docs': apiTarget,
    },
  },
  output: {
    assetPrefix: './',
    distPath: { root: 'dist' },
  },
  performance: {
    chunkSplit: {
      strategy: 'split-by-experience',
    },
  },
});
