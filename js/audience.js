// Vem något kommer från, och vilka som ser det - samma val överallt där man lägger upp något
// (inlägg, evenemang, marknad, forumtrådar, nya samtal …). Ändras något här gäller det alla formulär.
//
//   const a = useAudience({ initialGroup, editing });
//   <${AudienceFields} a=${a} />
//   a.validate() → felmeddelande eller null;  a.payload() → { groupId, place, asGroup, visibleTo };  a.load(post)
//
// Platsen kommer från avsändaren: ens egen plats (profilen) eller gruppens. Hur långt ut man ser väljer den som läser.
import { html, useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';
import { useStore, useAsync, attempt, refreshMe } from './store.js';
import { Avatar, AnonAvatar, GroupPicker, GroupsPicker } from './ui.js';
import { FOLLOWING_ID, regionName, LEVELS } from './util.js';
import { HomePlaceFields, checkHome, emptyHome, PlaceDropdown, usePlaceExtras } from './views/place.js';
import { ZoomSlider } from './views/feed.js';

export function useAudience({ initialGroup = null, editing = false, noun = 'posten' } = {}) {
  const s = useStore();
  const myGroups = s.myGroups;
  const member = !!(initialGroup && s.memberOf.has(initialGroup));
  const [groupId, setGroupId] = useState(member ? initialGroup : myGroups[0]?.id || null);
  const [personal, setPersonal] = useState(!member);   // förvalt: från en själv
  const [asGroup, setAsGroup] = useState(false);       // admins kan publicera som gruppen
  const [anon, setAnon] = useState(false);             // anonymt: ingen avsändare syns, och det hamnar inte på någon profil
  const [vis, setVis] = useState('all');               // Synlighet: 'all' (alla), 'group' (gruppen det relaterar till), 'following' (de jag följer) eller 'pick' (valda grupper)
  const [visibleTo, setVisibleTo] = useState([]);      // de valda grupperna (Välj)
  const [where, setWhere] = useState(() => (s.me.home ? { ...emptyHome(), ...s.me.home } : emptyHome()));
  const [joining, setJoining] = useState(false);
  const [step, setStep] = useState(editing ? 2 : 0);   // AudienceSteps: 0 Relaterar till, 1 vem som ser, 2 klart
  const [placeMissing] = useState(() => !!checkHome(where));
  const placeGroups = useAsync(() => api.listGroups(), []);
  // Förvalt: den grupp man postat mest i (om man inte kommit från en grupp eller redigerar).
  const groupTouched = useRef(!!initialGroup || editing);
  const myPosts = useAsync(() => (groupTouched.current ? Promise.resolve([]) : api.listPosts({ authorId: s.me.id, limit: 200 })), []);
  useEffect(() => {
    if (groupTouched.current || !myPosts.data?.length) return;
    const n = {};
    for (const p of myPosts.data) if (p.group_id && s.memberOf.has(p.group_id)) n[p.group_id] = (n[p.group_id] || 0) + 1;
    const best = Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0];
    if (best) setGroupId(best);
  }, [myPosts.data]);

  const noGroups = myGroups.length === 0;
  const isPersonal = anon || personal || noGroups || !groupId;
  const groupById = (id) => (placeGroups.data || []).find((g) => g.id === id) || myGroups.find((g) => g.id === id);
  const group = isPersonal ? null : groupById(groupId) || null;
  const isAdmin = !isPersonal && s.adminOf.has(groupId);
  // Publicera som gruppen: bara i grupper som Redaktionen verifierat (att gruppen sköts av någon som får tala för den).
  const gv = !isPersonal && groupById(groupId);
  const speaks = isAdmin && !!gv && (!!gv.speaks_verified_at || !!gv.locked);
  // Vilka grupper som ser det: gruppen det relaterar till, eller de man valt.
  // Anonymt: "Bara de jag följer" går inte (ingen vet vem det är från).
  const visNow = (vis === 'group' && isPersonal) || (vis === 'following' && anon) ? 'all' : vis;
  const shownTo = visNow === 'group' ? [groupId] : visNow === 'following' ? [FOLLOWING_ID] : visNow === 'pick' ? visibleTo : [];
  const onlyGroups = shownTo.map(groupById).filter(Boolean);

  return {
    s, myGroups, noGroups, isPersonal, group, groupId, where, placeMissing, placeGroups, isAdmin, speaks,
    asGroup, anon, vis: visNow, visibleTo, onlyGroups, joining, noun, step,
    setGroupId, setStep, setPersonal, setAsGroup, setAnon, setWhere, setVis, setVisibleTo, setJoining,
    touch: () => { groupTouched.current = true; },
    validate() {
      if (!isPersonal && groupId && !s.memberOf.has(groupId)) return 'Gå med i gruppen först - eller välj en annan grupp.';
      if (visNow === 'pick' && !visibleTo.length) return `Välj vilka grupper som ska se ${noun} - eller välj Alla.`;
      if (isPersonal && !anon && checkHome(where)) return checkHome(where).replace('du håller till i', `${noun} gäller`);
      return null;
    },
    payload: () => ({
      groupId: isPersonal ? null : groupId,
      place: isPersonal ? where : null,
      asGroup: !anon && speaks && asGroup,
      anonymous: anon,
      visibleTo: shownTo.filter(Boolean),
    }),
    // Fyll i från något som redigeras (inlägg, tråd eller samtal).
    load(p) {
      groupTouched.current = true;
      setGroupId(p.group_id); setPersonal(!p.group_id); setAsGroup(!!p.as_group); setAnon(!!p.anonymous);
      const v = p.visible_to || [];
      if (!v.length) setVis('all'); else if (v.length === 1 && v[0] === FOLLOWING_ID) setVis('following'); else if (p.group_id && v.length === 1 && v[0] === p.group_id) setVis('group'); else { setVis('pick'); setVisibleTo(v); }
      if (!p.group_id && p.country) setWhere({ ...emptyHome(), country: p.country, region: p.region || '', city: p.city || '', postcode: p.postcode || null });
    },
  };
}

