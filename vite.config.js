import { defineConfig } from 'vite';

const GOOGLE_FONTS = '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
  + '  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Orbitron:wght@600;800;900&family=Rajdhani:wght@500;700&display=swap">';

// Relative base so the build works when uploaded to CrazyGames (served from a sub-path).
// `vite build --mode artifact` makes a standalone web build: no CrazyGames SDK tag (the game runs
// without it: no ads, local saves) and fonts from Google Fonts; tools/artifact.mjs then inlines
// all code and styles into one self-contained page.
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
    name: 'standalone-web-build',
    enforce: 'pre',
    resolveId: (id) => (id.startsWith('@fontsource/') ? '\0no-font' : null),
    load: (id) => (id === '\0no-font' ? '' : null),
    transformIndexHtml: (html) => html
      .replace(/\s*<!-- CrazyGames SDK v3 -->\s*<script src="https:\/\/sdk\.crazygames\.com[^"]*"><\/script>/, `\n  ${GOOGLE_FONTS}`)
      .replace('<title>CUTLINE</title>', '<title>Cutline Neon Arena</title>'),
  }] : [],
}));
