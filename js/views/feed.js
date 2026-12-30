// Flödet, enskilt inlägg och skapa/redigera inlägg.
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { useStore, useAsync, go, attempt, refreshBadges, onRefresh, refreshMe, forget, glance, glanced, preload, takePreload } from '../store.js';

import { FeedbackTab, FeedbackCompose, DiscussionCard, NewDiscussion } from './forum.js';
import { tabSeen, markTab, postSeen, markPost } from '../seen.js';
import { MapPanel } from './map.js';
import { NetworkPanel } from './network.js';
import { useAudience, AudienceFields, AudienceSteps, StepSection } from '../audience.js';
import { useMyPledges, raiseState, useWide, Icon, Avatar, Count, AppMenu, Header, PostCard, Comments, Loading, ErrorBox, AddressPicker, CropModal, MentionField, MoveNotice, UserRow, GroupAvatarBadge, editorialRing, useCommentBox, setCommentBox } from '../ui.js';
import { DEFAULT_FUNCTIONS, SPACE_COSTS, postType, placeLabel, inPlace, postPlace, postVisibleAt, zoomOut, fmtKr, visibleInFeed, lookupPostcode, STANCES, MARKET_CHOICES, STANCE_DEFAULT, FREE_STANCES, stanceOf, loadAlgo, saveAlgo, algoPlace, ALGO_THREAD, LEVELS, hasLevel, withRegion, eventColumns, eventText, isMoving, isMovingUrl, MOVING_MAX, countryName, countryKey, placeKey, regionName, regionSortKey, fmtPostcode, livesIn, homeText } from '../util.js';
import { locale } from '../i18n.js';

import { CHANGES } from '../changelog.js';


export { PlaceSwitcher } from './place.js';
import { PlaceSwitcher, PlaceDropdown, usePlaceExtras, ShowPlaceCheck } from './place.js';
import { EventsList } from './calendar.js';
import { Memory } from './memory.js';
import { needAccount } from '../visitor.js';
import { markCheckFor } from '../checklist.js';
import { openMediaPicker, takePicked } from '../picker.js';

// Flödet hämtas 30 inlägg i taget; nästa omgång hämtas när man närmar sig slutet (eller när den valda
// platsen eller fliken har för lite att visa), så att appen håller farten även med väldigt många inlägg.
const FIRST = 10, PAGE = 20;   // första omgången liten så att flödet syns fort; resten hämtas när man scrollar
// Flödet och var man var i det sparas när man lämnar det (t.ex. öppnar ett inlägg), så att man kommer
// tillbaka till samma inlägg i stället för till toppen. Allt hämtas om i bakgrunden när man kommer tillbaka.
let feedCache = (() => {   // det man såg senast visas direkt när appen startar, och hämtas om i bakgrunden
  try { const d = JSON.parse(localStorage.getItem('feed-cache-' + api.mode) || 'null'); return d?.length ? { data: d, loading: false, error: null, done: false } : null; } catch { return null; }
})();
// Allt startsidan behöver, hämtat i förväg när appen startar (samma namn som i useAsync nedan).
export function preloadHome() {
  preload('feed', () => api.listPosts({ before: null, limit: FIRST }));
  preload('groups', () => api.listGroups()); preload('users', () => api.listUsers());
  preload('events', () => api.listEvents()); preload('discussions', () => api.listDiscussions());
}
export const feedScroll = { y: 0 };
function usePagedPosts() {
  const [st, setSt] = useState(() => feedCache ? { ...feedCache, loading: false } : { data: null, loading: true, error: null, done: false });
  const ref = useRef(st); ref.current = st;
  useEffect(() => {
    if (!st.data) return;
    feedCache = st;
    try { localStorage.setItem('feed-cache-' + api.mode, JSON.stringify(st.data.slice(0, FIRST))); } catch { /* går bra utan */ }
  }, [st]);
  const busy = useRef(false);
  const turn = useRef(0);
  // reset: hämta om från början. Det går alltid före - en påbörjad "hämta fler" slängs då, annars kunde flödet stå kvar på
  // den sparade kopian när appen startar.
  async function load(reset) {
    if (busy.current && !reset) return;
    const mine = ++turn.current;
    busy.current = true;
    setSt((x) => ({ ...x, loading: true }));
    try {
      const cur = reset ? [] : ref.current.data || [];
      // Vid omladdning hämtas lika många som redan visas, så att man inte tappar sin plats.
      const limit = reset ? Math.max(FIRST, Math.min((ref.current.data || []).length, 60)) : PAGE;
      const early = reset && limit === FIRST ? await takePreload('feed')?.catch(() => null) : null;
      const page = early || await api.listPosts({ before: cur.length ? cur[cur.length - 1].created_at : null, limit });
      if (mine !== turn.current) return;
      setSt({ data: [...cur, ...page], loading: false, error: null, done: page.length < limit });
    } catch (error) { if (mine !== turn.current) return; setSt((x) => ({ ...x, loading: false, error })); }
    busy.current = false;
  }
  useEffect(() => { load(true); return onRefresh(() => { busy.current = false; return load(true); }); }, []);   // vid återkomst: hämtar om lika många som visas
  // Som på Instagram: nya inlägg hämtas av sig själva (varje minut och när man kommer tillbaka till appen).
  // Är man högst upp läggs de in direkt; har man scrollat ner visas en bubbla "Nya inlägg" som tar en upp.
  const [fresh, setFresh] = useState([]);
  const freshRef = useRef(fresh); freshRef.current = fresh;
  const atTop = () => scrollY < 60;
  function addFresh(list) {
    setSt((x) => { const ids = new Set((x.data || []).map((p) => p.id)); return { ...x, data: [...list.filter((p) => !ids.has(p.id)), ...(x.data || [])] }; });
    setFresh([]);
  }
  async function check() {
    const cur = ref.current.data;
    if (document.hidden || busy.current || !cur?.length) return;
    const top = await api.listPosts({ before: null, limit: FIRST }).catch(() => null);
    if (!top) return;
    const ids = new Set([...ref.current.data.map((p) => p.id), ...freshRef.current.map((p) => p.id)]);
    const newest = ref.current.data[0]?.created_at || '';
    const nu = top.filter((p) => !ids.has(p.id) && p.created_at > newest);
    if (!nu.length) return;
    const all = [...nu, ...freshRef.current];
    if (atTop()) addFresh(all); else setFresh(all);
  }
  useEffect(() => {
    const t = setInterval(check, 60000);
    const onVis = () => { if (!document.hidden) check(); };
    // Scrollar man själv upp till toppen läggs de väntande in.
    const onScroll = () => { if (freshRef.current.length && atTop()) addFresh(freshRef.current); };
    document.addEventListener('visibilitychange', onVis);
    addEventListener('scroll', onScroll, { passive: true });
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); removeEventListener('scroll', onScroll); };
  }, []);
  const showFresh = () => { addFresh(freshRef.current); window.scrollTo({ top: 0, behavior: 'smooth' }); };
  return { ...st, data: st.data && st.data.filter(visibleInFeed), fresh: fresh.filter(visibleInFeed), showFresh, check, more: () => !ref.current.done && load(false), reload: () => load(true) };
}

// Bubblan "Nya inlägg" när nya inlägg kommit medan man scrollat ner: upp till tre ansikten, tryck så kommer man upp.
function FreshPill({ posts }) {
  const list = posts.fresh;
  if (!list?.length) return null;
  const faces = [...new Map(list.map((p) => [p.author_id, p.author])).values()].filter(Boolean).slice(0, 3);
  return html`<button type="button" class="fresh-pill" onClick=${posts.showFresh} aria-label="Visa nya inlägg">
    <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M6 10V2.5M2.5 6 6 2.5 9.5 6" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
    ${faces.length > 0 && html`<span class="fresh-faces">${faces.map((a) => html`<${Avatar} key=${a.id} src=${a.avatar_url} name=${a.name} size=${22} />`)}</span>`}
    <span>${list.length} ${list.length === 1 ? 'nytt inlägg' : 'nya inlägg'}</span></button>`;
}

// Grå platshållare medan de första inläggen hämtas (som i Instagram), i stället för en text.
const FeedSkeleton = ({ n = 2 }) => html`<div class="feed" aria-label="Hämtar inlägg">${Array.from({ length: n }, (_, i) => html`<div class="post skeleton" key=${i}>
  <div class="post-head"><span class="sk sk-avatar"></span><span class="sk sk-line" style="width:40%"></span></div>
  <div class="sk sk-img"></div>
  <div class="post-body"><span class="sk sk-line" style="width:80%"></span><span class="sk sk-line" style="width:55%"></span></div></div>`)}</div>`;

// Säger till när slutet av listan syns, så att fler kan hämtas.
function LoadMore({ posts, short }) {
  const el = useRef();
  useEffect(() => {
    if (!el.current) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && posts.more(), { rootMargin: '1500px' });
    io.observe(el.current);
    return () => io.disconnect();
  }, [posts.data?.length, posts.done]);
  // Har den valda platsen eller fliken för lite att visa hämtas mer direkt.
  useEffect(() => { if (short && !posts.done && !posts.loading) posts.more(); }, [short, posts.done, posts.loading, posts.data?.length]);
  if (posts.done) return null;
  return html`<div ref=${el} class="load-more">${posts.loading && html`<span class="spinner" aria-label="Hämtar fler"></span>`}</div>`;
}

const chipList = (list, value, set) => list.map(([v, label]) => html`<button type="button" key=${v || 'alla'} class=${'chip' + (value === v ? ' on' : '')}
  aria-pressed=${value === v} onClick=${() => set(v)}>${label}</button>`);

// Filtret i flödet: en knapp i full bredd som fälls ut. Först väljer man typ, sedan det som går att välja för den typen
// (köp, sälj … på Torget, taggar för diskussioner). Valet gäller under besöket.
const FILTER_KEY = 'feed-filter';
export const NO_FILTER = { type: '', sub: '' };
export function loadFilter() {
  try { const f = JSON.parse(sessionStorage.getItem(FILTER_KEY) || 'null'); return FEED_TYPES.some(([k]) => k === f?.type) ? { type: f.type, sub: f.sub || '' } : NO_FILTER; } catch { return NO_FILTER; }
}
export function saveFilter(f) { try { if (f?.type) sessionStorage.setItem(FILTER_KEY, JSON.stringify(f)); else sessionStorage.removeItem(FILTER_KEY); } catch { /* ok */ } }
const FEED_TYPES = [['vanlig', 'Inlägg'], ['marknad', 'Torget'], ['diskussion', 'Diskussioner'], ['evenemang', 'Events'], ['finansiering', 'Finansiering'], ['lokal', 'Commons']];
const FEED_SUBS = { marknad: Object.entries(MARKET_CHOICES), finansiering: Object.entries(STANCES.finansiering), lokal: Object.entries(SPACE_COSTS) };
const feedType = (p) => (p.discussion ? 'diskussion' : p.is_event ? 'evenemang' : postType(p));
const feedSub = (p, sub) => { const k = feedType(p); return k === 'diskussion' ? p.categories.some((x) => x.toLowerCase() === sub.toLowerCase()) : k === 'lokal' ? p.space_cost === sub : stanceOf(p) === sub; };
function FeedFilter({ filter, setFilter, tags }) {
  const [open, setOpen] = useState(false);
  const subs = filter.type === 'diskussion' ? tags.map((x) => [x, '#' + x]) : FEED_SUBS[filter.type] || [];
  const tag = filter.type === 'diskussion' && filter.sub ? subs.find(([k]) => k.toLowerCase() === filter.sub.toLowerCase())?.[0] || filter.sub : '';
  const label = FEED_TYPES.find(([k]) => k === filter.type)?.[1], subLabel = filter.sub && (subs.find(([k]) => k === filter.sub)?.[1] || (filter.type === 'diskussion' ? '#' : '') + filter.sub);
  return html`<div class=${'feed-filter' + (open ? ' open' : '')}>
    <button type="button" class=${'feed-filter-btn' + (filter.type ? ' on' : '')} aria-expanded=${open} onClick=${() => setOpen((x) => !x)}>
      <${Icon} name="sliders" size=${18} /><span>Filter</span>${label && html`<span class="ff-val"><span>${label}</span>${subLabel && html`<span> · </span><span>${subLabel}</span>`}</span>`}
      <svg class="ff-chev" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d=${open ? 'M4 10l4-4 4 4' : 'M4 6l4 4 4-4'} fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    ${open && html`<div class="feed-filter-panel">
      <div class="chips wrap ff-types">${chipList([['', 'Allt'], ...FEED_TYPES], filter.type, (type) => setFilter({ type, sub: '' }))}</div>
      ${filter.type === 'diskussion' && subs.length > 0 && html`<div class="ff-subs"><select aria-label="Taggar" value=${tag} onChange=${(e) => setFilter({ ...filter, sub: e.target.value })}>
        <option value="">Alla taggar</option>
        ${(tag && !subs.some(([k]) => k === tag) ? [[tag, '#' + tag], ...subs] : subs).map(([k, label]) => html`<option key=${k} value=${k}>${label}</option>`)}</select></div>`}
      ${filter.type !== 'diskussion' && subs.length > 0 && html`<div class="chips wrap ff-subs">${chipList([['', 'Allt'], ...subs], filter.sub, (sub) => setFilter({ ...filter, sub }))}</div>`}
    </div>`}
  </div>`;
}
export const PlusMark = ({ size = 14 }) => html`<svg viewBox="0 0 20 20" width=${size} height=${size} aria-hidden="true"><path d="M10 3.5v13M3.5 10h13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>`;

