// Forum: ett litet Reddit. Samtal heter n/namn och har trådar med röster och kommentarer.
// n/feedback (förslag och problem med appen) är fäst överst. Inlägg läggs in i texten med /Lägg till poster eller @.
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, toast } from '../store.js';
import { Icon, Avatar, Header, Loading, ErrorBox, linkify, ReportForm, MentionField, OnlyFor } from '../ui.js';
import { timeAgo, plainText, forumSlug, postVisibleAt } from '../util.js';
import { useAudience, AudienceFields, AudienceSteps, StepSection } from '../audience.js';
import { Votes, Reply, Comment } from './help.js';
import { needAccount } from '../visitor.js';
import { tabSeen, markTab, postSeen, markPost } from '../seen.js';

// Vad som är nytt i forumet (sparas i webbläsaren, som flikarna i flödet):
// - ett samtal med aktivitet sen man senast öppnade det får en grön prick
// - i samtalet: nya trådar och trådar med nya svar får en grön prick och "Ny" / "2 nya"
// - i tråden: nya svar från andra har grön bakgrund
const forumKey = (slug) => 'n:' + slug, threadKey = (id) => 't:' + id;
// Senast man tittade på forumfliken när sidan laddades - så prickarna inte försvinner bara för att man öppnat fliken.
const forumTabAt = tabSeen('forum'); const forumTabSeen = () => forumTabAt;
const isAfter = (at, ref) => !!at && !!ref && new Date(at) > new Date(ref);
// Hur en tråd står sig mot när man såg den/samtalet senast: null, 'ny' eller antal nya svar (true = okänt antal).
function threadNews(t, ref, meId) {
  const seen = postSeen(threadKey(t.id));
  if (seen) return (t.comment_count || 0) > seen.n ? (t.comment_count - seen.n) : null;
  if (t.author_id !== meId && isAfter(t.created_at, ref)) return 'ny';
  return isAfter(t.last_activity_at, ref) ? true : null;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
// Förslag i n/feedback: Redaktionen sätter ett märke på dem. Grundprinciperna (kind = 'princip') har inga märken eller röster.
const STATUS = [['diskussion', 'Behöver mer diskussion'], ['planerad', 'Planerad'], ['klar', 'Klar'], ['stangd', 'Stängd']];
const STATUS_LABEL = { planerad: 'Planerad', diskussion: 'Behöver mer diskussion', klar: '✓ Klar', stangd: 'Stängd' };
const StatusChip = ({ status }) => status ? html`<span class=${'fb-status ' + status}>${STATUS_LABEL[status]}</span>` : null;
const isPrinciple = (t) => t.kind === 'princip';
const byVotes = (a, b) => b.score - a.score || b.created_at.localeCompare(a.created_at);
const byActivity = (a, b) => (b.last_activity_at || b.created_at).localeCompare(a.last_activity_at || a.created_at);
// Ett samtal utan grupp och plats gäller överallt; annars samma regel som för inlägg (platsväljaren överst).
// Fästa samtal (n/feedback) syns alltid.
export const forumHere = (f, place) => f.pinned || (!f.group && !f.country && !f.city) || postVisibleAt(f, place || { level: 'world' });
const threadHref = (t) => `#/n/${t.forum?.slug || 'feedback'}/${t.id}`;

// ---------- Fliken Forum i flödet: sök överst, n/feedback fäst, sedan alla samtal efter senaste aktivitet ----------
export function ForumHome({ place = null, sort = 'new', q: outer = null }) {
  const s = useStore();
  const list = useAsync(() => api.listForums(), [], { key: 'forums', keep: 60000 });
  const [own, setQ] = useState(() => { try { return sessionStorage.getItem('forum-q') || ''; } catch { return ''; } });
  const q = outer ?? own;   // UX-test: sökfältet överst i flödet
  const [hits, setHits] = useState(null);
  useEffect(() => {
    try { sessionStorage.setItem('forum-q', q); } catch {}
    if (!q.trim()) { setHits(null); return; }
    let alive = true;
    const t = setTimeout(() => api.searchForum(q).then((r) => alive && setHits(r), () => {}), 250);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);
  // Samtalen följer hemskärmens algoritm (utgångsläge och sortering); fästa samtal ligger alltid först.
  const all = (list.data || []).filter((f) => f.slug !== 'feedback' && forumHere(f, place || { level: 'world' }))   // n/feedback har en egen flik
    .sort((a, b) => (b.pinned - a.pinned) || (sort === 'comments' ? (b.thread_count || 0) - (a.thread_count || 0) : 0) || (b.last_activity_at || '').localeCompare(a.last_activity_at || ''));
  return html`<div class="forum-home">
    <div class="forum-top">
      ${outer == null && html`<label class="forum-search">
        <${Icon} name="search" size=${18} />
        <input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Sök samtal och trådar" aria-label="Sök i forumet" />
        ${q && html`<button type="button" class="link subtle" aria-label="Rensa" onClick=${() => setQ('')}>✕</button>`}
      </label>`}
    </div>
    ${q.trim() ? (!hits ? html`<${Loading} />` : html`
      ${hits.forums.length > 0 && html`<div class="label pad-x">Samtal</div><div class="forum-list">${hits.forums.map((f) => html`<${ForumRow} key=${f.id} f=${f} />`)}</div>`}
      ${hits.threads.length > 0 && html`<div class="label pad-x">Trådar</div><div class="forum-list">${hits.threads.map((t) => html`<${ThreadRow} key=${t.id} t=${t} showForum />`)}</div>`}
      ${!hits.forums.length && !hits.threads.length && html`<p class="empty">Inget samtal eller tråd matchar ”${q.trim()}”.
        <br /><a href=${'#/n-nytt?namn=' + encodeURIComponent(forumSlug(q))}>Starta n/${forumSlug(q) || 'ett-samtal'} ›</a></p>`}`)
    : list.loading && !list.data ? html`<${Loading} />` : list.error ? html`<${ErrorBox} error=${list.error} />`
    : html`<div class="forum-list">${all.map((f) => html`<${ForumRow} key=${f.id} f=${f} />`)}</div>`}
  </div>`;
}

// Sökträffar i forumet (används också på söksidan).
export function ForumResults({ data }) {
  return html`${data.forums.length > 0 && html`<div class="label pad-x">Samtal</div><div class="forum-list">${data.forums.map((f) => html`<${ForumRow} key=${f.id} f=${f} />`)}</div>`}
    ${data.threads.length > 0 && html`<div class="label pad-x">Trådar</div><div class="forum-list">${data.threads.map((t) => html`<${ThreadRow} key=${t.id} t=${t} showForum />`)}</div>`}`;
}

function ForumRow({ f }) {
  const s = useStore();
  const fresh = isAfter(f.last_activity_at, tabSeen(forumKey(f.slug)) || forumTabSeen() || s.lastVisit);
  return html`<a class=${'forum-row' + (f.pinned ? ' pinned' : '') + (fresh ? ' fresh' : '')} href=${'#/n/' + f.slug}>
    <span class="forum-main">
      <strong>${fresh && html`<span class="new-dot" aria-label="Nytt"></span>`}n/${f.slug}${f.pinned && html` <span class="pin-tag">Fäst</span>`}</strong>
      <small class="muted">${f.group ? html`om <b>${f.group.name}</b> · ` : ''}${f.city ? f.city + ' · ' : ''}${f.thread_count != null ? plural(f.thread_count, 'tråd', 'trådar') + ' · ' : ''}aktiv ${timeAgo(f.last_activity_at || f.created_at)}
        ${f.visible_to?.length ? html` <${OnlyFor} short />` : ''}</small>
    </span>
    <span class="fb-go" aria-hidden="true">›</span>
  </a>`;
}

function ThreadRow({ t, showForum = false, onChange, news = null }) {
  return html`<a class=${'fb-card' + (news ? ' fresh' : '')} href=${threadHref(t)}>
    <span class="fb-meta">${showForum && html`<b>n/${t.forum?.slug}</b> · `}<${Sender} t=${t} size=${20} link=${false} /> · ${timeAgo(t.last_activity_at || t.created_at)} <${StatusChip} status=${t.status} />
      ${t.visible_to?.length ? html`<${OnlyFor} short />` : ''}</span>
    <strong class="fb-title">${news && html`<span class="new-dot" aria-hidden="true"></span>`}${t.title}</strong>
    ${t.body && html`<span class="fb-excerpt">${plainText(t.body)}</span>`}
    <span class="fb-bar">${!isPrinciple(t) && html`<${Votes} f=${t} onChange=${onChange} />`}
      <span class="pill"><${Icon} name="chat" size=${16} /> ${t.comment_count}</span>${news && html`<span class="new-c">${news === 'ny' ? 'Ny' : news === true ? 'Nya svar' : news + (news === 1 ? ' nytt svar' : ' nya svar')}</span>`}</span>
  </a>`;
}

// Vem tråden är från: personen, eller gruppen (publicerad som gruppen av en admin).
function Sender({ t, size = 24, link = true }) {
  const g = t.as_group && t.group && (t.group.speaks_verified_at || t.group.locked) && t.group;
  const who = g ? { id: g.id, name: g.name, avatar_url: g.avatar_url, href: '#/grupp/' + g.id } : { ...(t.author || { name: 'Borttagen' }), href: '#/profil/' + t.author?.id };
  return html`<${Avatar} src=${who.avatar_url} name=${who.name || '?'} size=${size} /> ${link ? html`<a href=${who.href}>${who.name}</a>` : who.name}${g && t.author ? html` <span class="muted">via ${t.author.name}</span>` : ''}`;
}

// ---------- Starta ett samtal ----------
export function NewForum({ name, embedded = false }) {
  const [slug, setSlug] = useState(forumSlug(name || ''));
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  // Samtalets grupp, plats och räckvidd - samma val som för inlägg. Trådarna i samtalet följer det.
  const a = useAudience({ noun: 'samtalet' });
  async function submit(e) {
    e.preventDefault(); setErr('');
    const bad = a.validate();
    if (bad) return setErr(bad);
    setBusy(true);
    const s = await attempt(() => api.createForum({ slug, description: desc, audience: a.payload() }), `n/${forumSlug(slug)} är startat`);
    setBusy(false);
    if (s) go('/n/' + s);
  }
  return html`<div class=${embedded ? '' : 'page'}>
    ${!embedded && html`<${Header} title="Starta ett samtal" back />`}
    <form class="form forum-new" onSubmit=${submit}>
      <div class="settings-block-c aud-block"><${AudienceSteps} a=${a} allowAsGroup=${false} only="rel" />
      <div class="aud-steps more-steps">
        <${StepSection} n=${2} label="Namn" state=${a.step < 1 ? 'later' : 'open'}>
          <span class="slug-field"><span class="muted">n/</span><input required autofocus aria-label="Namn" value=${slug} maxlength="40" onInput=${(e) => setSlug(forumSlug(e.target.value) + (/[\s-]$/.test(e.target.value) ? '-' : ''))} placeholder="t.ex. solceller" /></span>
        <//>
        <${StepSection} n=${3} label=${html`Vad handlar det om? <small class="muted">(valfritt)</small>`} state=${a.step < 1 ? 'later' : 'open'}>
          <${MentionField} rows="3" maxlength="500" value=${desc} onChange=${setDesc} aria-label="Beskrivning" />
        <//>
        <${AudienceSteps} a=${a} allowAsGroup=${false} only="vis" visN=${4} />
      </div></div>
      ${a.step === 2 && html`
      ${err && html`<p class="error">${err}</p>`}
      <p class="muted small">Den som ser samtalet kan skriva trådar, rösta och kommentera. Namnet går inte att ändra efteråt.</p>
      <button class="btn primary" disabled=${busy || forumSlug(slug).length < 2}>${busy ? 'Startar…' : 'Starta n/' + (forumSlug(slug) || '…')}</button>`}
    </form>
  </div>`;
}

// ---------- Ett samtal: trådar ----------
export function ForumView({ slug, startNew }) {
  const s = useStore();
  const forum = useAsync(() => api.getForum(slug), [slug], { key: 'forum:' + forumSlug(slug) });
  const f = forum.data;
  const [ref] = useState(() => tabSeen(forumKey(forumSlug(slug))) || forumTabSeen() || s.lastVisit);
  useEffect(() => { const k = forumKey(forumSlug(slug)); markTab(k); return () => markTab(k); }, [slug]);
  const threads = useAsync(() => api.listFeedback(null, slug), [slug], { key: 'threads:' + forumSlug(slug) });
  const [sort, setSort] = useState('nytt');
  const [editing, setEditing] = useState(false);
  const [desc, setDesc] = useState('');
  const [newSlug, setNewSlug] = useState('');   // samtalets namn (n/namn) - går att byta, utom för fasta samtal som n/feedback
  const [editErr, setEditErr] = useState('');
  const a = useAudience({ editing: true, noun: 'samtalet' });
  const all = threads.data || [];
  const items = [...all].sort(sort === 'topp' ? byVotes : byActivity);
  const canEdit = f && (f.created_by === s.me.id || s.me.is_editor);
  async function saveDesc(e) {
    e.preventDefault(); setEditErr('');
    const bad = f.pinned ? null : a.validate();
    if (bad) return setEditErr(bad);
    const renamed = !f.pinned && forumSlug(newSlug) !== f.slug ? forumSlug(newSlug) : null;
    if (await attempt(() => api.updateForum(f.id, { description: desc, audience: f.pinned ? null : a.payload(), slug: renamed }), 'Sparat')) {
      setEditing(false);
      if (renamed) location.replace('#/n/' + renamed); else forum.reload();
    }
  }
  return html`<div class="page feedback forum">
    <${Header} title=${'n/' + forumSlug(slug)} back />
    ${forum.loading && !f ? html`<${Loading} />` : forum.error ? html`<${ErrorBox} error=${forum.error} />` : html`
      ${editing ? html`<form class="fb-compose" onSubmit=${saveDesc}>
          ${!f.pinned && html`<label class="forum-name"><span class="muted">n/</span><input required maxlength="40" value=${newSlug} onInput=${(e) => setNewSlug(e.target.value)} aria-label="Namn" /></label>`}
          <${MentionField} rows="3" maxlength="500" value=${desc} onChange=${setDesc} aria-label="Beskrivning" />
          ${!f.pinned && html`<div class="settings-block-c"><${AudienceFields} a=${a} allowAsGroup=${false} /></div>`}
          ${editErr && html`<p class="error">${editErr}</p>`}
          <div class="fb-compose-actions"><button type="button" class="btn small" onClick=${() => setEditing(false)}>Avbryt</button><button class="btn small primary">Spara</button></div></form>`
        : (f.description || canEdit) && html`<p class="fb-intro">${f.description ? linkify(f.description) : html`<span class="muted">Ingen beskrivning än.</span>`}
          ${canEdit && html` <button class="link small" onClick=${() => { setDesc(f.description || ''); setNewSlug(f.slug); a.load({ ...f, author_id: f.created_by }); setEditing(true); }}>Ändra</button>`}</p>`}
      ${!editing && (f.group || f.city || f.visible_to?.length) && html`<p class="forum-meta muted small">${f.group ? html`om <a href=${'#/grupp/' + f.group.id}><b>${f.group.name}</b></a>` : ''}${f.group && f.city ? ' · ' : ''}${f.city || ''}
        ${f.visible_to?.length ? html` <${OnlyFor} names=${f.group ? [f.group.name] : []} />` : ''}</p>`}
      <div class="fb-compose-wrap"><${NewThread} forum=${f} startNew=${startNew} onDone=${() => { setSort('nytt'); threads.reload(); }} /></div>
      ${html`<div class="forum-sort"><div class="stance-switch" role="radiogroup" aria-label="Sortera">
            ${[['nytt', 'Senaste'], ['topp', 'Mest röster']].map(([k, label]) => html`<button type="button" role="radio" aria-checked=${sort === k} class=${sort === k ? 'on' : ''} onClick=${() => setSort(k)}>${label}</button>`)}</div></div>`}
      ${threads.loading && !threads.data ? html`<${Loading} />` : threads.error ? html`<${ErrorBox} error=${threads.error} />`
        : !items.length ? html`<p class="empty">Inga trådar än - skriv den första!</p>`
        : html`<div class="fb-list">${items.map((t) => html`<${ThreadRow} key=${t.id} t=${{ ...t, forum: t.forum || f }} onChange=${threads.reload} news=${threadNews(t, ref, s.me.id)} />`)}</div>`}`}
  </div>`;
}

// "Skapa tråd": ser ut som ett fält, öppnas till rubrik, text och vem den är från (som ett inlägg).
function NewThread({ forum, onDone, startNew, kind = 'forslag' }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const box = useRef();
  // + i menyn när man är i ett samtal: öppna "Ny tråd" direkt.
  useEffect(() => { if (startNew && !needAccount('skriva i forumet')) { setOpen(true); requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); } }, [startNew]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const isFeedback = forum.slug === 'feedback';
  // Vem som ser tråden och vad den relaterar till bestäms av samtalet - tråden följer det.
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr('');
    setBusy(true);
    const id = await attempt(() => api.createFeedback({ title, body, forumId: forum.id, kind }), kind === 'princip' ? 'Publicerat' : null);
    setBusy(false);
    if (id) { setTitle(''); setBody(''); setOpen(false); onDone(); }
  }
  // Feedbacken: en tydlig knapp under rubriken. Andra samtal: bara en rad med ett plus framför, ingen ram.
  if (!open && isFeedback) return html`<button type="button" class="btn primary fb-new" onClick=${() => !needAccount('skriva i forumet') && setOpen(true)}>
    <${Icon} name="add" size=${18} /> ${kind === 'princip' ? 'Ny grundprincip' : 'Nytt förslag'}</button>`;
  if (!open) return html`<button type="button" class="fb-compose-closed" onClick=${() => !needAccount('skriva i forumet') && setOpen(true)}>
    <${Icon} name="add" size=${20} /><span>${isFeedback ? 'Skriv ett förslag eller problem…' : `Starta en ny tråd i n/${forum.slug}…`}</span></button>`;
  return html`<form class="fb-compose fb-compose-new" onSubmit=${submit} ref=${box}>
    ${!isFeedback && html`<div class="fb-compose-title">Ny tråd i <b>n/${forum.slug}</b></div>`}
    <input required autofocus maxlength="140" value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="Rubrik" aria-label="Rubrik" />
    <${MentionField} rows="4" value=${body} onChange=${setBody} aria-label="Text" commands=${['poster', 'omrostning', 'fil']} toolbar />
    ${err && html`<p class="error">${err}</p>`}
    <div class="fb-compose-actions">
      <button type="button" class="btn small" onClick=${() => setOpen(false)}>Avbryt</button>
      <button class="btn small primary" disabled=${busy || title.trim().length < 3}>${busy ? 'Publicerar…' : 'Publicera'}</button></div>
  </form>`;
}

// Feedback via + längst ner: bara rubrik, text och Skicka. Sedan hamnar man i Feedback-fliken.
export function FeedbackCompose() {
  const forum = useAsync(() => api.getForum('feedback'), [], { key: 'forum:feedback' });
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (!forum.data || needAccount('skriva i forumet')) return;
    setBusy(true);
    const id = await attempt(() => api.createFeedback({ title, body, forumId: forum.data.id, kind: 'forslag' }));
    setBusy(false);
    if (id) { try { sessionStorage.setItem('tab', 'feedback'); sessionStorage.setItem('fb-part', 'forslag'); } catch { /* ok */ } go('/'); }
  }
  return html`<form class="fb-compose fb-compose-new fb-plus" onSubmit=${submit}>
    <input required autofocus maxlength="140" value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="Rubrik" aria-label="Rubrik" />
    <${MentionField} rows="6" value=${body} onChange=${setBody} aria-label="Text" />
    <div class="fb-compose-actions">
      <button class="btn small primary" disabled=${busy || !forum.data || title.trim().length < 3}>${busy ? 'Skickar…' : 'Skicka'}</button></div>
  </form>`;
}

