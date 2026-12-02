-- 054: Vänner mellan grupper och aktörer. En grupps admins väljer andra grupper/aktörer som vänner (visas över Projekt
-- och i nätverksgrafen). Kan stängas av i gruppens inställningar. Vännens admins får en notis.

alter table public.groups add column if not exists friends_enabled boolean not null default true;

create table if not exists public.group_friends (
  group_id uuid not null references public.groups(id) on delete cascade,
  friend_id uuid not null references public.groups(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (group_id, friend_id),
  check (group_id <> friend_id)
);
create index if not exists group_friends_friend on public.group_friends (friend_id);
alter table public.group_friends enable row level security;
drop policy if exists "vänner syns" on public.group_friends;
create policy "vänner syns" on public.group_friends for select to anon, authenticated using (true);
drop policy if exists "admins väljer vänner" on public.group_friends;
create policy "admins väljer vänner" on public.group_friends for insert to authenticated with check (public.is_admin(group_id) and created_by = auth.uid());
drop policy if exists "admins tar bort vänner" on public.group_friends;
create policy "admins tar bort vänner" on public.group_friends for delete to authenticated using (public.is_admin(group_id));

create or replace function public.on_group_friend() returns trigger
language plpgsql security definer set search_path = public as $$
declare gname text; fname text;
begin
  select name into gname from groups where id = new.group_id;
  select name into fname from groups where id = new.friend_id;
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'friend', new.created_by, new.group_id, '#/grupp/' || new.group_id, 'la till ' || fname || ' som vän till ' || gname
  from group_members gm where gm.group_id = new.friend_id and gm.role = 'admin' and gm.user_id is distinct from new.created_by;
  return null;
end $$;
drop trigger if exists group_friend_notify on public.group_friends;
create trigger group_friend_notify after insert on public.group_friends for each row execute function public.on_group_friend();

select (select count(*) from public.group_friends) as vanskaper,
       (select count(*) from public.groups where friends_enabled) as grupper_med_vanner;