// Överst i flödet för den som inte är med i någon grupp än: Nätet är gruppbaserat. Stängs med × (för gott, per konto).
function GroupsBanner() {
  const s = useStore();
  const key = 'grupp-ruta-stangd:' + s.me?.id;
  const [closed, setClosed] = useState(() => { try { return !!localStorage.getItem(key); } catch { return false; } });
  if (!s.me || s.me.visitor || closed || (s.myGroups || []).length) return null;
  const close = () => { try { localStorage.setItem(key, '1'); } catch { /* ok */ } setClosed(true); };
  return html`<div class="since"><div class="since-app groups-banner">
    <p>Nätet är gruppbaserat - <a class="link" href="#/valkommen">hitta och gå med i dina grupper</a>, eller <a class="link" href="#/ny-grupp">skapa en ny</a> om din inte redan finns.</p>
    <button class="since-x" aria-label="Stäng" onClick=${close}>×</button>
  </div></div>`;
}

// Överst i flödet: vad som ändrats i appen sen man var här sist - fällbart till en kort punktlista.
// (Vilka inlägg som är nya syns i listan: linjen "Du är ikapp" skiljer nya från redan sedda.)
function SinceLast() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  // Stängd med ×: de uppdateringarna visas inte igen (sparas i webbläsaren).
  const [closedAt, setClosedAt] = useState(() => { try { return new Date(localStorage.getItem('changes-closed') || 0); } catch { return new Date(0); } });
  const since = s.lastVisit;
  if (!since) return null;
  const changes = CHANGES.filter((c) => c.at > since && c.at > closedAt);
  if (!changes.length) return null;
  const MAX = 8;
  return html`<div class="since">
    ${changes.length > 0 && html`<div class="since-app">
      <button class="since-head" aria-expanded=${open} onClick=${() => setOpen((x) => !x)}>
        <span><b>${changes.length} ${changes.length === 1 ? 'uppdatering' : 'uppdateringar'}</b> sen sist</span>
</button>
      <a class="since-suggest link" href="#/n/feedback?ny=1">Föreslå fler</a>
      <button class="since-x" aria-label="Dölj" onClick=${() => { const at = new Date(); try { localStorage.setItem('changes-closed', at.toISOString()); } catch {} setClosedAt(at); }}>×</button>
      ${open && html`<ul>${(showAll ? changes : changes.slice(0, MAX)).map((c, i) => html`<li key=${i}>${c.v && html`<span class="since-v">v${c.v}</span> `}${c.text}</li>`)}
        ${!showAll && changes.length > MAX && html`<li class="more-li"><button class="link" onClick=${() => setShowAll(true)}>… och ${changes.length - MAX} till</button></li>`}</ul>`}
    </div>`}
  </div>`;
}

// Under uppdateringarna: den som inte godkänt att platsen visas kan göra det här med ett kryss. × = fråga inte igen.
function PlaceAsk({ onDone }) {
  const { me } = useStore();
  const key = 'visa-plats-nej-' + me.id;
  const [closed, setClosed] = useState(() => { try { return !!localStorage.getItem(key); } catch { return false; } });
  const [busy, setBusy] = useState(false);
  if (me.visitor || me.show_place || closed) return null;
  const save = async () => {
    setBusy(true);
    if (await attempt(() => api.updateProfile({ showPlace: true }), 'Din plats visas nu')) { await refreshMe(); onDone?.(); }
    setBusy(false);
  };
  return html`<div class="since"><div class="since-app place-ask">
    ${me.home?.country ? html`<b class="place-ask-where" translate="no">${homeText(me.home)}</b><${ShowPlaceCheck} checked=${busy} disabled=${busy} onChange=${save} />`
      : html`<a class="link" href="#/redigera-profil?del=plats">Ange din plats</a>`}
    <button class="since-x" aria-label="Dölj" onClick=${() => { try { localStorage.setItem(key, '1'); } catch { /* ok */ } setClosed(true); }}>×</button>
  </div></div>`;
}

// På datorn ligger kalendern, kartan, nätverket och folk i en spalt till höger i stället för som flikar.
const SIDE_TABS = ['evenemang', 'karta', 'natverk', 'folk'];
// Torget, diskussioner, events, finansiering och Commons ligger i Flöde och väljs med filtret. Events har också fliken Kalender.
const TABS = [['flode', 'Flöde'], ['evenemang', 'Kalender'], ['karta', 'Karta'], ['feedback', 'Feedback'], ['bibliotek', 'Bibliotek']];
// Under fliken Karta växlar man mellan kartan, nätverket och folk.
const MAP_VIEWS = [['karta', 'Karta'], ['natverk', 'Nätverk'], ['folk', 'Folk']];
const inMap = (k) => MAP_VIEWS.some(([v]) => v === k);

// Överst under Pengar behövs: hur mycket man själv har lovat, så att man inte lovar för mycket.
function PledgeSummary() {
  const list = useMyPledges();
  if (!list?.length) return null;
  const active = list.filter((x) => !x.post.pledge_state && raiseState(x.post) !== 'ended');
  const toPay = list.filter((x) => x.post.pledge_state === 'collect' && !x.paid_at);
  const paid = list.filter((x) => x.post.pledge_state === 'collect' && x.paid_at);
  const sum = (xs) => fmtKr(xs.reduce((n, x) => n + Number(x.amount), 0));
  if (!active.length && !toPay.length && !paid.length) return null;
  return html`<div class="pledge-sum">
    <div><span class="muted">Du har lovat</span> <b>${sum([...active, ...toPay])}</b>${active.length > 0 && html`<span class="muted"> till ${active.length} ${active.length === 1 ? 'insamling' : 'insamlingar'}</span>`}</div>
    ${toPay.length > 0 && html`<a href="#/att-gora" class="pledge-due">${sum(toPay)} att swisha nu ›</a>`}
    ${paid.length > 0 && html`<small class="muted">${sum(paid)} betalt hittills</small>`}
  </div>`;
}

// Algoritmen (egen rad i kugghjulsmenyn): var flödet startar, vilka man ser och hur det sorteras.
// Algoritmen är öppen och ändringsbar med flit. Sparas i webbläsaren.
const VIEW_KEY = 'flodets-plats';   // var reglaget står just nu (under besöket)
export function AlgoPage() {
  return html`<div class="page"><${Header} title="Algoritm" back /><div class="pad"><${FeedSettings} /></div></div>`;
}

function FeedSettings() {
  const st = useStore();
  const [algo, setA] = useState(() => loadAlgo());
  const set = (a) => { saveAlgo(a); setA(a); try { sessionStorage.removeItem(VIEW_KEY); } catch { /* ok */ } };
  // Samma plats som flödet utgår från (den som inte angett någon börjar på Stigberget).
  const home = st.me.home?.country ? st.me.home : DEFAULT_HOME;
  const startAt = { ...homeChain(home), level: algoPlace(algo.scope, home).level };
  const nFollow = st.follows.list.length;
  return html`<div class="feed-settings">
    <p class="algo-why">Algoritmen är transparent. Du bestämmer själv hur du vill att din ska funka.
      För att prata om vilka val vi vill ha här (eller t.ex. om algoritmer ska bort helt), prata i <a href=${'#/n/feedback/' + ALGO_THREAD}>tråden</a>.</p>
    <div class="algo-sec">
      <div class="label">Startläge</div>
      <div class="zoom-row algo-zoom"><${ZoomSlider} view=${startAt} fixed onChange=${(v) => set({ ...algo, scope: v.level })} /></div>
      <p class="muted small">Där reglaget överst i flödet står när du öppnar appen.
        ${!st.me.home?.country && html` <a href="#/redigera-profil">Ange din plats</a> för att starta där du håller till.`}</p>
    </div>
    <div class="algo-sec">
      <div class="label">Visa</div>
      <div class="stance-switch" role="radiogroup" aria-label="Visa">${[['all', 'Alla'], ['following', 'Bara de jag följer']].map(([k, label]) => html`<button type="button" role="radio" key=${k}
        aria-checked=${(algo.show || 'all') === k} class=${(algo.show || 'all') === k ? 'on' : ''} onClick=${() => set({ ...algo, show: k })}>${label}</button>`)}</div>
      <p class="muted small">${nFollow ? `Du följer ${nFollow} ${nFollow === 1 ? 'person eller grupp' : 'personer och grupper'}, och dina egna grupper räknas med.` : 'Du följer ingen än - tryck Följ på en profil eller grupp. Dina egna grupper räknas med.'}
        <a href=${'#/profil/' + st.me.id + '?folj=1'}>Vilka du följer ›</a></p>
    </div>
    <div class="algo-sec">
      <div class="label">Sortera</div>
      <div class="stance-switch" role="radiogroup" aria-label="Sortera">${[['new', 'Senaste'], ['comments', 'Mest kommenterade']].map(([k, label]) => html`<button type="button" role="radio" key=${k}
        aria-checked=${algo.sort === k} class=${algo.sort === k ? 'on' : ''} onClick=${() => set({ ...algo, sort: k })}>${label}</button>`)}</div>
    </div>
  </div>`;
}

