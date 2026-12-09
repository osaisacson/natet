// Visar vilka texter som saknar ukrainsk översättning: en rad per text, "nyckel|engelska".
// Nyckeln är hash(svensk text), samma som hkey() i js/i18n.js. Lägg översättningen i js/i18n/uk-N.js
// (N = samma nummer som en-filen texten står i) som  nyckel: 'ukrainska'.
//   node scripts/i18n-keys.mjs        – alla filer
//   node scripts/i18n-keys.mjs 2      – bara en-2.js
import { existsSync } from 'node:fs';

function hkey(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

const dir = new URL('../js/i18n/', import.meta.url);
const only = process.argv[2] ? [Number(process.argv[2])] : [1, 2, 3, 4];
const seen = new Map();
let missing = 0;
const uk = {};   // alla uk-filer tillsammans (appen slår ihop dem)
for (const n of [1, 2, 3, 4]) { const f = new URL(`uk-${n}.js`, dir); if (existsSync(f)) Object.assign(uk, (await import(f)).default); }
for (const n of only) {
  const en = (await import(new URL(`en-${n}.js`, dir))).default;
  for (const [sv, e] of Object.entries(en)) {
    const k = hkey(sv);
    if (seen.has(k) && seen.get(k) !== sv) console.error(`KROCK: ${k} för "${sv}" och "${seen.get(k)}"`);
    seen.set(k, sv);
    if (!(k in uk)) { console.log(`${k}|${e.replace(/\n/g, '\\n')}`); missing++; }
  }
}
console.error(`${missing} texter saknar ukrainska`);
