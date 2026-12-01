-- 048: Bara verifierade medlemmar (och gruppens admins) ser det som är begränsat till en grupp – inlägg,
-- forumtrådar och gruppens samtal. Forumtrådar får grupp, plats och räckvidd som inlägg.
-- Grupperna sorteras efter när de senast lade upp något.

-- ---------- Verifierad medlem ----------
create or replace function public.is_verified_member(g uuid, u uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = u and (verified or role = 'admin'));
$$;

-- Inlägg som bara vissa grupper ser: författaren, Redaktionen och gruppernas verifierade medlemmar.
create or replace function public.can_see_post(p_visible uuid[], p_author uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = auth.uid() or public.is_editor()
    or exists (select 1 from group_members where user_id = auth.uid() and group_id = any(p_visible) and (verified or role = 'admin'));
$$;

-- Gruppens samtal: bara verifierade medlemmar (och admins).
create or replace function public.in_chat(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chats ch where ch.id = c and (
    (ch.group_id is null and exists (select 1 from chat_members m where m.chat_id = c and m.user_id = auth.uid()))
    or (ch.group_id is not null and public.is_verified_member(ch.group_id))));
$$;

create or replace function public.group_chat(p_group uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_verified_member(p_group) then raise exception 'Gruppens samtal är för verifierade medlemmar. Be en admin i gruppen verifiera dig.'; end if;
  select id into v_id from chats where group_id = p_group;
  if v_id is null then
    insert into chats (group_id, created_by) values (p_group, auth.uid()) on conflict (group_id) do nothing returning id into v_id;
    if v_id is null then select id into v_id from chats where group_id = p_group; end if;
  end if;
  return v_id;
end $$;

create or replace function public.chats_for(p_user uuid)
returns table (id uuid, title text, group_id uuid, group_name text, group_avatar text, last_message_at timestamptz,
  last_body text, last_from uuid, last_from_name text, unread int, muted boolean, member_names text, member_count int)
language sql stable security definer set search_path = public as $$
  select c.id, c.title, c.group_id, g.name, g.avatar_url, c.last_message_at, lm.body, lm.from_id, lp.name,
    (select count(*) from chat_messages x where x.chat_id = c.id and x.from_id is distinct from p_user
       and x.created_at > coalesce(cm.last_read_at, gm.joined_at, c.created_at))::int,
    coalesce(cm.muted, false),
    (select string_agg(p.name, ', ' order by p.name) from chat_members m2 join profiles p on p.id = m2.user_id where m2.chat_id = c.id and m2.user_id <> p_user),
    (case when c.group_id is null then (select count(*) from chat_members m3 where m3.chat_id = c.id)
          else (select count(*) from group_members m4 where m4.group_id = c.group_id and (m4.verified or m4.role = 'admin')) end)::int
  from chats c
  left join groups g on g.id = c.group_id
  left join group_members gm on gm.group_id = c.group_id and gm.user_id = p_user and (gm.verified or gm.role = 'admin')
  left join chat_members cm on cm.chat_id = c.id and cm.user_id = p_user
  left join lateral (select body, from_id from chat_messages where chat_id = c.id order by created_at desc limit 1) lm on true
  left join profiles lp on lp.id = lm.from_id
  where (c.group_id is null and cm.user_id is not null) or (c.group_id is not null and gm.user_id is not null and (lm.body is not null or cm.user_id is not null))
  order by c.last_message_at desc;
$$;
revoke execute on function public.chats_for(uuid) from public, anon, authenticated;

-- ---------- Forumtrådar: grupp, plats, räckvidd och "bara gruppen" ----------
alter table public.feedback add column if not exists group_id uuid references public.groups(id) on delete set null;
alter table public.feedback add column if not exists country text;
alter table public.feedback add column if not exists region text;
alter table public.feedback add column if not exists city text;
alter table public.feedback add column if not exists postcode text;
alter table public.feedback add column if not exists reach text check (reach is null or reach in ('district', 'city', 'region', 'country'));
alter table public.feedback add column if not exists visible_to uuid[];

drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to authenticated using (public.can_see_post(visible_to, author_id));
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to authenticated
  using (exists (select 1 from feedback f where f.id = feedback_id and public.can_see_post(f.visible_to, f.author_id)));
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and coalesce(array_length(post_ids, 1), 0) <= 20
    and (group_id is null or public.is_member(group_id)));

-- Region fylls i från staden, som för inlägg.
drop trigger if exists feedback_fill_region on public.feedback;
create trigger feedback_fill_region before insert or update of city, region on public.feedback for each row execute function public.fill_region();

-- Trådens text, inlägg och plats går att ändra (inte status eller samtal).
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
    if (new.title, new.body, new.post_ids) is distinct from (old.title, old.body, old.post_ids) then new.edited_at := now(); end if;
    if current_user not in ('postgres', 'supabase_admin') then
      new.status := old.status; new.forum_id := old.forum_id; new.author_id := old.author_id; new.created_at := old.created_at; new.last_activity_at := old.last_activity_at;
      if new.group_id is distinct from old.group_id and new.group_id is not null and not public.is_member(new.group_id) then new.group_id := old.group_id; end if;
    end if;
  elsif tg_table_name = 'feedback_comments' then
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    new.feedback_id := old.feedback_id; new.parent_id := old.parent_id; new.author_id := old.author_id;
  end if;
  return new;
end $$;

-- ---------- Grupperna överst: senast de lade upp något ----------
alter table public.groups add column if not exists last_post_at timestamptz;
update public.groups g set last_post_at = (select max(created_at) from public.posts p where p.group_id = g.id);
create or replace function public.on_post_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null then
    update groups set last_activity_at = now(), last_post_at = now() where id = new.group_id;
  end if;
  return new;
end $$;

-- ---------- Text ----------
update public.forums set description = 'Förslag och problem med appen. Redaktionen flyttar det som ska göras till Planerade och sedan Klara.' where slug = 'feedback';

select (select count(*) from public.groups where last_post_at is not null) as grupper_med_inlagg,
       (select count(*) from public.posts where cardinality(visible_to) > 0) as begransade_inlagg;
