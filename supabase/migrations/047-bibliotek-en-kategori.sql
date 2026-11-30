-- 047: Biblioteket utan räknare. Ett inlägg ligger i Biblioteket eller inte. Den som lägger till det först väljer
-- kategori; Redaktionen kan sedan ändra den. Den som lade till det (och Redaktionen) kan ta bort det igen.
alter table public.posts add column if not exists memory_added_by uuid references public.profiles(id) on delete set null;
alter table public.posts add column if not exists memory_added_at timestamptz;

-- Det som sparats förut: kategorin från den första som sparade (om Redaktionen inte redan valt).
update public.posts p set
  memory_themes = coalesce(p.memory_themes, (select coalesce(v.themes, case when v.theme is not null then array[v.theme] end) from public.memory_votes v
    where v.post_id = p.id and (v.themes is not null or v.theme is not null) order by v.created_at limit 1)),
  memory_added_by = (select v.user_id from public.memory_votes v where v.post_id = p.id order by v.created_at limit 1),
  memory_added_at = (select min(v.created_at) from public.memory_votes v where v.post_id = p.id)
where exists (select 1 from public.memory_votes v where v.post_id = p.id) and p.memory_added_at is null;
update public.posts set memory_added_at = coalesce(memory_added_at, created_at) where memory_themes is not null and memory_added_at is null;

create or replace function public.add_to_library(p_post uuid, p_themes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare list text[] := array(select distinct btrim(x) from unnest(coalesce(p_themes, '{}')) x where btrim(x) <> ''); t text; cur text[];
begin
  if auth.uid() is null then raise exception 'Logga in först.'; end if;
  if cardinality(list) = 0 then raise exception 'Välj en kategori.'; end if;
  select memory_themes into cur from posts where id = p_post;
  if not found then raise exception 'Inlägget finns inte.'; end if;
  if cur is not null and cardinality(cur) > 0 then raise exception 'Inlägget finns redan i Biblioteket (under %).', array_to_string(cur, ', '); end if;
  foreach t in array list loop insert into memory_themes (name) values (t) on conflict do nothing; end loop;
  perform set_config('app.pledges', '1', true);
  update posts set memory_themes = list, memory_added_by = auth.uid(), memory_added_at = now() where id = p_post;
end $$;
grant execute on function public.add_to_library(uuid, text[]) to authenticated;

create or replace function public.remove_from_library(p_post uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p posts;
begin
  select * into p from posts where id = p_post;
  if p.id is null then raise exception 'Inlägget finns inte.'; end if;
  if p.memory_added_by is distinct from auth.uid() and not public.is_editor() then raise exception 'Bara den som lade till inlägget eller Redaktionen kan ta bort det ur Biblioteket.'; end if;
  perform set_config('app.pledges', '1', true);
  update posts set memory_themes = null, memory_theme = null, memory_added_by = null, memory_added_at = null where id = p_post;
  delete from memory_votes where post_id = p_post;
  if public.is_editor() and p.memory_added_by is distinct from auth.uid() then
    insert into editor_log (actor_id, action, target_id, summary)
    values (auth.uid(), 'post_theme', p_post, 'tog bort ”' || coalesce(nullif(left(p.caption, 50), ''), 'inlägg') || '” ur Biblioteket');
  end if;
end $$;
grant execute on function public.remove_from_library(uuid) to authenticated;

-- Redaktionen ändrar kategori (eller lägger till ett inlägg direkt).
create or replace function public.set_post_themes(p_post uuid, p_themes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare t text; list text[] := array(select distinct btrim(x) from unnest(coalesce(p_themes, '{}')) x where btrim(x) <> ''); c text;
begin
  perform need_editor();
  foreach t in array list loop insert into memory_themes (name) values (t) on conflict do nothing; end loop;
  select coalesce(nullif(left(caption, 50), ''), 'inlägg') into c from posts where id = p_post;
  if c is null then raise exception 'Inlägget finns inte.'; end if;
  perform set_config('app.pledges', '1', true);
  update posts set memory_themes = case when cardinality(list) = 0 then null else list end, memory_theme = null,
    memory_added_by = case when cardinality(list) = 0 then null else coalesce(memory_added_by, auth.uid()) end,
    memory_added_at = case when cardinality(list) = 0 then null else coalesce(memory_added_at, now()) end
  where id = p_post;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'post_theme', p_post, 'satte kategorin för ”' || c || '” i Biblioteket: ' || coalesce(nullif(array_to_string(list, ', '), ''), 'ingen (borttaget)'));
end $$;

select (select count(*) from public.posts where memory_themes is not null) as i_biblioteket;
