// Textfältet som används överallt där man skriver (inlägg, forum, kommentarer, meddelanden).
// Texten ser ut som den blir: fet (⌘B / **), kursiv (⌘I / *) och radbrytningar.
//   @  nämn en person, grupp, aktör, ett inlägg eller en tråd
//   #  tagga (taggarna sparas som taggar på inlägget)
//   knappar: lägg till poster (+), omröstning, fil (gem)
// Det som sparas är vanlig text (se toDoc/fromDoc), så att sök, notiser och förhandsvisningar fungerar som förut.
// Själva redigeraren (Tiptap/ProseMirror) laddas först när ett textfält visas.
import { html, render, useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';
import { state, toast } from './store.js';
import { Avatar, Icon, Loading } from './ui.js';
import { t } from './i18n.js';
import { BLOCK_LINE, TITLE_MAX, parseInline, plainLabel, plainText, postType } from './util.js';

let libPromise = null;
const loadLib = () => (libPromise ||= import('./vendor/editor-lib.js'));
// Börja hämta direkt när appen är igång, så att fältet är klart när man trycker i det.
setTimeout(() => { loadLib().catch(() => { libPromise = null; }); }, 2500);

// ---------- Text ⇄ dokument ----------
const cleanOpt = (s) => String(s || '').replace(/[|{}\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
export function parseBlock(kind, arg) {
  if (kind === 'poster') return { kind, items: arg.split(',').map((x) => x.trim()).filter((x) => /^[pt]:[0-9a-f-]{36}$/.test(x)).map((x) => ({ kind: x[0] === 't' ? 'thread' : 'post', id: x.slice(2) })) };
  if (kind === 'omrostning') { const [id, ...options] = arg.split('|'); return { kind, id: (id || '').trim(), options: options.map(cleanOpt).filter(Boolean) }; }
  if (kind === 'fil') { const [url, name, size] = arg.split('|'); return { kind, url: (url || '').trim(), name: (name || 'Fil').trim(), size: Number(size) || 0 }; }
  return null;
}
function blockText(b) {
  if (b.kind === 'poster') return b.items.length ? `{{poster:${b.items.map((x) => (x.kind === 'thread' ? 't:' : 'p:') + x.id).join(',')}}}` : '';
  if (b.kind === 'omrostning') { const o = b.options.map(cleanOpt).filter(Boolean); return o.length ? `{{omrostning:${b.id}|${o.join('|')}}}` : ''; }
  if (b.kind === 'fil') return `{{fil:${b.url}|${cleanOpt(b.name).replace(/\|/g, ' ')}|${b.size || 0}}}`;
  return '';
}
const NODE_OF = { poster: 'posts', omrostning: 'poll', fil: 'file' };
function toDoc(text) {
  const content = [];
  for (const line of String(text ?? '').split('\n')) {
    const m = line.match(BLOCK_LINE);
    const b = m && parseBlock(m[1], m[2]);
    if (b) { const { kind, ...attrs } = b; content.push({ type: NODE_OF[kind], attrs }); continue; }
    const inl = parseInline(line).map((x) => {
      const marks = [x.b && { type: 'bold' }, x.i && { type: 'italic' }].filter(Boolean);
      return x.t === 'mention' ? { type: 'mention', attrs: { id: x.id, label: x.label }, marks } : x.text ? { type: 'text', text: x.text, marks } : null;
    }).filter(Boolean);
    content.push(inl.length ? { type: 'paragraph', content: inl } : { type: 'paragraph' });
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] };
}
function inlineText(nodes = []) {
  let out = '';
  const open = { b: false, i: false };
  const to = (b, i) => {
    let s = '';
    if (open.i && !i) { s += '*'; open.i = false; }
    if (open.b && !b) { s += '**'; open.b = false; }
    if (!open.b && b) { s += '**'; open.b = true; }
    if (!open.i && i) { s += '*'; open.i = true; }
    return s;
  };
  for (const n of nodes) {
    if (n.type === 'hardBreak') { out += to(false, false) + '\n'; continue; }
    const ms = (n.marks || []).map((m) => m.type);
    out += to(ms.includes('bold'), ms.includes('italic'));
    if (n.type === 'text') out += n.text.replace(/\*/g, '\\*');
    else if (n.type === 'mention') out += `@[${plainLabel(n.attrs.label) || 'Okänd'}](${n.attrs.id})`;
  }
  return out + to(false, false);
}
function fromDoc(doc) {
  const lines = (doc.content || []).map((n) => {
    if (n.type === 'paragraph') return inlineText(n.content);
    const kind = Object.keys(NODE_OF).find((k) => NODE_OF[k] === n.type);
    return kind ? blockText({ kind, ...n.attrs }) : '';
  });
  return lines.join('\n').replace(/^\s*\n/, '').replace(/\s+$/, '');
}

// ---------- Listor för @, # och / ----------
const cache = new Map();
const cached = (key, fn) => { if (!cache.has(key)) cache.set(key, fn().catch(() => [])); setTimeout(() => cache.delete(key), 30000); return cache.get(key); };
async function mentionItems(query) {
  const q = query.trim();
  if (!q) return [];
  const [us, gs, ps, ts] = await Promise.all([
    cached('u:' + q, () => api.listUsers(q)),
    cached('g:' + q, () => api.listGroups(q)),
    q.length >= 2 ? cached('p:' + q, () => api.listPosts({ q, limit: 4 })) : [],
    q.length >= 2 ? cached('t:' + q, () => api.searchForum(q).then((r) => r.threads)) : [],
  ]);
  const short = (s) => { const t = plainLabel(plainText(s)); return t.length > 44 ? t.slice(0, 42).trim() + '…' : t; };
  const isActor = (g) => g.actor || g.self_type === 'actor';
  return [
    ...us.filter((u) => u.id !== state.me?.id).slice(0, 4).map((u) => ({ id: u.id, label: u.name, avatar: u.avatar_url, section: 'Personer' })),
    ...gs.filter((g) => !isActor(g)).slice(0, 3).map((g) => ({ id: 'g:' + g.id, label: g.name, avatar: g.avatar_url, section: 'Grupper' })),
    ...gs.filter(isActor).slice(0, 3).map((g) => ({ id: 'g:' + g.id, label: g.name, avatar: g.avatar_url, section: 'Aktörer' })),
    ...ps.slice(0, 3).map((p) => ({ id: 'p:' + p.id, label: short(p.title || p.caption) || 'Inlägg', thumb: p.slides?.[0] && p.slides[0].media_type !== 'video' ? p.slides[0].thumb_url || p.slides[0].image_url : null, section: 'Inlägg' })),
    ...ts.slice(0, 3).map((t) => ({ id: 't:' + t.id, label: short(t.title) || 'Tråd', section: 'Trådar' })),
  ];
}
let tagList = null;
async function tagItems(query) {
  tagList ||= api.listCategories().catch(() => []);
  const q = query.toLowerCase();
  if (!q) return [];
  const all = [...new Set((await tagList).map((t) => t.toLowerCase()))];
  const hits = all.filter((t) => t.startsWith(q)).concat(all.filter((t) => !t.startsWith(q) && t.includes(q))).slice(0, 6);
  return q && !hits.includes(q) && /^[\p{L}\p{N}_-]+$/u.test(q) ? [q, ...hits.slice(0, 5)] : hits;
}

// En lista under (eller över) markören. Tryck för att välja; på datorn även piltangenter och Enter.
function SuggestList({ kind, props, active, setActive }) {
  const r = props.clientRect?.();
  if (!r) return null;
  const vv = window.visualViewport;
  const vh = vv ? vv.height + vv.offsetTop : innerHeight;
  const width = Math.min(300, innerWidth - 16);
  const left = Math.max(8, Math.min(r.left, innerWidth - width - 8));
  const below = vh - r.bottom > 230 || r.top < 230;
  // Listan får aldrig sticka ut ovanför det synliga (på mobilen med tangentbordet uppe är det lite plats ovanför
  // textfältet) - annars försvinner det som står överst, personerna, när listan växer med fler träffar.
  const room = Math.floor(below ? vh - r.bottom - 12 : r.top - (vv ? vv.offsetTop : 0) - 12);
  const pos = (below ? `top:${r.bottom + 6}px` : `bottom:${innerHeight - r.top + 6}px`) + `;max-height:${Math.max(110, Math.min(260, room))}px`;
  const items = props.items || [];
  if (!items.length) return kind === 'at' && props.query ? html`<div class="sg-pop" style=${`left:${left}px;${pos};width:${width}px`}><p class="sg-empty">Inga träffar</p></div>` : null;
  let lastSection = null;
  return html`<div class=${'sg-pop sg-' + kind} style=${`left:${left}px;${pos};width:${width}px`} role="listbox">
    ${items.map((it, i) => {
      const head = it.section && it.section !== lastSection ? (lastSection = it.section) : null;
      return html`${head && html`<div class="sg-head">${head}</div>`}
        <button type="button" role="option" aria-selected=${i === active} class=${'sg-item' + (i === active ? ' on' : '')}
          onPointerDown=${(e) => e.preventDefault()} onMouseEnter=${() => setActive(i)} onClick=${() => props.command(it)}>
          ${kind === 'at' && (it.thumb ? html`<img class="sg-thumb" src=${it.thumb} alt="" />` : it.section === 'Trådar' || it.section === 'Inlägg' ? null : html`<${Avatar} src=${it.avatar} name=${it.label} size=${22} />`)}
          <span>${kind === 'tag' ? '#' + it : it.label}</span></button>`;
    })}
  </div>`;
}
function popup(kind) {
  let host = null, st = null;
  const draw = () => host && render(st ? html`<${SuggestList} kind=${kind} props=${st.props} active=${st.active} setActive=${(i) => { st.active = i; draw(); }} />` : null, host);
  return () => ({
    onStart(props) { host = document.createElement('div'); document.body.appendChild(host); st = { props, active: 0 }; draw(); },
    onUpdate(props) { st = { props, active: 0 }; draw(); },
    onKeyDown({ event }) {
      const n = st?.props.items?.length || 0;
      if (event.key === 'Escape') { st = null; draw(); return true; }
      if (!n) return false;
      if (event.key === 'ArrowDown') { st.active = (st.active + 1) % n; draw(); return true; }
      if (event.key === 'ArrowUp') { st.active = (st.active - 1 + n) % n; draw(); return true; }
      if (event.key === 'Enter' || event.key === 'Tab') { st.props.command(st.props.items[st.active]); return true; }
      return false;
    },
    onExit() { if (host) { render(null, host); host.remove(); } host = null; st = null; },
  });
}

// ---------- Välj inlägg (/Lägg till poster) ----------
const KIND_LABEL = (p) => (p.is_event ? 'Kalender' : { vanlig: 'Flöde', finansiering: 'Finansiering', lokal: 'Commons', marknad: 'Torget' }[postType(p)] || 'Inlägg');
function PostPicker({ initial = [], onDone }) {
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const [chosen, setChosen] = useState(initial);
  const [list, setList] = useState(null);
  const inp = useRef();
  useEffect(() => { requestAnimationFrame(() => inp.current?.focus()); }, []);
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 220); return () => clearTimeout(t); }, [q]);
  // Bara ett sökfält: inget visas förrän man skriver något.
  useEffect(() => {
    let alive = true;
    if (!dq) { setList(null); return; }
    setList(null);
    Promise.all([
      api.listPosts({ q: dq, limit: 12 }).catch(() => []),
      api.searchForum(dq).then((r) => r.threads.slice(0, 6)).catch(() => []),
    ]).then(([ps, ts]) => alive && setList([
      ...ps.map((p) => ({ kind: 'post', id: p.id, at: p.created_at, title: plainText(p.title || p.caption) || 'Utan text', sub: `${KIND_LABEL(p)} · ${p.group?.name || p.author?.name || ''}`,
        thumb: p.slides?.[0] && p.slides[0].media_type !== 'video' ? p.slides[0].thumb_url || p.slides[0].image_url : null })),
      ...ts.map((t) => ({ kind: 'thread', id: t.id, at: t.last_activity_at || t.created_at, title: t.title, sub: t.forum?.slug === 'feedback' ? 'Feedback' : 'Diskussioner', thumb: null })),
    ].sort((a, b) => (b.at || '').localeCompare(a.at || ''))));
    return () => { alive = false; };
  }, [dq]);
  const has = (x) => chosen.some((c) => c.kind === x.kind && c.id === x.id);
  const toggle = (x) => setChosen((cs) => (has(x) ? cs.filter((c) => !(c.kind === x.kind && c.id === x.id)) : [...cs, { kind: x.kind, id: x.id }].slice(0, 12)));
  return html`<div class="modal-bg sheet-bg" onClick=${(e) => e.target === e.currentTarget && onDone(null)}>
    <div class=${'sheet picker-sheet' + (dq ? '' : ' pp-empty')} role="dialog" aria-label="Lägg till poster">
      <div class="sheet-grip" aria-hidden="true"></div>
      <div class="post-picker-head"><input ref=${inp} type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Sök bland inlägg och trådar" aria-label="Sök bland inlägg och trådar" /></div>
      <div class="post-picker-list">
        ${!dq ? null : !list ? html`<${Loading} />` : !list.length ? html`<p class="muted small pad-x">Inget matchar.</p>`
          : list.map((x) => html`<button type="button" key=${x.kind + x.id} class=${'pp-item' + (has(x) ? ' on' : '')} aria-pressed=${has(x)} onClick=${() => toggle(x)}>
            ${x.thumb ? html`<img src=${x.thumb} alt="" loading="lazy" />` : html`<span class="pp-text">${x.title.slice(0, 40)}</span>`}
            <span class="pp-main"><span class="pp-cap">${x.title.slice(0, 90)}</span><small class="muted">${x.sub}</small></span>
            <span class="pp-check" aria-hidden="true">${has(x) ? '✓' : ''}</span></button>`)}
      </div>
      <div class="picker-bar"><button type="button" class="btn" onClick=${() => onDone(null)}>Avbryt</button>
        <button type="button" class="btn primary" disabled=${!chosen.length} onClick=${() => onDone(chosen)}>Lägg till${chosen.length ? ` (${chosen.length})` : ''}</button></div>
    </div></div>`;
}
function pickPosts(initial = []) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    document.body.classList.add('locked');
    const done = (v) => { render(null, host); host.remove(); document.body.classList.remove('locked'); resolve(v); };
    render(html`<${PostPicker} initial=${initial} onDone=${done} />`, host);
  });
}

