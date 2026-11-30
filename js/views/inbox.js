// Notiser (med Redaktionens listor och finansiering) och meddelanden (enkla, utan lästkvitton eller andra beroendeskapande finesser).
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, goBack, attempt, refreshBadges, toast, state } from '../store.js';
import { Icon, Avatar, Header, UserRow, Loading, ErrorBox, linkify, useMyPledges, pledgesChanged, swishNote } from '../ui.js';
import { fmtKr, timeAgo, plainText } from '../util.js';
import { Comment, Reply } from './help.js';

const KIND = { post: 'Inlägg', group: 'Grupp', user: 'Användare', feedback: 'Feedback' };
const targetHref = (r) => ({ post: '#/post/', group: '#/grupp/', user: '#/profil/', feedback: '#/feedback/' }[r.kind] + r.target_id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Redaktionen: gemensamma listor (grupper att verifiera, anmälningar, admin-förfrågningar) ----------
// Varje lista har en kort förklaring, en diskussion under varje punkt och sin egen historik.
const EDITOR_LISTS = {
  grupper: { title: 'Grupper att verifiera', icon: 'verified', actions: ['group_review', 'group_verify'] },
  anmalningar: { title: 'Anmälningar', icon: 'flag', actions: ['report_done', 'delete_post', 'delete_group', 'delete_user', 'delete_feedback'] },
  admin: { title: 'Vill bli admin', icon: 'gear', actions: ['admin_request'] },
  historik: { title: 'Redaktionens historik', icon: 'clock', actions: null },
};
const NOTE_KIND = { grupper: 'group', anmalningar: 'report', admin: 'admin_request' };

// Banners överst i notiserna – bara de som har något i sig.
function EditorBanners() {
  const t = useAsync(() => api.editorTodos(), []);
  if (!t.data) return null;
  const n = { grupper: t.data.groupsToVerify.length, anmalningar: t.data.reports.filter((r) => !r.done_at).length, admin: t.data.adminRequests.length };
  const sub = { grupper: (k) => plural(k, 'ny grupp', 'nya grupper') + ' väntar – verifiera som grupp eller aktör', anmalningar: (k) => plural(k, 'anmälan', 'anmälningar') + ' att gå igenom', admin: (k) => plural(k, 'person', 'personer') + ' vill bli admin för en grupp' };
  const shown = Object.keys(n).filter((k) => n[k] > 0);
  if (!shown.length) return null;
  return html`<div class="ed-banners">${shown.map((k) => html`<a class="ed-banner" key=${k} href=${'#/redaktion/' + k}>
    <span class="ed-ico"><${Icon} name=${EDITOR_LISTS[k].icon} size=${20} /></span>
    <span class="ed-main"><strong>${EDITOR_LISTS[k].title}</strong><small>${sub[k](n[k])}</small></span>
    <span class="ed-n">${n[k]}</span></a>`)}</div>`;
}

// Redaktionens diskussion under en punkt – samma kommentarer i trådar som i forumet.
function EditorThread({ kind, id, notes, onChange }) {
  const s = useStore();
  const mine = notes.filter((x) => x.target_id === id && x.target_kind === kind);
  const kids = {};
  for (const c of mine) (kids[c.parent_id || 'root'] ||= []).push(c);
  const ops = {
    reply: (b, parentId) => api.addEditorNote(kind, id, b, parentId),
    update: (nid, b) => api.updateEditorNote(nid, b),
    remove: (nid) => api.deleteEditorNote(nid),
    canRemove: (c) => c.author?.id === s.me.id,
  };
  return html`<div class="fb-comments ed-thread">
    ${(kids.root || []).map((c) => html`<${Comment} key=${c.id} c=${c} kids=${kids} me=${s.me.id} editor=${false} reload=${onChange} ops=${ops} />`)}
    <${Reply} placeholder=${mine.length ? 'Lägg till en kommentar' : 'Kommentera – varför?'} onSend=${async (b) => { const ok = await attempt(() => api.addEditorNote(kind, id, b)); if (ok) onChange(); return ok; }} />
  </div>`;
}

// Märket på en rad i historiken: vad som blev resultatet.
function logChip(l) {
  const t = l.summary;
  if (l.action === 'group_removed') return ['removed', 'Borttagen'];
  if (l.action.startsWith('group_')) {
    if (/tog bort verifieringen/.test(t)) return ['none', 'Inte verifierad'];
    if (/lät bli/.test(t)) return ['wait', 'Inte nu'];
    if (/aktör/.test(t)) return ['actor', '✓ Aktör'];
    return ['ok', '✓ Grupp'];
  }
  if (l.action === 'report_done') return ['ok', '✓ Avbockad'];
  if (l.action === 'admin_request') return [/godk/.test(t) ? 'ok' : 'none', /godk/.test(t) ? '✓ Godkänd' : 'Avslagen'];
  if (l.action.startsWith('delete_')) return ['removed', 'Borttagen'];
  return null;
}

// Vilken sorts punkt en rad i historiken hör till – så att diskussionen syns där också.
const logNoteKind = (a) => (a.startsWith('group_') ? 'group' : a === 'report_done' ? 'report' : a === 'admin_request' ? 'admin_request' : null);
const CATEGORY = { group: 'Grupp', actor: 'Aktör', none: 'Inte verifierad' };
const categoryOf = (g) => (g.verified_at ? (g.actor ? 'actor' : 'group') : 'none');

// Översikt över Redaktionens listor – nås alltid, även när listorna är tomma.
function EditorHub() {
  const t = useAsync(() => api.editorTodos(), []);
  const n = t.data ? { grupper: t.data.groupsToVerify.length, anmalningar: t.data.reports.filter((r) => !r.done_at).length, admin: t.data.adminRequests.length, historik: 0 } : {};
  return html`<div class="page">
    <${Header} title="Redaktionen" back />
    <p class="ed-intro">Redaktionens gemensamma listor. Allt ni gör och skriver här syns för alla i Redaktionen och sparas i historiken.</p>
    <div class="ed-banners">${Object.entries(EDITOR_LISTS).map(([k, c]) => html`<a class="ed-banner" key=${k} href=${'#/redaktion/' + k}>
      <span class="ed-ico"><${Icon} name=${c.icon} size=${20} /></span>
      <span class="ed-main"><strong>${c.title}</strong><small>${k === 'historik' ? 'Vad som gjorts, av vem och varför' : n[k] ? plural(n[k], 'sak', 'saker') + ' att titta på' : 'Inget nytt just nu'}</small></span>
      ${n[k] > 0 && html`<span class="ed-n">${n[k]}</span>`}</a>`)}</div>
  </div>`;
}

export function EditorList({ kind }) {
  const s = useStore();
  const conf = EDITOR_LISTS[kind];
  const t = useAsync(() => api.editorTodos(), []);
  const groups = useAsync(() => (kind === 'grupper' || kind === 'historik' ? api.listGroups() : Promise.resolve([])), []);
  const items = !t.data ? [] : kind === 'grupper' ? t.data.groupsToVerify : kind === 'anmalningar' ? t.data.reports : kind === 'admin' ? t.data.adminRequests : [];
  const log = (t.data?.log || []).filter((l) => !conf?.actions || conf.actions.some((a) => l.action.startsWith(a)));
  // Behandlade grupper: verifierade (grupp eller aktör) och de man låtit bli – med kategori och diskussion.
  const handled = (groups.data || []).filter((g) => !g.locked && (g.verified_at || g.verify_skipped_at)).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  const groupName = Object.fromEntries((groups.data || []).map((g) => [g.id, g.name]));
  // Kommentarer för allt som syns på sidan: punkterna, de behandlade grupperna och raderna i historiken.
  const notes = useAsync(async () => {
    if (!t.data) return [];
    const ids = { group: [], report: [], admin_request: [] };
    const nk = NOTE_KIND[kind];
    if (nk) ids[nk].push(...items.map((x) => x.id));
    if (kind === 'grupper') ids.group.push(...handled.map((g) => g.id));
    for (const l of log) { const k = logNoteKind(l.action); if (k && l.target_id) ids[k].push(l.target_id); }
    const lists = await Promise.all(Object.entries(ids).filter(([, xs]) => xs.length).map(([k, xs]) => api.listEditorNotes(k, [...new Set(xs)])));
    return lists.flat();
  }, [t.data, groups.data]);
  const [showDone, setShowDone] = useState(false);
  if (!s.me.is_editor) return html`<div class="page"><${Header} title="Redaktionen" back /><p class="empty">Bara för Redaktionen.</p></div>`;
  if (!kind) return html`<${EditorHub} />`;
  if (!conf) return html`<div class="page"><${Header} title="Redaktionen" back /><p class="empty">Listan finns inte.</p></div>`;
  const reload = () => { t.reload(); groups.reload(); refreshBadges(); };
  const act = async (fn, msg) => { if (await attempt(fn, msg)) reload(); };
  const noteProps = (nk, id) => ({ kind: nk, id, notes: notes.data || [], onChange: notes.reload });
  const reversible = (l) => !l.reverted_at && ['report_done', 'editor_add', 'editor_remove', 'feedback_status'].includes(l.action);
  async function revert(l) {
    if (!confirm(`Ångra: ${l.actor?.name || 'någon'} ${l.summary}?`)) return;
    act(() => api.revertLog(l.id), 'Ångrat – noterat i historiken');
  }
  const report = (r) => html`<div class=${'ed-item' + (r.done_at ? ' done' : '')} key=${r.id}>
    <label class="ed-check"><input type="checkbox" checked=${!!r.done_at} onChange=${(e) => act(() => api.setReportDone(r.id, e.target.checked), e.target.checked ? 'Avbockad – syns i historiken' : 'Öppnad igen')} />
      <span><span class="kind-tag">${KIND[r.kind]}</span> <a href=${targetHref(r)}><strong>${r.target_name || 'Öppna'}</strong></a>
        <small>”${r.reason}”</small>
        <small class="muted">Anmält av ${r.reporter?.name || 'okänd'} · ${timeAgo(r.created_at)}${r.done_at ? ` · avbockad av ${r.doer?.name || '?'}` : ''}</small></span></label>
    <${EditorThread} ...${noteProps('report', r.id)} />
  </div>`;
  return html`<div class="page">
    <${Header} title=${conf.title} back />
    <p class="ed-intro">Det här är en gemensam lista för alla i Redaktionen. Det någon av er gör här syns direkt för de andra och sparas i historiken längst ner. Skriv gärna en kommentar under en punkt om varför – den följer med punkten, även när den är klar.</p>
    ${t.loading && !t.data ? html`<${Loading} />` : t.error ? html`<${ErrorBox} error=${t.error} />` : html`
      ${kind === 'grupper' && html`
        <h3 class="todo-title">Nya</h3>
        ${!items.length && html`<p class="muted small pad-x">Inga nya grupper att verifiera.</p>`}
        ${items.map((g) => html`<div class="ed-item" key=${g.id}>
          <a class="ed-group" href=${'#/grupp/' + g.id}><${Avatar} src=${g.avatar_url} name=${g.name} size=${44} />
            <span><strong>${g.name}</strong><small class="muted">${[g.city, plural(g.member_count, 'medlem', 'medlemmar'), 'skapad ' + timeAgo(g.created_at)].filter(Boolean).join(' · ')}</small>
              ${g.description && html`<small>${plainText(g.description).slice(0, 160)}</small>`}</span></a>
          <div class="btnrow">
            <button class="btn small primary" onClick=${() => act(() => api.reviewGroup(g.id, 'group'), `${g.name} är verifierad`)}>Verifiera som grupp</button>
            <button class="btn small actor-btn" onClick=${() => act(() => api.reviewGroup(g.id, 'actor'), `${g.name} är verifierad som aktör`)}>Som aktör</button>
            <button class="btn small" onClick=${() => act(() => api.reviewGroup(g.id, 'skip'), 'Flyttad till Behandlade')}>Inte nu</button>
          </div>
          <${EditorThread} ...${noteProps('group', g.id)} />
        </div>`)}
        <p class="muted small pad-x"><b>Grupp</b> = främst knuten till en plats (grön ring). <b>Aktör</b> = har ett större uppdrag, t.ex. en organisation eller ett nätverk (ljusblå ring).</p>
        ${handled.length > 0 && html`<h3 class="todo-title">Behandlade (${handled.length})</h3>
          <p class="muted small pad-x">Byt kategori när som helst – det hamnar i historiken.</p>
          ${handled.map((g) => html`<div class="ed-item" key=${g.id}>
            <div class="ed-handled">
              <a href=${'#/grupp/' + g.id}><span class=${'group-ring small' + (g.verified_at ? ' verified' : '') + (g.actor ? ' actor' : '')}><${Avatar} src=${g.avatar_url} name=${g.name} size=${36} /></span></a>
              <span class="row-main"><a href=${'#/grupp/' + g.id}><strong>${g.name}</strong></a>
                <small class="muted">${g.verified_at ? `${CATEGORY[categoryOf(g)]} · verifierad ${timeAgo(g.verified_at)}` : `Inte verifierad · lät bli ${timeAgo(g.verify_skipped_at)}`}</small></span>
              <select aria-label=${'Kategori för ' + g.name} value=${categoryOf(g)} onChange=${(e) => act(() => api.reviewGroup(g.id, e.target.value), `${g.name}: ${CATEGORY[e.target.value].toLowerCase()}`)}>
                ${Object.entries(CATEGORY).map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
            </div>
            <${EditorThread} ...${noteProps('group', g.id)} />
          </div>`)}`}`}
      ${kind === 'anmalningar' && html`
        <ol class="steps-list"><li>Öppna det som anmälts.</li><li>Ta bort det om det bryter mot villkoren (via ··· eller längst ner på sidan).</li><li>Bocka av det här.</li></ol>
        ${items.filter((r) => !r.done_at).length ? items.filter((r) => !r.done_at).map(report) : html`<p class="empty">Inga anmälningar att gå igenom.</p>`}
        ${items.some((r) => r.done_at) && html`<button class="link small pad-x" onClick=${() => setShowDone((x) => !x)}>${showDone ? 'Dölj' : 'Visa'} avbockade (${items.filter((r) => r.done_at).length})</button>
          ${showDone && items.filter((r) => r.done_at).map(report)}`}`}
      ${kind === 'admin' && html`
        ${!items.length && html`<p class="empty">Ingen väntar på att bli admin.</p>`}
        ${items.map((r) => html`<div class="ed-item" key=${r.id}>
          <p><a href=${'#/profil/' + r.user_id}><strong>${r.user?.name || 'Någon'}</strong></a> vill bli admin för <a href=${'#/grupp/' + r.group_id}><strong>${r.group?.name || 'gruppen'}</strong></a>
            <small class="block">”${r.message}”</small><small class="muted">${timeAgo(r.created_at)}</small></p>
          <div class="btnrow"><button class="btn primary small" onClick=${() => act(() => api.decideAdminRequest(r.id, true), `${r.user?.name} får bekräfta och blir sedan admin`)}>Godkänn</button>
            <button class="btn small" onClick=${() => act(() => api.decideAdminRequest(r.id, false), 'Avslaget')}>Avslå</button></div>
          <${EditorThread} ...${noteProps('admin_request', r.id)} />
        </div>`)}`}
      <section class="history-sec">
        <h3 class="todo-title">Historik</h3>
        ${!log.length ? html`<p class="muted small pad-x">Inget har hänt här än.</p>` : html`<div class="fb-list ed-history">${(() => {
          // Diskussionen visas en gång per punkt: ovan om punkten finns i listan, annars under den senaste raden i historiken.
          const seen = new Set([...items.map((x) => x.id), ...(kind === 'grupper' ? handled.map((g) => g.id) : [])]);
          return log.map((l) => {
          const nk = logNoteKind(l.action), chip = logChip(l);
          const showThread = nk && l.target_id && !seen.has(l.target_id);
          if (nk && l.target_id) seen.add(l.target_id);
          const n = (notes.data || []).filter((x) => x.target_id === l.target_id && x.target_kind === nk).length;
          return html`<article key=${l.id} class=${'fb-card ed-hist' + (l.reverted_at ? ' reverted' : '')}>
            <span class="fb-meta"><${Avatar} src=${l.actor?.avatar_url} name=${l.actor?.name || 'Redaktionen'} size=${20} /> ${l.actor?.name || 'Redaktionen'} · ${timeAgo(l.created_at)}
              ${chip && html` <span class=${'fb-status ed-chip ' + chip[0]}>${chip[1]}</span>`}</span>
            <strong class="fb-title">${l.summary.replace(/^./, (m) => m.toUpperCase())}</strong>
            ${l.reverted_at && html`<small class="notice">Ångrat av ${l.reverter?.name || '?'} ${timeAgo(l.reverted_at)}</small>`}
            ${reversible(l) && html`<button class="link small ed-undo" onClick=${() => revert(l)}>Ångra</button>`}
            ${showThread ? html`<${EditorThread} ...${noteProps(nk, l.target_id)} />`
              : n > 0 && html`<small class="muted"><${Icon} name="chat" size=${13} /> ${plural(n, 'kommentar', 'kommentarer')} – se ${items.some((x) => x.id === l.target_id) || (kind === 'grupper' && handled.some((g) => g.id === l.target_id)) ? 'ovan' : 'den senaste raden om samma sak'}</small>`}
          </article>`;
        }); })()}</div>`}
      </section>`}
  </div>`;
}

// ---------- Finansiering: det man behöver göra (som förut i checklistan), i en egen grupp överst ----------
function FinanceGroup() {
  const pl = useMyPledges();
  const ended = useAsync(() => api.settlePledges().then(() => api.myEndedFundraisers()), []);
  const apps = useAsync(() => api.listTodos(), []);
  const [open, setOpen] = useState(() => { try { return sessionStorage.getItem('notif-fin') !== 'stängd'; } catch { return true; } });
  const toggle = () => setOpen((x) => { try { sessionStorage.setItem('notif-fin', x ? 'stängd' : 'öppen'); } catch {} return !x; });
  const due = (pl || []).filter((x) => x.post.pledge_state === 'collect');
  const toPay = due.filter((x) => !x.paid_at), paid = due.filter((x) => x.paid_at);
  const decide = ended.data || [];
  const all = apps.data || [];
  const toDecideApps = all.filter((x) => x.status === 'applied');
  const toPayOut = all.filter((x) => x.status === 'granted');
  const n = toPay.length + decide.length + toDecideApps.length + toPayOut.length;
  if (!n && !paid.length) return null;
  async function markPledge(x, on) {
    if (on && !confirm(`Har du swishat ${fmtKr(x.amount)} till ${x.post.swish}?`)) return;
    if (await attempt(() => api.setPledgePaid(x.post_id, on), on ? 'Tack! Markerat som betalt' : 'Ångrat')) { pledgesChanged(); refreshBadges(); }
  }
  async function payOut(x) {
    if (!confirm(`Har du skickat ${fmtKr(x.applied_amount)} till ${x.group?.name || x.author.name}?`)) return;
    if (await attempt(() => api.markPaid(x.id), 'Markerat som utbetalt')) { refreshBadges(); apps.reload(); }
  }
  const pledgeItem = (x) => html`<label class=${'todo' + (x.paid_at ? ' done' : '')} key=${x.post_id}>
    <input type="checkbox" checked=${!!x.paid_at} onChange=${(e) => { const on = e.target.checked; e.target.checked = !!x.paid_at; markPledge(x, on); }} />
    <span>Swisha <strong>${fmtKr(x.amount)}</strong> till <strong>${x.post.swish}</strong>${x.post.swish_name ? ` (${x.post.swish_name})` : ''}
      <small>För <a href=${'#/post/' + x.post.id}>”${swishNote(x.post.caption)}”</a>${x.post.group ? ` · ${x.post.group.name}` : ` · ${x.post.author?.name || ''}`}</small>
      ${!x.paid_at && html`<small class="muted">Märk betalningen ”${swishNote(x.post.caption)}”. Bocka i när du har swishat.</small>`}</span>
  </label>`;
  return html`<section class=${'notif-group' + (open ? ' open' : '')}>
    <button class="notif-group-head" aria-expanded=${open} onClick=${toggle}>
      <span class="ed-ico"><${Icon} name="coin" size=${20} /></span>
      <span class="ed-main"><strong>Finansiering</strong><small>${n ? plural(n, 'sak', 'saker') + ' att göra' : 'Allt är klart'}</small></span>
      ${n > 0 && html`<span class="ed-n">${n}</span>`}<span class="chev" aria-hidden="true">${open ? '▾' : '▸'}</span>
    </button>
    ${open && html`<div class="notif-group-body">
      ${decide.map((p) => html`<a class="todo" key=${p.id} href=${'#/post/' + p.id}><span class="todo-dot" aria-hidden="true"></span>
        <span>Tiden är ute för <strong>”${swishNote(p.caption)}”</strong> – ${fmtKr(p.pledged_total)} av ${fmtKr(p.amount)} (${p.amount ? Math.round((p.pledged_total / p.amount) * 100) : 0} %)
          <small class="muted">Öppna för att samla in ändå, förlänga eller avbryta</small></span></a>`)}
      ${toPay.map(pledgeItem)}
      ${toDecideApps.map((x) => html`<a class="todo" key=${x.id} href=${'#/post/' + x.post.id}><span class="todo-dot" aria-hidden="true"></span>
        <span><strong>${x.group?.name || x.author.name}</strong> söker ${fmtKr(x.applied_amount)}<small class="muted">Öppna inlägget för att bevilja eller avslå</small></span></a>`)}
      ${toPayOut.map((x) => html`<label class="todo" key=${x.id}><input type="checkbox" checked=${false} onChange=${(e) => { e.target.checked = false; payOut(x); }} />
        <span>Betala ut <strong>${fmtKr(x.applied_amount)}</strong> till <strong>${x.group?.name || x.author.name}</strong>: ${x.payout?.replace(/^(Swish|Bankkonto):\s*/, '') || '(uppgift saknas)'}</span></label>`)}
      ${paid.length > 0 && html`<details class="done-list"><summary class="muted small">Betalt (${paid.length})</summary>${paid.map(pledgeItem)}</details>`}
    </div>`}
  </section>`;
}

// ---------- Notiser: liknande notiser slås ihop ("Anna och 3 till gillade ditt inlägg"), nya överst, äldre i omgångar ----------
const MERGE = new Set(['like', 'rsvp', 'pledge', 'verify']);
function groupNotifications(list) {
  const out = [], byKey = new Map();
  for (const x of list) {
    const key = MERGE.has(x.kind) && x.actor ? `${x.kind}|${x.post_id || x.group_id || x.link}|${x.body.replace(/\d[\d\s]*kr/, '')}` : x.id;
    const g = byKey.get(key);
    if (g) { if (x.actor && !g.actors.some((a) => a.id === x.actor.id)) g.actors.push(x.actor); g.read = g.read && x.read; continue; }
    const item = { ...x, actors: x.actor ? [x.actor] : [] };
    byKey.set(key, item); out.push(item);
  }
  return out;
}
const names = (as) => as.length === 1 ? as[0].name : as.length === 2 ? `${as[0].name} och ${as[1].name}` : `${as[0].name} och ${as.length - 1} till`;
const PAGE = 30;

export function Notifications() {
  const s = useStore();
  const [shown, setShown] = useState(PAGE);
  const n = useAsync(async () => {
    const list = await api.listNotifications();
    api.markNotificationsRead().then(refreshBadges);
    return list;
  }, []);
  const items = groupNotifications(n.data || []);
  const fresh = items.filter((x) => !x.read), older = items.filter((x) => x.read);
  const row = (x) => html`<a key=${x.id} class=${'row notif' + (x.read ? '' : ' unread')}
    href=${x.link ? x.link : x.post_id ? '#/post/' + x.post_id : x.group_id ? '#/grupp/' + x.group_id : '#/'}>
    ${x.actors.length ? html`<span class=${'notif-avatars' + (x.actors.length > 1 ? ' multi' : '')}>${x.actors.slice(0, 2).map((a) => html`<${Avatar} key=${a.id} src=${a.avatar_url} name=${a.name} size=${x.actors.length > 1 ? 30 : 40} />`)}</span>`
      : html`<span class="avatar sys">★</span>`}
    <span class="row-main"><span>${x.actors.length > 0 && html`<strong>${names(x.actors)}</strong> `}${plainText(x.body)}</span>
      <small class="muted">${timeAgo(x.created_at)}</small></span></a>`;
  return html`<div class="page">
    <${Header} title="Notiser" back />
    ${s.me.is_editor && html`<${EditorBanners} />`}
    <${FinanceGroup} />
    ${n.loading && !n.data ? html`<${Loading} />` : n.error ? html`<${ErrorBox} error=${n.error} />`
      : !items.length ? html`<p class="empty">Inga notiser än. Här hamnar svar, gillningar, omnämnanden och beslut.</p>`
      : html`
        ${fresh.length > 0 && html`<div class="label pad-x">Nytt</div><div class="list">${fresh.map(row)}</div>`}
        ${older.length > 0 && html`${fresh.length > 0 && html`<div class="label pad-x">Tidigare</div>`}<div class="list">${older.slice(0, shown).map(row)}</div>
          ${older.length > shown && html`<button class="link small pad-x load-older" onClick=${() => setShown((k) => k + PAGE)}>Visa äldre</button>`}`}
        <p class="muted small pad-x notif-foot">Lästa notiser rensas bort efter 60 dagar.</p>`}
    ${s.me.is_editor && html`<a class="link small pad-x" href="#/redaktion">Redaktionens listor och historik ›</a>`}
  </div>`;
}

const dayLabel = (iso) => {
  const d = new Date(iso), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Idag';
  if (d.toDateString() === y.toDateString()) return 'Igår';
  return d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long' });
};
const clock = (iso) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });

