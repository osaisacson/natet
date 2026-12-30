// Plats: väljaren överst (‹ Göteborg ›) och fälten där man anger var man håller till.
// Att kunna se det som händer i en stadsdel, en stad, en region, ett land eller hela världen är kärnan i appen.
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, setPlace, onRefresh } from '../store.js';

import { getOnlyCountry, withRegion, learnCityRegions, LEVELS, SE_REGIONS, placeLabel, regionName, regionKey, regionSortKey, zoomOut, zoomIn, placeFromHome, pcKey, fmtPostcode, placeKey, lookupPostcode, findDistrict, realPlaces, regionAt, countryNames, countryKey, countryName } from '../util.js';

const lc = (x) => (x || '').toLowerCase();
// Samma plats oavsett språk (Poltava = Полтавська область), se placeKey.
const samePlace = (a, b, country) => !!a && !!b && placeKey(a, country) === placeKey(b, country);
const LEVEL_TITLE = { country: 'land', region: 'region', city: 'stad', district: 'stadsdel' };

// Alla platser där det finns något, per nivå: grupper, evenemang med egen plats och ens egen plats
// (som syns i listan även om inget finns där än). Samma regler som inPlace().
function placeOptions(groups, extras = []) {
  const maps = { country: new Map(), region: new Map(), city: new Map(), district: new Map() };
  const add = (level, key, o, field) => {
    const m = maps[level]; const x = m.get(key) || { ...o, level, n: 0, ev: 0, home: false };
    if (!x.region && o.region) x.region = o.region;   // en annan rad i samma stad vet regionen
    if (field === 'home') x.home = true; else x[field]++;
    m.set(key, x);
  };
  const addAll = (g0, field) => {
    // Saknar en plats land men har region eller stad hör den till landet (finns bara ett).
    const g = !g0.country && (g0.region || g0.city) && getOnlyCountry() ? { ...g0, country: getOnlyCountry() } : g0;
    const c = countryKey(g.country);
    if (g.country) add('country', c, { country: g.country }, field);
    if (g.region) add('region', `${c}|${placeKey(g.region, g.country)}`, { region: g.region, country: g.country }, field);
    if (g.city) add('city', `${c}|${placeKey(g.city, g.country)}`, { city: g.city, region: g.region, country: g.country }, field);
    if (pcKey(g.postcode)) add('district', `${c}|${pcKey(g.postcode)}`, { postcode: fmtPostcode(g.postcode, g.country), city: g.city, region: g.region, country: g.country, district: g.district || null }, field);
  };
  for (const g of groups) addAll(g, 'n');
  for (const x of extras) addAll(x, x.kind === 'home' ? 'home' : 'ev');   // ev = annat innehåll än grupper
  const name = (o) => (o.level === 'district' ? o.postcode : o[o.level]);
  const sort = (m) => [...m.values()].sort((a, b) => b.home - a.home || b.n - a.n || b.ev - a.ev || name(a).localeCompare(name(b), 'sv'));
  return { country: sort(maps.country), region: sort(maps.region), city: sort(maps.city), district: sort(maps.district) };
}

// Alla platser där det finns något i appen (grupper, evenemang, personer), från databasen.
// Hämtas en gång och sedan igen när man drar ner för att uppdatera. Ens egen plats märks "Din plats".
let contentPlaces = null;
export function usePlaceExtras() {
  const s = useStore();
  const [rows, setRows] = useState(contentPlaces?.value || []);
  useEffect(() => {
    const load = () => (contentPlaces = { promise: api.listContentPlaces().catch(() => []) });
    if (!contentPlaces) load();
    let alive = true;
    const use = () => contentPlaces.promise.then((v) => { contentPlaces.value = v; learnCityRegions(v); if (alive) setRows(v); });
    use();
    const off = onRefresh(() => { load(); return use(); });
    return () => { alive = false; off(); };
  }, []);
  const home = s.me?.home?.country ? [{ kind: 'home', ...s.me.home }] : [];
  return [...home, ...rows.map((x) => ({ kind: 'content', ...x }))];
}

