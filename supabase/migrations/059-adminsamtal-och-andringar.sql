-- 059: Samtalet med gruppens admins följer vilka som är admins, och ändringar i gruppen syns i gruppens panel.
-- Lägger till en kolumn och några funktioner – ändrar inget som redan finns.

-- Samtalet med gruppens admins: ett per grupp, deltagarna är alltid precis gruppens admins.
alter table public.chats add column if not exists admins_of uuid unique references public.groups(id) on delete cascade;

create or replace function public.sync_admin_chat(p_group uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_chat uuid;
begin
  select id into v_chat from chats where admins_of = p_group;
  if v_chat is null then return; end if;
  delete from chat_members cm where cm.chat_id = v_chat
    and not exists (select 1 from group_members gm where gm.group_id = p_group and gm.user_id = cm.user_id and gm.role = 'admin');
  insert into chat_members (chat_id, user_id)
  select v_chat, gm.user_id from group_members gm where gm.group_id = p_group and gm.role = 'admin'
  on conflict do nothing;
end $$;
revoke execute on function public.sync_admin_chat(uuid) from public, anon, authenticated;

-- Öppna samtalet: finns redan ett samtal med precis gruppens admins blir det samtalet, annars skapas ett.
create or replace function public.group_admin_chat(p_group uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_chat uuid; v_admins uuid[]; v_name text;
begin
  if auth.uid() is null then raise exception 'Logga in först.'; end if;
  if not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid() and role = 'admin') then
    raise exception 'Bara gruppens admins.';
  end if;
  select array_agg(user_id order by user_id) into v_admins from group_members where group_id = p_group and role = 'admin';
  select id into v_chat from chats where admins_of = p_group;
  if v_chat is null then
    select c.id into v_chat from chats c
    where c.group_id is null and c.admins_of is null
      and (select array_agg(m.user_id order by m.user_id) from chat_members m where m.chat_id = c.id) = v_admins
    order by c.last_message_at desc limit 1;
    if v_chat is not null then update chats set admins_of = p_group where id = v_chat; end if;
  end if;
  if v_chat is null then
    if coalesce(array_length(v_admins, 1), 0) < 2 then raise exception 'Gruppen har inga andra admins än du.'; end if;
    select name into v_name from groups where id = p_group;
    insert into chats (title, created_by, admins_of) values ('Admins · ' || v_name, auth.uid(), p_group) returning id into v_chat;
  end if;
  perform public.sync_admin_chat(p_group);
  return v_chat;
end $$;

-- När någon blir admin, slutar vara admin eller lämnar gruppen följer samtalet med.
create or replace function public.on_admins_changed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.sync_admin_chat(coalesce(new.group_id, old.group_id));
  return null;
end $$;
drop trigger if exists group_admins_changed on public.group_members;
create trigger group_admins_changed after insert or delete or update of role on public.group_members
  for each row execute function public.on_admins_changed();

-- I adminsamtalet bestäms deltagarna av vilka som är admins – där lägger man inte till folk för hand.
create or replace function public.add_chat_members(p_chat uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.in_chat(p_chat) or exists (select 1 from chats where id = p_chat and (group_id is not null or admins_of is not null)) then raise exception 'Det går inte här.'; end if;
  insert into chat_members (chat_id, user_id) select p_chat, u from unnest(p_users) u where exists (select 1 from profiles p where p.id = u)
  on conflict do nothing;
end $$;

-- Ändringar i gruppen (namn, beskrivning, bild, plats …) hamnar i gruppens panel, med vem som gjorde dem.
create or replace function public.log_group_settings() returns trigger
language plpgsql security definer set search_path = public as $$
declare s text[] := '{}';
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) then return null; end if;
  if new.name is distinct from old.name then s := s || ('bytte namn från ' || old.name || ' till ' || new.name); end if;
  if new.description is distinct from old.description then s := s || 'ändrade beskrivningen'::text; end if;
  if new.homepage is distinct from old.homepage then s := s || 'ändrade hemsidan'::text; end if;
  if new.avatar_url is distinct from old.avatar_url then s := s || 'bytte bild'::text; end if;
  if (new.country, new.region, new.city, new.address, new.postcode) is distinct from (old.country, old.region, old.city, old.address, old.postcode) then
    s := s || 'ändrade platsen'::text;
  end if;
  if new.self_type is distinct from old.self_type then
    s := s || ('sa att gruppen är ' || case when new.self_type = 'actor' then 'en aktör' else 'en grupp' end);
  end if;
  if new.friends_enabled is distinct from old.friends_enabled then
    s := s || (case when new.friends_enabled then 'slog på vänner' else 'stängde av vänner' end);
  end if;
  if new.verified_at is distinct from old.verified_at or new.actor is distinct from old.actor then
    s := s || (case when new.verified_at is null then 'tog bort verifieringen av gruppen'
      when new.actor then 'verifierade gruppen som aktör (Redaktionen)' else 'verifierade gruppen (Redaktionen)' end);
  end if;
  if cardinality(s) = 0 then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary, kind) values (new.id, auth.uid(), array_to_string(s, ' · '), 'settings');
  return null;
end $$;
drop trigger if exists group_settings_logged on public.groups;
create trigger group_settings_logged after update on public.groups for each row execute function public.log_group_settings();

-- Projekt: lagt till, ändrat eller borttaget.
create or replace function public.log_group_highlight() returns trigger
language plpgsql security definer set search_path = public as $$
declare g uuid := coalesce(new.group_id, old.group_id);
begin
  if auth.uid() is null or not exists (select 1 from profiles where id = auth.uid()) or not exists (select 1 from groups where id = g) then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary, kind) values (g, auth.uid(),
    case tg_op when 'INSERT' then 'lade till projektet ' || new.title when 'DELETE' then 'tog bort projektet ' || old.title else 'ändrade projektet ' || new.title end,
    'settings');
  return null;
end $$;
drop trigger if exists group_highlight_logged on public.highlights;
create trigger group_highlight_logged after insert or update or delete on public.highlights for each row execute function public.log_group_highlight();

select (select count(*) from information_schema.columns where table_name = 'chats' and column_name = 'admins_of')
     + (select count(*) from pg_trigger where tgname in ('group_admins_changed', 'group_settings_logged', 'group_highlight_logged')) as klart;  -- ska vara 4
