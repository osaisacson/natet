// Riktig backend: Supabase (Postgres + inloggning + bildlagring). Se supabase/setup.sql för tabeller och regler.
// Biblioteket laddas av api/index.js som en enda fil (window.supabase).
const { createClient } = window.supabase;
import { SUPABASE_URL, SUPABASE_ANON_KEY, PRINCIPLES_OWNER } from '../config.js';
import { postThemes, financeSummary, visibleInFeed, normalizePostInput, normalizeUrl, geocode, sortCategories, resizeImage, isMoving, tinyPlaceholder, videoFrame, forumSlug, eventColumns, extractTags, asDiscussion, DISCUSSIONS } from '../util.js';

// Kommer man hit via länken i ett "återställ lösenord"-mejl står det type=recovery i adressen.
// Läses av innan Supabase hinner ta bort det.
let recovering = /type=recovery/.test(location.hash);
const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
let meId = null;
let meEditor = false;
let loaded = null;   // { id, at }: när profilen senast hämtades
let linkError = null;

// Länken i vårt eget återställningsmejl pekar direkt på appen: ?token_hash=…&type=recovery
// (att länka till appens egen adress i stället för supabase.co gör att mejlet ser mindre misstänkt ut).
const qp = new URLSearchParams(location.search);
if (qp.get('token_hash') && qp.get('type') === 'recovery') {
  const { error } = await sb.auth.verifyOtp({ token_hash: qp.get('token_hash'), type: 'recovery' });
  history.replaceState(null, '', location.pathname);
  if (error) linkError = 'Länken har gått ut eller redan använts. Be om en ny.';
  else recovering = true;
}

const ok = ({ data, error }) => {
  if (!error) return data;
  const e = new Error(translate(error.message));
  // Oväntade fel från databasen rapporteras automatiskt (errors.js). Inte våra egna meddelanden (raise exception,
  // kod P0001), saknad behörighet, inloggning eller för många försök - de visas bara för användaren.
  e.raw = error.message;
  e.report = error.code !== 'P0001' && !/row-level security|Invalid login|already registered|not confirmed|JWT|rate limit|duplicate key/i.test(error.message || '');
  throw e;
};
function translate(msg) {
  if (/Invalid login credentials/i.test(msg)) return 'Fel e-post eller lösenord.';
  if (/already registered/i.test(msg)) return 'Det finns redan ett konto med den e-postadressen.';
  if (/Email not confirmed/i.test(msg)) return 'Bekräfta din e-post först (kolla inkorgen).';
  if (/row-level security/i.test(msg)) return 'Du har inte behörighet att göra det.';
  if (/Password should be/i.test(msg)) return 'Lösenordet måste vara minst 6 tecken.';
  return msg;
}
function needMe() { if (!meId) throw new Error('Du är inte inloggad.'); return meId; }
// Bilder i anonyma inlägg läggs i mappen anon/ - ens egen mapp har ens id i namnet.
const mediaDir = () => needMe();
// Mina anonyma inlägg (bara jag kan läsa vilka de är). Hämtas en gång per inloggning.
let myAnon = null;
async function loadMyAnon() {
  if (!meId) return new Set();
  myAnon ||= sb.from('post_owners').select('post_id').eq('user_id', meId).then((r) => new Set((r.data || []).map((x) => x.post_id)), () => new Set());
  return myAnon;
}
let myAnonSet = new Set();

// Videor laddas upp som de är (ingen omkodning i webbläsaren). Supabase tar emot högst 50 MB per fil.
const VIDEO_MAX = 50 * 1024 * 1024;
async function uploadVideo(file, dir = mediaDir()) {
  if (file.size > VIDEO_MAX) throw new Error('Videon är för stor - högst 50 MB. Korta den eller spela in i lägre kvalitet.');
  const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  const path = `${dir}/${crypto.randomUUID()}.${ext}`;
  ok(await sb.storage.from('media').upload(path, file, { contentType: file.type || 'video/mp4', cacheControl: '31536000' }));
  return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
}
// Märker vilka författare som är verifierade medlemmar i inläggets grupp.
// Verifierad = verifierad medlem i inläggets grupp, eller med i Redaktionen (som alltid är verifierad).
const readUpTo = new Map();   // samtal → senaste meddelandet vi markerat som läst
// Vilka som är verifierade i en grupp och vad grupper heter ändras sällan: det sparas i fem minuter, så att
// varje ny omgång inlägg inte behöver fråga databasen igen. Frågorna som behövs går samtidigt, inte efter varandra.
const VERIFIED_TTL = 5 * 60 * 1000;
const verifiedIn = new Map();   // grupp → { at, users: Set }
const groupNames = new Map();   // grupp → namn
async function markVerified(posts) {
  if (!posts.length) return posts;
  const now = Date.now();
  const gids = [...new Set(posts.map((p) => p.group_id).filter(Boolean))].filter((g) => !(now - (verifiedIn.get(g)?.at || 0) < VERIFIED_TTL));
  // Namnen på andra grupper ett inlägg är synligt för ("Syns bara för gruppen, X").
  const other = [...new Set(posts.flatMap((p) => (p.visible_to || []).filter((g) => g !== p.group_id)))].filter((g) => !groupNames.has(g));
  await Promise.all([
    markAnon(posts),
    gids.length && sb.from('group_members').select('group_id, user_id').in('group_id', gids).eq('verified', true).then((r) => {
      const rows = ok(r);
      for (const g of gids) verifiedIn.set(g, { at: now, users: new Set() });
      for (const x of rows) verifiedIn.get(x.group_id).users.add(x.user_id);
    }),
    other.length && sb.from('groups').select('id, name').in('id', other).then((r) => { for (const g of ok(r)) groupNames.set(g.id, g.name); }),
  ]);
  for (const p of posts) {
    p.author_verified = !!p.group_id && !!verifiedIn.get(p.group_id)?.users.has(p.author_id);
    if (p.visible_to?.length) p.visible_names = p.visible_to.filter((g) => g !== p.group_id).map((g) => groupNames.get(g)).filter(Boolean);
  }
  return posts;
}
// När någon blir verifierad (eller inte längre är det) ska det synas direkt.
const forgetVerified = (groupId) => { if (groupId) verifiedIn.delete(groupId); else verifiedIn.clear(); };
// Filnamnen är unika och ändras aldrig - därför får webbläsaren spara bilderna i ett år.
const FOREVER = '31536000';
async function upload(file, max = 1280) {
  const blob = await resizeImage(file, max);
  const path = `${needMe()}/${crypto.randomUUID()}.jpg`;
  ok(await sb.storage.from('media').upload(path, blob, { contentType: 'image/jpeg', cacheControl: FOREVER }));
  return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
}
// Bilder i inlägg: en stor (1280 px), en liten (640 px) för mindre skärmar och en suddig förhandsbild som visas direkt.
async function uploadPostImage(file, dir = mediaDir()) {
  const id = crypto.randomUUID();
  // En rörlig bild sparas orörd; bara miniatyren är en stillbild.
  const moving = await isMoving(file);
  const [big, small] = await Promise.all([moving ? file : resizeImage(file, 1280, 0.8), resizeImage(file, 640, 0.74)]);
  const put = async (name, blob) => { ok(await sb.storage.from('media').upload(`${dir}/${name}`, blob, { contentType: blob.type || 'image/jpeg', cacheControl: FOREVER })); return sb.storage.from('media').getPublicUrl(`${dir}/${name}`).data.publicUrl; };
  const [image_url, thumb_url] = await Promise.all([put(`${id}.${moving ? file.type.slice(6) : 'jpg'}`, big), put(`${id}-640.jpg`, small)]);
  const local = URL.createObjectURL(small);
  const placeholder = await tinyPlaceholder(local).catch(() => null);
  URL.revokeObjectURL(local);
  return { image_url, thumb_url, placeholder };
}

// Videons miniatyrbild: en bild ur videon, 640 px, plus den suddiga förhandsbilden. Misslyckas det får videon ingen
// miniatyr (då visas videons första bild i rutnätet i stället).
async function uploadVideoThumb(file, dir = mediaDir()) {
  const frame = await videoFrame(file, 640, 0.74);
  if (!frame) return { thumb_url: null, placeholder: null };
  try {
    const path = `${dir}/${crypto.randomUUID()}-640.jpg`;
    ok(await sb.storage.from('media').upload(path, frame, { contentType: 'image/jpeg', cacheControl: FOREVER }));
    const local = URL.createObjectURL(frame);
    const placeholder = await tinyPlaceholder(local).catch(() => null);
    URL.revokeObjectURL(local);
    return { thumb_url: sb.storage.from('media').getPublicUrl(path).data.publicUrl, placeholder };
  } catch { return { thumb_url: null, placeholder: null }; }
}

const PROFILE = 'id,name,avatar_url';
const POST_SELECT = `*, author:profiles!posts_author_id_fkey(${PROFILE}), group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked), slides:post_slides(id,position,image_url,thumb_url,placeholder,text,media_type), post_likes(user_id), comments(id,applied_amount,status,body,created_at,parent_id,author:profiles!comments_author_id_fkey(id,name),group:groups(id,name)), memory_votes(user_id,theme,themes,created_at), event_rsvps(user_id,status)`;

