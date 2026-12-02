// Gruppsida, projekt, gruppinställningar, ny grupp och välkomststeget.
import { html, useState } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, refreshMe, toast } from '../store.js';
import { Icon, Avatar, Header, PostGrid, TypedPostGrid, GroupRow, Modal, ImagePicker, Loading, ErrorBox, AddressPicker, ReportForm, MoreMenu, VerifiedBadge, editorDelete, linkify, Sheet, MentionField, FollowButton } from '../ui.js';
import { prettyUrl, countryNames, plainText } from '../util.js';
import { AdminRequestForm } from './roles.js';
import { HomePlaceFields, checkHome, emptyHome } from './place.js';

// Land, region och stad för en grupp. Förslag hämtas från andra grupper.
// Var gruppen finns: adressen väljs ur en riktig adresslista, och staden (och regionen) tas därifrån.
function PlaceFields({ value, onChange }) {
  function pick(h) {
    onChange({ ...value, address: h.address, postcode: h.postcode ?? null, lat: h.lat, lng: h.lng, city: h.city || '', region: h.region || '', country: h.country || value.country || 'Sverige' });
  }
  return html`<fieldset class="field place-fields">
    <legend class="label">Var finns gruppen?</legend>
    <label>Adress<${AddressPicker} value=${value} onPick=${pick} placeholder="t.ex. Järnmalmsgatan 4, Göteborg" /></label>
    <small class="muted">${value.city ? html`Stad: <b>${value.city}</b> – från adressen.` : 'Välj adressen ur listan – staden tas därifrån och gruppen hamnar rätt på kartan.'}</small>
  </fieldset>`;
}
const placeMissing = (w) => (!w.address || !w.city ? 'Välj gruppens adress ur listan, så att staden blir rätt.' : null);

// Typ: vad gruppen främst gör. Redaktionen verifierar ändå – det här är gruppens eget val.
const SELF_TYPES = [['group', 'Grupp', 'Utför saker på plats'], ['actor', 'Aktör', 'Stöttar andra initiativ']];
function SelfType({ value, onChange }) {
  return html`<fieldset class="field self-type">
    <legend class="label">Typ</legend>
    ${SELF_TYPES.map(([v, label, sub]) => html`<label class="check" key=${v}><input type="checkbox" checked=${value === v} onChange=${(e) => onChange(e.target.checked ? v : null)} />
      <span><b>${label}:</b> ${sub}</span></label>`)}
    <small class="muted">Gränsen kan vara flytande – välj det ni gör mest.</small>
  </fieldset>`;
}
const placeText = (g) => (g.address ? (g.city && !g.address.toLowerCase().includes(g.city.toLowerCase()) ? `${g.address} · ${g.city}` : g.address) : [g.city, g.region].filter(Boolean).join(', '));

