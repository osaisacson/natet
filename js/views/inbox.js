// Notiser (med Redaktionens listor och finansiering) och meddelanden (enkla, utan lästkvitton eller andra beroendeskapande finesser).
import { lang } from '../i18n.js';
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, goBack, attempt, refreshBadges, toast, state, glanced } from '../store.js';
import { Icon, VerifiedBadge, Avatar, Header, UserRow, Loading, ErrorBox, linkify, useMyPledges, pledgesChanged, swishNote, MentionField, editorDelete, chatWithAdmins, chatWithEditors } from '../ui.js';
import { FileCard, FILE_MAX } from '../editor.js';
import { fmtKr, timeAgo, plainText, panelTitle } from '../util.js';
import { LogEntry, BotThread, PanelTop, threadText } from './help.js';
import { checklistDone, checklistShown, markCheck, closeChecklist, CHECK_ITEMS } from '../checklist.js';

const KIND = { post: 'Inlägg', group: 'Grupp', user: 'Användare', feedback: 'Feedback' };
const targetHref = (r) => ({ post: '#/post/', group: '#/grupp/', user: '#/profil/', feedback: '#/feedback/' }[r.kind] + r.target_id);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// ---------- Redaktionens panel: en löpande tråd, som gruppens admintråd men med Redaktionens befogenheter ----------
// Nätet startar en tråd per grupp, anmälan och admin-förfrågan; det som hänt och Redaktionens kommentarer hamnar under.
const NOTE_KIND = { group: 'group', report: 'report', admin: 'admin_request' };
const CATEGORY = { group: 'Grupp', actor: 'Aktör', none: 'Inte godkänd' };
const categoryOf = (g) => (g.verified_at ? (g.actor ? 'actor' : 'group') : 'none');

// En rad per grupp man är admin för, till gruppens admintråd - med en kort text bara när något väntar.
function AdminBanners() {
  const t = useAsync(() => api.adminGroupsTodo(), []);
  if (!t.data?.length) return null;
  return html`<div class="ed-banners">${t.data.map((g) => html`<a class="ed-banner admin-banner" key=${g.id} href=${`#/grupp/${g.id}/admin`}>
    <span class="ed-ico"><${Avatar} src=${g.avatar_url} name=${g.name} size=${32} /></span>
    <span class="ed-main"><strong>${panelTitle(g.name)}</strong>${(g.toVerify || g.friendRequests) ? html`<small>${[g.toVerify && plural(g.toVerify, 'medlem', 'medlemmar') + ' att verifiera', g.friendRequests && plural(g.friendRequests, 'kopplingsförfrågan', 'kopplingsförfrågningar')].filter(Boolean).join(' · ')}</small>` : ''}</span>
    ${g.toVerify + (g.friendRequests || 0) > 0 && html`<span class="ed-n">${g.toVerify + (g.friendRequests || 0)}</span>`}<span class="ed-chev" aria-hidden="true">›</span></a>`)}</div>`;
}

// Startchecklistan: överst i notiserna för nya konton, med hur många som är avbockade (t.ex. 2/7).
function ChecklistBanner() {
  const s = useStore();
  const d = useAsync(() => checklistDone(s), [s.me?.id]);
  if (!checklistShown(s.me) || !d.data) return null;
  const n = CHECK_ITEMS.filter((k) => d.data[k]).length;
  if (n === CHECK_ITEMS.length) return null;
  return html`<div class="ed-banners"><a class="ed-banner" href="#/checklista">
    <span class="ed-ico"><${Icon} name="check" size=${20} /></span>
    <span class="ed-main"><strong>Checklista</strong></span>
    <span class="ed-n">${n}/${CHECK_ITEMS.length}</span><span class="ed-chev" aria-hidden="true">›</span></a></div>`;
}

