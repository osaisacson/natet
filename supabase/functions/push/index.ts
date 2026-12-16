// Skickar push-notiser. Anropas av databasen (se notify_push i setup.sql) när ett meddelande eller en ansökan kommer in.
// Sätter också siffran på appikonen: samma tal som appen själv räknar fram (badges() i js/api/supabase.js).
// Driftsätt med "Verify JWT" avstängt; anropet skyddas av en hemlig nyckel i tabellen app_settings.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
// Text utan formatering: @Namn i stället för @[Namn](id), inga block ({{…}}) eller stjärnor för fet/kursiv.
const plain = (t: string) => String(t || '').replace(/\{\{[a-z]+:[^}\n]*\}\}/g, '').replace(/@\[([^\]\n]{1,80})\]\([^)]*\)/g, '@$1')
  .replace(/\\\*/g, '\u0001').replace(/\*/g, '').replace(/\u0001/g, '*').replace(/#\/post\/[0-9a-f-]{36}/g, '').replace(/\s+/g, ' ').trim();
// Bara en bild eller fil i meddelandet: säg det i notisen.
async function filesNote(col: string, id: string) {
  const { data } = await sb.from('message_files').select('mime').eq(col, id);
  if (!data?.length) return '';
  const imgs = data.filter((f: any) => /^image\//.test(f.mime || '')).length;
  return imgs === data.length ? (imgs === 1 ? 'Skickade en bild' : `Skickade ${imgs} bilder`) : data.length === 1 ? 'Skickade en fil' : `Skickade ${data.length} filer`;
}
// Bilder och filer i meddelanden vars tid gått ut (24 timmar efter att de setts, senast 7 dagar) tas bort ur lagringen.
async function removeExpiredFiles() {
  const now = new Date().toISOString();
  const week = new Date(Date.now() - 7 * 864e5).toISOString();
  const { data } = await sb.from('message_files').select('id, path').is('deleted_at', null).or(`expires_at.lt.${now},and(expires_at.is.null,created_at.lt.${week})`).limit(500);
  if (!data?.length) return 0;
  for (let i = 0; i < data.length; i += 100) {
    const part = data.slice(i, i + 100);
    await sb.storage.from('meddelanden').remove(part.map((f: any) => f.path));
    await sb.from('message_files').update({ deleted_at: now }).in('id', part.map((f: any) => f.id));
  }
  return data.length;
}
const kr = (n: number) => new Intl.NumberFormat('sv-SE').format(Math.round(Number(n) || 0)) + ' kr';

// Gruppadmins: medlemmar som väntar på att bli godkända och kopplingsförfrågningar som inte är besvarade.
async function groupTodos(userId: string) {
  const { data: mine } = await sb.from('group_members').select('group:groups!inner(id, locked)').eq('user_id', userId).eq('role', 'admin');
  const ids = (mine || []).map((r: any) => r.group).filter((g: any) => g && !g.locked).map((g: any) => g.id);
  if (!ids.length) return { count: 0 };
  const [wait, incoming, outgoing] = await Promise.all([
    sb.from('group_members').select('user_id', { count: 'exact', head: true }).in('group_id', ids).eq('verified', false).neq('role', 'admin'),
    sb.from('group_friends').select('group_id, friend_id').in('friend_id', ids),
    sb.from('group_friends').select('group_id, friend_id').in('group_id', ids),
  ]);
  const has = new Set((outgoing.data || []).map((r: any) => r.group_id + r.friend_id));
  return { count: (wait.count || 0) + (incoming.data || []).filter((r: any) => !has.has(r.friend_id + r.group_id)).length };
}
// Siffran på appikonen: olästa meddelanden och notiser, finansiering att göra, och för Redaktionen anmälningar och adminförfrågningar.
async function badgeFor(userId: string) {
  const head = { count: 'exact' as const, head: true };
  const { data: ed } = await sb.from('editors').select('user_id').eq('user_id', userId).not('accepted_at', 'is', null).maybeSingle();
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Stockholm' });
  const counts = await Promise.all([
    sb.from('messages').select('id', head).eq('to_id', userId).eq('read', false),
    sb.rpc('chat_unread_for', { p_user: userId }).then((r: any) => ({ count: r.data || 0 })),
    sb.from('notifications').select('id', head).eq('user_id', userId).eq('read', false),
    sb.from('comments').select('id, post:posts!inner(author_id)', head).in('status', ['applied', 'granted']).eq('post.author_id', userId),
    ed ? sb.from('reports').select('id', head).is('done_at', null) : Promise.resolve({ count: 0 }),
    ed ? sb.from('admin_requests').select('id', head).eq('status', 'pending') : Promise.resolve({ count: 0 }),
    sb.from('pledges').select('post_id, post:posts!inner(pledge_state)', head).eq('user_id', userId).is('paid_at', null).eq('post.pledge_state', 'collect'),
    sb.from('posts').select('id', head).eq('author_id', userId).eq('kind', 'finansiering').eq('stance', 'behovs').is('pledge_state', null).lt('deadline', today),
    ed ? sb.from('groups').select('id', head).is('verified_at', null).is('verify_skipped_at', null).eq('locked', false) : Promise.resolve({ count: 0 }),
    groupTodos(userId),
  ]);
  return counts.reduce((sum, x: any) => sum + (x.count || 0), 0);
}

Deno.serve(async (req) => {
  const { data: rows } = await sb.from('app_settings').select('key, value');
  const s = Object.fromEntries((rows || []).map((r) => [r.key, r.value]));
  if (!s.push_secret || req.headers.get('x-push-secret') !== s.push_secret) return new Response('Nej', { status: 401 });
  webpush.setVapidDetails(s.vapid_subject || 'mailto:hello@natet.org', s.vapid_public, s.vapid_private);

  const { type, id, user } = await req.json();
  if (type === 'rensa-filer') return new Response(String(await removeExpiredFiles()));
  let to: string | null = null, title = 'Nätet', body = '', url = './';
  let many: string[] = [];   // samtal med flera / hela gruppen: alla utom avsändaren och de som stängt av notiser
  if (type === 'messages') {
    const { data: m } = await sb.from('messages').select('from_id, to_id, body, sender:profiles!messages_from_id_fkey(name)').eq('id', id).single();
    if (!m) return new Response('ok');
    to = m.to_id; title = `Meddelande från ${(m as any).sender?.name || 'någon'}`;
    body = (plain(m.body) || await filesNote('message_id', id)).slice(0, 120); url = `./#/meddelanden/${m.from_id}`;
  } else if (type === 'comments') {
    const { data: c } = await sb.from('comments').select('post_id, applied_amount, group:groups(name), post:posts(author_id)').eq('id', id).single();
    if (!c) return new Response('ok');
    to = (c as any).post?.author_id; title = 'Ny ansökan om pengar';
    body = `${(c as any).group?.name || 'En grupp'} söker ${kr(c.applied_amount)}`; url = `./#/post/${c.post_id}`;
  } else if (type === 'notifications') {   // allt som hamnar på klockan i appen (gillat, taggad, svar, godkänd …)
    const { data: n } = await sb.from('notifications').select('user_id, actor_id, body, link, post_id, group_id, read, actor:profiles!notifications_actor_id_fkey(name)').eq('id', id).maybeSingle();
    if (!n || n.read || n.actor_id === n.user_id) return new Response('ok');
    to = n.user_id;
    body = [(n as any).actor?.name, plain(n.body).replace(/(^|\s)o\/(?=[\w-])/g, '$1n/')].filter(Boolean).join(' ').slice(0, 160);
    url = './' + (n.link || (n.post_id ? `#/post/${n.post_id}` : n.group_id ? `#/grupp/${n.group_id}` : '#/notiser'));
  } else if (type === 'group_members') {   // någon vill gå med i en grupp: till gruppens admins (id = gruppen, user = personen)
    const { data: m } = await sb.from('group_members').select('role, verified, person:profiles!group_members_user_id_fkey(name), group:groups(name, locked)').eq('group_id', id).eq('user_id', user).maybeSingle();
    if (!m || m.verified || m.role === 'admin' || (m as any).group?.locked) return new Response('ok');
    many = ((await sb.from('group_members').select('user_id').eq('group_id', id).eq('role', 'admin')).data || []).map((r: any) => r.user_id);
    body = `${(m as any).person?.name || 'Någon'} vill gå med i ${(m as any).group?.name || 'gruppen'} - godkänn på adminsidan`;
    url = `./#/grupp/${id}/admin`;
  } else if (type === 'chat_messages') {
    const { data: m } = await sb.from('chat_messages').select('chat_id, from_id, body, sender:profiles!chat_messages_from_id_fkey(name), chat:chats(title, group_id, group:groups(name))').eq('id', id).single();
    if (!m) return new Response('ok');
    const chat = (m as any).chat;
    const members = chat?.group_id
      ? ((await sb.from('group_members').select('user_id').eq('group_id', chat.group_id).or('verified.eq.true,role.eq.admin')).data || []).map((r: any) => r.user_id)   // bara verifierade medlemmar (och admins)
      : ((await sb.from('chat_members').select('user_id').eq('chat_id', m.chat_id)).data || []).map((r: any) => r.user_id);
    const muted = new Set(((await sb.from('chat_members').select('user_id').eq('chat_id', m.chat_id).eq('muted', true)).data || []).map((r: any) => r.user_id));
    many = members.filter((u: string) => u !== m.from_id && !muted.has(u));
    const who = (m as any).sender?.name || 'Någon';
    title = chat?.group?.name || chat?.title || who;
    body = (title === who ? '' : `${who.split(' ')[0]}: `) + (plain(m.body) || await filesNote('chat_message_id', id)).slice(0, 120);
    url = `./#/samtal/${m.chat_id}`;
  }
  const targets = to ? [to] : many;
  if (!targets.length) return new Response('ok');

  let sent = 0; const failed: Record<string, number> = {};
  for (const userId of targets) {
    const badge = await badgeFor(userId);
    const { data: subs } = await sb.from('push_subscriptions').select('*').eq('user_id', userId);
    await Promise.all((subs || []).map(async (sub) => {
      try {
        await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title, body, url, badge }));
        sent++;
      } catch (e: any) {
        const why = String(e?.statusCode || 'fel'); failed[why] = (failed[why] || 0) + 1;
        if (e?.statusCode === 404 || e?.statusCode === 410) await sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
      }
    }));
  }
  // Syns i net._http_response, så att man kan se om telefonernas servrar tog emot notisen.
  return new Response(JSON.stringify({ sent, failed }));
});