// Platsreglaget överst i flödet: hela världen längst till höger, ens stadsdel längst till vänster (drar man åt vänster kommer man närmare).
// Handtaget är en platsnål med en person. Under står var man är; trycker man där väljer man en annan plats (som i Sök).
const DEFAULT_HOME = { level: 'district', country: 'Sverige', region: 'Västra Götalands län', city: 'Göteborg', postcode: '414 62', district: 'Stigberget' };
const homeChain = (h) => (h?.country ? { country: h.country, region: h.region || null, city: h.city || null, postcode: h.postcode || null, district: h.district || null } : {});
function startView(scope, home) {
  try { const v = JSON.parse(sessionStorage.getItem(VIEW_KEY) || 'null'); if (v?.level) return v; } catch { /* ok */ }
  return { ...homeChain(home), level: algoPlace(scope, home).level };
}
const zoomSteps = (v) => LEVELS.filter((l) => hasLevel(v, l));
// Nivån innanför den innersta man har (t.ex. stadsdel när man valt Göteborg men ingen stadsdel där). Den visas som en
// tom ring längst till vänster på reglaget, efter en streckad bit: drar eller trycker man dit väljer man i listan.
const nextLevel = (steps) => LEVELS[LEVELS.indexOf(steps[steps.length - 1]) + 1] || null;
const LEVEL_WORD = { country: 'land', region: 'region', city: 'stad', district: 'stadsdel' };
// fixed: bara nivåerna (i Algoritm) - ingen lista att byta plats i och ingen tom ring för nästa nivå.
export function ZoomSlider({ view, onChange, onPick, fixed = false }) {
  const steps = zoomSteps(view);
  const more = fixed ? null : nextLevel(steps);
  const all = more ? [...steps, more] : steps;
  const i = Math.max(0, steps.indexOf(view.level));
  const n = all.length - 1;
  const last = steps.length - 1;
  // UX-test: hela världen till höger, närmare åt vänster. Namnet följer nålen som en etikett.
  const at = (k) => `calc(11px + (100% - 22px) * ${n ? 1 - k / n : 1})`;   // hela världen längst till höger
  const go = (k) => { if (k >= 0 && k <= last && k !== i) onChange({ ...view, level: steps[k] }); };
  // Att dra eller trycka på punkterna flyttar bara mellan nivåerna. Listan med platser öppnas bara när man trycker
  // på namnet (för att byta plats), eller på den tomma ringen längst till vänster (för att välja en plats på nästa nivå).
  // Reglaget täcker bara punkterna med en plats - den streckade biten efter är en egen knapp.
  const pick = !fixed && steps[i] !== 'world';
  // Namnet står på den sida om nålen där det finns mest plats, och kortas med … om det ändå inte får plats.
  const toLeft = (n ? 1 - i / n : 1) >= 0.5;
  return html`<div class="zoomer zoomer2">
    <div class="zoom-track">
      <span class="zoom-line" style=${`left: ${more ? at(last) : '11px'}; right: 11px; --from: ${more ? at(last) : '0px'}; --to: 0px`}></span>
      ${more && html`<span class="zoom-line more" style=${`left: 11px; right: calc(100% - ${at(last)}); --from: 0px; --to: calc(100% - ${at(last)})`}></span>`}
      ${all.map((l, k) => html`<span class=${'zoom-tick' + (k <= i ? ' on' : '') + (k > last ? ' open' : '')} key=${l} data-level=${l} style=${`left: ${at(k)}`}></span>`)}
      <input type="range" dir="rtl" min="0" max=${last} step="1" value=${i} aria-label="Hur nära: från hela världen till din stadsdel" aria-valuetext=${placeLabel(view)}
        style=${more ? `left: calc(${at(last)} - 11px); width: auto; right: 0` : ''}
        onInput=${(e) => go(Number(e.target.value))} />
      ${more && html`<button type="button" class="zoom-more" style=${`left: ${at(n)}`} aria-label=${`Välj ${LEVEL_WORD[more]}`} title=${`Välj ${LEVEL_WORD[more]}`} onClick=${() => onPick(more)}></button>`}
      <${pick ? 'button' : 'span'} type=${pick ? 'button' : undefined} class=${'zoom-label' + (pick ? ' pickable' : '')}
        style=${`left: ${at(i)}; transform: ${toLeft ? 'translateX(calc(-100% - 15px))' : 'translateX(15px)'}; max-width: ${toLeft ? `calc(${at(i)} - 17px)` : `calc(100% - ${at(i)} - 17px)`}`}
        aria-label=${pick ? `Byt ${LEVEL_WORD[steps[i]]}: ${placeLabel(view)}` : undefined} onClick=${pick ? () => onPick(steps[i]) : undefined}><span class="zoom-label-text">${placeLabel(view)}</span>${pick && html`<svg class="caret" width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`}<//>
    </div>
  </div>`;
}

// Folk grupperas ett steg närmare än det man tittar på: hela världen → land, land → region, region → stad, stad → postnummer.
// På postnummer: ingen gruppering.
const FOLK_STEP = { world: 'country', country: 'region', region: 'city', city: 'postcode' };
const FOLK_NONE = { country: 'Visar inte sin plats', region: 'Ingen region angiven', city: 'Ingen stad angiven', postcode: 'Inget postnummer angivet' };
function groupFolk(people, level) {
  const step = FOLK_STEP[level], abc = (a, b) => a.localeCompare(b, locale, { numeric: true }), byName = (a, b) => abc(a.name || '', b.name || '');
  if (!step) return [{ key: 'alla', people: [...people].sort(byName) }];
  const found = new Map();
  for (const u of people) {
    const h = u.home, v = h?.[step];
    const key = !v ? '' : step === 'country' ? countryKey(v) : step === 'postcode' ? fmtPostcode(v, h.country) : placeKey(v, h.country);
    const g = found.get(key) || { key, people: [], name: !v ? null : step === 'country' ? countryName(v) : step === 'region' ? regionName(v) : step === 'postcode' ? key : v };
    if (step === 'postcode' && v && h.district) g.district ||= h.district;
    g.people.push(u); found.set(key, g);
  }
  return [...found.values()].map((g) => ({ ...g, none: !g.name && FOLK_NONE[step], name: [g.name, g.district].filter(Boolean).join(' '), people: g.people.sort(byName) }))
    .sort((a, b) => (a.none ? 1 : 0) - (b.none ? 1 : 0) || abc(regionSortKey(a.name), regionSortKey(b.name)));
}
// Folk på platsen, efter vad var och en angett i sin profil och godkänt att visa. Besökare utan konto ser inte var folk
// håller till: för dem är folk i ett område de som är med i grupperna där, utan gruppering.
const folkIn = (users, groups, place, visitor) => {
  if (place.level === 'world') return users;
  if (!visitor) return users.filter((u) => livesIn(u, place));
  const ids = new Set(groups.filter((g) => inPlace(g, place)).flatMap((g) => g.member_ids || []));
  return users.filter((u) => ids.has(u.id));
};
function FolkPanel({ users, place, groups, where, zoomOut, match = () => true, limit = null }) {
  const { me } = useStore();
  const [shown, setShown] = useState(limit);
  if (users.loading && !users.data) return html`<${Loading} />`;
  if (users.error) return html`<${ErrorBox} error=${users.error} />`;
  const people = folkIn(users.data || [], groups, place, me.visitor).filter(match);
  if (!people.length) return html`<p class="empty">Inga personer i ${where}.${zoomOut && html`<br />${zoomOut}`}</p>`;
  let left = shown || Infinity;
  return html`<div class="list folk-list">${groupFolk(people, me.visitor ? null : place.level).map((g) => {
      const list = g.people.slice(0, left); left -= list.length;
      return list.length > 0 && html`<section key=${g.key}>${(g.name || g.none) && html`<h2 class="folk-group">${g.none || html`<span translate="no">${g.name}</span>`}</h2>`}
        ${list.map((u) => html`<${UserRow} key=${u.id} user=${u} sub=${homeText(u.home, false)} />`)}</section>`; })}</div>
    ${shown && people.length > shown && html`<button type="button" class="link small show-more" onClick=${() => setShown((n) => n + limit * 2)}>${`Visa fler (${people.length - shown})`}</button>`}`;
}

// "Sen sist" per flik under det här besöket: läses när man öppnar fliken första gången och står sedan kvar
// (så att linjen Du är ikapp inte försvinner när man öppnat ett inlägg och kommer tillbaka). Börjar om vid nästa besök.
let sinceMemo = { visit: null, tabs: {} };
function sinceFor(tab, lastVisit) {
  const visit = lastVisit ? lastVisit.toISOString() : '';
  // Kontots senaste besök kommer en stund efter att flödet visats. Då behålls det som redan lästs ut - flikarna har hunnit
  // markeras som sedda, så att läsa om dem skulle ge "nu".
  if (sinceMemo.visit && sinceMemo.visit !== visit) sinceMemo = { visit, tabs: {} };
  sinceMemo.visit = visit;
  sinceMemo.tabs[tab] ??= (tab in sinceMemo.tabs ? null : tabSeen(tab)) || lastVisit || null;
  return sinceMemo.tabs[tab];
}
// Ett nytt besök: appen har varit i bakgrunden en stund och börjar om (se js/app.js).
export function newVisit() { sinceMemo = { visit: null, tabs: {} }; feedReadAt = null; }

// När man läst ikapp i flödet under det här besöket (nådde linjen Du är ikapp, eller gick till en annan flik).
let feedReadAt = null;
function CaughtUp({ onSeen }) {
  const ref = useRef();
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { io.disconnect(); onSeen?.(); } });
    io.observe(ref.current);
    return () => io.disconnect();
  }, []);
  return html`<div class="caught-up" ref=${ref}><span>Du är ikapp</span></div>`;
}

