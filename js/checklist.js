// Startchecklistan för nya användare: syns överst i Notiser (räknas som 1 på klockan tills allt är avbockat).
// Allt bockas av av sig självt när man gjort det. Zoom och klick på feedback-länken minns webbläsaren (per konto);
// resten läses från det man faktiskt gjort. Listan kan stängas för gott.
import { api } from './api/index.js';

export const CHECK_DAYS = 60;   // hur länge efter att kontot skapats listan visas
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
export async function checklistDone(st) {
  const me = st.me;
  if (!me || me.visitor) return {};
  const manual = read(me.id);
  const adminIds = [...(st.adminOf || [])].slice(0, 5);
  const [posts, convs, chats, groups, feedback] = await Promise.all([
    api.listPosts({ authorId: me.id, limit: 1 }).catch(() => []),
    api.listConversations?.().catch(() => []) ?? [],
    api.listChats?.().catch(() => []) ?? [],
    Promise.all(adminIds.map((id) => api.getGroup(id).catch(() => null))),
    api.getForum('feedback').then((f) => api.listFeedback(f.id)).catch(() => []),
  ]);
  const auto = {
    plats: !!me.home?.city,
    grupp: adminIds.length > 0,
    post: (posts || []).length > 0,
    skriv: (convs || []).length > 0 || (chats || []).length > 0,
    // En grupp man är admin för har en koppling (eller har skickat en kopplingsförfrågan).
    koppling: (groups || []).some((g) => g && ((g.friends || []).length > 0)),
    // Skrivit en tråd eller röstat i n/feedback.
    feedback: (feedback || []).some((t) => t.author_id === me.id || t.my_vote),
  };
  // Det man själv bockat i eller ur gäller före det automatiska.
  return Object.fromEntries(CHECK_ITEMS.map((k) => [k, k in manual ? !!manual[k] : !!auto[k]]));
}
const closedKey = (id) => 'checklista-stangd:' + id;
export function closeChecklist(id) { try { localStorage.setItem(closedKey(id), new Date().toISOString()); } catch { /* ok */ } }
const isClosed = (id) => { try { return !!localStorage.getItem(closedKey(id)); } catch { return false; } };
export const checklistShown = (me) => !!me && !me.visitor && !isClosed(me.id) && Date.now() - new Date(me.created_at) < CHECK_DAYS * 864e5;
// 1 så länge något är kvar (för klockan), annars 0.
export async function checklistBadge(st) {
  if (!checklistShown(st.me)) return 0;
  const d = await checklistDone(st);
  return CHECK_ITEMS.every((k) => d[k]) ? 0 : 1;
}
