// Startpunkt: enkel hash-router (#/sökväg) + bottenmenyn.
import './i18n.js';   // först: på engelska laddas ordlistan innan något visas
import { html, render, useState, useEffect, Component } from './lib.js';
import { api } from './api/index.js';
import { useStore, useAsync, refreshMe, refreshBadges, refreshAll, toast, go } from './store.js';
import { Icon, Avatar, Count, Loading, AppMenu } from './ui.js';
import { Home, PostView, Compose, NewPost, tabForType, feedScroll, AlgoPage, preloadHome, loadFilter, saveFilter, newVisit } from './views/feed.js';
import { GroupView, GroupAdminPage, GroupSettingsPage, NewGroup, Welcome } from './views/groups.js';
import { AuthView, Profile, EditProfile, NewPassword } from './views/people.js';
import { Notifications, FinancePage, EditorList, Inbox, Thread, NewMessage, NewChat, ChatView, Checklist } from './views/inbox.js';
import { Help } from './views/help.js';
import { ThreadView } from './views/forum.js';
import { RolePrompts } from './views/roles.js';
import { Memory } from './views/memory.js';
import { InstallPage } from './views/install.js';
import { startVisits } from './visits.js';
import { reportError } from './errors.js';   // fångar också fel som ingen annan fångar
import { needAccount, ACCOUNT_PAGES, visitorChosen } from './visitor.js';

startVisits();

