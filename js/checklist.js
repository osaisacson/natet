// Startchecklistan för nya användare: syns överst i Notiser (räknas som 1 på klockan tills allt är avbockat).
// Det mesta bockas av av sig självt när man gjort det; allt går också att bocka av för hand.
// Vad man bockat av sparas i webbläsaren, per konto.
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
  const [posts, convs, chats] = await Promise.all([
    api.listPosts({ authorId: me.id, limit: 1 }).catch(() => []),
    api.listConversations?.().catch(() => []) ?? [],
    api.listChats?.().catch(() => []) ?? [],
  ]);
  const auto = {
    plats: !!me.home?.city,
    grupp: (st.adminOf?.size || 0) > 0,
    post: (posts || []).length > 0,
    skriv: (convs || []).length > 0 || (chats || []).length > 0,
  };
  return Object.fromEntries(CHECK_ITEMS.map((k) => [k, !!(auto[k] || manual[k])]));
}
export const checklistShown = (me) => !!me && !me.visitor && Date.now() - new Date(me.created_at) < CHECK_DAYS * 864e5;
// 1 så länge något är kvar (för klockan), annars 0.
export async function checklistBadge(st) {
  if (!checklistShown(st.me)) return 0;
  const d = await checklistDone(st);
  return CHECK_ITEMS.every((k) => d[k]) ? 0 : 1;
}