// Namnen på stadsdelarna hämtas i bakgrunden, ett postnummer i taget. Hittas inget visas bara numret.
function useDistrictNames(list) {
  const [names, setNames] = useState({});
  const key = list.map((o) => pcKey(o.postcode)).join(',');
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const o of list.slice(0, 30)) {
        const hit = await lookupPostcode(o.postcode, o.city || '');
        if (!alive) return;
        if (hit?.district) setNames((n) => ({ ...n, [pcKey(o.postcode)]: hit.district }));
      }
    })();
    return () => { alive = false; };
  }, [key]);
  return names;
}

// Platsen överst: ‹ Göteborg ›. ‹ zoomar ut ett steg. Trycker man på namnet öppnas en rullgardin med
// alternativen på samma nivå (andra städer osv.) - skriv för att söka eller välj direkt.
// › går ett steg inåt - från hela världen till ens egen plats (eller Majorna i Göteborg).
const DEFAULT_PLACE = { level: 'district', country: 'Sverige', region: 'Västra Götalands län', city: 'Göteborg', district: 'Majorna', postcode: null, postcodes: [] };
const crumbName = (place, l) => (l === 'region' ? regionName(place.region) : l === 'district' ? place.district || fmtPostcode(place.postcode, place.country) : l === 'country' ? countryName(place.country) : place[l]);