// Startchecklistan som egen sida. Det mesta bockas av av sig självt; allt går att bocka av för hand.
export function Checklist() {
  const s = useStore();
  const d = useAsync(() => checklistDone(s), [s.me?.id, s.me?.home?.city, s.adminOf?.size]);
  const done = d.data || {};
  // Länka gruppens sida bara när man är admin för precis en grupp - med flera vet vi inte vilken.
  const adminGroups = (s.myGroups || []).filter((g) => g.role === 'admin');
  const myGroup = adminGroups.length === 1 ? adminGroups[0] : null;
  const items = [
    ['plats', html`Välj din plats`, html`I <a href="#/redigera-profil">din profil</a>.`],
    ['grupp', html`Skapa en grupp`, html`<a href="#/ny-grupp">Ny grupp</a>`],
    ['post', html`Lägg upp ett inlägg`, html`Tryck på det gröna plustecknet längst ner och välj vilken grupp det gäller, om någon.`],
    ['skriv', html`Skriv till någon`, html`<a href="#/meddelanden">Meddelanden</a> finns uppe till höger.`],
    ['koppling', html`Koppla din grupp till andra`, html`På ${myGroup ? html`<a href=${'#/grupp/' + myGroup.id}>gruppens sida</a>` : 'gruppens sida'}: Lägg till en koppling under Nätverk.`],
    ['zoom', html`Zooma`, html`Dra reglaget överst på startsidan för att se närmare eller längre ut.`],
    ['feedback', html`Ge feedback`, html`Nätet ägs av oss alla. <a href="#/n/feedback?ny=1" onClick=${() => markCheck(s.me.id, 'feedback')}>Säg hur det kan funka bättre</a>.`],
  ];
  const toggle = (k) => { markCheck(s.me.id, k, !done[k]); d.reload(); refreshBadges(); };
  async function close() {
    if (!confirm('Stäng checklistan för gott? Den kommer inte tillbaka.')) return;
    closeChecklist(s.me.id); await refreshBadges(); go('/notiser');
  }
  const n = CHECK_ITEMS.filter((k) => done[k]).length;
  return html`<div class="page">
    <${Header} title="Startchecklista" back />
    <div class="pad checklist">
      <p class="muted small">${n}/${items.length} klara</p>
      <ol class="check-list">${items.map(([k, title, text]) => html`<li key=${k} class=${done[k] ? 'done' : ''}>
        <button type="button" class="check-box" role="checkbox" aria-checked=${!!done[k]} aria-label=${done[k] ? 'Klar' : 'Bocka av'} onClick=${() => toggle(k)}>${done[k] ? '✓' : ''}</button>
        <span><strong>${title}</strong><small>${text}</small></span></li>`)}</ol>
      <div class="label">Tips</div>
      <ul class="check-tips">
        <li>Du kan välja vilka som kan se varje inlägg, så man kan om man vill använda Nätet för hyfsat intern info.</li>
        <li>Gruppens sida (natet.org/gruppens-namn) är tänkt att också kunna funka som en gratis hemsida. Kolla hur den ser ut i browser och <a href="#/n/feedback?ny=1">säg till</a> om något annat behövs som kan göra den mer användbar.</li>
      </ul>
      <p class="muted small check-auto">Stegen bockas av av sig själva när du gjort dem.</p>
      <button type="button" class="btn small check-close" onClick=${close}>Stäng checklistan för gott</button>
    </div>
  </div>`;
}

// Bannern överst i notiserna - syns alltid för Redaktionen.
function EditorBanner() {
  const t = useAsync(() => api.editorTodos(), []);
  const n = t.data ? t.data.groupsToVerify.length + t.data.reports.filter((r) => !r.done_at).length + t.data.adminRequests.length : 0;
  return html`<div class="ed-banners"><a class="ed-banner" href="#/redaktion">
    <span class="ed-ico"><${Icon} name="verified" size=${20} /></span>
    <span class="ed-main"><strong>Redaktionens panel</strong></span>
    ${n > 0 && html`<span class="ed-n">${n}</span>`}<span class="ed-chev" aria-hidden="true">›</span></a></div>`;
}

// Märket på en rad i historiken: vad som blev resultatet.
function logChip(l) {
  const t = l.summary;
  if (l.action === 'group_removed') return ['removed', 'Borttagen'];
  if (l.action.startsWith('group_')) {
    if (l.action === 'group_badge') return /tog bort/.test(t) ? ['none', 'Inte verifierad'] : ['ok', '✓ Verifierad'];
    if (/tog bort (verifieringen|godkännandet)/.test(t)) return ['none', 'Inte godkänd'];
    if (/lät bli/.test(t)) return ['wait', 'Inte nu'];
    if (/aktör/.test(t)) return ['actor', '✓ Aktör'];
    return ['ok', '✓ Grupp'];
  }
  if (l.action === 'report_done') return ['ok', '✓ Avbockad'];
  if (l.action === 'admin_request') return [/godk/.test(t) ? 'ok' : 'none', /godk/.test(t) ? '✓ Godkänd' : 'Avslagen'];
  if (l.action.startsWith('delete_')) return ['removed', 'Borttagen'];
  return null;
}

