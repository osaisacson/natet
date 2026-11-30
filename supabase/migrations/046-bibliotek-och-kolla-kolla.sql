-- 046: Minne heter nu Bibliotek. Redaktionen kan radera kategorier (och flytta inläggen).
-- Grupperna "Kolla kolla!" och "Inspo" tas bort: deras inlägg blir personliga inlägg i Biblioteket
-- under kategorierna "Kolla Kolla!" och "Inspo!". Redaktionens diskussion om grupperna finns kvar.
-- Redaktionens kommentarer kan besvaras i trådar (som i forumet).

-- ---------- Svar i Redaktionens diskussioner ----------
alter table public.editor_notes add column if not exists parent_id uuid references public.editor_notes(id) on delete cascade;

-- ---------- Radera en kategori i Biblioteket ----------
create or replace function public.delete_memory_theme(p_name text, p_move_to text default null) returns void
language plpgsql security definer set search_path = public as $$
declare dest text := nullif(btrim(coalesce(p_move_to, '')), ''); n int;
begin
  perform need_editor();
  if dest = p_name then dest := null; end if;
  if dest is not null then insert into memory_themes (name) values (dest) on conflict do nothing; end if;
  select count(*) into n from posts where p_name = any(memory_themes) or memory_theme = p_name;
  update posts set memory_themes = nullif(array(select distinct x from unnest(array_replace(memory_themes, p_name, dest)) x where x is not null), '{}')
    where p_name = any(memory_themes);
  update posts set memory_theme = dest where memory_theme = p_name;
  update memory_votes set themes = nullif(array(select distinct x from unnest(array_replace(themes, p_name, dest)) x where x is not null), '{}')
    where p_name = any(themes);
  update memory_votes set theme = dest where theme = p_name;
  delete from memory_themes where name = p_name;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'theme_delete', null, 'raderade kategorin ”' || p_name || '” i Biblioteket' ||
    case when dest is not null then ' och flyttade ' || n || ' inlägg till ”' || dest || '”' when n > 0 then ' (' || n || ' inlägg blev utan kategori)' else '' end);
end $$;
grant execute on function public.delete_memory_theme(text, text) to authenticated;

-- Namnbyte loggas nu som Biblioteket.
create or replace function public.rename_memory_theme(p_old text, p_new text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := btrim(p_new);
begin
  perform need_editor();
  if n = '' or length(n) > 40 then raise exception 'Skriv ett namn (högst 40 tecken).'; end if;
  if n = p_old then return; end if;
  if exists (select 1 from memory_themes where name = n) then
    delete from memory_themes where name = p_old;
  else
    update memory_themes set name = n where name = p_old;
    if not found then insert into memory_themes (name) values (n); end if;
  end if;
  update memory_votes set theme = n where theme = p_old;
  update memory_votes set themes = array(select distinct x from unnest(array_replace(themes, p_old, n)) x) where p_old = any(themes);
  update posts set memory_theme = n where memory_theme = p_old;
  update posts set memory_themes = array(select distinct x from unnest(array_replace(memory_themes, p_old, n)) x) where p_old = any(memory_themes);
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'theme_rename', null, 'bytte namn på kategorin ”' || p_old || '” till ”' || n || '” i Biblioteket');
end $$;

-- ---------- Borttagna grupper: en rad kvar så att länkar kan förklara vart inläggen tog vägen ----------
create table if not exists public.deleted_groups (
  id uuid primary key,
  name text not null,
  library_theme text,
  deleted_at timestamptz not null default now()
);
alter table public.deleted_groups enable row level security;
drop policy if exists "borttagna grupper syns" on public.deleted_groups;
create policy "borttagna grupper syns" on public.deleted_groups for select to authenticated using (true);

-- ---------- Kategorierna ----------
delete from public.memory_themes where name = 'Bibliotek';
update public.posts set memory_themes = nullif(array_remove(memory_themes, 'Bibliotek'), '{}') where 'Bibliotek' = any(memory_themes);
update public.memory_votes set themes = nullif(array_remove(themes, 'Bibliotek'), '{}') where 'Bibliotek' = any(themes);
update public.memory_votes set theme = null where theme = 'Bibliotek';
update public.posts set memory_theme = null where memory_theme = 'Bibliotek';
insert into public.memory_themes (name) values ('Kolla Kolla!'), ('Inspo!') on conflict do nothing;

-- ---------- Flytta inläggen och ta bort grupperna ----------
do $$
declare g record; t text;
begin
  perform set_config('app.pledges', '1', true);
  for g in select * from groups where name in ('Kolla kolla!', 'Inspo') and not locked loop
    t := case when g.name = 'Inspo' then 'Inspo!' else 'Kolla Kolla!' end;
    -- Inläggen blir personliga (postade av den som skrev dem), med gruppens plats, och sparas i Biblioteket.
    update posts set group_id = null, as_group = false,
      country = coalesce(country, g.country), region = coalesce(region, g.region), city = coalesce(city, g.city), postcode = coalesce(postcode, g.postcode),
      visible_to = nullif(array_remove(visible_to, g.id), '{}'),
      memory_themes = array(select distinct x from unnest(coalesce(memory_themes, '{}') || t) x)
    where group_id = g.id;
    insert into memory_votes (post_id, user_id, themes)
      select p.id, p.author_id, array[t] from posts p where t = any(p.memory_themes) and not exists (select 1 from memory_votes v where v.post_id = p.id and v.user_id = p.author_id)
    on conflict do nothing;
    update memory_votes v set themes = array(select distinct x from unnest(coalesce(v.themes, '{}') || t) x)
      from posts p where p.id = v.post_id and v.user_id = p.author_id and t = any(p.memory_themes) and not (t = any(coalesce(v.themes, '{}')));
    insert into deleted_groups (id, name, library_theme) values (g.id, g.name, t) on conflict (id) do nothing;
    insert into editor_log (actor_id, action, target_id, summary)
    values (null, 'group_removed', g.id, 'tog bort gruppen ' || g.name || ' – inläggen ligger nu i Biblioteket under ”' || t || '”');
    delete from groups where id = g.id;
  end loop;
end $$;

select (select string_agg(name, ', ' order by position, name) from public.memory_themes) as kategorier,
       (select count(*) from public.deleted_groups) as borttagna_grupper,
       (select count(*) from public.posts where 'Kolla Kolla!' = any(memory_themes)) as kolla_kolla;