// Fältet är lika brett som namnet (Sverige, Göteborg), men aldrig bredare än att alla ikoner till höger syns.
// Får namnet inte plats radbryts det (högst två rader) och texten krymper tills det får plats.
function useFitText(text) {
  const ref = useRef();
  useEffect(() => {
    const el = ref.current;
    const bar = el?.closest('.topbar');
    if (!el || !bar) return;
    let last = '';
    const fit = () => {
      const place = el.closest('.placebar');
      const cs = getComputedStyle(bar);
      const gap = parseFloat(cs.columnGap) || 0;
      let others = 0;
      for (const c of bar.children) if (c !== place && getComputedStyle(c).display !== 'none') others += c.getBoundingClientRect().width + gap;
      for (const c of place.children) if (!c.contains(el)) others += c.getBoundingClientRect().width;
      const avail = Math.max(60, bar.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - others - 4);
      const key = Math.round(avail) + '|' + text;
      if (key === last) return;   // inget har ändrats - annars kan omräkningen trigga sig själv
      last = key;
      let size = 16;
      Object.assign(el.style, { maxWidth: avail + 'px', fontSize: size + 'px', whiteSpace: 'nowrap' });
      if (el.scrollWidth <= avail) return;
      el.style.whiteSpace = 'normal';
      while (size > 9 && (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)) el.style.fontSize = --size + 'px';
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(bar);
    for (const c of bar.children) ro.observe(c);   // t.ex. när Redaktionens checklista dyker upp
    return () => ro.disconnect();
  }, [text]);
  return ref;
}

export function PlaceSwitcher({ groups }) {
  const s = useStore();
  const place = s.place || { level: 'world' };
  const [open, setOpen] = useState(null);   // nivån vars rullgardin är öppen
  const extras = usePlaceExtras();
  const nameRef = useFitText(placeLabel(place));
  const depth = LEVELS.indexOf(place.level);
  const next = LEVELS[depth + 1];
  // En sparad plats som saknar region (t.ex. Göteborg valt innan regionen fanns) får den när platserna har hämtats.
  useEffect(() => {
    const fixed = withRegion(place);
    if (fixed !== place && fixed.region) setPlace(fixed);
  }, [place.city, place.region, extras.length]);
  // En stadsdel som bara har postnummer får sitt namn (t.ex. 752 25 → Luthagen) när det går att slå upp.
  useEffect(() => {
    if (place.level !== 'district' || place.district || !place.postcode) return;
    let alive = true;
    lookupPostcode(place.postcode, place.city || '').then((h) => { if (alive && h?.district) setPlace({ ...place, district: h.district }); });
    return () => { alive = false; };
  }, [place.level, place.postcode, place.district]);
  async function forward() {
    if (place.level === 'world') {
      const home = s.me?.home?.country ? placeFromHome(s.me.home) : null;
      if (home && home.level !== 'world') return setPlace(home);
      setPlace(DEFAULT_PLACE);
      // Majornas postnummer slås upp, så att det som hör dit syns.
      const hit = await findDistrict('Majorna', 'Göteborg');
      if (hit?.postcode) setPlace({ ...DEFAULT_PLACE, postcode: hit.postcode, postcodes: [hit.postcode] });
      return;
    }
    const inner = zoomIn(place);
    if (inner) setPlace(inner); else setOpen(next);
  }
  // Finns bara ett land börjar allt där: ingen "Hela världen", och trycker man på landet väljer man region.
  const only = s.onlyCountry;
  let out = place.level === 'world' ? null : zoomOut(place);
  if (only && out?.level === 'world') out = null;
  const pickLevel = place.level === 'world' ? 'country' : place.level;
  // Finns bara ett land går det inte att byta land: namnet syns men gör inget.
  const locked = only && pickLevel === 'country';
  return html`<div class="placebar">
      <button class="zoom" disabled=${!out} onClick=${() => setPlace(out)}
        aria-label=${out ? `Zooma ut till ${placeLabel(out)}` : 'Zooma ut'} title=${out ? placeLabel(out) : ''}>‹</button>
      <button class=${'place-btn' + (open ? ' open' : '') + (locked ? ' locked' : '')} onClick=${() => !locked && setOpen(open ? null : pickLevel)}
        aria-disabled=${locked} aria-label=${locked ? `Visar ${placeLabel(place)}` : `Visar ${placeLabel(place)}. Tryck för att byta`}>
        <span class="place-name" ref=${nameRef}>${placeLabel(place)}</span>
      </button>
      ${next && html`<button class="zoom" onClick=${forward} aria-label=${place.level === 'world' ? 'Gå till din plats' : `Välj ${LEVEL_TITLE[next]}`}
        title=${place.level === 'world' ? 'Gå till din plats' : `Välj ${LEVEL_TITLE[next]}`}>›</button>`}
    </div>
    ${open && html`<${PlaceDropdown} level=${open} place=${place} groups=${groups} extras=${extras} countries=${s.countries} onClose=${() => setOpen(null)} />`}`;
}

const PARENT = { country: null, region: 'country', city: 'region', district: 'city' };
const SEARCH_WORD = { country: 'land', region: 'region', city: 'stad', district: 'stadsdel eller postnummer' };   // det man skriver filtrerar listan

// Rullgardinen för en nivå: först det som ligger i nivån ovanför (t.ex. städerna i Västra Götaland),
// sedan resten i bokstavsordning, hopfällt per region/stad. Skriver man söks allt.
export function PlaceDropdown({ level, place, groups, extras, countries = [], onClose, onPick = setPlace }) {
  const [q, setQ] = useState('');
  const parentKey = PARENT[level];
  // Bara det som faktiskt finns i appen: grupper, evenemang och ens egen plats (och länderna från databasen).
  let opts = placeOptions(groups, extras)[level];
  if (level === 'country') {
    const have = new Set(opts.map((o) => countryKey(o.country)));
    opts = [...opts, ...countries.filter((c) => !have.has(countryKey(c))).map((c) => ({ level: 'country', country: c }))];
  }
  const names = useDistrictNames(level === 'district' ? opts.filter((o) => samePlace(o.city, place.city, place.country)).concat(opts).slice(0, 30) : []);
  const label = (o) => (level === 'district' ? names[pcKey(o.postcode)] || o.district || fmtPostcode(o.postcode, o.country) : level === 'region' ? regionName(o.region) : level === 'country' ? countryName(o.country) : o[level]);
  const groupOf = (o) => (parentKey === 'region' ? regionName(o.region) : o[parentKey]) || 'Övrigt';
  const sortName = (a, b) => regionSortKey(label(a)).localeCompare(regionSortKey(label(b)), 'sv');
  // Listan visar bara det som ligger inuti platsen man valt ovanför: regionerna i Sverige, städerna i
  // Västra Götaland, stadsdelarna i Göteborg. Andra länders regioner hör inte hit - vill man dit zoomar
  // man ut ett steg, eller skriver namnet (sökningen letar överallt, det närmaste först).
  const ancestors = LEVELS.slice(1, LEVELS.indexOf(level)).filter((k) => place[k]);
  const inside = (o) => ancestors.every((k) => (k === 'country' ? countryKey(o.country) === countryKey(place.country)
    : k === 'region' ? !o.region || samePlace(regionName(o.region), regionName(place.region), place.country)
    : samePlace(o[k], place[k], place.country)));
  const near = opts.filter(inside).sort(sortName);
  const nearSet = new Set(near);
  const needle = lc(q.trim());
  const digits = q.replace(/\D/g, '');
  const hits = needle ? opts.filter((o) => lc(label(o)).includes(needle) || (level === 'district' && digits.length >= 3 && pcKey(o.postcode).startsWith(digits)))
    .sort((a, b) => nearSet.has(b) - nearSet.has(a) || lc(label(b)).startsWith(needle) - lc(label(a)).startsWith(needle) || sortName(a, b)).slice(0, 40) : null;
  const exact = (hits || []).some((o) => lc(label(o)) === needle);
  const isOn = (o) => (level === 'district' ? pcKey(o.postcode) === pcKey(place.postcode) || (o.district && lc(o.district) === lc(place.district)) : samePlace(o[level], place[level], place.country));

  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    return () => removeEventListener('keydown', k);
  }, []);

  // Att välja tömmer nivåerna inuti (de hörde till den gamla platsen).
  function pick(o, extra = {}) {
    const keep = { country: [], region: ['country'], city: ['country', 'region'], district: ['country', 'region', 'city'] }[level];
    const base = { level };
    // Ett val ur listan tar med sin egen region och sitt land (Arvidsjaur byter region till Norrbotten);
    // något man skrivit själv behåller platsen man var på.
    for (const k of keep) base[k] = (o.fromList ? o[k] : k in o && o[k] ? o[k] : place[k]) ?? null;
    if (level === 'district') Object.assign(base, { postcode: o.postcode || null, district: names[pcKey(o.postcode)] || o.district || null, postcodes: o.postcodes || [] });
    else base[level] = o[level];
    onPick({ ...base, ...extra });
    onClose();
  }
  // Något som inte finns i appen än går att lägga till - men bara riktiga platser: länder, regioner och städer
  // som finns på OpenStreetMap, och stadsdelar via ett postnummer som finns.
  const [real, setReal] = useState({ q: '', list: null });
  useEffect(() => {
    if (!needle || exact || level === 'district' || needle.length < 2) { setReal({ q: '', list: null }); return; }
    setReal({ q: needle, list: null });
    const t = setTimeout(() => realPlaces(level, q, place.country).then((list) => setReal((r) => (r.q === needle ? { q: needle, list } : r))), 350);
    return () => clearTimeout(t);
  }, [needle, exact]);
  const have = new Set((hits || []).map((o) => lc(label(o))));
  const realName = (r) => (level === 'region' ? regionName(r.region) : level === 'country' ? countryName(r.country) : r[level]);
  const newOnes = (real.list || []).filter((r) => !have.has(lc(realName(r))));
  const [pcHit, setPcHit] = useState(null);
  useEffect(() => {
    setPcHit(null);
    if (level !== 'district' || digits.length !== 5 || exact) return;
    let on = true;
    lookupPostcode(digits, place.city || '').then((hit) => on && hit && setPcHit({ postcode: fmtPostcode(digits, place.country), district: hit.district || null })).catch(() => {});
    return () => { on = false; };
  }, [digits, exact]);
  // En ny stad tar med sig sin riktiga region (länet), så att den hamnar rätt.
  async function pickReal(r) {
    if (level === 'city' && !r.region) r = { ...r, region: await regionAt(r.lat, r.lon) };
    const { lat, lon, ...rest } = r;
    pick(rest);
  }
  function pickNew() {
    if (pcHit) return pick(pcHit);
    if (newOnes[0]) pickReal(newOnes[0]);
  }
  const zoomHere = LEVELS.indexOf(level) < LEVELS.indexOf(place.level);
  const item = (o, sub) => html`<button class=${'dd-item' + (isOn(o) ? ' on' : '')} onClick=${() => pick({ ...o, fromList: true })}>
    <span>${label(o)}</span>${sub && html`<small>${sub}</small>`}${o.home && html`<small class="dd-home">Din plats</small>`}</button>`;
  return html`<div class="dd-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="dd" role="dialog" aria-label=${`Välj ${LEVEL_TITLE[level]}`}>
      <input class="dd-search" type="search" autofocus value=${q} onInput=${(e) => setQ(e.target.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter' && needle) { e.preventDefault(); if (hits?.length) pick({ ...(hits.find((o) => lc(label(o)) === needle) || hits[0]), fromList: true }); else pickNew(); } }}
        inputmode=${level === 'district' && /^\d/.test(q) ? 'numeric' : undefined} placeholder=${`Skriv ${SEARCH_WORD[level]}…`} aria-label=${`Sök ${LEVEL_TITLE[level]}`} />
      <div class="dd-list">
        ${zoomHere && !needle && html`<button class="dd-item dd-zoom" onClick=${() => { onPick({ ...place, level }); onClose(); }}>Visa hela ${crumbName(place, level)}</button>`}
        ${hits ? html`
          ${hits.map((o) => item(o, parentKey && !nearSet.has(o) && groupOf(o)))}
          ${!exact && pcHit && html`<button class="dd-item dd-new" onClick=${() => pick(pcHit)}><span>+ ${pcHit.district || pcHit.postcode}</span><small>${pcHit.postcode}</small></button>`}
          ${!exact && newOnes.map((r) => html`<button class="dd-item dd-new" onClick=${() => pickReal(r)}><span>+ ${realName(r)}</span>
            ${level !== 'country' && html`<small>${[level === 'city' && regionName(r.region), countryName(r.country)].filter(Boolean).join(', ')}</small>`}</button>`)}
          ${!exact && real.q && real.list === null && html`<p class="dd-empty">Söker…</p>`}
          ${!hits.length && !pcHit && (level === 'district' ? digits.length !== 5 : real.list && !newOnes.length) && html`<p class="dd-empty">${level === 'district' ? 'Skriv ett postnummer för att lägga till en stadsdel.' : 'Hittar ingen sådan plats.'}</p>`}