export function EditorList({ id }) {
  const s = useStore();
  const b = useAsync(() => api.editorBoard(), []);
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState('');
  // En länk till en viss tråd (t.ex. från en notis) skrollar dit och markerar den.
  useEffect(() => { if (id && b.data) document.getElementById('th-' + id)?.scrollIntoView({ block: 'center' }); }, [id, !!b.data]);
  const head = html`<${Header} title="Redaktionens panel" back />`;
  if (!s.me.is_editor) return html`<div class="page">${head}<p class="empty">Bara för Redaktionen.</p></div>`;
  if (b.loading && !b.data) return html`<div class="page">${head}<${Loading} /></div>`;
  if (b.error) return html`<div class="page">${head}<${ErrorBox} error=${b.error} /></div>`;
  const d = b.data;
  const reload = () => { b.reload(); refreshBadges(); };
  const act = (key, fn, msg) => async () => { setBusy(key); if (await attempt(fn, msg)) reload(); setBusy(null); };
  const kids = {}, about = {};
  for (const c of d.notes) { if (c.parent_id) (kids[c.parent_id] ||= []).push(c); else (about[c.target_id] ||= []).push(c); }
  const opsFor = (nk, tid) => ({
    reply: (body, parentId) => api.addEditorNote(nk, tid, body, parentId),
    update: (nid, body) => api.updateEditorNote(nid, body),
    remove: (nid) => api.deleteEditorNote(nid),
    canRemove: (c) => c.author?.id === s.me.id,
  });

  // En tråd per grupp, anmälan och admin-förfrågan: vad Nätet skriver och det man kan göra - det troligaste först (förvalt).
  // Färgen på valet: ok (grönt), warn (gult), danger (rött), annars neutralt.
  const threads = [];
  for (const g of d.groups) {
    const todo = !g.verified_at && !g.verify_skipped_at;
    const own = (t) => (g.self_type === t ? ' (deras val)' : '');
    const review = (v, msg) => act(g.id, () => api.reviewGroup(g.id, v), msg);
    threads.push({ id: g.id, nk: 'group', at: g.created_at, name: g.name, href: '#/grupp/' + g.id, todo,
      text: todo ? 'är ny och vill bli godkänd.' : '',
      status: (g.verified_at ? (g.actor ? 'Godkänd aktör' : 'Godkänd grupp') : 'Inte godkänd (Inte nu)') + (g.speaks_verified_at ? ' · Verifierad' : ''),
      statusIcon: g.speaks_verified_at ? 'verified' : null,
      actions: [
        ...(todo ? [['Godkänn som grupp' + own('group'), review('group', `${g.name} är godkänd`), 'ok'],
          ['Godkänn som aktör' + own('actor'), review('actor', `${g.name} är godkänd som aktör`), 'ok'],
          ['Inte nu', review('skip', 'Markerad som Inte nu'), 'warn']]
          : Object.entries({ group: ['Gör till grupp'], actor: ['Gör till aktör'], none: ['Ta bort godkännandet', 'warn'] }).filter(([v]) => v !== categoryOf(g))
            .map(([v, [label, kind]]) => [label, review(v, `${g.name}: ${CATEGORY[v].toLowerCase()}`), kind])),
        // Verifiera (bocken): bara godkända grupper. Något annat än att godkänna - se texten överst.
        ...(g.verified_at ? [g.speaks_verified_at
          ? ['Ta bort verifieringen', act(g.id, () => api.setGroupSpeaks(g.id, false), `${g.name} är inte verifierad längre`), 'warn', 'verified']
          : ['Verifiera', act(g.id, () => api.setGroupSpeaks(g.id, true), `${g.name} är verifierad`), 'ok', 'verified']] : []),
        ['Skriv till gruppens admins', () => chatWithAdmins(g, `Redaktionen · ${g.name}`)],
        ['Ta bort gruppen', async () => { if (await editorDelete('group', g.id, `gruppen ${g.name} och alla dess inlägg`)) reload(); }, 'danger'],
      ] });
  }
  for (const g of d.deleted) threads.push({ id: g.id, nk: 'group', at: g.deleted_at, name: g.name, href: g.library_theme ? '#/minne/' + encodeURIComponent(g.library_theme) : null,
    todo: false, text: g.library_theme ? '- inläggen finns i Biblioteket.' : '', status: 'Borttagen', actions: [] });
  for (const r of d.reports) {
    threads.push({ id: r.id, nk: 'report', at: r.created_at, name: `${KIND[r.kind]}: ${r.target_name || 'okänt'}`, href: targetHref(r), todo: !r.done_at,
      text: `- anmäld av ${r.reporter?.name || 'okänd'}: ”${r.reason}”`, status: 'Hanterad',
      actions: [r.done_at ? ['Öppna igen', act(r.id, () => api.setReportDone(r.id, false), 'Öppnad igen'), 'warn']
        : ['Bocka av som hanterad', act(r.id, () => api.setReportDone(r.id, true), 'Avbockad'), 'ok']] });
  }
  for (const r of d.adminRequests) {
    const pending = r.status === 'pending';
    threads.push({ id: r.id, nk: 'admin', at: r.created_at, name: r.user?.name || 'Någon', href: '#/profil/' + r.user_id, todo: pending,
      text: `${pending ? 'vill bli' : 'ville bli'} admin för ${r.group?.name || 'en grupp'}: ”${r.message}”`,
      status: { approved: 'Godkänd', accepted: 'Admin nu', rejected: 'Avslagen' }[r.status] || null,
      actions: pending ? [['Godkänn', act(r.id, () => api.decideAdminRequest(r.id, true), `${r.user?.name} får bekräfta och blir sedan admin`), 'ok'],
        ['Avslå', act(r.id, () => api.decideAdminRequest(r.id, false), 'Avslaget'), 'danger']] : [] });
  }
  const ids = new Set(threads.map((t) => t.id));
  for (const t of threads) {
    t.items = [...d.log.filter((l) => l.target_id === t.id).map((l) => ({ type: 'event', at: l.created_at, l })),
      ...(about[t.id] || []).map((c) => ({ type: 'note', at: c.created_at, c }))].sort((x, y) => x.at.localeCompare(y.at));
    t.last = [t.at, ...t.items.map((x) => x.at)].filter(Boolean).sort().at(-1) || '';
  }
  // Det som väntar överst, sedan det som hänt senast. Det som inte gäller någon tråd (t.ex. borttagna inlägg) är egna rader.
  const loose = d.log.filter((l) => !ids.has(l.target_id)).map((l) => ({ id: l.id, last: l.created_at, l }));
  const textOf = (c) => threadText(c, kids);
  const needle = q.trim().toLowerCase();
  const hay = (r) => (r.l ? r.l.summary : [r.name, r.text, ...r.items.map((x) => (x.l ? x.l.summary : textOf(x.c)))].join(' ')).toLowerCase();
  const rows = [...threads, ...loose].filter((r) => !needle || hay(r).includes(needle))
    .sort((x, y) => (!!y.todo - !!x.todo) || y.last.localeCompare(x.last));
  const undoOf = (l) => (!l.reverted_at && l.action === 'report_done' ? () => confirm('Ångra?') && act(l.id, () => api.revertLog(l.id), 'Ångrat')() : null);

  return html`<div class="page feedback forum">
    ${head}
    <${PanelTop} chats=${[['Samtal med Redaktionen', () => chatWithEditors()]]} q=${q} setQ=${setQ} searchLabel="Sök i Redaktionens tråd" />
    <p class="ed-intro">Vem som helst kan starta en grupp. <strong>Godkänn</strong> en ny grupp eller aktör när ni tittat på den - då får den sin ring.${' '}
      <strong>Verifiera</strong><${VerifiedBadge} title="Verifierad" /> betyder något annat: att Redaktionen har kollat att gruppen sköts av någon som har rätt att tala för den. Då får gruppen bocken, och bara då kan dess admins publicera som gruppen.</p>
    <div class="fb-comments ed-timeline admin-timeline">
      ${rows.map((r) => r.l
        ? html`<${LogEntry} key=${r.id} l=${r.l} chip=${logChip(r.l)} />`
        : html`<${BotThread} key=${r.id} id=${r.id} at=${r.at} name=${r.name} href=${r.href} text=${r.text} status=${r.status} statusIcon=${r.statusIcon} todo=${r.todo} actions=${r.actions} busy=${busy === r.id}
            items=${r.items} kids=${kids} me=${s.me.id} ops=${opsFor(NOTE_KIND[r.nk], r.id)} reload=${reload} chipOf=${logChip} undoOf=${undoOf} highlight=${r.id === id}
            onReply=${(body) => api.addEditorNote(NOTE_KIND[r.nk], r.id, body)} />`)}
      ${!rows.length && html`<p class="muted small fb-none">${needle ? `Inget i tråden matchar ”${q.trim()}”.` : 'Här hamnar nya grupper, anmälningar och de som vill bli admin - och allt Redaktionen gör med dem.'}</p>`}
    </div>
  </div>`;
}


