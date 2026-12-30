// Delade komponenter: ikoner, avatarer, inläggskort, kommentarer m.m.
import { EDITORIAL_RING } from './config.js';
import { html, useState, useEffect, useRef } from './lib.js';
import { api } from './api/index.js';

import { state, go, goBack, toast, refreshBadges, refreshMe, attempt, useAsync, useStore, refreshFollows, glance, forget } from './store.js';
import { eventTitle, previewText, hasBlocks, eventParts, isMovingUrl, FOLLOWING_ID, fmtKr, fmtDate, timeAgo, PAYOUT_BANK_LIMIT, SPACE_COSTS, postType, fmtEventTime, calendarSubscribed, MEMORY_THEMES, stanceBadge, stanceOf, fmtQty, fmtPrice, plainText } from './util.js';
import { newComments, markPost, postSeen } from './seen.js';
import { useBands } from './bands.js';
import { Editor } from './editor.js';
import { linkify, RichText } from './richtext.js';
import { needAccount, setVisitor } from './visitor.js';
import { pushSupported, unsubscribePush, setIconBadge } from './push.js';
import { locale, lang, LANGS, setLang } from './i18n.js';
export { linkify, RichText };

const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V21h-6v-6H9v6H3z"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.6-3.3 3-5 6-5s5.400 1.700 6 5"/><path d="M15.500 5.200a3.200 3.200 0 0 1 0 5.600M17.500 14.400c1.900.700 3.100 2.200 3.500 4.600"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  poll: '<path d="M5 20V11M12 20V5M19 20v-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.5-1-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.7 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.1-.5-2.6-1.5M12 6.5V8M12 16v1.5"/>',
  // "adjustments" från Tabler Icons (tabler.io, MIT - se THIRD-PARTY-NOTICES.md).
  adjustments: '<path d="M4 10a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M6 4v4"/><path d="M6 12v8"/><path d="M10 16a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M12 4v10"/><path d="M12 18v2"/><path d="M16 7a2 2 0 1 0 4 0a2 2 0 0 0 -4 0"/><path d="M18 4v1"/><path d="M18 9v11"/>',
  // "link" från Tabler Icons (tabler.io, MIT - se THIRD-PARTY-NOTICES.md).
  link: '<path d="M9 15l6 -6"/><path d="M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464"/><path d="M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"/>',
  // Nätverk: tre noder som hänger ihop.
  network: '<path d="M8 18a2 2 0 1 0 -4 0a2 2 0 0 0 4 0"/><path d="M20 6a2 2 0 1 0 -4 0a2 2 0 0 0 4 0"/><path d="M8 6a2 2 0 1 0 -4 0a2 2 0 0 0 4 0"/><path d="M20 18a2 2 0 1 0 -4 0a2 2 0 0 0 4 0"/><path d="M14 12a2 2 0 1 0 -4 0a2 2 0 0 0 4 0"/><path d="M7.5 7.5l3 3"/><path d="M7.5 16.5l3 -3"/><path d="M13.5 13.5l3 3"/><path d="M16.5 7.5l-3 3"/>',   // Tabler topology-star (MIT)
  mapPin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  pin: '<path d="M9 3h6l-1 6 4 4H6l4-4z"/><path d="M12 13v8"/>',
  plus: '<rect x="3" y="3" width="18" height="18" rx="5"/><path d="M12 8v8M8 12h8"/>',
  iosShare: '<path d="M9 9H7a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V10a1 1 0 0 0-1-1h-2"/><path d="M12 2.5v12M8.5 6 12 2.5 15.5 6"/>',
  share: '<path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7"/><path d="M12 3v12M7 8l5-5 5 5"/>',
  heartFill: '<path fill="currentColor" d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
  verified: '<path fill="currentColor" stroke="none" d="M12 2l2.4 1.8 3-.2.9 2.9 2.5 1.7-.9 2.8.9 2.8-2.5 1.7-.9 2.9-3-.2L12 22l-2.4-1.8-3 .2-.9-2.9L3.2 15.8l.9-2.8-.9-2.8 2.5-1.7.9-2.9 3 .2z"/><path d="m8.5 12.2 2.4 2.4 4.6-4.8" stroke="#fff" stroke-width="2"/>',
  volumeOff: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 5 6M21 9l-5 6"/>',
  volumeOn: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/>',
  heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z"/>',
  invader: '<path d="M5 4h2v2h-2zM17 4h2v2h-2zM7 6h2v2h-2zM15 6h2v2h-2zM5 8h2v2h-2zM7 8h2v2h-2zM9 8h2v2h-2zM11 8h2v2h-2zM13 8h2v2h-2zM15 8h2v2h-2zM17 8h2v2h-2zM3 10h2v2h-2zM5 10h2v2h-2zM9 10h2v2h-2zM11 10h2v2h-2zM13 10h2v2h-2zM17 10h2v2h-2zM19 10h2v2h-2zM1 12h2v2h-2zM3 12h2v2h-2zM5 12h2v2h-2zM7 12h2v2h-2zM9 12h2v2h-2zM11 12h2v2h-2zM13 12h2v2h-2zM15 12h2v2h-2zM17 12h2v2h-2zM19 12h2v2h-2zM21 12h2v2h-2zM1 14h2v2h-2zM5 14h2v2h-2zM7 14h2v2h-2zM9 14h2v2h-2zM11 14h2v2h-2zM13 14h2v2h-2zM15 14h2v2h-2zM17 14h2v2h-2zM21 14h2v2h-2zM1 16h2v2h-2zM5 16h2v2h-2zM17 16h2v2h-2zM21 16h2v2h-2zM7 18h2v2h-2zM9 18h2v2h-2zM13 18h2v2h-2zM15 18h2v2h-2z" fill="currentColor" stroke="none"/>',
  chat: '<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 20.5l1.4-5A8.5 8.5 0 1 1 21 11.5z"/>',
  check: '<rect x="3.5" y="3.5" width="17" height="17" rx="3.5"/><path d="m8 12.2 2.8 2.8L16.5 9"/>',
  dots: '<g stroke="none" fill="currentColor"><circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/></g>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  text: '<path d="M5 6h14M5 12h14M5 18h9"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 17-5-5-9 8"/>',
  calendarAdd: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4M12 12.5v6M9 15.5h6"/>',
  calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  // Bibliotek: ikonen "library" från Lucide (lucide.dev, ISC-licens - se THIRD-PARTY-NOTICES.md) - samma stil som de andra ikonerna.
  memory: '<path d="m16 6 4 14"/><path d="M12 6v14"/><path d="M8 8v12"/><path d="M4 4v16"/>',
  mapMarker: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',   // Lucide map-pin (ISC)
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
  bellOff: '<path d="M6 8a6 6 0 0 1 9.3-5M18 8c0 7 3 9 3 9H9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0M3 3l18 18M6 8c0 7-3 9-3 9h3"/>',
  bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8.9c0 1.7-2.4 2.3-2.4 3.8"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
  expand: '<path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/>',
  up: '<path d="M12 5 5 13h4.5v6h5v-6H19z"/>',
  down: '<path d="M12 19l7-8h-4.5V5h-5v6H5z"/>',
  // Fil och gem: enkla linjeikoner i samma stil som de andra.
  // Öppet öga: "bara synligt för …" (enkel linjeikon som de andra).
  eye: '<path d="M2.5 12C4 8.5 7.6 5.5 12 5.5s8 3 9.5 6.5c-1.5 3.5-5.1 6.5-9.5 6.5S4 15.5 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  file: '<path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8z"/><path d="M14 3v5h5"/>',
  clip: '<path d="M20.5 11.5 12 20a5 5 0 0 1-7-7l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7L9.7 17.7a1.7 1.7 0 0 1-2.4-2.4L15 7.6"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  layers: '<rect x="8" y="3" width="13" height="13" rx="2"/><path d="M16 21H5a2 2 0 0 1-2-2V8"/>',
};
export const Icon = ({ name, size = 24 }) => html`<svg class="icon" width=${size} height=${size} viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
  dangerouslySetInnerHTML=${{ __html: ICONS[name] }}></svg>`;

function hue(s = '') { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; }
export function Avatar({ src, name = '', size = 32 }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const style = `width:${size}px;height:${size}px;font-size:${Math.round(size * 0.38)}px;${src ? '' : `background:hsl(${hue(name)} 38% 52%)`}`;
  return html`<span class="avatar" style=${style}>${src ? html`<img src=${src} alt="" loading="lazy" decoding="async" />` : initials}</span>`;
}

export const Count = ({ n }) => (n > 0 ? html`<span class="count">${n > 99 ? '99+' : n}</span>` : null);

// UX-test: klockan och meddelanden finns i toppraden överallt (men inte på sina egna sidor).
export function TopIcons() {
  const s = useStore();
  const page = location.hash.split('?')[0].split('/')[1] || '';
  return html`${page !== 'notiser' && html`<a class="iconbtn" href="#/notiser" aria-label="Notiser" title="Notiser"><${Icon} name="bell" /><${Count} n=${(s.badges?.notifications || 0) + (s.badges?.todos || 0)} /></a>`}
    ${page !== 'meddelanden' && html`<a class="iconbtn" href="#/meddelanden" aria-label="Meddelanden" title="Meddelanden"><${Icon} name="chat" /><${Count} n=${s.badges?.messages || 0} /></a>`}`;
}

// Sidans egen adress (natet.org/namn) - på bred skärm i sidokolumnen på grupper, aktörer och personer, att dela.
// Första bilden i ett inlägg som miniatyr. En video har ingen miniatyrbild - då visas videons första bild med en play-ikon.
export function SlideThumb({ slide }) {
  if (slide.media_type === 'video' && !slide.thumb_url) return html`<video class="thumb-video" src=${slide.image_url + '#t=0.1'} muted playsinline preload="metadata" aria-hidden="true"></video>
    <span class="tile-play" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 14 14"><path d="M4 2.5v9l7.5-4.5z" fill="currentColor"/></svg></span>`;
  return html`<${ThumbImg} src=${slide.thumb_url || slide.image_url} placeholder=${slide.placeholder} />`;
}
function ThumbImg({ src, placeholder }) {
  const b = useBands(src, placeholder);
  return html`<img src=${b ? b.src : src} alt="" loading="lazy" decoding="async" />`;
}
// Bild-URL för små miniatyrer (inte för videor utan miniatyrbild).
export const slideImage = (sl) => (sl && !(sl.media_type === 'video' && !sl.thumb_url) ? sl.thumb_url || sl.image_url : null);

export function PageAddress({ handle }) {
  if (!handle) return null;
  const url = 'https://natet.org/' + handle;
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('Länken är kopierad'); } catch { prompt('Kopiera länken:', url); } };
  return html`<div class="page-address"><a href=${url} translate="no">natet.org/<b>${handle}</b></a>
    <button type="button" class="link" onClick=${copy}>Kopiera länk</button></div>`;
}

export function Header({ title, back = false, right = null }) {
  const onBack = () => goBack('/');
  return html`<header class="topbar">
    <div class="topbar-side">${back && html`<button class="iconbtn" aria-label="Tillbaka" onClick=${onBack}><${Icon} name="back" /></button>`}</div>
    <h1 class="topbar-title">${title}</h1>
    <div class="topbar-side right">
      <${TopIcons} />${right}<${AppMenu} /></div>
  </header>`;
}

export const Loading = () => html`<p class="empty">Laddar…</p>`;
export const ErrorBox = ({ error }) => html`<p class="empty error">${error?.message || 'Något gick fel.'}</p>`;

let openModals = 0;
export function Modal({ title, onClose, children }) {   // utan onClose: en fråga som måste besvaras (inget kryss)
  const closable = !!onClose;
  onClose ||= () => {};
  useEffect(() => {
    const k = (e) => e.key === 'Escape' && onClose();
    addEventListener('keydown', k);
    openModals++; document.body.classList.add('locked');
    return () => { removeEventListener('keydown', k); openModals = Math.max(0, openModals - 1); if (!openModals) document.body.classList.remove('locked'); };
  }, []);
  return html`<div class="modal-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="modal" role="dialog" aria-modal="true" aria-label=${title}>
      <div class="modal-head"><strong>${title}</strong>
        ${closable && html`<button class="iconbtn" onClick=${onClose} aria-label="Stäng"><${Icon} name="x" /></button>`}</div>
      <div class="modal-body">${children}</div>
    </div></div>`;
}

export function Sheet({ onClose, children }) {
  return html`<div class="modal-bg sheet-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="sheet" role="menu">${children}<button type="button" class="sheet-item muted" onClick=${onClose}>Avbryt</button></div></div>`;
}

// Bildkarusell där varje bild har sin egen text.
// En bild i ett inlägg: den suddiga förhandsbilden syns direkt, sedan tonar den riktiga bilden in.
// Webbläsaren väljer själv liten (640 px) eller stor (1280 px) efter skärmen. De första bilderna i flödet hämtas först.
function PostImg({ s, priority = false }) {
  const [loaded, setLoaded] = useState(false);
  const ref = useRef();
  const moving = isMovingUrl(s.image_url);   // rörliga bilder visas alltid i original, annars står de still
  const b = useBands(moving ? null : s.image_url, s.placeholder);   // vita eller svarta fält i bilden blir svarta (ljust läge) eller vita (mörkt läge)
  useEffect(() => { if (ref.current?.complete && ref.current.naturalWidth) setLoaded(true); }, [s.image_url]);
  return html`<div class=${'img-wrap' + (loaded ? ' loaded' : '')} style=${b ? `background:${b.color}` : s.placeholder ? `background-image:url(${s.placeholder})` : ''}>
    <img ref=${ref} src=${b ? b.src : s.image_url} srcset=${s.thumb_url && !b && !moving ? `${s.thumb_url} 640w, ${s.image_url} 1280w` : undefined}
      sizes=${s.thumb_url ? '(min-width: 640px) 600px, 100vw' : undefined} alt=${s.text || ''}
      loading=${priority ? 'eager' : 'lazy'} fetchpriority=${priority ? 'high' : 'auto'} decoding="async" onLoad=${() => setLoaded(true)} />
  </div>`;
}

