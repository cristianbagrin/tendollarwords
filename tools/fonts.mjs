// Copies the app's fonts from Google Fonts into app/fonts/, so pages load them from this site instead of Google's.
// Google splits each font into small unicode-range slices (Noto Serif TC into about a hundred), and the browser
// downloads only the slices a page actually uses; fonts.css keeps those ranges, so that stays true here.
// Run again only to change fonts:  node tools/fonts.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'fonts');
const FAMILIES = 'family=Source+Serif+4:ital,opsz,wght@0,8..60,300..800;1,8..60,300..800'
  + '&family=Courier+Prime:ital,wght@0,400;0,700;1,400;1,700&family=Noto+Serif+TC:wght@400;700&display=swap';
// A current browser's user agent, so Google answers with woff2 and unicode-range slices.
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const css = await (await fetch('https://fonts.googleapis.com/css2?' + FAMILIES, { headers: { 'user-agent': UA } })).text();
const urls = [...new Set(css.match(/https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2/g))];
if (!urls.length) throw new Error('Google Fonts answered without any woff2 files');

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.woff2')) rmSync(join(out, f));
const name = (u) => u.split('/').slice(-2).join('-'); // the folder and file Google gives, unique together
for (let i = 0; i < urls.length; i += 8) {
  await Promise.all(urls.slice(i, i + 8).map(async (u) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(u + ' answered ' + r.status);
    writeFileSync(join(out, name(u)), Buffer.from(await r.arrayBuffer()));
  }));
}
writeFileSync(join(out, 'fonts.css'),
  '/* Made by tools/fonts.mjs from Google Fonts (all SIL Open Font License). Each face lists the characters it covers,\n'
  + '   so a page downloads only the slices it uses. */\n'
  + css.replace(/https:\/\/fonts\.gstatic\.com\/[^)]+\.woff2/g, (u) => '/fonts/' + name(u)));
console.log(urls.length + ' font files in app/fonts/');