// ---------- Finansiering: det man behöver göra (som förut i checklistan), i en egen grupp överst ----------
// Finansiering: en banner i notiserna (som Redaktionens) som leder till en egen sida med det man behöver göra.
function FinanceGroup({ page = false }) {
  const pl = useMyPledges();
  const ended = useAsync(() => api.settlePledges().then(() => api.myEndedFundraisers()), []);
  const apps = useAsync(() => api.listTodos(), []);
  const due = (pl || []).filter((x) => x.post.pledge_state === 'collect');
  const toPay = due.filter((x) => !x.paid_at), paid = due.filter((x) => x.paid_at);
  const decide = ended.data || [];
  const all = apps.data || [];
  const toDecideApps = all.filter((x) => x.status === 'applied');
  const toPayOut = all.filter((x) => x.status === 'granted');
  const n = toPay.length + decide.length + toDecideApps.length + toPayOut.length;
  if (!page) {
    if (!n) return null;
    return html`<div class="ed-banners"><a class="ed-banner" href="#/notiser/finansiering">
      <span class="ed-ico"><${Icon} name="coin" size=${20} /></span>
      <span class="ed-main"><strong>Finansiering</strong><small>${plural(n, 'sak', 'saker')} att göra</small></span>
      <span class="ed-n">${n}</span><span class="ed-chev" aria-hidden="true">›</span></a></div>`;
  }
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
  return html`<div class="page">
    <${Header} title="Finansiering" back />
    <p class="ed-intro">Det du behöver göra för insamlingar du stöttar eller har lagt upp, och för finansiering du delar ut. Bocka av när du har betalat.</p>
    ${!n && !paid.length && html`<p class="empty">Inget att göra just nu.</p>`}
    <div class="notif-group-body">
      ${decide.map((p) => html`<a class="todo" key=${p.id} href=${'#/post/' + p.id}><span class="todo-dot" aria-hidden="true"></span>
        <span>Tiden är ute för <strong>”${swishNote(p.caption)}”</strong> - ${fmtKr(p.pledged_total)} av ${fmtKr(p.amount)} (${p.amount ? Math.round((p.pledged_total / p.amount) * 100) : 0} %)
          <small class="muted">Öppna för att samla in ändå, förlänga eller avbryta</small></span></a>`)}
      ${toPay.map(pledgeItem)}
      ${toDecideApps.map((x) => html`<a class="todo" key=${x.id} href=${'#/post/' + x.post.id}><span class="todo-dot" aria-hidden="true"></span>
        <span><strong>${x.group?.name || x.author.name}</strong> söker ${fmtKr(x.applied_amount)}<small class="muted">Öppna inlägget för att bevilja eller avslå</small></span></a>`)}
      ${toPayOut.map((x) => html`<label class="todo" key=${x.id}><input type="checkbox" checked=${false} onChange=${(e) => { e.target.checked = false; payOut(x); }} />
        <span>Betala ut <strong>${fmtKr(x.applied_amount)}</strong> till <strong>${x.group?.name || x.author.name}</strong>: ${x.payout?.replace(/^(Swish|Bankkonto):\s*/, '') || '(uppgift saknas)'}</span></label>`)}
      ${paid.length > 0 && html`<details class="done-list"><summary class="muted small">Betalt (${paid.length})</summary>${paid.map(pledgeItem)}</details>`}
    </div>
  </div>`;
}
export const FinancePage = () => html`<${FinanceGroup} page />`;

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
const names = (as) => { const och = { en: 'and', uk: 'і' }[lang] || 'och', fler = { en: 'more', uk: 'інших' }[lang] || 'till'; return as.length === 1 ? as[0].name : as.length === 2 ? `${as[0].name} ${och} ${as[1].name}` : `${as[0].name} ${och} ${as.length - 1} ${fler}`; };
const PAGE = 30;