// Reaktioner på meddelanden: tryck på en bubbla för hjärta eller tumme upp – + öppnar telefonens emojitangentbord (dubbeltryck ger ett hjärta).
// Reaktionerna visas under bubblan; tryck på en för att lägga till eller ta bort din egen.
const QUICK = ['❤️', '👍'];
// Första emojin i det man skrivit (telefonens emojitangentbord), annars null.
function firstEmoji(text) {
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('sv', { granularity: 'grapheme' }).segment(text)].map((x) => x.segment) : [...text];
  return parts.find((g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)) || null;
}
function Bubble({ kind, m, mine, tail }) {
  const me = state.me?.id;
  const [open, setOpen] = useState(false);
  const [typing, setTyping] = useState(false);   // + öppnar telefonens tangentbord för valfri emoji
  const [rs, setRs] = useState(m.reactions || []);
  const wrap = useRef();
  const emojiInput = useRef();   // fokuseras direkt i trycket, annars öppnar iPhone inte tangentbordet
  useEffect(() => setRs(m.reactions || []), [m.reactions]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!wrap.current?.contains(e.target)) { setOpen(false); setTyping(false); } };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  async function toggle(emoji) {
    const has = rs.some((r) => r.user_id === me && r.emoji === emoji);
    const before = rs;
    setRs(has ? rs.filter((r) => !(r.user_id === me && r.emoji === emoji)) : [...rs, { user_id: me, emoji }]);
    setOpen(false); setTyping(false);
    try { await api.react(kind, m.id, emoji, !has); } catch (e) { setRs(before); toast(e.message); }
  }
  const groups = [];
  for (const r of rs) {
    let g = groups.find((x) => x.emoji === r.emoji);
    if (!g) groups.push(g = { emoji: r.emoji, n: 0, mine: false });
    g.n++; if (r.user_id === me) g.mine = true;
  }
  return html`<div class=${'bubble-row' + (mine ? ' mine' : '')}>
    <div class="bubble-wrap" ref=${wrap}>
      ${open && html`<div class="react-picker" role="menu" aria-label="Reagera">
        ${QUICK.map((e) => html`<button type="button" role="menuitem" key=${e}
          class=${rs.some((r) => r.user_id === me && r.emoji === e) ? 'on' : ''} onClick=${() => toggle(e)} aria-label=${`Reagera med ${e}`}>${e}</button>`)}
        <input ref=${emojiInput} class=${'react-input' + (typing ? '' : ' hidden')} enterkeyhint="done" aria-label="Välj en emoji med tangentbordet" placeholder="🙂"
          onInput=${(e) => { const em = firstEmoji(e.target.value); if (em) toggle(em); else e.target.value = ''; }} />
        ${!typing && html`<button type="button" class="react-more" aria-label="Annan emoji" title="Annan emoji – öppnar tangentbordet"
          onClick=${() => { setTyping(true); emojiInput.current?.focus(); }}>+</button>`}
      </div>`}
      <div class=${'bubble' + (tail ? ' tail' : '') + (m.pending ? ' pending' : '')} title="Tryck för att reagera" onClick=${() => !m.pending && setOpen((o) => !o)} onDblClick=${(e) => { e.preventDefault(); if (!m.pending) toggle('❤️'); }}>${linkify(m.body)}</div>
      ${groups.length > 0 && html`<div class="reactions">${groups.map((g) => html`<button type="button" key=${g.emoji} class=${'react-chip' + (g.mine ? ' on' : '')}
        onClick=${() => toggle(g.emoji)} aria-label=${`${g.emoji} ${g.n}${g.mine ? ', du har reagerat' : ''}`}>${g.emoji}${g.n > 1 ? html`<span>${g.n}</span>` : ''}</button>`)}</div>`}
    </div>
  </div>`;
}