export function AudienceFields({ a, allowAsGroup = true }) {
  const { s, myGroups, noGroups, isPersonal, groupId, placeGroups } = a;
  const g0 = a.group || myGroups.find((g) => g.id === groupId) || myGroups[0];
  const names = a.onlyGroups.map((g) => g.name).join(', ');
  if (a.anon) return html`<div class="set-row">
      <div class="set-label">Relaterar till</div>
      <div class="set-body"><div class="rel-choice"><div class="rel-opt on"><${AnonAvatar} size=${28} /><strong>Anonym</strong></div></div>
        <small class="muted">Ett anonymt inlägg förblir anonymt.</small>
        <${RelevantSlider} a=${a} /></div>
    </div>
    <div class="set-row">
      <div class="set-label">Välj vem som ska kunna se posten</div>
      <div class="set-body"><div class="vis-opts" role="radiogroup" aria-label="Välj vem som ska kunna se posten">
        <label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'all'} onChange=${() => a.setVis('all')} /><span>Alla</span></label>
        <label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'pick'} onChange=${() => a.setVis('pick')} /><span>Välj fritt</span></label></div>
        ${a.vis === 'pick' && html`<${GroupsPicker} groups=${myGroups} others=${placeGroups.data || []} value=${a.visibleTo} onChange=${a.setVisibleTo} />`}</div>
    </div>`;
  return html`<div class="set-row">
      <div class="set-label">Relaterar till</div>
      <div class="set-body">
        <div class="rel-choice" role="radiogroup" aria-label="Relaterar till">
          <button type="button" role="radio" aria-checked=${isPersonal} class=${'rel-opt' + (isPersonal ? ' on' : '')}
            onClick=${() => { a.setPersonal(true); a.setAsGroup(false); if (!a.visibleTo.length) a.setLimit(false); }}>
            <${Avatar} src=${s.me.avatar_url} name=${s.me.name} size=${28} /><strong>${s.me.name}</strong><span class="rel-dot"></span></button>
          ${noGroups ? html`<a class="rel-opt" href="#/valkommen"><span class="rel-icon">+</span><strong>Gå med i en grupp för att posta där</strong></a>`
          : isPersonal ? html`<button type="button" role="radio" aria-checked=${false} class="rel-opt"
              onClick=${() => { a.touch(); a.setPersonal(false); a.setGroupId(g0.id); }}>
              <${Avatar} src=${g0.avatar_url} name=${g0.name} size=${28} /><strong>${g0.name}</strong><span class="rel-dot"></span></button>`
          : html`<div class="rel-opt on rel-group" role="radio" aria-checked="true"><${GroupPicker} groups=${myGroups} others=${placeGroups.data || []} value=${groupId}
              onChange=${(id) => { a.touch(); a.setGroupId(id); a.setPersonal(false); a.setAsGroup(false); }} /></div>`}
        </div>
        ${!isPersonal && groupId && !s.memberOf.has(groupId) && html`<div class="nudge join-first">
          <span>Du är inte med i <b>${a.group?.name || 'gruppen'}</b>. Gå med för att kunna posta där.</span>
          <button type="button" class="btn small primary" disabled=${a.joining} onClick=${async () => {
            a.setJoining(true);
            if (await attempt(() => api.joinGroup(groupId), `Du är med i ${a.group?.name || 'gruppen'}`)) await refreshMe();
            a.setJoining(false);
          }}>Gå med</button></div>`}
        ${isPersonal && html`<${HomePlaceFields} value=${a.where} onChange=${a.setWhere} groups=${placeGroups.data} legend="Relevant för" chooseLevel=${false} />`}

        ${allowAsGroup && a.speaks && html`<label class="check aud-check">
          <input type="checkbox" checked=${a.asGroup} onChange=${(e) => a.setAsGroup(e.target.checked)} />
          <span><b>Publicera som gruppen (bara admin)</b><small>Gruppen visas som huvudavsändare, inte du</small></span></label>`}
        ${allowAsGroup && a.isAdmin && !a.speaks && html`<small class="muted aud-unverified">Du kan publicera som gruppen när Redaktionen har verifierat den.</small>`}

      </div>
    </div>

    <div class="set-row">
      <div class="set-label">Välj vem som ska kunna se posten</div>
      <div class="set-body">
        <small class="muted vis-hint">Välj vem som kan se ${a.noun}.</small>
        <div class="vis-opts" role="radiogroup" aria-label="Välj vem som ska kunna se posten">
          <label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'all'} onChange=${() => a.setVis('all')} /><span>Alla</span></label>
          ${!isPersonal && a.group && html`<label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'group'} onChange=${() => a.setVis('group')} />
            <span>Bara ${a.group.name}</span></label>`}
          <label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'following'} onChange=${() => a.setVis('following')} /><span>Bara de jag följer</span></label>
          <label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'pick'}
            onChange=${() => { a.setVis('pick'); if (!a.visibleTo.length && !isPersonal && groupId) a.setVisibleTo([groupId]); }} /><span>Välj fritt</span></label>
        </div>
        ${a.vis === 'pick' && html`<${GroupsPicker} groups=${myGroups} others=${placeGroups.data || []} value=${a.visibleTo} onChange=${a.setVisibleTo} />`}
        ${a.vis === 'following' && html`<small class="muted">Bara de du följer ser ${a.noun} - personer, och verifierade medlemmar i grupper du följer.</small>`}
        ${(a.vis === 'group' || a.vis === 'pick') && names && html`<small class="muted">Bara verifierade medlemmar i ${names} ser ${a.noun}. Andra ser inte att ${a.noun === "samtalet" ? "det" : "den"} finns.</small>`}
      </div>
    </div>`;
}

