// Builds crazygames-upload/index.html: ONE self-contained file (all code, styles and fonts inlined).
// The only external reference is the official CrazyGames SDK script tag, which CrazyGames requires.
// Also writes crazygames-upload/cutline.zip containing just that index.html.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';

const dist = 'dist';
const outDir = 'crazygames-upload';
mkdirSync(outDir, { recursive: true });

const html = readFileSync(join(dist, 'index.html'), 'utf8');
const assets = readdirSync(join(dist, 'assets'));
const jsFile = assets.find((f) => f.endsWith('.js'));
const cssFile = assets.find((f) => f.endsWith('.css'));
let js = readFileSync(join(dist, 'assets', jsFile), 'utf8');
let css = readFileSync(join(dist, 'assets', cssFile), 'utf8');

// Keep only latin @font-face rules and inline their woff2 files as data URIs.
css = css.replace(/@font-face\{[^}]*\}/g, (rule) => {
  const m = rule.match(/url\(\.?\/?([^)]+?-latin-\d+-normal[^)]*?\.woff2)\)/);
  if (!m || /latin-ext|devanagari/.test(rule)) return '';
  const data = readFileSync(join(dist, 'assets', m[1].replace(/^assets\//, ''))).toString('base64');
  return rule.replace(/src:[^;}]*/, `src:url(data:font/woff2;base64,${data}) format("woff2")`);
});
if (/url\((?!data:)/.test(css)) throw new Error('CSS still references external files');
js = js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

let out = html
  .replace(/<script type="module" crossorigin src="[^"]+"><\/script>/, () => `<script type="module">${js}</script>`)
  .replace(/<link rel="stylesheet" crossorigin href="[^"]+">/, () => `<style>${css}</style>`);
// put the game script at the end of <body> so the loading screen paints first
const scriptTag = out.match(/<script type="module">[\s\S]*?<\/script>/)[0];
out = out.replace(scriptTag, () => '').replace('</body>', () => `${scriptTag}\n</body>`);
if (/src="\.\/|href="\.\//.test(out)) throw new Error('index.html still references local files');
writeFileSync(join(outDir, 'index.html'), out);

// zip with exactly one entry: index.html
const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const now = new Date();
const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
const name = Buffer.from('index.html');
const data = Buffer.from(out);
const comp = deflateRawSync(data, { level: 9 });
const crc = crc32(data);
const local = Buffer.alloc(30);
local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
const central = Buffer.alloc(46);
central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8);
central.writeUInt16LE(8, 10); central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16);
central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28); central.writeUInt32LE(0, 42);
const cdOffset = local.length + name.length + comp.length;
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(cdOffset, 16);
writeFileSync(join(outDir, 'cutline.zip'), Buffer.concat([local, name, comp, central, name, end]));
console.log(`Wrote ${outDir}/index.html (${(data.length / 1024).toFixed(0)} KB) and ${outDir}/cutline.zip (${(comp.length / 1024).toFixed(0)} KB, 1 file)`);