// Notiserna skrivs i databasen med appens gamla ord (forumet, n/namn, evenemang) - här får de dagens.
const notifText = (body) => plainText(body).replace(/^nämnde dig i en forumtråd/, 'nämnde dig i en diskussion').replace(/^nämnde dig i forumet/, 'nämnde dig i diskussionerna')
  .replace(/^kommer på ditt evenemang$/, 'kommer på ditt event').replace(/(”) i [no]\/([^\s:]+)/g, (_, q, slug) => q + (slug === 'feedback' ? ' i Feedback' : ''));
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
    <span class="row-main"><span>${x.actors.length > 0 && html`<strong>${names(x.actors)}</strong> `}${notifText(x.body)}</span>
      <small class="muted">${timeAgo(x.created_at)}</small></span></a>`;
  return html`<div class="page">
    <${Header} title="Notiser" back />
    <${ChecklistBanner} />
    ${s.me.is_editor && html`<${EditorBanner} />`}
    <${AdminBanners} />
    <${FinanceGroup} />
    ${n.loading && !n.data ? html`<${Loading} />` : n.error ? html`<${ErrorBox} error=${n.error} />`
      : !items.length ? html`<p class="empty">Inga notiser än.</p>`
      : html`
        ${fresh.length > 0 && html`<div class="label pad-x">Nytt</div><div class="list">${fresh.map(row)}</div>`}
        ${older.length > 0 && html`${fresh.length > 0 && html`<div class="label pad-x">Tidigare</div>`}<div class="list">${older.slice(0, shown).map(row)}</div>
          ${older.length > shown && html`<button class="link small pad-x load-older" onClick=${() => setShown((k) => k + PAGE)}>Visa äldre</button>`}`}
        <p class="muted small pad-x notif-foot">Lästa notiser rensas bort efter 60 dagar.</p>`}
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