// ---------- Block i redigeraren ----------
// Inläggen, omröstningen och filen ritas med Preact inne i redigeraren.
function blockView(Comp) {
  return ({ node, editor, getPos }) => {
    const dom = document.createElement('div');
    dom.className = 'ed-block';
    dom.contentEditable = 'false';
    let cur = node;
    const setAttrs = (attrs) => { const pos = getPos(); if (typeof pos === 'number') editor.view.dispatch(editor.view.state.tr.setNodeMarkup(pos, undefined, { ...cur.attrs, ...attrs })); };
    const remove = () => { const pos = getPos(); if (typeof pos === 'number') editor.view.dispatch(editor.view.state.tr.delete(pos, pos + cur.nodeSize)); editor.commands.focus(); };
    const draw = () => render(html`<${Comp} attrs=${cur.attrs} setAttrs=${setAttrs} remove=${remove} />`, dom);
    draw();
    return { dom, update(n) { if (n.type !== cur.type) return false; cur = n; draw(); return true; }, destroy() { render(null, dom); }, stopEvent: () => true, ignoreMutation: () => true };
  };
}
const refCache = new Map();
function loadRefs(items) {
  const posts = items.filter((x) => x.kind === 'post' && !refCache.has('post' + x.id)).map((x) => x.id);
  const threads = items.filter((x) => x.kind === 'thread' && !refCache.has('thread' + x.id)).map((x) => x.id);
  const jobs = [];
  if (posts.length || threads.length) {
    const p = api.refsByIds({ posts, threads }).then((r) => {
      for (const id of posts) refCache.set('post' + id, r.posts.find((x) => x.id === id) || { missing: true, access: r.access[id] });
      for (const id of threads) refCache.set('thread' + id, r.threads.find((x) => x.id === id) || { missing: true, access: r.access[id] });
    }, () => {});
    for (const x of [...posts.map((id) => 'post' + id), ...threads.map((id) => 'thread' + id)]) refCache.set(x, p);
    jobs.push(p);
  }
  for (const x of items) { const v = refCache.get(x.kind + x.id); if (v?.then) jobs.push(v); }
  return Promise.all(jobs).then(() => items.map((x) => ({ ...x, ref: refCache.get(x.kind + x.id) })));
}
export function useRefs(items) {
  const key = items.map((x) => x.kind + x.id).join(',');
  const [list, setList] = useState(() => items.every((x) => refCache.get(x.kind + x.id) && !refCache.get(x.kind + x.id).then) ? items.map((x) => ({ ...x, ref: refCache.get(x.kind + x.id) })) : null);
  useEffect(() => { let alive = true; loadRefs(items).then((l) => alive && setList(l)); return () => { alive = false; }; }, [key]);
  return list;
}
function PostsEdit({ attrs, setAttrs, remove }) {
  const list = useRefs(attrs.items || []);
  return html`<div class="ed-posts">
    ${(list || attrs.items).map((x) => {
      const r = x.ref;
      const thumb = r && !r.missing && x.kind === 'post' ? (r.slides?.[0] && r.slides[0].media_type !== 'video' ? r.slides[0].thumb_url || r.slides[0].image_url : null) : null;
      const title = !r ? '…' : r.missing ? 'Inte tillgängligt' : x.kind === 'thread' ? r.title : plainText(r.title || r.caption) || 'Inlägg';
      return html`<span class="ed-post" key=${x.kind + x.id}>${thumb ? html`<img src=${thumb} alt="" />` : html`<span class="ed-post-text">${title.slice(0, 60)}</span>`}
        <button type="button" class="ed-x" aria-label="Ta bort" onClick=${() => { const items = attrs.items.filter((y) => !(y.kind === x.kind && y.id === x.id)); items.length ? setAttrs({ items }) : remove(); }}>×</button></span>`;
    })}
    <button type="button" class="ed-post ed-add" aria-label="Lägg till fler" onClick=${async () => { const r = await pickPosts(attrs.items); if (r) setAttrs({ items: r }); }}>+</button>
  </div>`;
}
// Alternativen skrivs i egna fält. De hålls här medan man skriver och sparas i texten direkt (utan att fältet tappar markören).
function PollEdit({ attrs, setAttrs, remove }) {
  const [opts, setOpts] = useState(() => (attrs.options?.length ? attrs.options : ['', '']));
  const box = useRef();
  const focusAt = useRef(null);
  useEffect(() => { if (focusAt.current != null) { box.current?.querySelectorAll('input')[focusAt.current]?.focus(); focusAt.current = null; } });
  const commit = (next) => { setOpts(next); setAttrs({ options: next }); };
  const set = (i, v) => commit(opts.map((o, j) => (j === i ? v.replace(/[|{}\n]/g, '') : o)));
  const add = () => { if (opts.length < 6) { focusAt.current = opts.length; commit([...opts, '']); } };
  return html`<div class="ed-poll" ref=${box}>
    ${opts.map((o, i) => html`<div class="ed-poll-opt" key=${i}><input value=${o} maxlength="80" placeholder=${`Alternativ ${i + 1}`} onInput=${(e) => set(i, e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (i === opts.length - 1) add(); else box.current?.querySelectorAll('input')[i + 1]?.focus(); } }} />
      ${opts.length > 2 && html`<button type="button" class="ed-x" aria-label="Ta bort alternativet" onClick=${() => commit(opts.filter((_, j) => j !== i))}>×</button>`}</div>`)}
    <div class="ed-poll-foot">${opts.length < 6 ? html`<button type="button" class="link-quiet" onClick=${add}>+ Alternativ</button>` : html`<span></span>`}
      <button type="button" class="link-quiet" onClick=${remove}>Ta bort omröstningen</button></div>
  </div>`;
}
function FileEdit({ attrs, remove }) {
  return html`<div class="ed-file"><${FileCard} url=${attrs.url} name=${attrs.name} size=${attrs.size} />
    <button type="button" class="ed-x" aria-label="Ta bort filen" onClick=${remove}>×</button></div>`;
}
const fmtSize = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} kB` : n ? `${n} B` : '');
export function FileCard({ url, name, size, sub = null }) {
  return html`<a class="file-card" href=${url || undefined} target="_blank" rel="noopener" download=${name} onClick=${(e) => e.stopPropagation()}>
    <span class="file-ico"><${Icon} name="file" size=${22} /></span>
    <span class="file-main"><span class="file-name">${name}</span><small class="muted">${sub || fmtSize(size)}</small></span></a>`;
}

export const FILE_MAX = 10 * 1024 * 1024;
function chooseFile() {
  return new Promise((resolve) => {
    const inp = Object.assign(document.createElement('input'), { type: 'file' });
    inp.addEventListener('change', () => resolve(inp.files[0] || null), { once: true });
    inp.click();
  });
}

// ---------- Redigeraren ----------
const COMMANDS = {
  poster: { label: 'Lägg till poster', icon: 'plus', async run(editor) {
    const items = await pickPosts();
    if (items?.length) editor.chain().focus().insertContent([{ type: 'posts', attrs: { items } }, { type: 'paragraph' }]).run();
  } },
  omrostning: { label: 'Omröstning', icon: 'poll', run(editor) {
    editor.chain().focus().insertContent([{ type: 'poll', attrs: { id: crypto.randomUUID(), options: ['', ''] } }, { type: 'paragraph' }]).run();
    requestAnimationFrame(() => editor.view.dom.closest('.ed')?.querySelector('.ed-poll input')?.focus());
  } },
  fil: { label: 'Fil', icon: 'clip', async run(editor, setBusy) {
    const file = await chooseFile();
    if (!file) return;
    if (file.size > FILE_MAX) return toast('Filen är för stor - högst 10 MB.');
    setBusy(`Laddar upp ${file.name}…`);
    try {
      const f = await api.uploadFile(file);
      editor.chain().focus().insertContent([{ type: 'file', attrs: f }, { type: 'paragraph' }]).run();
    } catch (e) { toast(e.message || 'Filen gick inte att ladda upp.'); }
    setBusy(null);
  } },
};

function makeExtensions(lib, { placeholder, commands, setBusy, titleLine }) {
  const { Node, Extension, Plugin, PluginKey, Decoration, DecorationSet, Suggestion } = lib;
  const block = (name, attrs, view) => Node.create({
    name, group: 'block', atom: true, selectable: true, draggable: false,
    addAttributes: () => Object.fromEntries(Object.entries(attrs).map(([k, d]) => [k, { default: d }])),
    parseHTML: () => [{ tag: `div[data-${name}]` }],
    renderHTML: () => ['div', { [`data-${name}`]: '' }],
    addNodeView: () => blockView(view),
  });
  // #taggar markeras medan man skriver.
  const Tags = Extension.create({
    name: 'tagMarks',
    addProseMirrorPlugins: () => [new Plugin({
      key: new PluginKey('tagMarks'),
      props: {
        decorations(st) {
          const decos = [];
          st.doc.descendants((n, pos) => {
            if (!n.isText) return;
            for (const m of n.text.matchAll(/(^|[^\p{L}\p{N}_&/#\\])(#[\p{L}\p{N}_][\p{L}\p{N}_-]{0,39})/gu)) {
              const from = pos + m.index + m[1].length;
              decos.push(Decoration.inline(from, from + m[2].length, { class: 'htag' }));
            }
          });
          return DecorationSet.create(st.doc, decos);
        },
      },
    })],
  });
  // titleLine: första raden är rubriken och ser ut som en sådan medan man skriver (som i Obsidian).
  const TitleLine = Extension.create({
    name: 'titleLine',
    addProseMirrorPlugins: () => [new Plugin({
      key: new PluginKey('titleLine'),
      props: {
        decorations(st) {
          const n = st.doc.firstChild;
          if (n?.type.name !== 'paragraph' || n.textContent.trim().length > TITLE_MAX) return null;
          return DecorationSet.create(st.doc, [Decoration.node(0, n.nodeSize, { class: 'ed-title' + (n.content.size ? '' : ' ed-title-empty'), 'data-label': t('Rubrik') })]);
        },
      },
    })],
  });
  const Hash = Extension.create({
    name: 'hashSuggest',
    addProseMirrorPlugins() {
      return [Suggestion({
        editor: this.editor, char: '#', pluginKey: new PluginKey('hash'), allowedPrefixes: [' ', '('],
        items: ({ query }) => tagItems(query),
        command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, `#${props} `).run(),
        render: popup('tag'),
      })];
    },
  });
  return [
    lib.Document, lib.Paragraph, lib.Text, lib.Bold, lib.Italic, lib.HardBreak, lib.History,
    // Inga platshållartexter i textfälten.
    lib.Mention.configure({
      HTMLAttributes: { class: 'mention' },
      renderText: ({ node }) => '@' + node.attrs.label,
      renderHTML: ({ node }) => ['span', { class: 'mention' + (/^[pt]:/.test(node.attrs.id) ? ' ref-post' : ''), 'data-id': node.attrs.id }, '@' + node.attrs.label],
      suggestion: {
        char: '@', allowedPrefixes: [' ', '('],
        items: ({ query }) => mentionItems(query),
        command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, [{ type: 'mention', attrs: { id: props.id, label: props.label } }, { type: 'text', text: ' ' }]).run(),
        render: popup('at'),
      },
    }),
    Tags, Hash, ...(titleLine ? [TitleLine] : []),
    block('posts', { items: [] }, PostsEdit),
    block('poll', { id: '', options: [] }, PollEdit),
    block('file', { url: '', name: '', size: 0 }, FileEdit),
  ];
}

