// Liten global state: inloggad användare, mina grupper och siffror på ikonerna.
import { useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';
import { reportError } from './errors.js';
import { placeFromHome, setOnlyCountry } from './util.js';
import { visitorChosen, visitorMe, VISITOR_HOME, setVisitor } from './visitor.js';
import { checklistBadge } from './checklist.js';
import { setIconBadge, syncPush } from './push.js';

const listeners = new Set();
// Vald plats för flödet (stad, region, land eller hela världen). Sparas i webbläsaren.
function loadPlace() { try { return JSON.parse(localStorage.getItem('place')) || null; } catch { return null; } }
export function setPlace(place) {
  // Bara ett land: "Hela världen" blir det landet.
  if (state?.onlyCountry && (!place || place.level === 'world')) place = { level: 'country', country: state.onlyCountry };
  try { localStorage.setItem('place', JSON.stringify(place)); } catch { /* går bra utan */ }
  setState({ place });
}
// Standard: staden där de flesta av ens grupper finns.
function defaultPlace(groups) {
  const counts = {};
  for (const g of groups) if (g.city) { const k = `${g.city}|${g.region || ''}|${g.country || ''}`; counts[k] = (counts[k] || 0) + 1; }
  const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  if (!best) return { level: 'world' };
  const [city, region, country] = best[0].split('|');
  return { level: 'city', city, region: region || null, country: country || null };
}

export const state = {
  place: loadPlace(),
  countries: [], onlyCountry: null,
  me: null, myGroups: [], memberOf: new Set(), pendingOf: new Set(), adminOf: new Set(),
  follows: { list: [], users: new Set(), groups: new Set() },   // vilka man följer
  badges: { notifications: 0, messages: 0, todos: 0 }, toast: null,
};

export function setState(patch) {
  Object.assign(state, patch);
  listeners.forEach((l) => l());
}
export function useStore() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((x) => x + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  return state;
}

export const go = (path) => { location.hash = '#' + path; };
// På en persons eller grupps sida visar adressfältet natet.org/namn (går att dela och öppna direkt).
export function showNamedUrl(handle, route) {
  if (handle && route.test(location.hash)) history.replaceState(history.state, '', '/' + handle + location.search);
}

// Varje sida i appen får ett löpnummer i webbläsarens historik. Bakåtpilen går bara bakåt om föregående sida
// också är en sida i appen - annars kunde den hamna utanför appen (t.ex. hos Google efter inloggning) och visa en vit sida.
let lastIdx = 0;
try { if (history.state?.idx == null) history.replaceState({ ...(history.state || {}), idx: 0 }, ''); lastIdx = history.state.idx; } catch { /* ok */ }
addEventListener('hashchange', () => {
  try { if (history.state?.idx == null) history.replaceState({ ...(history.state || {}), idx: lastIdx + 1 }, ''); lastIdx = history.state.idx; } catch { /* ok */ }
});
export function goBack(fallback = '/') {
  if ((history.state?.idx ?? 0) > 0) history.back(); else go(fallback);
}

let toastTimer;
export function toast(msg) {
  setState({ toast: msg });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setState({ toast: null }), 3200);
}

// later: efter ett sidbyte får sidans egna frågor gå först, och flera uppdateringar i rad blir en.
let badgeTimer;
export function refreshBadges({ later = false } = {}) {
  clearTimeout(badgeTimer);
  if (later) { badgeTimer = setTimeout(refreshBadges, 800); return undefined; }
  return loadBadges();
}
async function loadBadges() {
  if (!state.me || state.me.visitor) return;
  try {
    const [badges, check, adminTodo] = await Promise.all([api.badges(), checklistBadge(state).catch(() => 0),
      state.adminOf?.size ? api.adminGroupsTodo(state.myGroups.filter((g) => g.role === 'admin')).catch(() => []) : []]);
    // Startchecklistan räknas som en notis tills allt är avbockat.
    badges.notifications = (badges.notifications || 0) + check;
    // Gruppadminpanelerna: de som väntar på att bli godkända och kopplingsförfrågningar räknas på klockan.
    badges.todos = (badges.todos || 0) + adminTodo.reduce((n, g) => n + (g.toVerify || 0) + (g.friendRequests || 0), 0);
    setState({ badges, checklistOpen: !!check });
    // Siffra på appikonen: olästa meddelanden och notiser + saker att göra i checklistan.
    const n = (badges.messages || 0) + (badges.notifications || 0) + (badges.todos || 0);
    setIconBadge(n, check);
    syncPush(state.me);
  } catch (e) { console.warn(e); }
}