export function Home({ tab: startTab, startNew = false }) {
  const s = useStore();
  // Tillbaka till samma ställe i flödet. Sparas medan man scrollar, återställs när sidan visas igen.
  useEffect(() => {
    const y = feedScroll.y;
    if (y > 0) requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
    // Bara medan flödet visas (när man byter sida scrollas fönstret till toppen - det ska inte sparas).
    const save = () => { if (/^#?\/?(\?|$)/.test(location.hash.replace(/^#/, '')) || location.hash === '') feedScroll.y = window.scrollY; };
    addEventListener('scroll', save, { passive: true });
    return () => removeEventListener('scroll', save);
  }, []);
  const [tabState, setTab] = useState(() => { let t; try { t = startTab || sessionStorage.getItem('tab'); } catch { t = startTab; } return TABS.some(([k]) => k === t) || inMap(t) ? t : 'flode'; });
  const wide = useWide();
  // På datorn visas kalender, karta, nätverk och folk i högerspalten - utom när man öppnat dem som egen sida (#/karta …).
  const tab = wide && SIDE_TABS.includes(tabState) && !startTab ? 'flode' : tabState;
  const mainTab = inMap(tab) ? 'karta' : tab;
  const [filter, setFilterState] = useState(loadFilter);
  const setFilter = (f) => { setFilterState(f); saveFilter(f); };
  // UX-test: ett sökfält för alla flikar (fälls ut under raden överst). Gamla sök-sidan skickar hit med texten.
  const [q, setQ] = useState(() => { try { const t = sessionStorage.getItem('feed-q') || ''; sessionStorage.removeItem('feed-q'); return t; } catch { return ''; } });
  const [searching, setSearching] = useState(() => !!q);
  const closeSearch = () => { setQ(''); setSearching(false); };
  // För siffrorna vid flikarna när man söker: events och personer.
  const allEvents = useAsync(() => api.listEvents(), [], { key: 'events', keep: 60000 });
  const allUsers = useAsync(() => api.listUsers(), [], { key: 'users', keep: 60000 });
  const talks = useAsync(() => api.listDiscussions(), [], { key: 'discussions', keep: 60000 });
  const groups = useAsync(() => api.listGroups(), [], { key: 'groups', keep: 60000 });
  const posts = usePagedPosts();
  // Insamlingar vars sista dag passerat avgörs varje timme - men direkt när man tittar under Finansiering.
  useEffect(() => { if (filter.type === 'finansiering') api.settlePledges(); }, [filter.type]);
  // Den valda fliken syns alltid i raden (raden går att svepa i sidled).
  useEffect(() => {
    const bar = document.querySelector('.filterbar'), on = bar?.querySelector('[aria-selected="true"]');
    if (bar && on) bar.scrollTo({ left: Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2), behavior: 'smooth' });
  }, [tab]);
  // Algoritmen (under Profil och inställningar): startläge, vilka man ser och sortering. Platsen väljs med reglaget.
  const [algo] = useState(() => loadAlgo());
  const [picking, setPicking] = useState(null);   // nivån vars lista är öppen
  // UX-test: listan med platser öppnas under zoomen.
  useEffect(() => {
    if (!picking) return;
    const r = document.querySelector('.zoom-row')?.getBoundingClientRect();
    if (r) document.documentElement.style.setProperty('--dd-top', Math.round(r.bottom + 4) + 'px');
    if (r) document.documentElement.style.setProperty('--dd-room', Math.max(220, Math.round(innerHeight - r.bottom - 80)) + 'px');
    // På bred skärm öppnas listan under steget man tryckte på, inte längst till vänster.
    const t = document.querySelector(`.zoom-row .zoom-tick[data-level="${picking}"]`)?.getBoundingClientRect();
    if (r && t) document.documentElement.style.setProperty('--dd-left', Math.round(Math.min(Math.max(t.left + t.width / 2 - 170, r.left + 8), r.right - 348)) + 'px');
  }, [picking]);
  // Som på Instagram: översta raden glider undan när man skrollar ner och kommer tillbaka när man skrollar upp.
  const [tucked, setTucked] = useState(false);
  useEffect(() => {
    let last = scrollY, ticking = false;
    const on = () => {
      if (ticking) return; ticking = true;
      requestAnimationFrame(() => {
        const y = scrollY, d = y - last;
        if (y < 90) setTucked(false);
        else if (d > 6) setTucked(true);
        else if (d < -6) setTucked(false);
        if (Math.abs(d) > 6 || y < 90) last = y;
        ticking = false;
      });
    };
    addEventListener('scroll', on, { passive: true });
    return () => removeEventListener('scroll', on);
  }, []);
  const extras = usePlaceExtras();
  // Stadsdelens namn slås upp från postnumret (t.ex. 414 62 → Stigberget).
  const [distName, setDistName] = useState(null);
  useEffect(() => {
    const h = s.me.home;
    if (!h?.postcode || h.district) return;
    let alive = true;
    lookupPostcode(h.postcode, h.city || '').then((r) => { if (alive && r?.district) setDistName(r.district); }, () => {});
    return () => { alive = false; };
  }, [s.me.home?.postcode]);
  // Den som inte satt någon egen plats börjar på Stigberget i Göteborg.
  const home = s.me.home?.country ? { ...s.me.home, district: s.me.home.district || distName } : DEFAULT_HOME;
  const [view, setViewState] = useState(() => startView(algo.scope, home));
  const setView = (v) => { setViewState(v); try { sessionStorage.setItem(VIEW_KEY, JSON.stringify(v)); } catch { /* ok */ } };
  // Den som inte angett någon plats utgår från Sverige. Första gången man går närmare (region, stad, stadsdel)
  // frågar appen om det är ens egen plats - då kan man spara den, eller välja en annan.
  const [askHome, setAskHome] = useState(null);
  const ownHome = !!s.me.home?.city || s.me.visitor;
  const asked = () => { try { return !!localStorage.getItem('plats-fragad'); } catch { return true; } };
  const changeView = (v) => {
    if (!ownHome && !asked() && ['region', 'city', 'district'].includes(v.level)) { try { localStorage.setItem('plats-fragad', '1'); } catch { /* ok */ } setAskHome(v); }
    setView(v);
    markCheckFor(s.me, 'zoom');   // startchecklistan
  };
  async function saveHome(v) {
    setAskHome(null);
    const h = { country: v.country, region: v.region || null, city: v.city || null, postcode: v.postcode || null, district: v.district || null };
    if (await attempt(() => api.updateProfile({ home: h }), 'Sparat som din plats')) refreshMe();
  }
  // Stadsdelens namn när det har slagits upp.
  useEffect(() => { if (distName && !view.district && view.postcode && view.postcode === home?.postcode) setView({ ...view, district: distName }); }, [distName]);
  // En stadsdel som bara har postnummer får sitt namn (t.ex. 414 63 → Majorna), som i Sök.
  useEffect(() => {
    if (view.level !== 'district' || view.district || !view.postcode) return;
    let alive = true;
    lookupPostcode(view.postcode, view.city || '').then((r) => { if (alive && r?.district) setView({ ...view, district: r.district }); }, () => {});
    return () => { alive = false; };
  }, [view.level, view.postcode, view.district]);
  const place = view.level === 'world' ? { level: 'world' } : withRegion(view);
  const out = zoomOut(view);
  const [readAt, setReadAt] = useState(feedReadAt);
  const readFeed = () => { feedReadAt = new Date(); setReadAt(feedReadAt); };
  const choose = (t) => { if (t !== tab) { markTab(tab); if (tab === 'flode') readFeed(); } setTab(t); try { sessionStorage.setItem('tab', t); } catch {} };
  // Vad som är nytt i varje flik: sen man senast tittade där (på den här enheten), annars sen förra besöket.
  // Fliken man står i räknas som sedd när man öppnar den och när man lämnar den.
  const tabRef = useRef(tab); tabRef.current = tab;
  useEffect(() => { markTab(tab); }, [tab]);
  useEffect(() => {
    const hide = () => { if (document.hidden) markTab(tabRef.current); };   // appen stängs eller läggs i bakgrunden
    document.addEventListener('visibilitychange', hide);
    return () => { document.removeEventListener('visibilitychange', hide); markTab(tabRef.current); };
  }, []);
  const since = sinceFor(tab, s.lastVisit);
  // Bara de man följer (personer, grupper, aktörer - och ens egna grupper), om man valt det i algoritmen.
  const followed = (p) => p.author_id === s.me.id || s.follows.users.has(p.author_id) || (p.group_id && (s.follows.groups.has(p.group_id) || s.memberOf.has(p.group_id)));
  const here = (posts.data || []).filter((p) => postVisibleAt(p, place) && (algo.show !== 'following' || followed(p)));
  // Flödet visar allt: inlägg, Torget, diskussioner, events, finansiering och Commons. Inläggen hämtas en omgång i taget, så
  // diskussioner som är äldre än det sista hämtade inlägget väntar tills man kommit dit (utom när man bara tittar på diskussioner).
  const mine = (p) => postVisibleAt(p, place) && (algo.show !== 'following' || followed(p));
  // En diskussion utan plats gäller överallt.
  const talksHere = (talks.data || []).filter((t) => (!t.group && !t.country && !t.city ? algo.show !== 'following' || followed(t) : mine(t)));
  const loadedTo = posts.done || !posts.data?.length ? '' : posts.data[posts.data.length - 1].created_at;
  const feed = [...here.filter((p) => !(postType(p) === 'lokal' && stanceOf(p) === 'behovs')), ...talksHere].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const tagCount = {};
  for (const t of talksHere) for (const x of t.categories) (tagCount[x.toLowerCase()] ||= { x, n: 0 }).n++;
  const talkTags = Object.values(tagCount).map((t) => t.x).sort((a, b) => a.localeCompare(b, 'sv'));
  const has = (text, needle) => text.toLowerCase().includes(needle.trim().toLowerCase());
  const matches = (p, extra = []) => !q.trim() || has([p.caption, p.title, p.body, ...extra, p.group?.name, p.author?.name, ...(p.categories || []).map((c) => '#' + c),
    ...(p.slides || []).map((x) => x.text), p.event_title, p.event_address, p.event_city].filter(Boolean).join(' '), q);
  const qOn = !!q.trim();
  const groupMatch = (g) => !qOn || has([g.name, g.description, g.city, g.region, g.address, ...(g.tags || []).map((t) => '#' + t)].filter(Boolean).join(' '), q);
  const userMatch = (u) => !qOn || has([u.name, ...(u.tags || []).map((t) => '#' + t)].filter(Boolean).join(' '), q);
  const shown = feed.filter((p) => (filter.type ? feedType(p) === filter.type && (!filter.sub || feedSub(p, filter.sub)) : true)
    && (filter.type === 'diskussion' || p.created_at >= loadedTo) && matches(p, [p.unit, ...(p.space_functions || [])]));
  if (algo.sort === 'comments') shown.sort((a, b) => (b.comment_count || 0) - (a.comment_count || 0) || b.created_at.localeCompare(a.created_at));
  // Grön prick på en flik när något nytt (från någon annan) kommit dit sen man tittade där sist.
  const isFresh = (at, k) => { const t = tabSeen(k) || s.lastVisit; return !!t && !!at && new Date(at) > t; };
  const byOthers = (list, k) => list.some((p) => p.author_id !== s.me.id && isFresh(p.created_at, k));
  const tabHasNew = (k) => (k === 'evenemang' ? byOthers(here.filter((p) => p.is_event), k) : false);
  // Röda siffran vid Flöde: nya från andra, av alla sorter, sen man var där sist. "10+" när fler inte hunnit hämtas.
  const feedSince = [sinceFor('flode', s.lastVisit), readAt].filter(Boolean).sort((a, b) => b - a)[0] || null;
  const newCount = feedSince ? feed.filter((p) => p.author_id !== s.me.id && !p.anon_mine && p.created_at >= loadedTo && new Date(p.created_at) > feedSince).length : 0;
  const newMore = newCount > 0 && !!loadedTo && new Date(loadedTo) > feedSince;
  // Linjen "Du är ikapp": före det första inlägget man redan sett, om det finns nya (från andra) ovanför.
  const seenFrom = since && algo.sort !== 'comments' ? shown.findIndex((p) => new Date(p.created_at) <= since) : -1;
  const caughtUp = seenFrom > 0 && shown.slice(0, seenFrom).some((p) => p.author_id !== s.me.id) ? seenFrom : -1;
  // Grupperna överst: de som senast lade upp något först.
  const localGroups = (groups.data || []).filter((g) => inPlace(g, place))
    .sort((a, b) => (b.last_post_at || b.last_activity_at || '').localeCompare(a.last_post_at || a.last_activity_at || ''));
  const where = placeLabel(place);
  const counts = !qOn ? {} : {
    flode: feed.filter((p) => matches(p, [p.unit, ...(p.space_functions || [])])).length,
    evenemang: (allEvents.data || []).filter((p) => postVisibleAt(p, place) && matches(p)).length,
    kartan: localGroups.filter(groupMatch).length,
    folk: folkIn(allUsers.data || [], groups.data || [], place, s.me.visitor).filter(userMatch).length,
  };

  if (qOn) counts.karta = counts.kartan + counts.folk;   // fliken: allt som finns under den

  return html`<div class="page">
    <header class=${'topbar brand feed-top zoom-moved' + (tucked && !picking ? ' tucked' : '')}>
      <div class="topbar-side left"><button type="button" class=${'iconbtn' + (searching ? ' on' : '')} aria-label="Sök" title="Sök" aria-expanded=${searching}
        onClick=${() => (searching ? closeSearch() : setSearching(true))}><${Icon} name="search" /></button></div>
      <div class="topbar-side right">
        <a class="iconbtn" href="#/notiser" aria-label="Notiser" title="Notiser"><${Icon} name="bell" /><${Count} n=${s.badges.notifications + s.badges.todos} /></a>
        <a class="iconbtn" href="#/meddelanden" aria-label="Meddelanden"><${Icon} name="chat" /><${Count} n=${s.badges.messages} /></a>
        <${AppMenu} />
      </div>
    </header>
    ${picking && html`<${PlaceDropdown} level=${picking} place=${view} groups=${groups.data || []} extras=${extras}
      countries=${s.countries} onPick=${changeView} onClose=${() => setPicking(null)} />`}

    <${MoveNotice} />
    ${searching && html`<div class="feed-search">
      <label class="search-field"><${Icon} name="search" size=${18} />
        <input type="search" ref=${(el) => { if (el && !el.dataset.f) { el.dataset.f = 1; setTimeout(() => el.focus(), 0); } }} value=${q} onInput=${(e) => setQ(e.target.value)} placeholder=${`Sök i ${where}`} aria-label=${`Sök i ${where}`}
          onKeyDown=${(e) => e.key === 'Escape' && closeSearch()} /></label>
      <button type="button" class="link" onClick=${closeSearch}>Avbryt</button>
    </div>`}
    <div class="zoom-row"><${ZoomSlider} view=${view} onChange=${changeView} onPick=${setPicking} /></div>
    ${askHome && html`<p class="home-ask">Är ${placeLabel(askHome)} din plats?
      <button type="button" class="link" onClick=${() => saveHome(askHome)}>Ja, spara</button>
      <button type="button" class="link" onClick=${() => setAskHome(null)}>Nej</button></p>`}
    <div class="home-cols"><div class="home-main">
    <div class="stories">
      <a class="story story-me" href="#/ny-grupp" aria-label="Ny grupp" onClick=${(e) => { if (needAccount('skapa en grupp')) e.preventDefault(); }}>
        <span class="story-ring me"><span class="story-add"><${PlusMark} size=${22} /></span></span>
        <span class="story-name">Ny grupp</span></a>
      ${localGroups.map((g) => html`<a class="story" href=${'#/grupp/' + g.id} key=${g.id}>
        <span class=${'story-ring' + (g.verified_at ? ' verified' : '') + (g.actor ? ' actor' : '') + (editorialRing(g) ? ' editorial' : '')} title=${g.verified_at ? (g.actor ? 'Godkänd aktör' : 'Godkänd grupp') : ''}><${Avatar} src=${g.avatar_url} name=${g.name} size=${60} /><${GroupAvatarBadge} group=${g} size=${16} /></span>
        <span class="story-name">${g.name}</span></a>`)}
    </div>
    <div class="filterbar" role="tablist">
      ${TABS.filter(([k]) => !wide || !SIDE_TABS.includes(k) || k === mainTab).map(([k, label]) => html`<button role="tab" aria-selected=${mainTab === k} class=${mainTab === k ? 'on' : ''} onClick=${() => choose(k)}>
        ${label}${qOn ? counts[k] != null && html`<span class=${'tab-count' + (counts[k] ? '' : ' zero')}>${counts[k]}</span>` : k === 'flode' ? newCount > 0 && html`<span class="tab-new" aria-label=${`${newCount} nya`}>${newCount}${newMore ? '+' : ''}</span>` : tab !== k && tabHasNew(k) && html`<span class="tab-dot" aria-label="Nytt"></span>`}</button>`)}
    </div>
    ${tab === 'flode' && posts.data && html`<${SinceLast} />`}
    ${tab === 'flode' && html`<${PlaceAsk} onDone=${allUsers.reload} />`}
    ${tab === 'flode' && html`<${FeedFilter} filter=${filter} setFilter=${setFilter} tags=${talkTags} />`}
    ${tab === 'flode' && html`<${GroupsBanner} />`}
    ${tab === 'flode' && filter.type === 'finansiering' && html`<div class="tab-head"><${PledgeSummary} /></div>`}

    ${inMap(tab) && html`<div class="map-switch"><div class="stance-switch" role="radiogroup" aria-label="Karta, nätverk eller folk">
      ${MAP_VIEWS.map(([k, label]) => { const n = qOn ? { karta: counts.kartan, folk: counts.folk }[k] : null; return html`<button type="button" role="radio" key=${k} aria-checked=${tab === k} class=${tab === k ? 'on' : ''} onClick=${() => choose(k)}>
        <span>${label}</span>${n != null && html`<span class=${'tab-count' + (n ? '' : ' zero')}>${n}</span>`}</button>`; })}</div></div>`}
    ${tab === 'karta' ? html`<div class="map-wrap"><${MapPanel} place=${place} groups=${(groups.data || []).filter(groupMatch)} />
        <a class="map-add" href="#/ny-grupp" aria-label="Ny grupp" title="Ny grupp" onClick=${(e) => { if (needAccount('starta en grupp')) e.preventDefault(); }}><${PlusMark} size=${16} /></a></div>`
      : tab === 'natverk' ? html`<${NetworkPanel} place=${place} />`
      : tab === 'folk' ? html`<${FolkPanel} users=${allUsers} place=${place} groups=${groups.data || []} where=${where} match=${userMatch}
          zoomOut=${place.level !== 'world' && html`<button class="link small" onClick=${() => setView(out)}>Zooma ut till ${placeLabel(out)}</button>`} />`
      : tab === 'bibliotek' ? html`<${Memory} embedded place=${place} />`
      : tab === 'feedback' ? html`<${FeedbackTab} startNew=${startNew} />`
      : tab === 'evenemang' ? html`<${EventsList} place=${place} match=${(p) => matches(p)} empty=${html`<p class="empty">Inga kommande events i ${where}.
          ${place.level !== 'world' && html`<br /><button class="link small" onClick=${() => setView(out)}>Zooma ut till ${placeLabel(out)}</button>`}</p>`} />`
      : (posts.loading && !posts.data) || (filter.type === 'diskussion' && talks.loading && !talks.data) ? html`<${FeedSkeleton} />` : posts.error ? html`<${ErrorBox} error=${posts.error} />`
      : filter.type === 'diskussion' && talks.error ? html`<${ErrorBox} error=${talks.error} />`
      : shown.length === 0 && !posts.done && filter.type !== 'diskussion' ? html`<${FeedSkeleton} n=${1} />`
      : shown.length === 0 ? html`<p class="empty">${{ finansiering: 'Inget om finansiering', lokal: 'Inget i Commons', diskussion: 'Inga diskussioner', evenemang: 'Inga events', marknad: { kopes: 'Inget efterfrågat', saljes: 'Inget till salu', skankes: 'Inget som skänks bort', bytes: 'Inget som byts bort', lanas: 'Inget som någon vill låna' }[filter.sub] || 'Inget på torget' }[filter.type] || 'Inga inlägg'} i ${where}${filter.sub || q.trim() ? ' som matchar' : ' än'}.
          ${place.level !== 'world' && html`<br /><button class="link small" onClick=${() => setView(out)}>Zooma ut till ${placeLabel(out)}</button>`}</p>`
      : html`<div class="feed"><${FreshPill} posts=${posts} />${shown.map((p, i) => html`${i === caughtUp && html`<${CaughtUp} key="ikapp" onSeen=${filter.type || qOn ? null : readFeed} />`}${p.discussion ? html`<${DiscussionCard} key=${p.id} t=${p} onChange=${talks.reload} />` : html`<${PostCard} key=${p.id} post=${p} priority=${i < 2} onChange=${posts.reload} />`}`)}</div>`}
    ${tab === 'flode' && filter.type !== 'diskussion' && posts.data && html`<${LoadMore} posts=${posts} short=${shown.length < 12} />`}
    </div>
    ${wide && html`<aside class="home-side">
      <section class="hs-block">
        <${EventsList} place=${place} match=${(p) => matches(p)} subscribe=${false} limit=${5}
          empty=${html`<p class="gs-quiet">Inga kommande events i ${where}.</p>`} />
      </section>
      ${tab !== 'karta' && html`<section class="hs-block">
        <div class="hs-head hs-head-end">
          <a class="hs-add" href="#/ny-grupp" onClick=${(e) => { if (needAccount('starta en grupp')) e.preventDefault(); }}><${PlusMark} size=${12} /> Ny grupp</a></div>
        <div class="gs-map hs-box"><${MapPanel} place=${place} groups=${(groups.data || []).filter(groupMatch)} compact />
          <a class="hs-expand" href="#/karta" aria-label="Öppna kartan" title="Öppna kartan"><${Icon} name="expand" size=${16} /></a></div>
      </section>`}
      ${tab !== 'natverk' && html`<section class="hs-block">
        <div class="hs-head"><span class="gs-label">Nätverk</span></div>
        <div class="hs-net hs-box"><${NetworkPanel} place=${place} />
          <a class="hs-expand" href="#/natverk" aria-label="Öppna nätverket" title="Öppna nätverket"><${Icon} name="expand" size=${16} /></a></div>
      </section>`}
      <section class="hs-block">
        <div class="gs-label">Folk</div>
        <${FolkPanel} users=${allUsers} place=${place} groups=${groups.data || []} where=${where} match=${userMatch} limit=${8} />
      </section>
    </aside>`}
    </div>
  </div>`;
}

export function PostView({ id }) {
  // Inlägget man tryckte på visas direkt; kommentarerna (och det senaste) hämtas under tiden.
  const post = useAsync(() => api.getPost(id), [id], { key: 'post:' + id, seed: glanced('post:' + id) });
  const whole = !!post.data?.comments;
  // Senast man öppnade inlägget: nya kommentarer sen dess markeras. Sedan räknas de som sedda.
  const [prev] = useState(() => postSeen(id));
  useEffect(() => { if (whole) markPost(id, post.data.comment_count ?? post.data.comments.length); }, [post.data]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const key = 'c:' + id;
  const box = useCommentBox(key);
  async function send(e) {
    e.preventDefault();
    setBusy(true);
    if (await attempt(() => api.addComment(id, body))) { setBody(''); post.reload(); }
    setBusy(false);
  }
  return html`<div class="page">
    <${Header} title=${post.data?.finance ? 'Finansiering' : 'Inlägg'} back />
    ${post.loading && !post.data ? html`<${Loading} />` : post.error ? html`<${ErrorBox} error=${post.error} />` : html`
      <div class="post-page">
        <div class="post-main"><${PostCard} post=${post.data} full onChange=${post.reload} /></div>
        <div class="post-side">
          <section class="comments-section">
            <h2 class="section-title">Kommentarer${post.data.finance ? ' och ansökningar' : ''}</h2>
            ${whole ? html`<${Comments} post=${post.data} onChange=${post.reload} since=${prev?.at || null} />`
              : post.data.comment_count > 0 && html`<div class="ic-wait" aria-label="Hämtar kommentarerna"><span class="spinner"></span></div>`}
          </section>
          ${(!box || box === key) && html`<form class="comment-form" onSubmit=${send} onFocusCapture=${() => box !== key && setCommentBox(key)}>
            <${MentionField} as="input" value=${body} onChange=${setBody} aria-label="Kommentar" toolbar />
            <span class="cf-btns"><button type="button" class="link-quiet" disabled=${!body} onClick=${() => setBody('')}>Avbryt</button>
              <button class="link strong" disabled=${!body.trim() || busy}>Skicka</button></span>
          </form>`}
        </div>
      </div>`}
  </div>`;
}

const plusDays = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

// Typerna man väljer mellan när man lägger upp något. Evenemang sparas som ett vanligt inlägg med datum, tid och plats.
const FORM_TYPES = { vanlig: 'Vanlig post', evenemang: 'Events', finansiering: 'Tillgänglig finansiering', lokal: 'Resurs att låna eller hyra', marknad: 'Torget' };
// Korta namn i typväljaren överst i formuläret.
const TYPE_SHORT = { vanlig: 'Inlägg', evenemang: 'Events', finansiering: 'Finansiering', lokal: 'Resurs', marknad: 'Torget' };

// Chips att välja bland. Plus-chippen först öppnar ett litet fält: börja skriva för att välja ett befintligt eller lägga till ett nytt.
function ChipPicker({ options, selected, onChange, placeholder }) {
  const [extra, setExtra] = useState([]);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const all = [...new Set([...options, ...extra, ...selected])];
  const toggle = (c) => onChange(selected.includes(c) ? selected.filter((x) => x !== c) : [...selected, c]);
  const q = text.trim().toLowerCase();
  const hits = q ? all.filter((x) => x.toLowerCase().includes(q) && !selected.includes(x)).slice(0, 6) : [];
  const exact = all.find((x) => x.toLowerCase() === q);
  function add(value = text) {
    const c = value.trim().replace(/^./, (m) => m.toUpperCase());
    setText(''); setAdding(false);
    if (!c) return;
    const existing = all.find((x) => x.toLowerCase() === c.toLowerCase()) || c;
    if (!all.includes(existing)) setExtra((xs) => [...xs, existing]);
    if (!selected.includes(existing)) onChange([...selected, existing]);
  }
  return html`<div class="chip-picker">
    <div class="chips wrap">
      ${adding
        ? html`<span class="chip-input"><input autofocus value=${text} onInput=${(e) => setText(e.target.value)} placeholder=${placeholder}
            onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } if (e.key === 'Escape') { setAdding(false); setText(''); } }}
            onBlur=${() => setTimeout(() => { if (!text.trim()) setAdding(false); }, 150)} />
            ${q && html`<span class="chip-hits">
              ${hits.map((h) => html`<button type="button" onMouseDown=${(e) => e.preventDefault()} onClick=${() => add(h)}>${h}</button>`)}
              ${!exact && html`<button type="button" class="new" onMouseDown=${(e) => e.preventDefault()} onClick=${() => add()}>+ Lägg till ”${text.trim()}”</button>`}
            </span>`}</span>`
        : html`<button type="button" class="chip chip-plus" aria-label="Lägg till" title="Lägg till" onClick=${() => setAdding(true)}>+</button>`}
      ${all.map((c) => html`<button type="button" class=${'chip' + (selected.includes(c) ? ' on' : '')} onClick=${() => toggle(c)}>${c}</button>`)}
    </div>
  </div>`;
}