// ---------- En tråd ----------
export function ThreadView({ id }) {
  const s = useStore();
  const f = useAsync(() => api.getFeedback(id), [id], { key: 'thread:' + id });
  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', body: '' });
  const x = f.data;
  const mine = !!x && x.author_id === s.me.id;
  const [since] = useState(() => postSeen(threadKey(id))?.at || null);
  useEffect(() => { if (x) markPost(threadKey(id), x.comments.length); }, [x?.comments.length]);
  async function saveEdit(e) {
    e.preventDefault();
    if (await attempt(() => api.updateThread(id, draft), 'Ändrat')) { setEditing(false); f.reload(); }
  }
  const isFeedback = x?.forum?.slug === 'feedback' && !isPrinciple(x);
  const kids = {};
  for (const c of x?.comments || []) (kids[c.parent_id || 'root'] ||= []).push(c);
  async function del() {
    if (!confirm(mine ? 'Ta bort din tråd?' : 'Ta bort tråden som Redaktionen? Det syns i historiken.')) return;
    if (await attempt(() => api.deleteFeedback(id), 'Borttaget')) go('/n/' + (x.forum?.slug || 'feedback'));
  }
  // Märket: tryck för att sätta det, tryck på det valda igen för att ta bort det.
  async function setStatus(st) {
    if ((x.status || null) === st) st = null;
    if (await attempt(() => api.setFeedbackStatus(id, st), st ? `Märkt som ${STATUS_LABEL[st].replace('✓ ', '')}` : 'Märket är borttaget')) f.reload();
  }
  return html`<div class="page feedback forum">
    <${Header} title=${x?.forum ? (x.forum.slug === 'feedback' ? 'Feedback' : 'n/' + x.forum.slug) : 'Forum'} back />
    ${f.loading && !x ? html`<${Loading} />` : f.error ? html`<${ErrorBox} error=${f.error} />` : html`
      <article class="fb-post">
        <span class="fb-meta"><a href=${'#/n/' + x.forum?.slug}><b>${x.forum?.slug === 'feedback' ? (isPrinciple(x) ? 'Grundprinciper' : 'Forma') : 'n/' + x.forum?.slug}</b></a> · <${Sender} t=${x} />
          · ${timeAgo(x.created_at)} <${StatusChip} status=${x.status} />${x.visible_to?.length ? html` <${OnlyFor} names=${x.group && x.visible_to.includes(x.group.id) ? [x.group.name] : []} />` : ''}</span>
        ${editing ? html`<form class="fb-compose" onSubmit=${saveEdit}>
            <input required autofocus maxlength="140" value=${draft.title} onInput=${(e) => setDraft({ ...draft, title: e.target.value })} aria-label="Rubrik" />
            <${MentionField} rows="5" value=${draft.body} onChange=${(v) => setDraft((d) => ({ ...d, body: v }))} aria-label="Text" commands=${['poster', 'omrostning', 'fil']} toolbar />
            <div class="fb-compose-actions"><button type="button" class="btn small" onClick=${() => setEditing(false)}>Avbryt</button>
              <button class="btn small primary" disabled=${draft.title.trim().length < 3}>Spara</button></div></form>`
          : html`<h2>${x.title}</h2>
            ${x.body && html`<div class="fb-body">${linkify(x.body)}</div>`}
            ${x.edited_at && html`<p class="muted small">Ändrad ${timeAgo(x.edited_at)}</p>`}`}
        <div class="fb-bar">
          ${!isPrinciple(x) && html`<${Votes} f=${x} />`}
          <span class="pill"><${Icon} name="chat" size=${16} /> ${x.comments.length}</span>
          <span class="fb-more">
            ${mine && !editing && html`<button class="link small muted" onClick=${() => { setDraft({ title: x.title, body: x.body || '' }); setEditing(true); }}>Ändra</button>`}
            ${(mine || s.me.is_editor) && html`<button class="link small muted" onClick=${del}>Ta bort</button>`}
            ${!mine && html`<button class="link small muted" onClick=${() => setReporting(true)}>Anmäl</button>`}
          </span>
        </div>
        ${isFeedback && s.me.is_editor && html`<div class="fb-status-set">
          <div class="seg" role="radiogroup" aria-label="Status">${STATUS.map(([st, label]) => html`<button role="radio" aria-checked=${(x.status || null) === st}
            class=${(x.status || null) === st ? 'on' : ''} onClick=${() => setStatus(st)}>${label}</button>`)}</div>
        </div>`}
      </article>
      <div class="fb-comments">
        <${Reply} box=${'m:' + id} onSend=${async (b) => { const ok = await attempt(() => api.commentFeedback(id, b)); if (ok) f.reload(); return ok; }} />
        ${!x.comments.length && html`<p class="muted small fb-none">Inga kommentarer än. Vad tycker du?</p>`}
        ${(kids.root || []).map((c) => html`<${Comment} key=${c.id} c=${c} kids=${kids} me=${s.me.id} editor=${s.me.is_editor} feedbackId=${id} reload=${f.reload} since=${since} />`)}
      </div>
      ${reporting && html`<${ReportForm} kind="feedback" id=${id} name=${x.title.slice(0, 60)} onClose=${() => setReporting(false)} />`}`}
  </div>`;
}

