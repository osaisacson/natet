// Gruppsida, projekt, gruppinställningar, ny grupp och välkomststeget.
import { html, useState, useEffect } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, refreshMe, refreshBadges, toast, showNamedUrl } from '../store.js';
import { Icon, Avatar, Header, TopIcons, AppMenu, PageAddress, useWide, SlideThumb, slideImage, PostGrid, TypedPostGrid, GroupRow, Modal, ImagePicker, Loading, ErrorBox, AddressPicker, ReportForm, MoreMenu, VerifiedBadge, GroupAvatarBadge, editorialRing, linkify, RichText, Sheet, MentionField, FollowButton, MemberButton, GroupPicker, chatWithAdmins, chatAsEditorsWithAdmins, Count } from '../ui.js';
import { prettyUrl, plainText, panelTitle } from '../util.js';
import { Comment, LogEntry, BotThread, PanelTop, threadText } from './help.js';
import { AdminRequestForm } from './roles.js';
import { MapPanel } from './map.js';
import { NetworkPanel } from './network.js';
import { EventsList, PastEvents } from './calendar.js';

// Land, region och stad för en grupp. Förslag hämtas från andra grupper.
// Var gruppen finns: adressen väljs ur en riktig adresslista, och staden (och regionen) tas därifrån.
function PlaceFields({ value, onChange }) {
  function pick(h) {
    onChange({ ...value, address: h.address, postcode: h.postcode ?? null, lat: h.lat, lng: h.lng, city: h.city || '', region: h.region || '', country: h.country || value.country || 'Sverige' });
  }
  return html`<fieldset class="field place-fields">
    <legend class="label">Var finns gruppen?</legend>
    <label>Adress<${AddressPicker} value=${value} onPick=${pick} placeholder="t.ex. Järnmalmsgatan 4, Göteborg" /></label>
    <small class="muted">${value.city ? html`Stad: <b>${value.city}</b> - från adressen.` : 'Välj adressen ur listan som kommer när du börjat skriva, då hamnar gruppen rätt på kartan.'}</small>
  </fieldset>`;
}
const placeMissing = (w) => (!w.address || !w.city ? 'Välj gruppens adress ur listan, så att staden blir rätt.' : null);

// Typ: vad gruppen främst gör. Redaktionen verifierar ändå - det här är gruppens eget val.
const SELF_TYPES = [['group', 'Grupp', 'Utför saker på plats'], ['actor', 'Aktör', 'Stöttar andra initiativ']];
function SelfType({ value, onChange }) {
  return html`<fieldset class="field self-type">
    <legend class="label">Typ</legend>
    ${SELF_TYPES.map(([v, label, sub]) => html`<label class="check" key=${v}><input type="checkbox" checked=${value === v} onChange=${(e) => onChange(e.target.checked ? v : null)} />
      <span><b>${label}</b> <span class="muted">${sub}</span></span></label>`)}
    <small class="muted">Gränsen kan vara flytande - välj det ni gör mest.</small>
  </fieldset>`;
}
const placeText = (g) => (g.address ? (g.city && !g.address.toLowerCase().includes(g.city.toLowerCase()) ? `${g.address} · ${g.city}` : g.address) : [g.city, g.region].filter(Boolean).join(', '));

