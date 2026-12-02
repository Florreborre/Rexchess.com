// Listar svenska texter i koden som saknas i ordlistan (lang-en.js). Mallar med ${...} skrivs om till {1}, {2} …
// Användning: node tools/newstrings.mjs fil1 fil2 …
import fs from 'fs';
import { pathToFileURL } from 'url';
import path from 'path';
const en = (await import(pathToFileURL(path.resolve('public/js/lang-en.js')))).default;
const out = new Set();
// --loose: ta även med korta etiketter som börjar med stor bokstav (t.ex. "Forum", "Veckoligan").
const loose = process.argv.includes('--loose');
if (loose) process.argv.splice(process.argv.indexOf('--loose'), 1);
const SV = /[åäöÅÄÖ]|\b(och|att|för|med|på|ett|en|som|inte|av|till|du|din|ditt|är|har|kan|eller|från|över|under|varje|nya?|alla|spela|parti|partier|drag|vit|svart|bonden|kungen|tornet|damen|löparen|springaren)\b/i;
for (const f of process.argv.slice(2)) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)) {
    let s = m[1] ?? m[2];
    if (loose) {
      if (!s || !/[A-Za-zÅÄÖåäö]{2}/.test(s)) continue;
      if (m[2] != null) { let i = 0; s = s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${++i}}`); }
      s = s.trim();
      if (!/^[A-ZÅÄÖ‹·({]/.test(s) || /^[A-Z_0-9]+$/.test(s) || /[<>;=\\]|\.js$|^#|=>|^\/|\/\//.test(s)) continue;
      if (en[s] === undefined) out.add(s);
      continue;
    }
    if (!s || !/[A-Za-zÅÄÖåäö]{3}/.test(s) || !/[a-zåäö]/.test(s)) continue;
    if (!/\s/.test(s) && !/[åäöÅÄÖ]/.test(s)) continue; // id:n, sökvägar, enstaka engelska ord
    if (/^(SELECT|INSERT|UPDATE|DELETE|CREATE)\b/.test(s)) continue;
    if (m[2] != null) { let i = 0; s = s.replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, () => `{${++i}}`); }
    if (/[<>;=]|=>/.test(s)) continue;
    s = s.trim();
    if (!s || en[s] !== undefined || /^\{\d\}$/.test(s)) continue;
    if (!SV.test(s)) continue;
    out.add(s);
  }
}
console.log(JSON.stringify([...out], null, 1));
