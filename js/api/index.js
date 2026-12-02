// Väljer backend: Supabase om config.js är ifylld, annars demoläge i webbläsaren.
// Lägg till ?demo i adressen för att prova demoläget även när Supabase är inkopplat.
// Båda filerna exporterar samma funktioner, så resten av appen bryr sig inte om vilken som används.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

const demo = new URLSearchParams(location.search).has('demo') || !(SUPABASE_URL && SUPABASE_ANON_KEY);
// Supabase-biblioteket hämtas som en enda fil (i stället för ett tiotal i rad) och bara när det behövs.
function loadScript(src) {
  return new Promise((ok, fail) => {
    if (window.supabase?.createClient) return ok();
    const s = document.querySelector(`script[data-supabase]`) || Object.assign(document.createElement('script'), { src, async: true });
    s.dataset.supabase = '1';
    s.addEventListener('load', () => ok(), { once: true });
    s.addEventListener('error', () => fail(new Error('Kunde inte ladda Supabase')), { once: true });
    if (!s.parentNode) document.head.appendChild(s);
  });
}
if (!demo) await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js');
const mod = demo ? await import('./local.js') : await import('./supabase.js');
// Besökare (utan konto) kan läsa men inte ändra något: allt som skriver något frågar först om ett konto (js/visitor.js).
const WRITE = /^(create|update|delete|add|remove|set|save|send|like|join|leave|pledge|unpledge|vote|comment|apply|decide|mark(?!NotificationsRead)|react|report|request(?!PasswordReset)|accept|toggle|review|revert|editorDelete|upload|follow|unfollow|groupChat|rename|decidePledges)/;
const QUIET = { touch: null, beginVisit: null, settlePledges: null, markNotificationsRead: null, badges: { notifications: 0, messages: 0, todos: 0 },
  myPledges: [], myEndedFundraisers: [], listTodos: [], listNotifications: [], listConversations: [], listChats: [], myAdminRequests: [], myFollows: [], calendarUrl: null };
const WHAT = [[/^like/, 'gilla'], [/^(addComment|commentFeedback|applyForFunding)/, 'kommentera'], [/^(vote|votePoll)/, 'rösta'], [/^(join|addMember)/, 'gå med'],
  [/^(pledge)/, 'stötta'], [/^(send|groupChat|createChat)/, 'skicka meddelanden'], [/^(follow|unfollow)/, 'följa'], [/^(create|upload)/, 'lägga upp något'],
  [/^report/, 'anmäla'], [/^(addToLibrary|toggleMemory)/, 'spara i biblioteket'], [/^react/, 'reagera']];
export const api = new Proxy(mod.api, {
  get(t, k) {
    const f = t[k];
    if (typeof f !== 'function' || !globalThis.visitorMode?.()) return f;
    if (k in QUIET) return async () => QUIET[k];
    if (typeof k === 'string' && WRITE.test(k)) return async () => {
      globalThis.visitorGate?.((WHAT.find(([re]) => re.test(k)) || [0, 'göra det'])[1]);
      throw Object.assign(new Error(''), { silent: true });
    };
    return f.bind(t);
  },
});