let lastId;   // vem som var inloggad senast: byts det glöms allt som sparats i minnet
export async function refreshMe() {
  // Vem man är läses ur webbläsaren; sedan hämtas profil, grupper och länder samtidigt i stället för efter varandra.
  const id = await api.signedIn();
  const [me, myGroups, countries] = await Promise.all([api.getMe(), id ? api.myGroups() : [],
    id || visitorChosen() ? api.listCountries().catch(() => []) : []]);
  const nowId = me?.id ?? null;
  if (lastId !== undefined && lastId !== nowId) { forget(); glances.clear(); }
  lastId = nowId;
  setState({ recovering: !!api.isRecovering?.() });
  // Inloggad: "Bara titta lite" från förut ska inte gälla när man loggar ut igen - då ska man till startsidan.
  if (me) setVisitor(false);
  if (!me) {
    // Besökare ("Bara titta lite"): ser allt som inte är begränsat till en grupp. Sök utgår från Göteborg.
    if (visitorChosen()) {
      const only = countries.length === 1 ? countries[0] : countries.length ? null : 'Sverige';
      setOnlyCountry(only);
      if (!state.place) setPlace({ ...VISITOR_HOME, level: 'city' });
      return setState({ me: visitorMe(), countries, onlyCountry: only, myGroups: [], memberOf: new Set(), adminOf: new Set(), follows: { list: [], users: new Set(), groups: new Set() } });
    }
    return setState({ me: null, myGroups: [], memberOf: new Set(), adminOf: new Set() });
  }
  const only = countries.length === 1 ? countries[0] : countries.length ? null : 'Sverige';
  setOnlyCountry(only);
  setState({ countries, onlyCountry: only });
  // Nya konton hamnar direkt i flödet; där förklarar en ruta överst att Nätet bygger på grupper (GroupsBanner).
  // Den plats man angett som sin startar appen på - första gången man loggar in på en enhet, och när man ändrat den.
  // Reglagets plats under besöket gäller bara den som var inloggad då.
  try { if (sessionStorage.getItem('flodets-plats-for') !== me.id) { sessionStorage.removeItem('flodets-plats'); sessionStorage.setItem('flodets-plats-for', me.id); } } catch { /* ok */ }
  const home = placeFromHome(me.home);
  let homeFor = null; try { homeFor = localStorage.getItem('place-home'); } catch { /* ok */ }
  const homeKey = home ? me.id + JSON.stringify(home) : null;
  if (home && homeFor !== homeKey) { setPlace(home); try { localStorage.setItem('place-home', homeKey); } catch { /* ok */ } }
  else if (!state.place) setPlace(defaultPlace(myGroups));
  else if (only && state.place.level === 'world') setPlace(state.place);
  setState({
    me, myGroups,
    // Medlem på riktigt först när en admin godkänt (verifierat) en; innan dess står man bara i kön.
    memberOf: new Set(myGroups.filter((g) => g.role === 'admin' || g.verified || g.locked).map((g) => g.id)),
    pendingOf: new Set(myGroups.filter((g) => g.role !== 'admin' && !g.verified && !g.locked).map((g) => g.id)),
    adminOf: new Set(myGroups.filter((g) => g.role === 'admin').map((g) => g.id)),
  });
  beginVisit();
  refreshBadges();
  refreshFollows();
}
export async function refreshFollows() {
  const list = await api.myFollows().catch(() => []);
  setState({ follows: { list, users: new Set(list.map((f) => f.user_id).filter(Boolean)), groups: new Set(list.map((f) => f.group_id).filter(Boolean)) } });
}

