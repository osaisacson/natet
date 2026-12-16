// Kollar att varje rad i js/changelog.js har en riktig tid (ÅÅÅÅ-MM-DD[T ]TT:MM), inte i framtiden, och ett unikt versionsnummer.
import { readFileSync } from 'node:fs';
const rows = [...readFileSync(new URL('../js/changelog.js', import.meta.url), 'utf8').matchAll(/^ {2}\['([^']*)'.*?(?:, '(1\.\d+)')?\],?$/gm)];
const bad = [], seen = new Set();
for (const [, at, v] of rows) {
  const d = new Date(at.replace(' ', 'T') + '+01:00');
  if (!/^\d{4}-\d\d-\d\d[T ]\d\d:\d\d$/.test(at) || Number.isNaN(+d)) bad.push(`fel tid: ${at} (${v})`);
  else if (d > new Date()) bad.push(`i framtiden: ${at} (${v})`);
  if (v && seen.has(v)) bad.push(`dubbelt nummer: ${v}`); seen.add(v);
}
console.log(bad.length ? bad.join('\n') : `${rows.length} rader, alla har riktig tid`);
process.exit(bad.length ? 1 : 0);