// I flödet leder bilden, rubriken och texten till inläggets sida. Länkar och knappar inuti gör sitt eget.
export const opener = (href) => (e) => {
  if (e.defaultPrevented || e.target.closest('a, button, input') || String(getSelection() || '')) return;
  location.hash = href;
};
function Carousel({ slides, badge = null, only = null, leftBadge = null, priority = false, href = null }) {
  const [i, setI] = useState(0);
  const ref = useRef();
  if (!slides.length) return null;
  const onScroll = () => { const el = ref.current; setI(Math.round(el.scrollLeft / el.clientWidth)); };
  const to = (j) => ref.current.scrollTo({ left: j * ref.current.clientWidth, behavior: 'smooth' });
  return html`<div class="carousel">
    <div class="frame">
      <div class=${'track' + (href ? ' opens' : '')} ref=${ref} onScroll=${onScroll} role=${href ? 'link' : undefined} tabindex=${href ? 0 : undefined} aria-label=${href ? 'Gå till inlägget' : undefined}
        onClick=${href ? opener(href) : undefined} onKeyDown=${href ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) location.hash = href; } : undefined}>
        ${slides.map((s, j) => html`<div class="slide">${s.media_type === 'video'
          ? html`<${AutoVideo} src=${s.image_url} poster=${s.thumb_url} active=${j === i} label=${s.text || ''} tapSound=${!href} />`
          : html`<${PostImg} s=${s} priority=${priority && j === 0} />`}</div>`)}
      </div>
      ${leftBadge && html`<span class="img-badge time-left">${leftBadge}</span>`}
      <${Corner} only=${only} badge=${badge}>${slides.length > 1 && html`<span class="counter">${i + 1}/${slides.length}</span>`}<//>
      ${slides.length > 1 && html`${i > 0 && html`<button class="nav prev" aria-label="Föregående bild" onClick=${() => to(i - 1)}>‹</button>`}
        ${i < slides.length - 1 && html`<button class="nav next" aria-label="Nästa bild" onClick=${() => to(i + 1)}>›</button>`}
        <div class="dots">${slides.map((_, j) => html`<span class=${j === i ? 'on' : ''}></span>`)}</div>`}
    </div>
    ${slides[i]?.text && html`<p class="slide-text">${linkify(slides[i].text)}</p>`}
  </div>`;
}

// Video i ett inlägg: börjar spela när den syns på skärmen och pausar när man scrollar förbi.
// Ljudet är alltid avstängt från början. Slår man på (eller av) det med knappen gäller valet alla videor tills man stänger appen.
let playing = null;   // bara en video spelar åt gången
let soundOn = false;
const soundListeners = new Set();
function AutoVideo({ src, poster, active = true, label, tapSound = true }) {   // tapSound: tryck på videon slår på ljudet (i flödet öppnar trycket inlägget)
  const ref = useRef();
  const [muted, setMuted] = useState(!soundOn);
  useEffect(() => { const l = (on) => setMuted(!on); soundListeners.add(l); return () => soundListeners.delete(l); }, []);
  useEffect(() => { if (ref.current) ref.current.muted = muted; }, [muted]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const io = new IntersectionObserver(([e]) => {
      // Webbläsaren kan vägra spela med ljud innan man rört sidan - då spelar videon tyst i stället.
      if (e.isIntersecting && e.intersectionRatio >= 0.6 && active) {
        if (playing && playing !== v) playing.pause();
        playing = v;
        v.play().catch(() => { v.muted = true; setMuted(true); v.play().catch(() => {}); });
      } else { v.pause(); if (playing === v) playing = null; }
    }, { threshold: [0, 0.6, 1] });
    io.observe(v);
    return () => io.disconnect();
  }, [active]);
  const toggle = (e) => {
    e.stopPropagation();
    soundOn = muted;
    soundListeners.forEach((l) => l(soundOn));
    if (soundOn) ref.current?.play().catch(() => {});
  };
  return html`<div class="video-wrap">
    <video ref=${ref} src=${src} poster=${poster || undefined} muted playsinline loop preload="none" aria-label=${label || 'Video'} onClick=${tapSound ? toggle : undefined}></video>
    <button class="video-sound" aria-label=${muted ? 'Slå på ljudet' : 'Stäng av ljudet'} onClick=${toggle}><${Icon} name=${muted ? 'volumeOff' : 'volumeOn'} size=${18} /></button>
  </div>`;
}

function FinanceBox({ post, onApply }) {
  const f = post.finance;
  const mine = post.author_id === state.me.id || !!post.anon_mine;
  const pct = (n) => `${Math.min(100, (n / f.total) * 100)}%`;
  const status = f.closed ? 'Stängd' : f.expired ? 'Tiden har gått ut' : f.remaining <= 0 ? 'Allt är fördelat' : f.expires_at ? `Öppen t.o.m. ${fmtDate(f.expires_at)}` : 'Öppen';
  return html`<div class="fin">
    <div class="fin-top"><strong>${fmtKr(f.total)}</strong>
      <span>${f.mode === 'single' ? 'till en mottagare' : 'att söka i delbelopp'}</span></div>
    <div class="bar" role="img" aria-label=${`${fmtKr(f.paid)} utbetalt, ${fmtKr(f.granted)} beviljat av ${fmtKr(f.total)}`}>
      <span class="paid" style=${{ width: pct(f.paid) }}></span><span class="granted" style=${{ width: pct(f.granted) }}></span></div>
    <div class="fin-meta">
      <span><i class="dot paid"></i>${fmtKr(f.paid)} utbetalt</span>
      ${f.granted > 0 && html`<span><i class="dot granted"></i>${fmtKr(f.granted)} beviljat</span>`}
      <span><b>${fmtKr(f.remaining)}</b> kvar</span>
    </div>
    <div class="fin-foot"><span class="muted">${status}${f.pending ? ` · ${f.pending} ${f.pending === 1 ? 'ansökan väntar' : 'ansökningar väntar'}` : ''}</span>
      ${f.open && !mine && html`<button class="btn primary small" onClick=${onApply}>Ansök</button>`}</div>
  </div>`;
}

// Adress med förslag från en riktig adresslista (OpenStreetMap via Photon) medan man skriver.
// Valt förslag ger även postnummer, stad, region, land och kartposition.
export function AddressPicker({ value, onPick, placeholder = 'Börja skriva en adress…' }) {
  const [q, setQ] = useState(value?.address || '');
  const [hits, setHits] = useState([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || q.trim().length < 3) { setHits([]); return; }
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`https://photon.komoot.io/api/?limit=6&lang=default&lat=59.3&lon=15&q=${encodeURIComponent(q.trim())}`).then((r) => r.json());
        setHits((r.features || []).map((f) => {
          const p = f.properties;
          const street = [p.street || (p.type !== 'city' && p.name), p.housenumber].filter(Boolean).join(' ');
          const city = p.city || p.town || p.village || (p.type === 'city' ? p.name : null) || p.county || null;
          const label = [street || p.name, p.district && p.district !== city ? p.district : null, [p.postcode, city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
          return { label, address: label, postcode: p.postcode || null, city, region: p.state || null, country: p.country || null,
            lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
        }).filter((h, i, all) => all.findIndex((x) => x.label === h.label) === i));
      } catch { setHits([]); }
    }, 350);
    return () => clearTimeout(t);
  }, [q, open]);
  const choose = (h) => { setQ(h.address); setOpen(false); setHits([]); onPick(h); };
  return html`<div class="typeahead">
    <input value=${q} placeholder=${placeholder} autocomplete="off"
      onInput=${(e) => { setQ(e.target.value); setOpen(true); onPick({ address: e.target.value, lat: null, lng: null, postcode: null }); }}
      onKeyDown=${(e) => { if (e.key === 'Enter' && hits[0]) { e.preventDefault(); choose(hits[0]); } }} />
    ${open && hits.length > 0 && html`<div class="ta-list" role="listbox">${hits.map((h) => html`<button type="button" role="option" class="ta-item" onClick=${() => choose(h)}>
      <${Icon} name="mapPin" size=${16} /><span>${h.label}</span></button>`)}</div>`}
  </div>`;
}

// Välj grupp genom att börja skriva namnet. Vald grupp visas som en rad med "Byt".
// Välj grupp: ens egna grupper visas direkt; skriver man söks även andra grupper (others), märkta "inte med".
export function GroupPicker({ groups, others = [], value, onChange, placeholder = 'Skriv gruppens namn…', memberHint = true, allowLocked = false }) {
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState(!value);
  const [focus, setFocus] = useState(false);
  const mine = new Set(groups.map((g) => g.id));
  // Låsta grupper (t.ex. Redaktionen) går inte att posta i, men går att bli vän och koppla ihop sig med.
  const all = [...groups, ...others.filter((g) => !mine.has(g.id) && (allowLocked || !g.locked))];
  const sel = all.find((g) => g.id === value);
  if (sel && !editing) return html`<div class="picked">
    <${Avatar} src=${sel.avatar_url} name=${sel.name} size=${28} /><strong>${sel.name}</strong>
    <button type="button" class="link" onClick=${() => setEditing(true)}>Byt</button></div>`;
  const n = q.trim().toLowerCase();
  const hits = n ? all.filter((g) => g.name.toLowerCase().includes(n)).sort((a, b) => mine.has(b.id) - mine.has(a.id)).slice(0, 8)
    : focus || !sel ? groups.slice(0, 12) : [];
  const choose = (g) => { onChange(g.id); setQ(''); setEditing(false); setFocus(false); };
  return html`<div class="typeahead">
    <input value=${q} onInput=${(e) => setQ(e.target.value)} placeholder=${placeholder} aria-label="Välj grupp" autofocus=${!!sel}
      onFocus=${() => setFocus(true)} onBlur=${() => setTimeout(() => setFocus(false), 180)}
      onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (hits[0]) choose(hits[0]); } if (e.key === 'Escape' && sel) setEditing(false); }} />
    ${hits.length > 0 && html`<div class="ta-list" role="listbox">
      ${!n && html`<div class="ta-head">Dina grupper - skriv för att hitta andra</div>`}
      ${hits.map((g) => html`<button type="button" role="option" class="ta-item" key=${g.id} onPointerDown=${(e) => e.preventDefault()} onClick=${() => choose(g)}>
      <${Avatar} src=${g.avatar_url} name=${g.name} size=${24} /><span>${g.name}</span>${memberHint && !mine.has(g.id) && html`<small class="muted">inte med</small>`}</button>`)}</div>`}
    ${n && !hits.length && html`<small class="muted">Ingen grupp heter så.</small>`}
  </div>`;
}

// Välj flera grupper (t.ex. vilka som ser ett inlägg): valda visas som etiketter, egna grupper föreslås, andra går att söka.
export function GroupsPicker({ groups, others = [], value, onChange, memberHint = true }) {
  const [q, setQ] = useState('');
  const [focus, setFocus] = useState(false);
  const mine = new Set(groups.map((g) => g.id));
  const all = [...groups, ...others.filter((g) => !mine.has(g.id))];
  const byId = new Map(all.map((g) => [g.id, g]));
  const n = q.trim().toLowerCase();
  const pool = all.filter((g) => !value.includes(g.id));
  const hits = n ? pool.filter((g) => g.name.toLowerCase().includes(n)).sort((a, b) => mine.has(b.id) - mine.has(a.id)).slice(0, 8)
    : focus ? [...pool].sort((a, b) => mine.has(b.id) - mine.has(a.id) || a.name.localeCompare(b.name, 'sv')) : [];
  const add = (g) => { onChange([...value, g.id]); setQ(''); };
  return html`<div class="groups-picker">
    ${value.length > 0 && html`<div class="chips">${value.map((id) => html`<span class="chip" key=${id}>${byId.get(id)?.name || 'Grupp'}
      <button type="button" aria-label="Ta bort" onClick=${() => onChange(value.filter((x) => x !== id))}>×</button></span>`)}</div>`}
    <div class="typeahead">
      <input value=${q} onInput=${(e) => setQ(e.target.value)} placeholder="Lägg till en grupp…" aria-label="Lägg till grupp som ser inlägget"
        onFocus=${() => setFocus(true)} onBlur=${() => setTimeout(() => setFocus(false), 180)}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); if (hits[0]) add(hits[0]); } }} />
      ${hits.length > 0 && html`<div class="ta-list" role="listbox">${hits.map((g) => html`<button type="button" role="option" class="ta-item" key=${g.id}
        onPointerDown=${(e) => e.preventDefault()} onClick=${() => add(g)}>
        <${Avatar} src=${g.avatar_url} name=${g.name} size=${24} /><span>${g.name}</span>${memberHint && !mine.has(g.id) && html`<small class="muted">inte med</small>`}</button>`)}</div>`}
    </div>
  </div>`;
}

