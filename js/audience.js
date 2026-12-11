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
import { Avatar, GroupPicker, GroupsPicker } from './ui.js';
import { HomePlaceFields, checkHome, emptyHome } from './views/place.js';

export function useAudience({ initialGroup = null, editing = false, noun = 'posten' } = {}) {
  const s = useStore();
  const myGroups = s.myGroups;
  const member = !!(initialGroup && s.memberOf.has(initialGroup));
  const [groupId, setGroupId] = useState(member ? initialGroup : myGroups[0]?.id || null);
  const [personal, setPersonal] = useState(!member);   // förvalt: från en själv
  const [asGroup, setAsGroup] = useState(false);       // admins kan publicera som gruppen
  const [vis, setVis] = useState('all');               // Synlighet: 'all' (alla), 'group' (gruppen det relaterar till) eller 'pick' (valda grupper)
  const [visibleTo, setVisibleTo] = useState([]);      // de valda grupperna (Välj)
  const [where, setWhere] = useState(() => (s.me.home ? { ...emptyHome(), ...s.me.home } : emptyHome()));
  const [joining, setJoining] = useState(false);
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
  const isPersonal = personal || noGroups || !groupId;
  const groupById = (id) => (placeGroups.data || []).find((g) => g.id === id) || myGroups.find((g) => g.id === id);
  const group = isPersonal ? null : groupById(groupId) || null;
  const isAdmin = !isPersonal && s.adminOf.has(groupId);
  // Vilka grupper som ser det: gruppen det relaterar till, eller de man valt.
  const visNow = vis === 'group' && isPersonal ? 'all' : vis;
  const shownTo = visNow === 'group' ? [groupId] : visNow === 'pick' ? visibleTo : [];
  const onlyGroups = shownTo.map(groupById).filter(Boolean);

  return {
    s, myGroups, noGroups, isPersonal, group, groupId, where, placeMissing, placeGroups, isAdmin,
    asGroup, vis: visNow, visibleTo, onlyGroups, joining, noun,
    setGroupId, setPersonal, setAsGroup, setWhere, setVis, setVisibleTo, setJoining,
    touch: () => { groupTouched.current = true; },
    validate() {
      if (!isPersonal && groupId && !s.memberOf.has(groupId)) return 'Gå med i gruppen först - eller välj en annan grupp.';
      if (visNow === 'pick' && !visibleTo.length) return `Välj vilka grupper som ska se ${noun} - eller välj Alla.`;
      if (isPersonal && placeMissing && checkHome(where)) return checkHome(where).replace('du håller till i', `${noun} gäller`);
      return null;
    },
    payload: () => ({
      groupId: isPersonal ? null : groupId,
      place: isPersonal ? where : null,
      asGroup: isAdmin && asGroup,
      visibleTo: shownTo.filter(Boolean),
    }),
    // Fyll i från något som redigeras (inlägg, tråd eller samtal).
    load(p) {
      groupTouched.current = true;
      setGroupId(p.group_id); setPersonal(!p.group_id); setAsGroup(!!p.as_group);
      const v = p.visible_to || [];
      if (!v.length) setVis('all'); else if (p.group_id && v.length === 1 && v[0] === p.group_id) setVis('group'); else { setVis('pick'); setVisibleTo(v); }
      if (!p.group_id && p.country) setWhere({ ...emptyHome(), country: p.country, region: p.region || '', city: p.city || '', postcode: p.postcode || null });
    },
  };
}

export function AudienceFields({ a, allowAsGroup = true }) {
  const { s, myGroups, noGroups, isPersonal, groupId, placeGroups } = a;
  const g0 = a.group || myGroups.find((g) => g.id === groupId) || myGroups[0];
  const names = a.onlyGroups.map((g) => g.name).join(', ');
  return html`<div class="set-row">
      <div class="set-label">Relaterar till</div>
      <div class="set-body">
        <div class="rel-choice" role="radiogroup" aria-label="Relaterar till">
          <button type="button" role="radio" aria-checked=${isPersonal} class=${'rel-opt' + (isPersonal ? ' on' : '')}
            onClick=${() => { a.setPersonal(true); a.setAsGroup(false); if (!a.visibleTo.length) a.setLimit(false); }}>
            <${Avatar} src=${s.me.avatar_url} name=${s.me.name} size=${28} /><strong>${s.me.name}</strong><span class="rel-dot"></span></button>
          ${noGroups ? html`<a class="rel-opt" href="#/sok?flik=grupper"><span class="rel-icon">+</span><strong>Gå med i en grupp för att posta där</strong></a>`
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
        ${isPersonal && a.placeMissing && html`<${HomePlaceFields} value=${a.where} onChange=${a.setWhere} groups=${placeGroups.data} legend=${`Var gäller ${a.noun}?`} chooseLevel=${false} />`}

        ${allowAsGroup && a.isAdmin && html`<label class="check aud-check">
          <input type="checkbox" checked=${a.asGroup} onChange=${(e) => a.setAsGroup(e.target.checked)} />
          <span><b>Publicera som gruppen (bara admin)</b><small>Gruppen visas som huvudavsändare, inte du</small></span></label>`}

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
          ${!noGroups && html`<label class="check"><input type="radio" name="synlighet" checked=${a.vis === 'pick'}
            onChange=${() => { a.setVis('pick'); if (!a.visibleTo.length) a.setVisibleTo(!isPersonal && groupId ? [groupId] : myGroups[0] ? [myGroups[0].id] : []); }} /><span>Välj</span></label>`}
        </div>
        ${a.vis === 'pick' && html`<${GroupsPicker} groups=${myGroups} others=${placeGroups.data || []} value=${a.visibleTo} onChange=${a.setVisibleTo} />`}
        ${a.vis !== 'all' && names && html`<small class="muted">Bara verifierade medlemmar i ${names} ser ${a.noun}. Andra ser inte att ${a.noun === "samtalet" ? "det" : "den"} finns.</small>`}
      </div>
    </div>`;
}