// Förvalt när man lägger upp något: på Torget är det Låna. (Gamla inlägg utan val räknas fortfarande som Säljes.)
const NEW_STANCE = { ...STANCE_DEFAULT, marknad: 'lanas' };

export function Compose({ groupId: initialGroup, type: initialType, stance: initialStance, editId, embedded = false }) {
  const s = useStore();
  const editing = !!editId;
  const fixedType = editing || !!FORM_TYPES[initialType];   // från en flik: typen är redan vald
  const myGroups = s.myGroups;
  const spaceOptions = useAsync(async () => [...new Set([...DEFAULT_FUNCTIONS, ...(await api.listPosts({ kind: 'lokal' })).flatMap((p) => p.space_functions || [])])], []);
  const [loaded, setLoaded] = useState(!editing);
  const [type, setType] = useState(FORM_TYPES[initialType] ? initialType : 'vanlig');
  const [slides, setSlides] = useState([]);
  const [caption, setCaption] = useState('');
  // Typen väljs i första steget (NewPost). Byter man den behålls det man redan fyllt i.
  useEffect(() => { if (!editing && FORM_TYPES[initialType]) setType(initialType); }, [initialType]);
  // Bild eller video - eller bara text (då med en rubrik).
  const [mode, setMode] = useState('media');
  const [title, setTitle] = useState('');
  // Relaterar till och Relevant för: samma komponent som i forumet (js/audience.js).
  const a = useAudience({ initialGroup, editing });
  // Nya inlägg steg för steg: först bild eller bara text, sedan Relaterar till och vem som kan se det, sedan resten.
  const stepped = !editing;
  const [started, setStarted] = useState(editing);
  const [mediaOpen, setMediaOpen] = useState(false);   // steg 3 är kvar öppet efter att man valt bilder, tills man trycker på nästa steg
  const hasDetails = ['evenemang', 'finansiering', 'marknad', 'lokal'].includes(type);
  const [functions, setFunctions] = useState([]);
  const [cost, setCost] = useState('gratis');
  const [price, setPrice] = useState('');
  // Finansiering och resurser: behövs / finns (/ tips), plus valfritt belopp och sista dag.
  const [stance, setStance] = useState(initialStance || NEW_STANCE[initialType] || 'finns');
  const [unit, setUnit] = useState('');
  const [quantity, setQuantity] = useState('');
  const [amount, setAmount] = useState('');
  // Byter man typ och valet saknas där (t.ex. Tips för resurser) blir det Finns.
  useEffect(() => { if (!STANCES[type]?.[stance]) setStance(NEW_STANCE[type] || 'finns'); }, [type]);
  const [deadline, setDeadline] = useState('');
  const [timed, setTimed] = useState(false);   // Marknad: tidsbestämt, med slutdatum
  // Pengar behövs = insamling: vart pengarna ska swishas (förifyllt med det man använde senast).
  const [swish, setSwish] = useState(() => { try { return localStorage.getItem('swish') || ''; } catch { return ''; } });
  const [swishName, setSwishName] = useState(() => { try { return localStorage.getItem('swish-name') || ''; } catch { return ''; } });
  const raising = type === 'finansiering' && stance === 'behovs';
  // Insamlingar: sista dagen är förvald 30 dagar fram.
  useEffect(() => { if (raising && !deadline && !editing) setDeadline(plusDays(30)); }, [raising]);
  const [finTotal, setFinTotal] = useState('');
  const [finMode, setFinMode] = useState('split');
  const [finEnd, setFinEnd] = useState(plusDays(30));
  const [hadFinance, setHadFinance] = useState(false);
  const [ev, setEv] = useState({ date: '', start: '', end: '', address: '', rsvp: true });
  // Evenemangets plats: gruppens adress (förvalt när det finns en) eller en annan.
  const [evPlaceMode, setEvPlaceMode] = useState(editing ? 'other' : 'group');
  const groupAddr = !a.group || !(a.group.address || a.group.city) ? null
    : a.group.address && a.group.city && a.group.address.toLowerCase().includes(a.group.city.toLowerCase()) ? a.group.address : [a.group.address, a.group.city].filter(Boolean).join(', ');
  const evPlace = () => (groupAddr && evPlaceMode === 'group'
    ? { ...ev, address: a.group.address || '', city: a.group.city || null, postcode: a.group.postcode || null, region: a.group.region || null, country: a.group.country || null, lat: a.group.lat ?? null, lng: a.group.lng ?? null }
    : ev);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [cropping, setCropping] = useState(null);   // index för bilden som beskärs
  const [sel, setSel] = useState(null);             // vald bild i raden (text, beskär, flytta)

  useEffect(() => {
    if (!editing) return;
    api.getPost(editId).then((p) => {
      if (p.author_id !== s.me.id && !p.anon_mine) return go('/post/' + editId);
      setType(p.is_event ? 'evenemang' : postType(p));
      setSlides(p.slides.map((x) => ({ key: x.id, id: x.id, image_url: x.image_url, thumb_url: x.thumb_url || null, placeholder: x.placeholder || null, media_type: x.media_type || 'image', moving: isMovingUrl(x.image_url), preview: x.image_url, text: x.text || '' })));
      setCaption(p.is_event ? eventText(p) : p.caption || ''); a.load(p);
      setMode(p.slides.length ? 'media' : 'text'); setTitle(p.title || '');
      setFunctions(p.space_functions || []); setCost(p.space_cost || 'gratis'); setPrice(p.space_price || '');
      if (p.is_event && p.event_start) {
        const d = new Date(p.event_start), e = p.event_end ? new Date(p.event_end) : null;
        const loc = (x) => `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
        setEv({ date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, start: loc(d), end: e ? loc(e) : '',
          address: p.event_address || '', postcode: p.event_postcode, city: p.event_city, region: p.event_region, country: p.event_country,
          lat: p.event_lat, lng: p.event_lng, rsvp: p.event_rsvp !== false });
      }
      if (p.stance) setStance(p.stance);
      if (p.amount != null) setAmount(String(p.amount));
      if (p.deadline) { setDeadline(String(p.deadline).slice(0, 10)); setTimed(true); }
      if (p.swish) setSwish(p.swish);
      if (p.unit) setUnit(p.unit);
      if (p.quantity != null) setQuantity(String(p.quantity));
      if (p.swish_name) setSwishName(p.swish_name);
      if (p.fin_total != null) {
        setHadFinance(true); setFinTotal(String(p.fin_total)); setFinMode(p.fin_mode);
        setFinEnd(p.fin_expires_at ? p.fin_expires_at.slice(0, 10) : '');
      }
      setLoaded(true);
    }, (e) => setErr(e.message));
  }, [editId]);

  const update = (i, patch) => setSlides((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const remove = (i) => setSlides((xs) => xs.filter((_, j) => j !== i));
  const move = (i, d) => setSlides((xs) => { const a = [...xs]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });
  async function addFiles(e) {
    const files = [...(e.files || e.target.files)];
    if (e.target) e.target.value = '';
    const big = files.find((f) => f.type.startsWith('video/') && f.size > 50 * 1024 * 1024);
    if (big) setErr(`${big.name} är för stor - videor får vara högst 50 MB.`);
    // Rörliga bilder (GIF) beskärs inte - då skulle de bli stillbilder.
    const moving = new Set();
    for (const f of files) if (await isMoving(f).catch(() => false)) moving.add(f);
    const heavy = files.find((f) => moving.has(f) && f.size > MOVING_MAX);
    if (heavy) setErr(`${heavy.name} är för stor - rörliga bilder får vara högst 20 MB.`);
    setSlides((xs) => [...xs, ...files.filter((f) => f !== big && !(moving.has(f) && f.size > MOVING_MAX)).map((file) => ({ key: crypto.randomUUID(), file, moving: moving.has(file), media_type: file.type.startsWith('video/') ? 'video' : 'image', preview: URL.createObjectURL(file), text: '' }))]);
    // En enda bild: beskärningen öppnas direkt (som på Instagram). Flera bilder beskärs en i taget med knappen.
    if (files.length === 1 && files[0].type.startsWith('image/') && !moving.has(files[0])) setCropping(slides.length);
    if (files.length) setSel(null);
  }
  // Bilder valda direkt när man tryckte på + (js/picker.js).
  const usePicked = (files) => { if (!files?.length) return; addFiles({ files }); setMode('media'); setStarted(true); setMediaOpen(true); };
  useEffect(() => {
    if (!stepped) return;
    usePicked(takePicked());
    const on = () => usePicked(takePicked());
    addEventListener('media-picked', on);
    return () => removeEventListener('media-picked', on);
  }, []);

  async function submit(e) {
    e.preventDefault(); setErr('');
    const bad = a.validate();
    if (bad) return setErr(bad);
    if (type === 'evenemang' && evPlaceMode === 'other' && !ev.address && !ev.city) return setErr('Skriv var eventet är - eller välj gruppens plats.');
    setBusy(true);
    try {
      const payload = {
        type: type === 'evenemang' ? 'vanlig' : type, ...a.payload(), caption, title: mode === 'text' ? title : null,
        slides: (mode === 'text' ? [] : slides).map(({ id, file, image_url, thumb_url, placeholder, media_type, text }) => ({ id, file, image_url, thumb_url: file ? null : thumb_url, placeholder: file ? null : placeholder, media_type, text })),
        stance, amount, deadline: type === 'marknad' && !timed ? '' : deadline, unit, quantity, swish, swishName,
        space: type === 'lokal' ? { functions, cost, price } : null,
        // Saknar adressen region tas den från gruppen (samma stad) eller från andra platser i appen.
        event: type === 'evenemang' ? (() => { const e2 = evPlace(); const pl = postPlace({ ...eventColumns(e2), group: a.group }); return { ...e2, region: e2.region || pl?.region || null, country: e2.country || pl?.country || null }; })() : null,
      };
      if (raising) try { localStorage.setItem('swish', swish.trim()); localStorage.setItem('swish-name', swishName.trim()); } catch {}
      if (editing) { await api.updatePost(editId, payload); forget(); glance('post:' + editId, null); go('/post/' + editId); }
      else { const id = await api.createPost(payload); forget(); refreshBadges(); go('/post/' + id); }
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }

  if (!loaded) return html`<div class="page"><${Header} title="Redigera" back />${err ? html`<p class="empty error">${err}</p>` : html`<${Loading} />`}</div>`;

  return html`<div class=${embedded ? '' : 'page'}>
    ${!embedded && html`<${Header} title=${editing ? 'Redigera inlägg' : ''} back />`}
    <form class="form pad compose" onSubmit=${submit}>

      ${!stepped ? html`
      ${!fixedType && html`<div class="type-pills" role="radiogroup" aria-label="Typ av inlägg">
        ${Object.entries(TYPE_SHORT).map(([k, label]) => html`<button type="button" role="radio" aria-checked=${type === k} key=${k}
          class=${type === k ? 'on' : ''} onClick=${() => setType(k)}>${label}</button>`)}
      </div>`}

      ${STANCES[type] && html`<div class="stance-switch" role="radiogroup" aria-label=${{ finansiering: 'Pengar', marknad: 'Låna, byt, skänk, sälj eller köp' }[type]}>
        ${Object.entries(STANCES[type]).map(([k, label]) => html`<button type="button" role="radio" key=${k} aria-checked=${stance === k}
          class=${stance === k ? 'on' : ''} onClick=${() => setStance(k)}>${{ finansiering: { behovs: 'Pengar behövs', finns: 'Pengar finns', tips: 'Tips' }, marknad: MARKET_CHOICES }[type][k]}</button>`)}
      </div>`}

      <div class="mode-switch" role="radiogroup" aria-label="Bild eller text">
        ${[['media', 'Bild eller video'], ['text', 'Bara text']].map(([k, label]) => html`<button type="button" role="radio" key=${k} aria-checked=${mode === k}
          class=${mode === k ? 'on' : ''} onClick=${() => setMode(k)}>${label}</button>`)}
      </div>

      ${mode === 'text' && type !== 'evenemang' && html`<input class="title-input" value=${title} maxlength="140" onInput=${(e) => setTitle(e.target.value)} placeholder="Rubrik" aria-label="Rubrik" />`}

      ${mode === 'media' && html`<div class="media-strip">
        ${slides.map((sl, i) => html`<div class=${'media-tile' + (sel === i ? ' sel' : '')} key=${sl.key} onClick=${() => setSel(sel === i ? null : i)}>
          ${sl.media_type === 'video' ? html`<video src=${sl.preview} muted playsinline preload="metadata"></video>` : html`<img src=${sl.preview} alt="" />`}
          ${sl.media_type === 'video' && html`<span class="media-kind">Video</span>`}
          <button type="button" class="media-x" aria-label="Ta bort" onClick=${(e) => { e.stopPropagation(); remove(i); setSel(null); }}>×</button>
        </div>`)}
        <label class="media-add"><input type="file" accept="image/*,video/*" multiple hidden onChange=${addFiles} />
          <${Icon} name="image" /><span>${slides.length ? 'Fler' : 'Lägg till'}</span></label>
      </div>`}
      ${mode === 'media' && sel != null && slides[sel] && html`<div class="media-edit">
        <input value=${slides[sel].text} onInput=${(e) => update(sel, { text: e.target.value })} placeholder=${`Text till ${slides[sel].media_type === 'video' ? 'videon' : 'bilden'} (valfritt)`} />
        <div class="se-actions">
          ${slides[sel].media_type !== 'video' && !slides[sel].moving && html`<button type="button" class="link" onClick=${() => setCropping(sel)}>Beskär och zooma</button>`}
          ${sel > 0 && html`<button type="button" class="link" onClick=${() => { move(sel, -1); setSel(sel - 1); }}>← Flytta</button>`}
          ${sel < slides.length - 1 && html`<button type="button" class="link" onClick=${() => { move(sel, 1); setSel(sel + 1); }}>Flytta →</button>`}
        </div>
      </div>`}
        ${cropping != null && slides[cropping] && html`<${CropModal} shape="square" size=${1080} title="Beskär bilden"
          file=${slides[cropping].file} src=${slides[cropping].file ? null : slides[cropping].image_url}
          onCancel=${() => setCropping(null)}
          onDone=${(file) => { update(cropping, { file, preview: URL.createObjectURL(file), media_type: 'image' }); setCropping(null); }} />`}

      <${MentionField} key=${type === 'evenemang' ? 'ev' : 'txt'} titleLine=${type === 'evenemang'} rows="4" value=${caption} onChange=${setCaption} aria-label="Text" commands=${a.anon ? ['poster', 'omrostning'] : ['poster', 'omrostning', 'fil']} toolbar />

      ${raising && html`<section class="field fin-form simple raise-form">
        <div class="inline2">
          <label>Mål<input inputmode="numeric" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 20 000 kr" required /></label>
          <label>Pågår till och med<input type="date" value=${deadline} min=${new Date().toLocaleDateString('sv-SE')} onInput=${(e) => setDeadline(e.target.value)} required /></label>
        </div>
        <div class="inline2">
          <label>Swishnummer<input inputmode="tel" value=${swish} onInput=${(e) => setSwish(e.target.value)} placeholder="070… eller 123…" required /></label>
          <label>Mottagare<input value=${swishName} onInput=${(e) => setSwishName(e.target.value)} placeholder="Namnet som syns i Swish" required /></label>
        </div>
        <small class="muted">Andra lovar att stötta med valfritt belopp. Ingen betalar förrän sista dagen passerat: når ni målet får alla som lovat en påminnelse om att swisha. Når ni inte målet väljer du om ni samlar in ändå, förlänger eller avbryter.</small>
      </section>`}
      ${type === 'finansiering' && !raising && html`<section class="field fin-form simple">
        <div class="inline2">
          <label>${{ behovs: 'Hur mycket behövs?', finns: 'Hur mycket finns?', tips: 'Belopp' }[stance] || 'Belopp'} <small class="muted">(valfritt)</small>
            <input inputmode="numeric" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 20 000" /></label>
          <label>${stance === 'behovs' ? 'Behövs senast' : 'Sista dag att söka'} <small class="muted">(valfritt)</small>
            <input type="date" value=${deadline} onInput=${(e) => setDeadline(e.target.value)} /></label>
        </div>
        <small class="muted">${{ behovs: 'Den som kan hjälpa till svarar i kommentarerna.', finns: 'Den som vill söka svarar i kommentarerna - eller via länken du skriver i texten.', tips: 'Klistra in en länk i texten, så hittar andra dit.' }[stance]}</small>
      </section>`}

      ${type === 'marknad' && html`<section class="field fin-form simple market-form">
        ${stance === 'saljes' && html`<label>Pris <small class="muted">(kr, valfritt)</small>
          <input inputmode="decimal" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 40" /></label>`}
        <div class="label">Tidsbestämt?</div>
        <div class="stance-switch" role="radiogroup" aria-label="Tidsbestämt?">${[[false, 'Nej'], [true, 'Ja']].map(([k, label]) => html`<button type="button" role="radio" key=${label}
          aria-checked=${timed === k} class=${timed === k ? 'on' : ''} onClick=${() => { setTimed(k); if (!k) setDeadline(''); }}>${label}</button>`)}</div>
        ${timed && html`<label>Slutdatum<input type="date" value=${deadline} min=${new Date().toLocaleDateString('sv-SE')} onInput=${(e) => setDeadline(e.target.value)} required /></label>`}
      </section>`}

      ${type === 'lokal' && html`<section class="field">
        <div class="label">Vad är det, och vad kan det användas till?</div>
        <${ChipPicker} options=${spaceOptions.data || DEFAULT_FUNCTIONS} selected=${functions} onChange=${setFunctions} placeholder="T.ex. borrmaskin, kök, släpvagn…" />
        <div class="label">Vad kostar det?</div>
        ${Object.entries(SPACE_COSTS).map(([k, label]) => html`<label class="radio" key=${k}>
          <input type="radio" name="cost" checked=${cost === k} onChange=${() => setCost(k)} /><span>${label}</span></label>`)}
        ${cost === 'kostar' && html`<label>Pris<input value=${price} onInput=${(e) => setPrice(e.target.value)} placeholder="t.ex. 200 kr per dag" /></label>`}
      </section>`}

      ${type === 'evenemang' && html`<section class="field event-form">
        <div class="event-fields">
          <div class="inline3">
            <label>Datum<input type="date" required value=${ev.date} min=${plusDays(0)} onInput=${(e) => setEv((v) => ({ ...v, date: e.target.value }))} /></label>
            <label>Börjar<input type="time" required value=${ev.start} onInput=${(e) => setEv((v) => ({ ...v, start: e.target.value }))} /></label>
            <label>Slutar<input type="time" value=${ev.end} onInput=${(e) => setEv((v) => ({ ...v, end: e.target.value }))} /></label>
          </div>
        </div>
      </section>`}

      <div class="settings-block-c">
        <${AudienceFields} a=${a} />
        ${type === 'evenemang' && html`<div class="set-row">
          <div class="set-label">Plats</div>
          <div class="set-body">
            ${groupAddr && html`<div class="rel-choice compact" role="radiogroup" aria-label="Var är eventet?">
              <label class="check"><input type="radio" name="evplace" checked=${evPlaceMode === 'group'} onChange=${() => setEvPlaceMode('group')} />
                <span>Gruppens plats <small>${groupAddr}</small></span></label>
              <label class="check"><input type="radio" name="evplace" checked=${evPlaceMode === 'other'} onChange=${() => setEvPlaceMode('other')} /><span>Byt plats</span></label>
            </div>`}
            ${(!groupAddr || evPlaceMode === 'other') && html`<${AddressPicker} value=${ev} onPick=${(h) => setEv((v) => ({ ...v, ...h }))} placeholder="Adress där det händer" />`}
          </div>
        </div>
        <div class="set-row">
          <div class="set-body"><label class="check"><input type="checkbox" checked=${ev.rsvp} onChange=${(e) => setEv((v) => ({ ...v, rsvp: e.target.checked }))} />
            <span>Låt folk anmäla sig <small>Knapparna Intresserad och Kommer visas, med antal.</small></span></label></div>
        </div>`}
      </div>
      ${err && html`<p class="error">${err}</p>`}
      <div class="publish-bar"><button class="btn primary" disabled=${busy}>${busy ? 'Sparar…' : editing ? 'Spara ändringar' : 'Publicera'}</button></div>` : html`
      <div class="settings-block-c aud-block"><${AudienceSteps} a=${a} only="rel" relN=${2} allowAnon=${type !== 'finansiering'} />
      <div class="aud-steps more-steps">
      <${StepSection} n=${3} label="Bild eller video" state=${a.step < 1 ? 'later' : !started || mediaOpen ? 'open' : 'done'}
        value=${mode === 'text' ? 'Bara text' : html`<span class="step-thumbs">${slides.slice(0, 4).map((sl) => html`<img src=${sl.preview} alt="" key=${sl.key} />`)}</span>`}
        onHead=${started ? () => setMediaOpen((x) => !x) : null}>
        ${!started || mode === 'text' ? html`
      <div class="start-choice">
        <button type="button" class="start-pick" onClick=${openMediaPicker}><${Icon} name="image" size=${30} /><span>Bild eller video</span></button>
        <button type="button" class="link start-text" onClick=${() => { setMode('text'); setStarted(true); setMediaOpen(false); }}>Bara text</button>
      </div>` : html`
      ${mode === 'media' && html`<div class="media-strip">
        ${slides.map((sl, i) => html`<div class=${'media-tile' + (sel === i ? ' sel' : '')} key=${sl.key} onClick=${() => setSel(sel === i ? null : i)}>
          ${sl.media_type === 'video' ? html`<video src=${sl.preview} muted playsinline preload="metadata"></video>` : html`<img src=${sl.preview} alt="" />`}
          ${sl.media_type === 'video' && html`<span class="media-kind">Video</span>`}
          <button type="button" class="media-x" aria-label="Ta bort" onClick=${(e) => { e.stopPropagation(); remove(i); setSel(null); }}>×</button>
        </div>`)}
        <label class="media-add"><input type="file" accept="image/*,video/*" multiple hidden onChange=${addFiles} />
          <${Icon} name="image" /><span>${slides.length ? 'Fler' : 'Lägg till'}</span></label>
      </div>`}
      ${mode === 'media' && sel != null && slides[sel] && html`<div class="media-edit">
        <input value=${slides[sel].text} onInput=${(e) => update(sel, { text: e.target.value })} placeholder=${`Text till ${slides[sel].media_type === 'video' ? 'videon' : 'bilden'} (valfritt)`} />
        <div class="se-actions">
          ${slides[sel].media_type !== 'video' && !slides[sel].moving && html`<button type="button" class="link" onClick=${() => setCropping(sel)}>Beskär och zooma</button>`}
          ${sel > 0 && html`<button type="button" class="link" onClick=${() => { move(sel, -1); setSel(sel - 1); }}>← Flytta</button>`}
          ${sel < slides.length - 1 && html`<button type="button" class="link" onClick=${() => { move(sel, 1); setSel(sel + 1); }}>Flytta →</button>`}
        </div>
      </div>`}
        ${cropping != null && slides[cropping] && html`<${CropModal} shape="square" size=${1080} title="Beskär bilden"
          file=${slides[cropping].file} src=${slides[cropping].file ? null : slides[cropping].image_url}
          onCancel=${() => setCropping(null)}
          onDone=${(file) => { update(cropping, { file, preview: URL.createObjectURL(file), media_type: 'image' }); setCropping(null); }} />`}`}
      <//>
      ${hasDetails && html`<${StepSection} n=${4} label="Detaljer" state=${a.step < 1 || !started ? 'later' : mediaOpen ? 'next' : 'open'} onHead=${mediaOpen ? () => setMediaOpen(false) : null}>
      ${STANCES[type] && html`<div class="stance-switch" role="radiogroup" aria-label=${{ finansiering: 'Pengar', marknad: 'Låna, byt, skänk, sälj eller köp' }[type]}>
        ${Object.entries(STANCES[type]).map(([k, label]) => html`<button type="button" role="radio" key=${k} aria-checked=${stance === k}
          class=${stance === k ? 'on' : ''} onClick=${() => setStance(k)}>${{ finansiering: { behovs: 'Pengar behövs', finns: 'Pengar finns', tips: 'Tips' }, marknad: MARKET_CHOICES }[type][k]}</button>`)}
      </div>`}

      ${raising && html`<section class="field fin-form simple raise-form">
        <div class="inline2">
          <label>Mål<input inputmode="numeric" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 20 000 kr" required /></label>
          <label>Pågår till och med<input type="date" value=${deadline} min=${new Date().toLocaleDateString('sv-SE')} onInput=${(e) => setDeadline(e.target.value)} required /></label>
        </div>
        <div class="inline2">
          <label>Swishnummer<input inputmode="tel" value=${swish} onInput=${(e) => setSwish(e.target.value)} placeholder="070… eller 123…" required /></label>
          <label>Mottagare<input value=${swishName} onInput=${(e) => setSwishName(e.target.value)} placeholder="Namnet som syns i Swish" required /></label>
        </div>
        <small class="muted">Andra lovar att stötta med valfritt belopp. Ingen betalar förrän sista dagen passerat: når ni målet får alla som lovat en påminnelse om att swisha. Når ni inte målet väljer du om ni samlar in ändå, förlänger eller avbryter.</small>
      </section>`}
      ${type === 'finansiering' && !raising && html`<section class="field fin-form simple">
        <div class="inline2">
          <label>${{ behovs: 'Hur mycket behövs?', finns: 'Hur mycket finns?', tips: 'Belopp' }[stance] || 'Belopp'} <small class="muted">(valfritt)</small>
            <input inputmode="numeric" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 20 000" /></label>
          <label>${stance === 'behovs' ? 'Behövs senast' : 'Sista dag att söka'} <small class="muted">(valfritt)</small>
            <input type="date" value=${deadline} onInput=${(e) => setDeadline(e.target.value)} /></label>
        </div>
        <small class="muted">${{ behovs: 'Den som kan hjälpa till svarar i kommentarerna.', finns: 'Den som vill söka svarar i kommentarerna - eller via länken du skriver i texten.', tips: 'Klistra in en länk i texten, så hittar andra dit.' }[stance]}</small>
      </section>`}

      ${type === 'marknad' && html`<section class="field fin-form simple market-form">
        ${stance === 'saljes' && html`<label>Pris <small class="muted">(kr, valfritt)</small>
          <input inputmode="decimal" value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 40" /></label>`}
        <div class="label">Tidsbestämt?</div>
        <div class="stance-switch" role="radiogroup" aria-label="Tidsbestämt?">${[[false, 'Nej'], [true, 'Ja']].map(([k, label]) => html`<button type="button" role="radio" key=${label}
          aria-checked=${timed === k} class=${timed === k ? 'on' : ''} onClick=${() => { setTimed(k); if (!k) setDeadline(''); }}>${label}</button>`)}</div>
        ${timed && html`<label>Slutdatum<input type="date" value=${deadline} min=${new Date().toLocaleDateString('sv-SE')} onInput=${(e) => setDeadline(e.target.value)} required /></label>`}
      </section>`}

      ${type === 'lokal' && html`<section class="field">
        <div class="label">Vad är det, och vad kan det användas till?</div>
        <${ChipPicker} options=${spaceOptions.data || DEFAULT_FUNCTIONS} selected=${functions} onChange=${setFunctions} placeholder="T.ex. borrmaskin, kök, släpvagn…" />
        <div class="label">Vad kostar det?</div>
        ${Object.entries(SPACE_COSTS).map(([k, label]) => html`<label class="radio" key=${k}>
          <input type="radio" name="cost" checked=${cost === k} onChange=${() => setCost(k)} /><span>${label}</span></label>`)}
        ${cost === 'kostar' && html`<label>Pris<input value=${price} onInput=${(e) => setPrice(e.target.value)} placeholder="t.ex. 200 kr per dag" /></label>`}
      </section>`}

      ${type === 'evenemang' && html`<section class="field event-form">
        <div class="event-fields">
          <div class="inline3">
            <label>Datum<input type="date" required value=${ev.date} min=${plusDays(0)} onInput=${(e) => setEv((v) => ({ ...v, date: e.target.value }))} /></label>
            <label>Börjar<input type="time" required value=${ev.start} onInput=${(e) => setEv((v) => ({ ...v, start: e.target.value }))} /></label>
            <label>Slutar<input type="time" value=${ev.end} onInput=${(e) => setEv((v) => ({ ...v, end: e.target.value }))} /></label>
          </div>
        </div>
      </section>`}

      ${type === 'evenemang' && html`<div class="settings-block-c">
        ${type === 'evenemang' && html`<div class="set-row">
          <div class="set-label">Plats</div>
          <div class="set-body">
            ${groupAddr && html`<div class="rel-choice compact" role="radiogroup" aria-label="Var är eventet?">
              <label class="check"><input type="radio" name="evplace" checked=${evPlaceMode === 'group'} onChange=${() => setEvPlaceMode('group')} />
                <span>Gruppens plats <small>${groupAddr}</small></span></label>
              <label class="check"><input type="radio" name="evplace" checked=${evPlaceMode === 'other'} onChange=${() => setEvPlaceMode('other')} /><span>Byt plats</span></label>
            </div>`}
            ${(!groupAddr || evPlaceMode === 'other') && html`<${AddressPicker} value=${ev} onPick=${(h) => setEv((v) => ({ ...v, ...h }))} placeholder="Adress där det händer" />`}
          </div>
        </div>
        <div class="set-row">
          <div class="set-body"><label class="check"><input type="checkbox" checked=${ev.rsvp} onChange=${(e) => setEv((v) => ({ ...v, rsvp: e.target.checked }))} />
            <span>Låt folk anmäla sig <small>Knapparna Intresserad och Kommer visas, med antal.</small></span></label></div>
        </div>`}
      </div>`}
      <//>`}
      <${StepSection} n=${hasDetails ? 5 : 4} label="Text" state=${a.step < 1 || !started ? 'later' : mediaOpen ? 'next' : 'open'} onHead=${mediaOpen ? () => setMediaOpen(false) : null}>
      ${!fixedType && html`<div class="type-pills" role="radiogroup" aria-label="Typ av inlägg">
        ${Object.entries(TYPE_SHORT).map(([k, label]) => html`<button type="button" role="radio" aria-checked=${type === k} key=${k}
          class=${type === k ? 'on' : ''} onClick=${() => setType(k)}>${label}</button>`)}
      </div>`}
      ${mode === 'text' && type !== 'evenemang' && html`<input class="title-input" value=${title} maxlength="140" onInput=${(e) => setTitle(e.target.value)} placeholder="Rubrik" aria-label="Rubrik" />`}

      <${MentionField} key=${type === 'evenemang' ? 'ev' : 'txt'} titleLine=${type === 'evenemang'} rows="4" value=${caption} onChange=${setCaption} aria-label="Text" commands=${a.anon ? ['poster', 'omrostning'] : ['poster', 'omrostning', 'fil']} toolbar />

      <//>
      <${AudienceSteps} a=${a} only="vis" visN=${hasDetails ? 6 : 5} visReady=${started && !mediaOpen} />
      </div></div>
      ${a.step === 2 && started && !mediaOpen && html`
      ${err && html`<p class="error">${err}</p>`}
      <div class="publish-bar"><button class="btn primary" disabled=${busy}>${busy ? 'Sparar…' : editing ? 'Spara ändringar' : 'Publicera'}</button></div>`}`}
    </form>
  </div>`;
}

// ---------- Lägg upp något ----------
// Första steget är typen. Den är förvald efter var man var när man tryckte på + (Flöde om inget annat) och går att byta.
const TAB_TYPE = { flode: 'vanlig', evenemang: 'evenemang', finansiering: 'finansiering', lokal: 'lokal', marknad: 'marknad', diskussion: 'diskussion', feedback: 'feedback' };
export const tabForType = (t) => Object.keys(TAB_TYPE).find((k) => TAB_TYPE[k] === t) || null;
// Karta och Nätverk har sitt eget + (ny grupp, ny koppling). Biblioteket kurerar inlägg som redan finns.
const NEW_TYPES = [['vanlig', 'Flöde'], ['marknad', 'Torget'], ['diskussion', 'Diskussioner'], ['evenemang', 'Events'], ['finansiering', 'Finansiering'], ['lokal', 'Commons'], ['feedback', 'Feedback']];
export function NewPost({ tab: startTab, stance, groupId }) {
  const preset = TAB_TYPE[startTab] || 'vanlig';
  const [type, setType] = useState(preset);
  const [open, setOpen] = useState(false);
  const choose = (k) => {
    setType(k);
    try { sessionStorage.setItem('tab', k === 'evenemang' || k === 'feedback' ? k : 'flode'); } catch { /* ok */ }   // hit kommer man tillbaka
    setTimeout(() => setOpen(false), 220);   // man hinner se valet innan steget fälls ihop
  };
  return html`<div class="page new-post">
    <${Header} title="" back />
    <div class="aud-steps type-step">
      <${StepSection} n=${1} label="Typ" state=${open ? 'open' : 'done'} value=${NEW_TYPES.find(([k]) => k === type)[1]} onHead=${() => setOpen((x) => !x)}>
        <div class="rel-choice" role="radiogroup" aria-label="Typ">
          ${NEW_TYPES.map(([k, label]) => html`<button type="button" role="radio" key=${k} aria-checked=${type === k} class=${'rel-opt' + (type === k ? ' on' : '')}
            onClick=${() => choose(k)}><strong>${label}</strong><span class="rel-dot"></span></button>`)}
        </div>
      <//>
    </div>
    ${type === 'feedback' ? html`<${FeedbackCompose} />` : type === 'diskussion' ? html`<${NewDiscussion} groupId=${groupId} />`
      : html`<${Compose} embedded type=${type} stance=${type === preset ? stance : undefined} groupId=${groupId} />`}
  </div>`;
}
