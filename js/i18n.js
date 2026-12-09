// Språk: svenska, engelska eller ukrainska. Appen skrivs på svenska; på andra språk byts texterna ut när de visas.
// Ordlistan finns i js/i18n/en-*.js: den svenska texten exakt som den visas → engelska. {} är en lucka
// (ett namn, ett tal …), {n} en lucka som bara är ett tal. Saknas en text i ordlistan visas den på svenska.
// Ukrainska (js/i18n/uk-*.js) är nycklad på hash(svensk text) → ukrainska; saknas en text visas engelskan.
// Det användare själva skriver (inlägg, kommentarer, meddelanden, namn i textfält) översätts aldrig.
const KEY = 'sprak';
export const LANGS = [['sv', 'Svenska'], ['en', 'English'], ['uk', 'Українська']];

function initial() {
  try { const v = localStorage.getItem(KEY); if (LANGS.some(([k]) => k === v)) return v; } catch { /* ok */ }
  const nav = (navigator.languages || [navigator.language || 'sv']).join(',');
  if (/(^|,)uk/i.test(nav)) return 'uk';
  return /(^|,)(sv|nb|nn|no|da)/i.test(nav) || !nav ? 'sv' : 'en';
}
export const lang = initial();
export const locale = { en: 'en-GB', uk: 'uk-UA' }[lang] || 'sv-SE';
document.documentElement.lang = lang;

export function setLang(l) {
  try { localStorage.setItem(KEY, l); } catch { /* ok */ }
  location.reload();
}

let dict = null;
let pats = [];
const cache = new Map();
const esc = (s) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');

function load(parts) {
  dict = new Map();
  for (const part of parts) for (const [sv, en] of Object.entries(part)) {
    if (/\{n?\}/.test(sv)) {
      const re = new RegExp('^' + sv.split(/(\{n?\})/).map((x) => (x === '{}' ? '([\\s\\S]+?)' : x === '{n}' ? '([\\d\\s\\u00a0.,−-]+?)' : esc(x))).join('') + '$');
      pats.push({ re, en, len: sv.length, short: sv.replace(/\{n?\}/g, '').trim().length < 20 });
    } else dict.set(sv, en);
  }
  pats.sort((a, b) => b.len - a.len);   // de längsta (mest specifika) först
}

// Översätt en text. Ger null om den inte finns i ordlistan.
function tr(s) {
  if (cache.has(s)) return cache.get(s);
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
  const core = m[2];
  let v = null;
  if (core && /\p{L}/u.test(core)) {
    v = dict.get(core) ?? dict.get(core.replace(/\s+/g, ' ')) ?? null;
    if (v == null) for (const p of pats) {
      const mm = p.re.exec(core);
      if (!mm) continue;
      // Korta mönster ("Visa {}", "{} kvar") får bara fylla luckan med något kort, som ett namn eller tal –
      // som börjar med versal eller siffra (eller är ett ord i ordlistan) – annars kunde de träffa en mening som någon skrivit.
      if (p.short && mm.slice(1).some((c) => c.split(/\s+/).length > 5 || /[.!?…:;]\s/.test(c) || !(/^[\p{Lu}\d#@”"“(]/u.test(c) || dict.has(c)))) continue;
      let i = 0;
      v = p.en.replace(/\{(\d*)\}/g, (_, n) => { const c = mm[1 + (n === '' ? i++ : Number(n))]; return c == null ? '' : tr(c) ?? c; });
      break;
    }
    if (v != null) v = m[1] + v + m[3];
  }
  if (cache.size > 5000) cache.clear();
  cache.set(s, v);
  return v;
}

// För texter som inte hamnar i sidan (confirm, prompt, sidans titel …).
export const t = (s) => (dict && s != null ? tr(String(s)) ?? s : s);

// ---------- Byt texterna i sidan medan den visas ----------
const SKIP = 'script,style,textarea,code,[contenteditable],.rt,[translate="no"],.ProseMirror';
const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
const done = new WeakMap();   // text/attribut vi själva satt – så att engelskan inte översätts en gång till

function text(n) {
  const p = n.parentElement;
  if (!p || done.get(n) === n.data || p.closest(SKIP)) return;
  const v = tr(n.data);
  if (v != null && v !== n.data) { n.data = v; done.set(n, v); }
}
function attrs(el) {
  for (const a of ATTRS) {
    const cur = el.getAttribute(a);
    if (!cur) continue;
    const key = '\u0000' + a;
    if (el[key] === cur) continue;
    const v = tr(cur);
    if (v != null && v !== cur) { el[key] = v; el.setAttribute(a, v); }
  }
}
function walk(root) {
  if (root.nodeType === 3) return text(root);
  if (root.nodeType !== 1) return;
  if (root.closest(SKIP)) return;
  attrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && n.matches(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? text(n) : attrs(n);
}

function start() {
  const obs = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') text(m.target);
      else if (m.type === 'attributes') { if (!m.target.closest(SKIP)) attrs(m.target); }
      else for (const n of m.addedNodes) walk(n);
    }
  });
  obs.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  walk(document.body);
  // Rutorna från webbläsaren.
  for (const f of ['confirm', 'alert', 'prompt']) { const orig = window[f].bind(window); window[f] = (msg, ...rest) => orig(t(msg), ...rest); }
  const title = Object.getOwnPropertyDescriptor(Document.prototype, 'title');
  Object.defineProperty(document, 'title', { get: () => title.get.call(document), set: (v) => title.set.call(document, t(v)) });
}

// Kort, stabil nyckel för en svensk text (FNV-1a, base36) – samma som scripts/i18n-keys.mjs.
export function hkey(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}

if (lang !== 'sv') {
  let parts = await Promise.all([1, 2, 3, 4, 5].map((i) => import(`./i18n/en-${i}.js`).then((m) => m.default)));
  if (lang === 'uk') {
    const uk = Object.assign({}, ...await Promise.all([1, 2, 3, 4].map((i) => import(`./i18n/uk-${i}.js`).then((m) => m.default, () => ({})))));
    parts = parts.map((p) => Object.fromEntries(Object.entries(p).map(([sv, en]) => [sv, uk[hkey(sv)] ?? en])));
  }
  load(parts);
  start();
}