function ApplyForm({ post, onClose, onDone }) {
  const f = post.finance;
  const single = f.mode === 'single';
  const groups = state.myGroups;
  const [groupId, setGroupId] = useState(groups.length === 1 ? groups[0].id : null);
  const [amount, setAmount] = useState(single ? String(f.total) : '');
  const [body, setBody] = useState('');
  const [payout, setPayout] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const amt = Number(String(amount).replace(/\s/g, '').replace(',', '.')) || 0;
  const bank = amt > PAYOUT_BANK_LIMIT;
  async function submit(e) {
    e.preventDefault(); setErr('');
    if (!groupId) return setErr('Välj vilken grupp du söker för.');
    if (!single && (amt <= 0 || amt > f.remaining)) return setErr(`Ange ett belopp mellan 1 och ${fmtKr(f.remaining)}.`);
    setBusy(true);
    try {
      await api.applyForFunding(post.id, { groupId, body, amount: amt, payout: `${bank ? 'Bankkonto' : 'Swish'}: ${payout.trim()}` });
      toast('Ansökan skickad');
      onDone();
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  }
  if (!groups.length) return html`<${Modal} title="Ansök om pengar" onClose=${onClose}>
    <div class="nudge"><strong>Ansökningar görs för en grupp.</strong>
      <p>Du är inte med i någon grupp än. Gå med i den grupp du söker för, eller skapa den.</p>
      <div class="btnrow"><a class="btn small" href="#/sok?flik=grupper" onClick=${onClose}>Hitta grupper</a>
        <a class="btn small primary" href="#/ny-grupp" onClick=${onClose}>Skapa grupp</a></div></div><//>`;
  return html`<${Modal} title="Ansök om pengar" onClose=${onClose}>
    <form class="form" onSubmit=${submit}>
      <div class="field"><div class="label small">Vilken grupp söker du för?</div>
        <${GroupPicker} groups=${groups} value=${groupId} onChange=${setGroupId} />
        <small>Ansökan visas som gruppens, med ditt namn bredvid.</small></div>
      ${single
        ? html`<p>Den här finansieringen går till en mottagare. Ni söker hela beloppet: <strong>${fmtKr(f.total)}</strong>.</p>`
        : html`<label>Belopp (kr)<input inputmode="numeric" required value=${amount} onInput=${(e) => setAmount(e.target.value)} placeholder="t.ex. 2500" />
            <small>Max ${fmtKr(f.remaining)}</small></label>`}
      <label>Motivering<textarea required rows="4" value=${body} onInput=${(e) => setBody(e.target.value)}
        placeholder="Vad ska pengarna användas till? Motiveringen blir en kommentar på inlägget som alla kan se."></textarea></label>
      <label>${bank ? 'Bankkonto (clearingnummer och kontonummer)' : 'Swishnummer'}
        <input required value=${payout} onInput=${(e) => setPayout(e.target.value)} placeholder=${bank ? '8327-9, 123 456 789-0' : '070-123 45 67'} />
        <small>Syns bara för dig och den som delar ut pengarna. Belopp över ${fmtKr(PAYOUT_BANK_LIMIT)} betalas till bankkonto.</small></label>
      ${err && html`<p class="error">${err}</p>`}
      <button class="btn primary block" disabled=${busy}>${busy ? 'Skickar…' : 'Skicka ansökan'}</button>
    </form><//>`;
}

// Anmäl ett inlägg, en grupp, en användare eller feedback till Redaktionen.
export function ReportForm({ kind, id, name, onClose }) {
  const [reason, setReason] = useState('');
  const what = { post: 'inlägget', group: 'gruppen', user: 'användaren', feedback: 'inlägget' }[kind];
  async function submit(e) {
    e.preventDefault();
    if (await attempt(() => api.report(kind, id, name, reason), 'Tack! Redaktionen tittar på det.')) onClose();
  }
  return html`<${Modal} title=${'Anmäl ' + what} onClose=${onClose}>
    <form class="form" onSubmit=${submit}>
      <p class="muted">Anmälan går till Redaktionen, som tittar på den så snart de kan. Den du anmäler får inte veta vem som anmälde.</p>
      <label>Vad är problemet?
        <textarea required rows="4" value=${reason} onInput=${(e) => setReason(e.target.value)} placeholder="T.ex. spam, kränkande, olagligt, falsk grupp…"></textarea></label>
      <button class="btn primary block">Skicka anmälan</button>
      <small class="muted">Är någon i fara eller är det ett brott - kontakta polisen (112 eller 114 14).</small>
    </form><//>`;
}

// Redaktionen tar bort något (loggas och kan inte ångras).
export async function editorDelete(kind, id, label) {
  if (!confirm(`Ta bort ${label} som Redaktionen? Det går inte att ångra, men det syns i Redaktionens historik.`)) return false;
  return attempt(() => api.editorDelete(kind, id), 'Borttaget');
}

function RequestForm({ post, kind, onClose }) {
  const [msg, setMsg] = useState('');
  const label = kind === 'edit' ? 'Be om ändring' : 'Be om borttagning';
  async function submit(e) {
    e.preventDefault();
    const text = `${label} av ditt inlägg #/post/${post.id}\n\n${msg.trim()}`;
    if (await attempt(() => api.sendMessage(post.author_id, text), `Skickat till ${post.author.name}`)) onClose();
  }
  return html`<${Modal} title=${label} onClose=${onClose}>
    <form class="form" onSubmit=${submit}>
      <p class="muted">Ett meddelande skickas till ${post.author.name}, som bestämmer över inlägget.</p>
      <label>${kind === 'edit' ? 'Vad borde ändras?' : 'Varför borde det tas bort?'}
        <textarea required rows="4" value=${msg} onInput=${(e) => setMsg(e.target.value)}></textarea></label>
      <button class="btn primary block">Skicka</button>
    </form><//>`;
}

// Redaktionen väljer vilka kategorier i Biblioteket ett inlägg ligger i (flera går bra).
function ThemesEditor({ post, onClose, onDone }) {
  const list = useAsync(() => api.listMemoryThemes(), []);
  const [sel, setSel] = useState(() => post.memory_themes || []);
  const [name, setName] = useState('');
  const all = [...new Set([...(list.data || MEMORY_THEMES.map((t) => t.name)), ...sel])];
  const toggle = (t) => setSel((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  function add(e) {
    e.preventDefault();
    const t = name.trim().replace(/^./, (m) => m.toUpperCase());
    if (t && !sel.includes(t)) setSel([...sel, t]);
    setName('');
  }
  async function save() { if (await attempt(() => api.setPostThemes(post.id, sel), 'Kategorierna är sparade')) onDone(); }
  return html`<${Modal} title="Kategorier i Biblioteket" onClose=${onClose}>
    <p class="muted small theme-hint">Redaktionens val gäller före det som valdes när inlägget lades till.</p>
    <div class="theme-pick">${all.map((t) => html`<button class=${'chip' + (sel.includes(t) ? ' on' : '')} aria-pressed=${sel.includes(t)} onClick=${() => toggle(t)}>${t}</button>`)}</div>
    <form class="theme-new" onSubmit=${add}>
      <input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="40" placeholder="Ny kategori…" aria-label="Ny kategori" />
      <button class="btn small" disabled=${!name.trim()}>Lägg till</button>
    </form>
    <button class="btn primary block theme-save" onClick=${save}>Spara</button>
  <//>`;
}

// ··· på inlägget
function PostMenu({ post, onChange }) {
  const [open, setOpen] = useState(false);
  const [req, setReq] = useState(null);
  const [reporting, setReporting] = useState(false);
  const [moving, setMoving] = useState(false);
  const mine = post.author_id === state.me.id || !!post.anon_mine;
  const editor = state.me.is_editor;
  const admin = post.group_id && state.adminOf.has(post.group_id);
  async function del() {
    const unpaid = post.finance?.granted > 0;
    if (!confirm(unpaid
      ? `Det finns beviljade ansökningar på ${fmtKr(post.finance.granted)} som inte är markerade som utbetalda. Om du tar bort inlägget försvinner de och deras betalningsuppgifter. Ta bort ändå?`
      : 'Ta bort inlägget? Det går inte att ångra.')) return;
    if (await attempt(() => api.deletePost(post.id), 'Inlägget togs bort')) {
      if (location.hash.startsWith('#/post/')) go('/'); else onChange?.();
    }
  }
  const items = [];
  if (mine) {
    items.push(['Redigera', () => go(`/post/${post.id}/redigera`)]);
    if (post.finance) items.push([post.fin_closed ? 'Öppna finansieringen igen' : 'Stäng finansieringen',
      async () => { if (await attempt(() => api.setFinanceClosed(post.id, !post.fin_closed))) onChange?.(); }]);
    items.push(['Ta bort', del, 'danger']);
  } else {
    // Anonyma inlägg har ingen att skicka ett meddelande till - där finns bara Anmäl.
    if (!post.anonymous) items.push(['Be om ändring', () => setReq('edit')]);
    // Den som själv kan ta bort (gruppadmin, Redaktionen) får inte "be om borttagning" eller anmäla till sig själv.
    if (!editor && !admin && !post.anonymous) items.push(['Be om borttagning', () => setReq('remove')]);
    if (!editor) items.push(['Anmäl till Redaktionen', () => setReporting(true)]);
    if (admin) items.push(['Ta bort (som gruppadmin)', del, 'danger']);
    else if (editor) items.push(['Ta bort (Redaktionen)', async () => {
      if (await editorDelete('post', post.id, 'inlägget')) { if (location.hash.startsWith('#/post/')) go('/'); else onChange?.(); }
    }, 'danger']);
  }
  if (state.me.is_editor && post.memory_themes?.length) items.push(['Kategori i Biblioteket (Redaktionen)', () => setMoving(true)]);
  if (!location.hash.startsWith('#/post/')) items.push(['Gå till inlägget', () => go('/post/' + post.id)]);
  return html`<span>
    <button class="iconbtn" aria-label="Fler val" onClick=${() => setOpen(true)}><${Icon} name="dots" /></button>
    ${open && html`<${Sheet} onClose=${() => setOpen(false)}>
      ${items.map(([label, fn, cls]) => html`<button class=${'sheet-item ' + (cls || '')} onClick=${() => { setOpen(false); fn(); }}>${label}</button>`)}
    <//>`}
    ${req && html`<${RequestForm} post=${post} kind=${req} onClose=${() => setReq(null)} />`}
    ${moving && html`<${ThemesEditor} post=${post} onClose=${() => setMoving(false)} onDone=${() => { setMoving(false); onChange?.(); }} />`}
    ${reporting && html`<${ReportForm} kind="post" id=${post.id} name=${plainText(post.caption || 'Inlägg').slice(0, 60)} onClose=${() => setReporting(false)} />`}
  </span>`;
}

// ··· uppe till höger på grupp- och profilsidor: anmäl, ta bort och liknande. items: [etikett, funktion, klass]
export function MoreMenu({ items }) {
  const [open, setOpen] = useState(false);
  const list = items.filter(Boolean);
  if (!list.length) return null;
  return html`<span>
    <button class="iconbtn" aria-label="Fler val" title="Fler val" onClick=${() => setOpen(true)}><${Icon} name="dots" /></button>
    ${open && html`<${Sheet} onClose=${() => setOpen(false)}>
      ${list.map(([label, fn, cls]) => html`<button class=${'sheet-item ' + (cls || '')} disabled=${!fn} onClick=${() => { setOpen(false); fn?.(); }}>${label}</button>`)}
    <//>`}
  </span>`;
}

// Events i flödet: bara när, var och hur många som kommer. Att anmäla sig och lägga till i kalendern gör man på inläggets sida.
function EventSummary({ post: p }) {
  const past = new Date(p.event_end || p.event_start) < new Date();
  const where = p.event_address || p.event_city;
  const people = p.event_rsvp && [p.rsvp_going > 0 && `${p.rsvp_going} kommer`, p.rsvp_interested > 0 && `${p.rsvp_interested} ${p.rsvp_interested === 1 ? 'intresserad' : 'intresserade'}`].filter(Boolean);
  return html`<div class=${'event-sum' + (past ? ' past' : '')}>
    <div class="es-when"><${Icon} name="calendar" size=${16} /><strong>${fmtEventTime(p)}</strong>${past && html`<span class="muted"> · har varit</span>`}</div>
    ${where && html`<div class="es-row"><${Icon} name="mapPin" size=${16} /><span class="es-place">${where}</span></div>`}
    ${people?.length > 0 && html`<div class="es-row es-people"><${Icon} name="users" size=${16} /><span>${people.map((x, i) => html`${i > 0 && ' · '}<span>${x}</span>`)}</span>
      ${p.rsvp_mine && !past && html`<b>✓ <span>${p.rsvp_mine === 'going' ? 'Kommer' : 'Intresserad'}</span></b>`}</div>`}
  </div>`;
}

// Events: när, var, anmälan och "lägg till i min kalender".
function EventBox({ post: p }) {
  const [mine, setMine] = useState(p.rsvp_mine);
  const [counts, setCounts] = useState({ interested: p.rsvp_interested || 0, going: p.rsvp_going || 0 });
  useEffect(() => { setMine(p.rsvp_mine); setCounts({ interested: p.rsvp_interested || 0, going: p.rsvp_going || 0 }); }, [p.rsvp_mine, p.rsvp_interested, p.rsvp_going]);
  const past = new Date(p.event_end || p.event_start) < new Date();
  const url = `${location.origin}/#/post/${p.id}`;
  async function rsvp(status) {
    const next = mine === status ? null : status;
    const c = { ...counts };
    if (mine) c[mine]--; if (next) c[next]++;
    const before = { mine, counts };
    setMine(next); setCounts(c);
    if (await attempt(() => api.setRsvp(p.id, next)) === false) { setMine(before.mine); setCounts(before.counts); }
  }
  // Kalendern: evenemanget markeras som intressant (om man inte redan svarat) och kommer då med i ens
  // kalenderprenumeration. Har man ingen prenumeration än tas man till inställningen.
  async function addToCalendar() {
    if (!mine) {
      if (p.event_rsvp) await rsvp('interested');
      else if (await attempt(() => api.setRsvp(p.id, 'interested')) === false) return;
      else setMine('interested');
    }
    downloadIcs(p);
  }
  const where = [p.event_address, p.event_address?.includes(p.event_city || '§') ? null : p.event_city].filter(Boolean).join(', ');
  return html`<div class=${'event' + (past ? ' past' : '')}>
    <div class="event-when"><${Icon} name="calendar" size=${18} /><strong>${fmtEventTime(p)}</strong>${past && html`<span class="muted small"> · har varit</span>`}</div>
    ${where && html`<div class="event-where"><${Icon} name="mapPin" size=${15} /> ${where}</div>`}
    ${p.event_rsvp && !past && html`<div class="event-rsvp">
      <button class=${'btn small' + (mine === 'interested' ? ' primary' : '')} onClick=${() => rsvp('interested')}>Intresserad · ${counts.interested}</button>
      <button class=${'btn small' + (mine === 'going' ? ' primary' : '')} onClick=${() => rsvp('going')}>Kommer · ${counts.going}</button>
    </div>`}
    ${!past && html`<div class="event-cal"><button class="btn small cal-add-btn" onClick=${addToCalendar}><${Icon} name="calendarAdd" size=${16} /> Lägg till i min kalender</button></div>`}
  </div>`;
}

// Biblioteksknappen: grön när inlägget ligger i Biblioteket. Ligger det inte där lägger man till det och väljer kategori.
// Ligger det där visas kategorin; den som lade till det kan ta bort det, och Redaktionen kan också ändra kategori.
function MemoryButton({ post, onChange }) {
  const s = state.me;
  const [themes, setThemes] = useState(post.memory_themes || []);
  useEffect(() => setThemes(post.memory_themes || []), [post.memory_themes]);
  const [picking, setPicking] = useState(false);
  const [info, setInfo] = useState(false);
  const [editing, setEditing] = useState(false);
  const inLib = themes.length > 0;
  const canRemove = s?.is_editor || post.memory_added_by === s?.id;
  async function add(list) {
    setPicking(false);
    setThemes(list);   // visa direkt
    if (!(await attempt(() => api.addToLibrary(post.id, list), `Tillagt i Biblioteket under ${list.join(', ')}`))) setThemes([]);
    onChange?.();
  }
  async function remove() {
    setInfo(false);
    if (await attempt(() => api.removeFromLibrary(post.id), 'Borttaget ur Biblioteket')) { setThemes([]); onChange?.(); }
  }
  return html`<span class="memory-wrap">
    <button class=${'action memory' + (inLib ? ' on' : '')} onClick=${() => (inLib ? setInfo(true) : setPicking(true))} aria-pressed=${inLib}
      aria-label=${inLib ? `I Biblioteket under ${themes.join(', ')}` : 'Lägg till i Biblioteket'} title=${inLib ? `I Biblioteket: ${themes.join(', ')}` : 'Lägg till i Biblioteket'}>
      <${Icon} name="memory" size=${22} /></button>
    ${picking && html`<${ThemePicker} onPick=${add} onClose=${() => setPicking(false)} />`}
    ${info && html`<${Sheet} onClose=${() => setInfo(false)}>
      <p class="sheet-title">I Biblioteket under ${themes.join(', ')}</p>
      ${themes.map((t) => html`<a class="sheet-item" key=${t} href=${'#/minne/' + encodeURIComponent(t)} onClick=${() => setInfo(false)}>Visa ${t}</a>`)}
      ${s?.is_editor && html`<button class="sheet-item" onClick=${() => { setInfo(false); setEditing(true); }}>Ändra kategori (Redaktionen)</button>`}
      ${canRemove && html`<button class="sheet-item danger" onClick=${remove}>Ta bort ur Biblioteket</button>`}
    <//>`}
    ${editing && html`<${ThemesEditor} post=${{ ...post, memory_themes: themes }} onClose=${() => setEditing(false)} onDone=${() => { setEditing(false); onChange?.(); }} />`}
  </span>`;
}

// Välj en eller flera kategorier när man sparar i Minne (eller skapa en ny).
function ThemePicker({ onPick, onClose, title = 'Lägg till i Biblioteket', hint = 'Vilken kategori passar inlägget i? Du är först - sedan ligger det där för alla.' }) {
  const list = useAsync(() => api.listMemoryThemes(), []);
  const [sel, setSel] = useState([]);
  const [name, setName] = useState('');
  const all = [...new Set([...(list.data || MEMORY_THEMES.map((t) => t.name)), ...sel])];
  const toggle = (t) => setSel((x) => (x.includes(t) ? x.filter((y) => y !== t) : [...x, t]));
  function add(e) {
    e.preventDefault();
    const t = name.trim().replace(/^./, (m) => m.toUpperCase());
    const exists = all.find((x) => x.toLowerCase() === t.toLowerCase());
    if (t) setSel((x) => [...new Set([...x, exists || t])]);
    setName('');
  }
  return html`<${Modal} title=${title} onClose=${onClose}>
    <p class="muted small theme-hint">${hint}</p>
    <div class="theme-pick">${all.map((t) => html`<button class=${'chip' + (sel.includes(t) ? ' on' : '')} aria-pressed=${sel.includes(t)} onClick=${() => toggle(t)}>${t}</button>`)}</div>
    <form class="theme-new" onSubmit=${add}>
      <input value=${name} onInput=${(e) => setName(e.target.value)} maxlength="40" placeholder="Eller skapa en ny kategori…" aria-label="Ny kategori" />
      <button class="btn small" disabled=${!name.trim()}>Lägg till</button>
    </form>
    <button class="btn primary block theme-save" disabled=${!sel.length} onClick=${() => onPick(sel)}>${sel.length ? `Spara i ${sel.length === 1 ? sel[0] : `${sel.length} kategorier`}` : 'Välj minst en kategori'}</button>
  <//>`;
}

// Vem som skrivit inlägget. Personen är avsändaren - gruppen visas som en liten bild på personens bild och
// "om Gruppnamn" under namnet: inlägget hör till gruppen, men personen talar inte för den.
// Har en admin valt att publicera som gruppen är det tvärtom: gruppen är avsändaren och "via Namn" står under.
// Inlägg som bara vissa grupper ser får en liten markering.
// Vilka grupper ett inlägg är begränsat till (tomt = alla ser det).
export const onlyNames = (p) => (p.visible_to?.length ? [p.visible_to.includes(FOLLOWING_ID) ? (p.author_id === state.me?.id ? 'de du följer' : `de ${(p.author?.name || '').split(' ')[0]} följer`) : null,
  p.group_id && p.visible_to.includes(p.group_id) ? p.group?.name : null, ...(p.visible_names || [])].filter(Boolean) : null);
// Märkningen på allt som bara vissa grupper ser (inlägg, trådar, samtal): ett öga och gruppernas namn.
export const OnlyFor = ({ names = [], short = false, cls = 'only-for' }) => html`<span class=${cls} title=${`Bara verifierade medlemmar i ${names.join(', ') || 'gruppen'} ser det här`}>
  <${Icon} name="eye" size=${13} /><span>Syns bara för ${short || !names.length ? 'gruppen' : names.join(', ')}</span></span>`;
// Märkena uppe till höger på bilden (eller textkortet): "Syns bara för …" överst, sedan typ (Evenemang, Säljes …).
// "Syns bara för …" sitter kant i kant i hörnet; övriga märken (Evenemang, 1/3) under det.
export const Corner = ({ only, badge, children = null }) => html`${only && html`<${OnlyFor} names=${only} cls="only-badge" />`}
  ${(badge || children) && html`<div class=${'corner' + (only ? ' below-only' : '')}>${badge && html`<span class="img-badge">${badge}</span>`}${children}</div>`}`;
// Verifierad medlem i inläggets grupp: en liten bock bredvid namnet (gruppens admins verifierar).
export const VerifiedBadge = ({ title = 'Verifierad medlem', size = 14 }) => html`<span class="verified-badge" title=${title} aria-label=${title}><${Icon} name="verified" size=${size} /></span>`;
// Verifierad grupp: Redaktionen har kollat att den sköts av någon som har rätt att tala för den.
// Då får den samma bock som personer, och bara då kan admins publicera som gruppen. (Redaktionens egen grupp räknas alltid.)
// Samma ring som Redaktionen: Redaktionen själv (låst) och gruppen Nätet.
export const editorialRing = (g) => !!g && (!!g.locked || EDITORIAL_RING.includes(g.id));
export const speaksFor = (g) => !!g && (!!g.speaks_verified_at || !!g.locked);
export const GroupBadge = ({ group, size }) => speaksFor(group) ? html`<${VerifiedBadge} size=${size} title=${'Verifierad - sköts av någon som har rätt att tala för ' + group.name} />` : null;
// Bocken på gruppens bild, i hörnet som på personers bilder.
export const GroupAvatarBadge = ({ group, size }) => speaksFor(group) ? html`<span class="gi-badge"><${GroupBadge} group=${group} size=${size} /></span>` : null;
// Anonymt: en grå figur i stället för en bild, och inga länkar (det finns ingen profil).
export const AnonAvatar = ({ size = 32 }) => html`<span class="avatar anon-avatar" style=${`width:${size}px;height:${size}px`} aria-hidden="true">
  <svg viewBox="0 0 24 24" width=${Math.round(size * 0.62)} height=${Math.round(size * 0.62)}><circle cx="12" cy="8.5" r="4" fill="currentColor"/><path d="M4 21c0-4.4 3.6-7.5 8-7.5s8 3.1 8 7.5z" fill="currentColor"/></svg></span>`;
export function PostHead({ post: p, children }) {
  const g = p.group, a = p.author;
  const when = html`<span class="head-time" title=${new Date(p.created_at).toLocaleString(locale)}> · ${timeAgo(p.created_at)}</span>`;
  if (p.anonymous) return html`<div class="post-head">
    <span class="head-avatar"><${AnonAvatar} size=${36} /></span>
    <div class="who"><span class="who-line"><span class="strong">Anonym</span>${when}</span>${p.anon_mine && html`<span class="by">Du lade upp det här anonymt - bara du ser det</span>`}</div>
    ${children}</div>`;
  if (p.as_group && speaksFor(g)) return html`<div class="post-head">
    <a href=${'#/grupp/' + g.id}><${Avatar} src=${g.avatar_url} name=${g.name} size=${36} /></a>
    <div class="who"><span class="who-line"><a class="strong" href=${'#/grupp/' + g.id}>${g.name}</a><${GroupBadge} group=${g} />${when}</span><a class="by" href=${'#/profil/' + a.id}>via ${a.name}</a></div>
    ${children}</div>`;
  return html`<div class="post-head">
    <a class="head-avatar" href=${'#/profil/' + a.id}><${Avatar} src=${a.avatar_url} name=${a.name} size=${36} />
      ${g && html`<span class="head-group" title=${g.name}><${Avatar} src=${g.avatar_url} name=${g.name} size=${18} /></span>`}</a>
    <div class="who"><span class="who-line"><a class="strong" href=${'#/profil/' + a.id}>${a.name}</a>${p.author_verified && html`<${VerifiedBadge} title=${`Verifierad medlem i ${g?.name || 'gruppen'}`} />`}${when}</span>
      ${g && html`<a class="by" href=${'#/grupp/' + g.id}>om <b>${g.name}</b></a>`}</div>
    ${children}</div>`;
}

// Hjärta: gilla eller ta tillbaka. Visas direkt, sparas i bakgrunden.
// Vilka som gillat: en panel från botten (som på Instagram). Tryck på siffran bredvid hjärtat.
function LikersSheet({ kind, id, onClose }) {
  const list = useAsync(() => api.listLikers(kind, id), [kind, id]);
  return html`<div class="modal-bg sheet-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="sheet likers" role="dialog" aria-label="Gillat av">
      <div class="sheet-grip" aria-hidden="true"></div>
      <h3 class="sheet-title">Gillat av</h3>
      ${list.loading && !list.data ? html`<${Loading} />` : list.error ? html`<${ErrorBox} error=${list.error} />`
        : !list.data.length ? html`<p class="muted small pad-x">Ingen än.</p>`
        : html`<div class="likers-list">${list.data.map((u) => html`<a class="liker" key=${u.id} href=${'#/profil/' + u.id} onClick=${onClose}>
            <${Avatar} src=${u.avatar_url} name=${u.name} size=${40} /><strong>${u.name}</strong></a>`)}</div>`}
      <button class="sheet-item muted" onClick=${onClose}>Stäng</button>
    </div></div>`;
}

function LikeButton({ liked, count, onToggle, size = 22, label = 'inlägget', likers = null }) {
  const [st, setSt] = useState({ liked, count });
  const [showing, setShowing] = useState(false);
  useEffect(() => setSt({ liked, count }), [liked, count]);
  async function toggle() {
    const next = { liked: !st.liked, count: st.count + (st.liked ? -1 : 1) };
    setSt(next);
    try { await onToggle(next.liked); } catch (e) { setSt(st); toast(e.message); }
  }
  if (!likers) return html`<button class=${'action like' + (st.liked ? ' on' : '')} aria-pressed=${st.liked} aria-label=${st.liked ? `Sluta gilla ${label}` : `Gilla ${label}`} onClick=${toggle}>
    <${Icon} name=${st.liked ? 'heartFill' : 'heart'} size=${size} />${st.count > 0 && html`<span>${st.count}</span>`}</button>`;
  return html`<span class="like-wrap"><button class=${'action like' + (st.liked ? ' on' : '')} aria-pressed=${st.liked} aria-label=${st.liked ? `Sluta gilla ${label}` : `Gilla ${label}`} onClick=${toggle}>
    <${Icon} name=${st.liked ? 'heartFill' : 'heart'} size=${size} /></button>${st.count > 0 && html`<button class="like-count" aria-label=${`Visa vilka som gillat ${label}`} onClick=${() => setShowing(true)}>${st.count}</button>`}
    ${showing && html`<${LikersSheet} kind=${likers.kind} id=${likers.id} onClose=${() => setShowing(false)} />`}</span>`;
}

// Dela: telefonens egna delningsmeny när den finns, annars kopieras länken.
async function sharePost(p) {
  const url = `${location.origin}/#/post/${p.id}`;
  const title = plainText(p.caption || 'Inlägg').split('\n')[0].slice(0, 80);
  try {
    if (navigator.share) { await navigator.share({ title, text: title, url }); return; }
  } catch (e) { if (e?.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('Länken är kopierad'); } catch { prompt('Kopiera länken:', url); }
}

// Lång text: visas med de första raderna och "… se mer" (på inläggets egen sida visas allt).
// href: "se mer" går till inläggets sida i stället för att fälla ut texten (flödet). always: visa "se mer" även om texten får plats.
export function ClampText({ text, lines = 4, full = false, className = 'caption', more = '… se mer', tagTab = 'poster', href = null, always = false }) {
  const ref = useRef();
  const [open, setOpen] = useState(full);
  const [over, setOver] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const check = () => setOver(el.scrollHeight > el.clientHeight + 2);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, open]);
  return html`<div class=${className + (open ? '' : ' clamped')}>
    <div ref=${ref} class="clamp-body" style=${open ? '' : `--lines: ${lines}`}><${RichText} text=${text} tagTab=${tagTab} /></div>
    ${!open && href && (over || always) && html`<a class="see-more" href=${href}>${more}</a>`}
    ${!open && !href && over && html`<button type="button" class="see-more" onClick=${(e) => { e.stopPropagation(); setOpen(true); }}>${more}</button>`}
  </div>`;
}

// ---- Insamlingar (Pengar behövs): som en enkel Kickstarter ----
// Mina löften hämtas en gång och delas av alla kort; laddas om när man lovar, ändrar eller betalar.
let pledgesPromise = null;
const pledgeListeners = new Set();
function loadMyPledges(force = false) {
  if (!state.me) return Promise.resolve([]);
  if (force || !pledgesPromise) pledgesPromise = api.myPledges().catch((e) => { pledgesPromise = null; throw e; });
  return pledgesPromise;
}
export function pledgesChanged() { loadMyPledges(true).then(() => pledgeListeners.forEach((f) => f())); refreshBadges(); }
export function useMyPledges() {
  const [list, setList] = useState(null);
  useEffect(() => {
    let alive = true;
    const load = () => loadMyPledges().then((x) => alive && setList(x), () => {});
    load(); pledgeListeners.add(load);
    return () => { alive = false; pledgeListeners.delete(load); };
  }, []);
  return list;
}
const todayIso = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
const dayCount = (iso) => Math.round((new Date(iso + 'T12:00') - new Date(todayIso() + 'T12:00')) / 864e5);
export const swishNote = (caption) => { const t = plainText(caption || '').replace(/\s+/g, ' ').trim(); return t.length > 40 ? t.slice(0, 40).trim() + '…' : t; };
export const raiseState = (p) => p.pledge_state || (p.deadline && p.deadline < todayIso() ? (p.amount && p.pledged_total >= p.amount ? 'reached' : 'ended') : 'open');
const QUICK_KR = [50, 100, 200, 500];

function RaiseBox({ post: p, full = false, onChange }) {
  const me = state.me?.id;
  const mine = useMyPledges()?.find((x) => x.post_id === p.id);
  const [total, setTotal] = useState({ sum: Number(p.pledged_total) || 0, n: p.pledgers || 0 });
  useEffect(() => setTotal({ sum: Number(p.pledged_total) || 0, n: p.pledgers || 0 }), [p.pledged_total, p.pledgers]);
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState('');
  const [busy, setBusy] = useState(false);
  const [newDate, setNewDate] = useState('');
  const [showList, setShowList] = useState(false);
  const isAuthor = p.author_id === me;
  const goal = Number(p.amount) || 0;
  const pct = goal ? Math.round((total.sum / goal) * 100) : 0;
  const st = raiseState(p);
  const left = p.deadline ? dayCount(String(p.deadline).slice(0, 10)) : null;
  const when = st !== 'open' ? null : left == null ? '' : left === 0 ? 'sista dagen idag' : left === 1 ? '1 dag kvar' : `${left} dagar kvar`;
  const supporters = useAsync(() => (isAuthor && showList ? api.postPledges(p.id) : Promise.resolve(null)), [showList, total.sum]);
  async function send(amount) {
    const n = Math.round(Number(String(amount).replace(/[\s kr]/g, '')));
    if (!(n > 0)) return toast('Skriv ett belopp.');
    setBusy(true);
    if (await attempt(() => api.pledge(p.id, n), mine ? `Ändrat till ${fmtKr(n)}` : `Tack! Du stöttar med ${fmtKr(n)}`)) {
      setTotal((t) => ({ sum: t.sum - (Number(mine?.amount) || 0) + n, n: t.n + (mine ? 0 : 1) }));
      setOpen(false); setVal(''); pledgesChanged(); onChange?.();
    }
    setBusy(false);
  }
  async function withdraw() {
    if (!confirm(`Ta tillbaka ditt löfte på ${fmtKr(mine.amount)}?`)) return;
    if (await attempt(() => api.unpledge(p.id), 'Löftet är borttaget')) {
      setTotal((t) => ({ sum: t.sum - Number(mine.amount), n: t.n - 1 })); pledgesChanged(); onChange?.();
    }
  }
  async function decide(d) {
    const msg = { collect: `Samla in ${fmtKr(total.sum)} från ${total.n} ${total.n === 1 ? 'person' : 'personer'}? Alla som lovat får en påminnelse om att swisha.`, cancel: 'Avbryta insamlingen? Ingen behöver betala något.' }[d];
    if (msg && !confirm(msg)) return;
    if (d === 'extend' && !newDate) return toast('Välj en ny sista dag.');
    if (await attempt(() => api.decidePledges(p.id, d, d === 'extend' ? newDate : null), { collect: 'Insamlingen genomförs', extend: 'Insamlingen är förlängd', cancel: 'Insamlingen är avbruten' }[d])) { refreshBadges(); onChange?.(); }
  }
  async function paid(on) {
    if (await attempt(() => api.setPledgePaid(p.id, on), on ? 'Tack! Markerat som betalt' : 'Ångrat')) pledgesChanged();
  }
  if (!goal) return null;
  return html`<div class=${'raise raise-' + st}>
    <div class="raise-nums"><b>${fmtKr(total.sum)}</b><span class="muted"> av ${fmtKr(goal)}</span><span class="raise-pct">${pct} %</span></div>
    <div class="raise-bar" role="progressbar" aria-valuenow=${pct} aria-valuemin="0" aria-valuemax="100"><span style=${`width:${Math.min(100, pct)}%`}></span></div>
    <div class="raise-meta muted">${total.n} ${total.n === 1 ? 'person' : 'personer'} stöttar${when ? ` · ${when}` : ''}
      ${{ collect: ' · Genomförs', cancelled: ' · Avbruten', reached: ' · Målet nått!', ended: ' · Tiden är ute' }[st] || ''}
      ${isAuthor && total.n > 0 && html` · <button type="button" class="link" onClick=${() => setShowList((x) => !x)}>${showList ? 'Dölj' : 'Visa'} vilka</button>`}</div>
    ${showList && supporters.data && html`<ul class="raise-list">${supporters.data.map((x) => html`<li key=${x.user_id}>
      <a href=${'#/profil/' + x.user_id}>${x.user?.name || 'Någon'}</a><span>${fmtKr(x.amount)}${x.paid_at ? ' · betalt ✓' : ''}</span></li>`)}</ul>`}

    ${st === 'open' && !isAuthor && (mine
      ? html`<div class="raise-mine"><span>Du stöttar med <b>${fmtKr(mine.amount)}</b></span>
          <button type="button" class="link" onClick=${() => { setOpen((x) => !x); setVal(String(mine.amount)); }}>Ändra</button>
          <button type="button" class="link subtle" onClick=${withdraw}>Ta tillbaka</button></div>`
      : !open && html`<button type="button" class="btn primary raise-btn" onClick=${() => setOpen(true)}>Stötta</button>`)}
    ${st === 'open' && open && html`<div class="raise-form">
      <div class="raise-quick">${QUICK_KR.map((n) => html`<button type="button" key=${n} disabled=${busy} onClick=${() => send(n)}>${n} kr</button>`)}</div>
      <form class="raise-own" onSubmit=${(e) => { e.preventDefault(); send(val); }}>
        <input inputmode="numeric" value=${val} onInput=${(e) => setVal(e.target.value)} placeholder="Annat belopp" aria-label="Belopp i kronor" />
        <button class="btn primary" disabled=${busy}>${mine ? 'Spara' : 'Lova'}</button>
        <button type="button" class="link subtle" onClick=${() => setOpen(false)}>Avbryt</button>
      </form>
      <small class="muted">Du betalar inget nu. Genomförs insamlingen får du en påminnelse i checklistan om att swisha.</small>
    </div>`}

    ${(st === 'ended' || st === 'reached') && isAuthor && html`<div class="raise-decide">
      ${st === 'reached'
        ? html`<p><b>Ni nådde målet!</b> Alla som lovat får snart en påminnelse om att swisha.</p>`
        : html`<p><b>Tiden är ute.</b> Ni fick löften om ${fmtKr(total.sum)} av ${fmtKr(goal)} (${pct} %) från ${total.n} ${total.n === 1 ? 'person' : 'personer'}. Vad vill ni göra?</p>
          <div class="btnrow">
            ${total.n > 0 && html`<button type="button" class="btn primary small" onClick=${() => decide('collect')}>Samla in ändå</button>`}
            <button type="button" class="btn small" onClick=${() => decide('cancel')}>Avbryt insamlingen</button>
          </div>
          <form class="raise-own" onSubmit=${(e) => { e.preventDefault(); decide('extend'); }}>
            <label class="muted small">Förläng till<input type="date" min=${todayIso()} value=${newDate} onInput=${(e) => setNewDate(e.target.value)} /></label>
            <button class="btn small">Förläng</button>
          </form>`}
    </div>`}
    ${(st === 'ended' || st === 'reached') && !isAuthor && html`<p class="muted small">${st === 'reached' ? 'Målet är nått - ' : 'Tiden är ute - '}${mine ? 'du får en påminnelse om insamlingen genomförs.' : 'insamlingen tar inte emot fler löften.'}</p>`}
    ${st === 'collect' && mine && html`<div class=${'raise-pay' + (mine.paid_at ? ' done' : '')}>
      ${mine.paid_at ? html`<span>Du har swishat ${fmtKr(mine.amount)} ✓</span><button type="button" class="link subtle" onClick=${() => paid(false)}>Ångra</button>`
        : html`<span>Swisha <b>${fmtKr(mine.amount)}</b> till <b>${p.swish}</b>${p.swish_name ? ` (${p.swish_name})` : ''}. Märk betalningen ”${swishNote(p.caption)}”.</span>
          <button type="button" class="btn primary small" onClick=${() => paid(true)}>Jag har swishat</button>`}</div>`}
    ${st === 'collect' && isAuthor && full && html`<p class="muted small">Alla som lovat har fått en påminnelse om att swisha till ${p.swish}${p.swish_name ? ` (${p.swish_name})` : ''}.</p>`}
    ${st === 'cancelled' && html`<p class="muted small">Insamlingen avbröts - ingen behöver betala.</p>`}
  </div>`;
}

// Marknad: pris, mängd och en knapp för att höra av sig till säljaren (eller köparen).
function MarketInfo({ post: p }) {
  const borrowing = stanceOf(p) === 'lanas', buying = stanceOf(p) === 'kopes' || borrowing, swapping = stanceOf(p) === 'bytes', giving = stanceOf(p) === 'skankes' || swapping;
  const soldOut = !buying && p.quantity != null && Number(p.quantity) === 0;
  const parts = [
    p.amount != null && !giving && (buying ? `Kan betala ${fmtPrice(p.amount, p.unit)}` : fmtPrice(p.amount, p.unit)),
    p.quantity != null && !soldOut && (buying ? `Vill ha ${fmtQty(p.quantity, p.unit)}` : `${fmtQty(p.quantity, p.unit)} kvar`),
  ].filter(Boolean);
  const mine = p.author_id === state.me?.id || !!p.anon_mine;
  // Bara pris/mängd/slutsålt och knappen - Säljes, Köpes … står redan i märket på inlägget.
  if (!soldOut && !parts.length && mine) return null;
  return html`<div class=${'market-info' + (soldOut ? ' sold-out' : '')}>
    ${(soldOut || parts.length > 0) && html`<span>${soldOut ? html`<b>${swapping ? 'Bytt' : giving ? 'Skänkt' : 'Slutsålt'}</b>` : parts.map((x, i) => html`${i > 0 && ' · '}${i === 0 ? html`<b>${x}</b>` : x}`)}</span>`}
    ${!mine && !soldOut && !p.anonymous && html`<a class="btn small" href=${'#/meddelanden/' + p.author_id}>${borrowing ? 'Jag kan låna ut' : buying ? 'Jag har' : swapping ? 'Jag vill byta' : giving ? 'Jag vill ha' : 'Köp'}</a>`}
  </div>`;
}

export function PostCard({ post: p, onChange, full = false, priority = false }) {
  const [applying, setApplying] = useState(false);
  glance('post:' + p.id, p);   // så att inlägget visas direkt när man öppnar det
  if (p.author?.id) glance('user:' + p.author.id, p.author);
  const edited = new Date(p.updated_at) - new Date(p.created_at) > 60e3;
  // Märke uppe till höger på bilden för finansiering och resurser.
  const kind = postType(p);
  const badge = p.is_event ? 'Event' : stanceBadge(p);
  // Evenemang: första raden är rubriken, även när det finns en bild.
  const ev = p.is_event ? eventParts(p) : null;
  const title = ev ? ev.title : p.title, whole = ev ? ev.body : p.caption;
  // I flödet: högst två rader text. Tryck på bilden, rubriken eller texten för att öppna inlägget.
  const href = full ? null : '#/post/' + p.id, open = full ? undefined : opener(href);
  const text = full ? whole : previewText(whole), more = !full && hasBlocks(whole);
  const heading = (cls) => html`<h2 class=${cls}>${full ? title : html`<a href=${href}>${title}</a>`}</h2>`;
  const summary = !full && p.is_event && p.event_start;
  // Pengar behövs och tidsbestämd marknad: hur lång tid som är kvar, uppe till vänster.
  const timeLeft = ((kind === 'finansiering' && stanceOf(p) === 'behovs' && !p.pledge_state) || kind === 'marknad') && p.deadline ? (() => {
    const d = dayCount(String(p.deadline).slice(0, 10));
    return d < 0 ? 'Tiden är ute' : d === 0 ? 'Sista dagen' : d === 1 ? '1 dag kvar' : `${d} dagar kvar`;
  })() : null;
  const only = onlyNames(p);
  // Kommentarerna öppnas under inlägget där man är. På inläggets egen sida hoppar knappen till skrivfältet.
  const [talk, setTalk] = useState(false);
  const [count, setCount] = useState(p.comment_count);
  useEffect(() => setCount(p.comment_count), [p.comment_count]);
  const fresh = count === p.comment_count ? newComments(p) : 0;
  const comment = () => {
    if (!full) return setTalk((x) => !x);
    const f = document.querySelector('.post-side .comment-form [contenteditable], .post-side .comment-form input');
    f?.scrollIntoView({ block: 'center', behavior: 'smooth' }); f?.focus({ preventScroll: true });
  };
  return html`<article class="post">
    <${PostHead} post=${p}><${PostMenu} post=${p} onChange=${onChange} /><//>
    ${p.slides.length ? html`<${Carousel} slides=${p.slides} badge=${badge} only=${only} leftBadge=${timeLeft} priority=${priority || full} href=${href} />`
      : title ? html`<div class=${"textpost titled" + (only || badge ? " has-corner" : "") + (full ? '' : ' opens')} onClick=${open}>${timeLeft && html`<span class="img-badge time-left">${timeLeft}</span>`}<${Corner} only=${only} badge=${badge} />
          ${heading('tp-title')}${summary && html`<${EventSummary} post=${p} />`}${(text || more) && html`<${ClampText} text=${text} lines=${2} full=${full} className="tp-body" href=${href} always=${more} />`}</div>`
      : plainText(p.caption).length > (full ? 160 : 70) || /\{\{|\n/.test(p.caption || '')
        ? html`<div class=${"textpost long" + (only || badge ? " has-corner" : "") + (full ? '' : ' opens')} onClick=${open}>${timeLeft && html`<span class="img-badge time-left">${timeLeft}</span>`}<${Corner} only=${only} badge=${badge} /><${ClampText} text=${text} lines=${2} full=${full} href=${href} always=${more} /></div>`
        : html`<div class=${"textpost" + (only || badge ? " has-corner" : "") + (full ? '' : ' opens')} onClick=${open}>${timeLeft && html`<span class="img-badge time-left">${timeLeft}</span>`}<${Corner} only=${only} badge=${badge} />${linkify(p.caption)}</div>`}
    <div class="post-body">
      ${p.slides.length > 0 && ev?.title && heading('tp-title event-title')}
      ${summary && (p.slides.length > 0 || !title) && html`<${EventSummary} post=${p} />`}
      ${p.slides.length > 0 && (text || more) && html`<div class=${full ? '' : 'opens'} onClick=${open}><${ClampText} text=${text} lines=${2} full=${full} className="caption" href=${href} always=${more} /></div>`}
      ${kind === 'lokal' && html`<p class="space-info">${stanceOf(p) === 'behovs' && html`<b>Behövs: </b>`}${(p.space_functions || []).join(' · ')}
        ${stanceOf(p) !== 'behovs' && html`<span class="space-cost">${SPACE_COSTS[p.space_cost] || ''}${p.space_cost === 'kostar' && p.space_price ? `: ${p.space_price}` : ''}</span>`}</p>`}
      ${kind === 'marknad' && html`<${MarketInfo} post=${p} />`}
      ${kind === 'finansiering' && stanceOf(p) === 'behovs' && p.amount > 0 && html`<${RaiseBox} post=${p} full=${full} onChange=${onChange} />`}
      ${kind === 'finansiering' && !p.finance && !(stanceOf(p) === 'behovs' && p.amount > 0) && (p.amount != null || p.deadline) && html`<p class="money-info">
        ${p.amount != null && html`<b>${fmtKr(p.amount)}</b>`}${p.amount != null && p.deadline && ' · '}${p.deadline && html`<span>Senast ${new Date(p.deadline).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}</span>`}</p>`}
      ${full && p.is_event && p.event_start && html`<${EventBox} post=${p} />`}
      ${p.finance && html`<${FinanceBox} post=${p} onApply=${() => setApplying(true)} />`}
      <div class="post-actions">
        <${LikeButton} liked=${p.liked} count=${p.like_count || 0} likers=${{ kind: 'post', id: p.id }} onToggle=${async (on) => { await api.likePost(p.id, on); forget(); glance('post:' + p.id, { ...p, liked: on, like_count: (p.like_count || 0) + (on ? 1 : 0) - (p.liked ? 1 : 0) }); }} />
        <button type="button" class="action" aria-label=${`${count} kommentarer`} aria-expanded=${full ? undefined : talk} onClick=${comment}><${Icon} name="chat" size=${22} /><span>${count}</span>${!full && !talk && fresh > 0 && html`<span class="new-c">· ${fresh} ${fresh === 1 ? 'ny' : 'nya'}</span>`}</button>
        <button class="action" aria-label="Dela inlägget" onClick=${() => sharePost(p)}><${Icon} name="share" size=${22} /></button>
        <${MemoryButton} post=${p} onChange=${onChange} />
      </div>
      ${!full && !talk && p.first_comment && html`<a class="first-comment" href=${'#/post/' + p.id} onClick=${(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); setTalk(true); }}><strong>${p.first_comment.group?.name || p.first_comment.author.name}</strong> <span translate="no">${plainText(p.first_comment.body)}</span></a>`}
      ${full && edited && html`<div class="time">Redigerad</div>`}
      ${!full && talk && html`<${InlineComments} id=${p.id} count=${count} onCount=${setCount} onClose=${() => setTalk(false)} />`}
    </div>
    ${applying && html`<${ApplyForm} post=${p} onClose=${() => setApplying(false)}
      onDone=${() => { setApplying(false); onChange?.(); if (!full) go('/post/' + p.id); }} />`}
  </article>`;
}

// Bara en skrivruta för kommentarer är öppen åt gången: öppnar man Svara stängs den andra.
// null = ingen svarsruta öppen, då syns huvudrutan under kommentarerna.
const boxSubs = new Set();
let boxOpen = null;
export function useCommentBox(key = null) {
  const [, tick] = useState(0);
  useEffect(() => { const f = () => tick((n) => n + 1); boxSubs.add(f); return () => { boxSubs.delete(f); if (key && boxOpen === key) setCommentBox(null); }; }, [key]);
  return boxOpen;
}
export function setCommentBox(key) { boxOpen = key; for (const f of boxSubs) f(); }
export const closeCommentBox = (key) => boxOpen === key && setCommentBox(null);

// Kommentarerna under ett inlägg i flödet: läs, svara och skriv utan att lämna sidan.
function InlineComments({ id, count = 0, onCount, onClose }) {
  const post = useAsync(() => api.getPost(id), [id], { key: 'post:' + id });
  const [prev] = useState(() => postSeen(id));
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  // Öppnar man kommentarerna (eller trycker i rutan) blir det här rutan som är öppen - andra svarsrutor stängs.
  const key = 'c:' + id;
  const box = useCommentBox(key);
  useEffect(() => { setCommentBox(key); }, [key]);
  useEffect(() => {
    if (!post.data) return;
    const n = post.data.comment_count ?? post.data.comments.length;
    markPost(id, n); onCount(n);
  }, [post.data]);
  async function send(e) {
    e.preventDefault(); setBusy(true);
    if (await attempt(() => api.addComment(id, body))) { setBody(''); post.reload(); }
    setBusy(false);
  }
  // Rutan syns direkt. Medan kommentarerna hämtas visas bara en liten snurra (ingen alls om det inte finns några).
  return html`<div class="inline-comments">
    ${post.loading && !post.data ? count > 0 && html`<div class="ic-wait" aria-label="Hämtar kommentarerna"><span class="spinner"></span></div>`
      : post.error ? html`<${ErrorBox} error=${post.error} />`
      : post.data.comments.length > 0 && html`<${Comments} post=${post.data} onChange=${post.reload} since=${prev?.at || null} />`}
    ${(!box || box === key) && html`<form class="comment-form inline" onSubmit=${send} onFocusCapture=${() => box !== key && setCommentBox(key)}>
      <${MentionField} as="input" value=${body} onChange=${setBody} aria-label="Kommentar" toolbar autofocus />
      <span class="cf-btns"><button type="button" class="link-quiet" onClick=${() => { setBody(''); onClose?.(); }}>Avbryt</button>
        <button class="link strong" disabled=${!body.trim() || busy}>Skicka</button></span>
    </form>`}</div>`;
}

const STATUS = { applied: 'Ansökt', granted: 'Beviljad', denied: 'Avslagen', paid: 'Utbetald' };
const MAX_INDENT = 5; // djupare svar än så dras inte in mer

// Kommentarer som trådar (som på Reddit). Ansökningar visas som gruppens, "via" personen.
// since: när man senast öppnade inlägget - kommentarer från andra efter det får en grön kant.
export function Comments({ post, onChange, since = null }) {
  const children = {};
  for (const c of post.comments) (children[c.parent_id || 'root'] ||= []).push(c);
  if (!children.root?.length) return html`<p class="empty small">Inga kommentarer än.</p>`;
  return html`<div class="comments">${children.root.map((c) => html`<${CommentNode} key=${c.id} c=${c} post=${post} children=${children} depth=${0} onChange=${onChange} since=${since} />`)}</div>`;
}

function CommentNode({ c, post, children, depth, onChange, since }) {
  const [collapsed, setCollapsed] = useState(false);
  const rKey = 'r:' + c.id, eKey = 'e:' + c.id;
  const box = useCommentBox(rKey);
  useCommentBox(eKey);
  const replying = box === rKey, editing = box === eKey;
  const setReplying = (f) => { const v = typeof f === 'function' ? f(replying) : f; v ? setCommentBox(rKey) : closeCommentBox(rKey); };
  const setEditing = (v) => (v ? setCommentBox(eKey) : closeCommentBox(eKey));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState(c.body);
  const mine = post.author_id === state.me.id || !!post.anon_mine;
  const own = c.author.id === state.me.id && !c.status;
  const kids = children[c.id] || [];
  async function saveEdit(e) {
    e.preventDefault(); setBusy(true);
    if (await attempt(() => api.updateComment(c.id, draft), 'Ändrat')) { setEditing(false); onChange(); }
    setBusy(false);
  }
  async function remove() {
    if (!confirm(kids.length ? 'Ta bort kommentaren och svaren under den?' : 'Ta bort kommentaren?')) return;
    if (await attempt(() => api.deleteComment(c.id), 'Borttagen')) onChange();
  }
  const countAll = (id) => (children[id] || []).reduce((n, k) => n + 1 + countAll(k.id), 0);
  async function decide(d) {
    const msg = d === 'granted' ? 'Beviljad - den finns nu i din checklista' : 'Ansökan avslogs';
    if (await attempt(() => api.decideApplication(c.id, d), msg)) { refreshBadges(); onChange(); }
  }
  async function withdraw() {
    if (!confirm('Dra tillbaka ansökan? Den tas bort helt.')) return;
    if (await attempt(() => api.deleteComment(c.id), 'Ansökan är tillbakadragen')) { refreshBadges(); onChange(); }
  }
  async function reply(e) {
    e.preventDefault(); setBusy(true);
    if (await attempt(() => api.addComment(post.id, text, c.id))) { setText(''); setReplying(false); onChange(); }
    setBusy(false);
  }
  const asGroup = !!c.group;
  const who = asGroup
    ? html`<a href=${'#/grupp/' + c.group.id}><${Avatar} src=${c.group.avatar_url} name=${c.group.name} size=${32} /></a>`
    : html`<a href=${'#/profil/' + c.author.id}><${Avatar} src=${c.author.avatar_url} name=${c.author.name} size=${depth ? 26 : 32} /></a>`;
  return html`<div class=${'comment-node' + (depth ? ' reply' : '') + (depth >= MAX_INDENT ? ' flat' : '')}>
    <div class=${'comment' + (since && c.created_at > since && c.author.id !== state.me.id ? ' new' : '')}>
      ${who}
      <div class="c-main">
        <div class="c-line">
          ${asGroup
            ? html`<a class="strong" href=${'#/grupp/' + c.group.id}>${c.group.name}</a><a class="via" href=${'#/profil/' + c.author.id}>via ${c.author.name}</a>`
            : html`<a class="strong" href=${'#/profil/' + c.author.id}>${c.author.name}</a>`}
          ${c.status && html`<span class=${'badge ' + c.status}>${STATUS[c.status]}</span>`}
          ${c.applied_amount != null && html`<span class="amount">${fmtKr(c.applied_amount)}</span>`}</div>
        ${!collapsed && editing && html`<form class="reply-form" onSubmit=${saveEdit}>
          <${MentionField} as="input" value=${draft} onChange=${setDraft} aria-label="Ändra kommentaren" toolbar autofocus />
          <span class="cf-btns"><button type="button" class="link-quiet" onClick=${() => { setEditing(false); setDraft(c.body); }}>Avbryt</button>
          <button class="link strong" disabled=${!draft.trim() || busy}>Spara</button></span></form>`}
        ${!collapsed && !editing && html`<p class="c-body">${linkify(c.body)}${c.edited_at && html` <span class="muted small">(ändrad)</span>`}</p>
          ${c.payout && html`<div class="payout" title="Syns bara för den som sökt och den som delar ut"><${Icon} name="eye" size=${13} /> ${c.payout}</div>`}`}
        <div class="c-meta">${timeAgo(c.created_at)}
          ${!collapsed && html` · <${LikeButton} liked=${c.liked} count=${c.like_count || 0} size=${14} label="kommentaren" likers=${{ kind: 'comment', id: c.id }} onToggle=${async (on) => { await api.likeComment(c.id, on); forget(); }} />`}
          ${!collapsed && html` · <button class="link-quiet" onClick=${() => setReplying((x) => !x)}>Svara</button>`}
          ${kids.length > 0 && html` · <button class="link-quiet" onClick=${() => setCollapsed((x) => !x)}>${collapsed ? `Visa ${countAll(c.id)} svar` : 'Dölj svar'}</button>`}
          ${!collapsed && own && !editing && html` · <button class="link-quiet" onClick=${() => { setDraft(c.body); setEditing(true); }}>Ändra</button> · <button class="link-quiet" onClick=${remove}>Ta bort</button>`}</div>
        ${!collapsed && mine && c.status === 'applied' && html`<div class="c-actions">
          ${post.finance && Number(c.applied_amount) > post.finance.remaining
            ? html`<span class="muted small">Det finns bara ${fmtKr(post.finance.remaining)} kvar.</span>`
            : html`<button class="btn small primary" onClick=${() => decide('granted')}>Bevilja</button>`}
          <button class="btn small" onClick=${() => decide('denied')}>Avslå</button></div>`}
        ${!collapsed && c.author.id === state.me.id && c.status === 'applied' && html`<div class="c-actions">
          <button class="link-quiet" onClick=${withdraw}>Dra tillbaka ansökan</button></div>`}
        ${replying && html`<form class="reply-form" onSubmit=${reply}>
          <${MentionField} as="input" value=${text} onChange=${setText} aria-label="Svar" toolbar autofocus />
          <span class="cf-btns"><button type="button" class="link-quiet" onClick=${() => { setText(''); setReplying(false); }}>Avbryt</button>
          <button class="link strong" disabled=${!text.trim() || busy}>Skicka</button></span></form>`}
      </div>
    </div>
    ${!collapsed && kids.length > 0 && html`<div class="thread">${kids.map((k) => html`<${CommentNode} key=${k.id} c=${k} post=${post} children=${children} depth=${depth + 1} onChange=${onChange} since=${since} />`)}</div>`}
  </div>`;
}

// Inlägg på en profil eller grupp, uppdelade som flikarna i flödet. Bara flikar med inlägg visas.
const TYPE_TABS = [['flode', 'Flöde'], ['evenemang', 'Kalender'], ['finansiering', 'Finansiering'], ['lokal', 'Commons'], ['marknad', 'Torget']];
const typeTab = (p) => (p.is_event ? 'evenemang' : postType(p) === 'vanlig' ? 'flode' : postType(p));
// extra: egna flikar längst till höger, t.ex. [['medlemmar', 'Medlemmar', 12, () => html`…`]]. tab/onTab: styr vald flik utifrån.
// Bred skärm (från 1100 px): grupp-, aktörs- och personsidor blir egna webbsidor. Smalare: den vanliga layouten.
const WIDE_MQ = '(min-width: 1100px)';
export function useWide() {
  const [wide, setWide] = useState(() => matchMedia(WIDE_MQ).matches);
  useEffect(() => {
    const m = matchMedia(WIDE_MQ);
    const f = () => setWide(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide;
}

// Evenemang som en kalenderlista, dag för dag: bilden fyrkantig till vänster. Har evenemanget en grupp syns gruppen infälld
// snett ner till höger på bilden (utom på gruppens egen sida, ownGroup). Kommande först, sedan Tidigare.
const evTime = (iso) => new Date(iso).toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
function evDayLabel(d) {
  const t = new Date(); const tm = new Date(); tm.setDate(t.getDate() + 1);
  if (d.toDateString() === t.toDateString()) return 'Idag';
  if (d.toDateString() === tm.toDateString()) return 'Imorgon';
  const s = d.toLocaleDateString('sv-SE', { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== t.getFullYear() ? { year: 'numeric' } : {}) });
  return s.charAt(0).toUpperCase() + s.slice(1);
}
// Ett evenemang som .ics-fil: öppnas i telefonens/datorns kalender så man kan lägga till just det.
export function downloadIcs(p) {
  const t = (d) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = (x) => String(x || '').replace(/[\\;,]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const start = p.event_start, end = p.event_end || new Date(new Date(p.event_start).getTime() + 3600e3).toISOString();
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//natet.org//SV', 'BEGIN:VEVENT',
    'UID:' + p.id + '@natet.org', 'DTSTAMP:' + t(Date.now()), 'DTSTART:' + t(start), 'DTEND:' + t(end),
    'SUMMARY:' + esc(eventTitle(p)), 'LOCATION:' + esc([p.event_address, p.event_city].filter(Boolean).join(', ')),
    'URL:' + location.origin + '/#/post/' + p.id, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = (eventTitle(p) || 'event').slice(0, 40).replace(/[^\p{L}\p{N} -]/gu, '').trim() + '.ics';
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// Kalenderraden: en video eller rörlig bild spelar (utan ljud) medan raden syns. Den som valt mindre rörelse ser stillbilden.
const calmMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const moves = (sl) => !!sl && !calmMotion() && (sl.media_type === 'video' || isMovingUrl(sl.image_url));
function MovingThumb({ slide }) {
  const ref = useRef();
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true;
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) v.play().catch(() => {}); else v.pause(); }, { threshold: 0.5 });
    io.observe(v);
    return () => io.disconnect();
  }, [slide.image_url]);
  if (slide.media_type !== 'video') return html`<img src=${slide.image_url} alt="" loading="lazy" decoding="async" />`;
  return html`<video ref=${ref} src=${slide.image_url} poster=${slide.thumb_url || undefined} muted playsinline loop preload="none" aria-hidden="true"></video>`;
}
function EventRow({ p, ownGroup }) {
  const slide = p.slides?.[0], moving = moves(slide);
  const img = moving || slideImage(slide);
  const inset = p.group && p.group.id !== ownGroup && img;
  return html`<a class="cal-item" href=${'#/post/' + p.id}>
    <span class="cal-side"><span class="cal-thumb">${moving ? html`<${MovingThumb} slide=${slide} />` : img ? html`<img src=${img} alt="" loading="lazy" decoding="async" />`
      : p.group ? html`<${Avatar} src=${p.group.avatar_url} name=${p.group.name} size=${56} />` : html`<span class="cal-thumb-day">${new Date(p.event_start).getDate()}</span>`}
      ${inset && html`<span class="cal-inset"><${Avatar} src=${p.group.avatar_url} name=${p.group.name} size=${22} /></span>`}</span>
    <span class="cal-time">${evTime(p.event_start)}${p.event_end ? html`<small>${evTime(p.event_end)}</small>` : ''}</span></span>
    <span class="cal-main">
      <strong>${eventTitle(p)}</strong>
      <small class="muted">${[p.event_address || p.event_city, p.group && p.group.id !== ownGroup ? p.group.name : null].filter(Boolean).join(' · ')}</small>
      ${p.event_rsvp && (p.rsvp_going || p.rsvp_interested) ? html`<small class="cal-count">${p.rsvp_going} kommer · ${p.rsvp_interested} intresserade</small>` : ''}
    </span>
    ${p.group && html`<${Avatar} src=${p.group.avatar_url} name=${p.group.name} size=${36} />`}
    <button type="button" class="cal-add" title="Lägg till i min kalender" aria-label="Lägg till i min kalender"
      onClick=${(e) => { e.preventDefault(); e.stopPropagation(); downloadIcs(p); }}><${Icon} name="calendarAdd" size=${20} /></button>
  </a>`;
}
export function EventRows({ posts, ownGroup = null, past = true, pastHead = true }) {
  const now = Date.now();
  const ends = (p) => new Date(p.event_end || p.event_start).getTime();
  const upcoming = posts.filter((p) => ends(p) >= now).sort((a, b) => a.event_start.localeCompare(b.event_start));
  const before = past ? posts.filter((p) => ends(p) < now).sort((a, b) => b.event_start.localeCompare(a.event_start)) : [];
  const byDay = (list) => {
    const days = [];
    for (const p of list) {
      const d = new Date(p.event_start), key = d.toDateString();
      if (!days.length || days[days.length - 1].key !== key) days.push({ key, date: d, items: [] });
      days[days.length - 1].items.push(p);
    }
    return days.map((d) => html`<section class="cal-day" key=${d.key}><h2 class="cal-date">${evDayLabel(d.date)}</h2>
      ${d.items.map((p) => html`<${EventRow} key=${p.id} p=${p} ownGroup=${ownGroup} />`)}</section>`);
  };
  return html`${byDay(upcoming)}${before.length > 0 && html`${pastHead && html`<h2 class="cal-past-head">Tidigare</h2>`}${byDay(before)}`}`;
}