let inboxCache = { c: null, ch: null };   // listan visas direkt nästa gång, och hämtas om i bakgrunden
export function Inbox() {
  const s = useStore();
  const c0 = useAsync(() => api.listConversations(), []);
  const ch0 = useAsync(() => api.listChats(), []);
  if (c0.data) inboxCache.c = c0.data;
  if (ch0.data) inboxCache.ch = ch0.data;
  const c = { ...c0, data: c0.data || inboxCache.c };
  const ch = { ...ch0, data: ch0.data || inboxCache.ch };
  // Alla samtal i en lista, senaste först: två personer (som förut) och samtal med flera eller med en hel grupp.
  const rows = [
    ...(c.data || []).map((x) => ({ key: 'u' + x.user.id, at: x.last.created_at, href: '#/meddelanden/' + x.user.id, unread: x.unread, muted: false,
      avatar: html`<${Avatar} src=${x.user.avatar_url} name=${x.user.name} size=${52} />`, title: x.user.name,
      snippet: `${x.last.from_id === s.me.id ? 'Du: ' : ''}${x.last.body}` })),
    ...(ch.data || []).map((x) => ({ key: 'c' + x.id, at: x.last_message_at, href: '#/samtal/' + x.id, unread: x.unread, muted: x.muted,
      avatar: x.group_id ? html`<span class="chat-av group"><${Avatar} src=${x.group_avatar} name=${x.group_name} size=${52} /></span>` : html`<span class="chat-av many"><${Avatar} name=${x.title || x.member_names || 'Samtal'} size=${52} /></span>`,
      title: x.group_id ? x.group_name : x.title || x.member_names || 'Samtal',
      snippet: x.last_body ? `${x.last_from === s.me.id ? 'Du' : (x.last_from_name || '').split(' ')[0]}: ${x.last_body}` : `${x.member_count} deltagare`,
      sub: x.group_id ? 'Hela gruppen' : null })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const loading = (c.loading && !c.data) || (ch.loading && !ch.data);
  return html`<div class="page">
    <${Header} title="Meddelanden" back right=${html`<a class="iconbtn" href="#/meddelanden/ny" aria-label="Nytt meddelande"><${Icon} name="edit" /></a>`} />
    ${loading ? html`<${Loading} />` : c.error ? html`<${ErrorBox} error=${c.error} />`
      : rows.length === 0 ? html`<div class="empty">
          <p>Inga meddelanden än.</p><a class="btn primary" href="#/meddelanden/ny">Skriv ett meddelande</a></div>`
      : html`<div class="list">${rows.map((x) => html`<a key=${x.key} class=${'row convo' + (x.unread && !x.muted ? ' unread' : '')} href=${x.href}>
          ${x.avatar}
          <span class="row-main"><strong>${x.title}${x.sub && html` <small class="chat-kind">${x.sub}</small>`}</strong>
            <small class="snippet">${x.snippet.replace(/\s+/g, ' ')}</small></span>
          <span class="convo-side"><small class="muted">${timeAgo(x.at)}</small>
            ${x.muted ? html`<span class="muted-ico" title="Notiser avstängda"><${Icon} name="bellOff" size=${16} /></span>`
              : x.unread > 0 && html`<span class="unread-dot" aria-label=${`${x.unread} olästa`}></span>`}</span>
        </a>`)}</div>`}
  </div>`;
}

export function Thread({ userId }) {
  const s = useStore();
  const u = useAsync(() => api.getUser(userId), [userId]);
  const t = useAsync(() => api.getThread(userId), [userId]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState([]);   // skickade men inte bekräftade – visas direkt
  const end = useRef();
  const count = (t.data?.length ?? 0) + pending.length;
  useEffect(() => { if (count) { end.current?.scrollIntoView({ block: 'end' }); refreshBadges(); } }, [count]);   // bara när det kommit något nytt
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) t.reload(); }, 15000); return () => clearInterval(i); }, [userId]); // hämtar nya meddelanden då och då
  async function send(e) {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    const text = body;
    setBody(''); setPending((p) => [...p, { id: 'p' + Date.now(), from_id: s.me.id, to_id: userId, body: text, created_at: new Date().toISOString(), pending: true }]);
    if (await attempt(() => api.sendMessage(userId, text))) await t.reload(); else setBody(text);
    setPending([]);
  }
  const user = u.data;
  const msgs = [...(t.data || []), ...pending];
  return html`<div class="page chat">
    <header class="topbar">
      <div class="topbar-side"><button class="iconbtn" aria-label="Tillbaka" onClick=${() => goBack('/meddelanden')}><${Icon} name="back" /></button></div>
      <a class="chat-title" href=${'#/profil/' + userId}>${user && html`<${Avatar} src=${user.avatar_url} name=${user.name} size=${30} />`}<strong>${user?.name || ''}</strong></a>
      <div class="topbar-side right"></div>
    </header>
    <div class="bubbles">
      ${t.loading && !t.data ? html`<${Loading} />` : msgs.length === 0 && user ? html`<div class="chat-start">
          <${Avatar} src=${user.avatar_url} name=${user.name} size=${72} /><strong>${user.name}</strong>
          <small class="muted">Skriv det första meddelandet.</small></div>` : null}
      ${msgs.map((m, i) => {
        const mine = m.from_id === s.me.id;
        const prev = msgs[i - 1], next = msgs[i + 1];
        const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
        const lastInRun = !next || next.from_id !== m.from_id || new Date(next.created_at) - new Date(m.created_at) > 5 * 60e3;
        return html`<${'div'} key=${m.id}>
          ${newDay && html`<div class="day">${dayLabel(m.created_at)}</div>`}
          <${Bubble} kind="dm" m=${m} mine=${mine} tail=${lastInRun} />
          ${lastInRun && html`<div class=${'stamp' + (mine ? ' mine' : '')}>${clock(m.created_at)}</div>`}
        <//>`;
      })}
      <div ref=${end}></div>
    </div>
    <form class="composer" onSubmit=${send}>
      <textarea rows="1" value=${body} placeholder="Meddelande…" aria-label="Meddelande"
        onInput=${(e) => { setBody(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; }}
        onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
      <button class="send" disabled=${!body.trim() || busy}>Skicka</button>
    </form>
  </div>`;
}

export function NewMessage() {
  const s = useStore();
  const [q, setQ] = useState('');
  const users = useAsync(() => api.listUsers(q), [q]);
  async function openGroup(g) { const id = await attempt(() => api.groupChat(g.id)); if (id) go('/samtal/' + id); }
  return html`<div class="page">
    <${Header} title="Nytt meddelande" back />
    <div class="searchbar"><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Sök efter en person" aria-label="Sök efter en person" autofocus /></div>
    ${!q.trim() && html`<div class="list">
      <a class="row" href="#/meddelanden/flera"><span class="avatar sys new-chat-ico"><${Icon} name="add" size=${22} /></span>
        <span class="row-main"><strong>Samtal med flera</strong><small class="muted">Välj personer och ge samtalet ett namn</small></span></a>
      ${s.myGroups.map((g) => html`<button class="row" key=${g.id} onClick=${() => openGroup(g)}>
        <${Avatar} src=${g.avatar_url} name=${g.name} size=${40} />
        <span class="row-main"><strong>${g.name}</strong><small class="muted">Samtal med hela gruppen</small></span></button>`)}
    </div>
    <div class="label pad-x">Personer</div>`}
    <div class="list">${(users.data || []).filter((u) => u.id !== s.me.id).map((u) => html`<${UserRow} key=${u.id} user=${u} href=${'#/meddelanden/' + u.id} />`)}</div>
  </div>`;
}

// Nytt samtal med flera: bocka i personer, ge ett namn om man vill.
export function NewChat() {
  const s = useStore();
  const [q, setQ] = useState('');
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState([]);
  const users = useAsync(() => api.listUsers(q), [q]);
  const toggle = (u) => setPicked((xs) => (xs.some((x) => x.id === u.id) ? xs.filter((x) => x.id !== u.id) : [...xs, u]));
  async function create() {
    const id = await attempt(() => api.createChat(title, picked.map((u) => u.id)));
    if (id) go('/samtal/' + id);
  }
  return html`<div class="page">
    <${Header} title="Samtal med flera" back />
    <div class="pad form">
      <label>Namn på samtalet <small class="muted">(valfritt)</small><input value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="T.ex. Odlingsgänget" /></label>
      ${picked.length > 0 && html`<div class="tag-input">${picked.map((u) => html`<span class="chip on" key=${u.id}>${u.name}<button type="button" aria-label=${`Ta bort ${u.name}`} onClick=${() => toggle(u)}>×</button></span>`)}</div>`}
      <button class="btn primary block" disabled=${!picked.length} onClick=${create}>Starta samtalet${picked.length ? ` (${picked.length + 1} personer)` : ''}</button>
    </div>
    <div class="searchbar"><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Sök efter personer" aria-label="Sök efter personer" /></div>
    <div class="list">${(users.data || []).filter((u) => u.id !== s.me.id).map((u) => html`<label class="row pick" key=${u.id}>
      <${Avatar} src=${u.avatar_url} name=${u.name} size=${40} /><span class="row-main"><strong>${u.name}</strong></span>
      <input type="checkbox" checked=${picked.some((x) => x.id === u.id)} onChange=${() => toggle(u)} /></label>`)}</div>
  </div>`;
}

// Ett samtal med flera eller med en hel grupp. Klockan uppe till höger stänger av eller slår på notiserna.
export function ChatView({ chatId }) {
  const s = useStore();
  const t = useAsync(() => api.getChat(chatId), [chatId]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [muted, setMuted] = useState(null);
  const [pending, setPending] = useState([]);
  const end = useRef();
  const count = (t.data?.messages.length ?? 0) + pending.length;
  useEffect(() => { if (count) { end.current?.scrollIntoView({ block: 'end' }); refreshBadges(); } }, [count]);
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) t.reload(); }, 15000); return () => clearInterval(i); }, [chatId]);
  const chat = t.data;
  const isMuted = muted ?? chat?.muted ?? false;
  async function send(e) {
    e?.preventDefault();
    if (!body.trim() || busy) return;
    const text = body;
    setBody(''); setPending((p) => [...p, { id: 'p' + Date.now(), from_id: s.me.id, body: text, created_at: new Date().toISOString(), pending: true }]);
    if (await attempt(() => api.sendChatMessage(chatId, text))) await t.reload(); else setBody(text);
    setPending([]);
  }
  async function toggleMute() {
    const next = !isMuted;
    setMuted(next);
    if (!(await attempt(() => api.setChatMuted(chatId, next), next ? 'Notiser avstängda för samtalet' : 'Notiser påslagna'))) setMuted(!next);
    refreshBadges();
  }
  const title = chat ? (chat.group ? chat.group.name : chat.title || chat.members.filter((m) => m.id !== s.me.id).map((m) => m.name.split(' ')[0]).join(', ')) : '';
  const msgs = [...(chat?.messages || []), ...pending];
  return html`<div class="page chat">
    <header class="topbar">
      <div class="topbar-side"><button class="iconbtn" aria-label="Tillbaka" onClick=${() => goBack('/meddelanden')}><${Icon} name="back" /></button></div>
      <${chat?.group ? 'a' : 'span'} class="chat-title" href=${chat?.group ? '#/grupp/' + chat.group.id : undefined}>
        ${chat?.group ? html`<${Avatar} src=${chat.group.avatar_url} name=${chat.group.name} size=${30} />` : chat && html`<${Avatar} name=${title} size=${30} />`}
        <span class="chat-title-text"><strong>${title}</strong>${chat && html`<small class="muted">${chat.group ? 'Hela gruppen' : `${chat.members.length} deltagare`}</small>`}</span><//>
      <div class="topbar-side right">${chat && html`<button class=${'iconbtn' + (isMuted ? ' muted-on' : '')} onClick=${toggleMute}
        aria-pressed=${isMuted} aria-label=${isMuted ? 'Slå på notiser för samtalet' : 'Stäng av notiser för samtalet'} title=${isMuted ? 'Notiser avstängda – tryck för att slå på' : 'Tryck för att stänga av notiser'}>
        <${Icon} name=${isMuted ? 'bellOff' : 'bell'} /></button>`}</div>
    </header>
    <div class="bubbles">
      ${t.loading && !t.data ? html`<${Loading} />` : t.error ? html`<${ErrorBox} error=${t.error} />`
        : msgs.length === 0 ? html`<div class="chat-start"><strong>${title}</strong><small class="muted">${chat.group ? 'Alla i gruppen ser det som skrivs här.' : 'Skriv det första meddelandet.'}</small></div>` : null}
      ${msgs.map((m, i) => {
        const mine = m.from_id === s.me.id;
        const prev = msgs[i - 1], next = msgs[i + 1];
        const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
        const firstInRun = !prev || prev.from_id !== m.from_id || newDay;
        const lastInRun = !next || next.from_id !== m.from_id || new Date(next.created_at) - new Date(m.created_at) > 5 * 60e3;
        return html`<${'div'} key=${m.id}>
          ${newDay && html`<div class="day">${dayLabel(m.created_at)}</div>`}
          ${!mine && firstInRun && html`<div class="bubble-name">${m.from?.name || 'Borttagen användare'}</div>`}
          <${Bubble} kind="chat" m=${m} mine=${mine} tail=${lastInRun} />
          ${lastInRun && html`<div class=${'stamp' + (mine ? ' mine' : '')}>${clock(m.created_at)}</div>`}
        <//>`;
      })}
      <div ref=${end}></div>
    </div>
    ${chat && html`<form class="composer" onSubmit=${send}>
      <textarea rows="1" value=${body} placeholder="Meddelande…" aria-label="Meddelande"
        onInput=${(e) => { setBody(e.target.value); e.target.style.height = 'auto'; e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px'; }}
        onKeyDown=${(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}></textarea>
      <button class="send" disabled=${!body.trim() || busy}>Skicka</button>
    </form>`}
  </div>`;
}
