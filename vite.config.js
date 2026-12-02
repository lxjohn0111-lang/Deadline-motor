import { defineConfig } from 'vite';

// Relative base so the build works when uploaded to CrazyGames (served from a sub-path).
// `vite build --mode artifact` makes a standalone web build without the CrazyGames SDK tag
// (the game runs without it: no ads, local saves).
export default defineConfig(({ mode }) => ({
  base: './',
  build: {
    outDir: mode === 'artifact' ? 'dist-artifact' : 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    target: 'es2020',
  },
  server: { host: true },
  plugins: mode === 'artifact' ? [{
    name: 'strip-crazygames-sdk',
    transformIndexHtml: (html) => html
      .replace(/\s*<!-- CrazyGames SDK v3 -->\s*<script src="https:\/\/sdk\.crazygames\.com[^"]*"><\/script>/, '')
      .replace('<title>CUTLINE</title>', '<title>Cutline Neon Arena</title>'),
  }] : [],
}));