// Samma val som AudienceFields, men steg för steg: Relaterar till fälls ihop när man valt, sedan vem som kan se det,
// sedan resten av formuläret (a.step === 2). Rubriken på ett ihopfällt steg öppnar det igen.
// only: 'rel' (bara Relaterar till) eller 'vis' (bara Välj vem som kan se det) - då kan formuläret lägga vem som ser det sist.
// visN: numret på Välj vem som kan se det. visReady: false = steget är inte på tur än (grått), fast Relaterar till är klart.
// allowAnon: sista valet i Relaterar till är Anonym (inlägg, inte finansiering).
export function AudienceSteps({ a, allowAsGroup = true, allowAnon = false, only = null, visN = 2, visReady = true }) {
  const { s, myGroups, noGroups, isPersonal, groupId } = a;
  const later = (fn) => setTimeout(fn, 220);   // man hinner se valet innan steget fälls ihop
  // Inget är förvalt: man trycker själv på ett val, och då går man vidare (även om det råkar vara samma som standard).
  const [relPicked, setRelPicked] = useState(a.step > 0);
  const [visPicked, setVisPicked] = useState(a.step > 1);
  const needsPlace = isPersonal && !a.anon && !!checkHome(a.where);
  // Synlighetssteget ritas för sig (only="vis") - där gäller valet som gjordes i Relaterar till.
  const anon = (allowAnon || only === 'vis') && a.anon;
  useEffect(() => { if (only !== 'vis' && !allowAnon && a.anon) a.setAnon(false); }, [allowAnon]);
  const pickRel = (personal, id, anonymous = false) => {
    setRelPicked(true); a.touch(); a.setPersonal(personal); a.setAsGroup(false); a.setAnon(anonymous);
    if (anonymous && a.vis === 'following') a.setVis('all');
    if (!personal) a.setGroupId(id);
    if (a.vis === 'group' && personal) a.setVis('all');
    // En grupp: platsen är gruppens, så steget fälls ihop direkt. Från en själv eller anonymt: man väljer först vad det
    // är relevant för (förifyllt med ens egen plats) och trycker Klar.
    if (!personal && s.memberOf.has(id)) later(() => a.setStep((x) => (x === 0 ? 1 : x)));
  };
  // Steget som visas som "på tur": Välj vem som kan se det väntar tills formuläret säger att det är dags (visReady).
  const cur = a.step === 1 && !visReady ? 0.5 : a.step;
  const relOpen = a.step === 0, visOpen = cur === 1;
  const placeName = a.where.city || (a.where.region && regionName(a.where.region)) || a.where.country || (anon ? 'Hela världen' : '');
  const relName = (anon ? 'Anonym' : isPersonal ? s.me.name : a.group?.name || '') + (isPersonal && placeName ? ` · ${placeName}` : '');
  const visName = a.vis === 'all' ? 'Alla' : a.vis === 'group' ? `Bara ${a.group?.name || ''}` : a.vis === 'following' ? 'Bara de jag följer' : a.onlyGroups.map((g) => g.name).join(', ') || 'Välj fritt';
  const head = (n, label, value, avatar) => html`<button type="button" class=${'aud-head' + (cur === n ? ' open' : '') + (cur < n ? ' later' : '')}
      aria-expanded=${cur === n} disabled=${cur < n}
      onClick=${() => { if (a.step !== n) a.setStep(n); else if (n === 0 ? relPicked && !needsPlace : visPicked) a.setStep(n === 0 ? 1 : 2); }}>
      <span class="aud-num" aria-hidden="true">${cur > n ? html`<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : (n === 1 ? visN : n + 1)}</span>
      <span class="aud-label">${label}</span>
      ${cur > n && html`<span class="aud-val">${avatar}<span>${value}</span></span>`}
      ${cur >= n && html`<${Chevron} up=${cur === n} />`}
    </button>`;
  const me = s.me;
  return html`<div class="aud-steps">
    ${only !== 'vis' && html`<section class=${'aud-step' + (relOpen ? ' open' : '')}>
      ${head(0, 'Relaterar till', relName, anon ? html`<${AnonAvatar} size=${22} />` : isPersonal ? html`<${Avatar} src=${me.avatar_url} name=${me.name} size=${22} />` : a.group && html`<${Avatar} src=${a.group.avatar_url} name=${a.group.name} size=${22} />`)}
      ${relOpen && html`<div class="rel-choice" role="radiogroup" aria-label="Relaterar till">
        ${myGroups.map((g) => html`<button type="button" role="radio" key=${g.id} aria-checked=${relPicked && !isPersonal && groupId === g.id}
          class=${'rel-opt' + (relPicked && !isPersonal && groupId === g.id ? ' on' : '')} onClick=${() => pickRel(false, g.id)}>
          <${Avatar} src=${g.avatar_url} name=${g.name} size=${28} /><strong>${g.name}</strong><span class="rel-dot"></span></button>`)}
        ${noGroups && html`<a class="rel-opt" href="#/valkommen"><span class="rel-icon">+</span><strong>Gå med i en grupp för att posta där</strong></a>`}
        <button type="button" role="radio" aria-checked=${relPicked && isPersonal && !anon} class=${'rel-opt' + (relPicked && isPersonal && !anon ? ' on' : '')} onClick=${() => pickRel(true)}>
          <${Avatar} src=${me.avatar_url} name=${me.name} size=${28} /><strong>${me.name} <span class="muted bara-mig">(bara mig)</span></strong><span class="rel-dot"></span></button>
        ${allowAnon && html`<button type="button" role="radio" aria-checked=${relPicked && anon} class=${'rel-opt' + (relPicked && anon ? ' on' : '')} onClick=${() => pickRel(true, null, true)}>
          <${AnonAvatar} size=${28} /><strong>Anonym</strong><span class="rel-dot"></span></button>`}
      </div>
      ${relPicked && anon && html`<small class="muted aud-anon">Ingen ser vem som lagt upp det, och det syns inte på din profil - bara i flikarna där det hör hemma.</small>`}
      ${relPicked && isPersonal && html`${anon ? html`<${RelevantSlider} a=${a} />` : html`<${HomePlaceFields} value=${a.where} onChange=${a.setWhere} groups=${a.placeGroups.data} legend="Relevant för" chooseLevel=${false} />`}
        <div class="aud-done"><button type="button" class="btn small primary" disabled=${needsPlace} onClick=${() => a.setStep((x) => (x === 0 ? 1 : x))}>Klar</button></div>`}`}
      ${relPicked && allowAsGroup && a.speaks && !anon && html`<label class="check aud-check">
        <input type="checkbox" checked=${a.asGroup} onChange=${(e) => a.setAsGroup(e.target.checked)} />
        <span><b>Publicera som gruppen (bara admin)</b><small>Gruppen visas som huvudavsändare, inte du</small></span></label>`}
      ${relPicked && allowAsGroup && a.isAdmin && !a.speaks && html`<small class="muted aud-unverified">Du kan publicera som gruppen när Redaktionen har verifierat den.</small>`}
    </section>`}

    ${only !== 'rel' && html`<section class=${'aud-step' + (visOpen ? ' open' : '')}>
      ${head(1, 'Välj vem som kan se det', visName)}
      ${visOpen && html`<div class="rel-choice" role="radiogroup" aria-label="Välj vem som kan se det">
        <button type="button" role="radio" aria-checked=${visPicked && a.vis === 'all'} class=${'rel-opt' + (visPicked && a.vis === 'all' ? ' on' : '')}
          onClick=${() => { setVisPicked(true); a.setVis('all'); later(() => a.setStep(2)); }}><strong>Alla</strong><span class="rel-dot"></span></button>
        ${!isPersonal && a.group && html`<button type="button" role="radio" aria-checked=${visPicked && a.vis === 'group'} class=${'rel-opt' + (visPicked && a.vis === 'group' ? ' on' : '')}
          onClick=${() => { setVisPicked(true); a.setVis('group'); later(() => a.setStep(2)); }}><strong>Bara ${a.group.name}</strong><span class="rel-dot"></span></button>`}
        ${!anon && html`<button type="button" role="radio" aria-checked=${visPicked && a.vis === 'following'} class=${'rel-opt' + (visPicked && a.vis === 'following' ? ' on' : '')}
          onClick=${() => { setVisPicked(true); a.setVis('following'); later(() => a.setStep(2)); }}><strong>Bara de jag följer</strong><span class="rel-dot"></span></button>`}
        <button type="button" role="radio" aria-checked=${visPicked && a.vis === 'pick'} class=${'rel-opt' + (visPicked && a.vis === 'pick' ? ' on' : '')}
          onClick=${() => { setVisPicked(true); a.setVis('pick'); if (!a.visibleTo.length && !isPersonal && groupId) a.setVisibleTo([groupId]); }}>
          <strong>Välj fritt</strong><span class="rel-dot"></span></button>
      </div>
      ${visPicked && a.vis === 'pick' && html`<${GroupsPicker} groups=${myGroups} others=${a.placeGroups.data || []} value=${a.visibleTo} onChange=${a.setVisibleTo} />`}
      ${visPicked && a.vis === 'following' && html`<small class="muted">Bara de du följer ser ${a.noun} - personer, och verifierade medlemmar i grupper du följer.</small>`}
      ${visPicked && (a.vis === 'group' || a.vis === 'pick') && a.onlyGroups.length > 0 && html`<small class="muted">Bara verifierade medlemmar i ${a.onlyGroups.map((g) => g.name).join(', ')} ser ${a.noun}. Andra ser inte att ${a.noun === "samtalet" ? "det" : "den"} finns.</small>`}`}
    </section>`}
  </div>`;
}
const Chevron = ({ up }) => html`<svg class="aud-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d=${up ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Fler steg i samma stil som Relaterar till / vem som kan se det: en numrerad rubrik, och innehållet under när steget är öppet.
// state: 'later' (inte än, grå), 'next' (nästa: stängd men går att trycka på), 'open' eller 'done' (bock, och value visas till höger). onHead: tryck på rubriken.
export function StepSection({ n, label, state, value, onHead, children }) {
  return html`<section class=${'aud-step' + (state === 'open' ? ' open' : '')}>
    <button type="button" class=${'aud-head' + (state === 'open' ? ' open' : '') + (state === 'later' ? ' later' : '')}
      aria-expanded=${state === 'open'} disabled=${state === 'later' || !onHead} onClick=${onHead}>
      <span class="aud-num" aria-hidden="true">${state === 'done' ? html`<svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` : n}</span>
      <span class="aud-label">${label}</span>
      ${state === 'done' && value && html`<span class="aud-val">${value}</span>`}
      ${state !== 'later' && onHead && html`<${Chevron} up=${state === 'open'} />`}
    </button>
    ${state === 'open' && html`<div class="step-body">${children}</div>`}
  </section>`;
}

