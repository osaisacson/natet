// Visar text som skrivits i appen: radbrytningar, fet och kursiv, @omnämnanden, #taggar, länkar
// och block (inlagda poster, omröstningar och filer). Samma format som editorn sparar (se js/editor.js).
import { html, useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';
import { toast } from './store.js';
import { Avatar, Icon } from './ui.js';
import { BLOCK_LINE, mentionHref, parseInline, plainText, postType, stanceBadge } from './util.js';
import { parseBlock, useRefs, FileCard } from './editor.js';
import { needAccount } from './visitor.js';
import { t, lang } from './i18n.js';
import { guessLang, translateHere, googleTranslateUrl, canAutoTranslate, savedTranslation, saveTranslation } from './translate.js';
// Allt i .rt är användarens egen text och översätts inte i sidan - appens egna ord här går därför genom t().

const URL_RE = /(#\/post\/[0-9a-f-]{36}|https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"”*]|www\.[^\s<]+[^\s<.,;:!?)\]'"”*])/g;
const TAG_SPLIT = /(^|[^\p{L}\p{N}_&/#\\])(#[\p{L}\p{N}_][\p{L}\p{N}_-]{0,39})/gu;
const stop = (e) => e.stopPropagation();

function tags(text, key, tab = 'poster') {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(TAG_SPLIT)) {
    const at = m.index + m[1].length;
    if (at > last) out.push(text.slice(last, at));
    const t = m[2].slice(1).replace(/-+$/, '');
    out.push(html`<a class="htag" key=${key + ':' + at} href=${'#/sok?flik=' + tab + '&tagg=' + encodeURIComponent(t.toLowerCase())} onClick=${stop}>#${t}</a>`);
    last = at + 1 + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}
function links(text, key, tab) {
  return text.split(URL_RE).flatMap((part, i) => {
    if (i % 2 === 0) return part ? tags(part, key + ':' + i, tab) : [];
    if (part.startsWith('#/post/')) return html`<a class="msg-link" key=${key + i} href=${part}>${t('Visa inlägget')}</a>`;
    const url = part.startsWith('www.') ? 'https://' + part : part;
    const shown = part.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
    return html`<a class="auto-link" key=${key + i} href=${url} title=${url} target="_blank" rel="noopener noreferrer" onClick=${stop}>${shown.length > 40 ? shown.slice(0, 38) + '…' : shown}</a>`;
  });
}

// Ett omnämnande av ett inlägg eller en tråd: visas bara med namn om man själv får se det.
// Annars ett öga - så att inget läcker från det som bara en grupp ser.
function RefMention({ label, id }) {
  const kind = id[0] === 't' ? 'thread' : 'post';
  const list = useRefs([{ kind, id: id.slice(2) }]);
  const r = list?.[0]?.ref;
  if (!r) return html`<span class="mention ref-post pending">@…</span>`;
  if (r.missing) return html`<span class="mention ref-hidden" title=${r.access === 'restricted' ? t('Bara för medlemmar i en grupp') : t('Finns inte längre')}>
    <${Icon} name="eye" size=${14} />${r.access === 'restricted' ? t('Bara för en grupp') : t('Borttaget')}</span>`;
  return html`<a class="mention ref-post" href=${mentionHref(id)} onClick=${stop}>@${label}</a>`;
}
function inline(line, key, tab) {
  return parseInline(line).map((x, i) => {
    const k = key + '.' + i;
    let node = x.t === 'mention'
      ? (/^[pt]:/.test(x.id) ? html`<${RefMention} key=${k} label=${x.label} id=${x.id} />` : html`<a key=${k} class="mention" href=${mentionHref(x.id)} onClick=${stop}>@${x.label}</a>`)
      : links(x.text, k, tab);
    if (x.i) node = html`<em key=${k + 'i'}>${node}</em>`;
    if (x.b) node = html`<strong key=${k + 'b'}>${node}</strong>`;
    return node;
  });
}

export function RichText({ text, className = '', tagTab = 'poster', noTranslate = false }) {
  // Skrivet på ett annat språk än appens? Då översätts det automatiskt när det syns (se translate.js),
  // och sist står "Visa original". Går det inte automatiskt står där i stället en liten "Översätt".
  const from = noTranslate || !text ? null : guessLang(plainText(text));
  const foreign = !!from && from !== lang;
  const [tr, setTr] = useState(() => (foreign ? savedTranslation(text) : null));   // översatt text (null = originalet)
  const [busy, setBusy] = useState(false);
  const [viaGoogle, setViaGoogle] = useState(false);   // webbläsaren kan inte översätta: länk till Google Översätt
  const [orig, setOrig] = useState(false);             // man har valt Visa original - översätt inte igen
  const ref = useRef(null);
  useEffect(() => { setTr(foreign ? savedTranslation(text) : null); setViaGoogle(false); setOrig(false); }, [text]);
  async function run() {
    if (busy) return;
    setBusy(true);
    // Bara textraderna översätts - inlagda poster, omröstningar och filer ({{…}}) lämnas som de är.
    const out = []; let chunk = [];
    const flush = async () => { if (!chunk.length) return; const r = await translateHere(chunk.join('\n'), from); if (r == null) throw new Error('no'); out.push(r); chunk = []; };
    try {
      for (const l of String(text).split('\n')) { if (BLOCK_LINE.test(l)) { await flush(); out.push(l); } else chunk.push(l); }
      await flush();
      const r = out.join('\n'); saveTranslation(text, r); setTr(r);
    } catch { setViaGoogle(true); } finally { setBusy(false); }
  }
  // Automatiskt: först när texten är nära skärmen, och bara om översättaren redan finns på enheten.
  useEffect(() => {
    if (!foreign || tr || orig || !ref.current || !globalThis.IntersectionObserver) return;
    const io = new IntersectionObserver(async ([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      if (await canAutoTranslate(from)) run();
    }, { rootMargin: '300px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [text, foreign, orig]);
  if (!text) return null;
  function translate(e) {
    e.preventDefault(); e.stopPropagation();
    if (tr && !orig) return setOrig(true);
    setOrig(false);
    if (!tr) run();
  }
  const shown = tr && !orig;
  const lines = String(shown ? tr : text).split('\n');
  const parts = [];
  let buf = [];
  const flush = () => { if (buf.length) parts.push({ t: 'text', lines: buf }); buf = []; };
  // En rad med bara taggar (t.ex. sist i texten) får ingen tom rad ovanför - den visas som en tät taggrad.
  const TAGS_ONLY = /^\s*(#[\p{L}\p{N}_][\p{L}\p{N}_-]*[\s,]*)+$/u;
  for (let i = 0; i < lines.length; i++) if (TAGS_ONLY.test(lines[i])) while (i > 0 && !lines[i - 1].trim()) { lines.splice(i - 1, 1); i--; }
  for (const line of lines) {
    const m = line.match(BLOCK_LINE);
    const b = m && parseBlock(m[1], m[2]);
    if (b) { flush(); parts.push({ t: 'block', b }); } else if (TAGS_ONLY.test(line) && buf.some((l) => l.trim())) { flush(); parts.push({ t: 'tags', line }); } else buf.push(line);
  }
  flush();
  return html`<span class=${'rt ' + className} ref=${ref}>${parts.map((p, i) => {
    if (p.t === 'block') return html`<${Block} key=${'b' + i} b=${p.b} />`;
    if (p.t === 'tags') return html`<span class="rt-tags" key=${'t' + i}>${inline(p.line.trim(), 't' + i, tagTab)}</span>`;
    // Tomma rader närmast ett block tas bort (blocket har redan luft runt sig).
    let ls = p.lines;
    if (i > 0) while (ls.length && !ls[0].trim()) ls = ls.slice(1);
    if (i < parts.length - 1) while (ls.length && !ls[ls.length - 1].trim()) ls = ls.slice(0, -1);
    if (!ls.length) return null;
    return ls.map((l, j) => html`${j > 0 ? '\n' : ''}${inline(l, i + ':' + j, tagTab)}`);
  })}${foreign && (viaGoogle
    ? html`<a class="rt-translate" href=${googleTranslateUrl(plainText(text))} target="_blank" rel="noopener noreferrer" onClick=${(e) => e.stopPropagation()}>${t('Översätt med Google')} ↗</a>`
    : html`<button type="button" class="rt-translate" onClick=${translate}>${shown ? t('Översatt · Visa original') : busy ? t('Översätter…') : t('Översätt')}</button>`)}</span>`;
}
// Samma som förut (linkify) - nu med all formatering.
export const linkify = (text) => (text ? html`<${RichText} text=${text} />` : text);

function Block({ b }) {
  if (b.kind === 'poster') return html`<${PostsEmbed} items=${b.items} />`;
  if (b.kind === 'omrostning') return html`<${Poll} id=${b.id} options=${b.options} />`;
  if (b.kind === 'fil') return html`<span class="rt-block"><${FileCard} url=${b.url} name=${b.name} size=${b.size} /></span>`;
  return null;
}

// ---------- Inlagda poster: ett kort (1), två bredvid varandra (2) eller en karusell (3 eller fler) ----------
function Tile({ x, big = false }) {
  const r = x.ref;
  if (!r) return html`<span class="emb-tile skeleton"></span>`;
  if (r.missing) return html`<span class="emb-tile emb-hidden"><${Icon} name="eye" size=${20} /><small>${r.access === 'restricted' ? t('Bara för en grupp') : t('Finns inte längre')}</small></span>`;
  if (x.kind === 'thread') return html`<a class="emb-tile emb-thread" href=${'#/n/' + (r.forum?.slug || 'feedback') + '/' + r.id} onClick=${stop}>
    <small class="muted">${t(r.forum?.slug === 'feedback' ? 'Feedback' : 'Diskussioner')}</small><span class="emb-title">${r.title}</span></a>`;
  const img = r.slides?.[0] && r.slides[0].media_type !== 'video' ? r.slides[0].thumb_url || r.slides[0].image_url : null;
  const who = r.as_group && r.group && (r.group.speaks_verified_at || r.group.locked) ? r.group : r.author;
  const text = plainText(r.title || r.caption);
  const badge = r.is_event ? t('Event') : postType(r) !== 'vanlig' ? t(stanceBadge(r)) : null;
  return html`<a class=${'emb-tile' + (img ? ' has-img' : ' emb-text') + (big ? ' big' : '')} href=${'#/post/' + r.id} onClick=${stop}>
    ${img ? html`<img src=${img} alt="" loading="lazy" decoding="async" />` : html`<span class="emb-title">${text.slice(0, 160)}</span>`}
    ${badge && html`<span class="emb-badge">${badge}</span>`}
    <span class="emb-foot"><${Avatar} src=${who?.avatar_url} name=${who?.name} size=${18} /><span>${who?.name || ''}</span></span>
    ${img && big && text && html`<span class="emb-cap">${text.slice(0, 120)}</span>`}
  </a>`;
}
function PostsEmbed({ items }) {
  const list = useRefs(items) || items;
  const n = list.length;
  if (!n) return null;
  return html`<span class=${'rt-block emb ' + (n === 1 ? 'emb-one' : n === 2 ? 'emb-two' : 'emb-many')} onClick=${stop}>
    ${list.map((x) => html`<${Tile} key=${x.kind + x.id} x=${x} big=${n === 1} />`)}</span>`;
}

// ---------- Omröstning: tryck på ett alternativ; resultatet syns när man röstat ----------
const pollCache = new Map();
const pollWait = new Map();
let pollTimer = null;
function loadPoll(id) {
  if (pollCache.has(id)) return Promise.resolve(pollCache.get(id));
  if (!pollWait.has(id)) {
    let res; const p = new Promise((r) => { res = r; }); p.res = res;
    pollWait.set(id, p);
    clearTimeout(pollTimer);
    pollTimer = setTimeout(async () => {
      const batch = [...pollWait.entries()];
      pollWait.clear();
      let rows = [];
      try { rows = await api.pollResults(batch.map(([k]) => k)); } catch { /* visas utan siffror */ }
      for (const [k, w] of batch) { const v = shape(rows.filter((r) => r.poll_id === k)); pollCache.set(k, v); w.res(v); }
    }, 30);
  }
  return pollWait.get(id);
}
const shape = (rows) => ({ counts: Object.fromEntries(rows.filter((r) => r.option != null).map((r) => [r.option, Number(r.n)])), mine: rows.find((r) => r.mine)?.option ?? null });
function Poll({ id, options }) {
  const [st, setSt] = useState(() => pollCache.get(id) || null);
  useEffect(() => { let alive = true; loadPoll(id).then((v) => alive && setSt(v)); return () => { alive = false; }; }, [id]);
  const counts = st?.counts || {};
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const voted = st?.mine != null;
  async function vote(i) {
    if (needAccount('rösta')) return;
    const before = st;
    const mine = st?.mine === i ? null : i;
    const c = { ...counts };
    if (st?.mine != null) c[st.mine] = (c[st.mine] || 1) - 1;
    if (mine != null) c[mine] = (c[mine] || 0) + 1;
    const next = { counts: c, mine };
    setSt(next); pollCache.set(id, next);
    try { await api.votePoll(id, mine); } catch (e) { setSt(before); pollCache.set(id, before); toast(e.message); }
  }
  return html`<span class="rt-block poll" onClick=${stop}>
    ${options.map((o, i) => {
      const n = counts[i] || 0, pct = total ? Math.round((n / total) * 100) : 0;
      return html`<button type="button" key=${i} class=${'poll-opt' + (voted ? ' shown' : '') + (st?.mine === i ? ' mine' : '')} onClick=${() => vote(i)}
        aria-pressed=${st?.mine === i}>
        ${voted && html`<span class="poll-bar" style=${`width:${pct}%`}></span>`}
        <span class="poll-label">${o}</span>${voted && html`<span class="poll-pct">${pct}%</span>`}</button>`;
    })}
    <small class="poll-total muted">${total} ${total === 1 ? t('röst') : t('röster')}</small>
  </span>`;
}
