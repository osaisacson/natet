// Besökare ("Bara titta lite"): man ser allt som inte är begränsat till en grupp, utan konto.
// Försöker man göra något som kräver ett konto (gilla, skriva, gå med …) kommer en fråga om att skapa ett.
import { html, render } from './lib.js';
import { state, setState } from './store.js';

const KEY = 'besokare';
export const visitorChosen = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function setVisitor(on) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* ok */ }
}
// Besökare utgår från Sverige i flödet och Göteborg i sök.
export const VISITOR_HOME = { country: 'Sverige', region: 'Västra Götalands län', city: 'Göteborg', postcode: null, district: null, level: 'city' };
export const visitorMe = () => ({ id: null, name: 'Besökare', avatar_url: null, visitor: true, home: VISITOR_HOME, created_at: new Date(0).toISOString() });

// Sant (och frågan visas) om man är besökare.
export function needAccount(what = 'göra det') {
  if (!state.me?.visitor) return false;
  openGate(what);
  return true;
}
globalThis.visitorMode = () => !!state.me?.visitor;
globalThis.visitorGate = (what) => openGate(what);
// Sidor som kräver ett konto.
export const ACCOUNT_PAGES = /^(ny|n-nytt|o-nytt|ny-grupp|meddelanden|samtal|notiser|redigera-profil|redaktion|valkommen)$/;

let host = null;
function close() { if (host) { render(null, host); host.remove(); host = null; document.body.classList.remove('locked'); } }
// Till inloggningen: sidan man var på sparas, så att man kommer tillbaka dit.
export function toAuth(mode) {
  try { sessionStorage.setItem('tillbaka', location.hash || '#/'); } catch { /* ok */ }
  close();
  setVisitor(false);
  setState({ me: null, authMode: mode });
}
function openGate(what) {
  close();
  host = document.createElement('div');
  document.body.appendChild(host);
  document.body.classList.add('locked');
  render(html`<div class="modal-bg sheet-bg" onClick=${(e) => e.target === e.currentTarget && close()}>
    <div class="sheet gate" role="dialog" aria-label="Konto behövs">
      <div class="sheet-grip" aria-hidden="true"></div>
      <p class="gate-text">Du behöver ett konto för att ${what}.</p>
      <button class="btn primary block" onClick=${() => toAuth('signup')}>Skapa konto</button>
      <button class="btn block" onClick=${() => toAuth('login')}>Logga in</button>
      <button class="sheet-item muted" onClick=${close}>Fortsätt titta</button>
    </div></div>`, host);
}