// ---------- Fliken Feedback (efter Folk): Forma (förslag) | Grundprinciper ----------
// Två sätt vi bygger appen på: förslag som alla skriver och röstar på (Redaktionen sätter märken), och grundprinciperna
// som håller oss på banan - bara Åsa skriver dem och bestämmer ordningen (dra), alla kan kommentera.
// Nya: förslag som inte fått något märke än.
const FB_FILTERS = [['ny', 'Nya'], ['diskussion', 'Behöver mer diskussion'], ['planerad', 'Planerade'], ['klar', 'Klara'], ['stangd', 'Stängda']];
export function FeedbackTab({ startNew = false }) {
  const s = useStore();
  const forum = useAsync(() => api.getForum('feedback'), [], { key: 'forum:feedback' });
  const f = forum.data;
  const threads = useAsync(() => api.listFeedback(null, 'feedback'), [], { key: 'threads:feedback' });
  const [part, setPart] = useState(() => { try { return sessionStorage.getItem('fb-part') || 'forslag'; } catch { return 'forslag'; } });
  const [filter, setFilter] = useState('ny');
  const [ref] = useState(() => tabSeen(forumKey('feedback')) || forumTabSeen() || s.lastVisit);
  useEffect(() => { const k = forumKey('feedback'); markTab(k); return () => markTab(k); }, []);
  const choose = (p) => { setPart(p); try { sessionStorage.setItem('fb-part', p); } catch {} };
  const all = threads.data || [];
  const ideas = all.filter((t) => !isPrinciple(t)), principles = all.filter(isPrinciple);
  const owner = !!s.me?.id && s.me.id === api.principlesOwner;
  const shown = ideas.filter((t) => (filter === 'ny' ? !t.status : t.status === filter)).sort(byVotes);
  if (forum.loading && !f) return html`<${Loading} />`;
  if (forum.error) return html`<${ErrorBox} error=${forum.error} />`;
  return html`<div class="feedback forum fb-tab">
    <p class="fb-intro">Nätet ägs inte av någon utan är en allmänning. Det är ett gemensamt verktyg som vi kan ${part === 'principer' ? html`<button type="button" class="link" onClick=${() => choose('forslag')}>forma</button>` : 'forma'} på det sätt som passar oss bäst.<br />
      ${part === 'forslag' ? html`<button type="button" class="link" onClick=${() => choose('principer')}>Grundprinciperna</button>` : 'Grundprinciperna'} vi lutar oss emot kommer från forskning om vad som definierar teknologi i vår tjänst (convivial technology) från teknologi som behandlar människor som resurser att utvinna.</p>
    <div class="fb-parts" role="tablist">${[['forslag', 'Forma'], ['principer', 'Grundprinciper']].map(([k, label], i) => html`${i > 0 && html`<span class="fb-parts-sep" aria-hidden="true">|</span>`}
      <button type="button" role="tab" key=${k} aria-selected=${part === k} class=${part === k ? 'on' : ''} onClick=${() => choose(k)}>${label}</button>`)}</div>
    ${part === 'forslag' ? html`
      <div class="fb-compose-wrap"><${NewThread} forum=${f} startNew=${startNew} onDone=${() => { setFilter('ny'); threads.reload(); }} /></div>
      <div class="chips fb-filter">${FB_FILTERS.map(([v, label]) => html`<button type="button" key=${v} class=${'chip' + (filter === v ? ' on' : '')} aria-pressed=${filter === v} onClick=${() => setFilter(v)}>${label}</button>`)}</div>
      ${threads.loading && !threads.data ? html`<${Loading} />` : threads.error ? html`<${ErrorBox} error=${threads.error} />`
        : !shown.length ? html`<p class="empty">${filter === 'ny' ? 'Inga nya förslag just nu.' : 'Inget med det märket just nu.'}</p>`
        : html`<div class="fb-list">${shown.map((t) => html`<${ThreadRow} key=${t.id} t=${{ ...t, forum: t.forum || f }} onChange=${threads.reload} news=${threadNews(t, ref, s.me?.id)} />`)}</div>`}`
    : html`
      ${owner && html`<div class="fb-compose-wrap"><${NewThread} forum=${f} kind="princip" onDone=${threads.reload} /></div>`}
      ${threads.loading && !threads.data ? html`<${Loading} />` : !principles.length ? html`<p class="empty">Inga grundprinciper än.</p>`
        : html`<${Principles} items=${principles} owner=${owner} forum=${f} onSaved=${threads.reload} />`}`}
  </div>`;
}

