// Diskussioner: trådar med röster och kommentarer. De skapas via Lägg upp → Diskussioner och visas i flödet bland inläggen.
// Feedbacken (förslag och problem med appen) är samma sorts trådar, men har en egen flik.
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, forget, glance, glanced } from '../store.js';
import { Icon, Avatar, Header, Loading, ErrorBox, linkify, ReportForm, MentionField, OnlyFor, PostHead, ClampText, Corner, onlyNames, opener } from '../ui.js';
import { timeAgo, plainText, previewText, hasBlocks, eventParts, cleanTag, sameTag, splitTags, joinTags, TITLE_MAX, DISCUSSIONS } from '../util.js';
import { useAudience, AudienceSteps, StepSection } from '../audience.js';
import { Votes, Reply, Comment } from './help.js';
import { needAccount } from '../visitor.js';
import { tabSeen, markTab, postSeen, markPost } from '../seen.js';

// Vad som är nytt (sparas i webbläsaren, som flikarna i flödet):
// - i feedbacken: nya trådar och trådar med nya svar får en grön prick och "Ny" / "2 nya"
// - i tråden: nya svar från andra har grön bakgrund
const forumKey = (slug) => 'n:' + slug, threadKey = (id) => 't:' + id;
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
const threadHref = (t) => `#/n/${t.forum?.slug || 'feedback'}/${t.id}`;

// Sökträffar bland trådarna.
export function ForumResults({ data }) {
  return html`${data.threads.length > 0 && html`<div class="label pad-x">Trådar</div><div class="forum-list">${data.threads.map((t) => html`<${ThreadRow} key=${t.id} t=${t} showForum />`)}</div>`}`;
}