// Hämtar data asynkront och laddar om när beroenden ändras.
// Allt som hämtar data registrerar sig här, så att "dra ner för att uppdatera" kan hämta om allt på sidan
// i bakgrunden - utan att sidan laddas om eller hoppar.
const refreshers = new Set();
export function onRefresh(fn) { refreshers.add(fn); return () => refreshers.delete(fn); }
// "Sist": när man var här förra gången, enligt kontot (gäller på alla enheter).
export function beginVisit() {
  return api.beginVisit().then((prev) => setState({ lastVisit: prev ? new Date(prev) : null }), () => {});
}
export const refreshAll = () => Promise.all([...refreshers].map((f) => Promise.resolve(f()).catch(() => {})));

// Det som redan hämtats sparas i minnet (medan appen är öppen) under ett namn, t.ex. 'user:<id>'. Öppnar man samma sida
// igen visas det direkt och hämtas om i bakgrunden. Ändrar man något (attempt) glöms allt, så att inget gammalt visas.
const kept = new Map();       // namn → { data, at }
const underway = new Map();   // namn → fråga som är på väg: två som vill ha samma sak delar på den
let changes = 0;
export function forget() { changes++; kept.clear(); underway.clear(); }
// Det man redan ser i en lista (ett inlägg, en person) räcker för att visa sidan direkt medan resten hämtas.
const glances = new Map();
export const glance = (key, data) => { glances.set(key, data); };
export const glanced = (key) => glances.get(key) || null;
// Hämta något i förväg, innan sidan som behöver det visas. Svaret delas ut i högst tio sekunder.
export function preload(key, fn) {
  const p = fn();
  underway.set(key, p);
  const drop = () => { if (underway.get(key) === p) underway.delete(key); };
  p.then(() => setTimeout(drop, 10000), drop);
}
export function takePreload(key) { const p = underway.get(key); underway.delete(key); return p || null; }

// key: spara svaret under det namnet. seed: visas tills svaret kommer. keep: hämta inte om det som är yngre än så (ms).
export function useAsync(fn, deps = [], { key = null, seed = null, keep = 0 } = {}) {
  const start = () => (key && kept.get(key)?.data) ?? seed;
  const [s, set] = useState(() => { const data = start(); return { loading: true, data, error: null, seeded: !!data }; });
  const fnRef = useRef(fn); fnRef.current = fn;
  const keyRef = useRef(key); keyRef.current = key;
  const token = useRef(0);
  const run = (first = false) => {
    const t = ++token.current, k = keyRef.current, old = k && first ? kept.get(k) : null;
    if (old && Date.now() - old.at < keep) { set({ loading: false, data: old.data, error: null }); return Promise.resolve(); }
    set((x) => ({ ...x, ...(old ? { data: old.data, seeded: true } : {}), loading: true }));
    let p = k && first ? underway.get(k) : null;
    if (!p) {
      p = fnRef.current();
      if (k) {
        underway.set(k, p);
        const drop = () => { if (underway.get(k) === p) underway.delete(k); };
        p.then(drop, drop);
      }
    }
    // Har något ändrats sedan frågan ställdes (forget) sparas inte svaret.
    const asked = changes;
    return p.then(
      (data) => { if (k && asked === changes) kept.set(k, { data, at: Date.now() }); if (t === token.current) set({ loading: false, data, error: null }); },
      (error) => { console.error(error); if (t === token.current) set((x) => ({ loading: false, data: x.data, error: x.data && !x.seeded ? null : error })); },
    );
  };
  const runRef = useRef(run); runRef.current = run;
  useEffect(() => { runRef.current(true); }, deps);
  useEffect(() => { const off = onRefresh(() => runRef.current()); return () => { off(); token.current++; }; }, []);
  return { ...s, reload: () => runRef.current() };
}

// Kör en åtgärd och visar felet som toast i stället för att krascha.
export async function attempt(fn, okMsg) {
  try { const r = await fn(); forget(); if (okMsg) toast(okMsg); return r ?? true; }
  catch (e) { if (!e?.silent) toast(e.message || String(e)); if (e?.report) reportError(e, 'när man gjorde något'); return false; }
}