export function TypedPostGrid({ posts, showAuthor = false, empty = 'Inga inlägg än.', extra = [], skip = [], tab: outerTab, onTab, ownGroup = null }) {
  const groups = [...TYPE_TABS.filter(([k]) => !skip.includes(k)).map(([k, label]) => [k, label, posts.filter((p) => typeTab(p) === k)]).filter(([, , xs]) => xs.length).map(([k, l, xs]) => [k, l, xs.length, xs]),
    ...extra.map(([k, l, n, render]) => [k, l, n, null, render])];
  const [innerTab, setInnerTab] = useState(null);
  const tab = outerTab !== undefined ? outerTab : innerTab;
  const setTab = (k) => { setInnerTab(k); onTab?.(k); };
  if (!groups.length) return html`<p class="empty">${empty}</p>`;
  const cur = groups.find(([k]) => k === tab) || groups[0];
  return html`<div class="typed-grid">
    <div class="filterbar profile-tabs" role="tablist">${groups.map(([k, label, n]) => html`<button role="tab" key=${k} aria-selected=${cur[0] === k} class=${cur[0] === k ? 'on' : ''}
      onClick=${() => setTab(k)}><span class="tab-label">${label}</span> <span class="tab-n">${n}</span></button>`)}</div>
    ${cur[4] ? cur[4]() : cur[0] === 'evenemang' ? html`<div class="events"><${EventRows} posts=${cur[3]} ownGroup=${ownGroup} /></div>`
      : html`<${PostGrid} posts=${cur[3]} showAuthor=${showAuthor} empty=${empty} />`}
  </div>`;
}