// Anonymt: Relevant för väljs med samma reglage som överst i flödet - från stadsdelen ut till hela världen.
// Förifyllt med ens egen plats. Trycker man på namnet (eller den tomma ringen) väljer man en annan plats.
const levelOf = (w) => (w.postcode || w.district ? 'district' : w.city ? 'city' : w.region ? 'region' : w.country ? 'country' : 'world');
const upTo = (p, level) => {
  const i = LEVELS.indexOf(level);
  return { ...emptyHome(), country: i >= 1 ? p.country || null : null, region: i >= 2 ? p.region || null : null, city: i >= 3 ? p.city || null : null,
    postcode: i >= 4 ? p.postcode || null : null, district: i >= 4 ? p.district || null : null };
};
function RelevantSlider({ a }) {
  const s = useStore();
  const extras = usePlaceExtras();
  const [base, setBase] = useState(() => ({ ...(s.me.home || {}), ...Object.fromEntries(Object.entries(a.where).filter(([, v]) => v)) }));
  const [level, setLevel] = useState(() => levelOf(a.where));
  const [picking, setPicking] = useState(null);
  const view = { ...base, level };
  const use = (p, l) => { setLevel(l); a.setWhere(upTo(p, l)); };
  return html`<fieldset class="aud-relevant"><legend>Relevant för</legend>
    <div class="zoom-row"><${ZoomSlider} view=${view} onChange=${(v) => use(base, v.level)} onPick=${setPicking} /></div>
    ${picking && html`<${PlaceDropdown} level=${picking} place=${view} groups=${a.placeGroups.data || []} extras=${extras} countries=${s.countries}
      onPick=${(p) => { const nb = { ...base, ...p }; for (const k of LEVELS.slice(LEVELS.indexOf(p.level) + 1)) { if (k === 'district') { nb.postcode = p.postcode || null; nb.district = p.district || null; } else nb[k] = p[k] || ''; } setBase(nb); use(nb, p.level); }}
      onClose=${() => setPicking(null)} />`}
  </fieldset>`;
}
