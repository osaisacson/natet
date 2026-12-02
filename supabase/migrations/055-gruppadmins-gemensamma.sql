-- 055: Gruppens admins delar en tidslinje på adminsidan (som Redaktionens gemensamma): det som hänt
-- (verifierat, admins, tillagda och borttagna medlemmar, vänner) och admins kommentarer i trådar.
-- Bara gruppens admins (och Redaktionen för grupper utan admin) ser den. Övriga admins får en notis när någon skriver.

create table if not exists public.group_admin_notes (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  parent_id uuid references public.group_admin_notes(id) on delete cascade,
  author_id uuid references public.profiles(id) on delete set null default auth.uid(),
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists group_admin_notes_group on public.group_admin_notes (group_id, created_at);
alter table public.group_admin_notes enable row level security;
drop policy if exists "admins läser" on public.group_admin_notes;
create policy "admins läser" on public.group_admin_notes for select to authenticated using (public.is_admin(group_id));
drop policy if exists "admins skriver" on public.group_admin_notes;
create policy "admins skriver" on public.group_admin_notes for insert to authenticated with check (public.is_admin(group_id) and author_id = auth.uid());
drop policy if exists "ändra egen" on public.group_admin_notes;
create policy "ändra egen" on public.group_admin_notes for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists "ta bort egen" on public.group_admin_notes;
create policy "ta bort egen" on public.group_admin_notes for delete to authenticated using (author_id = auth.uid());

create or replace function public.on_group_admin_note() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    new.group_id := old.group_id; new.parent_id := old.parent_id; new.author_id := old.author_id;
    return new;
  end if;
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'admin_note', new.author_id, new.group_id, '#/grupp/' || new.group_id || '/admin',
    'skrev till admins i ' || (select name from groups where id = new.group_id) || ': ' || left(new.body, 60)
  from group_members gm where gm.group_id = new.group_id and gm.role = 'admin' and gm.user_id is distinct from new.author_id;
  return new;
end $$;
drop trigger if exists group_admin_note_insert on public.group_admin_notes;
create trigger group_admin_note_insert after insert on public.group_admin_notes for each row execute function public.on_group_admin_note();
drop trigger if exists group_admin_note_update on public.group_admin_notes;
create trigger group_admin_note_update before update on public.group_admin_notes for each row execute function public.on_group_admin_note();

-- Det som hänt (skrivs av databasen själv).
create table if not exists public.group_admin_log (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  summary text not null,
  created_at timestamptz not null default now()
);
create index if not exists group_admin_log_group on public.group_admin_log (group_id, created_at);
alter table public.group_admin_log enable row level security;
drop policy if exists "admins läser historiken" on public.group_admin_log;
create policy "admins läser historiken" on public.group_admin_log for select to authenticated using (public.is_admin(group_id));

create or replace function public.log_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; g uuid; s text;
begin
  if auth.uid() is null then return null; end if;
  if tg_table_name = 'group_members' then
    g := coalesce(new.group_id, old.group_id);
    select coalesce(name, 'någon') into who from profiles where id = coalesce(new.user_id, old.user_id);
    who := coalesce(who, 'någon');
    if tg_op = 'INSERT' then
      if new.user_id = auth.uid() then return null; end if;
      s := 'lade till ' || who;
    elsif tg_op = 'DELETE' then
      if old.user_id = auth.uid() then s := who || ' gick ur gruppen'; else s := 'tog bort ' || who || ' ur gruppen'; end if;
    else
      if new.verified is distinct from old.verified then s := case when new.verified then 'verifierade ' || who else 'tog bort verifieringen av ' || who end; end if;
      if new.role is distinct from old.role then s := concat_ws(' · ', s, case when new.role = 'admin' then 'gjorde ' || who || ' till admin' else 'tog bort ' || who || ' som admin' end); end if;
      if s is null then return null; end if;
    end if;
  else
    g := coalesce(new.group_id, old.group_id);
    select name into who from groups where id = coalesce(new.friend_id, old.friend_id);
    who := coalesce(who, 'en grupp');
    s := case when tg_op = 'INSERT' then 'la till ' || who || ' som vän' else 'tog bort ' || who || ' som vän' end;
  end if;
  -- Inte när gruppen eller kontot håller på att tas bort (då försvinner raderna ändå).
  if not exists (select 1 from groups where id = g) or not exists (select 1 from profiles where id = auth.uid()) then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary) values (g, auth.uid(), s);
  return null;
end $$;
drop trigger if exists members_admin_log on public.group_members;
create trigger members_admin_log after insert or update or delete on public.group_members for each row execute function public.log_group_admin();
drop trigger if exists friends_admin_log on public.group_friends;
create trigger friends_admin_log after insert or delete on public.group_friends for each row execute function public.log_group_admin();

select (select count(*) from pg_trigger where tgname in ('members_admin_log', 'friends_admin_log', 'group_admin_note_insert')) as triggers;
