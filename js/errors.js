// Automatiska felrapporter: oväntade fel skickas till tråden "Felrapporter" under Feedback, så att
// Redaktionen ser vad som går sönder på andras telefoner. Bara själva felet, var i appen det hände, appens version
// och vilken sorts webbläsare - aldrig vem det hände eller vad man skrev. Id:n i adressen byts mot :id.
// Samma fel skickas bara en gång per besök, och högst fem fel per besök. Besökare utan konto skickar inget.
import { api } from './api/index.js';
import { CHANGES } from './changelog.js';

// Appens version: det högsta versionsnumret i Sedan sist.
const VERSION = CHANGES.map((c) => c.v).filter(Boolean).sort((a, b) => Number(b.split('.')[1]) - Number(a.split('.')[1]))[0] || '?';
const sent = new Set();
let count = 0;
const MAX = 5;

// Sådant som inte är fel i appen: nätet borta, webbläsartillägg, avbrutna hämtningar och våra egna meddelanden
// till användaren ("Skriv något först.") - de har ingen report-flagga.
const IGNORE = /Failed to fetch|Load failed|NetworkError|network error|AbortError|aborted|ResizeObserver loop|Script error\.?$|Kunde inte läsa bilden/i;

const where = () => (location.hash || '#/').replace(/\?.*$/, '').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ':id').slice(0, 120);
function device() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Annat';
  const br = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Annan';
  return `${os} · ${br}${matchMedia('(display-mode: standalone)').matches ? ' · hemskärmsapp' : ''}`;
}

export function reportError(error, kind = 'fel') {
  try {
    const message = String(error?.raw || error?.message || error || '').trim().slice(0, 300);
    if (!message || IGNORE.test(message)) return;
    const key = kind + message;
    if (sent.has(key) || count >= MAX) return;
    sent.add(key); count++;
    // Första raden i stacken med vår egen kod (fil och rad), så att felet går att hitta.
    const at = String(error?.stack || '').split('\n').map((l) => l.trim()).find((l) => /\/js\/[\w/.-]+\.js:\d+/.test(l));
    const file = at ? at.match(/\/js\/[\w/.-]+\.js:\d+(:\d+)?/)[0] : null;
    api.reportError?.({ message, where: where(), detail: [kind, file, device(), 'v' + VERSION].filter(Boolean).join(' · ') }).catch(() => {});
  } catch { /* felrapporten får aldrig själv ställa till det */ }
}

// Fel som ingen fångat: i koden (error) och i det som körs i bakgrunden (unhandledrejection).
addEventListener('error', (e) => {
  if (e.filename && !e.filename.startsWith(location.origin)) return;   // webbläsartillägg och andras skript
  reportError(e.error || e.message, 'fel');
});
addEventListener('unhandledrejection', (e) => reportError(e.reason, 'fel i bakgrunden'));
