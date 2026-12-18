// natet.org/app (#/app): lägg till appen på hemskärmen. En knapp där webbläsaren kan fråga, annars stegen för just den webbläsaren.
// Appen är bara för telefonen (och surfplattan): på datorn står bara länken att öppna i telefonen.
import { html, useState, useEffect } from '../lib.js';
import { useStore, toast } from '../store.js';
import { Icon, Header } from '../ui.js';
import { installEnv, isStandalone, canPrompt, promptInstall } from '../install.js';
import { PushSetting } from './people.js';

const LINK = 'https://natet.org/app';
const B = (t) => html`<b>${t}</b>`;
const I = (name, label) => html`<span class="inline-icon" role="img" aria-label=${label}><${Icon} name=${name} size=${20} /></span>`;

function steps({ os, ios, browser, version }) {
  const share = html`Tryck på ${B('Dela')} ${I('iosShare', 'Dela')}`;
  const choose = html`Skrolla ner i listan och välj ${B('Lägg till på hemskärmen')}.`;
  const add = html`Tryck på ${B('Lägg till')} uppe till höger.`;
  if (ios && browser === 'safari') return os === 'iphone' && version >= 26
    ? [html`Tryck på ${B('de tre prickarna')} ${I('dots', 'Fler val')} bredvid adressen och välj ${B('Dela')} ${I('iosShare', 'Dela')}. Ser du Dela-knappen direkt trycker du på den.`, choose, add]
    : [html`${share} ${os === 'ipad' ? 'uppe till höger' : 'i raden längst ner'}.`, choose, add];
  if (ios && browser === 'chrome') return [html`${share} i adressfältet.`, choose, add];
  if (ios) return [html`Öppna webbläsarens meny och tryck på ${B('Dela')} ${I('iosShare', 'Dela')}.`, choose, add];
  if (os === 'android') {
    if (browser === 'samsung') return [html`Öppna menyn ${B('☰')} längst ner till höger.`, html`Välj ${B('Lägg till sida på')} och sedan ${B('Startskärm')}.`, html`Tryck på ${B('Lägg till')}.`];
    return [html`Öppna menyn ${B('⋮')} i webbläsaren.`, html`Välj ${B('Lägg till på startskärmen')} eller ${B('Installera app')}.`, html`Tryck på ${B('Lägg till')} eller ${B('Installera')}.`];
  }
  if (os === 'mac' && browser === 'safari') return [html`Välj ${B('Arkiv')} i menyraden högst upp på skärmen.`, html`Välj ${B('Lägg till i Dock…')} och tryck på ${B('Lägg till')}.`];
  if (browser === 'chrome' || browser === 'edge') return [html`Klicka på ${B('installera-symbolen')} längst till höger i adressfältet. Syns den inte är appen troligen redan installerad.`, html`Tryck på ${B('Installera')}.`];
  return null;
}

export function InstallPage() {
  const s = useStore();
  const env = installEnv();
  const [, tick] = useState(0);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const again = () => tick((n) => n + 1), ok = () => setDone(true);
    addEventListener('install-ready', again); addEventListener('appinstalled', ok);
    return () => { removeEventListener('install-ready', again); removeEventListener('appinstalled', ok); };
  }, []);
  const desktop = env.os === 'mac' || env.os === 'dator';
  const copy = async () => { try { await navigator.clipboard.writeText(LINK); toast('Länken är kopierad'); } catch { toast(LINK); } };
  const install = async () => {
    try { if (await promptInstall() === 'ja') setDone(true); } catch (e) { console.warn(e); toast('Det gick inte att fråga. Gör så här i stället.'); }
    tick((n) => n + 1);
  };
  const list = steps(env);
  const howto = (l) => html`<ol class="install-steps">${l.map((x, i) => html`<li key=${i}><span>${x}</span></li>`)}</ol>`;
  const body = isStandalone() ? html`<p><b>Du använder redan appen från hemskärmen.</b></p>`
    : desktop ? html`<p>I telefonen: öppna <a class="link strong" href=${LINK}>natet.org/app</a>.</p>`
    : done ? html`<p><b>Klart!</b> Öppna Nätet från ikonen${desktop ? '' : ' på hemskärmen'}.</p>`
    : env.inApp ? html`<p>Du har öppnat länken inuti en annan app, och därifrån går det inte att spara till hemskärmen. Öppna den i ${env.ios ? 'Safari' : 'Chrome'} först.</p>
        <a class="btn primary block" href=${env.ios ? 'x-safari-' + LINK : 'intent://natet.org/app#Intent;scheme=https;package=com.android.chrome;end'}>${env.ios ? 'Öppna i Safari' : 'Öppna i Chrome'}</a>
        <button type="button" class="btn block" onClick=${copy}>Kopiera länken</button>
        <p class="hint">Händer inget? Kopiera länken och klistra in den i ${env.ios ? 'Safari' : 'Chrome'}.</p>`
    : canPrompt() ? html`<button type="button" class="btn primary block" onClick=${install}>${desktop ? 'Installera appen' : 'Lägg till på hemskärmen'}</button>
        <p class="hint">${desktop ? 'Webbläsaren' : 'Telefonen'} frågar om lov innan den läggs till.</p>`
    : list ? html`${howto(list)}${env.ios && html`<p class="hint">Appen frågar efter inloggning en gång till första gången du öppnar den.</p>`}`
    : html`<p>Den här webbläsaren kan inte installera appen. Öppna ${B('natet.org/app')} i telefonen, eller i Chrome, Edge eller Safari på datorn.</p>`;
  const arrow = env.os === 'iphone' && env.browser === 'safari' && !env.inApp && !isStandalone();
  return html`<div class="page install-page">
    <${Header} title="Lägg till på hemskärmen" back />
    <div class="pad install-body">
      <img class="install-icon" src="/icons/maskable-512.png?v=4" width="88" height="88" alt="Nätets ikon" />
      ${body}
      ${isStandalone() && s.me && !s.me.visitor && html`<${PushSetting} settings />`}
    </div>
    ${arrow && html`<span class=${'install-arrow' + (env.version >= 26 ? ' right' : '')} aria-hidden="true">↓</span>`}
  </div>`;
}
