// Inloggning/registrering, sök, profil och redigera profil.
import { html, useState, useEffect, useRef } from '../lib.js';
import { api } from '../api/index.js';
import { AUTH_PROVIDERS, GOOGLE_CLIENT_ID } from '../config.js';
import { useStore, useAsync, go, attempt, refreshMe, refreshBadges, setState, toast, state, showNamedUrl, glanced } from '../store.js';
import { setVisitor } from '../visitor.js';
import { pushSupported, subscribePush, unsubscribePush } from '../push.js';
import { isStandalone, installEnv } from '../install.js';
import { lang, LANGS, setLang } from '../i18n.js';
import { Icon, Avatar, Header, TopIcons, AppMenu, PageAddress, useWide, PostGrid, TypedPostGrid, GroupRow, UserRow, ImagePicker, Loading, ErrorBox, ReportForm, MoreMenu, VerifiedBadge, editorialRing, ClampText, editorDelete, MentionField, FollowButton, FollowsSheet, LangSwitch, MoveNotice } from '../ui.js';
import { Terms, DeleteAccount } from './help.js';
import { ForumResults } from './forum.js';
import { AddEditorConfirm, WIP_TEXT } from './roles.js';
import { HomePlaceFields, ShowPlaceCheck, checkHome, emptyHome, PlaceSwitcher } from './place.js';

import { EventsList, CalendarSetting, PastEvents } from './calendar.js';
import { inPlace, postVisibleAt, postType, placeLabel, zoomOut, canZoomOut, plainText, livesIn, homeText } from '../util.js';

const PROVIDERS = {
  google: { label: 'Fortsätt med Google', icon: '<svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>' },
  apple: { label: 'Fortsätt med Apple', icon: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M16.4 12.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9-1.7 0-3.3 1-4.2 2.6-1.8 3.1-.5 7.7 1.3 10.2.9 1.2 1.9 2.6 3.2 2.6 1.3-.1 1.8-.8 3.3-.8 1.6 0 2 .8 3.4.8 1.4 0 2.3-1.3 3.1-2.5 1-1.4 1.4-2.8 1.4-2.9 0 0-2.7-1-2.7-4.1zM13.9 5c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.2 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z"/></svg>' },
};

// Googles egen knapp, ritad av Google. Är man redan inloggad på Google i webbläsaren visar den ens namn och bild,
// och One Tap-rutan dyker upp av sig själv: då räcker ett klick. Googles ruta säger natet.org, inte Supabase.
let gsiLoad = null;
const loadGsi = () => gsiLoad ||= new Promise((res, rej) => {
  const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true;
  sc.onload = res; sc.onerror = () => { gsiLoad = null; rej(new Error('Kunde inte nå Google.')); }; document.head.append(sc);
});
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
function GoogleButton() {
  const box = useRef(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let gone = false;
    (async () => {
      try {
        await loadGsi();
        if (gone || !box.current) return;
        // Ett engångsord (nonce): Google får det hashat, Supabase det rena, så att biljetten bara kan användas här.
        const nonce = crypto.randomUUID();
        const g = window.google.accounts.id;
        g.initialize({ client_id: GOOGLE_CLIENT_ID, nonce: await sha256(nonce), auto_select: false, itp_support: true,
          use_fedcm_for_prompt: true, context: 'signin', ux_mode: 'popup',
          callback: (r) => attempt(() => api.signInWithGoogleToken(r.credential, nonce)) });
        g.renderButton(box.current, { type: 'standard', theme: 'filled_black', shape: 'pill', size: 'large', text: 'continue_with',
          logo_alignment: 'left', width: Math.min(400, box.current.offsetWidth || 320), locale: lang });
        g.prompt();
      } catch { if (!gone) setFailed(true); }
    })();
    return () => { gone = true; try { window.google?.accounts.id.cancel(); } catch { /* ok */ } };
  }, []);
  if (failed) return html`<button type="button" class="btn block provider google" onClick=${() => attempt(() => api.signInWithProvider('google'))}>
    <span dangerouslySetInnerHTML=${{ __html: PROVIDERS.google.icon }}></span>${PROVIDERS.google.label}</button>`;
  return html`<div class="gsi-btn" ref=${box}></div>`;
}

function ProviderButtons() {
  const list = api.mode === 'supabase' ? AUTH_PROVIDERS.filter((p) => PROVIDERS[p]) : [];
  if (!list.length) return null;
  return html`<div class="providers">
    ${list.map((p) => p === 'google' && GOOGLE_CLIENT_ID ? html`<${GoogleButton} key=${p} />` : html`<button type="button" class=${'btn block provider ' + p} key=${p}
      onClick=${() => attempt(() => api.signInWithProvider(p))}>
      <span dangerouslySetInnerHTML=${{ __html: PROVIDERS[p].icon }}></span>${PROVIDERS[p].label}</button>`)}
  </div>`;
}

