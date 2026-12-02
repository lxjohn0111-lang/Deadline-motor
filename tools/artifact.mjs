// Turns dist-artifact/index.html into a content-only page (title, meta, styles, markup, scripts)
// for publishing as a hosted page; the host wraps it in its own document skeleton.
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist-artifact/index.html', 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];
const keep = head
  .split('\n')
  .filter((l) => !/<meta charset|<meta name="viewport"|<meta name="theme-color"/.test(l))
  .join('\n')
  // one fixed night palette: the game is a single dark visual world
  .replace('<style>', `<meta name="claude:viewport-fit-sides" content="cover">
  <style>
    :root { color-scheme: dark; --bg: #04050b; }
    :root[data-theme=light], :root[data-theme=dark] { color-scheme: dark; }
    body { background: var(--bg); }`);
writeFileSync('dist-artifact/page.html', `${keep.trim()}\n${body.trim()}\n`);
console.log('Wrote dist-artifact/page.html');