export function GroupView({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id], { key: 'group:' + id });
  const posts = useAsync(() => api.listPosts({ groupId: id }), [id], { key: 'posts:group:' + id });
  useEffect(() => showNamedUrl(g.data?.handle, /^#\/grupp\/[^/?]+$/), [g.data?.handle]);
  const [hl, setHl] = useState(null); // { highlight, edit }
  const [reporting, setReporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [tab, setTab] = useState(undefined);                  // flikarna längst ner (Medlemmar öppnas från siffran överst)
  const [addingFriend, setAddingFriend] = useState(false);
  const [msgOpen, setMsgOpen] = useState(false);
  const [friendInfo, setFriendInfo] = useState(false);
  const [folkOpen, setFolkOpen] = useState(false);
  const wide = useWide();
  const all = useAsync(() => api.listGroups(), [id], { key: 'groups', keep: 60000 });   // för Lägg till vän och kartan
  const mine = useAsync(() => api.myAdminRequests(), [id]);
  // Finns inte gruppen: kanske är den borttagen och inläggen flyttade till Biblioteket.
  const gone = useAsync(() => (g.error ? api.getDeletedGroup(id) : Promise.resolve(null)), [g.error]);
  if (g.loading && !g.data) return html`<div class="page"><${Header} title="" back /><${Loading} /></div>`;
  if (g.error && gone.data) return html`<div class="page"><${Header} title=${gone.data.name} back />
    <div class="empty gone-group"><p><b>Gruppen är borttagen</b> och inläggen är flyttade till biblioteket.</p>
      ${gone.data.library_theme && html`<a class="btn primary" href=${'#/minne/' + encodeURIComponent(gone.data.library_theme)}>Till ${gone.data.library_theme} i Biblioteket</a>`}</div></div>`;
  if (g.error) return html`<div class="page"><${Header} title="" back />${gone.loading ? html`<${Loading} />` : html`<${ErrorBox} error=${g.error} />`}</div>`;
  const grp = g.data;
  const member = s.memberOf.has(id);
  const hasAdmin = grp.members.some((m) => m.role === 'admin');
  // Den som bett om att gå med syns inte i gruppen förrän en admin godkänt (verifierat) en.
  const approved = grp.members.filter((m) => m.verified || m.role === 'admin');
  // En grupp utan admin sköts av Redaktionen.
  const admin = s.adminOf.has(id) || (!hasAdmin && s.me.is_editor && !grp.locked);
  // Publikt / Privat: admins och verifierade medlemmar kan växla till det som bara gruppens verifierade medlemmar
  // och admins (och Redaktionen) ser. Publikt visar allt annat.
  const [priv, setPriv] = useState(false);
  const allPosts = posts.data || [];
  // Den valda bilden (om den finns kvar), annars första bilden i projektets första inlägg.
  const cover = (h) => (h.cover_slide_id && allPosts.flatMap((p) => (h.post_ids.includes(p.id) ? p.slides : [])).find((x) => x.id === h.cover_slide_id))
    || allPosts.find((p) => p.id === h.post_ids[0] && p.slides[0])?.slides[0];
  const coverUrl = (h) => slideImage(cover(h));
  const reload = () => { g.reload(); posts.reload(); };
  // Grupp utan admin (t.ex. hämtad från byggemenskaper.se): en ruta överst om var den kommer ifrån och hur man blir admin.
  const pending = (mine.data || []).some((r) => r.group_id === id && r.status === 'pending');

  async function join() {
    if (await attempt(() => api.joinGroup(id), `Välkommen till ${grp.name}!`)) {
      await refreshMe(); g.reload();
      if (!hasAdmin && !grp.locked) setAsking(true);   // gruppen saknar admin: fråga om man vill bli det
    }
  }

  // Karta: bara gruppen själv, om den har en plats. Nätverk: om gruppen har kopplingar.
  const linked = new Set([id, ...grp.friends.map((f) => f.id), ...(grp.friendRequests || []).map((f) => f.id)]);
  // Kartan visar bara gruppen själv (vännerna finns under Vänner och Nätverk).
  const mapGroups = grp.lat != null && grp.lng != null ? [grp] : [];
  const links = linked.size - 1;
  const adminTodo = grp.members.filter((m) => !m.verified && m.role !== 'admin').length + (grp.friendRequests || []).length;
  // Samma delar på mobilen och datorn; på bred skärm (från 1100 px) blir sidan en egen webbsida (se nedan).
  const knownMember = grp.members.some((m) => m.user.id === s.me.id && (m.verified || m.role === 'admin'));
  const canPriv = knownMember || admin;
  const isPriv = (p) => (p.visible_to || []).includes(id);
  // Upplagt av: alla, gruppens admins (även det som publicerats som gruppen), verifierade medlemmar eller allmänheten
  // (de som postat om gruppen utan att vara med). Karta, nätverk och folk räknas som upplagt av admins.
  const [by, setBy] = useState('alla');
  const adminIds = new Set(grp.members.filter((m) => m.role === 'admin').map((m) => m.user.id));
  const memberIds = new Set(approved.filter((m) => m.role !== 'admin').map((m) => m.user.id));
  const byOf = (p) => { const a = p.author?.id || p.author_id; return p.as_group || adminIds.has(a) ? 'admins' : memberIds.has(a) ? 'medlemmar' : 'allmanheten'; };
  const byOk = (p) => by === 'alla' || byOf(p) === by;
  const adminish = by === 'alla' || by === 'admins';
  const list = (!canPriv ? allPosts : allPosts.filter((p) => priv === isPriv(p))).filter(byOk);
  const bySwitch = html`<div class="by-switch" role="radiogroup" aria-label="Upplagt av"><span class="muted">Upplagt av:</span>
    ${[['alla', 'Alla'], ['admins', 'Admins'], ['medlemmar', 'Medlemmar'], ['allmanheten', 'Allmänheten']].map(([v, label]) => html`<button type="button" role="radio" key=${v}
      aria-checked=${by === v} class=${by === v ? 'on' : ''} onClick=${() => { setBy(v); setTab(undefined); }}>${label}</button>`)}</div>`;
  const privSwitch = canPriv && html`<div class="stance-switch priv-switch" role="radiogroup" aria-label="Visa">${[[false, 'Publikt'], [true, 'Privat']].map(([v, label]) => html`<button type="button" role="radio" key=${label}
    aria-checked=${priv === v} class=${priv === v ? 'on' : ''} onClick=${() => { setPriv(v); setTab(undefined); }}>${label}</button>`)}</div>`;
  // Meddelande: alla sätt att skriva till gruppen samlade (det fanns förut också ett ··· uppe till höger).
  const openChat = (fn) => async () => { const cid = await attempt(fn); if (cid) go('/samtal/' + cid); };
  const otherAdmins = grp.members.some((m) => m.role === 'admin' && m.user.id !== s.me.id);
  const messageItems = [
    knownMember && ['Till verifierade medlemmar och admins', openChat(() => api.groupChat(id))],
    // Alla kan skriva till gruppens admins som sig själva (admins: samtalet med de andra admins).
    hasAdmin && (!admin || otherAdmins) && ['Till gruppens admins', admin ? openChat(() => api.groupAdminChat(id)) : () => chatWithAdmins(grp)],
    s.me.is_editor && hasAdmin && ['Till gruppens admins som Redaktionen', () => chatAsEditorsWithAdmins(grp)],
    // Redaktionen sköter kategori och borttagning i sin gemensamma tråd om gruppen - samma ställe för allt.
    s.me.is_editor && !grp.locked && ['Redaktionens tråd om gruppen', () => go('/redaktion/grupper/' + id)],
    !admin && !s.me.is_editor && ['Anmäl gruppen', () => setReporting(true)],
  ].filter(Boolean);
  const gear = admin && html`<a class="iconbtn group-gear" href=${`#/grupp/${id}/installningar`} aria-label="Inställningar" title="Inställningar"><${Icon} name="gear" /></a>`;
  const avatar = (size) => html`<span class=${'group-ring' + (grp.verified_at ? ' verified' : '') + (grp.actor ? ' actor' : '') + (editorialRing(grp) ? ' editorial' : '')} title=${grp.verified_at ? (grp.actor ? 'Godkänd aktör' : 'Godkänd av Redaktionen') : 'Inte godkänd'}><${Avatar} src=${grp.avatar_url} name=${grp.name} size=${size} /><${GroupAvatarBadge} group=${grp} size=${size >= 70 ? 20 : 16} /></span>`;
  const showMembers = () => {
    setBy('alla');
    if (wide) { setFolkOpen(true); requestAnimationFrame(() => document.querySelector('.gs-folk')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })); return; }
    setTab('medlemmar'); requestAnimationFrame(() => document.querySelector('.typed-grid')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const stats = html`<div class="stats">
    <div><b>${allPosts.length}</b><span>inlägg</span></div>
    <button type="button" class="stat-btn" onClick=${showMembers}><b>${approved.length}</b><span>medlemmar</span></button>
    <div><b>${grp.highlights.length}</b><span>projekt</span></div>
  </div>`;
  const info = html`<strong>${grp.name}</strong>${!wide && placeText(grp) && html`<span class="group-place">${placeText(grp)}</span>`}${grp.description && html`<p><${RichText} text=${grp.description} tagTab="grupper" /></p>`}
    ${grp.homepage && html`<a class="homepage" href=${grp.homepage} target="_blank" rel="noopener noreferrer">${prettyUrl(grp.homepage)}</a>`}`;
  const nudge = !hasAdmin && !grp.locked && html`<div class="nudge admin-nudge">
      <span>${grp.imported_from
          ? html`Hämtad från <a href=${'https://' + grp.imported_from} target="_blank" rel="noopener noreferrer">${grp.imported_from}</a> och har ingen admin än - Redaktionen tar hand om den så länge.`
          : html`<b>Gruppen har ingen admin</b> just nu - Redaktionen tar hand om den så länge.`}
        <small>${s.me.is_editor ? 'Du är med i Redaktionen och kan redan ändra gruppen via kugghjulet uppe till höger.' : pending ? 'Din förfrågan om att bli admin väntar på Redaktionen.' : grp.imported_from ? 'Är det er grupp? Bli admin och ta över den.' : 'Är du med i gruppen? Bli admin och ta hand om den.'}</small></span>
      ${!pending && !s.me.is_editor && html`<button class="btn small primary" onClick=${() => (member ? setAsking(true) : join())}>Bli admin</button>`}
    </div>`;
  const postHere = member && html`<a class="pbtn post-here" href=${'#/ny?flik=flode&grupp=' + id}><${Icon} name="add" size=${18} /> Lägg upp</a>`;
  const buttons = html`
      ${!knownMember && html`<${FollowButton} groupId=${id} />`}
      <${MemberButton} group=${grp} onChange=${(what) => { g.reload(); if (what === 'join' && !hasAdmin && !grp.locked) setAsking(true); }} />
      ${messageItems.length > 0 && html`<button type="button" class="pbtn" aria-haspopup="menu" onClick=${() => setMsgOpen(true)}>Meddelande</button>`}
      ${msgOpen && html`<${Sheet} onClose=${() => setMsgOpen(false)}>
        ${messageItems.map(([label, fn]) => html`<button class="sheet-item" onClick=${() => { setMsgOpen(false); fn(); }}>${label}</button>`)}
      <//>`}`;
  const askForm = asking && html`<${AdminRequestForm} group=${grp} onClose=${() => setAsking(false)} onDone=${() => { setAsking(false); mine.reload(); }} />`;
  const showFriends = grp.friends_enabled !== false && (admin || grp.friends.length > 0);
  const friendInfoText = friendInfo && html`<p class="hint pad-x small friend-info">Andra grupper och aktörer som ${grp.name} hänger ihop med. En streckad linje i nätverket betyder att den andra gruppen inte har bekräftat kopplingen än.</p>`;
  const friendRow = html`<div class="row-scroll friends">
      ${admin && html`<button class="mini friend friend-new" onClick=${() => setAddingFriend(true)} aria-label="Lägg till en koppling"><span class="hl-cover new small">+</span><span class="member-name">Lägg till</span></button>`}
      ${grp.friends.map((f) => html`<span class="mini friend" key=${f.id}>
        <a href=${'#/grupp/' + f.id} title=${f.verified ? `${f.name} - bekräftad från båda hållen` : `${f.name} - inte bekräftad av ${f.name} än`}><span class="friend-av"><span class=${'group-ring small' + (f.verified_at ? ' verified' : '') + (f.actor ? ' actor' : '') + (f.locked ? ' editorial' : '')}><${Avatar} src=${f.avatar_url} name=${f.name} size=${40} /></span></span>
          <span class="member-name">${f.name}</span></a>
        ${admin && html`<button class="friend-x" aria-label=${`Ta bort kopplingen till ${f.name}`} onClick=${async () => { if (confirm(`Ta bort kopplingen till ${f.name}?`) && await attempt(() => api.setFriend(id, f.id, false))) g.reload(); }}>×</button>`}</span>`)}
    </div>`;
  const friendInfoBtn = html`<button type="button" class="info-i" aria-expanded=${friendInfo} aria-label="Vad betyder Kopplingar?" onClick=${(e) => { e.preventDefault(); setFriendInfo((x) => !x); }}>i</button>`;
  const friendSheet = addingFriend && html`<${Sheet} onClose=${() => setAddingFriend(false)}>
      <p class="sheet-title">Lägg till en koppling</p>
      <div class="pad-x friend-pick"><${GroupPicker} groups=${[]} memberHint=${false} allowLocked others=${(all.data || []).filter((x) => x.id !== id && !grp.friends.some((f) => f.id === x.id))} value=${null}
        placeholder="Skriv namnet på en grupp eller aktör…" onChange=${async (fid) => { setAddingFriend(false); if (await attempt(() => api.setFriend(id, fid, true), 'Tillagd som koppling')) g.reload(); }} /></div>
    <//>`;
  const showProjects = member || grp.highlights.length > 0;
  const netText = html`<p class="hint small friend-info">Kopplingar ${grp.name} har till andra grupper. Syns sen under 'Nätverk' nedan. En streckad linje betyder att den andra gruppen inte har bekräftat kopplingen än.</p>`;
  // Admins: Nätverk (gruppens vänner) överst (ovanför Projekt), hopfällt - där lägger man till och ser gruppens vänner.
  const adminFriends = admin && grp.friends_enabled !== false && html`<details class="gs-fold admin-friends">
      <summary><span>Nätverk</span></summary>
      ${netText}
      ${friendRow}
    </details>`;
  const projectRow = html`<div class="row-scroll highlights">
      ${member && html`<button class="mini" onClick=${() => setHl({ highlight: { title: '', description: '', post_ids: [] }, edit: true })}>
        <span class="hl-cover new">+</span><span>Nytt</span></button>`}
      ${grp.highlights.map((h) => html`<button class="mini" key=${h.id} onClick=${() => setHl({ highlight: h, edit: false })}>
        <span class="hl-cover">${coverUrl(h) ? html`<img src=${coverUrl(h)} alt="" loading="lazy" decoding="async" />` : h.title[0]}</span><span>${h.title}</span></button>`)}
    </div>`;
  const members = () => admin ? html`<${MembersEditor} id=${id} grp=${grp} reload=${g.reload} />` : approved.length ? html`<div class="list members-list">
        ${[...approved].sort((a, b) => (b.role === 'admin') - (a.role === 'admin')).map((m) => html`<a class="row" href=${'#/profil/' + m.user.id} key=${m.user.id}>
          <span class="member-av"><${Avatar} src=${m.user.avatar_url} name=${m.user.name} size=${40} />${m.verified && html`<span class="gi-badge"><${VerifiedBadge} title="Verifierad medlem" /></span>`}</span>
          <span class="row-main"><strong>${m.user.name}</strong>${m.role === 'admin' && !grp.locked && html`<small class="muted">Admin</small>`}</span></a>`)}
      </div>` : html`<p class="empty">Inga medlemmar än.</p>`;

  // Datorn: en egen webbsida. Knapparna i en rad överst. Till vänster bild och text, projekten och inläggen;
  // till höger en spalt med kalendern, kartan, nätverket, vänner och folk.
  const site = wide && html`<div class="gsite">
    <div class="gs-bar">
      ${postHere}${buttons}
      <span class="gs-bar-end">
        ${privSwitch}
        <span class="gs-top"><${TopIcons} /><${AppMenu} /></span>
      </span>
    </div>
    <div class="gs-cols">
      <div class="gs-main">
        <div class="gs-head">
          ${gear}
          <div class="gs-av">${avatar(148)}</div>
          <div class="gs-info profile-info">${info}
            ${nudge}${askForm}
          </div>
        </div>
        ${adminFriends}
        ${showProjects && html`<section class="gs-projects"><div class="gs-label">Projekt</div>${projectRow}</section>`}
        <div class="gs-posts">
          ${bySwitch}
          <${TypedPostGrid} posts=${list} showAuthor skip=${['evenemang']} tab=${tab} onTab=${setTab}
            empty=${member ? 'Inga inlägg än - lägg upp det första.' : 'Gruppen har inga inlägg än.'} />
        </div>
      </div>
      <aside class="gs-side">
        <section class="gs-cal">
          <${EventsList} place=${{ level: 'world' }} subscribe=${false} ownGroup=${id} match=${(p) => (p.group_id || p.group?.id) === id && (!canPriv || priv === isPriv(p)) && byOk(p)}
            empty=${html`<p class="gs-quiet">Inga kommande evenemang.${member ? html` <a class="link" href=${'#/ny?flik=evenemang&grupp=' + id}>Lägg upp ett</a>` : ''}</p>`} />
          <${PastEvents} posts=${list} ownGroup=${id} />
        </section>
        ${adminish && html`
        ${mapGroups.length ? html`<div class="gs-map"><${MapPanel} groups=${mapGroups} zoom=${14} compact /></div>`
          : admin && html`<a class="gs-empty" href=${`#/grupp/${id}/installningar`}><${Icon} name="map" size=${18} /> Lägg till en adress så syns gruppen på kartan</a>`}
        ${placeText(grp) && html`<div class="gs-place">${placeText(grp)}</div>`}
        ${admin && grp.friends_enabled !== false && !grp.friends.length && html`<button type="button" class="gs-empty" onClick=${() => setAddingFriend(true)}><${Icon} name="add" size=${18} /> Lägg till en koppling</button>`}
        ${grp.friends.length > 0 && html`<div class="gs-block"><div class="gs-label">Nätverk${admin && grp.friends_enabled !== false && html`<button type="button" class="link small hs-add" onClick=${() => setAddingFriend(true)}>+ Lägg till</button>`}</div><div class="gs-net"><${NetworkPanel} focus=${id} /></div></div>`}
        <details class="gs-fold gs-folk" open=${folkOpen} onToggle=${(e) => setFolkOpen(e.currentTarget.open)}>
          <summary><span>Folk</span><span class="gs-n">${approved.length}</span></summary>
          ${members()}
        </details>`}
      </aside>
    </div>
  </div>`;

  return html`<div class="page">
    ${wide ? site : html`
    <${Header} title=${grp.name} back />
    <div class="gp-narrow">
    <div class="profile-head">
      <span class="profile-more">${privSwitch}${gear}</span>
      ${avatar(84)}
      ${stats}
    </div>
    <div class="profile-info">${info}</div>
    ${nudge}
    ${postHere}
    <div class="profile-buttons">${buttons}</div>
    <${PageAddress} handle=${grp.handle} />
    ${askForm}
    ${adminFriends}
    ${showProjects && html`<div class="label pad-x label-caps">Projekt</div>${projectRow}`}
    <div class="grid-sep"></div>
    ${bySwitch}
    <${TypedPostGrid} posts=${list} showAuthor empty="Gruppen har inga inlägg än." tab=${tab} onTab=${setTab} ownGroup=${id}
      extra=${!adminish ? [] : [...(mapGroups.length ? [['karta', 'Karta', mapGroups.length, () => html`<${MapPanel} groups=${mapGroups} zoom=${14} compact />`]] : []),
        // Nätverket och under det Vännerna; att lägga till en vän görs uppe till höger i fliken.
        // Admins ser alltid fliken, så de kan lägga till en koppling även när det inte finns några än.
        ...(links > 0 || (admin && grp.friends_enabled !== false) ? [['natverk', 'Nätverk', links, () => html`<div class="net-sec">
          ${admin && grp.friends_enabled !== false && html`<div class="net-sec-head"><button type="button" class="link small hs-add" onClick=${() => setAddingFriend(true)}>+ Lägg till</button></div>`}
          ${links > 0 ? html`<${NetworkPanel} focus=${id} />` : html`<div class="pad-x net-empty">${netText}</div>`}
          ${admin && showFriends && grp.friends.length > 0 && html`<div class="label pad-x label-info">Kopplingar ${friendInfoBtn}</div>${friendInfoText}${friendRow}`}</div>`]] : []),
        ...(approved.length ? [['medlemmar', 'Folk', approved.length, members]] : [])]} />
    </div>`}
    ${friendSheet}

    ${reporting && html`<${ReportForm} kind="group" id=${id} name=${grp.name} onClose=${() => setReporting(false)} />`}

    ${hl && !hl.edit && html`<${Modal} title=${hl.highlight.title} onClose=${() => setHl(null)}>
      ${hl.highlight.description && html`<p class="project-desc">${linkify(hl.highlight.description)}</p>`}
      <${PostGrid} posts=${allPosts.filter((p) => hl.highlight.post_ids.includes(p.id))} showAuthor empty="Inga inlägg i projektet än." />
      ${member && html`<button class="btn block" onClick=${() => setHl({ ...hl, edit: true })}>Redigera projektet</button>`}
    <//>`}
    ${hl && hl.edit && html`<${HighlightEditor} groupId=${id} highlight=${hl.highlight} posts=${allPosts}
      onClose=${() => setHl(null)} onSaved=${() => { setHl(null); reload(); }} />`}
  </div>`;
}

// Gruppens adminsida (nås från Notiser - en rad per grupp man är admin för): verifiera medlemmar, utse admins,
// lägg till och ta bort medlemmar. Samma ställe för alla gruppens admins, som Redaktionens panel.
// Medlemmarna, redigerbara för gruppens admins (fliken Medlemmar på gruppens sida):
// verifiera, gör till admin, ta bort - och på ens egen rad: gå ur gruppen (Redaktionen: lämna Redaktionen).
function MembersEditor({ id, grp, reload }) {
  const s = useStore();
  const [busy, setBusy] = useState(null);
  async function act(uid, fn, msg) { setBusy(uid); if (await attempt(fn, msg)) { await refreshMe(); await reload(); } setBusy(null); }
  const row = (m) => {
    const me = m.user.id === s.me.id;
    return html`<div class="row" key=${m.user.id}>
      <a class="member-av" href=${'#/profil/' + m.user.id}><${Avatar} src=${m.user.avatar_url} name=${m.user.name} size=${40} />${m.verified && html`<span class="gi-badge"><${VerifiedBadge} /></span>`}</a>
      <span class="row-main"><a class="strong" href=${'#/profil/' + m.user.id}>${m.user.name}${me ? ' (du)' : ''}</a><small class="muted">${m.role === 'admin' ? 'Admin' : m.verified ? 'Verifierad' : 'Inte verifierad'}</small></span>
      <span class="btnrow">
        ${m.role !== 'admin' && !m.verified && html`<button class="btn small primary" disabled=${busy === m.user.id} onClick=${() => act(m.user.id, () => api.setMemberVerified(id, m.user.id, true), `${m.user.name} är verifierad`)}>Verifiera</button>`}
        <${MoreMenu} items=${[
          m.role !== 'admin' && m.verified && ['Ta bort verifieringen', () => act(m.user.id, () => api.setMemberVerified(id, m.user.id, false), 'Verifieringen är borttagen')],
          !grp.locked && (m.role === 'admin' ? ['Ta bort som admin', () => act(m.user.id, () => api.setMemberRole(id, m.user.id, 'member'), `${m.user.name} är inte längre admin`)]
            : ['Gör till admin', () => act(m.user.id, () => api.setMemberRole(id, m.user.id, 'admin'), `${m.user.name} är nu admin`)]),
          !me && !grp.locked && ['Ta bort ur gruppen', () => confirm(`Ta bort ${m.user.name} ur gruppen?`) && act(m.user.id, () => api.removeMember(id, m.user.id), 'Borttagen ur gruppen'), 'danger'],
          me && (grp.locked
            ? ['Lämna Redaktionen', async () => { if (confirm('Lämna Redaktionen? Någon i Redaktionen kan lägga till dig igen.') && await attempt(() => api.setEditor(s.me.id, false), 'Du har lämnat Redaktionen')) { await refreshMe(); go('/'); } }, 'danger']
            : ['Gå ur gruppen', async () => { if (confirm(`Gå ur ${grp.name}? Är du enda admin blir den som varit med längst admin.`) && await attempt(() => api.leaveGroup(id), `Du har gått ur ${grp.name}`)) { await refreshMe(); await reload(); } }, 'danger']),
        ]} />
      </span></div>`;
  };
  const sorted = [...grp.members].sort((a, b) => (b.role === 'admin') - (a.role === 'admin') || (a.verified - b.verified));
  return html`<div class="members-list">
    ${!grp.locked && html`<${AddMember} groupId=${id} members=${grp.members} onAdded=${reload} />`}
    <div class="list">${sorted.map(row)}</div>
  </div>`;
}

// Gruppens admintråd. Allt admins gör finns här: varje person och grupp det gäller har en egen liten tråd med
// det som hänt (verifierad, admin, vän …) och det admins skrivit, och med knapparna för det man kan göra nu.
// Det som väntar (vill vara med, vill vara vänner) står överst; sedan det där något hänt senast.
export function GroupAdminPage({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id]);
  const grp = g.data;
  const head = html`<${Header} title=${grp ? panelTitle(grp.name) : 'Panel'} back
    right=${grp && html`<a class="iconbtn" href=${'#/grupp/' + id} aria-label=${`Till ${grp.name}`} title=${`Till ${grp.name}`}><${Avatar} src=${grp.avatar_url} name=${grp.name} size=${26} /></a>`} />`;
  if (g.loading && !grp) return html`<div class="page">${head}<${Loading} /></div>`;
  if (g.error) return html`<div class="page">${head}<${ErrorBox} error=${g.error} /></div>`;
  const redaktionen = s.me.is_editor && !grp.members.some((m) => m.role === 'admin');
  if (!s.adminOf.has(id) && !redaktionen) return html`<div class="page">${head}<p class="empty">Bara gruppens admins ser det här.</p></div>`;
  return html`<div class="page feedback forum">
    ${head}
    <${AdminThread} id=${id} grp=${grp} onChange=${g.reload} />
  </div>`;
}

// Gruppens inställningar som egen sida - kugghjulet på gruppens sida.
export function GroupSettingsPage({ id }) {
  return html`<div class="page"><${Header} title="Inställningar" back /><${GroupSettings} id=${id} /></div>`;
}

// Det som hänt och det admins skrivit, i tidsordning (samma upplägg som Redaktionens trådar).
// Gruppens admintråd som en löpande tråd (som en kanal i Slack). Nätet (en liten bot) startar en tråd per person
// eller grupp - "Johan Berg vill vara med" - och allt som sedan händer med just dem (verifierad, admin, borttagen …)
// hamnar som svar under den, blandat med det admins skriver. På namnet finns en liten meny (som Hela världen) med det
// man kan göra nu. Tråden med det senaste som hänt står överst.
function AdminThread({ id, grp, onChange }) {
  const s = useStore();
  const b = useAsync(() => api.groupAdminBoard(id), [id]);
  const [busy, setBusy] = useState(null);
  const [q, setQ] = useState('');
  if (!b.data) return b.error ? html`<${ErrorBox} error=${b.error} />` : html`<${Loading} />`;
  const reload = () => { b.reload(); onChange(); refreshBadges(); };
  async function act(key, fn, msg) { setBusy(key); if (await attempt(fn, msg)) { await refreshMe(); reload(); } setBusy(null); }
  const ops = {
    reply: (body, parentId) => api.addGroupAdminNote(id, body, parentId),
    update: (nid, body) => api.updateGroupAdminNote(nid, body),
    remove: (nid) => api.deleteGroupAdminNote(nid),
    canRemove: (c) => c.author?.id === s.me.id,
  };
  const kids = {}, about = {};
  for (const c of b.data.notes) { if (c.parent_id) (kids[c.parent_id] ||= []).push(c); else if (c.about_id) (about[c.about_id] ||= []).push(c); }
  const targets = b.data.targets || {};

  // En tråd per person eller grupp: förfrågan (eller det första som hänt) och sedan allt om dem.
  const threads = new Map();
  const thread = (tid, t) => { if (!threads.has(tid)) threads.set(tid, { key: tid, t, at: '', items: [] }); const x = threads.get(tid); x.t ||= t; return x; };
  for (const m of grp.members) if (!m.verified && m.role !== 'admin') thread(m.user.id, { type: 'person', ...m.user }).at = m.joined_at || grp.created_at || '';
  for (const f of grp.friendRequests || []) thread(f.id, { type: 'group', ...f }).at = f.requested_at || grp.created_at || '';
  const loose = [];
  for (const l of b.data.log) {
    const t = l.target_id && targets[l.target_id];
    if (t) thread(l.target_id, t).items.push({ type: 'event', at: l.created_at, l }); else loose.push({ key: l.id, at: l.created_at, l });
  }
  for (const [k, list] of Object.entries(about)) {
    const m = grp.members.find((y) => y.user.id === k), f = [...(grp.friends || []), ...(grp.friendRequests || [])].find((y) => y.id === k);
    const t = targets[k] || (m && { type: 'person', ...m.user }) || (f && { type: 'group', ...f });
    if (t) for (const c of list) thread(k, t).items.push({ type: 'note', at: c.created_at, c });
  }
  for (const c of b.data.notes) if (!c.parent_id && !c.about_id) loose.push({ key: c.id, at: c.created_at, c });
  for (const x of threads.values()) {
    x.items.sort((p, q) => p.at.localeCompare(q.at));
    if (!x.at) { const m = grp.members.find((y) => y.user.id === x.key); x.at = m?.joined_at && m.joined_at < (x.items[0]?.at || '~') ? m.joined_at : x.items[0]?.at || ''; }
    x.last = x.items.at(-1)?.at > x.at ? x.items.at(-1).at : x.at;
  }
  // Sök i tråden: namn, det som hänt och det som skrivits (också i svaren).
  const needle = q.trim().toLowerCase();
  const textOf = (c) => threadText(c, kids);
  const hay = (r) => (r.x ? [r.x.t.name, ...r.x.items.map((it) => it.l ? it.l.summary : textOf(it.c))] : [r.l ? r.l.summary : textOf(r.c)]).join(' ').toLowerCase();
  // Det som väntar på er överst, sedan det som hänt senast.
  const rows = [...[...threads.values()].map((x) => ({ key: x.key, at: x.last, x, todo: stateOf(x).todo })), ...loose].sort((p, q) => (!!q.todo - !!p.todo) || q.at.localeCompare(p.at))
    .filter((r) => !needle || hay(r).includes(needle));

  // Läget just nu, vad Nätet skriver i trådens första rad och det man kan göra.
  // Läget just nu (texten efter namnet) och det man kan göra - det troligaste först, så att det är förvalt.
  // Färgen säger vad valet gör: ok (grönt), warn (gult), danger (rött), annars neutralt.
  function stateOf(x) {
    const tid = x.key, t = x.t;
    if (t.type === 'group') {
      const friend = (grp.friends || []).find((f) => f.id === tid);
      const asks = (grp.friendRequests || []).some((f) => f.id === tid);
      return {
        href: '#/grupp/' + tid,
        todo: asks && !friend,
        text: asks && !friend ? 'vill att ni kopplas ihop.' : '',
        status: friend ? (friend.verified ? 'Kopplade' : 'Kopplingsförfrågan skickad') : 'Inte kopplade',
        actions: [
          friend ? ['Ta bort kopplingen', () => act(tid, () => api.setFriend(id, tid, false), `Kopplingen till ${t.name} är borttagen`), 'danger']
            : asks ? ['Bekräfta kopplingen', () => act(tid, () => api.setFriend(id, tid, true), `Ni är kopplade till ${t.name}`), 'ok']
            : ['Lägg till som koppling', () => act(tid, () => api.setFriend(id, tid, true), `${t.name} är tillagd som koppling`), 'ok'],
          // Neka: förfrågan tas bort, och den andra gruppen får ingen notis.
          ...(asks && !friend ? [['Neka kopplingen', () => act(tid, () => api.declineFriend(id, tid), `Kopplingen från ${t.name} är nekad`), 'warn']] : []),
        ],
      };
    }
    const m = grp.members.find((y) => y.user.id === tid);
    const name = t.name;
    const href = '#/profil/' + tid;
    if (!m) return { href, text: '', status: 'Inte med i gruppen', actions: grp.locked ? [] : [['Lägg till i gruppen igen', () => act(tid, () => api.addMember(id, tid), `${name} är med igen`), 'ok']] };
    const pending = !m.verified && m.role !== 'admin';
    return {
      href,
      todo: pending,
      text: pending ? 'vill vara med i gruppen.' : '',
      status: m.role === 'admin' ? 'Admin' : 'Verifierad medlem',
      actions: [
        pending && ['Verifiera', () => act(tid, () => api.setMemberVerified(id, tid, true), `${name} är verifierad`), 'ok'],
        !grp.locked && m.role !== 'admin' && ['Gör till admin', () => act(tid, () => api.setMemberRole(id, tid, 'admin'), `${name} är nu admin`)],
        m.verified && m.role !== 'admin' && ['Ta bort verifieringen', () => act(tid, () => api.setMemberVerified(id, tid, false), 'Verifieringen är borttagen'), 'warn'],
        !grp.locked && m.role === 'admin' && ['Ta bort som admin', () => act(tid, () => api.setMemberRole(id, tid, 'member'), `${name} är inte längre admin`), 'warn'],
        tid !== s.me.id && !grp.locked && ['Ta bort ur gruppen', () => act(tid, () => api.removeMember(id, tid), 'Borttagen ur gruppen'), 'danger'],
      ].filter(Boolean),
    };
  }

  // Överst: samtalet med gruppens admins (finns det redan ett används det) och gruppens samtal med alla verifierade
  // medlemmar (vem som är med följer verifieringen automatiskt), sedan sök.
  const open = (fn) => async () => { const cid = await attempt(fn); if (cid) go('/samtal/' + cid); };
  return html`<${PanelTop} q=${q} setQ=${setQ} searchLabel="Sök i admintråden" chats=${[
      ['Samtal med gruppens admins', open(() => api.groupAdminChat(id))],
      ['Samtal med verifierade medlemmar', open(() => api.groupChat(id))]]} />
    <div class="fb-comments ed-timeline admin-timeline">
      ${rows.map((r) => r.x
        ? (() => { const st = stateOf(r.x); return html`<${BotThread} key=${r.key} at=${r.x.at} name=${r.x.t.name} href=${st.href} text=${st.text} status=${st.status} todo=${st.todo}
            actions=${st.actions} busy=${busy === r.key} items=${r.x.items} kids=${kids} me=${s.me.id} ops=${ops} reload=${reload}
            onReply=${(body) => api.addGroupAdminNote(id, body, null, r.key)} />`; })()
        : r.l ? html`<${LogEntry} key=${r.key} l=${r.l} />`
        : html`<${Comment} key=${r.key} c=${r.c} kids=${kids} me=${s.me.id} editor=${false} reload=${reload} ops=${ops} />`)}
      ${!rows.length && needle && html`<p class="muted small fb-none">Inget i tråden matchar ”${q.trim()}”.</p>`}
      ${!rows.length && !needle && html`<p class="muted small fb-none">Här hamnar allt admins gör - nya som vill vara med, verifieringar, admins och kopplingar - och det ni skriver till varandra. Bara gruppens admins ser tråden.</p>`}
    </div>`;
}

function HighlightEditor({ groupId, highlight, posts, onClose, onSaved }) {
  const [title, setTitle] = useState(highlight.title);
  const [desc, setDesc] = useState(highlight.description || '');
  const [ids, setIds] = useState(highlight.post_ids);
  const toggle = (pid) => setIds((xs) => (xs.includes(pid) ? xs.filter((x) => x !== pid) : [...xs, pid]));
  // Omslagsbild: vilken bild som helst i de valda inläggen. Som standard första bilden i det första man valde.
  const imgs = ids.map((pid) => posts.find((p) => p.id === pid)).filter(Boolean).flatMap((p) => p.slides.filter((sl) => sl.image_url).map((sl) => ({ post: p.id, slide: sl })));
  const [coverId, setCoverId] = useState(highlight.cover_slide_id || null);
  const chosen = imgs.find((x) => x.slide.id === coverId) || imgs[0];
  async function save(e) {
    e.preventDefault();
    // Inlägget med omslaget läggs först, så att det blir rätt även där bara första inlägget räknas.
    const ordered = chosen ? [chosen.post, ...ids.filter((x) => x !== chosen.post)] : ids;
    if (await attempt(() => api.saveHighlight(groupId, { id: highlight.id, title, description: desc, post_ids: ordered, cover_slide_id: chosen?.slide.id || null }), 'Projektet sparades')) onSaved();
  }
  async function del() {
    if (!confirm(`Ta bort projektet "${highlight.title}"? Inläggen finns kvar.`)) return;
    if (await attempt(() => api.deleteHighlight(highlight.id))) onSaved();
  }
  return html`<${Modal} title=${highlight.id ? 'Redigera projekt' : 'Nytt projekt'} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>Namn<input required value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="t.ex. Bygget, Odlingen, Solcellerna" /></label>
      <label>Beskrivning <small class="muted">(valfritt - länkar blir klickbara)</small><${MentionField} rows="4" value=${desc} onChange=${setDesc}
        placeholder="Vad handlar projektet om, hur långt har ni kommit? Klistra gärna in en länk, t.ex. https://…" /></label>
      <div class="label small">Välj inlägg (${ids.length} valda)</div>
      ${posts.length === 0 ? html`<p class="muted">Gruppen har inga inlägg än.</p>` : html`<div class="grid pick">
        ${posts.map((p) => html`<button type="button" key=${p.id} class=${'tile' + (ids.includes(p.id) ? ' picked' : '')} onClick=${() => toggle(p.id)}>
          ${p.slides[0] ? html`<${SlideThumb} slide=${p.slides[0]} />` : html`<span class="tile-text">${plainText(p.caption)}</span>`}
          ${ids.includes(p.id) && html`<span class="tick">${ids.indexOf(p.id) + 1}</span>`}</button>`)}</div>`}
      ${imgs.length > 1 && html`<div class="label small">Omslagsbild</div>
        <div class="cover-pick" role="radiogroup" aria-label="Omslagsbild">${imgs.map(({ slide }) => html`<button type="button" key=${slide.id} role="radio" aria-checked=${slide === chosen?.slide}
          class=${'cover-opt' + (slide === chosen?.slide ? ' on' : '')} onClick=${() => setCoverId(slide.id)}><${SlideThumb} slide=${slide} /></button>`)}</div>`}
      <button class="btn primary block">Spara</button>
      ${highlight.id && html`<button type="button" class="link danger center" onClick=${del}>Ta bort projektet</button>`}
    </form><//>`;
}

// Admins lägger till medlemmar: sök på namn och tryck Lägg till. Personen får en notis.
function AddMember({ groupId, members, onAdded }) {
  const [q, setQ] = useState('');
  const users = useAsync(() => (q.trim().length >= 2 ? api.listUsers(q) : Promise.resolve([])), [q]);
  const has = new Set(members.map((m) => m.user.id));
  const hits = (users.data || []).filter((u) => !has.has(u.id)).slice(0, 6);
  async function add(u) {
    if (await attempt(() => api.addMember(groupId, u.id), `${u.name} är nu med i gruppen`)) { setQ(''); onAdded(); }
  }
  return html`<div class="pad-x add-member">
    <input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Lägg till medlem - skriv ett namn" aria-label="Lägg till medlem" />
    ${q.trim().length >= 2 && html`<div class="list add-hits">
      ${hits.map((u) => html`<div class="row" key=${u.id}><${Avatar} src=${u.avatar_url} name=${u.name} size=${36} />
        <span class="row-main"><strong>${u.name}</strong></span><button class="btn small primary" onClick=${() => add(u)}>Lägg till</button></div>`)}
      ${users.data && !hits.length && html`<p class="muted small">Ingen som inte redan är med heter så.</p>`}
    </div>`}
  </div>`;
}

function GroupSettings({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id]);
  const [name, setName] = useState(null);
  const [desc, setDesc] = useState(null);
  const [homepage, setHomepage] = useState(null);
  const [where, setWhere] = useState(null);
  const [file, setFile] = useState(null);
  const [selfType, setSelfType] = useState(undefined);
  const [friendsOn, setFriendsOn] = useState(undefined);
  if (g.loading && !g.data) return html`<${Loading} />`;
  if (g.error) return html`<${ErrorBox} error=${g.error} />`;
  const grp = g.data;
  const redaktionen = s.me.is_editor && !grp.locked && !grp.members.some((m) => m.role === 'admin');   // grupp utan admin sköts av Redaktionen
  if (!s.adminOf.has(id) && !redaktionen) return html`<p class="empty">Bara gruppens admins kan ändra inställningarna.</p>`;

  async function save(e) {
    e.preventDefault();
    if (where && placeMissing(where)) return toast(placeMissing(where));
    if (await attempt(() => api.updateGroup(id, { name: name ?? grp.name, description: desc ?? grp.description, homepage: homepage ?? grp.homepage ?? '', selfType: selfType === undefined ? grp.self_type : selfType, friendsEnabled: friendsOn === undefined ? grp.friends_enabled !== false : friendsOn, ...(where || { country: grp.country || 'Sverige', region: grp.region || '', city: grp.city || '', address: grp.address || '', postcode: grp.postcode || null, lat: grp.lat ?? null, lng: grp.lng ?? null }), avatarFile: file }), 'Sparat')) {
      await refreshMe(); g.reload();
    }
  }
  async function act(fn, msg) { if (await attempt(fn, msg)) { await refreshMe(); g.reload(); } }

  return html`<div>
    <form class="form pad" onSubmit=${save}>
      <${ImagePicker} current=${grp.avatar_url} name=${grp.name} onFile=${setFile} label="Byt gruppbild" />
      <label>Namn<input required value=${name ?? grp.name} onInput=${(e) => setName(e.target.value)} /></label>
      <label>Beskrivning<${MentionField} rows="3" value=${desc ?? grp.description ?? ''} onChange=${setDesc} /></label>
      <${SelfType} value=${selfType === undefined ? grp.self_type : selfType} onChange=${setSelfType} />
      <label>Hemsida <small>(valfri)</small><input inputmode="url" autocapitalize="off" value=${homepage ?? grp.homepage ?? ''} onInput=${(e) => setHomepage(e.target.value)} placeholder="https://…" /></label>
      <${PlaceFields} value=${where || { country: grp.country || 'Sverige', region: grp.region || '', city: grp.city || '', address: grp.address || '', postcode: grp.postcode || null, lat: grp.lat ?? null, lng: grp.lng ?? null }} onChange=${setWhere} />
      <label class="check"><input type="checkbox" checked=${friendsOn === undefined ? grp.friends_enabled !== false : friendsOn} onChange=${(e) => setFriendsOn(e.target.checked)} />
        <span>Visa Kopplingar <small>Andra grupper och aktörer ni hänger ihop med, överst på gruppens sida och i nätverket.</small></span></label>
      <button class="btn primary block">Spara</button>
    </form>

    <section class="set-section info-section">
      <div class="label">Information</div>
      <ul class="admin-facts">
        <li>Den som skapar en grupp blir admin.</li>
        <li>Admins ändrar namn, beskrivning och bild, lägger till och tar bort medlemmar, utser fler admins och kan publicera inlägg som gruppen.</li>
        <li>Alla medlemmar kan skapa och redigera gruppens projekt.</li>
        <li>Kopplingar bekräftas av den andra gruppens admins.</li>
        <li>Lämnar sista admin blir den som varit med längst admin.</li>
        <li>Har ingen admin varit inloggad på ett år mejlas admins - efter 30 dagar tar den medlem som varit med längst över.</li>
      </ul>
    </section>

    <section class="set-section danger-section">
      <div class="label">Radera gruppen</div>
      <p class="small">Gruppens alla inlägg, kommentarer och projekt tas också bort. Det går inte att ångra.</p>
      <button class="btn danger block" onClick=${async () => {
        if (!confirm(`Radera ${grp.name}? Gruppens alla inlägg, kommentarer och projekt tas också bort. Det går inte att ångra.`)) return;
        if (await attempt(() => api.deleteGroup(id), 'Gruppen är raderad')) { await refreshMe(); go('/'); }
      }}>Radera gruppen</button>
    </section>
  </div>`;
}

export function NewGroup({ next }) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [homepage, setHomepage] = useState('');
  const [where, setWhere] = useState({ country: 'Sverige', region: '', city: '', address: '', postcode: null, lat: null, lng: null });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [selfType, setSelfType] = useState(null);
  const [terms, setTerms] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const bad = placeMissing(where) || (!selfType && 'Välj typ: grupp eller aktör.') || (!terms && 'Bekräfta att du blir gruppens admin.');
    if (bad) return toast(bad);
    setBusy(true);
    const g = await attempt(() => api.createGroup({ name, description: desc, homepage, ...where, selfType, adminTerms: true, avatarFile: file }), 'Gruppen är skapad - du är admin');
    setBusy(false);
    if (g) { await refreshMe(); go(next ? (next === '/ny' ? '/ny?grupp=' + g.id : next) : '/grupp/' + g.id); }
  }
  return html`<div class="page">
    <${Header} title="Ny grupp" back />
    <form class="form pad" onSubmit=${submit}>
      <${ImagePicker} name=${name} onFile=${setFile} label="Välj gruppbild" />
      <label>Namn<input required value=${name} onInput=${(e) => setName(e.target.value)} /></label>
      <label>Beskrivning<${MentionField} rows="3" value=${desc} onChange=${setDesc} /></label>
      <${SelfType} value=${selfType} onChange=${setSelfType} />
      <label>Hemsida <small>(valfri)</small><input inputmode="url" autocapitalize="off" value=${homepage} onInput=${(e) => setHomepage(e.target.value)} placeholder="https://…" /></label>
      <${PlaceFields} value=${where} onChange=${setWhere} />
      <label class="check admin-terms"><input type="checkbox" checked=${terms} onChange=${(e) => setTerms(e.target.checked)} />
        <span><b>Jag förstår att jag blir gruppens admin.</b> Det innebär att jag kan:
          <ul><li>lägga till fler admins eller lämna över rollen</li><li>verifiera medlemmar löpande</li><li>lägga upp inlägg och publicera som gruppen</li>
            <li>ta bort olämpliga inlägg i gruppen</li><li>ändra gruppens uppgifter och ta bort gruppen</li></ul>
          <small>Alla kan gå med i gruppen. Redaktionen verifierar gruppen.</small></span></label>
      <button class="btn primary block" disabled=${busy || !terms}>${busy ? 'Skapar…' : 'Skapa grupp'}</button>
    </form>
  </div>`;
}

export function Welcome() {
  const s = useStore();
  const groups = useAsync(() => api.listGroups(), []);
  const skip = () => { try { localStorage.setItem('valkommen-skippad', '1'); } catch { /* ok */ } go('/'); };
  return html`<div class="page">
    <div class="pad welcome">
      <h1>Välkommen, ${s.me.name.split(' ')[0]}!</h1>
      <p>Gå med i de grupper du är med i. Det går att ändra senare.</p>
    </div>
    <div class="list">
      ${!s.myGroups.length && html`<button class="row skip-row" onClick=${skip}><span class="avatar plus">→</span>
        <span class="row-main"><strong>Skippa för nu</strong><small class="muted">Gå med i grupper senare via + på din profil</small></span></button>`}
      ${groups.loading && !groups.data ? html`<${Loading} />` : (groups.data || []).filter((g) => !g.locked).map((g) => html`<${GroupRow} key=${g.id} group=${g} onChange=${groups.reload} />`)}
    </div>
    ${s.myGroups.length > 0 && html`<div class="pad"><button class="btn block primary" onClick=${skip}>Klar - till flödet</button></div>`}
  </div>`;
}