// Grundprinciperna i ordning. Den som skriver dem flyttar dem genom att dra i handtaget.
const byPosition = (a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.created_at.localeCompare(b.created_at);
function Principles({ items, owner, forum, onSaved }) {
  const sorted = [...items].sort(byPosition);
  const key = sorted.map((t) => t.id).join();
  const [order, setOrder] = useState(() => sorted.map((t) => t.id));
  useEffect(() => setOrder(sorted.map((t) => t.id)), [key]);
  const [dragging, setDragging] = useState(null);
  const box = useRef();
  const byId = Object.fromEntries(items.map((t) => [t.id, t]));
  const start = (e, id) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setDragging(id); };
  const move = (e) => {
    if (!dragging) return;
    const others = [...box.current.querySelectorAll('.pr-row')].filter((el) => el.dataset.id !== dragging);
    const at = others.filter((el) => { const r = el.getBoundingClientRect(); return r.top + r.height / 2 < e.clientY; }).length;
    setOrder((o) => { const rest = o.filter((x) => x !== dragging); rest.splice(at, 0, dragging); return rest.join() === o.join() ? o : rest; });
  };
  const end = async () => {
    if (!dragging) return;
    setDragging(null);
    if (order.join() !== key && await attempt(() => api.setPrincipleOrder(order), 'Ordningen är sparad')) onSaved();
  };
  return html`<ol class="pr-list" ref=${box}>${order.map((id, i) => byId[id] && html`<li class=${'pr-row' + (dragging === id ? ' dragging' : '')} key=${id} data-id=${id}>
      <a class="pr-main" href=${threadHref({ ...byId[id], forum })}>
        <span class="pr-n">${i + 1}</span>
        <span class="pr-text"><strong>${byId[id].title}</strong>${byId[id].body && html`<span class="fb-excerpt">${plainText(byId[id].body)}</span>`}</span>
        <span class="pill"><${Icon} name="chat" size=${16} /> ${byId[id].comment_count}</span></a>
      ${owner && html`<button type="button" class="pr-handle" aria-label="Dra för att flytta" title="Dra för att flytta"
        onPointerDown=${(e) => start(e, id)} onPointerMove=${move} onPointerUp=${end} onPointerCancel=${end}>⋮⋮</button>`}
    </li>`)}</ol>`;
}
