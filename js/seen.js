// Vad man har sett (sparas i telefonen/webbläsaren, inte på kontot):
// - när man senast tittade i varje flik (Flöde, Forum, Marknad …) → en grön prick på fliken när det finns något nytt där
// - hur många kommentarer ett inlägg hade när man senast öppnade det → "· 2 nya" och en grön kant på de nya kommentarerna
const TABS = 'seen-tabs', POSTS = 'seen-posts', MAX_POSTS = 500;
const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}'); } catch { return {}; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* går bra utan */ } };

// När man senast tittade i fliken (null = aldrig på den här enheten).
export function tabSeen(tab) {
  const at = read(TABS)[tab];
  return at ? new Date(at) : null;
}
export function markTab(tab) {
  write(TABS, { ...read(TABS), [tab]: new Date().toISOString() });
}

// { n: antal kommentarer, at: när } senast man öppnade inlägget, eller null.
export function postSeen(id) {
  return read(POSTS)[id] || null;
}
export function markPost(id, n) {
  const all = { ...read(POSTS), [id]: { n, at: new Date().toISOString() } };
  const ids = Object.keys(all);
  if (ids.length > MAX_POSTS) ids.sort((a, b) => all[a].at.localeCompare(all[b].at)).slice(0, ids.length - MAX_POSTS).forEach((k) => delete all[k]);
  write(POSTS, all);
}
// Hur många nya kommentarer sen man öppnade inlägget (0 om man aldrig öppnat det).
export function newComments(p) {
  const s = postSeen(p.id);
  return s ? Math.max(0, (p.comment_count || 0) - s.n) : 0;
}
