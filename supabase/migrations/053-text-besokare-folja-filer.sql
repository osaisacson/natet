-- 053: Ny editor (fet, kursiv, @, #, /), besökare utan konto, följa, omröstningar och filer i meddelanden.
-- * Räckvidden tas bort: platsen kommer från avsändaren och den som läser väljer själv hur långt ut den ser (algoritmen).
-- * Taggar skrivs i texten (#odling). Gamla taggar läggs sist i texten.
-- * Trådar med bifogade inlägg: inläggen blir @omnämnanden sist i texten. Kolumnerna post_ids/thread_ids tas bort.
-- * Forumtrådar får avsändare och "bara för gruppen" som inlägg.
-- * Inlägg kan ha en rubrik (textinlägg).
-- * Besökare (anon) kan läsa allt som inte är begränsat till en grupp.
-- * Bilder och filer i meddelanden tas bort 24 timmar efter att mottagaren sett dem (senast efter 7 dagar).

-- ---------- Rubrik på inlägg ----------
alter table public.posts add column if not exists title text check (title is null or char_length(title) <= 140);

-- ---------- Forumtrådar: avsändare och "bara för gruppen" ----------
alter table public.feedback add column if not exists as_group boolean not null default false;

drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to anon, authenticated
  using (public.can_see_forum(forum_id) and public.can_see_post(visible_to, author_id));
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to anon, authenticated
  using (exists (select 1 from feedback f where f.id = feedback_id and public.can_see_forum(f.forum_id) and public.can_see_post(f.visible_to, f.author_id)));
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and public.can_see_forum(forum_id)
    and (group_id is null or public.is_member(group_id)) and (not as_group or public.is_admin(group_id)));

create or replace function public.guard_edit_text() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.pledges', true), '') = '1' then return new; end if;
  if tg_table_name = 'comments' then
    if old.status is not null and auth.uid() = old.author_id and new.body is distinct from old.body then raise exception 'En ansökan går inte att ändra – dra tillbaka den och sök igen.'; end if;
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    if current_user not in ('postgres', 'supabase_admin') and auth.uid() = old.author_id then
      new.status := old.status; new.applied_amount := old.applied_amount; new.post_id := old.post_id; new.parent_id := old.parent_id; new.group_id := old.group_id;
    end if;
  elsif tg_table_name = 'feedback' then
    if (new.title, new.body) is distinct from (old.title, old.body) then new.edited_at := now(); end if;
    if current_user not in ('postgres', 'supabase_admin') then
      new.status := old.status; new.forum_id := old.forum_id; new.author_id := old.author_id; new.created_at := old.created_at; new.last_activity_at := old.last_activity_at;
      if new.group_id is distinct from old.group_id and new.group_id is not null and not public.is_member(new.group_id) then new.group_id := old.group_id; end if;
      if new.as_group and (new.group_id is null or not public.is_admin(new.group_id)) then new.as_group := false; end if;
    end if;
  elsif tg_table_name = 'feedback_comments' then
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    new.feedback_id := old.feedback_id; new.parent_id := old.parent_id; new.author_id := old.author_id;
  end if;
  return new;
end $$;

-- ---------- Omnämnanden: även inlagda poster ({{poster:p:id,…}}), och trådens egen synlighet ----------
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i en forumtråd';
    select coalesce(nullif(new.visible_to, '{}'), visible_to), '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select coalesce(nullif(f.visible_to, '{}'), fo.visible_to), '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x
      union select distinct btrim(y) from regexp_matches(coalesce(v_text, ''), '\{\{poster:([^}\n]*)\}\}', 'g') as x, unnest(string_to_array(x[1], ',')) as y where btrim(y) ~ '^p:[0-9a-f-]{36}$'
    loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;

-- ---------- Finns det, och får jag se det? (för omnämnanden och inlagda poster – inga titlar läcker) ----------
create or replace function public.ref_access(p_ids uuid[]) returns table (id uuid, access text)
language sql stable security definer set search_path = public as $$
  select x.id, case
    when p.id is not null then case when public.can_see_post(p.visible_to, p.author_id) then 'ok' else 'restricted' end
    when f.id is not null then case when public.can_see_forum(f.forum_id) and public.can_see_post(f.visible_to, f.author_id) then 'ok' else 'restricted' end
    else 'gone' end
  from unnest(p_ids) as x(id) left join posts p on p.id = x.id left join feedback f on f.id = x.id;
$$;
grant execute on function public.ref_access(uuid[]) to anon, authenticated;

-- ---------- Omröstningar: alternativen står i texten, rösterna här ----------
create table if not exists public.poll_votes (
  poll_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  option smallint not null check (option between 0 and 5),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
alter table public.poll_votes enable row level security;
drop policy if exists "egna röster" on public.poll_votes;
create policy "egna röster" on public.poll_votes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function public.poll_results(p_ids uuid[]) returns table (poll_id uuid, option smallint, n bigint, mine boolean)
language sql stable security definer set search_path = public as $$
  select v.poll_id, v.option, count(*), coalesce(bool_or(v.user_id = auth.uid()), false) from poll_votes v where v.poll_id = any(p_ids) group by v.poll_id, v.option;
$$;
grant execute on function public.poll_results(uuid[]) to anon, authenticated;

-- ---------- Följa personer, grupper och aktörer ----------
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  user_id uuid references public.profiles(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (group_id is null)),
  check (user_id is distinct from follower_id)
);
create unique index if not exists follows_unique on public.follows (follower_id, coalesce(user_id, group_id));
alter table public.follows enable row level security;
drop policy if exists "egna följ" on public.follows;
create policy "egna följ" on public.follows for all to authenticated using (follower_id = auth.uid()) with check (follower_id = auth.uid());

-- ---------- Filer och bilder i meddelanden (privat lagring) ----------
insert into storage.buckets (id, name, public, file_size_limit) values ('meddelanden', 'meddelanden', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

create table if not exists public.message_files (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  chat_message_id uuid references public.chat_messages(id) on delete cascade,
  from_id uuid references public.profiles(id) on delete set null,
  path text not null unique,
  name text not null check (char_length(name) between 1 and 200),
  size bigint not null default 0,
  mime text,
  width int, height int,
  created_at timestamptz not null default now(),
  expires_at timestamptz,          -- 24 timmar efter att mottagaren sett det
  deleted_at timestamptz,          -- borttagen ur lagringen
  check ((message_id is null) <> (chat_message_id is null))
);
create index if not exists message_files_msg on public.message_files (message_id);
create index if not exists message_files_chat on public.message_files (chat_message_id);
create index if not exists message_files_due on public.message_files (expires_at) where deleted_at is null;
alter table public.message_files enable row level security;

create or replace function public.sees_message_file(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from message_files f
    left join messages m on m.id = f.message_id
    left join chat_messages c on c.id = f.chat_message_id
    where f.path = p_path and f.deleted_at is null
      and ((m.id is not null and auth.uid() in (m.from_id, m.to_id)) or (c.id is not null and public.in_chat(c.chat_id))));
$$;
drop policy if exists "filer i meddelanden syns" on public.message_files;
create policy "filer i meddelanden syns" on public.message_files for select to authenticated using (
  (message_id is not null and exists (select 1 from messages m where m.id = message_id and auth.uid() in (m.from_id, m.to_id)))
  or (chat_message_id is not null and exists (select 1 from chat_messages c where c.id = chat_message_id and public.in_chat(c.chat_id))));

drop policy if exists "ladda upp till meddelanden" on storage.objects;
create policy "ladda upp till meddelanden" on storage.objects for insert to authenticated
  with check (bucket_id = 'meddelanden' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "se filer i meddelanden" on storage.objects;
create policy "se filer i meddelanden" on storage.objects for select to authenticated
  using (bucket_id = 'meddelanden' and ((storage.foldername(name))[1] = auth.uid()::text or public.sees_message_file(name)));

-- Ett meddelande kan vara bara en bild eller fil (utan text).
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_body_check check (char_length(body) <= 4000);
alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check check (char_length(body) <= 4000);

-- Skicka ett meddelande med filer (allt eller inget). Filerna är redan uppladdade i ens egen mapp.
create or replace function public.attach_files(p_kind text, p_id uuid, p_files jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare f jsonb;
begin
  for f in select * from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) loop
    if split_part(f ->> 'path', '/', 1) <> auth.uid()::text then raise exception 'Fel sökväg.'; end if;
    insert into message_files (message_id, chat_message_id, from_id, path, name, size, mime, width, height)
    values (case when p_kind = 'dm' then p_id end, case when p_kind = 'chat' then p_id end, auth.uid(), f ->> 'path', left(coalesce(f ->> 'name', 'Fil'), 200),
      coalesce((f ->> 'size')::bigint, 0), f ->> 'mime', (f ->> 'width')::int, (f ->> 'height')::int);
  end loop;
end $$;
create or replace function public.send_message(p_to uuid, p_body text, p_files jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Du är inte inloggad.'; end if;
  if btrim(coalesce(p_body, '')) = '' and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then raise exception 'Skriv något först.'; end if;
  if jsonb_array_length(coalesce(p_files, '[]'::jsonb)) > 10 then raise exception 'Högst 10 filer per meddelande.'; end if;
  insert into messages (from_id, to_id, body) values (auth.uid(), p_to, btrim(coalesce(p_body, ''))) returning id into v_id;
  perform public.attach_files('dm', v_id, p_files);
  return v_id;
end $$;
create or replace function public.send_chat_message(p_chat uuid, p_body text, p_files jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.in_chat(p_chat) then raise exception 'Du är inte med i samtalet.'; end if;
  if btrim(coalesce(p_body, '')) = '' and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then raise exception 'Skriv något först.'; end if;
  if jsonb_array_length(coalesce(p_files, '[]'::jsonb)) > 10 then raise exception 'Högst 10 filer per meddelande.'; end if;
  insert into chat_messages (chat_id, from_id, body) values (p_chat, auth.uid(), btrim(coalesce(p_body, ''))) returning id into v_id;
  perform public.attach_files('chat', v_id, p_files);
  return v_id;
end $$;
revoke execute on function public.attach_files(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_message(uuid, text, jsonb) to authenticated;
grant execute on function public.send_chat_message(uuid, text, jsonb) to authenticated;

-- Klockan börjar gå när mottagaren sett meddelandet (i ett samtal med flera: när alla sett det).
create or replace function public.on_dm_read() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.read and not old.read then
    update message_files set expires_at = now() + interval '24 hours' where message_id = new.id and expires_at is null;
  end if;
  return null;
end $$;
drop trigger if exists dm_read_files on public.messages;
create trigger dm_read_files after update of read on public.messages for each row execute function public.on_dm_read();

create or replace function public.on_chat_read() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update message_files f set expires_at = now() + interval '24 hours'
  from chat_messages c join chats ch on ch.id = c.chat_id
  where f.chat_message_id = c.id and c.chat_id = new.chat_id and f.expires_at is null and c.created_at <= new.last_read_at
    and not exists (
      select 1 from (
        select m.user_id from chat_members m where ch.group_id is null and m.chat_id = ch.id
        union select gm.user_id from group_members gm where ch.group_id is not null and gm.group_id = ch.group_id and (gm.verified or gm.role = 'admin')
      ) r
      where r.user_id is distinct from c.from_id
        and coalesce((select last_read_at from chat_members x where x.chat_id = ch.id and x.user_id = r.user_id), '-infinity') < c.created_at);
  return null;
end $$;
drop trigger if exists chat_read_files on public.chat_members;
create trigger chat_read_files after insert or update of last_read_at on public.chat_members for each row execute function public.on_chat_read();

-- Varje timme: be serverfunktionen ta bort filer vars tid gått ut (senast 7 dagar efter att de skickades).
create or replace function public.expire_message_files() returns void
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from message_files where deleted_at is null and coalesce(expires_at, created_at + interval '7 days') < now()) then return; end if;
  select value into v_url from app_settings where key = 'push_url';
  select value into v_secret from app_settings where key = 'push_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, body := '{"type":"rensa-filer"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
end $$;
revoke execute on function public.expire_message_files() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('rensa-meddelandefiler', '41 * * * *', 'select public.expire_message_files()');
  end if;
end $$;

-- ---------- Besökare (utan konto) kan läsa det som inte är begränsat till en grupp ----------
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and roles = '{authenticated}'
      and tablename = any (array['profiles', 'groups', 'group_members', 'highlights', 'categories', 'posts', 'post_slides', 'comments', 'memory_votes',
        'event_rsvps', 'editors', 'feedback_votes', 'memory_themes', 'post_likes', 'comment_likes', 'forums', 'deleted_groups'])
  loop
    execute format('alter policy %I on public.%I to anon, authenticated', r.policyname, r.tablename);
  end loop;
end $$;
grant execute on function public.can_see_post(uuid[], uuid) to anon;
grant execute on function public.can_see_forum(uuid) to anon;
grant execute on function public.is_editor() to anon;
do $$ begin
  begin grant execute on function public.group_places() to anon; exception when others then null; end;
  begin grant execute on function public.content_places() to anon; exception when others then null; end;
  begin grant execute on function public.available_countries() to anon; exception when others then null; end;
end $$;

-- ---------- Befintlig text: taggar och bifogade inlägg flyttas in i texten ----------
-- (Utan notiser eller "ändrad": det är appen som flyttar, inte den som skrev.)
alter table public.posts disable trigger user;
alter table public.feedback disable trigger user;

-- Taggar som inte redan står i texten läggs sist. Taggar med mellanslag får bindestreck.
update public.posts p set
  categories = array(select regexp_replace(btrim(c), '\s+', '-', 'g') from unnest(p.categories) c where btrim(c) <> ''),
  caption = btrim(coalesce(p.caption, '') || E'\n\n' || (
    select string_agg('#' || lower(regexp_replace(btrim(c), '\s+', '-', 'g')), ' ')
    from unnest(p.categories) c
    where btrim(c) <> '' and position(lower('#' || regexp_replace(btrim(c), '\s+', '-', 'g')) in lower(coalesce(p.caption, ''))) = 0))
where cardinality(p.categories) > 0
  and exists (select 1 from unnest(p.categories) c where btrim(c) <> '' and position(lower('#' || regexp_replace(btrim(c), '\s+', '-', 'g')) in lower(coalesce(p.caption, ''))) = 0);

-- Bifogade inlägg och trådar blir omnämnanden sist i trådens text.
create or replace function pg_temp.ref_label(t text) returns text language sql immutable as $$
  select coalesce(nullif(btrim(left(regexp_replace(regexp_replace(split_part(regexp_replace(coalesce(t, ''), '@\[([^\]\n]{1,80})\]\([^)]*\)', '\1', 'g'), E'\n', 1),
    '[\[\]()\n{}|*]', ' ', 'g'), '\s+', ' ', 'g'), 40)), ''), 'Inlägg');
$$;
update public.feedback f set body = btrim(coalesce(f.body, '') || E'\n\n' || (
  select string_agg(m, ' ' order by o) from (
    select '@[' || pg_temp.ref_label(p.caption) || '](p:' || p.id || ')' as m, array_position(f.post_ids, p.id) as o from public.posts p where p.id = any (f.post_ids)
    union all
    select '@[' || pg_temp.ref_label(t.title) || '](t:' || t.id || ')', 1000 + array_position(f.thread_ids, t.id) from public.feedback t where t.id = any (f.thread_ids)
  ) z))
where cardinality(f.post_ids) > 0 or cardinality(f.thread_ids) > 0;

alter table public.posts enable trigger user;
alter table public.feedback enable trigger user;

-- ---------- Bort med det som inte används längre ----------
drop function if exists public.set_thread_posts(uuid, uuid[], uuid[]);
drop function if exists public.set_thread_posts(uuid, uuid[]);
alter table public.feedback drop column if exists post_ids;
alter table public.feedback drop column if exists thread_ids;
alter table public.posts drop column if exists reach;
alter table public.feedback drop column if exists reach;
alter table public.forums drop column if exists reach;

select (select count(*) from public.posts where caption ~ '#[[:alnum:]]') as inlagg_med_taggar_i_texten,
       (select count(*) from public.feedback where body ~ '\]\((p|t):') as tradar_med_hanvisningar,
       (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT' and 'anon' = any (roles)) as policyer_for_besokare,
       (select count(*) from storage.buckets where id = 'meddelanden') as fillagring;