// natet.org/namn: GitHub Pages har bara index.html, så 404.html sparar adressen och skickar hit. Här läggs den tillbaka.
try {
  const saved = sessionStorage.getItem('natet-path');
  if (saved) { sessionStorage.removeItem('natet-path'); history.replaceState(history.state, '', saved.replace(/^(\/[^/?#]+)\/(?=[?#]|$)/, '$1')); }
} catch { /* ok */ }
// Klickar man vidare från natet.org/namn (till #/något) blir adressen natet.org/#/något - inte natet.org/namn#/något.
function cleanPath() {
  if (location.pathname !== '/' && location.hash.length > 1) history.replaceState(history.state, '', '/' + location.search + location.hash);
}
cleanPath();
// En adress som inte kan vara ett namn (t.ex. natet.org/a/b) blir bara natet.org.
if (location.pathname !== '/' && !/^\/[a-z0-9-]{2,40}\/?$/.test(location.pathname) && !/\.html$/.test(location.pathname)) history.replaceState(history.state, '', '/' + location.search + location.hash);

function parse() {
  let h = location.hash.slice(1);
  const named = location.pathname.match(/^\/([a-z0-9-]{2,40})\/?$/);
  if (named && (!h || h === '/')) return { path: '/namn/' + named[1], parts: ['namn', named[1]], query: new URLSearchParams() };
  // Länkar från inloggningsmejl (#access_token=…, #error=…) är inga sidor i appen.
  if (/(^|&)(access_token|error|error_description)=/.test(h)) h = '/';
  const [path, qs] = (h || '/').split('?');
  return { path, parts: path.split('/').filter(Boolean), query: new URLSearchParams(qs || '') };
}

function route({ parts: [a, b, c], query }, visitor) {
  // Besökare: sidor som kräver ett konto visar frågan om att skapa ett, och flödet bakom.
  if (visitor && ACCOUNT_PAGES.test(a || '')) { setTimeout(() => needAccount({ ny: 'lägga upp något', 'n-nytt': 'starta en diskussion', 'ny-grupp': 'skapa en grupp', meddelanden: 'skicka meddelanden', samtal: 'skicka meddelanden', notiser: 'få notiser' }[a] || 'göra det'), 0); return html`<${Home} />`; }
  switch (a) {
    case undefined: return html`<${Home} />`;
    case 'om':
    case 'hjalp': return html`<${Help} />`;
    case 'feedback': return b ? html`<${ThreadView} id=${b} key=${b} />` : html`<${Home} tab="feedback" key="feedback" startNew=${!!query.get('ny')} />`;
    case 'n': case 'o': return c ? html`<${ThreadView} id=${c} key=${c} />` : !b || b === 'feedback' ? html`<${Home} tab="feedback" key="feedback" startNew=${!!query.get('ny')} />`   // n/feedback är fliken Feedback
      : html`<${SokRedirect} tab="forum" tag=${b === 'diskussioner' ? null : decodeURIComponent(b)} filterTag />`;   // de gamla samtalen: diskussionerna med den taggen
    case 'n-nytt': case 'o-nytt': return html`<${NewPost} tab="diskussion" key="diskussion" />`;
    case 'sok': return html`<${SokRedirect} tab=${query.get('flik')} tag=${query.get('tagg')} />`;   // UX-test: sök finns överst i flödet
    case 'bibliotek':
    case 'minne': return html`<${Memory} theme=${b ? decodeURIComponent(b) : null} />`;
    case 'ny': return html`<${NewPost} tab=${query.get('flik') || tabForType(query.get('typ')) || 'flode'} stance=${query.get('stance')} groupId=${query.get('grupp')} key=${query.toString()} />`;
    case 'notiser': return b === 'finansiering' ? html`<${FinancePage} />` : html`<${Notifications} />`;
    case 'karta': return html`<${Home} tab="karta" key="karta" />`;
    case 'natverk': return html`<${Home} tab="natverk" key="natverk" />`;
    case 'kalender': return html`<${Home} tab="evenemang" />`;   // gamla länkar
    case 'namn': return html`<${NamedPage} handle=${b} key=${b} />`;
    case 'profil': return html`<${Profile} id=${b} showFollows=${query.get('folj') === '1'} />`;
    case 'redigera-profil': return html`<${EditProfile} section=${query.get('del')} />`;
    case 'installningar': return html`<${EditProfile} section=${query.get('del')} />`;   // gamla länkar
    case 'app': return html`<${InstallPage} />`;
    case 'algoritm': return html`<${AlgoPage} />`;
    case 'grupp': return c === 'installningar' ? html`<${GroupSettingsPage} id=${b} key=${b} />` : c === 'verifiera' || c === 'admin' ? html`<${GroupAdminPage} id=${b} key=${b} />` : html`<${GroupView} id=${b} />`;
    case 'ny-grupp': return html`<${NewGroup} next=${query.get('next')} />`;
    case 'valkommen': return html`<${Welcome} />`;
    case 'checklista': return html`<${Checklist} />`;
    case 'post': return c === 'redigera' ? html`<${Compose} editId=${b} />` : html`<${PostView} id=${b} />`;
    case 'meddelanden': return b === 'ny' ? html`<${NewMessage} />` : b === 'flera' ? html`<${NewChat} />` : b ? html`<${Thread} userId=${b} />` : html`<${Inbox} />`;
    case 'samtal': return html`<${ChatView} chatId=${b} key=${b} />`;
    case 'att-gora': location.replace('#/notiser'); return null;   // checklistan finns nu i notiserna
    case 'redaktion': return html`<${EditorList} kind=${b} id=${c} key=${b + '/' + c} />`;
    default: return html`<p class="empty">Sidan finns inte. <a href="#/">Till flödet</a></p>`;
  }
}

// natet.org/namn: en persons, grupps eller aktörs egen sida.
function NamedPage({ handle }) {
  const who = useAsync(() => api.resolveHandle(handle), [handle]);
  if (who.loading && !who.data) return html`<${Loading} />`;
  if (!who.data) return html`<p class="empty">Sidan finns inte. <a href="#/">Till flödet</a></p>`;
  return who.data.type === 'group' ? html`<${GroupView} id=${who.data.id} />` : html`<${Profile} id=${who.data.id} />`;
}

// + i mitten: lägg upp något - förvalt den sortens inlägg som hör till sidan/fliken man är på.
function newHere(e) {
  e.preventDefault();
  const { parts: [a, b] } = parse();
  if (needAccount('lägga upp något')) return;
  let tab = 'flode', group = null;
  // I feedbacken blir + ett nytt förslag, i en diskussion en ny diskussion.
  if ((a === 'n' || a === 'o') && (b || 'feedback') === 'feedback') return go(`/n/feedback?ny=${Date.now()}`);
  if (!a) { try { tab = sessionStorage.getItem('tab') || 'flode'; } catch { /* ok */ } }
  // Karta och Nätverk: + är en ny grupp eller aktör, respektive en ny koppling.
  if (tab === 'karta') return go('/ny-grupp');
  if (tab === 'natverk') return dispatchEvent(new Event('ny-koppling'));
  let stance = null;
  if (a === 'kalender') tab = 'evenemang';
  else if (a === 'grupp' && b) group = b;
  else if (a === 'n' || a === 'o' || a === 'n-nytt') tab = 'diskussion';
  else if (!a && tab === 'flode') {   // har man filtrerat flödet är den typen förvald
    const f = loadFilter();
    tab = tabForType(f.type) || 'flode';
    if (['marknad', 'finansiering'].includes(f.type)) stance = f.sub || null;
  }
  const q = new URLSearchParams({ flik: tab });
  if (stance) q.set('stance', stance);
  if (group) q.set('grupp', group);
  go('/ny?' + q);
}

// UX-test: den gamla sök-sidan finns inte längre - länkar hit (t.ex. en #tagg) öppnar sökfältet i flödet.
const SOK_TABS = { grupper: 'karta', folk: 'folk', evenemang: 'evenemang' };
const SOK_TYPES = { forum: 'diskussion', marknad: 'marknad', finansiering: 'finansiering', lokaler: 'lokal' };   // visas i flödet, med filtret inställt
function SokRedirect({ tab, tag, filterTag = false }) {
  useEffect(() => {
    try {
      if (tag && !filterTag) sessionStorage.setItem('feed-q', '#' + tag);
      sessionStorage.setItem('tab', SOK_TABS[tab] || 'flode');
      if (!SOK_TABS[tab]) saveFilter({ type: SOK_TYPES[tab] || '', sub: filterTag && tag ? tag : '' });
    } catch { /* ok */ }
    location.replace('#/');
  }, []);
  return null;
}

// Menyn till vänster på datorn är hopfälld (bara ikoner) tills man fäller ut den. Valet sparas i webbläsaren.
const RAIL_KEY = 'rail-open';
// Menyn till vänster fälls inte längre ut.
localStorage.removeItem(RAIL_KEY);
function RailToggle() {
  const [open, setOpen] = useState(() => document.documentElement.classList.contains('rail-open'));
  const toggle = () => {
    const next = !open;
    document.documentElement.classList.toggle('rail-open', next);
    try { localStorage.setItem(RAIL_KEY, next ? '1' : '0'); } catch {}
    setOpen(next);
  };
  const label = open ? 'Fäll in menyn' : 'Fäll ut menyn';
  return html`<button type="button" class="rail-toggle" aria-label=${label} title=${label} aria-expanded=${open} onClick=${toggle}><${Icon} name="back" size=${20} /></button>`;
}

function BottomNav({ r }) {
  const s = useStore();
  const [a, b] = r.parts;
  // På mobilen en meny längst ner; på surfplatta och dator en meny till vänster med text (se app.css).
  const item = (href, label, on, icon, n, cls = '', onClick = null) => html`<a href=${href} aria-label=${label} title=${label} class=${(on ? 'on ' : '') + cls} onClick=${onClick}>${icon}<${Count} n=${n} /><span class="nav-label">${label}</span></a>`;
  // Hem, + (lägg upp), Profil. På datorn är Hem appens logga, överst ovanför +. Bibliotek är en flik på startsidan och menyn (···) sitter uppe till höger.
  return html`<nav class="bottomnav">
    ${item('#/', 'Hem', !a, html`<span class="nav-home-ico"><${Icon} name="home" size=${26} /></span><span class="net-logo nav-logo" aria-hidden="true"></span>`, 0, 'nav-home', goHome)}
    ${item('#/ny', 'Lägg upp', a === 'ny', html`<span class="nav-new-btn"><${Icon} name="add" size=${26} /></span>`, 0, 'nav-new', newHere)}
    ${s.me.visitor
      ? item('#/', 'Logga in', false, html`<span class="nav-avatar"><${Avatar} name="?" size=${26} /></span>`, 0, 'nav-profile', (e) => { e.preventDefault(); needAccount('ha en profil'); })
      : item('#/profil/' + s.me.id, 'Profil', a === 'profil' && b === s.me.id, html`<span class="nav-avatar"><${Avatar} src=${s.me.avatar_url} name=${s.me.name} size=${26} /></span>`, 0, 'nav-profile')}
  </nav>`;
}

// Dra ner överst på sidan för att uppdatera, som i Instagram: sidan följer fingret (allt trögare ju längre man drar),
// en ring fylls i glappet, och släpper man efter tröskeln snurrar den medan allt hämtas om i bakgrunden.
// Sidan laddas inte om, så man stannar där man är. I Safari utanför hemskärmsappen sköter webbläsaren det själv.
const PTR_AT = 60;     // hur långt man måste dra (efter tröghet)
const PTR_HOLD = 52;   // där sidan stannar medan det uppdateras
function usePullToRefresh(onRefresh) {
  const [st, setSt] = useState({ y: 0, state: 'idle' });   // idle | pull | busy | back
  useEffect(() => {
    const ios = /iphone|ipad/i.test(navigator.userAgent);
    const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (ios && !standalone) return;
    let startY = null, startX = 0, y = 0, busy = false, locked = false;
    const down = (e) => {
      if (busy || window.scrollY > 0 || document.body.classList.contains('locked') || e.touches.length !== 1) return;
      if (e.target.closest('input, textarea, select, .map-box, .modal, .sheet, .carousel, .dd-bg, .combo-list, .ta-list')) return;
      // Inne i något som skrollar för sig själv (t.ex. en lista) är det den som ska skrollas, inte sidan som ska uppdateras.
      for (let el = e.target; el && el !== document.body; el = el.parentElement) {
        const cs = getComputedStyle(el);
        if (el.scrollHeight > el.clientHeight + 1 && /(auto|scroll)/.test(cs.overflowY)) return;
        // Sidledes listor (grupperna överst, medlemmar): där är det sidledes skroll som gäller.
        if (el.scrollWidth > el.clientWidth + 1 && /(auto|scroll)/.test(cs.overflowX)) return;
      }
      startY = e.touches[0].clientY; startX = e.touches[0].clientX; y = 0; locked = false;
    };
    const move = (e) => {
      if (startY == null) return;
      const d = e.touches[0].clientY - startY;
      // Rör sig fingret mest åt sidan är det inte en nerdragning - släpp den direkt så att inget annat störs.
      if (!locked) {
        const dx = Math.abs(e.touches[0].clientX - startX);
        if (dx < 8 && Math.abs(d) < 8) return;
        if (dx > Math.abs(d)) { startY = null; if (y) setSt({ y: 0, state: 'idle' }); y = 0; return; }
        locked = true;
      }
      if (d <= 0 || window.scrollY > 0) { if (y) setSt({ y: 0, state: 'idle' }); y = 0; return; }
      y = Math.min(130, d < 110 ? d * 0.6 : 66 + (d - 110) * 0.25);   // gummibandskänsla: allt trögare ju längre man drar
      setSt({ y, state: 'pull' });
    };
    const up = async () => {
      if (startY == null) return;
      startY = null;
      if (y < PTR_AT) { setSt({ y: 0, state: 'back' }); return; }
      busy = true;
      if (navigator.vibrate) navigator.vibrate(8);
      setSt({ y: PTR_HOLD, state: 'busy' });
      await Promise.all([onRefresh(), new Promise((r) => setTimeout(r, 700))]);
      setSt({ y: 0, state: 'back' });
      busy = false;
    };
    addEventListener('touchstart', down, { passive: true });
    addEventListener('touchmove', move, { passive: true });
    addEventListener('touchend', up);
    addEventListener('touchcancel', up);
    return () => { removeEventListener('touchstart', down); removeEventListener('touchmove', move); removeEventListener('touchend', up); removeEventListener('touchcancel', up); };
  }, []);
  return st;
}

function PullIndicator({ y, state }) {
  const p = Math.min(1, y / PTR_AT);
  const r = 9, c = 2 * Math.PI * r;
  return html`<div class=${'ptr ' + state} style=${`opacity:${state === 'busy' ? 1 : p}; transform: translateY(${Math.max(0, y - 40)}px) scale(${0.6 + 0.4 * p})`} aria-hidden="true">
    <svg width="26" height="26" viewBox="0 0 26 26"><circle cx="13" cy="13" r=${r} fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"
      stroke-dasharray=${c} stroke-dashoffset=${state === 'busy' ? c * 0.72 : c * (1 - p * 0.9)} transform="rotate(-90 13 13)" /></svg>
  </div>`;
}

// Samma vänliga laddningstexter som i index.html, medan inloggningen kollas.
function Splash() {
  const list = window.LADDNING || ['Laddar…'];
  const [i, setI] = useState(() => Math.floor(Math.random() * list.length));
  useEffect(() => { const t = setInterval(() => setI((x) => x + 1), 1500); return () => clearInterval(t); }, []);
  return html`<div class="splash"><span class="net-logo" aria-hidden="true"></span><p key=${i}>${list[i % list.length]}</p></div>`;
}

// Fångar fel på en sida så att appen inte blir en vit, fryst skärm.
class Safe extends Component {
  constructor() { super(); this.state = { error: null }; }
  componentDidCatch(error) { console.error(error); reportError(error, 'sidan kraschade'); this.setState({ error }); }
  render() {
    if (!this.state.error) return this.props.children;
    return html`<div class="crash">
      <h2>Något gick fel på den här sidan</h2>
      <p class="muted">${String(this.state.error?.message || this.state.error).slice(0, 160)}</p>
      <div class="btnrow"><a class="btn primary" href="#/" onClick=${() => this.setState({ error: null })}>Till flödet</a>
        <button class="btn" onClick=${() => location.reload()}>Ladda om</button></div>
    </div>`;
  }
}

// Sidor som använder hela bredden på större skärmar (flöden och rutnät). Övriga sidor (formulär, text, trådar)
// får en läsbar spalt i mitten. Menyn har samma ordning som på mobilen: Hem, Sök, Lägg upp, Bibliotek, Profil.
const WIDE = [undefined, 'karta', 'natverk', 'grupp', 'profil', 'namn', 'minne', 'bibliotek', 'sok', 'post'];
const AWAY_MS = 30 * 60 * 1000;   // 30 minuter
// Hemknappen leder alltid till flödet (fliken Flöde, överst) - även om man redan är på startsidan i en annan flik.
function goHome() {
  try { sessionStorage.setItem('tab', 'flode'); } catch {}
  saveFilter(null);
  feedScroll.y = 0;
  dispatchEvent(new Event('go-home'));
}

function App() {
  const s = useStore();
  const [r, setR] = useState(parse());
  const [ready, setReady] = useState(false);
  const [epoch, setEpoch] = useState(0);   // ökas för att börja om från flödet
  const pull = usePullToRefresh(() => Promise.all([refreshAll(), refreshMe().catch(() => {}), refreshBadges()]));
  useEffect(() => {
    const onHash = () => {
      cleanPath();
      setR(parse()); window.scrollTo(0, 0); refreshBadges({ later: true });
      document.body.classList.remove('locked');   // en meny som var öppen när man bytte sida ska inte låsa skärmen
    };
    const linkError = api.takeLinkError?.() || new URLSearchParams(location.hash.slice(1)).get('error_description');
    if (linkError) {
      toast(/expired|invalid/i.test(linkError) ? 'Länken har gått ut eller redan använts. Be om en ny.' : linkError);
      history.replaceState(null, '', location.pathname);
    }
    addEventListener('hashchange', onHash);
    addEventListener('popstate', onHash);   // bakåt från natet.org/namn ändrar sökvägen, inte bara #
    // Startsidans innehåll börjar hämtas direkt, i stället för först när profilen har kommit.
    api.signedIn().then((id) => { if ((id || visitorChosen()) && !parse().parts.length) preloadHome(); }).catch(() => {});
    refreshMe().catch(console.error).finally(() => setReady(true));
    const off = api.onAuthChange(() => refreshMe());
    const t = setInterval(() => { if (!document.hidden) refreshBadges(); }, 60000);
    // Har man varit borta en stund (appen i bakgrunden) börjar man om från flödet, överst - som de flesta appar.
    // Inte om man håller på att skriva något (nytt inlägg eller redigering).
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.hidden) { hiddenAt = Date.now(); return; }
      refreshBadges();
      const writing = /^#\/(ny|n-nytt|ny-grupp|redigera-profil)|\/redigera$|\/installningar$/.test(location.hash);
      if (hiddenAt && Date.now() - hiddenAt > AWAY_MS && !writing) {
        try { sessionStorage.setItem('tab', 'flode'); } catch {}
        saveFilter(null); newVisit();
        feedScroll.y = 0;
        if (location.hash && location.hash !== '#/') location.hash = '#/';
        setEpoch((n) => n + 1); window.scrollTo(0, 0);
      }
      hiddenAt = 0;
    };
    document.addEventListener('visibilitychange', onVisible);
    const onHome = () => { setEpoch((n) => n + 1); window.scrollTo(0, 0); };
    addEventListener('go-home', onHome);
    return () => { removeEventListener('hashchange', onHash); removeEventListener('popstate', onHash); off(); clearInterval(t); document.removeEventListener('visibilitychange', onVisible); removeEventListener('go-home', onHome); };
  }, []);
  if (!ready) return html`<${Splash} />`;
  return html`<div class="app">
    ${s.recovering ? html`<${NewPassword} />` : s.me ? html`<${PullIndicator} ...${pull} />
      <main key=${r.path + '?' + r.query + '#' + epoch} style=${pull.y ? `transform: translateY(${pull.y}px)` : ''} data-ptr=${pull.state} class=${WIDE.includes(r.parts[0]) && !['installningar', 'verifiera', 'admin', 'admins-medlemmar'].includes(r.parts[2]) ? 'wide' : ''} data-page=${r.parts[0] || 'hem'}><${Safe}>${route(r, s.me.visitor)}<//></main><${BottomNav} r=${r} />` : r.parts[0] === 'app' ? html`<main data-page="app"><${InstallPage} /></main>` : html`<${AuthView} />`}
    ${s.me && !s.me.visitor && html`<${RolePrompts} />`}
    ${s.toast && html`<div class="toast" role="status">${s.toast}</div>`}
  </div>`;
}

const root = document.getElementById('root');
root.textContent = '';   // den statiska laddningstexten från index.html ersätts av appens egen
render(html`<${App} />`, root);

// Service worker för push-notiser (och siffran på appikonen när appen är stängd)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