`
        : html`
          ${near.map((o) => item(o))}
          ${!near.length && html`<p class="dd-empty">Inget här i appen än.</p>`}`}
      </div>
    </div>
  </div>`;
}

// Fält som föreslår det som redan finns medan man skriver, men där man också kan skriva något nytt.
// Nytt får bara vara riktiga platser: real = { level, country } letar upp dem (se realPlaces).
function Combo({ label, value, options, onInput, onCommit, placeholder, autoFocus, committed, real = null, onReal = null }) {
  const [open, setOpen] = useState(false);
  const picked = useRef(false);
  const needle = lc((value || '').trim());
  const hits = (needle ? options.filter((o) => lc(o.name).includes(needle)).sort((a, b) => (lc(b.name).startsWith(needle) - lc(a.name).startsWith(needle))) : options).slice(0, 7);
  const exact = options.find((o) => lc(o.name) === needle);
  const commit = (name) => { picked.current = true; setOpen(false); onCommit(name); };
  const [found, setFound] = useState({ q: '', list: null });
  useEffect(() => {
    if (!real || !needle || exact || needle.length < 2) { setFound({ q: '', list: null }); return; }
    setFound({ q: needle, list: null });
    const t = setTimeout(() => realPlaces(real.level, value, real.country).then((list) => setFound((f) => (f.q === needle ? { q: needle, list } : f))), 350);
    return () => clearTimeout(t);
  }, [needle, exact, real?.country]);
  const nameOf = (r) => (real?.level === 'region' ? regionName(r.region) : r[real?.level]);
  const shown = new Set(hits.map((o) => lc(o.name)));
  const newOnes = (found.list || []).filter((r) => !shown.has(lc(nameOf(r))));
  const commitReal = async (r) => { picked.current = true; setOpen(false); if (onReal) onReal(r); else onCommit(nameOf(r)); };
  return html`<label>${label}<div class="typeahead">
    <input value=${value || ''} placeholder=${placeholder} autocomplete="off" autocorrect="off" spellcheck="false" aria-autocomplete="list" data-1p-ignore data-lpignore="true" autoFocus=${autoFocus}
      onFocus=${() => { picked.current = false; setOpen(true); }}
      onInput=${(e) => { picked.current = false; setOpen(true); onInput(e.target.value); }}
      onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (!needle) return; if (exact || hits[0]) commit(exact?.name || hits[0].name); else if (!real) commit(value.trim()); else if (newOnes[0]) commitReal(newOnes[0]); } }}
      onBlur=${() => setTimeout(() => { setOpen(false); if (!picked.current && exact) onCommit(exact.name); }, 180)} />
    ${!open && needle && !committed && html`<small class="pc-state">Välj i listan, eller skriv klart och välj ”Lägg till”.</small>`}
    ${open && (hits.length > 0 || (needle && !exact)) && html`<div class="ta-list" role="listbox">
      ${real && hits.map((o) => html`<button type="button" role="option" class="ta-item" onPointerDown=${() => { picked.current = true; }} onClick=${() => commit(o.name)}>
        <span class="ta-name">${o.name}</span>${o.sub && html`<small class="muted">${o.sub}</small>`}</button>`)}
      ${real && needle && !exact && newOnes.map((r) => html`<button type="button" class="ta-item ta-new" onPointerDown=${() => { picked.current = true; }} onClick=${() => commitReal(r)}>+ Lägg till ”${nameOf(r)}”</button>`)}
      ${real && needle && !exact && found.q && found.list === null && html`<p class="ta-item muted">Söker…</p>`}
      ${real && needle && !exact && found.list && !newOnes.length && !hits.length && html`<p class="ta-item muted">Hittar ingen sådan plats.</p>`}
    </div>`}
    ${!real && open && (hits.length > 0 || (needle && !exact)) && html`<div class="ta-list" role="listbox">
      ${hits.map((o) => html`<button type="button" role="option" class="ta-item" onPointerDown=${() => { picked.current = true; }} onClick=${() => commit(o.name)}>
        <span class="ta-name">${o.name}</span>${o.sub && html`<small class="muted">${o.sub}</small>`}</button>`)}
      ${needle && !exact && html`<button type="button" class="ta-item ta-new" onPointerDown=${() => { picked.current = true; }}
        onClick=${() => commit(value.trim().replace(/^./, (m) => m.toUpperCase()))}>+ Lägg till ”${value.trim()}”</button>`}
    </div>`}
  </div></label>`;
}