export function AuthView() {
  // Efter att man valt språk laddas sidan om - då ska man hamna kvar i Skapa konto.
  const [mode, setMode] = useState(() => { let m = null; try { m = sessionStorage.getItem('auth-mode'); sessionStorage.removeItem('auth-mode'); } catch { /* ok */ } return m || state.authMode || 'login'; });
  // Skapa konto: först språk, sedan resten.
  const [langDone, setLangDone] = useState(() => { try { return sessionStorage.getItem('sprak-valt') === '1'; } catch { return false; } });
  const pickLang = (k) => {
    try { sessionStorage.setItem('sprak-valt', '1'); sessionStorage.setItem('auth-mode', 'signup'); } catch { /* ok */ }
    if (k === lang) { try { sessionStorage.removeItem('auth-mode'); } catch { /* ok */ } setLangDone(true); } else setLang(k);
  };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [home, setHome] = useState(emptyHome);
  const [showPlace, setShowPlace] = useState(false);
  const [agree, setAgree] = useState(false);
  const [wip, setWip] = useState(false);   // förstår att Nätet är under utveckling
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      if (mode === 'login') { await api.signIn({ email, password }); go(back()); }
      else if (mode === 'reset') {
        await api.requestPasswordReset(email);
        setInfo('Om det finns ett konto med den adressen har vi skickat ett mejl med en länk. Hittar du det inte? Titta i skräpposten.');
        return;
      } else {
        if (!agree) { setErr('Bekräfta att du är minst 13 år och godkänner villkoren.'); return; }
        if (!wip) { setErr('Kryssa i att du förstår att Nätet är under utveckling.'); return; }
        if (!home.country) { setErr('Fyll i vilket land du håller till i.'); return; }
        const r = await api.signUp({ email, password, name, avatarFile: file, home, showPlace });
        if (r.needsConfirmation) { setInfo('Nästan klart! Vi har skickat ett mejl - klicka på länken i det och logga sedan in här.'); setMode('login'); }
        else go('/');
      }
      await refreshMe();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  const signup = mode === 'signup';
  const places = useAsync(() => (signup ? api.listPlaces() : Promise.resolve([])), [signup]);
  const reset = mode === 'reset';
  const switchTo = (m) => { setMode(m); setErr(''); setInfo(''); };
  // Tillbaka dit man var som besökare (annars flödet).
  const back = () => { let h = null; try { h = sessionStorage.getItem('tillbaka'); sessionStorage.removeItem('tillbaka'); } catch {} return (h || '#/').replace(/^#/, '') || '/'; };
  const browse = async () => { setVisitor(true); await refreshMe(); };
  return html`<div class="auth">
    <${LangSwitch} className="auth-lang" />
    <${MoveNotice} />
    <span class="net-logo auth-net" aria-hidden="true"></span>
    <h1 class="logo big login-logo"><svg class="wordmark" viewBox="0 0 96 22" width="96" height="22" role="img" aria-label="Nätet"><text x="0" y="19" textLength="96" lengthAdjust="spacing">nätet</text></svg><small class="logo-sub">Småskaliga omkonfigurationer av samhället</small></h1>
    ${!reset && html`<button type="button" class="btn block browse" onClick=${browse}><span class="browse-text">Bara titta lite</span><span class="browse-caret" aria-hidden="true"><${Icon} name="back" size=${18} /></span></button>`}
    ${mode === 'login' ? html`
      <h2 class="auth-head">Skapa konto</h2>
      <div class="auth-start">
        <${ProviderButtons} />
        <button type="button" class="btn block" onClick=${() => switchTo('signup')}>Fortsätt med e-post</button>
      </div>
      <h2 class="auth-head">Logga in</h2>
      <form class="form card" onSubmit=${submit}>
        <label>E-post<input required type="email" autocomplete="email" value=${email} onInput=${(e) => setEmail(e.target.value)} /></label>
        <label>Lösenord<input required type="password" minlength="6" autocomplete="current-password" value=${password} onInput=${(e) => setPassword(e.target.value)} /></label>
        <button type="button" class="link small forgot" onClick=${() => switchTo('reset')}>Glömt lösenordet?</button>
        ${info && html`<p class="info">${info}</p>`}
        ${err && html`<p class="error">${err}</p>`}
        <button class="btn primary block" disabled=${busy}>${busy ? 'Vänta…' : 'Logga in'}</button>
      </form>`
    : signup && !langDone ? html`<h2 class="auth-head">Skapa konto</h2><div class="form card lang-step">
      <p><strong>Välj språk</strong></p>
      ${LANGS.map(([k, label]) => html`<button type="button" key=${k} translate="no" class=${'btn block' + (k === lang ? ' primary' : '')} onClick=${() => pickLang(k)}>${label}</button>`)}
    </div>` : html`${signup && html`<h2 class="auth-head">Skapa konto</h2>`}<form class="form card" onSubmit=${submit}>
      ${reset && html`<p><strong>Glömt lösenordet?</strong><br /><span class="muted">Skriv din e-postadress så skickar vi en länk där du kan välja ett nytt.</span></p>`}
      ${signup && html`<${ImagePicker} name=${name} onFile=${setFile} label="Välj profilbild" />
        <label>Namn<input required autocomplete="name" value=${name} onInput=${(e) => setName(e.target.value)} placeholder="För- och efternamn" /></label>`}
      <label>E-post<input required type="email" autocomplete="email" value=${email} onInput=${(e) => setEmail(e.target.value)} /></label>
      ${signup && html`<label>Lösenord<input required type="password" minlength="6" autocomplete="new-password" value=${password} onInput=${(e) => setPassword(e.target.value)} /></label>
        <${HomePlaceFields} value=${home} onChange=${setHome} groups=${places.data} legend="" only="country" />
        <${ShowPlaceCheck} checked=${showPlace} onChange=${setShowPlace} />
        <label class="check terms-check"><input type="checkbox" checked=${agree} onChange=${(e) => setAgree(e.target.checked)} />
          <span>Jag är minst 13 år och godkänner <a href="#" onClick=${(e) => { e.preventDefault(); e.currentTarget.closest('form').querySelector('.terms-text').toggleAttribute('open'); }}>villkoren</a>.</span></label>
        <label class="check terms-check"><input type="checkbox" name="wip" checked=${wip} onChange=${(e) => setWip(e.target.checked)} /><span>${WIP_TEXT}</span></label>
        <details class="terms-text"><summary>Villkoren</summary><${Terms} /></details>`}
      ${info && html`<p class="info">${info}</p>`}
      ${err && html`<p class="error">${err}</p>`}
      <button class="btn primary block" disabled=${busy}>${busy ? 'Vänta…' : signup ? 'Skapa konto' : 'Skicka länk'}</button>
    </form>`}
    ${reset
      ? html`<p class="center"><button class="link strong" onClick=${() => switchTo('login')}>Tillbaka till inloggningen</button></p>`
      : signup && html`<p class="center">Har du redan ett konto? <button class="link strong" onClick=${() => switchTo('login')}>Logga in</button></p>`}
    ${!isStandalone() && !/mac|dator/.test(installEnv().os) && html`<p class="center"><a class="link strong" href="#/app">Lägg till på hemskärmen</a></p>`}
    <p class="hint center"><a href="integritet.html">Integritet</a></p>
    ${api.mode === 'demo' && html`<p class="hint center">Demoläge: konton och inlägg sparas bara i den här webbläsaren.</p>`}
  </div>`;
}

// Sök: allt inom området som är valt uppe till vänster (samma som i resten av appen), uppdelat i flikar.
// Det man skriver begränsar alla flikar samtidigt; siffran på varje flik visar hur många träffar den har.
// Samma ordning som flikarna i flödet: Flöde, Forum, Kalender, Finansiering, Resurser, Marknad - plus grupper, folk och minnet.
const SEARCH_TABS = [['grupper', 'Grupper'], ['folk', 'Folk'], ['poster', 'Flöde'], ['forum', 'Diskussioner'], ['evenemang', 'Kalender'],
  ['finansiering', 'Finansiering'], ['lokaler', 'Commons'], ['marknad', 'Torget'], ['minne', 'Bibliotek']];
const OLD_TABS = { inlagg: 'poster', personer: 'folk' };

export function Search({ tab: initialTab, tags: initialTags }) {
  const s = useStore();
  const place = s.place || { level: 'world' };
  const [q, setQ] = useState('');
  const [dq, setDq] = useState('');
  const start = OLD_TABS[initialTab] || initialTab;
  // Taggar att filtrera på (en tagg under ett inlägg leder hit). Fler kan läggas till; inlägg måste ha alla.
  const [tags, setTags] = useState(() => (initialTags || '').split(',').map((t) => t.trim().replace(/^#/, '').toLowerCase()).filter(Boolean));
  const [tagText, setTagText] = useState('');
  const addTag = (raw) => { const t = raw.trim().replace(/^#+/, '').toLowerCase(); if (t && !tags.includes(t)) setTags([...tags, t]); setTagText(''); };
  const [tab, setTab] = useState(() => { try { return SEARCH_TABS.some(([k]) => k === start) ? start : sessionStorage.getItem('sok-flik') || 'grupper'; } catch { return 'grupper'; } });
  const choose = (k) => { setTab(k); try { sessionStorage.setItem('sok-flik', k); } catch { /* ok */ } };
  useEffect(() => { const t = setTimeout(() => setDq(q), 200); return () => clearTimeout(t); }, [q]);
  const groups = useAsync(() => api.listGroups(), []);
  const users = useAsync(() => api.listUsers(), []);
  const posts = useAsync(() => api.listPosts(), []);
  const events = useAsync(() => api.listEvents(), []);
  const forum = useAsync(() => api.searchForum(dq), [dq]);

  const needle = dq.trim().toLowerCase();
  const has = (...xs) => !needle || xs.some((x) => String(x || '').toLowerCase().includes(needle));
  const postText = (p) => [p.title, plainText(p.caption), p.author?.name, p.group?.name, ...(p.categories || []), ...(p.slides || []).map((x) => x.text),
    p.event_title, p.event_address, p.event_city, ...(p.space_functions || [])];
  const tagMatch = (p) => tags.every((t) => (p.categories || []).some((c) => c.toLowerCase() === t));
  const postMatch = (p) => has(...postText(p)) && tagMatch(p);
  const allTags = [...new Set([...(posts.data || []).flatMap((p) => p.categories || []), ...(groups.data || []).flatMap((g) => g.tags || []), ...(users.data || []).flatMap((u) => u.tags || [])].map((c) => c.toLowerCase()))].sort((a, b) => a.localeCompare(b, 'sv'));
  const hasTags = (x) => tags.every((t) => (x.tags || []).some((c) => c.toLowerCase() === t));

  const localGroups = (groups.data || []).filter((g) => inPlace(g, place));
  // Folk i ett område: de som visar sin plats och håller till där. Besökare ser inte platserna - för dem räknas grupperna där.
  const memberIds = new Set(localGroups.flatMap((g) => g.member_ids || []));
  const people = (users.data || []).filter((u) => (place.level === 'world' || (s.me.visitor ? memberIds.has(u.id) : livesIn(u, place))) && has(u.name, ...(u.tags || [])) && hasTags(u));
  const localPosts = (posts.data || []).filter((p) => postVisibleAt(p, place) && postMatch(p));
  const lists = {
    grupper: localGroups.filter((g) => has(g.name, g.description, g.city, g.region, g.address) && hasTags(g)),
    folk: people,
    poster: localPosts.filter((p) => postType(p) === 'vanlig' && !p.is_event),
    forum: forum.data?.threads || [],
    marknad: localPosts.filter((p) => postType(p) === 'marknad'),
    finansiering: localPosts.filter((p) => postType(p) === 'finansiering'),
    lokaler: localPosts.filter((p) => postType(p) === 'lokal'),
    evenemang: (events.data || []).filter((p) => postVisibleAt(p, place) && postMatch(p)),
    minne: localPosts.filter((p) => p.memory_themes?.length > 0),
  };
  const loading = { grupper: groups, folk: users, evenemang: events, forum }[tab] || posts;
  const items = lists[tab];
  const where = placeLabel(place);
  const what = { grupper: 'grupper', folk: 'personer', poster: 'poster', forum: 'trådar', marknad: 'marknadsinlägg', finansiering: 'finansiering', lokaler: 'resurser', evenemang: 'kommande events', minne: 'sparat i biblioteket' }[tab];
  const filterWords = [needle && `”${dq.trim()}”`, ...tags.map((t) => '#' + t)].filter(Boolean).join(' och ');
  const empty = html`<p class="empty">${filterWords ? `Inga ${what} i ${where} som matchar ${filterWords}.` : `Inga ${what} i ${where} än.`}
    ${canZoomOut(place) && html`<br /><span class="small">Tryck på <b>‹</b> uppe till vänster för att söka i ${placeLabel(zoomOut(place))}.</span>`}</p>`;

  return html`<div class="page search-page">
    <header class="topbar brand"><${PlaceSwitcher} groups=${groups.data || []} /><div class="topbar-side right"><${TopIcons} /><${AppMenu} /></div></header>
    <p class="search-hint">Välj område uppe till vänster och skriv för att hitta det du letar efter där.</p>
    <div class="searchbar"><input type="search" value=${q} onInput=${(e) => setQ(e.target.value)} placeholder=${`Sök i ${where}`} aria-label=${`Sök i ${where}`} /></div>
    <div class="tag-filter">
      ${tags.map((t) => html`<span class="chip on" key=${t}>#${t}<button type="button" aria-label=${`Ta bort #${t}`} onClick=${() => setTags(tags.filter((x) => x !== t))}>×</button></span>`)}
      <input list="sok-taggar" value=${tagText} placeholder=${tags.length ? '+ fler taggar' : '+ filtrera på tagg'} aria-label="Lägg till en tagg att filtrera på"
        onInput=${(e) => { const v = e.target.value; if (/[ ,]$/.test(v)) addTag(v.slice(0, -1)); else if (allTags.includes(v.toLowerCase().replace(/^#/, ''))) addTag(v); else setTagText(v); }}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(e.target.value); } if (e.key === 'Backspace' && !e.target.value && tags.length) setTags(tags.slice(0, -1)); }} />
      <datalist id="sok-taggar">${allTags.filter((t) => !tags.includes(t)).map((t) => html`<option value=${t} />`)}</datalist>
    </div>
    <div class="filterbar search-tabs" role="tablist">${SEARCH_TABS.map(([k, label]) => html`<button role="tab" aria-selected=${tab === k} class=${tab === k ? 'on' : ''} onClick=${() => choose(k)}>
      <span class="tab-label">${label}</span>${(k === 'folk' ? users.data && groups.data : k === 'grupper' ? groups.data : k === 'evenemang' ? events.data : k === 'forum' ? forum.data : posts.data) ? html` <span class="tab-n">${lists[k].length}</span>` : ''}</button>`)}</div>
    ${loading.error ? html`<${ErrorBox} error=${loading.error} />` : (loading.loading && !loading.data) || (tab === 'folk' && !groups.data) ? html`<${Loading} />`
      : tab === 'grupper' ? html`<div class="list">
          <a class="row" href="#/ny-grupp"><span class="avatar plus">+</span><span class="row-main"><strong>Skapa ny grupp</strong></span></a>
          ${items.map((g) => html`<${GroupRow} key=${g.id} group=${g} onChange=${groups.reload} />`)}</div>${!items.length && empty}`
      : tab === 'folk' ? (items.length ? html`<div class="list">${items.map((u) => html`<${UserRow} key=${u.id} user=${u} />`)}</div>` : empty)
      : tab === 'forum' ? (items.length ? html`<${ForumResults} data=${forum.data} />` : empty)
      : tab === 'evenemang' ? html`<${EventsList} place=${place} match=${postMatch} subscribe=${false} empty=${empty} />`
      : items.length ? html`<${PostGrid} posts=${items} showAuthor />` : empty}
  </div>`;
}

// Gruppernas ikoner i en rad som går att scrolla åt höger; fler laddas in när man närmar sig slutet.
function GroupIcons({ groups, canAdd }) {
  const [shown, setShown] = useState(24);
  const more = (e) => {
    const el = e.currentTarget;
    if (shown < groups.length && el.scrollLeft + el.clientWidth > el.scrollWidth - 120) setShown((n) => n + 24);
  };
  return html`<div class="group-icons" onScroll=${more} aria-label="Grupper">
    ${canAdd && (groups.length ? html`<a class="group-add" href="#/valkommen" title="Gå med i eller skapa en grupp" aria-label="Gå med i eller skapa en grupp">+</a>`
      : html`<a class="gi gi-add" href="#/valkommen" title="Gå med i eller skapa en grupp" aria-label="Gå med i eller skapa en grupp"><span class="group-add">+</span></a>`)}
    ${groups.slice(0, shown).map((g) => html`<a class="gi" href=${'#/grupp/' + g.id} key=${g.id}
      title=${g.name + (g.member_verified ? ' - verifierad medlem' : '') + (g.role === 'admin' && !g.locked ? ' - admin' : '')}>
      <span class=${'group-ring small' + (g.verified_at ? ' verified' : '') + (g.actor ? ' actor' : '') + (editorialRing(g) ? ' editorial' : '')}><${Avatar} src=${g.avatar_url} name=${g.name} size=${40} /></span>
      ${g.member_verified && html`<span class="gi-badge"><${VerifiedBadge} title=${`Verifierad i ${g.name}`} /></span>`}
      ${g.role === 'admin' && !g.locked && html`<span class="gi-admin">admin</span>`}</a>`)}
  </div>`;
}

export function Profile({ id, showFollows = false }) {
  const s = useStore();
  const [follows, setFollows] = useState(!!showFollows && id === s.me.id);
  const isMe = id === s.me.id;
  // Namn och bild visas direkt om man redan sett personen någonstans; texten, grupperna och inläggen hämtas under tiden.
  const u = useAsync(() => api.getUser(id), [id], { key: 'user:' + id, seed: isMe ? { id, name: s.me.name, avatar_url: s.me.avatar_url } : glanced('user:' + id) });
  const posts = useAsync(() => api.listPosts({ authorId: id }), [id], { key: 'posts:user:' + id });
  useEffect(() => showNamedUrl(u.data?.handle, /^#\/profil\/[^/?]+$/), [u.data?.handle]);
  const [reporting, setReporting] = useState(false);
  const [inviting, setInviting] = useState(false);
  const wide = useWide();
  // Tillbakapil alltid när man kommit hit från en annan sida i appen (även till sin egen profil).
  const canBack = !isMe || (history.state?.idx ?? 0) > 0;
  if (u.loading && !u.data) return html`<div class="page"><${Header} title="" back=${canBack} /><${Loading} /></div>`;
  if (u.error) return html`<div class="page"><${Header} title="" back /><${ErrorBox} error=${u.error} /></div>`;
  const whole = !!u.data.groups;
  const user = whole ? u.data : { ...u.data, groups: [] };
  const editorAct = async (fn, msg) => { if (await attempt(fn, msg)) { await refreshMe(); u.reload(); } };
  const moreMenu = html`<${MoreMenu} items=${isMe || !whole ? [] : [
    !s.me.is_editor && ['Anmäl användaren', () => setReporting(true)],
    s.me.is_editor && (user.is_editor
      ? ['Ta bort ur Redaktionen', () => confirm(`Ta bort ${user.name} ur Redaktionen?`) && editorAct(() => api.setEditor(id, false), `${user.name} är inte längre med i Redaktionen`)]
      : user.editor_invited ? ['Inbjuden till Redaktionen - väntar på svar', null]
      : ['Lägg till i Redaktionen', () => setInviting(true)]),
    s.me.is_editor && ['Ta bort användaren', async () => { if (await editorDelete('user', id, `användaren ${user.name} och allt hen lagt upp`)) go('/'); }, 'danger'],
  ]} />`;
  const gear = isMe && html`<a class="iconbtn group-gear" href="#/redigera-profil" aria-label="Redigera profil" title="Redigera profil"><${Icon} name="gear" /></a>`;
  // Egen profil utan innehåll: samma sida som när den är fylld, med en knapp där innehållet skulle ha stått.
  // Ingen text om en själv än: bara lite luft där texten annars står.
  const bioAdd = !user.bio && html`<span class="bio-space" aria-hidden="true"></span>`;
  const homeLine = user.home && html`<span class="user-place muted" translate="no">${homeText(user.home)}</span>`;
  const showGroups = whole && (isMe || user.groups.length > 0);
  const emptyMine = isMe && posts.data && !posts.data.length && html`<div class="typed-grid">
      <div class="filterbar profile-tabs" role="tablist"><button role="tab" aria-selected="true" class="on"><span class="tab-label">Flöde</span> <span class="tab-n">0</span></button></div>
      <div class="grid"><a class="tile tile-add" href="#/ny"><span class="tile-add-plus">+</span><span>Lägg upp något</span></a></div>
    </div>`;
  const postList = emptyMine || posts.data ? emptyMine || html`<${TypedPostGrid} posts=${posts.data} skip=${wide ? ['evenemang'] : []}
    empty=${isMe ? 'Inga inlägg än - lägg upp det första.' : 'Inga inlägg än.'} />` : html`<${Loading} />`;

  // Datorn: samma upplägg som gruppernas webbsidor. Knapparna överst; bild, text, grupper och inlägg till vänster,
  // kalendern (evenemang personen lagt upp) till höger.
  if (wide) return html`<div class="page">
    <div class="gsite psite">
      <div class="gs-bar">
        ${!isMe && html`<${FollowButton} userId=${id} /><a class="pbtn" href=${'#/meddelanden/' + id}>Skicka meddelande</a>`}
        ${isMe && html`<a class="pbtn post-here" href="#/ny"><${Icon} name="add" size=${18} /> Lägg upp</a>
          <button type="button" class="pbtn" onClick=${() => setFollows(true)}>Följer ${s.follows.list.length}</button>`}
        <span class="gs-bar-end">${moreMenu}<span class="gs-top"><${TopIcons} /><${AppMenu} /></span></span>
      </div>
      <div class="gs-cols">
        <div class="gs-main">
          <div class="gs-head">
            ${gear}
            <div class="gs-av"><${Avatar} src=${user.avatar_url} name=${user.name} size=${140} /></div>
            <div class="gs-info profile-info"><strong>${user.name}</strong>${homeLine}
              ${user.bio && html`<${ClampText} text=${user.bio} lines=${12} className="bio" more="läs mer" tagTab="folk" />`}${bioAdd}
            </div>
          </div>
          ${showGroups && html`<section class="gs-projects"><div class="gs-label">Grupper</div><${GroupIcons} groups=${user.groups} canAdd=${isMe} /></section>`}
          <div class="gs-posts">${postList}</div>
        </div>
        <aside class="gs-side">
          <section class="gs-cal">
            <${EventsList} place=${{ level: 'world' }} subscribe=${false} match=${(p) => (p.author_id || p.author?.id) === id}
              empty=${html`<p class="gs-quiet">Inga kommande events.${isMe ? html` <a class="link" href="#/ny?flik=evenemang">Lägg upp ett</a>` : ''}</p>`} />
            <${PastEvents} posts=${posts.data || []} />
          </section>
          ${isMe && html`<div class="gs-push"><${PushSetting} /></div>`}
        </aside>
      </div>
    </div>
    ${follows && html`<${FollowsSheet} onClose=${() => setFollows(false)} />`}
    ${inviting && html`<${AddEditorConfirm} user=${user} onClose=${() => setInviting(false)} onDone=${() => { setInviting(false); u.reload(); }} />`}
    ${reporting && html`<${ReportForm} kind="user" id=${id} name=${user.name} onClose=${() => setReporting(false)} />`}
  </div>`;
  return html`<div class="page">
    <${Header} title=${user.name} back=${canBack} />
    <div class="gp-narrow">
    <div class="profile-head">
      <span class="profile-more">${moreMenu}${gear}</span>
      <${Avatar} src=${user.avatar_url} name=${user.name} size=${84} />
      <div class="stats">
        <div><b>${posts.data?.length ?? '-'}</b><span>inlägg</span></div>
        <div><b>${whole ? user.groups.length : '-'}</b><span>grupper</span></div>
        ${isMe && html`<button type="button" class="stat-btn" onClick=${() => setFollows(true)}><b>${s.follows.list.length}</b><span>följer</span></button>`}
      </div>
    </div>
    <div class="profile-info"><strong>${user.name}</strong>${homeLine}${user.bio && html`<${ClampText} text=${user.bio} lines=${2} className="bio" more="läs mer" tagTab="folk" />`}${bioAdd}
      </div>
    ${!isMe && html`<div class="profile-buttons">
      <${FollowButton} userId=${id} />
      <a class="pbtn" href=${'#/meddelanden/' + id}>Skicka meddelande</a>
    </div>`}
    ${isMe && whole && !user.groups.length && html`<div class="label pad-x label-caps groups-head">Grupper</div>`}
    ${showGroups && html`<${GroupIcons} groups=${user.groups} canAdd=${isMe} />`}
    ${follows && html`<${FollowsSheet} onClose=${() => setFollows(false)} />`}
    ${isMe && html`<${PushSetting} />`}
    <div class="grid-sep"></div>
    ${postList}
    </div>
    ${inviting && html`<${AddEditorConfirm} user=${user} onClose=${() => setInviting(false)} onDone=${() => { setInviting(false); u.reload(); }} />`}
    ${reporting && html`<${ReportForm} kind="user" id=${id} name=${user.name} onClose=${() => setReporting(false)} />`}
  </div>`;
}

// Visas när man kommer från länken i "återställ lösenord"-mejlet.
export function NewPassword() {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      await api.setNewPassword(pw);
      setState({ recovering: false });
      toast('Lösenordet är ändrat');
      go('/');
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  return html`<div class="auth">
    <span class="net-logo auth-net" aria-hidden="true"></span>
    <h1 class="logo big login-logo"><svg class="wordmark" viewBox="0 0 96 22" width="96" height="22" role="img" aria-label="Nätet"><text x="0" y="19" textLength="96" lengthAdjust="spacing">nätet</text></svg><small class="logo-sub">Småskaliga omkonfigurationer av samhället</small></h1>
    <form class="form card" onSubmit=${submit}>
      <p><strong>Välj ett nytt lösenord</strong></p>
      <label>Nytt lösenord<input required type="password" minlength="6" autocomplete="new-password" value=${pw} onInput=${(e) => setPw(e.target.value)} autofocus /></label>
      ${err && html`<p class="error">${err}</p>`}
      <button class="btn primary block" disabled=${busy}>${busy ? 'Sparar…' : 'Spara lösenordet'}</button>
    </form>
  </div>`;
}

// Notiser + siffra på appikonen, även när appen är stängd (push). På iPhone fungerar det bara i appen sparad på hemskärmen.
// Notiser. På profilsidan visas bara en vänlig fråga om de inte är påslagna (och den går att avböja);
// i Redigera profil finns inställningen alltid, så att man kan slå på eller stänga av.
const PUSH_DISMISSED = 'push-fraga-avbojd';
export function PushSetting({ settings = false }) {
  const [dismissed, setDismissed] = useState(() => { try { return !!localStorage.getItem(PUSH_DISMISSED); } catch { return false; } });
  const supported = pushSupported();
  const ios = /iphone|ipad/i.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const [state, setState2] = useState('laddar');
  useEffect(() => {
    if (!supported) return setState2('nej');
    navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => setState2(s && Notification.permission === 'granted' ? 'på' : Notification.permission === 'denied' ? 'nekad' : 'av'));
  }, []);
  const dismiss = () => { try { localStorage.setItem(PUSH_DISMISSED, '1'); } catch { /* ok */ } setDismissed(true); };
  if (!supported) {
    if (settings && !(ios && !standalone)) return html`<div class="setting-row"><span class="muted">${api.mode === 'demo' ? 'Notiser fungerar inte i demoläget.' : 'Notiser fungerar inte i den här webbläsaren.'}</span></div>`;
    if (!(ios && !standalone) || (!settings && dismissed)) return null;
    return html`<div class=${settings ? 'setting-row' : 'prompt-card'}><span>På iPhone fungerar notiser bara i appen sparad på hemskärmen - i Safari frågar telefonen aldrig.
      ${settings && html`<ol class="howto"><li><a href="#/app">Lägg till på hemskärmen</a>.</li><li>Öppna appen från ikonen på hemskärmen.</li>
        <li>Gå hit igen (kugghjulet på din profil → Notiser) och tryck <b>Slå på</b> - då frågar telefonen om lov.</li></ol>`}</span>
      ${!settings && html`<div class="prompt-actions"><a class="btn small primary" href="#/app">Lägg till på hemskärmen</a><button class="btn small" onClick=${dismiss}>Inte nu</button></div>`}</div>`;
  }
  async function on() {
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return setState2(perm === 'denied' ? 'nekad' : 'av');
      await subscribePush();
      setState2('på'); toast('Notiser är på'); refreshBadges();
    } catch (e) { toast('Det gick inte att slå på notiser: ' + e.message); }
  }
  async function off() {
    await unsubscribePush();
    setState2('av'); toast('Notiser är avstängda');
  }
  if (state === 'laddar') return null;
  if (!settings) {
    if (state !== 'av' || dismissed) return null;
    return html`<div class="prompt-card">
      <p>Vill du få notiser om nya meddelanden, svar, taggningar, gillanden, ansökningar och annat som rör dig, och en siffra på appikonen?</p>
      <div class="prompt-actions"><button class="btn small primary" onClick=${on}>Slå på</button><button class="btn small" onClick=${dismiss}>Inte nu</button></div>
    </div>`;
  }
  return html`<div class="setting-row">
    ${state === 'på' ? html`<span><b>Notiser är på.</b> Du får besked om nya meddelanden, svar, taggningar, gillanden, ansökningar och annat som rör dig, och en siffra på appikonen.</span><button class="btn small" onClick=${off}>Stäng av</button>`
      : state === 'nekad' ? html`<span><b>Notiser är blockerade för appen.</b> Du har tidigare tackat nej, så appen får inte fråga igen - du slår på dem själv:
          <ol class="howto">${blockedSteps().map((t) => html`<li>${t}</li>`)}</ol>
          <button class="btn small" onClick=${() => location.reload()}>Jag har slagit på dem - kolla igen</button></span>`
      : html`<span><b>Notiser är av.</b> Tryck <b>Slå på</b> så frågar ${ios ? 'telefonen' : 'webbläsaren'} om lov - svara <b>Tillåt</b>. Då får du besked om nya meddelanden, svar, taggningar, gillanden, ansökningar och annat som rör dig, och en siffra på appikonen.</span><button class="btn small primary" onClick=${on}>Slå på</button>`}
  </div>`;
}

// Var man slår på notiser igen efter att ha tackat nej - olika för varje telefon och webbläsare.
function blockedSteps(ua = navigator.userAgent) {
  const B = (t) => html`<b>${t}</b>`;
  const bar = html`${B('adressfältet')} - fältet högst upp i webbläsaren där webbadressen (natet.org) står`;
  const mac = /Macintosh/i.test(ua), win = /Windows/i.test(ua);
  const system = mac ? html`Får du ändå inga notiser: öppna ${B('Systeminställningar → Notiser')}, välj din webbläsare och slå på ${B('Tillåt notiser')}.`
    : win ? html`Får du ändå inga notiser: öppna ${B('Inställningar → System → Meddelanden')} och slå på dem för din webbläsare.` : null;
  if (/iphone|ipad/i.test(ua) || (mac && navigator.maxTouchPoints > 1)) return [
    html`Öppna appen ${B('Inställningar')} på telefonen (den grå med kugghjulet).`, html`Tryck på ${B('Notiser')} och leta upp ${B('Nätet')} i listan.`,
    html`Slå på ${B('Tillåt notiser')} (och gärna ${B('Symboler')} för siffran på ikonen).`, 'Gå tillbaka hit och tryck på knappen nedan.'];
  if (/android/i.test(ua)) return [
    html`Håll fingret på appikonen ${B('Nätet')} och tryck på ${B('ⓘ')} (Appinformation) - eller öppna sidan i Chrome och tryck på ${B('⋮')} → ${B('ⓘ')}.`,
    html`Välj ${B('Aviseringar')} eller ${B('Behörigheter → Aviseringar')}.`, html`Slå på ${B('Tillåt')}.`, 'Gå tillbaka hit och tryck på knappen nedan.'];
  if (/Safari/i.test(ua) && !/Chrome|Chromium|Edg|Firefox/i.test(ua)) return [
    html`Välj ${B('Safari → Inställningar…')} i menyraden högst upp på skärmen och klicka på fliken ${B('Webbplatser')}.`,
    html`Välj ${B('Notiser')} i listan till vänster och ändra ${B('natet.org')} till ${B('Tillåt')}.`, system, 'Tryck på knappen nedan.'].filter(Boolean);
  return [
    html`Klicka på den lilla symbolen längst till vänster i ${bar}. Det är ett ${B('lås')} eller två små ${B('reglage')}.`,
    html`Leta upp ${B('Aviseringar')} (eller ${B('Notiser')}) i rutan som öppnas och ändra till ${B('Tillåt')}.`, system, 'Tryck på knappen nedan.'].filter(Boolean);
}

// Redigera profil (kugghjulet på ens profil): profilen, och under den appens inställningar - kalender och notiser.
export function EditProfile({ section }) {
  const s = useStore();
  useEffect(() => { if (section) setTimeout(() => document.getElementById(section)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 300); }, [section]);
  const [name, setName] = useState(s.me.name);
  const [bio, setBio] = useState(s.me.bio || '');
  const [file, setFile] = useState(null);
  const [home, setHome] = useState(() => (s.me.home ? { ...emptyHome(), ...s.me.home } : emptyHome()));
  const [showPlace, setShowPlace] = useState(!!s.me.show_place);
  const groups = useAsync(() => api.listGroups(), []);
  async function save(e) {
    e.preventDefault();
    const changed = home.country && JSON.stringify(home) !== JSON.stringify(s.me.home ? { ...emptyHome(), ...s.me.home } : emptyHome());
    if (changed && checkHome(home)) return toast(checkHome(home));
    if (showPlace && !home.country) return toast(checkHome(home));
    if (await attempt(() => api.updateProfile({ name, bio, avatarFile: file, home: changed ? home : undefined, showPlace: showPlace !== !!s.me.show_place ? showPlace : undefined }), 'Profilen sparades')) {
      await refreshMe(); go('/profil/' + s.me.id);
    }
  }
  return html`<div class="page">
    <${Header} title="Redigera profil" back />
    <form class="form pad" onSubmit=${save}>
      <${ImagePicker} current=${s.me.avatar_url} name=${s.me.name} onFile=${setFile} label="Byt profilbild" />
      <label>Namn<input required value=${name} onInput=${(e) => setName(e.target.value)} /></label>
      <label>Om dig <small class="muted">(valfritt - syns på din profil)</small><${MentionField} rows="3" maxlength="600" value=${bio} onChange=${setBio} /></label>
      <div id="plats"><${HomePlaceFields} value=${home} onChange=${setHome} groups=${groups.data} /></div>
      <${ShowPlaceCheck} checked=${showPlace} onChange=${setShowPlace} />
      <button class="btn primary block">Spara</button>
    </form>
    ${!s.me.visitor && html`<h2 class="settings-title" id="kalender">Kalender</h2>
    <div class="pad-x settings-block"><${CalendarSetting} /></div>
    <h2 class="settings-title" id="notiser">Notiser</h2>
    <div class="pad-x settings-block"><${PushSetting} settings /></div>
    <h2 class="settings-title" id="radera">Radera kontot</h2>
    <div class="pad-x settings-block"><${DeleteAccount} /></div>`}
  </div>`;
}
