-- 081: Anonyma inlägg.
-- Ett anonymt inlägg har ingen författare i posts (author_id är tomt), så ingen kan se vem som lagt upp det - inte ens
-- genom att läsa databasen direkt. Vem som äger det står i post_owners, som bara ägaren själv kan läsa. Ägaren kan
-- ändra och ta bort sitt inlägg och får notiser om kommentarer. Ett anonymt inlägg hör aldrig till en grupp och syns
-- inte på någon profil - bara i de flikar där det hör hemma.

alter table public.posts add column if not exists anonymous boolean not null default false;
alter table public.posts alter column author_id drop not null;

create table if not exists public.post_owners (
  post_id uuid primary key references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade
);
create index if not exists post_owners_user_idx on public.post_owners (user_id);
alter table public.post_owners enable row level security;
drop policy if exists "egna anonyma inlägg" on public.post_owners;
create policy "egna anonyma inlägg" on public.post_owners for select to authenticated using (user_id = auth.uid());

-- Äger jag det här anonyma inlägget?
create or replace function public.owns_anon_post(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from post_owners where post_id = p and user_id = auth.uid());
$$;
grant execute on function public.owns_anon_post(uuid) to authenticated;

-- Författaren - eller ägaren av ett anonymt inlägg.
create or replace function public.is_post_author(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = p and author_id = auth.uid()) or public.owns_anon_post(p);
$$;

-- Innan ett anonymt inlägg sparas: ingen författare, ingen grupp, ingen finansiering. Anonymt går inte att slå på
-- eller av i efterhand.
create or replace function public.anon_post_before() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.anonymous := old.anonymous;
    if old.anonymous then new.author_id := null; end if;
  end if;
  if new.anonymous then
    if new.group_id is not null or new.as_group then raise exception 'Ett anonymt inlägg kan inte höra till en grupp.'; end if;
    if new.kind = 'finansiering' or new.fin_total is not null then raise exception 'Finansiering kan inte läggas upp anonymt.'; end if;
    new.author_id := null;
  end if;
  return new;
end $$;
drop trigger if exists posts_anon_before on public.posts;
create trigger posts_anon_before before insert or update on public.posts for each row execute function public.anon_post_before();

-- När ett anonymt inlägg skapats: kom ihåg vem som äger det.
create or replace function public.anon_post_after() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.anonymous and auth.uid() is not null then
    insert into post_owners (post_id, user_id) values (new.id, auth.uid()) on conflict (post_id) do nothing;
  end if;
  return new;
end $$;
drop trigger if exists posts_anon_after on public.posts;
create trigger posts_anon_after after insert on public.posts for each row execute function public.anon_post_after();

-- Tar man bort sitt konto försvinner ens anonyma inlägg också.
create or replace function public.anon_owner_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from posts where id = old.post_id and anonymous;
  return old;
end $$;
drop trigger if exists post_owners_gone on public.post_owners;
create trigger post_owners_gone after delete on public.post_owners for each row execute function public.anon_owner_gone();

-- Rättigheter på inlägg: ägaren av ett anonymt inlägg räknas som författare.
drop policy if exists "posta själv, i egna grupper" on public.posts;
create policy "posta själv, i egna grupper" on public.posts for insert to authenticated
  with check ((author_id = auth.uid() or (anonymous and author_id is null and group_id is null and not as_group))
    and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));
drop policy if exists "författaren ändrar" on public.posts;
create policy "författaren ändrar" on public.posts for update to authenticated
  using (author_id = auth.uid() or (anonymous and public.owns_anon_post(id)))
  with check ((author_id = auth.uid() or (anonymous and author_id is null and group_id is null and not as_group and public.owns_anon_post(id)))
    and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));
drop policy if exists "författaren eller gruppadmin tar bort" on public.posts;
create policy "författaren eller gruppadmin tar bort" on public.posts for delete to authenticated
  using (author_id = auth.uid() or (anonymous and public.owns_anon_post(id)) or (group_id is not null and public.is_admin(group_id)));

drop policy if exists "författaren hanterar bilder" on public.post_slides;
create policy "författaren hanterar bilder" on public.post_slides for all to authenticated
  using (public.is_post_author(post_id))
  with check (public.is_post_author(post_id));

-- Bilder i anonyma inlägg läggs i mappen anon/ (inte i ens egen mapp, som har ens id i namnet).
drop policy if exists "ladda upp anonyma bilder" on storage.objects;
create policy "ladda upp anonyma bilder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'anon');

-- Notiser om kommentarer på anonyma inlägg: till ägaren, utan att någon annan får veta vem det är.
create or replace function public.anon_post_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_parent comments;
begin
  select o.user_id into v_owner from posts p join post_owners o on o.post_id = p.id where p.id = new.post_id and p.anonymous;
  if v_owner is null then return new; end if;
  if v_owner is distinct from new.author_id then
    insert into notifications (user_id, kind, actor_id, post_id, body)
    values (v_owner, 'comment', new.author_id, new.post_id,
      case when new.parent_id is not null then 'svarade i en tråd på ditt anonyma inlägg: ' || left(new.body, 80)
           else 'kommenterade ditt anonyma inlägg: ' || left(new.body, 80) end);
  end if;
  -- Svar på en kommentar (den vanliga notisen hoppas över när inlägget saknar författare).
  if new.parent_id is not null then
    select * into v_parent from comments where id = new.parent_id;
    if v_parent.author_id is distinct from new.author_id and v_parent.author_id is distinct from v_owner then
      insert into notifications (user_id, kind, actor_id, post_id, body)
      values (v_parent.author_id, 'reply', new.author_id, new.post_id, 'svarade på din kommentar: ' || left(new.body, 80));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists comments_anon_post on public.comments;
create trigger comments_anon_post after insert on public.comments for each row execute function public.anon_post_comment();
