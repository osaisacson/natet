// "Relaterar till" och "Relevant för" – samma val överallt där man lägger upp något (inlägg, evenemang,
// marknad, forumtrådar …). Ändras något här gäller det alla formulär.
//
//   const a = useAudience({ initialGroup, editing });
//   <${AudienceFields} a=${a} />
//   a.validate() → felmeddelande eller null;  a.payload() → { groupId, place, asGroup, visibleTo, reach };  a.load(post)
import { html, useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';
import { useStore, useAsync, attempt, refreshMe } from './store.js';
import { Avatar, GroupPicker, GroupsPicker } from './ui.js';
import { HomePlaceFields, checkHome, emptyHome } from './views/place.js';
import { regionName, lookupPostcode } from './util.js';

export function useAudience({ initialGroup = null, editing = false, noun = 'inlägget' } = {}) {
  const s = useStore();
  const myGroups = s.myGroups;
  const member = !!(initialGroup && s.memberOf.has(initialGroup));
  const [groupId, setGroupId] = useState(member ? initialGroup : myGroups[0]?.id || null);
  const [personal, setPersonal] = useState(!member);   // förvalt: fristående
  const [asGroup, setAsGroup] = useState(false);       // admins kan publicera som gruppen
  const [visibleTo, setVisibleTo] = useState([]);      // "bara gruppen": vilka grupper som ser det
  const [limit, setLimit] = useState(false);
  const [reach, setReach] = useState(null);            // hur långt ut det når (null = där det hör hemma)
  const [where, setWhere] = useState(() => (s.me.home ? { ...emptyHome(), ...s.me.home, district: null } : emptyHome()));
  const [groupWhere, setGroupWhere] = useState(null);  // egen plats för just detta (annars gruppens)
  const [editPlace, setEditPlace] = useState(false);
  const [addingGroup, setAddingGroup] = useState(false);
  const [distName, setDistName] = useState(null);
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
  const groupPl = group || {};
  const homePl = isPersonal ? where : groupWhere || groupPl;
  const reachOptions = [
    homePl.postcode && ['district', distName || homePl.district || 'Stadsdelen'],
    homePl.city && ['city', homePl.city],
    homePl.region && ['region', regionName(homePl.region)],
    homePl.country && ['country', 'Hela landet'],
  ].filter(Boolean);
  if (!reachOptions.length) reachOptions.push(['city', 'Platsen']);
  useEffect(() => {
    setDistName(null);
    if (!homePl.postcode) return;
    let alive = true;
    lookupPostcode(homePl.postcode, homePl.city || '').then((h) => { if (alive && h?.district) setDistName(h.district); }, () => {});
    return () => { alive = false; };
  }, [homePl.postcode]);
  const onlyGroups = (limit && visibleTo.length ? visibleTo : groupId && !isPersonal ? [groupId] : []).map(groupById).filter(Boolean);
  const reachNow = reachOptions.some(([l]) => l === reach) ? reach : null;
  const reachLvl = reachNow || reachOptions[0][0];
  const reachIn = { district: (distName || homePl.district) ? `i ${distName || homePl.district}` : 'i stadsdelen', city: `i ${homePl.city}`, region: `i ${regionName(homePl.region)}`, country: `i hela ${homePl.country}` }[reachLvl] || 'här';
  const reachHint = reachLvl === 'country' ? `Syns ${reachIn}.` : `Syns ${reachIn} – och för den som zoomar ut.`;

  return {
    s, myGroups, noGroups, isPersonal, group, groupId, groupPl, homePl, where, groupWhere, editPlace, placeMissing, placeGroups,
    asGroup, limit, visibleTo, reachOptions, reachNow, reachLvl, reachHint, onlyGroups, addingGroup, joining, noun,
    setGroupId, setPersonal, setAsGroup, setWhere, setGroupWhere, setEditPlace, setLimit, setVisibleTo, setReach, setAddingGroup, setJoining,
    touch: () => { groupTouched.current = true; },
    validate() {
      if (!isPersonal && groupId && !s.memberOf.has(groupId)) return 'Gå med i gruppen först – eller välj en annan grupp.';
      if (limit && !visibleTo.length) return 'Välj minst en grupp, eller välj en nivå.';
      if (isPersonal && checkHome(where)) return checkHome(where).replace('du håller till i', `${noun} gäller`);
      if (!isPersonal && groupWhere && checkHome(groupWhere)) return checkHome(groupWhere).replace('du håller till i', `${noun} gäller`);
      return null;
    },
    payload: () => ({ groupId: isPersonal ? null : groupId, place: isPersonal ? where : groupWhere, asGroup: !isPersonal && asGroup && s.adminOf.has(groupId),
      visibleTo: limit ? visibleTo : [], reach: limit ? null : reachLvl }),
    // Fyll i från något som redigeras (inlägg eller tråd).
    load(p) {
      groupTouched.current = true;
      setGroupId(p.group_id); setPersonal(!p.group_id); setAsGroup(!!p.as_group); setVisibleTo(p.visible_to || []); setLimit(!!p.visible_to?.length); setReach(p.reach || null);
      if (p.group_id && (p.country || p.city)) setGroupWhere({ ...emptyHome(), country: p.country || '', region: p.region || '', city: p.city || '', postcode: p.postcode || null });
      if (!p.group_id && p.country) setWhere({ ...emptyHome(), country: p.country, region: p.region || '', city: p.city || '', postcode: p.postcode || null });
    },
  };
}

export function AudienceFields({ a, allowAsGroup = true }) {
  const { s, myGroups, noGroups, isPersonal, groupId, placeGroups } = a;
  const g0 = a.group || myGroups.find((g) => g.id === groupId) || myGroups[0];
  return html`<div class="set-row">
      <div class="set-label">Relaterar till</div>
      <div class="set-body">
        <div class="rel-choice" role="radiogroup" aria-label="Relaterar till">
          <button type="button" role="radio" aria-checked=${isPersonal} class=${'rel-opt' + (isPersonal ? ' on' : '')} onClick=${() => { a.setPersonal(true); a.setAsGroup(false); a.setEditPlace(false); }}>
            <${Avatar} src=${s.me.avatar_url} name=${s.me.name} size=${28} /><strong>Fristående (ingen grupp)</strong><span class="rel-dot"></span></button>
          ${noGroups ? html`<a class="rel-opt" href="#/sok?flik=grupper"><span class="rel-icon">+</span><strong>Gå med i en grupp för att posta där</strong></a>`
          : isPersonal ? html`<button type="button" role="radio" aria-checked=${false} class="rel-opt"
              onClick=${() => { a.touch(); a.setPersonal(false); a.setGroupId(g0.id); a.setEditPlace(false); }}>
              <${Avatar} src=${g0.avatar_url} name=${g0.name} size=${28} /><strong>${g0.name}</strong><span class="rel-dot"></span></button>`
          : html`<div class="rel-opt on rel-group" role="radio" aria-checked="true"><${GroupPicker} groups=${myGroups} others=${placeGroups.data || []} value=${groupId}
              onChange=${(id) => { a.touch(); a.setGroupId(id); a.setPersonal(false); a.setAsGroup(false); a.setGroupWhere(null); a.setEditPlace(false); }} /></div>`}
        </div>
        ${!isPersonal && groupId && !s.memberOf.has(groupId) && html`<div class="nudge join-first">
          <span>Du är inte med i <b>${a.group?.name || 'gruppen'}</b>. Gå med för att kunna posta där.</span>
          <button type="button" class="btn small primary" disabled=${a.joining} onClick=${async () => {
            a.setJoining(true);
            if (await attempt(() => api.joinGroup(groupId), `Du är med i ${a.group?.name || 'gruppen'}`)) await refreshMe();
            a.setJoining(false);
          }}>Gå med</button></div>`}
        ${allowAsGroup && !isPersonal && s.adminOf.has(groupId) && html`<label class="check as-group">
          <input type="checkbox" checked=${a.asGroup} onChange=${(e) => a.setAsGroup(e.target.checked)} />
          <span><b>Publicera som gruppen</b><small>Gruppens namn och bild visas som avsändare, med ”via ${s.me.name}” under. Bara gruppens admins kan välja det här.</small></span></label>`}
      </div>
    </div>

    <div class="set-row">
      <div class="set-label set-label-row"><span>Relevant för</span>${(!isPersonal || !a.placeMissing) && html`<button type="button" class="link subtle"
        onClick=${() => a.setEditPlace((x) => !x)}>${a.editPlace ? 'Klar' : 'Ändra plats'}</button>`}</div>
      <div class="set-body">
        ${isPersonal && (a.editPlace || a.placeMissing) && html`<${HomePlaceFields} value=${a.where} onChange=${a.setWhere} groups=${placeGroups.data} legend=${a.placeMissing ? `Var gäller ${a.noun}?` : ''} chooseLevel=${false} />`}
        ${!isPersonal && a.editPlace && html`<${HomePlaceFields} key=${groupId} value=${a.groupWhere || { ...emptyHome(), country: a.groupPl.country || '', region: a.groupPl.region || '', city: a.groupPl.city || '', postcode: a.groupPl.postcode || null }}
          onChange=${a.setGroupWhere} groups=${placeGroups.data} legend="" chooseLevel=${false} />`}
        ${!isPersonal && a.groupWhere && html`<small class="muted">Egen plats för just detta. <button type="button" class="link" onClick=${() => { a.setGroupWhere(null); a.setEditPlace(false); }}>Använd gruppens plats</button></small>`}
        <div class="reach-pills" role="radiogroup" aria-label=${`Vilka är ${a.noun} relevant för?`}>
          ${[...a.reachOptions].reverse().map(([lvl, label]) => html`<button type="button" role="radio" key=${lvl}
            aria-checked=${!a.limit && a.reachLvl === lvl} class=${!a.limit && a.reachLvl === lvl ? 'on' : ''}
            onClick=${() => { a.setLimit(false); a.setReach(lvl === a.reachOptions[0][0] ? null : lvl); }}>${label}</button>`)}
          ${(a.onlyGroups.length > 0 || !isPersonal) && html`<span class="reach-or">…eller bara</span><span class=${'reach-groups' + (a.limit ? ' on' : '')}>
            <button type="button" role="radio" aria-checked=${a.limit} class="rg-avatars" title="Bara gruppens verifierade medlemmar"
              aria-label=${`Bara ${a.onlyGroups.map((g) => g.name).join(', ') || 'gruppen'}`} onClick=${() => { a.setLimit(true); if (!a.visibleTo.length && groupId) a.setVisibleTo([groupId]); }}>
              ${a.onlyGroups.map((g) => html`<${Avatar} key=${g.id} src=${g.avatar_url} name=${g.name} size=${30} />`)}</button>
            <button type="button" class="rg-add" aria-label="Lägg till en grupp till" title="Lägg till en grupp till"
              onClick=${() => { a.setLimit(true); if (!a.visibleTo.length && groupId) a.setVisibleTo([groupId]); a.setAddingGroup(true); }}>+</button>
          </span>`}
        </div>
        <small class="muted">${a.limit ? `Bara verifierade medlemmar i ${a.onlyGroups.map((g) => g.name).join(', ') || 'gruppen'} ser ${a.noun}.` : a.reachHint}</small>
        ${a.limit && a.addingGroup && html`<${GroupsPicker} groups=${myGroups} others=${placeGroups.data || []} value=${a.visibleTo} onChange=${a.setVisibleTo} />`}
      </div>
    </div>`;
}