export function GroupView({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id]);
  const posts = useAsync(() => api.listPosts({ groupId: id }), [id]);
  const [hl, setHl] = useState(null); // { highlight, edit }
  const [reporting, setReporting] = useState(false);
  const [asking, setAsking] = useState(false);
  const [categorizing, setCategorizing] = useState(false);   // Redaktionen: grupp, aktör eller inte verifierad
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
  // En grupp utan admin sköts av Redaktionen.
  const admin = s.adminOf.has(id) || (!hasAdmin && s.me.is_editor && !grp.locked);
  const list = posts.data || [];
  const cover = (h) => list.find((p) => p.id === h.post_ids[0] && p.slides[0])?.slides[0];
  const coverUrl = (h) => { const s = cover(h); return s ? s.thumb_url || s.image_url : null; };
  const reload = () => { g.reload(); posts.reload(); };
  // Grupp utan admin (t.ex. hämtad från byggemenskaper.se): en ruta överst om var den kommer ifrån och hur man blir admin.
  const pending = (mine.data || []).some((r) => r.group_id === id && r.status === 'pending');

  async function join() {
    if (await attempt(() => api.joinGroup(id), `Välkommen till ${grp.name}!`)) {
      await refreshMe(); g.reload();
      if (!hasAdmin && !grp.locked) setAsking(true);   // gruppen saknar admin: fråga om man vill bli det
    }
  }

  return html`<div class="page">
    <${Header} title=${grp.name} back right=${admin && html`<a class="iconbtn" href=${`#/grupp/${id}/installningar`} aria-label="Gruppinställningar"><${Icon} name="gear" /></a>`} />
    <div class="profile-head">
      <span class="profile-more"><${MoreMenu} items=${[
        !admin && !s.me.is_editor && ['Anmäl gruppen', () => setReporting(true)],
        // Redaktionen tar bort härifrån bara när den inte kommer åt gruppens inställningar (där finns Ta bort).
        // Nya grupper verifierar Redaktionen i sin gemensamma lista under Notiser; här kan kategorin bytas.
        s.me.is_editor && !grp.locked && [`Kategori: ${grp.verified_at ? (grp.actor ? 'aktör' : 'grupp') : 'inte verifierad'} – ändra`, () => setCategorizing(true)],
        // Gruppens samtal är för verifierade medlemmar (och admins).
        grp.members.some((m) => m.user.id === s.me.id && (m.verified || m.role === 'admin')) && ['Gruppens samtal', async () => { const cid = await attempt(() => api.groupChat(id)); if (cid) go('/samtal/' + cid); }],
        s.me.is_editor && !admin && ['Ta bort gruppen', async () => { if (await editorDelete('group', id, `gruppen ${grp.name} och alla dess inlägg`)) { await refreshMe(); go('/'); } }, 'danger'],
      ]} /></span>
      <span class=${'group-ring' + (grp.verified_at ? ' verified' : '') + (grp.actor ? ' actor' : '') + (grp.locked ? ' editorial' : '')} title=${grp.verified_at ? (grp.actor ? 'Verifierad aktör' : 'Verifierad av Redaktionen') : 'Inte verifierad'}><${Avatar} src=${grp.avatar_url} name=${grp.name} size=${84} /></span>
      <div class="stats">
        <div><b>${list.length}</b><span>inlägg</span></div>
        <div><b>${grp.members.length}</b><span>medlemmar</span></div>
        <div><b>${grp.highlights.length}</b><span>projekt</span></div>
      </div>
    </div>
    <div class="profile-info"><strong>${grp.name}</strong>${placeText(grp) && html`<span class="group-place">${placeText(grp)}</span>`}${grp.description && html`<p>${linkify(grp.description)}</p>`}
      ${grp.homepage && html`<a class="homepage" href=${grp.homepage} target="_blank" rel="noopener noreferrer">${prettyUrl(grp.homepage)}</a>`}</div>
    ${!hasAdmin && !grp.locked && html`<div class="nudge admin-nudge">
      <span>${grp.imported_from
          ? html`Hämtad från <a href=${'https://' + grp.imported_from} target="_blank" rel="noopener noreferrer">${grp.imported_from}</a> och har ingen admin än – Redaktionen tar hand om den så länge.`
          : html`<b>Gruppen har ingen admin</b> just nu – Redaktionen tar hand om den så länge.`}
        <small>${s.me.is_editor ? 'Du är med i Redaktionen och kan redan ändra gruppen via kugghjulet uppe till höger.' : pending ? 'Din förfrågan om att bli admin väntar på Redaktionen.' : grp.imported_from ? 'Är det er grupp? Bli admin och ta över den.' : 'Är du med i gruppen? Bli admin och ta hand om den.'}</small></span>
      ${!pending && !s.me.is_editor && html`<button class="btn small primary" onClick=${() => (member ? setAsking(true) : join())}>Bli admin</button>`}
    </div>`}
    ${member && html`<div class="profile-actions">
      <a class="btn primary" href=${'#/ny?grupp=' + id}>Nytt inlägg</a>
    </div>`}

    ${asking && html`<${AdminRequestForm} group=${grp} onClose=${() => setAsking(false)} onDone=${() => { setAsking(false); mine.reload(); }} />`}
    <div class="members-head">
      ${!member && !grp.locked && html`<button class="btn primary small" onClick=${join}>Gå med i gruppen</button>`}
      ${!member && html`<${FollowButton} groupId=${id} />`}
      <span class="members-title">Medlemmar <span class="muted">(${grp.members.length})</span>${grp.locked && html` <a class="members-note" href="#/hjalp">Låst grupp</a>`}</span>
      ${s.adminOf.has(id) && !grp.locked && html`<a class="btn small verify-btn" href=${`#/grupp/${id}/verifiera`} title="Verifiera medlemmar">Verifiera medlemmar</a>`}
    </div>
    ${grp.members.length > 0 && html`<div class="row-scroll members-row">
      ${[...grp.members].sort((a, b) => (b.role === 'admin') - (a.role === 'admin')).map((m) => html`<a class="mini member" href=${'#/profil/' + m.user.id} key=${m.user.id}
        title=${m.role === 'admin' ? `${m.user.name} (admin)` : m.user.name}>
        <span class="member-av"><${Avatar} src=${m.user.avatar_url} name=${m.user.name} size=${40} />${m.verified && html`<span class="gi-badge"><${VerifiedBadge} title="Verifierad medlem" /></span>`}</span>
        <span class="member-name">${m.user.name.split(' ')[0]}</span>
        ${m.role === 'admin' && !grp.locked && html`<small class="member-role">admin</small>`}</a>`)}
    </div>`}

    ${(member || grp.highlights.length > 0) && html`<div class="label pad-x">Projekt</div>
    <div class="row-scroll highlights">
      ${member && html`<button class="mini" onClick=${() => setHl({ highlight: { title: '', description: '', post_ids: [] }, edit: true })}>
        <span class="hl-cover new">+</span><span>Nytt</span></button>`}
      ${grp.highlights.map((h) => html`<button class="mini" key=${h.id} onClick=${() => setHl({ highlight: h, edit: false })}>
        <span class="hl-cover">${coverUrl(h) ? html`<img src=${coverUrl(h)} alt="" loading="lazy" decoding="async" />` : h.title[0]}</span><span>${h.title}</span></button>`)}
    </div>`}

    <div class="grid-sep"></div>
    <${TypedPostGrid} posts=${list} showAuthor empty="Gruppen har inga inlägg än." />

    ${reporting && html`<${ReportForm} kind="group" id=${id} name=${grp.name} onClose=${() => setReporting(false)} />`}
    ${categorizing && html`<${Sheet} onClose=${() => setCategorizing(false)}>
      <p class="sheet-title">Kategori för ${grp.name}</p>
      ${[['group', 'Grupp', 'Främst knuten till en plats – grön ring'], ['actor', 'Aktör', 'Har ett större uppdrag – ljusblå ring'], ['none', 'Inte verifierad', 'Ingen ring']].map(([v, label, sub]) => {
        const cur = grp.verified_at ? (grp.actor ? 'actor' : 'group') : 'none';
        return html`<button class=${'sheet-item cat-item' + (cur === v ? ' on' : '')} key=${v} disabled=${cur === v} onClick=${async () => {
          setCategorizing(false);
          if (await attempt(() => api.reviewGroup(id, v), `${grp.name}: ${label.toLowerCase()}`)) g.reload();
        }}><b>${label}</b>${cur === v ? ' ✓' : ''}<small class="muted block">${sub}</small></button>`;
      })}
      <a class="sheet-item muted small" href="#/redaktion/grupper">Redaktionens lista och diskussion ›</a>
    <//>`}

    ${hl && !hl.edit && html`<${Modal} title=${hl.highlight.title} onClose=${() => setHl(null)}>
      ${hl.highlight.description && html`<p class="project-desc">${linkify(hl.highlight.description)}</p>`}
      <${PostGrid} posts=${list.filter((p) => hl.highlight.post_ids.includes(p.id))} showAuthor empty="Inga inlägg i projektet än." />
      ${member && html`<button class="btn block" onClick=${() => setHl({ ...hl, edit: true })}>Redigera projektet</button>`}
    <//>`}
    ${hl && hl.edit && html`<${HighlightEditor} groupId=${id} highlight=${hl.highlight} posts=${list}
      onClose=${() => setHl(null)} onSaved=${() => { setHl(null); reload(); }} />`}
  </div>`;
}

// Verifiera medlemmar: en enkel lista där gruppens admins (och Redaktionen) bockar i vilka som är med på riktigt.
export function GroupVerify({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id]);
  const [busy, setBusy] = useState(null);
  async function toggle(m) {
    setBusy(m.user.id);
    if (await attempt(() => api.setMemberVerified(id, m.user.id, !m.verified), m.verified ? `${m.user.name} är inte längre verifierad` : `${m.user.name} är verifierad`)) await g.reload();
    setBusy(null);
  }
  const grp = g.data;
  return html`<div class="page">
    <${Header} title="Verifiera medlemmar" back />
    ${g.loading && !grp ? html`<${Loading} />` : g.error ? html`<${ErrorBox} error=${g.error} />` : html`
      <p class="hint pad-x">Verifiera dem du vet är med i <b>${grp.name}</b> på riktigt. De får en bock på sina inlägg om gruppen och på gruppens bild på sin profil.</p>
      <div class="list">${grp.members.map((m) => html`<label class="row verify-row" key=${m.user.id}>
        <span class="member-av"><${Avatar} src=${m.user.avatar_url} name=${m.user.name} size=${40} />${m.verified && html`<span class="gi-badge"><${VerifiedBadge} /></span>`}</span>
        <span class="row-main"><strong>${m.user.name}${m.user.id === s.me.id ? ' (du)' : ''}</strong><small class="muted">${m.role === 'admin' ? 'Admin' : 'Medlem'}${m.verified ? ' · verifierad' : ''}</small></span>
        <input type="checkbox" class="switch" checked=${m.verified} disabled=${busy === m.user.id} onChange=${() => toggle(m)} aria-label=${`Verifiera ${m.user.name}`} />
      </label>`)}</div>`}
  </div>`;
}

function HighlightEditor({ groupId, highlight, posts, onClose, onSaved }) {
  const [title, setTitle] = useState(highlight.title);
  const [desc, setDesc] = useState(highlight.description || '');
  const [ids, setIds] = useState(highlight.post_ids);
  const toggle = (pid) => setIds((xs) => (xs.includes(pid) ? xs.filter((x) => x !== pid) : [...xs, pid]));
  async function save(e) {
    e.preventDefault();
    if (await attempt(() => api.saveHighlight(groupId, { id: highlight.id, title, description: desc, post_ids: ids }), 'Projektet sparades')) onSaved();
  }
  async function del() {
    if (!confirm(`Ta bort projektet "${highlight.title}"? Inläggen finns kvar.`)) return;
    if (await attempt(() => api.deleteHighlight(highlight.id))) onSaved();
  }
  return html`<${Modal} title=${highlight.id ? 'Redigera projekt' : 'Nytt projekt'} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>Namn<input required value=${title} onInput=${(e) => setTitle(e.target.value)} placeholder="t.ex. Bygget, Odlingen, Solcellerna" /></label>
      <label>Beskrivning <small class="muted">(valfritt – länkar blir klickbara)</small><${MentionField} rows="4" value=${desc} onChange=${setDesc}
        placeholder="Vad handlar projektet om, hur långt har ni kommit? Klistra gärna in en länk, t.ex. https://…" /></label>
      <div class="label small">Välj inlägg (${ids.length} valda)</div>
      ${posts.length === 0 ? html`<p class="muted">Gruppen har inga inlägg än.</p>` : html`<div class="grid pick">
        ${posts.map((p) => html`<button type="button" key=${p.id} class=${'tile' + (ids.includes(p.id) ? ' picked' : '')} onClick=${() => toggle(p.id)}>
          ${p.slides[0] ? html`<img src=${p.slides[0].thumb_url || p.slides[0].image_url} alt="" loading="lazy" decoding="async" />` : html`<span class="tile-text">${plainText(p.caption)}</span>`}
          ${ids.includes(p.id) && html`<span class="tick">${ids.indexOf(p.id) + 1}</span>`}</button>`)}</div>`}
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
    <input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Lägg till medlem – skriv ett namn" aria-label="Lägg till medlem" />
    ${q.trim().length >= 2 && html`<div class="list add-hits">
      ${hits.map((u) => html`<div class="row" key=${u.id}><${Avatar} src=${u.avatar_url} name=${u.name} size=${36} />
        <span class="row-main"><strong>${u.name}</strong></span><button class="btn small primary" onClick=${() => add(u)}>Lägg till</button></div>`)}
      ${users.data && !hits.length && html`<p class="muted small">Ingen som inte redan är med heter så.</p>`}
    </div>`}
  </div>`;
}

export function GroupSettings({ id }) {
  const s = useStore();
  const g = useAsync(() => api.getGroup(id), [id]);
  const [name, setName] = useState(null);
  const [desc, setDesc] = useState(null);
  const [homepage, setHomepage] = useState(null);
  const [where, setWhere] = useState(null);
  const [file, setFile] = useState(null);
  const [selfType, setSelfType] = useState(undefined);
  if (g.loading && !g.data) return html`<div class="page"><${Header} title="Inställningar" back /><${Loading} /></div>`;
  if (g.error) return html`<div class="page"><${Header} title="Inställningar" back /><${ErrorBox} error=${g.error} /></div>`;
  const grp = g.data;
  const redaktionen = s.me.is_editor && !grp.locked && !grp.members.some((m) => m.role === 'admin');   // grupp utan admin sköts av Redaktionen
  if (!s.adminOf.has(id) && !redaktionen) return html`<div class="page"><${Header} title="Inställningar" back /><p class="empty">Bara gruppens admins kan ändra inställningarna.</p></div>`;

  async function save(e) {
    e.preventDefault();
    if (where && placeMissing(where)) return toast(placeMissing(where));
    if (await attempt(() => api.updateGroup(id, { name: name ?? grp.name, description: desc ?? grp.description, homepage: homepage ?? grp.homepage ?? '', selfType: selfType === undefined ? grp.self_type : selfType, ...(where || { country: grp.country || 'Sverige', region: grp.region || '', city: grp.city || '', address: grp.address || '', postcode: grp.postcode || null, lat: grp.lat ?? null, lng: grp.lng ?? null }), avatarFile: file }), 'Sparat')) {
      await refreshMe(); g.reload();
    }
  }
  async function act(fn, msg) { if (await attempt(fn, msg)) { await refreshMe(); g.reload(); } }

  return html`<div class="page">
    <${Header} title="Gruppinställningar" back />
    <form class="form pad" onSubmit=${save}>
      <${ImagePicker} current=${grp.avatar_url} name=${grp.name} onFile=${setFile} label="Byt gruppbild" />
      <label>Namn<input required value=${name ?? grp.name} onInput=${(e) => setName(e.target.value)} /></label>
      <label>Beskrivning<${MentionField} rows="3" value=${desc ?? grp.description ?? ''} onChange=${setDesc} /></label>
      <${SelfType} value=${selfType === undefined ? grp.self_type : selfType} onChange=${setSelfType} />
      <label>Hemsida <small>(valfri)</small><input inputmode="url" autocapitalize="off" value=${homepage ?? grp.homepage ?? ''} onInput=${(e) => setHomepage(e.target.value)} placeholder="https://…" /></label>
      <${PlaceFields} value=${where || { country: grp.country || 'Sverige', region: grp.region || '', city: grp.city || '', address: grp.address || '', postcode: grp.postcode || null, lat: grp.lat ?? null, lng: grp.lng ?? null }} onChange=${setWhere} />
      <button class="btn primary block">Spara</button>
    </form>

    <div class="label pad-x">Medlemmar och admins</div>
    <p class="hint pad-x small">Verifiera de medlemmar ni vet är med i gruppen på riktigt – de får en bock bredvid namnet.</p>
    ${!grp.locked && html`<${AddMember} groupId=${id} members=${grp.members} onAdded=${g.reload} />`}
    ${grp.locked ? html`<p class="hint pad">Gruppen är låst: medlemmarna är Redaktionen. Lägg till eller ta bort någon via personens profil (Lägg till i / Ta bort ur Redaktionen).</p>` : html`<div class="list">
      ${grp.members.map((m) => {
        const me = m.user.id === s.me.id;
        return html`<div class="row" key=${m.user.id}>
          <${Avatar} src=${m.user.avatar_url} name=${m.user.name} size=${40} />
          <span class="row-main"><strong>${m.user.name}${me ? ' (du)' : ''}${m.verified && html`<${VerifiedBadge} />`}</strong><small class="muted">${m.role === 'admin' ? 'Admin' : 'Medlem'}${m.verified ? ' · verifierad' : ''}</small></span>
          <span class="btnrow">
            <button class="btn small" onClick=${() => act(() => api.setMemberVerified(id, m.user.id, !m.verified), m.verified ? 'Verifieringen är borttagen' : `${m.user.name} är verifierad`)}>${m.verified ? 'Ta bort verifiering' : 'Verifiera'}</button>
            ${m.role === 'admin'
              ? html`<button class="btn small" onClick=${() => act(() => api.setMemberRole(id, m.user.id, 'member'), `${m.user.name} är inte längre admin`)}>Ta bort som admin</button>`
              : html`<button class="btn small primary" onClick=${() => act(() => api.setMemberRole(id, m.user.id, 'admin'), `${m.user.name} är nu admin`)}>Gör till admin</button>`}
            ${!me && html`<button class="btn small danger" onClick=${() => confirm(`Ta bort ${m.user.name} ur gruppen?`) && act(() => api.removeMember(id, m.user.id), 'Borttagen ur gruppen')}>Ta bort</button>`}
          </span></div>`;
      })}
    </div>`}
    <div class="pad danger-zone">
      <button class="btn danger block" onClick=${async () => {
        if (!confirm(`Ta bort ${grp.name}? Gruppens alla inlägg, kommentarer och projekt tas också bort. Det går inte att ångra.`)) return;
        if (await attempt(() => api.deleteGroup(id), 'Gruppen togs bort')) { await refreshMe(); go('/'); }
      }}>Ta bort gruppen</button>
    </div>
    <p class="hint pad">Den som skapar en grupp blir admin. Admins kan ändra namn, beskrivning och bild, lägga till och ta bort medlemmar, utse fler admins och publicera inlägg som gruppen. Alla medlemmar kan skapa och redigera gruppens projekt.
      Om sista admin lämnar blir den som varit med längst admin. Om ingen admin varit inloggad på ett år mejlas admins, och efter 30 dagar tar den medlem som varit med längst över.</p>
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
    const g = await attempt(() => api.createGroup({ name, description: desc, homepage, ...where, selfType, adminTerms: true, avatarFile: file }), 'Gruppen är skapad – du är admin');
    setBusy(false);
    if (g) { await refreshMe(); go(next ? (next === '/ny' ? '/ny?grupp=' + g.id : next) : '/grupp/' + g.id); }
  }
  return html`<div class="page">
    <${Header} title="Ny grupp" back />
    <form class="form pad" onSubmit=${submit}>
      <${ImagePicker} name=${name} onFile=${setFile} label="Välj gruppbild" />
      <label>Namn<input required value=${name} onInput=${(e) => setName(e.target.value)} placeholder="t.ex. Gråvattengruppen Gottsunda" /></label>
      <label>Beskrivning<${MentionField} rows="3" value=${desc} onChange=${setDesc} placeholder="Vad gör ni? Vilka är ni?" /></label>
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

// Första steget för den som saknar plats (t.ex. konton skapade med Google): var håller du till?
function HomeStep({ groups }) {
  const [home, setHome] = useState(emptyHome);
  async function save(e) {
    e.preventDefault();
    const bad = checkHome(home);
    if (bad) return toast(bad);
    if (await attempt(() => api.updateProfile({ home }), 'Platsen sparades')) await refreshMe();
  }
  return html`<form class="form pad card welcome-place" onSubmit=${save}>
    <${HomePlaceFields} value=${home} onChange=${setHome} groups=${groups} />
    <button class="btn primary block">Spara plats</button>
  </form>`;
}

export function Welcome() {
  const s = useStore();
  const groups = useAsync(() => api.listGroups(), []);
  const skip = () => { try { localStorage.setItem('valkommen-skippad', '1'); } catch { /* ok */ } go('/'); };
  return html`<div class="page">
    <div class="pad welcome">
      <h1>Välkommen, ${s.me.name.split(' ')[0]}!</h1>
      ${!s.me.home && html`<${HomeStep} groups=${groups.data} />`}
      <p>Gå med i de grupper du är med i, eller skapa en ny. Det går att ändra senare.</p>
      <a class="btn block" href="#/ny-grupp?next=/valkommen">+ Skapa en ny grupp</a>
    </div>
    <div class="list">
      ${!s.memberOf.size && html`<button class="row skip-row" onClick=${skip}><span class="avatar plus">→</span>
        <span class="row-main"><strong>Skippa för nu</strong><small class="muted">Gå med i grupper senare via + på din profil</small></span></button>`}
      ${groups.loading && !groups.data ? html`<${Loading} />` : (groups.data || []).filter((g) => !g.locked).map((g) => html`<${GroupRow} key=${g.id} group=${g} onChange=${groups.reload} />`)}
    </div>
    ${s.memberOf.size > 0 && html`<div class="pad"><button class="btn block primary" onClick=${skip}>Klar – till flödet</button></div>`}
  </div>`;
}