// Anonyma inlägg: ingen författare syns. Mina egna märks anon_mine (så att jag kan ändra och ta bort dem).
async function markAnon(posts) {
  if (!posts.some((p) => p.anonymous)) return posts;
  myAnonSet = await loadMyAnon();
  for (const p of posts) if (p.anonymous) p.anon_mine = myAnonSet.has(p.id);
  return posts;
}
const ANON_AUTHOR = { id: null, name: 'Anonym', avatar_url: null, anonymous: true };
function shapePost(p) {
  if (p.anonymous) p = { ...p, author: ANON_AUTHOR, author_id: null, group: null, group_id: null };
  const cs = p.comments || [];
  const { comments, ...rest } = p;
  const votes = p.memory_votes || [];
  const first = cs.filter((c) => !c.parent_id).sort((a, b) => a.created_at.localeCompare(b.created_at))[0];
  return {
    ...rest, slides: (p.slides || []).sort((a, b) => a.position - b.position), comment_count: cs.length, finance: financeSummary(p, cs),
    first_comment: first ? { body: first.body, author: first.author, group: first.group } : null,
    memory_votes: undefined,
    memory_themes: postThemes(p, votes),
    rsvp_interested: (p.event_rsvps || []).filter((r) => r.status === 'interested').length,
    rsvp_going: (p.event_rsvps || []).filter((r) => r.status === 'going').length,
    rsvp_mine: (p.event_rsvps || []).find((r) => r.user_id === meId)?.status || null, event_rsvps: undefined,
    like_count: (p.post_likes || []).length, liked: (p.post_likes || []).some((l) => l.user_id === meId), post_likes: undefined,
  };
}
// Inläggets egen plats används bara när det saknar grupp.
const placeCols = (v) => ({ country: v.place?.country ?? null, region: v.place?.region ?? null, city: v.place?.city ?? null, postcode: v.place?.postcode ?? null });
// Poäng = upp minus ner; min röst följer med.
// Avsändare och "bara gruppen" - samma val som för inlägg (js/audience.js).
// Ett samtal (n/namn) har också en plats (avsändarens); en tråd ärver samtalets plats men kan publiceras som gruppen.
const forumAudience = (a) => ({ group_id: a.groupId || null, country: a.place?.country || null, region: a.place?.region || null, city: a.place?.city || null,
  postcode: a.place?.postcode || null, visible_to: a.visibleTo?.length ? a.visibleTo : null });
const threadAudience = (a) => ({ group_id: a.groupId || null, as_group: !!(a.asGroup && a.groupId), country: a.place?.country || null, region: a.place?.region || null, city: a.place?.city || null,
  postcode: a.place?.postcode || null, visible_to: a.visibleTo?.length ? a.visibleTo : null });
const shapeFeedback = ({ feedback_votes: v = [], feedback_comments: c = [], ...f }) => ({
  ...f, score: v.reduce((n, x) => n + x.value, 0), ups: v.filter((x) => x.value > 0).length, downs: v.filter((x) => x.value < 0).length,
  my_vote: v.find((x) => x.user_id === meId)?.value || 0, comment_count: c[0]?.count ?? 0,
});
const place = ({ country, region, city }) => ({ country: (country || '').trim() || null, region: (region || '').trim() || null, city: (city || '').trim() || null });
// Plats + adress + kartposition (slås upp automatiskt).
const cleanHome = (h) => ({ country: (h.country || '').trim() || null, region: (h.region || '').trim() || null, city: (h.city || '').trim() || null,
  postcode: (h.postcode || '').trim() || null, district: h.district || null });
// Någons plats, bara om personen godkänt att den visas (den egna går alltid att läsa, även när den inte visas).
const shownHome = (h) => { const x = Array.isArray(h) ? h[0] : h; return x?.shown_at ? cleanHome(x) : null; };
async function located({ country, region, city, address, postcode, lat, lng }) {
  const p = { ...place({ country, region, city }), address: (address || '').trim() || null,
    // Postnumret (för stadsdelen) tas ur adressen om det inte valts ur adresslistan.
    postcode: (postcode || '').trim() || (String(address || '').match(/\b\d{3} ?\d{2}\b/) || [null])[0]?.replace(/^(\d{3})(\d{2})$/, '$1 $2') || null };
  const pos = lat != null && lng != null ? { lat, lng } : await geocode(p);   // vald adress har redan en position
  return { ...p, lat: pos?.lat ?? null, lng: pos?.lng ?? null };
}
async function ensureCategories(cats) {
  if (cats.length) ok(await sb.from('categories').upsert(cats.map((name) => ({ name })), { onConflict: 'name', ignoreDuplicates: true }));
}
// Bilderna och videorna laddas upp samtidigt (inte en i taget), och raderna skrivs i ett enda anrop.
const isVideo = (s) => (s.file ? s.file.type.startsWith('video/') : s.media_type === 'video');
async function slideMedia(s, dir) {
  if (!s.file) return { image_url: s.image_url, thumb_url: s.thumb_url ?? null, placeholder: s.placeholder ?? null };
  if (isVideo(s)) { const [image_url, thumb] = await Promise.all([uploadVideo(s.file, dir), uploadVideoThumb(s.file, dir)]); return { image_url, ...thumb }; }
  return uploadPostImage(s.file, dir);
}
// Högst tre åt gången, så att telefonen inte behöver hålla många stora bilder i minnet samtidigt.
async function uploadSlides(slides, anon = false) {
  const dir = anon ? 'anon' : needMe(), out = new Array(slides.length);
  let next = 0;
  const worker = async () => { while (next < slides.length) { const i = next++; out[i] = await slideMedia(slides[i], dir); } };
  await Promise.all(Array.from({ length: Math.min(3, slides.length) }, worker));
  return out;
}
const slideRow = (postId, s, i, media) => ({ post_id: postId, position: i, text: (s.text || '').trim(), media_type: isVideo(s) ? 'video' : 'image', ...media });
async function writeSlides(postId, slides, anon = false, { isNew = false, uploaded = null } = {}) {
  const keep = slides.filter((s) => s.id).map((s) => s.id);
  let del = null;
  if (!isNew) { del = sb.from('post_slides').delete().eq('post_id', postId); if (keep.length) del = del.not('id', 'in', `(${keep.join(',')})`); }
  // Gamla bilder tas bort medan de nya laddas upp - men innan de nya raderna skrivs.
  const [, medias] = await Promise.all([del && del.then(ok), uploaded || uploadSlides(slides, anon)]);
  const rows = slides.map((s, i) => slideRow(postId, s, i, medias[i]));
  const fresh = rows.filter((_, i) => !slides[i].id);
  await Promise.all([
    ...slides.map((s, i) => s.id && sb.from('post_slides').update(rows[i]).eq('id', s.id).then(ok)),
    fresh.length && sb.from('post_slides').insert(fresh).then(ok),
  ]);
}

