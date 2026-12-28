// Startchecklistan (för alla konton, nya som gamla): syns överst i Notiser (räknas som 1 på klockan tills allt är avbockat).
// Allt bockas av av sig självt när man gjort det. Zoom och klick på feedback-länken minns webbläsaren (per konto);
// resten läses från det man faktiskt gjort. Listan kan stängas för gott.
import { api } from './api/index.js';

const key = (id) => 'checklista:' + id;
const read = (id) => { try { return JSON.parse(localStorage.getItem(key(id)) || '{}'); } catch { return {}; } };
export function markCheck(id, k, on = true) {
  if (!id) return;
  try { localStorage.setItem(key(id), JSON.stringify({ ...read(id), [k]: on })); } catch { /* ok */ }
}
// Saker som händer någon annanstans i appen (reglaget, feedback-länken) bockas av härifrån.
export function markCheckFor(me, k) { if (me && !me.visitor) markCheck(me.id, k); }

export const CHECK_ITEMS = ['plats', 'grupp', 'post', 'skriv', 'koppling', 'zoom', 'feedback'];

// Vad som är gjort: { plats: true, ... }. st = appens state (me, adminOf, myGroups).
// Det som en gång blivit gjort hämtas inte igen under besöket.
const doneBefore = { id: null, keys: new Set() };
export async function checklistDone(st) {
  const me = st.me;
  if (!me || me.visitor) return {};
  if (doneBefore.id !== me.id) { doneBefore.id = me.id; doneBefore.keys = new Set(); }
  const manual = read(me.id), before = doneBefore.keys;
  // Det man själv bockat i eller ur gäller före det automatiska, så det behöver inte heller hämtas.
  const ask = (k, fn) => (k in manual || before.has(k) ? before.has(k) : fn().catch(() => false));
  const adminIds = [...(st.adminOf || [])].slice(0, 5);
  const [post, skriv, koppling, feedback] = await Promise.all([
    ask('post', async () => (await api.listPosts({ authorId: me.id, limit: 1 })).length > 0),
    ask('skriv', async () => {
      const [convs, chats] = await Promise.all([api.listConversations().catch(() => []), api.listChats().catch(() => [])]);
      return convs.length > 0 || chats.length > 0;
    }),
    // En grupp man är admin för har en koppling (eller har skickat en kopplingsförfrågan).
    ask('koppling', async () => adminIds.length > 0 && (await api.listFriendships()).some((f) => adminIds.includes(f.group_id))),
    // Skrivit en tråd eller röstat i n/feedback.
    ask('feedback', async () => (await api.listFeedback(null, 'feedback')).some((t) => t.author_id === me.id || t.my_vote)),
  ]);
  const auto = { plats: !!me.home?.city, grupp: adminIds.length > 0, post, skriv, koppling, feedback };
  for (const k of ['post', 'skriv', 'koppling', 'feedback']) if (auto[k]) before.add(k);
  return Object.fromEntries(CHECK_ITEMS.map((k) => [k, k in manual ? !!manual[k] : !!auto[k]]));
}
const closedKey = (id) => 'checklista-stangd:' + id;
export function closeChecklist(id) { try { localStorage.setItem(closedKey(id), new Date().toISOString()); } catch { /* ok */ } }
const isClosed = (id) => { try { return !!localStorage.getItem(closedKey(id)); } catch { return false; } };
export const checklistShown = (me) => !!me && !me.visitor && !isClosed(me.id);
// 1 så länge något är kvar (för klockan), annars 0.
export async function checklistBadge(st) {
  if (!checklistShown(st.me)) return 0;
  // Är något kvar som syns utan att fråga databasen räcker det: siffran är 1.
  const manual = read(st.me.id), left = (k, auto) => !(k in manual ? manual[k] : auto);
  if (CHECK_ITEMS.some((k) => k in manual && !manual[k]) || left('zoom', false) || left('plats', !!st.me.home?.city) || left('grupp', st.adminOf?.size > 0)) return 1;
  const d = await checklistDone(st);
  return CHECK_ITEMS.every((k) => d[k]) ? 0 : 1;
}