// Reaktioner på meddelanden: tryck på en bubbla för hjärta eller tumme upp - + öppnar telefonens emojitangentbord (dubbeltryck ger ett hjärta).
// Reaktionerna visas under bubblan; tryck på en för att lägga till eller ta bort din egen.
const QUICK = ['❤️', '👍'];
// Första emojin i det man skrivit (telefonens emojitangentbord), annars null.
function firstEmoji(text) {
  const parts = typeof Intl !== 'undefined' && Intl.Segmenter ? [...new Intl.Segmenter('sv', { granularity: 'grapheme' }).segment(text)].map((x) => x.segment) : [...text];
  return parts.find((g) => /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(g)) || null;
}
// Bilder och filer i ett meddelande. De tas bort 24 timmar efter att mottagaren sett dem - ladda ner det du vill spara.
const hoursLeft = (iso) => Math.max(0, Math.ceil((new Date(iso) - Date.now()) / 36e5));
function MessageFiles({ files, mine }) {
  return html`<div class=${'msg-files' + (mine ? ' mine' : '')}>${files.map((f) => {
    if (f.deleted_at || (!f.url && !f.local)) return html`<div class="msg-file gone" key=${f.id || f.path}><${Icon} name=${/^image\//.test(f.mime || '') ? 'image' : 'file'} size=${18} />
      <span>${/^image\//.test(f.mime || '') ? 'Bilden' : f.name} togs bort efter 24 timmar</span></div>`;
    const url = f.local || f.url;
    const dl = f.url ? f.url + (f.url.includes('?') ? '&' : '?') + 'download=' + encodeURIComponent(f.name) : url;
    const when = f.expires_at ? `Tas bort om ${hoursLeft(f.expires_at)} tim` : mine ? 'Tas bort 24 tim efter att den setts' : '';
    return html`<div class="msg-file" key=${f.id || f.path}>
      ${/^image\//.test(f.mime || '') ? html`<a href=${url} target="_blank" rel="noopener"><img src=${url} alt=${f.name} loading="lazy" /></a>` : html`<${FileCard} url=${url} name=${f.name} size=${f.size} />`}
      ${!f.local && html`<span class="msg-file-meta">${when && html`<span>${when}</span>`}<a href=${dl} aria-label=${'Ladda ner ' + f.name}><${Icon} name="download" size=${15} /> Ladda ner</a></span>`}
    </div>`;
  })}</div>`;
}
// Gemet i skrivfältet: välj bilder och filer att skicka med.
function AttachButton({ files, setFiles }) {
  return html`<label class="attach" aria-label="Bifoga bild eller fil" title="Bifoga bild eller fil"><${Icon} name="clip" size=${22} />
    <input type="file" multiple hidden onChange=${(e) => {
      const picked = [...e.target.files];
      const big = picked.find((f) => f.size > FILE_MAX);
      if (big) toast(`${big.name} är för stor - högst 10 MB.`);
      setFiles([...files, ...picked.filter((f) => f.size <= FILE_MAX)].slice(0, 10));
      e.target.value = '';
    }} /></label>`;
}
// En förhandsbild per fil (skapas en gång, inte vid varje omritning).
const previews = new WeakMap();
const previewOf = (f) => { if (!previews.has(f)) previews.set(f, URL.createObjectURL(f)); return previews.get(f); };
function Attached({ files, setFiles }) {
  if (!files.length) return null;
  return html`<div class="attached">
    <div class="attached-list">${files.map((f, i) => html`<span class="attached-item" key=${i}>
      ${f.type.startsWith('image/') ? html`<img src=${previewOf(f)} alt="" />` : html`<span class="attached-name"><${Icon} name="file" size=${16} />${f.name}</span>`}
      <button type="button" aria-label=${'Ta bort ' + f.name} onClick=${() => setFiles(files.filter((_, j) => j !== i))}>×</button></span>`)}</div>
    <small class="muted">Tas bort 24 timmar efter att mottagaren sett dem. Ladda ner det du vill spara.</small>
  </div>`;
}
const pendingFiles = (files) => files.map((f) => ({ path: f.name + f.size, name: f.name, size: f.size, mime: f.type, local: previewOf(f) }));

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
        ${!typing && html`<button type="button" class="react-more" aria-label="Annan emoji" title="Annan emoji - öppnar tangentbordet"
          onClick=${() => { setTyping(true); emojiInput.current?.focus(); }}>+</button>`}
      </div>`}
      ${(m.files || []).length > 0 && html`<${MessageFiles} files=${m.files} mine=${mine} />`}
      ${m.body && html`<div class=${'bubble' + (tail ? ' tail' : '') + (m.pending ? ' pending' : '')} title="Tryck för att reagera" onClick=${() => !m.pending && setOpen((o) => !o)} onDblClick=${(e) => { e.preventDefault(); if (!m.pending) toggle('❤️'); }}>${linkify(m.body)}</div>`}
      ${!m.body && !(m.files || []).length && html`<div class="bubble pending">…</div>`}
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
      snippet: `${x.last.from_id === s.me.id ? 'Du: ' : ''}${plainText(x.last.body) || 'Bild eller fil'}` })),
    ...(ch.data || []).map((x) => ({ key: 'c' + x.id, at: x.last_message_at, href: '#/samtal/' + x.id, unread: x.unread, muted: x.muted,
      avatar: x.group_id ? html`<span class="chat-av group"><${Avatar} src=${x.group_avatar} name=${x.group_name} size=${52} /></span>` : html`<span class="chat-av many"><${Avatar} name=${x.title || x.member_names || 'Samtal'} size=${52} /></span>`,
      title: x.group_id ? x.group_name : x.title || x.member_names || 'Samtal',
      snippet: x.last_body != null ? `${x.last_from === s.me.id ? 'Du' : (x.last_from_name || '').split(' ')[0]}: ${plainText(x.last_body) || 'Bild eller fil'}` : `${x.member_count} deltagare`,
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
  const u = useAsync(() => api.getUser(userId), [userId], { key: 'user:' + userId, seed: glanced('user:' + userId) });
  const t = useAsync(() => api.getThread(userId), [userId]);
  const [body, setBody] = useState('');
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState([]);   // skickade men inte bekräftade - visas direkt
  const end = useRef();
  const count = (t.data?.length ?? 0) + pending.length;
  useEffect(() => { if (count) { end.current?.scrollIntoView({ block: 'end' }); refreshBadges(); } }, [count]);   // bara när det kommit något nytt
  useEffect(() => { const i = setInterval(() => { if (!document.hidden) t.reload(); }, 15000); return () => clearInterval(i); }, [userId]); // hämtar nya meddelanden då och då
  async function send(e) {
    e?.preventDefault();
    if ((!body.trim() && !files.length) || busy) return;
    const text = body, fs = files;
    setBody(''); setFiles([]); setBusy(true);
    setPending((p) => [...p, { id: 'p' + Date.now(), from_id: s.me.id, to_id: userId, body: text, files: pendingFiles(fs), created_at: new Date().toISOString(), pending: true }]);
    if (await attempt(() => api.sendMessage(userId, text, fs))) await t.reload(); else { setBody(text); setFiles(fs); }
    setPending([]); setBusy(false);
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
      <${Attached} files=${files} setFiles=${setFiles} />
      <${AttachButton} files=${files} setFiles=${setFiles} />
      <${MentionField} rows="1" autoGrow value=${body} onChange=${setBody} aria-label="Meddelande" toolbar
        onKeyDown=${(e) => { e.preventDefault(); send(); }} />
      <button class="send" disabled=${(!body.trim() && !files.length) || busy}>Skicka</button>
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
  const [files, setFiles] = useState([]);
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
    if ((!body.trim() && !files.length) || busy) return;
    const text = body, fs = files;
    setBody(''); setFiles([]); setBusy(true);
    setPending((p) => [...p, { id: 'p' + Date.now(), from_id: s.me.id, body: text, files: pendingFiles(fs), created_at: new Date().toISOString(), pending: true }]);
    if (await attempt(() => api.sendChatMessage(chatId, text, fs))) await t.reload(); else { setBody(text); setFiles(fs); }
    setPending([]); setBusy(false);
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
        <span class="chat-title-text"><strong>${title}</strong>${chat && html`<small class="muted">${chat.group ? 'Verifierade medlemmar' : `${chat.members.length} deltagare`}</small>`}</span><//>
      <div class="topbar-side right">${chat && html`<button class=${'iconbtn' + (isMuted ? ' muted-on' : '')} onClick=${toggleMute}
        aria-pressed=${isMuted} aria-label=${isMuted ? 'Slå på notiser för samtalet' : 'Stäng av notiser för samtalet'} title=${isMuted ? 'Notiser avstängda - tryck för att slå på' : 'Tryck för att stänga av notiser'}>
        <${Icon} name=${isMuted ? 'bellOff' : 'bell'} /></button>`}</div>
    </header>
    <div class="bubbles">
      ${t.loading && !t.data ? html`<${Loading} />` : t.error ? html`<${ErrorBox} error=${t.error} />`
        : msgs.length === 0 ? html`<div class="chat-start"><strong>${title}</strong><small class="muted">${chat.group ? 'Gruppens verifierade medlemmar och admins ser det som skrivs här.' : 'Skriv det första meddelandet.'}</small></div>` : null}
      ${msgs.map((m, i) => {
        const mine = m.from_id === s.me.id;
        const prev = msgs[i - 1], next = msgs[i + 1];
        const newDay = !prev || new Date(prev.created_at).toDateString() !== new Date(m.created_at).toDateString();
        const firstInRun = !prev || prev.from_id !== m.from_id || newDay;
        const lastInRun = !next || next.from_id !== m.from_id || new Date(next.created_at) - new Date(m.created_at) > 5 * 60e3;
        return html`<${'div'} key=${m.id}>
          ${newDay && html`<div class="day">${dayLabel(m.created_at)}</div>`}
          ${!mine && firstInRun && html`<div class="bubble-name">${m.from?.name || 'Borttagen användare'}${chat.admin_ids?.includes(m.from_id) && html`<span class="admin-tag">admin</span>`}</div>`}
          <${Bubble} kind="chat" m=${m} mine=${mine} tail=${lastInRun} />
          ${lastInRun && html`<div class=${'stamp' + (mine ? ' mine' : '')}>${clock(m.created_at)}</div>`}
        <//>`;
      })}
      <div ref=${end}></div>
    </div>
    ${chat && html`<form class="composer" onSubmit=${send}>
      <${Attached} files=${files} setFiles=${setFiles} />
      <${AttachButton} files=${files} setFiles=${setFiles} />
      <${MentionField} rows="1" autoGrow value=${body} onChange=${setBody} aria-label="Meddelande" toolbar
        onKeyDown=${(e) => { e.preventDefault(); send(); }} />
      <button class="send" disabled=${(!body.trim() && !files.length) || busy}>Skicka</button>
    </form>`}
  </div>`;
}