// Bilder och filer i meddelanden: privat lagring, tas bort 24 timmar efter att mottagaren sett dem.
// Bilder krymps först (som i inlägg). Länkarna gäller en timme åt gången.
async function uploadMessageFiles(files) {
  const out = [];
  for (const f of files) {
    if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} är för stor - högst 10 MB.`);
    const image = /^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(f.type) && !/gif$/i.test(f.type);
    const blob = image ? await resizeImage(f, 1600, 0.82) : f;
    const name = (image ? f.name.replace(/\.[^.]+$/, '') + '.jpg' : f.name).replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-100) || 'fil';
    const path = `${needMe()}/${crypto.randomUUID()}/${name}`;
    ok(await sb.storage.from('meddelanden').upload(path, blob, { contentType: image ? 'image/jpeg' : f.type || 'application/octet-stream' }));
    out.push({ path, name: image ? name : f.name.slice(0, 200), size: blob.size, mime: image ? 'image/jpeg' : f.type || null });
  }
  return out;
}
async function withFiles(msgs) {
  const paths = msgs.flatMap((m) => (m.files || []).filter((f) => !f.deleted_at).map((f) => f.path));
  if (paths.length) {
    const { data } = await sb.storage.from('meddelanden').createSignedUrls(paths, 3600);
    const urls = Object.fromEntries((data || []).filter((d) => d.signedUrl).map((d) => [d.path, d.signedUrl]));
    for (const m of msgs) for (const f of m.files || []) f.url = urls[f.path] || null;
  }
  return msgs;
}

export const api = {
  mode: 'supabase',

  // ---- Konto ----
  onAuthChange(cb) {
    // Supabase rekommenderar att inte göra egna anrop direkt i den här callbacken.
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') recovering = true;
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED', 'PASSWORD_RECOVERY'].includes(event)) setTimeout(() => {
        // Supabase säger "inloggad" också vid start och varje gång man kommer tillbaka till fliken. Är det samma person
        // och allt nyss hämtats behövs det inte en gång till.
        if (event === 'SIGNED_IN' && loaded && loaded.id === session?.user?.id && Date.now() - loaded.at < 2 * 60 * 1000) return;
        cb();
      }, 0);
    });
    return () => data.subscription.unsubscribe();
  },
  // Vem som är inloggad, enligt webbläsaren (ingen fråga till databasen om inloggningen inte behöver förnyas).
  async signedIn() {
    const { data: { session } } = await sb.auth.getSession();
    const id = session?.user?.id ?? null;
    if (id !== meId) { meId = id; myAnon = null; myAnonSet = new Set(); }
    return meId;
  },
  async getMe() {
    const { data: { session } } = await sb.auth.getSession();
    meId = session?.user?.id ?? null; myAnon = null; myAnonSet = new Set();
    loaded = meId && { id: meId, at: Date.now() };
    if (!meId) return null;
    const [me, home, editor] = await Promise.all([
      sb.from('profiles').select('*').eq('id', meId).maybeSingle().then(ok).catch((e) => { loaded = null; throw e; }),
      sb.from('home_places').select('*').eq('user_id', meId).maybeSingle().then((r) => r.data ?? null, () => null),
      sb.from('editors').select('user_id, accepted_at').eq('user_id', meId).maybeSingle().then((r) => r.data, () => null),
    ]);
    meEditor = !!editor?.accepted_at;
    // Inbjuden till Redaktionen men inte godkänt än: räknas inte som Redaktionen förrän man godkänt.
    return me && { ...me, home: home && cleanHome(home), show_place: !!home?.shown_at, understood: !!session.user.user_metadata?.understood, is_editor: meEditor, editor_invited: !!editor && !editor.accepted_at };
  },
  async signUp({ email, password, name, nickname, avatarFile, home, showPlace = false }) {
    if (!name.trim()) throw new Error('Skriv ditt namn.');
    // Platsen följer med kontot och sparas av databasen när kontot skapas (även om e-posten måste bekräftas först).
    const data = ok(await sb.auth.signUp({ email: email.trim(), password, options: { data: { name: name.trim(), nickname: (nickname || '').trim(), home: home ? cleanHome(home) : null, show_place: !!showPlace, understood: true } } }));
    if (!data.session) return { needsConfirmation: true };
    meId = data.user.id; myAnon = null; myAnonSet = new Set();
    if (avatarFile) await api.updateProfile({ avatarFile });
    return { needsConfirmation: false };
  },
  // Kryssat i att Nätet är under utveckling (sparas på kontot, så att man bara får frågan en gång).
  async confirmUnderstood() { ok(await sb.auth.updateUser({ data: { understood: true } })); },
  async signIn({ email, password }) { ok(await sb.auth.signInWithPassword({ email: email.trim(), password })); },
  // Har inloggningen redan gått ut hos Supabase svarar servern "Session not found" och biblioteket låter då
  // inloggningen ligga kvar i webbläsaren - man kom inte ut. Därför tas den alltid bort här i webbläsaren också.
  async signOut() {
    try { localStorage.removeItem('feed-cache-' + this.mode); } catch { /* ok */ }
    try { await sb.auth.signOut(); } catch { /* tas bort nedan */ }
    if ((await sb.auth.getSession()).data.session) await sb.auth.signOut({ scope: 'local' }).catch(() => {});
    meId = null; myAnon = null; myAnonSet = new Set();
  },
  // Från Googles egen knapp: Google ger en signerad biljett (ID-token) som Supabase byter mot en inloggning.
  async signInWithGoogleToken(token, nonce) { ok(await sb.auth.signInWithIdToken({ provider: 'google', token, nonce })); },
  async signInWithProvider(provider) {
    ok(await sb.auth.signInWithOAuth({ provider, options: { redirectTo: location.origin + '/' } }));
  },
  isRecovering() { return recovering; },
  takeLinkError() { const e = linkError; linkError = null; return e; },
  async requestPasswordReset(email) {
    if (!/^\S+@\S+\.\S+$/.test((email || '').trim())) throw new Error('Ange din e-postadress.');
    ok(await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + '/' }));
  },
  async setNewPassword(password) {
    if ((password || '').length < 6) throw new Error('Lösenordet måste vara minst 6 tecken.');
    ok(await sb.auth.updateUser({ password }));
    recovering = false;
  },
  async touch() { if (meId) await sb.rpc('touch'); },
  // Börjar ett besök (om man varit borta mer än 30 min) och svarar när man var här förra gången.
  async beginVisit() { if (!meId) return null; return ok(await sb.rpc('begin_visit')); },
  async updateProfile({ name, nickname, bio, avatarFile, home, showPlace }) {
    // shown_at: när man godkände att platsen visas för andra. Tomt = bara man själv kan läsa den.
    const shown = showPlace === undefined ? {} : { shown_at: showPlace ? new Date().toISOString() : null };
    if (home) ok(await sb.from('home_places').upsert({ user_id: needMe(), ...cleanHome(home), ...shown, updated_at: new Date().toISOString() }));
    else if (showPlace !== undefined) ok(await sb.from('home_places').update(shown).eq('user_id', needMe()));
    const patch = {};
    if (name?.trim()) patch.name = name.trim();
    if (nickname !== undefined) patch.nickname = nickname.trim() || null;
    if (bio !== undefined) patch.bio = bio.trim().slice(0, 600) || null;
    if (avatarFile) patch.avatar_url = await upload(avatarFile, 400);
    if (Object.keys(patch).length) ok(await sb.from('profiles').update(patch).eq('id', needMe()));
  },

  // ---- Personer ----
  async listUsers(q = '') {
    // Platsen följer med för dem som godkänt det. Besökare utan konto får den inte (reglerna i databasen).
    let query = sb.from('profiles').select(PROFILE + ',tags' + (meId ? ',home:home_places(*)' : '')).order('name');
    if (q.trim()) query = query.ilike('name', `%${q.trim()}%`);
    return ok(await query).map((u) => ({ ...u, home: shownHome(u.home) }));
  },
  async getUser(id) {
    const [pr, er] = await Promise.all([
      sb.from('profiles').select(`${PROFILE}, ${meId ? 'home:home_places(*), ' : ''}handle, nickname, bio, created_at, group_members!group_members_user_id_fkey(role, verified, group:groups(id,name,avatar_url,verified_at,speaks_verified_at,locked,actor))`).eq('id', id).single(),
      sb.from('editors').select('accepted_at').eq('user_id', id),
    ]);
    const { group_members, ...rest } = ok(pr);
    const ed = ok(er)[0];
    const editor = !!ed?.accepted_at;
    return { ...rest, home: shownHome(rest.home), is_editor: editor, editor_invited: !!ed && !ed.accepted_at, groups: group_members.map((m) => ({ ...m.group, role: m.role, member_verified: m.verified })),
      verified_in: group_members.filter((m) => m.verified).map((m) => m.group?.name).filter(Boolean) };
  },

  // ---- Grupper ----
  async listPlaces() { return ok(await sb.rpc('group_places')); },
  async listContentPlaces() { return ok(await sb.rpc('content_places')); },
  async listCountries() { return ok(await sb.rpc('available_countries')).map((r) => r.country); },
  async listGroups(q = '') {
    let query = sb.from('groups').select('*, group_members(user_id)').order('last_activity_at', { ascending: false });
    if (q.trim()) query = query.or(`name.ilike.%${q.trim()}%,description.ilike.%${q.trim()}%,city.ilike.%${q.trim()}%,region.ilike.%${q.trim()}%,country.ilike.%${q.trim()}%`);
    return ok(await query).map(({ group_members, ...g }) => ({ ...g, member_count: group_members.length, member_ids: group_members.map((m) => m.user_id), is_member: group_members.some((m) => m.user_id === meId) }));
  },
  async myGroups() {
    const rows = ok(await sb.from('group_members').select('role, verified, group:groups(id,name,avatar_url,city,region,country,postcode,locked,verified_at,speaks_verified_at)').eq('user_id', needMe()));
    return rows.map((r) => ({ ...r.group, role: r.role, verified: !!r.verified })).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  },
  // natet.org/namn: vem eller vilken grupp namnet hör till (personer och grupper delar namnen).
  async resolveHandle(h) {
    const [g, u] = await Promise.all(['groups', 'profiles'].map((t) => sb.from(t).select('id').eq('handle', h).maybeSingle().then(ok)));
    if (g) return { type: 'group', id: g.id };
    return u ? { type: 'user', id: u.id } : null;
  },
  async getGroup(id) {
    const g = ok(await sb.from('groups').select(`*, group_members(role, joined_at, verified, user:profiles!group_members_user_id_fkey(${PROFILE})), highlights(*), friends:group_friends!group_friends_group_id_fkey(created_at, friend:groups!group_friends_friend_id_fkey(id,name,avatar_url,actor,self_type,verified_at,speaks_verified_at,locked)), fans:group_friends!group_friends_friend_id_fkey(created_at, group:groups!group_friends_group_id_fkey(id,name,avatar_url,actor,self_type,verified_at,speaks_verified_at,locked))`).eq('id', id).single());
    const { group_members, highlights, friends = [], fans = [], ...rest } = g;
    const back = new Set(fans.map((f) => f.group?.id));
    const mine = new Set(friends.map((f) => f.friend?.id));
    return {
      ...rest,
      members: group_members.sort((a, b) => (a.role === b.role ? a.joined_at.localeCompare(b.joined_at) : a.role === 'admin' ? -1 : 1)),
      highlights: highlights.sort((a, b) => a.created_at.localeCompare(b.created_at)),
      // Vänner gruppen valt; verified = bekräftad från båda hållen. requests = grupper som valt den här men inte bekräftats.
      friends: friends.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((f) => f.friend && { ...f.friend, verified: back.has(f.friend.id) }).filter(Boolean),
      friendRequests: fans.map((f) => f.group && { ...f.group, requested_at: f.created_at }).filter((x) => x && !mine.has(x.id)),
    };
  },
  async createGroup({ name, description, homepage, country, region, city, address, postcode, lat, lng, selfType = null, adminTerms = false, avatarFile }) {
    if (!name?.trim()) throw new Error('Ge gruppen ett namn.');
    if (!adminTerms) throw new Error('Bekräfta att du blir gruppens admin.');
    const url = normalizeUrl(homepage);
    const avatar_url = avatarFile ? await upload(avatarFile, 400) : null;
    return ok(await sb.from('groups').insert({ name: name.trim(), description: (description || '').trim(), homepage: url, ...(await located({ country, region, city, address, postcode, lat, lng })), avatar_url, created_by: needMe(), self_type: selfType, admin_terms_at: new Date().toISOString() }).select().single());
  },
  async updateGroup(id, { name, description, homepage, country, region, city, address, postcode, lat, lng, selfType, avatarFile, friendsEnabled }) {
    const patch = {};
    if (friendsEnabled !== undefined) patch.friends_enabled = !!friendsEnabled;
    if (selfType !== undefined) patch.self_type = selfType || null;
    if (name?.trim()) patch.name = name.trim();
    if (description !== undefined) patch.description = description.trim();
    if (homepage !== undefined) patch.homepage = normalizeUrl(homepage);
    if (country !== undefined) Object.assign(patch, await located({ country, region, city, address, postcode, lat, lng }));
    if (avatarFile) patch.avatar_url = await upload(avatarFile, 400);
    ok(await sb.from('groups').update(patch).eq('id', id));
  },
  // Vänner: en grupps admins väljer andra grupper och aktörer. Alla vänskaper (för nätverksgrafen).
  async setFriend(groupId, friendId, on) {
    if (on) { const { error } = await sb.from('group_friends').insert({ group_id: groupId, friend_id: friendId, created_by: needMe() }); if (error && error.code !== '23505') throw new Error(translate(error.message)); }
    else ok(await sb.from('group_friends').delete().eq('group_id', groupId).eq('friend_id', friendId));
  },
  // Neka en kopplingsförfrågan: den tas bort, utan notis till den andra gruppen.
  async declineFriend(groupId, fromId) { ok(await sb.rpc('decline_group_friend', { p_group: groupId, p_from: fromId })); },
  async listFriendships() { return ok(await sb.from('group_friends').select('group_id, friend_id')); },
  // Gruppadmin: medlemmar att verifiera i de grupper man är admin för (en rad per grupp i notiserna).
  async adminGroupsTodo(known = null) {
    if (!meId) return [];
    const mine = known || ok(await sb.from('group_members').select('group:groups(id,name,avatar_url,locked)').eq('user_id', meId).eq('role', 'admin')).map((r) => r.group).filter(Boolean);   // även Redaktionen, så kopplingsförfrågningar syns
    if (!mine.length) return [];
    const ids = mine.map((g) => g.id);
    const [rows, incoming, outgoing] = await Promise.all([
      sb.from('group_members').select('group_id').in('group_id', ids).eq('verified', false).neq('role', 'admin').then(ok),
      sb.from('group_friends').select('group_id, friend_id').in('friend_id', ids).then(ok),
      sb.from('group_friends').select('group_id, friend_id').in('group_id', ids).then(ok),
    ]);
    const has = new Set(outgoing.map((r) => r.group_id + r.friend_id));
    return mine.map((g) => ({ ...g, toVerify: rows.filter((r) => r.group_id === g.id).length,
      friendRequests: incoming.filter((r) => r.friend_id === g.id && !has.has(g.id + r.group_id)).length })).sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  },
  // Gruppadmins gemensamma: historik och kommentarer i trådar.
  async groupAdminBoard(groupId) {
    const [log, notes] = await Promise.all([
      sb.from('group_admin_log').select(`*, actor:profiles!group_admin_log_actor_id_fkey(${PROFILE})`).eq('group_id', groupId).order('created_at').limit(300).then(ok),
      sb.from('group_admin_notes').select(`*, author:profiles!group_admin_notes_author_id_fkey(${PROFILE})`).eq('group_id', groupId).order('created_at').then(ok),
    ]);
    // Vem eller vilken grupp raderna gäller (target_id kan vara en person eller en grupp).
    const ids = [...new Set(log.map((x) => x.target_id).filter(Boolean))];
    const targets = {};
    if (ids.length) {
      const [ps, gs] = await Promise.all([sb.from('profiles').select(PROFILE).in('id', ids).then(ok), sb.from('groups').select('id, name, avatar_url, verified_at, actor').in('id', ids).then(ok)]);
      for (const p of ps) targets[p.id] = { type: 'person', ...p };
      for (const g of gs) targets[g.id] = { type: 'group', ...g };
    }
    return { log, notes, targets };
  },
  async addGroupAdminNote(groupId, body, parentId = null, aboutId = null) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('group_admin_notes').insert({ group_id: groupId, parent_id: parentId, body: body.trim(), author_id: needMe(), ...(aboutId ? { about_id: aboutId } : {}) }));
  },
  async updateGroupAdminNote(id, body) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('group_admin_notes').update({ body: body.trim() }).eq('id', id));
  },
  async deleteGroupAdminNote(id) { ok(await sb.from('group_admin_notes').delete().eq('id', id)); },
  async deleteGroup(id) {
    // Gruppens inlägg tas bort först (annars blir de kvar som personliga inlägg).
    ok(await sb.from('posts').delete().eq('group_id', id));
    const rows = ok(await sb.from('groups').delete().eq('id', id).select('id'));
    if (!rows.length) throw new Error('Bara gruppens admins kan ta bort gruppen.');
  },
  async joinGroup(id) { ok(await sb.from('group_members').insert({ group_id: id, user_id: needMe() })); },
  async leaveGroup(id) { ok(await sb.from('group_members').delete().eq('group_id', id).eq('user_id', needMe())); },
  async setMemberRole(gid, uid, role) { ok(await sb.from('group_members').update({ role }).eq('group_id', gid).eq('user_id', uid)); },
  async addMember(gid, uid) { ok(await sb.rpc('add_member', { p_group: gid, p_user: uid })); },
  async removeMember(gid, uid) { ok(await sb.from('group_members').delete().eq('group_id', gid).eq('user_id', uid)); },
  async saveHighlight(gid, { id, title, description, post_ids, cover_slide_id = null }) {
    if (!title?.trim()) throw new Error('Ge projektet ett namn.');
    const row = { title: title.trim(), description: (description || '').trim() || null, post_ids, cover_slide_id };
    if (id) ok(await sb.from('highlights').update(row).eq('id', id));
    else ok(await sb.from('highlights').insert({ group_id: gid, ...row }));
  },
  async deleteHighlight(id) { ok(await sb.from('highlights').delete().eq('id', id)); },

  // ---- Inlägg ----
  async listCategories() { return sortCategories(ok(await sb.from('categories').select('name')).map((c) => c.name)); },
  async listPosts({ kind = null, tag = null, groupId = null, authorId = null, q = '', feed = false, before = null, limit = 200 } = {}) {
    let query = sb.from('posts').select(POST_SELECT).order('created_at', { ascending: false }).limit(limit);
    if (before) query = query.lt('created_at', before);
    if (kind) query = query.eq('kind', kind);
    if (tag) query = query.contains('categories', [tag]);
    if (groupId) query = query.eq('group_id', groupId);
    if (authorId) query = query.eq('author_id', authorId);
    if (q.trim()) query = query.ilike('caption', `%${q.trim()}%`);
    const ps = await markVerified(ok(await query).map(shapePost));
    return feed ? ps.filter(visibleInFeed) : ps;
  },
  async getPost(id) {
    // Inlägget och kommentarerna hämtas samtidigt; sedan utbetalningar och verifieringar, också samtidigt.
    const [pr, cr] = await Promise.all([
      sb.from('posts').select(POST_SELECT).eq('id', id).maybeSingle(),
      sb.from('comments').select(`*, author:profiles!comments_author_id_fkey(${PROFILE}), group:groups(id,name,avatar_url), comment_likes(user_id)`).eq('post_id', id).order('created_at'),
    ]);
    const p = ok(pr), comments = ok(cr);
    if (!p) throw new Error('Inlägget finns inte (längre).');
    const ids = comments.filter((c) => c.status).map((c) => c.id);
    const [payouts, [post]] = await Promise.all([
      ids.length ? sb.from('payouts').select('*').in('comment_id', ids).then(ok) : [],
      markVerified([shapePost(p)]),
    ]);
    const byId = Object.fromEntries(payouts.map((x) => [x.comment_id, x.details]));
    return { ...post, comments: comments.map(({ comment_likes: cl = [], ...c }) => ({ ...c, payout: byId[c.id] ?? null, like_count: cl.length, liked: cl.some((l) => l.user_id === meId) })) };
  },
  async createPost(input) {
    const v = normalizePostInput(input);
    const anon = !!v.anonymous;
    needMe();
    // Bilderna börjar laddas upp, kategorierna sparas och inlägget skrivs - allt på en gång.
    const uploading = uploadSlides(v.slides, anon);
    uploading.catch(() => {});
    const [, pr] = await Promise.all([ensureCategories(v.categories), sb.from('posts').insert({
      author_id: anon ? null : meId, anonymous: anon, group_id: anon ? null : v.groupId, as_group: anon ? false : v.asGroup, visible_to: v.visibleTo?.length ? v.visibleTo : null, title: v.title, stance: v.stance, amount: v.amount, deadline: v.deadline, unit: v.unit, quantity: v.quantity, swish: v.swish, swish_name: v.swishName, ...placeCols(v), caption: v.caption, kind: v.kind, is_resource: v.isResource, categories: v.categories,
      space_functions: v.space?.functions || [], space_cost: v.space?.cost ?? null, space_price: v.space?.price ?? null, ...eventColumns(v.event),
      fin_total: v.finance?.total ?? null, fin_mode: v.finance?.mode ?? null, fin_expires_at: v.finance?.expiresAt ?? null,
    }).select('id').single()]);
    const post = ok(pr);
    if (anon) { myAnon = null; myAnonSet.add(post.id); }
    await writeSlides(post.id, v.slides, anon, { isNew: true, uploaded: uploading });
    return post.id;
  },
  async updatePost(id, input) {
    const v = normalizePostInput(input);
    await ensureCategories(v.categories);
    const current = ok(await sb.from('posts').select('fin_total, anonymous').eq('id', id).single());
    if (current.fin_total != null && !v.finance) throw new Error('Ett finansieringsinlägg kan inte byta typ. Stäng det i stället via ··· på inlägget.');
    const patch = { group_id: v.groupId, as_group: v.asGroup, visible_to: v.visibleTo?.length ? v.visibleTo : null, title: v.title, stance: v.stance, amount: v.amount, deadline: v.deadline, unit: v.unit, quantity: v.quantity, swish: v.swish, swish_name: v.swishName, ...placeCols(v), caption: v.caption, kind: v.kind, is_resource: v.isResource, categories: v.categories, updated_at: new Date().toISOString(),
      space_functions: v.space?.functions || [], space_cost: v.space?.cost ?? null, space_price: v.space?.price ?? null, ...eventColumns(v.event) };
    if (v.finance) {
      if (current.fin_total == null) Object.assign(patch, { fin_total: v.finance.total, fin_mode: v.finance.mode });
      patch.fin_expires_at = v.finance.expiresAt;
    }
    if (current.anonymous) Object.assign(patch, { group_id: null, as_group: false });
    ok(await sb.from('posts').update(patch).eq('id', id));
    await writeSlides(id, v.slides, current.anonymous);
  },
  async deletePost(id) {
    const rows = ok(await sb.from('posts').delete().eq('id', id).select('id'));
    if (!rows.length) throw new Error('Du får inte ta bort det här inlägget.');
  },
  async deleteComment(id) {
    const rows = ok(await sb.from('comments').delete().eq('id', id).select('id'));
    if (!rows.length) throw new Error('Det gick inte att ta bort (en beviljad ansökan kan inte tas bort).');
  },
  async calendarUrl() {
    const token = ok(await sb.rpc('my_calendar_token'));
    return `${SUPABASE_URL}/functions/v1/kalender?t=${token}`;
  },
  async savePushSubscription(sub) {
    const j = sub.toJSON();
    ok(await sb.from('push_subscriptions').upsert({ endpoint: j.endpoint, user_id: needMe(), p256dh: j.keys.p256dh, auth: j.keys.auth }, { onConflict: 'endpoint' }));
  },
  async removePushSubscription(endpoint) { ok(await sb.from('push_subscriptions').delete().eq('endpoint', endpoint)); },
  async setRsvp(postId, status) {
    const me = needMe();
    if (!status) ok(await sb.from('event_rsvps').delete().eq('post_id', postId).eq('user_id', me));
    else ok(await sb.from('event_rsvps').upsert({ post_id: postId, user_id: me, status }, { onConflict: 'post_id,user_id' }));
  },
  async listEvents() {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return markAnon(ok(await sb.from('posts').select(POST_SELECT).eq('is_event', true).gte('event_start', today.toISOString()).order('event_start').limit(300)).map(shapePost));
  },
  // Spara i Biblioteket med en kategori, eller ta bort om man redan sparat.
  // Biblioteket: lägg till (den första väljer kategori) eller ta bort (den som lade till, eller Redaktionen).
  async addToLibrary(postId, themes) { ok(await sb.rpc('add_to_library', { p_post: postId, p_themes: themes })); },
  async removeFromLibrary(postId) { ok(await sb.rpc('remove_from_library', { p_post: postId })); },
  async toggleMemory(postId, themes = []) {
    const me = needMe();
    const has = ok(await sb.from('memory_votes').select('post_id').eq('post_id', postId).eq('user_id', me)).length > 0;
    if (has) ok(await sb.from('memory_votes').delete().eq('post_id', postId).eq('user_id', me));
    else {
      const list = [...new Set((Array.isArray(themes) ? themes : [themes]).map((t) => (t || '').trim()).filter(Boolean))];
      if (list.length) await sb.from('memory_themes').upsert(list.map((name) => ({ name })), { onConflict: 'name', ignoreDuplicates: true });
      ok(await sb.from('memory_votes').insert({ post_id: postId, user_id: me, theme: list[0] || null, themes: list.length ? list : null }));
    }
    return !has;
  },
  async listMemoryThemes() {
    return ok(await sb.from('memory_themes').select('name').order('position').order('name')).map((r) => r.name);
  },
  async addMemoryTheme(name) {
    const n = (name || '').trim();
    if (!n || n.length > 40) throw new Error('Skriv ett namn (högst 40 tecken).');
    ok(await sb.from('memory_themes').upsert({ name: n }, { onConflict: 'name', ignoreDuplicates: true }));
  },
  async deleteMemoryTheme(name, moveTo = null) { ok(await sb.rpc('delete_memory_theme', { p_name: name, p_move_to: moveTo })); },
  // En borttagen grupp: namnet och var inläggen hamnade (null om den aldrig funnits).
  async getDeletedGroup(id) { return ok(await sb.from('deleted_groups').select('*').eq('id', id).maybeSingle()); },
  async renameMemoryTheme(from, to) { ok(await sb.rpc('rename_memory_theme', { p_old: from, p_new: to })); },
  async setPostThemes(postId, themes) { ok(await sb.rpc('set_post_themes', { p_post: postId, p_themes: themes })); },
  async setFinanceClosed(id, closed) { ok(await sb.from('posts').update({ fin_closed: !!closed }).eq('id', id)); },

  // ---- Kommentarer och finansiering ----
  // Ändra det man själv skrivit (bara texten).
  async updateComment(id, body) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    const rows = ok(await sb.from('comments').update({ body: body.trim() }).eq('id', id).eq('author_id', needMe()).select('id'));
    if (!rows.length) throw new Error('Det gick inte att ändra.');
  },
  async updateThread(id, { title, body, audience = null }) {
    if ((title || '').trim().length < 3) throw new Error('Skriv en rubrik (minst tre tecken).');
    const rows = ok(await sb.from('feedback').update({ title: title.trim(), body: (body || '').trim(), ...(audience ? threadAudience(audience) : {}) }).eq('id', id).eq('author_id', needMe()).select('id'));
    if (!rows.length) throw new Error('Det gick inte att ändra.');
  },
  async updateForumComment(id, body) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    const rows = ok(await sb.from('feedback_comments').update({ body: body.trim() }).eq('id', id).eq('author_id', needMe()).select('id'));
    if (!rows.length) throw new Error('Det gick inte att ändra.');
  },
  async addComment(postId, body, parentId = null) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('comments').insert({ post_id: postId, author_id: needMe(), parent_id: parentId, body: body.trim() }));
  },
  async applyForFunding(postId, { groupId, body, amount, payout }) {
    if (!groupId) throw new Error('Välj en grupp du är med i att söka för.');
    ok(await sb.rpc('apply_for_funding', { p_post: postId, p_group: groupId, p_body: body, p_amount: amount, p_payout: payout }));
  },
  async decideApplication(commentId, decision) { ok(await sb.rpc('decide_application', { p_comment: commentId, p_decision: decision })); },
  // ---- Insamlingar (Pengar behövs) ----
  async pledge(postId, amount) {
    const n = Math.round(Number(String(amount).replace(/[\s kr]/g, '')));
    if (!(n > 0)) throw new Error('Skriv ett belopp.');
    ok(await sb.from('pledges').upsert({ post_id: postId, user_id: needMe(), amount: n }, { onConflict: 'post_id,user_id' }));
  },
  async unpledge(postId) { ok(await sb.from('pledges').delete().eq('post_id', postId).eq('user_id', needMe())); },
  async postPledges(postId) {
    return ok(await sb.from('pledges').select(`*, user:profiles!pledges_user_id_fkey(${PROFILE})`).eq('post_id', postId).order('created_at'));
  },
  async myPledges() {
    return ok(await sb.from('pledges').select(`*, post:posts!pledges_post_id_fkey(id, caption, amount, deadline, pledge_state, pledged_total, swish, swish_name, author_id, author:profiles!posts_author_id_fkey(${PROFILE}), group:groups(id,name,avatar_url))`)
      .eq('user_id', needMe()).order('created_at', { ascending: false }));
  },
  async myEndedFundraisers() {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
    return ok(await sb.from('posts').select('id, caption, amount, deadline, pledged_total, pledgers').eq('author_id', needMe())
      .eq('kind', 'finansiering').eq('stance', 'behovs').is('pledge_state', null).lt('deadline', today));
  },
  async decidePledges(postId, decision, deadline = null) { ok(await sb.rpc('decide_pledges', { p_post: postId, p_decision: decision, p_deadline: deadline })); },
  async setPledgePaid(postId, paid) {
    ok(await sb.from('pledges').update({ paid_at: paid ? new Date().toISOString() : null }).eq('post_id', postId).eq('user_id', needMe()));
  },
  async settlePledges() { await sb.rpc('settle_pledges').then(() => {}, () => {}); },
  async markPaid(commentId) { ok(await sb.rpc('mark_paid', { p_comment: commentId })); },
  async listTodos() {
    const rows = ok(await sb.from('comments')
      .select(`*, author:profiles!comments_author_id_fkey(${PROFILE}), group:groups(id,name,avatar_url), post:posts!inner(id, caption, author_id, group:groups(id,name,avatar_url))`)
      .in('status', ['applied', 'granted', 'paid']).eq('post.author_id', needMe()).order('decided_at', { ascending: false }));
    const payouts = rows.length ? ok(await sb.from('payouts').select('*').in('comment_id', rows.map((r) => r.id))) : [];
    const byId = Object.fromEntries(payouts.map((x) => [x.comment_id, x.details]));
    return rows.map((r) => ({ ...r, payout: byId[r.id] ?? null }));
  },

  // ---- Notiser ----
  async listNotifications() {
    return ok(await sb.from('notifications').select(`*, actor:profiles!notifications_actor_id_fkey(${PROFILE})`)
      .eq('user_id', needMe()).order('created_at', { ascending: false }).limit(100));
  },
  async markNotificationsRead() { ok(await sb.from('notifications').update({ read: true }).eq('user_id', needMe()).eq('read', false)); },

  // ---- Meddelanden ----
  async listConversations() {
    const me = needMe();
    const msgs = ok(await sb.from('messages').select('*').or(`from_id.eq.${me},to_id.eq.${me}`).order('created_at', { ascending: false }).limit(500));
    const map = new Map();
    for (const m of msgs) {
      const other = m.from_id === me ? m.to_id : m.from_id;
      if (!map.has(other)) map.set(other, { userId: other, last: m, unread: 0 });
      if (m.to_id === me && !m.read) map.get(other).unread++;
    }
    const ids = [...map.keys()];
    const people = ids.length ? ok(await sb.from('profiles').select(PROFILE).in('id', ids)) : [];
    const byId = Object.fromEntries(people.map((p) => [p.id, p]));
    return [...map.values()].map(({ userId, ...c }) => ({ ...c, user: byId[userId] || { id: userId, name: 'Borttagen användare' } }));
  },
  async getThread(userId) {
    const me = needMe();
    const msgs = await withFiles(ok(await sb.from('messages').select('*, reactions:dm_reactions(user_id, emoji), files:message_files(*)')
      .or(`and(from_id.eq.${me},to_id.eq.${userId}),and(from_id.eq.${userId},to_id.eq.${me})`).order('created_at')));
    // Markeras som lästa i bakgrunden, och bara om det finns något oläst - meddelandena visas direkt.
    if (msgs.some((m) => m.to_id === me && !m.read)) sb.from('messages').update({ read: true }).eq('to_id', me).eq('from_id', userId).eq('read', false).then(() => {}, () => {});
    return msgs;
  },
  async sendMessage(userId, body, files = []) {
    if (!body?.trim() && !files.length) throw new Error('Skriv något först.');
    const up = await uploadMessageFiles(files);
    ok(await sb.rpc('send_message', { p_to: userId, p_body: (body || '').trim(), p_files: up }));
  },

  // ---- Gilla ----
  async likePost(id, on) {
    if (on) ok(await sb.from('post_likes').upsert({ post_id: id, user_id: needMe() }, { onConflict: 'post_id,user_id', ignoreDuplicates: true }));
    else ok(await sb.from('post_likes').delete().eq('post_id', id).eq('user_id', needMe()));
  },
  // Vilka som gillat ett inlägg eller en kommentar (senaste först).
  async listLikers(kind, id) {
    const [table, col] = kind === 'comment' ? ['comment_likes', 'comment_id'] : ['post_likes', 'post_id'];
    const rows = ok(await sb.from(table).select(`created_at, user:profiles!${table}_user_id_fkey(${PROFILE})`).eq(col, id).order('created_at', { ascending: false }));
    return rows.map((r) => r.user).filter(Boolean);
  },
  async likeComment(id, on) {
    if (on) ok(await sb.from('comment_likes').upsert({ comment_id: id, user_id: needMe() }, { onConflict: 'comment_id,user_id', ignoreDuplicates: true }));
    else ok(await sb.from('comment_likes').delete().eq('comment_id', id).eq('user_id', needMe()));
  },

  // ---- Verifiering ----
  async setGroupVerified(id, on) { ok(await sb.rpc('set_group_verified', { p_group: id, p_on: on })); },
  async setMemberVerified(groupId, userId, on) { ok(await sb.rpc('set_member_verified', { p_group: groupId, p_user: userId, p_on: on })); forgetVerified(groupId); },

  // ---- Samtal med flera / med en hel grupp ----
  async listChats() { return ok(await sb.rpc('my_chats')); },
  async getChat(id) {
    const [chr, mr] = await Promise.all([
      sb.from('chats').select('*, group:groups!chats_group_id_fkey(id,name,avatar_url), chat_members(user_id, muted, user:profiles!chat_members_user_id_fkey(' + PROFILE + '))').eq('id', id).maybeSingle(),
      sb.from('chat_messages').select(`*, from:profiles!chat_messages_from_id_fkey(${PROFILE}), reactions:chat_reactions(user_id, emoji), files:message_files(*)`).eq('chat_id', id).order('created_at').limit(500),
    ]);
    const chat = ok(chr);
    if (!chat) throw new Error('Samtalet finns inte, eller så är du inte med i det.');
    const msgs = await withFiles(ok(mr));
    const lastAt = msgs.at(-1)?.created_at;
    if (lastAt && lastAt !== readUpTo.get(id)) { readUpTo.set(id, lastAt); sb.rpc('mark_chat_read', { p_chat: id }).then(() => {}, () => {}); }
    const { chat_members: cm = [], ...c } = chat;
    // Gruppens samtal: vilka som är admins (de får ett diskret admin-märke vid namnet).
    const admins = c.group_id ? ok(await sb.from('group_members').select('user_id').eq('group_id', c.group_id).eq('role', 'admin')).map((m) => m.user_id) : [];
    return { ...c, admin_ids: admins, members: cm.map((m) => m.user).filter(Boolean), muted: !!cm.find((m) => m.user_id === meId)?.muted, messages: msgs };
  },
  async sendChatMessage(id, body, files = []) {
    if (!body?.trim() && !files.length) throw new Error('Skriv något först.');
    const up = await uploadMessageFiles(files);
    ok(await sb.rpc('send_chat_message', { p_chat: id, p_body: (body || '').trim(), p_files: up }));
  },
  // Reagera med en emoji på ett meddelande (kind 'dm' = två personer, 'chat' = samtal med flera eller en grupp).
  async react(kind, messageId, emoji, on) {
    const table = kind === 'chat' ? 'chat_reactions' : 'dm_reactions';
    if (on) ok(await sb.from(table).upsert({ message_id: messageId, user_id: needMe(), emoji }, { onConflict: 'message_id,user_id,emoji', ignoreDuplicates: true }));
    else ok(await sb.from(table).delete().eq('message_id', messageId).eq('user_id', needMe()).eq('emoji', emoji));
  },
  // Automatisk felrapport till tråden Felrapporter under Feedback (se errors.js och migrering 062).
  async reportError({ message, where, detail }) { if (meId) await sb.rpc('report_error', { p_message: message, p_where: where, p_detail: detail }); },
  async groupAdminChat(groupId) { return ok(await sb.rpc('group_admin_chat', { p_group: groupId })); },
  async createChat(title, userIds) { return ok(await sb.rpc('create_chat', { p_title: title || null, p_users: userIds })); },
  async groupChat(groupId) { return ok(await sb.rpc('group_chat', { p_group: groupId })); },
  async setChatMuted(id, muted) { ok(await sb.rpc('set_chat_muted', { p_chat: id, p_muted: muted })); },

  // ---- Redaktionen ----
  async listEditors() {
    const [rows, grp] = await Promise.all([
      sb.from('editors').select(`added_at, user:profiles!editors_user_id_fkey(${PROFILE})`).not('accepted_at', 'is', null).order('added_at').then(ok),
      sb.from('groups').select('id').eq('locked', true).limit(1).maybeSingle().then((r) => r.data, () => null),
    ]);
    return { editors: rows.map((r) => r.user), groupId: grp?.id || null };
  },
  async setEditor(uid, on) { ok(await sb.rpc('set_editor', { p_user: uid, p_on: !!on })); },
  async acceptEditor(yes) { ok(await sb.rpc('accept_editor', { p_yes: !!yes })); },
  // Gruppadmins: en medlem i en grupp utan admin ber om att bli admin; Redaktionen godkänner; personen bekräftar.
  async requestAdmin(gid, message) { ok(await sb.rpc('request_admin', { p_group: gid, p_message: message })); },
  async decideAdminRequest(id, approve) { ok(await sb.rpc('decide_admin_request', { p_id: id, p_approve: !!approve })); },
  async acceptAdminRole(id) { ok(await sb.rpc('accept_admin_role', { p_id: id })); },
  async myAdminRequests() {
    if (!meId) return [];
    return ok(await sb.from('admin_requests').select('*, group:groups(id,name,avatar_url)').eq('user_id', meId).in('status', ['pending', 'approved']));
  },
  async report(kind, id, name, reason) {
    if (!reason?.trim()) throw new Error('Skriv kort vad det gäller.');
    ok(await sb.from('reports').insert({ kind, target_id: id, target_name: name || null, reason: reason.trim(), reporter_id: needMe() }));
  },
  async editorTodos() {
    if (!meEditor) return { reports: [], log: [], adminRequests: [], groupsToVerify: [] };
    const [reports, log, adminRequests, groupsToVerify] = await Promise.all([
      sb.from('reports').select(`*, reporter:profiles!reports_reporter_id_fkey(${PROFILE}), doer:profiles!reports_done_by_fkey(${PROFILE})`).order('created_at', { ascending: false }).limit(100).then(ok),
      sb.from('editor_log').select(`*, actor:profiles!editor_log_actor_id_fkey(${PROFILE}), reverter:profiles!editor_log_reverted_by_fkey(${PROFILE})`).order('created_at', { ascending: false }).limit(150).then(ok),
      sb.from('admin_requests').select(`*, user:profiles!admin_requests_user_id_fkey(${PROFILE}), group:groups(id,name,avatar_url)`).eq('status', 'pending').order('created_at').then(ok, () => []),
      sb.from('groups').select('id, name, avatar_url, description, homepage, city, region, created_at, group_members(count)').is('verified_at', null).is('verify_skipped_at', null).eq('locked', false).order('created_at').then(ok),
    ]);
    return { reports, log, adminRequests, groupsToVerify: groupsToVerify.map(({ group_members: m = [], ...g }) => ({ ...g, member_count: m[0]?.count ?? 0 })) };
  },
  // Allt som Redaktionens gemensamma trådar behöver: grupper (även borttagna), anmälningar, admin-förfrågningar, historik och kommentarer.
  async editorBoard() {
    if (!meEditor) throw new Error('Bara för Redaktionen.');
    const [groups, deleted, reports, adminRequests, log, notes] = await Promise.all([
      sb.from('groups').select('id, name, avatar_url, description, homepage, city, region, created_at, verified_at, speaks_verified_at, verify_skipped_at, actor, self_type, group_members(count)').eq('locked', false).then(ok),
      sb.from('deleted_groups').select('*').then(ok),
      sb.from('reports').select(`*, reporter:profiles!reports_reporter_id_fkey(${PROFILE}), doer:profiles!reports_done_by_fkey(${PROFILE})`).order('created_at', { ascending: false }).limit(300).then(ok),
      sb.from('admin_requests').select(`*, user:profiles!admin_requests_user_id_fkey(${PROFILE}), group:groups(id,name,avatar_url)`).order('created_at', { ascending: false }).limit(200).then(ok, () => []),
      sb.from('editor_log').select(`*, actor:profiles!editor_log_actor_id_fkey(${PROFILE}), reverter:profiles!editor_log_reverted_by_fkey(${PROFILE})`).order('created_at', { ascending: false }).limit(500).then(ok),
      sb.from('editor_notes').select(`*, author:profiles!editor_notes_author_id_fkey(${PROFILE})`).order('created_at').limit(3000).then(ok),
    ]);
    return { groups: groups.map(({ group_members: m = [], ...g }) => ({ ...g, member_count: m[0]?.count ?? 0 })), deleted, reports, adminRequests, log, notes };
  },
  // Verifiera som 'group' eller 'actor', ta bort ('none') eller låt bli just nu ('skip').
  async reviewGroup(id, as) { ok(await sb.rpc('review_group', { p_group: id, p_as: as })); },
  // Verifiera: gruppen sköts av någon som har rätt att tala för den (bocken, och admins kan publicera som gruppen).
  async setGroupSpeaks(id, on) { ok(await sb.rpc('set_group_speaks', { p_group: id, p_on: !!on })); },
  // Redaktionens korta diskussion under en anmälan, grupp eller admin-förfrågan.
  async listEditorNotes(kind, ids) {
    if (!ids.length) return [];
    return ok(await sb.from('editor_notes').select(`*, author:profiles!editor_notes_author_id_fkey(${PROFILE})`).eq('target_kind', kind).in('target_id', ids).order('created_at'));
  },
  async addEditorNote(kind, id, body, parentId = null) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('editor_notes').insert({ target_kind: kind, target_id: id, parent_id: parentId, body: body.trim(), author_id: needMe() }));
  },
  async updateEditorNote(id, body) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('editor_notes').update({ body: body.trim(), edited_at: new Date().toISOString() }).eq('id', id));
  },
  async deleteEditorNote(id) { ok(await sb.from('editor_notes').delete().eq('id', id)); },
  async setReportDone(id, done) { ok(await sb.rpc('set_report_done', { p_id: id, p_done: !!done })); },
  async revertLog(id) { ok(await sb.rpc('revert_log', { p_id: id })); },
  async editorDelete(kind, id) { ok(await sb.rpc('editor_delete', { p_kind: kind, p_id: id })); },
  // Radera kontot helt: först ens uppladdade bilder och filer (utom gruppbilder, grupperna finns kvar), sen allt i databasen.
  async deleteMyAccount() {
    const me = needMe();
    const editors = ok(await sb.from('editors').select('user_id'));
    if (editors.some((e) => e.user_id === me) && editors.length <= 1) throw new Error('Du är sista personen i Redaktionen. Lägg till någon annan först.');
    const keep = new Set(ok(await sb.from('groups').select('avatar_url').like('avatar_url', `%/${me}/%`)).map((g) => g.avatar_url.split('/').slice(-2).join('/')));
    const files = async (bucket, dir) => {
      const { data } = await sb.storage.from(bucket).list(dir, { limit: 1000 });
      const out = [];
      for (const f of data || []) out.push(...(f.id ? [`${dir}/${f.name}`] : await files(bucket, `${dir}/${f.name}`)));
      return out;
    };
    for (const bucket of ['media', 'meddelanden']) {
      const paths = (await files(bucket, me).catch(() => [])).filter((p) => !keep.has(p));
      for (let i = 0; i < paths.length; i += 100) await sb.storage.from(bucket).remove(paths.slice(i, i + 100)).catch(() => {});
    }
    ok(await sb.rpc('delete_my_account'));
    await sb.auth.signOut(); meId = null; myAnon = null; myAnonSet = new Set();
  },

  // ---- Forum: samtal (n/namn) med trådar. Feedbacken är samtalet n/feedback. ----
  async listForums() {
    const rows = ok(await sb.from('forums').select('*, group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked), feedback(count)').order('pinned', { ascending: false }).order('last_activity_at', { ascending: false }).limit(300));
    return rows.map(({ feedback: t = [], ...f }) => ({ ...f, thread_count: t[0]?.count ?? 0 }));
  },
  async getForum(slug) {
    const f = ok(await sb.from('forums').select('*, group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked)').eq('slug', forumSlug(slug)).maybeSingle());
    if (!f) throw new Error(`Samtalet n/${forumSlug(slug)} finns inte.`);
    return f;
  },
  // Ett samtal har grupp, plats, räckvidd och kan vara bara för en grupp (samma val som inlägg). Trådarna ärver det.
  async createForum({ slug, description, audience = null }) {
    const s = forumSlug(slug);
    if (s.length < 2) throw new Error('Namnet behöver minst två tecken (bokstäver, siffror eller bindestreck).');
    const { error } = await sb.from('forums').insert({ slug: s, description: (description || '').trim() || null, created_by: needMe(), ...(audience ? forumAudience(audience) : {}) });
    if (error?.code === '23505') throw new Error(`n/${s} finns redan - gå med i det samtalet i stället.`);
    if (error) throw error;
    return s;
  },
  // slug: nytt namn (n/namn), om man byter. Det gamla namnet slutar fungera som adress.
  async updateForum(id, { description, audience = null, slug = null }) {
    const s = slug != null ? forumSlug(slug) : null;
    if (s != null && s.length < 2) throw new Error('Namnet behöver minst två tecken (bokstäver, siffror eller bindestreck).');
    const { error } = await sb.from('forums').update({ description: (description || '').trim() || null, ...(s ? { slug: s } : {}), ...(audience ? forumAudience(audience) : {}) }).eq('id', id);
    if (error?.code === '23505') throw new Error(`n/${s} finns redan - välj ett annat namn.`);
    if (error) throw error;
    return s;
  },
  async searchForum(q) {
    const t = q.trim().replace(/[%,()]/g, ' ');
    if (!t) return { forums: [], threads: [] };
    const [forums, threads] = await Promise.all([
      sb.from('forums').select('*, group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked)').or(`slug.ilike.%${forumSlug(t) || t}%,description.ilike.%${t}%`).order('last_activity_at', { ascending: false }).limit(20),
      sb.from('feedback').select(`*, author:profiles!feedback_author_id_fkey(${PROFILE}), forum:forums(id,slug,pinned), group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked), feedback_votes(user_id,value), feedback_comments(count)`).or(`title.ilike.%${t}%,body.ilike.%${t}%`).order('last_activity_at', { ascending: false }).limit(30),
    ]);
    return { forums: ok(forums), threads: ok(threads).map(shapeFeedback) };
  },
  // Trådarna i ett samtal, med samtalets id eller namn (med namnet behöver man inte hämta samtalet först).
  async listFeedback(forumId = null, slug = null) {
    let q = sb.from('feedback').select(`*, author:profiles!feedback_author_id_fkey(${PROFILE}), forum:forums${slug ? '!inner' : ''}(id,slug,pinned), group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked), feedback_votes(user_id,value), feedback_comments(count)`).order('last_activity_at', { ascending: false }).limit(300);
    if (forumId) q = q.eq('forum_id', forumId);
    if (slug) q = q.eq('forum.slug', forumSlug(slug));
    return ok(await q).map(shapeFeedback);
  },
  // Diskussionerna i flödet: alla trådar utom feedbacken.
  async listDiscussions() {
    const g = 'group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked)';
    return ok(await sb.from('feedback').select(`*, author:profiles!feedback_author_id_fkey(${PROFILE}), forum:forums!inner(id,slug,pinned,visible_to,country,region,city,postcode,${g}), ${g}, feedback_votes(user_id,value), feedback_comments(count)`)
      .neq('forum.slug', 'feedback').order('created_at', { ascending: false }).limit(500)).map(shapeFeedback).map(asDiscussion);
  },
  // Alla nya diskussioner ligger i samma samtal i databasen. Det skapas första gången det behövs.
  async createDiscussion({ title, body, audience }) {
    if ((title || '').trim().length < 3) throw new Error('Skriv en rubrik (minst tre tecken).');
    const find = async () => ok(await sb.from('forums').select('id').eq('slug', DISCUSSIONS).maybeSingle());
    let f = await find();
    if (!f) {
      const { error } = await sb.from('forums').insert({ slug: DISCUSSIONS, created_by: needMe() });
      if (error && error.code !== '23505') throw new Error(translate(error.message));   // någon annan hann före: inget fel
      f = await find();
    }
    await ensureCategories(extractTags(body)).catch(() => {});   // så att taggarna föreslås för andra
    return api.createFeedback({ title, body, forumId: f.id, audience });
  },
  async getFeedback(id) {
    const [fr, cr] = await Promise.all([
      sb.from('feedback').select(`*, author:profiles!feedback_author_id_fkey(${PROFILE}), forum:forums(id,slug,pinned), group:groups(id,name,avatar_url,city,region,country,postcode,verified_at,speaks_verified_at,locked), feedback_votes(user_id,value), feedback_comments(count)`).eq('id', id).maybeSingle(),
      sb.from('feedback_comments').select(`*, author:profiles!feedback_comments_author_id_fkey(${PROFILE})`).eq('feedback_id', id).order('created_at'),
    ]);
    const f = ok(fr), comments = ok(cr);
    if (!f) throw new Error('Tråden finns inte (längre).');
    return { ...shapeFeedback(f), comments };
  },
  // Inlägg i den ordning de valdes. Inlägg man inte får se (eller som tagits bort) hoppas över.
  async postsByIds(ids) {
    if (!ids?.length) return [];
    const ps = await markVerified(ok(await sb.from('posts').select(POST_SELECT).in('id', ids)).map(shapePost));
    return ids.map((id) => ps.find((p) => p.id === id)).filter(Boolean);
  },
  // Inlägg och trådar som nämns eller läggs in i en text (se js/editor.js). access: 'ok' | 'restricted' (bara en grupp) | 'gone'.
  async refsByIds({ posts = [], threads = [] }) {
    const [ps, ts, acc] = await Promise.all([
      posts.length ? api.postsByIds(posts) : [],
      threads.length ? sb.from('feedback').select('id, title, created_at, forum:forums(id,slug)').in('id', threads).then(ok) : [],
      sb.rpc('ref_access', { p_ids: [...posts, ...threads] }).then((r) => r.data || [], () => []),
    ]);
    return { posts: ps, threads: ts, access: Object.fromEntries(acc.map((r) => [r.id, r.access])) };
  },
  // Omröstningar: alternativen står i texten, rösterna i databasen.
  async pollResults(ids) { return ids.length ? ok(await sb.rpc('poll_results', { p_ids: ids })) : []; },
  async votePoll(id, option) {
    if (option == null) ok(await sb.from('poll_votes').delete().eq('poll_id', id).eq('user_id', needMe()));
    else ok(await sb.from('poll_votes').upsert({ poll_id: id, user_id: needMe(), option }, { onConflict: 'poll_id,user_id' }));
  },
  // En fil i ett inlägg eller en tråd (/Fil): sparas bredvid bilderna, högst 10 MB.
  async uploadFile(file) {
    if (file.size > 10 * 1024 * 1024) throw new Error('Filen är för stor - högst 10 MB.');
    const name = file.name.replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-100) || 'fil';
    const path = `${needMe()}/filer/${crypto.randomUUID()}/${name}`;
    ok(await sb.storage.from('media').upload(path, file, { contentType: file.type || 'application/octet-stream', cacheControl: FOREVER }));
    return { url: sb.storage.from('media').getPublicUrl(path).data.publicUrl, name: file.name.slice(0, 120), size: file.size };
  },
  // ---- Följa personer, grupper och aktörer ----
  async myFollows() { return meId ? ok(await sb.from('follows').select('user_id, group_id, created_at, user:profiles!follows_user_id_fkey(id,name,avatar_url), group:groups(id,name,avatar_url,actor,verified_at,speaks_verified_at,locked)').eq('follower_id', meId)) : []; },
  async follow({ userId = null, groupId = null }, on) {
    if (on) {
      const { error } = await sb.from('follows').insert({ follower_id: needMe(), user_id: userId, group_id: groupId });
      if (error && error.code !== '23505') throw new Error(translate(error.message));   // redan följd: inget fel
    } else {
      let q = sb.from('follows').delete().eq('follower_id', needMe());
      q = userId ? q.eq('user_id', userId) : q.eq('group_id', groupId);
      ok(await q);
    }
  },
  async createFeedback({ title, body, forumId = null, audience = null, kind = 'forslag' }) {
    if ((title || '').trim().length < 3) throw new Error('Skriv en rubrik (minst tre tecken).');
    const forum_id = forumId || (await api.getForum('feedback')).id;
    const f = ok(await sb.from('feedback').insert({ title: title.trim(), body: (body || '').trim(), author_id: needMe(), forum_id, ...(kind === 'princip' ? { kind } : {}), ...(audience ? threadAudience(audience) : {}) }).select('id').single());
    if (kind !== 'princip') ok(await sb.from('feedback_votes').insert({ feedback_id: f.id, user_id: needMe(), value: 1 }));   // grundprinciper har inga röster
    return f.id;
  },
  // Grundprinciperna: bara den som skriver dem (Åsa) ändrar ordningen.
  principlesOwner: PRINCIPLES_OWNER,
  async setPrincipleOrder(ids) { ok(await sb.rpc('set_principle_order', { p_ids: ids })); },
  async voteFeedback(id, value) {
    if (!value) ok(await sb.from('feedback_votes').delete().eq('feedback_id', id).eq('user_id', needMe()));
    else ok(await sb.from('feedback_votes').upsert({ feedback_id: id, user_id: needMe(), value }, { onConflict: 'feedback_id,user_id' }));
  },
  async commentFeedback(id, body, parentId = null) {
    if (!body?.trim()) throw new Error('Skriv något först.');
    ok(await sb.from('feedback_comments').insert({ feedback_id: id, parent_id: parentId, author_id: needMe(), body: body.trim() }));
  },
  async deleteFeedback(id) {
    const rows = ok(await sb.from('feedback').delete().eq('id', id).select('id'));
    if (!rows.length) await api.editorDelete('feedback', id);
  },
  async deleteFeedbackComment(id) {
    const rows = ok(await sb.from('feedback_comments').delete().eq('id', id).select('id'));
    if (!rows.length) throw new Error('Det gick inte att ta bort.');
  },
  async setFeedbackStatus(id, status) { ok(await sb.rpc('set_feedback_status', { p_id: id, p_status: status || null })); },

  async badges() {
    if (!meId) return { notifications: 0, messages: 0, todos: 0 };
    const count = async (q) => (await q).count ?? 0;
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
    const [notifications, dms, chatUnread, todos, reports, adminReqs, toPay, toDecide, toVerify] = await Promise.all([
      count(sb.from('notifications').select('id', { count: 'exact', head: true }).eq('user_id', meId).eq('read', false)),
      count(sb.from('messages').select('id', { count: 'exact', head: true }).eq('to_id', meId).eq('read', false)),
      sb.rpc('my_chat_unread').then((r) => r.data || 0, () => 0),
      count(sb.from('comments').select('id, post:posts!inner(author_id)', { count: 'exact', head: true }).in('status', ['applied', 'granted']).eq('post.author_id', meId)),
      meEditor ? count(sb.from('reports').select('id', { count: 'exact', head: true }).is('done_at', null)) : 0,
      meEditor ? count(sb.from('admin_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending')) : 0,
      count(sb.from('pledges').select('post_id, post:posts!inner(pledge_state)', { count: 'exact', head: true }).eq('user_id', meId).is('paid_at', null).eq('post.pledge_state', 'collect')),
      count(sb.from('posts').select('id', { count: 'exact', head: true }).eq('author_id', meId).eq('kind', 'finansiering').eq('stance', 'behovs').is('pledge_state', null).lt('deadline', today)),
      meEditor ? count(sb.from('groups').select('id', { count: 'exact', head: true }).is('verified_at', null).is('verify_skipped_at', null).eq('locked', false)) : 0,
    ]);
    return { notifications, messages: dms + chatUnread, todos: todos + reports + adminReqs + toPay + toDecide + toVerify };
  },
};