// ---------- En diskussion i flödet: ser ut som ett inlägg med bara text ----------
export function DiscussionCard({ t, onChange }) {
  const only = onlyNames(t), href = threadHref(t), more = hasBlocks(t.body);
  glance('thread:' + t.id, t);   // så att tråden visas direkt när man öppnar den
  const seen = postSeen(threadKey(t.id)), fresh = seen ? Math.max(0, (t.comment_count || 0) - seen.n) : 0;
  // Samtalets namn (gamla trådar) står inte i texten - då visas det som en tagg under.
  const extra = (t.categories || []).filter((x) => sameTag(x, t.forum?.slug || '') && t.forum?.slug !== DISCUSSIONS && !plainText(t.body).toLowerCase().includes('#' + x.toLowerCase()));
  return html`<article class="post discussion">
    <${PostHead} post=${{ ...t, author: t.author || { name: 'Borttagen' } }} />
    <div class="textpost titled has-corner opens" onClick=${opener(href)}><${Corner} only=${only} badge="Diskussion" />
      <h2 class="tp-title"><a href=${href}>${t.title}</a></h2>
      ${t.body && html`<${ClampText} text=${previewText(t.body)} lines=${2} className="tp-body" href=${href} always=${more} />`}
      ${extra.map((x) => html`<a class="htag" key=${x} href=${'#/sok?flik=forum&tagg=' + encodeURIComponent(x.toLowerCase())}>#${x}</a>`)}</div>
    <div class="post-body"><div class="post-actions">
      <${Votes} f=${t} onChange=${onChange} />
      <a class="action" href=${href} aria-label=${`${t.comment_count} kommentarer`}><${Icon} name="chat" size=${22} /><span>${t.comment_count}</span>${fresh > 0 && html`<span class="new-c">· ${fresh} ${fresh === 1 ? 'ny' : 'nya'}</span>`}</a>
    </div></div>
  </article>`;
}

// ---------- Taggar: skriv fritt. Finns taggen redan kommer den upp som förslag. ----------
export function TagField({ value, onChange }) {
  const [text, setText] = useState('');
  const known = useAsync(async () => {
    const [cats, ts] = await Promise.all([api.listCategories().catch(() => []), api.listDiscussions().catch(() => [])]);
    const out = [];
    for (const c of [...ts.flatMap((t) => t.categories), ...cats].map(cleanTag)) if (c && !out.some((x) => sameTag(x, c))) out.push(c);
    return out;
  }, []);
  const q = cleanTag(text).toLowerCase();
  const has = (x) => value.some((v) => sameTag(v, x));
  const free = (known.data || []).filter((x) => !has(x));
  const hits = !q ? [] : [...free.filter((x) => x.toLowerCase().startsWith(q)), ...free.filter((x) => !x.toLowerCase().startsWith(q) && x.toLowerCase().includes(q))].slice(0, 6);
  const add = (raw) => {
    const next = [...value];
    for (const part of String(raw).split(/[,#]/)) {
      const c = cleanTag(part), same = (known.data || []).find((x) => sameTag(x, c)) || c;
      if (c && !next.some((x) => sameTag(x, c))) next.push(same);
    }
    setText('');
    if (next.length !== value.length) onChange(next.slice(0, 20));
  };
  return html`<div class="tag-field">
    ${value.map((x) => html`<span class="chip" key=${x}>#${x}<button type="button" aria-label=${`Ta bort ${x}`} onClick=${() => onChange(value.filter((y) => y !== x))}>×</button></span>`)}
    <span class="chip-input"><input value=${text} maxlength="60" autocapitalize="none" autocomplete="off" enterkeyhint="done" aria-label="Taggar"
      onInput=${(e) => { const v = e.target.value; if (/,\s*$/.test(v)) add(v); else setText(v); }}
      onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); add(text); } else if (e.key === 'Backspace' && !text && value.length) onChange(value.slice(0, -1)); }}
      onBlur=${() => add(text)} />
      ${hits.length > 0 && html`<span class="chip-hits">${hits.map((h) => html`<button type="button" key=${h} onMouseDown=${(e) => e.preventDefault()} onClick=${() => add(h)}>#${h}</button>`)}</span>`}</span>
  </div>`;
}

// Rubriken är första raden i texten, som för events.
function threadInput(text, tags) {
  const { title, body } = eventParts({ caption: text });
  if (!title && text.trim()) throw new Error(`Rubriken (första raden) får vara högst ${TITLE_MAX} tecken.`);
  return { title, body: joinTags(body, tags) };
}

// ---------- Ny diskussion (Lägg upp → Diskussioner) ----------
export function NewDiscussion({ groupId = null }) {
  const [text, setText] = useState('');
  const [tags, setTags] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const a = useAudience({ initialGroup: groupId, noun: 'tråden' });
  const later = a.step < 1 ? 'later' : 'open';
  async function submit(e) {
    e.preventDefault(); setErr('');
    const bad = a.validate();
    if (bad) return setErr(bad);
    setBusy(true);
    try {
      const id = await api.createDiscussion({ ...threadInput(text, tags), audience: a.payload() });
      forget(); go(`/n/${DISCUSSIONS}/${id}`);
    } catch (x) { setErr(x.message); }
    setBusy(false);
  }
  return html`<div><form class="form pad compose" onSubmit=${submit}>
    <div class="settings-block-c aud-block"><${AudienceSteps} a=${a} only="rel" relN=${2} />
    <div class="aud-steps more-steps">
      <${StepSection} n=${3} label="Text" state=${later}>
        <${MentionField} titleLine rows="4" value=${text} onChange=${setText} aria-label="Text" commands=${['poster', 'omrostning', 'fil']} toolbar />
      <//>
      <${StepSection} n=${4} label="Taggar" state=${later}><${TagField} value=${tags} onChange=${setTags} /><//>
      <${AudienceSteps} a=${a} only="vis" visN=${5} />
    </div></div>
    ${a.step === 2 && html`${err && html`<p class="error">${err}</p>`}
      <div class="publish-bar"><button class="btn primary" disabled=${busy || !text.trim()}>${busy ? 'Publicerar…' : 'Publicera'}</button></div>`}
  </form></div>`;
}

function ThreadRow({ t, showForum = false, onChange, news = null }) {
  return html`<a class=${'fb-card' + (news ? ' fresh' : '')} href=${threadHref(t)}>
    <span class="fb-meta">${showForum && html`<b>${t.forum?.slug === 'feedback' ? 'Feedback' : 'Diskussioner'}</b> · `}<${Sender} t=${t} size=${20} link=${false} /> · ${timeAgo(t.last_activity_at || t.created_at)} <${StatusChip} status=${t.status} />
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

// Nytt förslag eller ny grundprincip i feedbacken: rubrik och text.
function NewThread({ forum, onDone, startNew, kind = 'forslag' }) {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const box = useRef();
  // + i menyn när man är i feedbacken: öppna "Ny tråd" direkt.
  useEffect(() => { if (startNew && !needAccount('skriva i diskussionerna')) { setOpen(true); requestAnimationFrame(() => box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })); } }, [startNew]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr('');
    setBusy(true);
    const id = await attempt(() => api.createFeedback({ title, body, forumId: forum.id, kind }), kind === 'princip' ? 'Publicerat' : null);
    setBusy(false);
    if (id) { setTitle(''); setBody(''); setOpen(false); onDone(); }
  }
  if (!open) return html`<button type="button" class="btn primary fb-new" onClick=${() => !needAccount('skriva i diskussionerna') && setOpen(true)}>
    <${Icon} name="add" size=${18} /> ${kind === 'princip' ? 'Ny grundprincip' : 'Nytt förslag'}</button>`;
  return html`<form class="fb-compose fb-compose-new" onSubmit=${submit} ref=${box}>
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
    if (!forum.data || needAccount('skriva i diskussionerna')) return;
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
  const f = useAsync(() => api.getFeedback(id), [id], { key: 'thread:' + id, seed: glanced('thread:' + id) });   // tråden man tryckte på visas direkt, svaren hämtas under tiden
  const [reporting, setReporting] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ title: '', body: '', tags: [] });
  const x = f.data, whole = !!x?.comments, replies = x?.comments || [];
  const mine = !!x && x.author_id === s.me.id;
  const [since] = useState(() => postSeen(threadKey(id))?.at || null);
  useEffect(() => { if (whole) markPost(threadKey(id), replies.length); }, [whole, replies.length]);
  async function saveEdit(e) {
    e.preventDefault();
    if (await attempt(() => api.updateThread(id, talk ? threadInput(draft.body, draft.tags) : draft), 'Ändrat')) { setEditing(false); f.reload(); }
  }
  const talk = !!x && x.forum?.slug !== 'feedback';   // en diskussion - annars feedback
  const oldTag = talk && x.forum && x.forum.slug !== DISCUSSIONS ? x.forum.slug : null;   // gamla samtal (n/namn) visas som en tagg
  const isFeedback = !!x && !talk && !isPrinciple(x);
  const edit = () => { const p = splitTags(x.body); setDraft(talk ? { title: x.title, body: [x.title, p.body].filter(Boolean).join('\n'), tags: p.tags } : { title: x.title, body: x.body || '', tags: [] }); setEditing(true); };
  const kids = {};
  for (const c of replies) (kids[c.parent_id || 'root'] ||= []).push(c);
  async function del() {
    if (!confirm(mine ? 'Ta bort din tråd?' : 'Ta bort tråden som Redaktionen? Det syns i historiken.')) return;
    if (await attempt(() => api.deleteFeedback(id), 'Borttaget')) go(talk ? '/' : '/n/feedback');
  }
  // Märket: tryck för att sätta det, tryck på det valda igen för att ta bort det.
  async function setStatus(st) {
    if ((x.status || null) === st) st = null;
    if (await attempt(() => api.setFeedbackStatus(id, st), st ? `Märkt som ${STATUS_LABEL[st].replace('✓ ', '')}` : 'Märket är borttaget')) f.reload();
  }
  return html`<div class="page feedback forum">
    <${Header} title=${!x ? '' : talk ? 'Diskussioner' : 'Feedback'} back />
    ${f.loading && !x ? html`<${Loading} />` : f.error ? html`<${ErrorBox} error=${f.error} />` : html`
      <article class="fb-post">
        <span class="fb-meta">${!talk && html`<a href="#/n/feedback"><b>${isPrinciple(x) ? 'Grundprinciper' : 'Forma'}</b></a> · `}<${Sender} t=${x} />
          · ${timeAgo(x.created_at)} <${StatusChip} status=${x.status} />${x.visible_to?.length ? html` <${OnlyFor} names=${x.group && x.visible_to.includes(x.group.id) ? [x.group.name] : []} />` : ''}</span>
        ${editing ? html`<form class="fb-compose" onSubmit=${saveEdit}>
            ${!talk && html`<input required autofocus maxlength="140" value=${draft.title} onInput=${(e) => setDraft({ ...draft, title: e.target.value })} aria-label="Rubrik" />`}
            <${MentionField} titleLine=${talk} rows="5" value=${draft.body} onChange=${(v) => setDraft((d) => ({ ...d, body: v }))} aria-label="Text" commands=${['poster', 'omrostning', 'fil']} toolbar />
            ${talk && html`<div class="label">Taggar</div><${TagField} value=${draft.tags} onChange=${(tags) => setDraft((d) => ({ ...d, tags }))} />`}
            <div class="fb-compose-actions"><button type="button" class="btn small" onClick=${() => setEditing(false)}>Avbryt</button>
              <button class="btn small primary" disabled=${(talk ? draft.body : draft.title).trim().length < 3}>Spara</button></div></form>`
          : html`<h2>${x.title}</h2>
            ${x.body && html`<div class="fb-body">${linkify(x.body)}</div>`}
            ${oldTag && html`<a class="htag" href=${'#/sok?flik=forum&tagg=' + encodeURIComponent(oldTag)}>#${oldTag}</a>`}
            ${x.edited_at && html`<p class="muted small">Ändrad ${timeAgo(x.edited_at)}</p>`}`}
        <div class="fb-bar">
          ${!isPrinciple(x) && html`<${Votes} f=${x} />`}
          <span class="pill"><${Icon} name="chat" size=${16} /> ${whole ? replies.length : x.comment_count}</span>
          <span class="fb-more">
            ${mine && !editing && html`<button class="link small muted" onClick=${edit}>Ändra</button>`}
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
        ${!whole && x.comment_count > 0 && html`<div class="ic-wait" aria-label="Hämtar kommentarerna"><span class="spinner"></span></div>`}
        ${whole && !replies.length && html`<p class="muted small fb-none">Inga kommentarer än. Vad tycker du?</p>`}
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
  const [ref] = useState(() => tabSeen(forumKey('feedback')) || s.lastVisit);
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