// Samma egenskaper som ett vanligt textfält: value, onChange, placeholder, rows, autofocus, aria-label.
// as="input": en rad (som kommentarer). autoGrow: växer med texten (meddelanden).
// onKeyDown: får Enter (utan Shift) på dator - t.ex. för att skicka ett meddelande.
// commands: knapparna i verktygsraden (poster, omrostning, fil).
export function Editor({ value, onChange, placeholder = '', as = 'textarea', rows = 3, autoGrow = false, autofocus = false, onKeyDown = null,
  commands = ['poster'], toolbar = false, titleLine = false, class: cls = '', className = '', ...rest }) {
  const host = useRef();
  const ed = useRef(null);
  const last = useRef(value ?? '');
  const cb = useRef({}); cb.current = { onChange, onKeyDown };
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(null);
  const [focus, setFocus] = useState(false);
  const [, tick] = useState(0);
  const single = as === 'input';
  useEffect(() => {
    let alive = true;
    loadLib().then((lib) => {
      if (!alive || !host.current) return;
      const fine = matchMedia('(pointer: fine)').matches;
      const editor = new lib.Editor({
        element: host.current,
        extensions: makeExtensions(lib, { placeholder, commands, setBusy, titleLine }),
        content: toDoc(value),
        autofocus: autofocus ? 'end' : false,
        editorProps: {
          attributes: { class: 'ed-content', role: 'textbox', 'aria-multiline': 'true', 'aria-label': t(rest['aria-label'] || placeholder || 'Text') },
          handleKeyDown(view, e) {
            // Enter skickar (dator) när fältet har en sådan funktion; Shift+Enter blir en ny rad.
            if (e.key === 'Enter' && !e.shiftKey && fine && (cb.current.onKeyDown || single)) {
              if (cb.current.onKeyDown) cb.current.onKeyDown(e); else host.current?.closest('form')?.requestSubmit();
              return true;
            }
            return false;
          },
          handleDOMEvents: {
            // Telefonens egen meny för markerad text (fet/kursiv).
            beforeinput(view, e) {
              if (e.inputType === 'formatBold') { e.preventDefault(); ed.current?.chain().focus().toggleBold().run(); return true; }
              if (e.inputType === 'formatItalic') { e.preventDefault(); ed.current?.chain().focus().toggleItalic().run(); return true; }
              return false;
            },
          },
        },
        onUpdate({ editor: e }) { const t = fromDoc(e.getJSON()); last.current = t; cb.current.onChange?.(t); if (toolbar) tick((n) => n + 1); },
        onSelectionUpdate() { if (toolbar) tick((n) => n + 1); },
        onFocus() { setFocus(true); },
        onBlur() { setTimeout(() => setFocus(false), 150); },
      });
      ed.current = editor;
      setReady(true);
    }, () => toast('Textfältet gick inte att ladda. Kolla uppkopplingen.'));
    return () => { alive = false; ed.current?.destroy(); ed.current = null; };
  }, []);
  // Ändras texten utifrån (t.ex. töms efter att man skickat) ritas fältet om.
  useEffect(() => {
    const e = ed.current;
    if (!e || (value ?? '') === last.current) return;
    last.current = value ?? '';
    e.commands.setContent(toDoc(value), false);
  }, [value, ready]);
  const run = (fn) => (ev) => { ev.preventDefault(); fn(ed.current?.chain().focus()); };
  const type = (ch) => run((c) => c.insertContent((/\s$|^$/.test(ed.current.state.doc.textBetween(Math.max(0, ed.current.state.selection.from - 1), ed.current.state.selection.from)) ? '' : ' ') + ch).run());
  return html`<div class=${['ed', single ? 'ed-single' : 'ed-multi', autoGrow && 'ed-grow', focus && 'ed-focus', cls, className].filter(Boolean).join(' ')}
    style=${single || autoGrow ? '' : `--rows:${rows}`}>
    <div ref=${host} class="ed-host" onClick=${() => ed.current && !ed.current.isFocused && ed.current.commands.focus('end')}></div>
    ${!ready && html`<div class="ed-content ed-loading">${plainText(value) || ''}</div>`}
    ${toolbar && focus && html`<div class="ed-bar" onPointerDown=${(e) => e.preventDefault()}>
      <button type="button" aria-label="Nämn någon" onClick=${type('@')}>@</button>
      <button type="button" aria-label="Tagga" onClick=${type('#')}>#</button>
      ${commands.map((k) => html`<button type="button" key=${k} aria-label=${COMMANDS[k].label} title=${COMMANDS[k].label}
        onClick=${(ev) => { ev.preventDefault(); ed.current && COMMANDS[k].run(ed.current, setBusy); }}><${Icon} name=${COMMANDS[k].icon} size=${17} /></button>`)}
    </div>`}
    ${busy && html`<p class="ed-busy muted small">${busy}</p>`}
  </div>`;
}