const tileTitle = (p) => (p.is_event ? eventParts(p).title : p.title);
export function PostGrid({ posts, showAuthor = false, empty = 'Inga inlägg än.' }) {
  if (!posts.length) return html`<p class="empty">${empty}</p>`;
  for (const p of posts) glance('post:' + p.id, p);
  return html`<div class="grid">${posts.map((p) => html`<a class="tile" href=${'#/post/' + p.id} key=${p.id}>
    ${p.slides[0] ? html`<${SlideThumb} slide=${p.slides[0]} />` : html`<span class="tile-text">${tileTitle(p) && html`<b class="tile-title">${tileTitle(p)}</b>`}${plainText(p.is_event ? eventParts(p).body : p.caption)}</span>`}
    ${p.slides.length > 1 && html`<span class="tile-icon"><${Icon} name="layers" size=${18} /></span>`}
    ${(p.is_event || postType(p) !== 'vanlig') && html`<span class="tile-kind">${p.is_event ? 'Event' : { finansiering: 'Finansiering', lokal: 'Resurs', marknad: stanceBadge(p) }[postType(p)]}</span>`}
    ${showAuthor && html`<span class="tile-author">${p.anonymous ? html`<${AnonAvatar} size=${20} />` : html`<${Avatar} src=${p.author.avatar_url} name=${p.author.name} size=${20} />`}</span>`}
  </a>`)}</div>`;
}

