import { defineConfig } from '@rsbuild/core';
import { pluginReact } from '@rsbuild/plugin-react';

export default defineConfig({
  plugins: [pluginReact()],
  source: {
    entry: { index: './src/main.tsx' },
  },
  html: {
    template: './index.rsbuild.html',
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://127.0.0.1:4177',
      '/docs': 'http://127.0.0.1:4177',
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
