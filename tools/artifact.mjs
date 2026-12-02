// Turns dist-artifact/index.html into one self-contained page (title, meta, styles, markup, inlined
// script) for publishing as a hosted page; the host wraps it in its own document skeleton.
// Inlining avoids any cross-origin module/script loading restrictions of sandboxed viewers.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-artifact';
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const head = html.match(/<head>([\s\S]*?)<\/head>/)[1];
const body = html.match(/<body>([\s\S]*?)<\/body>/)[1];

let js = '';
let css = '';
const kept = [];
for (const line of head.split('\n')) {
  if (/<meta charset|<meta name="viewport"|<meta name="theme-color"/.test(line)) continue;
  const s = line.match(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/);
  if (s) { js += readFileSync(join(dir, s[1]), 'utf8'); continue; }
  const c = line.match(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/);
  if (c) { css += readFileSync(join(dir, c[1]), 'utf8'); continue; }
  kept.push(line);
}
if (!js) throw new Error('bundle not found in index.html');
if (/url\(\s*['"]?\.\//.test(css)) throw new Error('CSS still references local asset files');
// keep the inline code from closing its own tag
js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const top = kept.join('\n').replace('<style>', `<meta name="claude:viewport-fit-sides" content="cover">
  <style>
    :root { color-scheme: dark; --bg: #04050b; }
    :root[data-theme=light], :root[data-theme=dark] { color-scheme: dark; }
    body { background: var(--bg); }`);

const page = `${top.trim()}
<style>${css}</style>
${body.trim()}
<script type="module">${js}</script>
`;
writeFileSync(join(dir, 'page.html'), page);
console.log(`Wrote ${dir}/page.html (${(page.length / 1024).toFixed(0)} KB, self-contained)`);