// Gå med i en grupp. Att lämna en grupp gör man under Redigera profil.
// Följ en person, grupp eller aktör: det de lägger upp kan man välja att se i flödet (algoritmen).
// Knapparna överst på profiler och grupper (som på Instagram): ljusgrå, lika breda. Följer/Medlem har en meny med ▾.
function DropButton({ label, items }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return html`<span class="drop" ref=${ref}>
    <button type="button" class="pbtn" aria-expanded=${open} onClick=${() => setOpen((x) => !x)}>${label}<svg class="caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
    ${open && html`<div class="drop-menu" role="menu">${items.map(([text, fn]) => html`<button type="button" role="menuitem" key=${text} onClick=${() => { setOpen(false); fn(); }}>${text}</button>`)}</div>`}
  </span>`;
}
// Följ en person, grupp eller aktör: det de lägger upp kan man välja att se i flödet (algoritmen).
export function FollowButton({ userId = null, groupId = null }) {
  const s = useStore();
  const on = userId ? s.follows.users.has(userId) : s.follows.groups.has(groupId);
  const [busy, setBusy] = useState(false);
  async function set(next) {
    if (needAccount('följa')) return;
    setBusy(true);
    if (await attempt(() => api.follow({ userId, groupId }, next))) await refreshFollows();
    setBusy(false);
  }
  if (on) return html`<${DropButton} label="Följer" items=${[['Sluta följa', () => set(false)]]} />`;
  return html`<button type="button" class="pbtn" disabled=${busy} onClick=${() => set(true)}>Följ</button>`;
}
// Gå med i en grupp - eller Medlem ▾ med Gå ur gruppen.
// Ett samtal med en grupps admins - vem som helst kan starta det (och Redaktionen från sin tråd om gruppen).
// Finns samtalet redan öppnas det igen, i stället för att starta ett nytt.
export async function chatWithAdmins(g, title = `${g.name} · admins`) {
  if (needAccount('skriva till gruppens admins')) return;
  const grp = await attempt(() => api.getGroup(g.id));
  if (!grp) return;
  const admins = grp.members.filter((m) => m.role === 'admin' && m.user?.id !== state.me.id).map((m) => m.user.id);
  if (!admins.length) return toast('Gruppen har inga andra admins än du.');
  const have = (await api.listChats().catch(() => [])).find((c) => c.title === title);
  if (have) return go('/samtal/' + have.id);
  const id = await attempt(() => api.createChat(title, admins));
  if (id) go('/samtal/' + id);
}

