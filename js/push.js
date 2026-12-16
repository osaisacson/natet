// Notiser till telefonen (push) och siffran på appikonen.
import { api } from './api/index.js';
import { VAPID_PUBLIC_KEY } from './config.js';

const urlB64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const OFF = 'push-av';   // man har själv stängt av notiserna i den här webbläsaren
export const pushSupported = () => api.mode === 'supabase' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

export async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(VAPID_PUBLIC_KEY) });
  // Adressen kan höra till ett annat konto som varit inloggat här: hämta då en ny.
  try { await api.savePushSubscription(sub); } catch {
    await sub.unsubscribe();
    await api.savePushSubscription(await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(VAPID_PUBLIC_KEY) }));
  }
  try { localStorage.removeItem(OFF); } catch { /* ok */ }
}
// remember: man stängde av dem själv (annars är det bara en utloggning, och de kommer tillbaka nästa gång man loggar in).
export async function unsubscribePush(remember = true) {
  const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription();
  if (sub) { await api.removePushSubscription(sub.endpoint).catch(() => {}); await sub.unsubscribe(); }
  if (remember) try { localStorage.setItem(OFF, '1'); } catch { /* ok */ }
}
// Varje start: telefonen kan ha bytt eller tappat sin push-adress. Har man redan sagt ja sparas den på nytt, utan att fråga.
let synced = null;
export async function syncPush(me) {
  if (!me || me.visitor) { synced = null; return; }
  if (synced === me.id || !pushSupported() || Notification.permission !== 'granted') return;
  try { if (localStorage.getItem(OFF)) return; } catch { /* ok */ }
  synced = me.id;
  try { await subscribePush(); } catch (e) { synced = null; console.warn('push', e); }
}

// Siffran på appikonen. extra = det som bara webbläsaren vet om (checklistan); sw.js lägger till det när appen är stängd.
// Android har ingen siffra utan visar en prick så länge det finns en notis kvar: är allt läst tas de bort.
export function setIconBadge(n, extra = 0) {
  if ('setAppBadge' in navigator) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  if ('caches' in window) caches.open('badge').then((c) => c.put('/badge-extra', new Response(String(extra)))).catch(() => {});
  if (n - extra <= 0 && 'serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then((r) => r?.getNotifications?.()).then((l) => l?.forEach((x) => x.close())).catch(() => {});
}
