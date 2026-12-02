import { defineConfig } from 'vite';

// Relative base so the build works when uploaded to CrazyGames (served from a sub-path).
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    target: 'es2020',
  },
  server: { host: true },
});