// Redaktionen och en grupps admins i ett samtal (bara för Redaktionen). Finns det redan öppnas samma.
export async function chatAsEditorsWithAdmins(g, title = `${g.name} · Redaktionen och admins`) {
  const [grp, r] = await Promise.all([attempt(() => api.getGroup(g.id)), attempt(() => api.listEditors())]);
  if (!grp || !r) return;
  const admins = grp.members.filter((m) => m.role === 'admin').map((m) => m.user.id);
  if (!admins.length) return toast('Gruppen har ingen admin än.');
  const people = [...new Set([...admins, ...r.editors.map((u) => u?.id).filter(Boolean)])].filter((x) => x !== state.me.id);
  const have = (await api.listChats().catch(() => [])).find((c) => c.title === title);
  if (have) return go('/samtal/' + have.id);
  const id = await attempt(() => api.createChat(title, people));
  if (id) go('/samtal/' + id);
}

// Samtalet med alla i Redaktionen - skapas första gången, sedan öppnas samma.
export async function chatWithEditors(title = 'Redaktionen') {
  const r = await attempt(() => api.listEditors());
  if (!r) return;
  const others = r.editors.filter((u) => u?.id && u.id !== state.me.id).map((u) => u.id);
  if (!others.length) return toast('Det finns ingen annan i Redaktionen än du.');
  const have = (await api.listChats().catch(() => [])).find((c) => c.title === title);
  if (have) return go('/samtal/' + have.id);
  const id = await attempt(() => api.createChat(title, others));
  if (id) go('/samtal/' + id);
}

export function MemberButton({ group, onChange }) {
  const s = useStore();
  const member = s.memberOf.has(group.id);
  if (group.locked) return member ? html`<span class="pbtn static">Medlem</span>` : null;
  async function join() {
    if (await attempt(() => api.joinGroup(group.id), 'Förfrågan skickad till gruppens admins')) { await refreshMe(); onChange?.('join'); }
  }
  async function leave() {
    if (!confirm(s.pendingOf?.has(group.id) ? `Ta tillbaka förfrågan till ${group.name}?` : `Gå ur ${group.name}?`)) return;
    if (await attempt(() => api.leaveGroup(group.id), `Du har gått ur ${group.name}`)) { await refreshMe(); onChange?.('leave'); }
  }
  if (member) return html`<${DropButton} label="Medlem" items=${[['Gå ur gruppen', leave]]} />`;
  // Gå med = en förfrågan. Man syns i gruppen först när en admin godkänt den.
  if (s.pendingOf?.has(group.id)) return html`<${DropButton} label="Förfrågan skickad" items=${[['Ta tillbaka förfrågan', leave]]} />`;
  return html`<button type="button" class="pbtn" onClick=${join}>Gå med</button>`;
}
// Vilka man följer (från profilens ··· och från algoritmen).
export function FollowsSheet({ onClose }) {
  const s = useStore();
  const list = s.follows.list;
  return html`<div class="modal-bg sheet-bg" onClick=${(e) => e.target === e.currentTarget && onClose()}>
    <div class="sheet likers" role="dialog" aria-label="Du följer">
      <div class="sheet-grip" aria-hidden="true"></div>
      <h3 class="sheet-title">Du följer</h3>
      ${!list.length ? html`<p class="muted small pad-x">Ingen än. Tryck <b>Följ</b> på en profil eller grupp.</p>`
        : html`<div class="likers-list">${list.map((f) => { const x = f.user || f.group || { name: 'Borttagen' }; const href = f.user ? '#/profil/' + f.user_id : '#/grupp/' + f.group_id;
          return html`<div class="liker follow-row" key=${f.user_id || f.group_id}><a href=${href} onClick=${onClose}><${Avatar} src=${x.avatar_url} name=${x.name} size=${40} /><strong>${x.name}</strong></a>
            <${FollowButton} userId=${f.user_id} groupId=${f.group_id} /></div>`; })}</div>`}
      <button class="sheet-item muted" onClick=${onClose}>Stäng</button>
    </div></div>`;
}