// Var man håller till: land → region → stad → stadsdel (postnummer), och vilken nivå appen ska starta på.
// Varje fält visas när det förra är ifyllt. value: { country, region, city, postcode, district, level }
export function HomePlaceFields({ value, onChange, groups, legend = 'Var håller du till?', chooseLevel = true, only = null }) {
  const v = value;
  // Regionen visas med sitt namn (Region Uppsala) men sparas som länet (Uppsala län).
  const [draft, setDraft] = useState({ country: v.country || '', region: v.region ? regionName(v.region) : '', city: v.city || '' });
  const [pcState, setPcState] = useState('');
  const set = (patch) => onChange({ ...v, ...patch });
  const all = groups || [];
  const count = (k, match) => { const m = new Map(); for (const g of all) if (g[k] && match(g)) { const key = g[k]; m.set(key, (m.get(key) || 0) + 1); } return m; };
  const opt = (m, extra = []) => {
    const seen = new Set([...m.keys()].map(lc));
    return [...[...m.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ name, sub: `${n} ${n === 1 ? 'grupp' : 'grupper'}` })),
      ...extra.filter((x) => !seen.has(lc(x))).map((name) => ({ name }))];
  };
  const countries = opt(count('country', () => true), countryNames());
  const regions = v.country ? opt(count('region', (g) => countryKey(g.country) === countryKey(v.country)), countryKey(v.country) === 'SE' ? SE_REGIONS : []).map((o) => ({ ...o, name: regionName(o.name) })) : [];
  const inRegion = count('city', (g) => countryKey(g.country) === countryKey(v.country) && samePlace(g.region, v.region, v.country));
  // Städer i den valda regionen först, sedan andra städer i landet (med sin region utskriven).
  const regionOf = new Map(all.filter((g) => g.city && countryKey(g.country) === countryKey(v.country)).map((g) => [placeKey(g.city, v.country), g.region]));
  const cities = v.country ? [...opt(inRegion), ...[...count('city', (g) => countryKey(g.country) === countryKey(v.country)).entries()]
    .filter(([name]) => !inRegion.has(name)).map(([name]) => ({ name, sub: regionName(regionOf.get(placeKey(name, v.country))) }))] : [];

  const DOWN = { country: ['region', 'city', 'postcode', 'district'], region: ['city', 'postcode', 'district'], city: ['postcode', 'district'] };
  // Skriver man om ett valt fält gäller valet inte längre - fälten under döljs tills man valt igen.
  const typing = (k, t) => {
    setDraft((d) => ({ ...d, [k]: t }));
    if (v[k] && (k === 'region' ? regionKey(t) : t) !== v[k]) set({ [k]: null, ...Object.fromEntries(DOWN[k].map((x) => [x, null])) });
  };
  // Ett nytt val längre upp tömmer fälten under.
  const commit = (k, name) => {
    if (k === 'region') name = regionKey(name);
    const down = DOWN[k];
    setDraft((d) => ({ ...d, [k]: k === 'region' ? regionName(name) : name, ...Object.fromEntries(down.filter((x) => x in d).map((x) => [x, ''])) }));
    if (v[k] && lc(name) === lc(v[k])) return set({ [k]: name });
    // En stad som redan finns i en annan region tar med sig sin region.
    const region = k === 'city' && regionOf.get(lc(name));
    if (region && lc(region) !== lc(v.region)) setDraft((d) => ({ ...d, region: regionName(region) }));
    set({ [k]: name, ...(region ? { region } : {}), ...Object.fromEntries(down.map((x) => [x, null])) });
    setPcState('');
  };
  // En riktig stad som inte finns i appen än: tar med sig sitt län om den ligger i ett annat än det valda.
  async function realCity(r) {
    const region = r.region || await regionAt(r.lat, r.lon);
    setDraft((d) => ({ ...d, city: r.city, ...(region ? { region: regionName(region) } : {}) }));
    set({ city: r.city, ...(region ? { region } : {}), postcode: null, district: null });
    setPcState('');
  }
  async function postcode(text) {
    const d = text.replace(/\D/g, '').slice(0, 5);
    set({ postcode: d ? (d.length === 5 ? fmtPostcode(d, v.country) : text) : null, district: null });
    if (d.length !== 5) { setPcState(''); return; }
    setPcState('…');
    const hit = await lookupPostcode(d, v.city || '');
    setPcState(hit?.district ? hit.district : hit ? 'Postnumret finns' : 'Hittar inte postnumret - stämmer det?');
    if (hit?.district) onChange({ ...v, postcode: fmtPostcode(d, v.country), district: hit.district });
  }
  return html`<fieldset class="field place-fields home-place">
    ${legend && html`<legend class="label">${legend}</legend>`}
    <${Combo} label="Land" value=${draft.country} options=${countries} placeholder="Börja skriva, t.ex. Sverige" real=${{ level: 'country' }}
      committed=${!!v.country} onInput=${(t) => typing('country', t)} onCommit=${(n) => commit('country', n)} />
    ${v.country && only !== 'country' && html`<${Combo} label="Region" value=${draft.region} options=${regions} placeholder=${countryKey(v.country) === 'SE' ? 'Börja skriva, t.ex. Västra Götalandsregionen' : 'Börja skriva'} real=${{ level: 'region', country: v.country }}
      committed=${!!v.region} onInput=${(t) => typing('region', t)} onCommit=${(n) => commit('region', n)} />`}
    ${v.country && v.region && html`<${Combo} label="Stad" value=${draft.city} options=${cities} placeholder="Börja skriva, t.ex. Göteborg" real=${{ level: 'city', country: v.country }} onReal=${realCity}
      committed=${!!v.city} onInput=${(t) => typing('city', t)} onCommit=${(n) => commit('city', n)} />`}
    ${v.city && html`<label>Stadsdel <small>(${chooseLevel ? 'ditt postnummer' : 'postnummer, valfritt'})</small>
      <input inputmode="numeric" autocomplete="postal-code" value=${v.postcode || ''} placeholder="t.ex. 414 51" onInput=${(e) => postcode(e.target.value)} />
      ${pcState && html`<small class=${'pc-state' + (v.district ? ' ok' : '')}>${pcState}</small>`}</label>`}
  </fieldset>`;
}

// Kontroll innan sparande: land, region och stad krävs.
export function checkHome(v) {
  if (!v.country) return 'Fyll i vilket land du håller till i.';
  if (!v.region) return 'Fyll i region.';
  if (!v.city) return 'Fyll i stad.';
  return null;
}
export const emptyHome = () => ({ country: '', region: '', city: '', postcode: null, district: null });

// Godkännandet att platsen visas. Samma text överallt där man anger sin plats.
export const ShowPlaceCheck = ({ checked, onChange, disabled = false }) => html`<label class="check terms-check show-place">
  <input type="checkbox" name="visa-plats" checked=${checked} disabled=${disabled} onChange=${(e) => onChange(e.target.checked)} />
  <span>Visa min plats för inloggade, ner till postnummer. Den används bara till det och till var appen startar.</span></label>`;