function JoinButton({ group, onChange }) {
  if (state.memberOf.has(group.id)) return html`<span class="member-label">Med ✓</span>`;
  if (state.pendingOf?.has(group.id)) return html`<span class="member-label">Förfrågan skickad</span>`;
  if (group.locked) return html`<span class="member-label" title="Medlemmarna är Redaktionen">Låst</span>`;
  async function join(e) {
    e.preventDefault(); e.stopPropagation();
    if (await attempt(() => api.joinGroup(group.id), 'Förfrågan skickad till gruppens admins')) { await refreshMe(); onChange?.(); }
  }
  return html`<button class="btn small primary" onClick=${join}>Gå med</button>`;
}

export function GroupRow({ group, action = true, onChange }) {
  return html`<a class="row" href=${'#/grupp/' + group.id}>
    <${Avatar} src=${group.avatar_url} name=${group.name} size=${44} />
    <span class="row-main"><strong>${group.name}<${GroupBadge} group=${group} /></strong>
      <small class="muted">${group.member_count ?? ''} ${group.member_count === 1 ? 'medlem' : 'medlemmar'}${group.description ? ' · ' + group.description : ''}</small></span>
    ${action && html`<${JoinButton} group=${group} onChange=${onChange} />`}
  </a>`;
}

export const UserRow = ({ user, href, sub }) => glance('user:' + user.id, { id: user.id, name: user.name, avatar_url: user.avatar_url }) || html`<a class="row" href=${href || '#/profil/' + user.id}>
  <${Avatar} src=${user.avatar_url} name=${user.name} size=${44} /><span class="row-main"><strong>${user.name}</strong>${sub && html`<small class="muted" translate="no">${sub}</small>`}</span></a>`;

// Bildväljare med förhandsvisning (för profilbild och gruppbild).
// Välj bild och placera den i en cirkel: dra för att flytta, dra i reglaget (eller nyp/scrolla) för att zooma.
// Välj bild - eller, om det redan finns en, justera den (zooma och flytta) utan att välja en ny.
export function ImagePicker({ current, name, onFile, label = 'Välj bild' }) {
  const [preview, setPreview] = useState(null);
  const [raw, setRaw] = useState(null);         // vald fil som ska beskäras
  const [adjust, setAdjust] = useState(null);   // befintlig bild som justeras (fil eller adress)
  const [choosing, setChoosing] = useState(false);
  const [lastFile, setLastFile] = useState(null);
  const input = useRef();
  const has = !!(preview || current);
  const done = (file) => { setRaw(null); setAdjust(null); setLastFile(file); setPreview(URL.createObjectURL(file)); onFile(file); };
  return html`<div class="imgpick">
    <button type="button" class="imgpick-btn" onClick=${() => (has ? setChoosing(true) : input.current.click())}>
      <${Avatar} src=${preview || current} name=${name || '?'} size=${72} />
      <span class="link">${label}</span>
    </button>
    <input ref=${input} type="file" accept="image/*" hidden onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setRaw(f); }} />
    ${choosing && html`<${Sheet} onClose=${() => setChoosing(false)}>
      <button type="button" class="sheet-item" onClick=${() => { setChoosing(false); setAdjust(lastFile || current); }}>Justera nuvarande bild</button>
      <button type="button" class="sheet-item" onClick=${() => { setChoosing(false); input.current.click(); }}>Välj en ny bild</button>
    <//>`}
    ${raw && html`<${CropModal} file=${raw} onCancel=${() => setRaw(null)} onDone=${done} />`}
    ${adjust && html`<${CropModal} file=${typeof adjust === 'string' ? null : adjust} src=${typeof adjust === 'string' ? adjust : null} title="Justera bilden" onCancel=${() => setAdjust(null)} onDone=${done} />`}
  </div>`;
}

const CROP = 280;   // beskärningsrutans storlek på skärmen
// Beskär och zooma: dra för att flytta, nyp eller använd reglaget för att zooma.
// shape 'circle' för profil- och gruppbilder, 'square' för bilder i inlägg (som visas kvadratiska i flödet).
export function CropModal({ file, src, shape = 'circle', title = 'Placera bilden', size = 512, onCancel, onDone }) {
  const [img, setImg] = useState(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });   // bildens övre vänstra hörn i rutan
  const pointers = useRef(new Map());
  const pinch = useRef(null);
  useEffect(() => {
    // En redan uppladdad bild hämtas på nytt (egen adress), så att webbläsarens cache inte ger en oläsbar kopia.
    const url = file ? URL.createObjectURL(file) : /^https?:/.test(src) ? src + (src.includes('?') ? '&' : '?') + 'redigera=' + Date.now() : src;
    const i = new Image();
    if (!file) i.crossOrigin = 'anonymous';   // redan uppladdad bild: behövs för att kunna rita om den
    i.onload = () => setImg(i);
    i.onerror = () => { toast('Bilden gick inte att öppna för beskärning.'); onCancel(); };
    i.src = url;
    return () => { if (file) URL.revokeObjectURL(url); };
  }, [file, src]);
  const base = img ? Math.max(CROP / img.naturalWidth, CROP / img.naturalHeight) : 1;
  const scale = base * zoom;
  const w = img ? img.naturalWidth * scale : CROP, h = img ? img.naturalHeight * scale : CROP;
  const clamp = (p, ww = w, hh = h) => ({ x: Math.min(0, Math.max(CROP - ww, p.x)), y: Math.min(0, Math.max(CROP - hh, p.y)) });
  useEffect(() => { if (img) setPos(clamp({ x: (CROP - w) / 2, y: (CROP - h) / 2 })); }, [img]);
  function zoomTo(z) {
    z = Math.min(4, Math.max(1, z));
    const ns = base * z, nw = img.naturalWidth * ns, nh = img.naturalHeight * ns;
    // zooma kring mitten av cirkeln
    const cx = (CROP / 2 - pos.x) / scale, cy = (CROP / 2 - pos.y) / scale;
    setZoom(z); setPos(clamp({ x: CROP / 2 - cx * ns, y: CROP / 2 - cy * ns }, nw, nh));
  }
  const down = (e) => { e.currentTarget.setPointerCapture(e.pointerId); pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); };
  const move = (e) => {
    const prev = pointers.current.get(e.pointerId); if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current) zoomTo(zoom * (d / pinch.current));
      pinch.current = d;
    } else setPos((p) => clamp({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
  };
  const up = (e) => { pointers.current.delete(e.pointerId); if (pointers.current.size < 2) pinch.current = null; };
  async function done() {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, -pos.x / scale, -pos.y / scale, CROP / scale, CROP / scale, 0, 0, size, size);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    onDone(new File([blob], 'bild.jpg', { type: 'image/jpeg' }));
  }
  return html`<${Modal} title=${title} onClose=${onCancel}>
    <div class="crop" style=${{ width: CROP + 'px', height: CROP + 'px' }}
      onPointerDown=${down} onPointerMove=${move} onPointerUp=${up} onPointerCancel=${up}
      onWheel=${(e) => { e.preventDefault(); if (img) zoomTo(zoom * (e.deltaY < 0 ? 1.08 : 0.93)); }}>
      ${img ? html`<img src=${img.src} alt="" draggable="false" style=${{ width: w + 'px', height: h + 'px', transform: `translate(${pos.x}px, ${pos.y}px)` }} />` : html`<${Loading} />`}
      <span class=${'crop-ring' + (shape === 'square' ? ' square' : '')}></span>
    </div>
    <label class="crop-zoom"><span>−</span><input type="range" min="1" max="4" step="0.01" value=${zoom} onInput=${(e) => img && zoomTo(Number(e.target.value))} aria-label="Zooma" /><span>+</span></label>
    <p class="hint center">Dra för att flytta. Nyp eller dra i reglaget för att zooma.</p>
    <div class="btnrow crop-btns"><button type="button" class="btn" onClick=${onCancel}>Avbryt</button>
      <button type="button" class="btn primary" disabled=${!img} onClick=${done}>Använd</button></div>
  <//>`;
}

// Alla textfält i appen: samma redigerare överallt (fet, kursiv, radbrytningar, @, # och /). Se js/editor.js.
export const MentionField = (props) => html`<${Editor} ...${props} />`;

// ··· uppe till höger i flödet: en liten meny som fälls ut därifrån - Språk, Algoritm, Om, Feedback och Logga ut.
// Kalender och notiser ställer man in under kugghjulet på sin profil.
export function AppMenu({ nav = false } = {}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!e.target.closest?.('.app-menu')) setOpen(false); };
    const esc = (e) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', close); addEventListener('keydown', esc);
    return () => { removeEventListener('pointerdown', close); removeEventListener('keydown', esc); };
  }, [open]);
  const [langs, setLangs] = useState(false);   // Språk fälls ut i menyn
  useEffect(() => { if (!open) setLangs(false); }, [open]);
  const item = (href, label) => html`<a class="app-menu-item" role="menuitem" href=${href} onClick=${() => setOpen(false)}>${label}</a>`;
  return html`<span class=${'app-menu' + (nav ? ' in-nav' : '')}>
    <button type="button" class=${nav ? 'nav-menu-btn' + (open ? ' on' : '') : 'iconbtn'} aria-label="Meny" title="Meny" aria-haspopup="menu" aria-expanded=${open} onClick=${() => setOpen((x) => !x)}><${Icon} name="dots" size=${nav ? 26 : undefined} />${nav && html`<span class="nav-label">Meny</span>`}</button>
    ${open && html`<div class="app-menu-pop" role="menu">
      <button type="button" class="app-menu-item app-menu-lang" role="menuitem" aria-expanded=${langs} onClick=${() => setLangs((x) => !x)}>
        <span>Språk</span><small translate="no">${LANGS.find(([k]) => k === lang)?.[1]} ${langs ? '▾' : '›'}</small></button>
      ${langs && html`<div class="app-menu-langs" translate="no">${LANGS.map(([k, label]) => html`<button type="button" key=${k} role="menuitemradio" aria-checked=${k === lang}
        class=${'app-menu-item sub' + (k === lang ? ' on' : '')} onClick=${() => k !== lang ? setLang(k) : setOpen(false)}>${label}${k === lang ? ' ✓' : ''}</button>`)}</div>`}
      ${item('#/algoritm', 'Algoritm')}
      ${item('#/om', 'Om')}
      ${item('#/n/feedback', 'Ge feedback')}
      ${state.me && !state.me.visitor && html`<button type="button" class="app-menu-item app-menu-out" role="menuitem" onClick=${async () => { setOpen(false); setVisitor(false); try { sessionStorage.clear(); } catch { /* ok */ } try { window.google?.accounts.id.disableAutoSelect(); } catch { /* ok */ } await Promise.race([pushSupported() ? unsubscribePush(false).catch(() => {}) : null, new Promise((ok) => setTimeout(ok, 3000))]); setIconBadge(0); await api.signOut(); location.replace('/' + location.search); }}>Logga ut</button>`}
    </div>`}
  </span>`;
}

// Byt språk (svenska/engelska/ukrainska). Namnen på språken översätts inte.
export function LangSwitch({ className = '' }) {
  return html`<label class=${'lang-switch ' + className} translate="no">
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/></svg>
    <select aria-label="Språk / Language / Мова" value=${lang} onChange=${(e) => setLang(e.target.value)}>
      ${LANGS.map(([k, label]) => html`<option key=${k} value=${k} selected=${k === lang}>${label}</option>`)}
    </select>
    <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </label>`;
}

// Flytten till natet.org (december 2026): inloggning, notiser och hemskärmsappen hör till webbadressen.
// Den gamla adressen (osaisacson.github.io/omstallningsplatser) skickar vidare hit med ?gamla i adressen. Den som
// kommer den vägen har den gamla appen och ser rutan om att byta - hela besöket, utan att kunna stänga den.
// En app som sparats från natet.org får aldrig ?gamla, så där syns rutan inte. Testa var som helst med ?flytt.
export const MOVED = (location.hostname === 'natet.org' || location.hostname === 'www.natet.org' || /[?&]flytt\b/.test(location.search)) && Date.now() < Date.parse('2027-02-01');
const OLD_KEY = 'gamla-appen';
export const FROM_OLD = (() => {
  const hit = /[?&](gamla|flytt)\b/.test(location.search);
  try { if (hit) sessionStorage.setItem(OLD_KEY, '1'); return sessionStorage.getItem(OLD_KEY) === '1'; } catch { return hit; }
})();
export function MoveNotice() {
  if (!FROM_OLD) return null;
  return html`<div class="nudge move-notice"><strong>Nätet har flyttat till natet.org</strong>
    <p>Gör så här:</p>
    <ol><li>Klicka <a href="https://natet.org/" target="_blank" rel="noopener">natet.org</a> och spara till hemskärmen (leta efter ”Dela”, vanligtvis <span class="inline-icon" role="img" aria-label="Dela"><${Icon} name="iosShare" size=${17} /></span> eller <span class="inline-icon" role="img" aria-label="Fler val"><${Icon} name="dots" size=${17} /></span> och skrolla ner, där hittar man det valet).</li><li>Radera den gamla ikonen på hemskärmen.</li></ol></div>`;
}
