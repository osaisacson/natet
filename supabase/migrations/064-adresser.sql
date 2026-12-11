-- 064: Egen adress för personer, grupper och aktörer: natet.org/namn (t.ex. natet.org/maja-ek).
-- Personer och grupper delar namnen, så samma namn kan bara finnas en gång. Namnet sätts av sig självt från
-- namnet (åäö → aao, mellanslag → -), och får -2, -3 … om det redan är taget. Det ändras inte när man byter namn,
-- så länkar som delats fortsätter att fungera. Samma regel finns i js/util.js (slugify).

create or replace function public.slugify(t text) returns text language sql immutable as $$
  select nullif(rtrim(left(trim(both '-' from regexp_replace(
    translate(lower(coalesce(t, '')), 'åäàáâãæçèéêëìíîïñòóôõöøùúûüýÿ', 'aaaaaaaceeeeiiiinoooooouuuuyy'),
    '[^a-z0-9]+', '-', 'g')), 40), '-'), '')
$$;

-- Namn som redan är mappar eller sidor på natet.org.
create or replace function public.handle_reserved(h text) returns boolean language sql immutable as $$
  select h = any (array['js', 'css', 'icons', 'tools', 'scripts', 'supabase', 'om', 'ny', 'sok', 'grupp', 'profil', 'post', 'karta', 'natverk',
    'kalender', 'meddelanden', 'samtal', 'notiser', 'hjalp', 'admin', 'redaktion', 'installningar', 'integritet', 'index', 'api', 'ap', 'well-known'])
$$;

alter table public.profiles add column if not exists handle text;
alter table public.groups add column if not exists handle text;
create unique index if not exists profiles_handle_key on public.profiles (handle);
create unique index if not exists groups_handle_key on public.groups (handle);

-- Ett ledigt namn utifrån ett önskat (bara databasen själv använder den).
create or replace function public.free_handle(wanted text) returns text language plpgsql security definer set search_path = public as $$
declare base text := coalesce(public.slugify(wanted), 'namn'); h text; i int := 2;
begin
  if char_length(base) < 2 then base := 'namn'; end if;
  h := base;
  while public.handle_reserved(h) or exists (select 1 from profiles where handle = h) or exists (select 1 from groups where handle = h) loop
    h := left(base, 36) || '-' || i; i := i + 1;
  end loop;
  return h;
end $$;
revoke execute on function public.free_handle(text) from public, anon, authenticated;

-- Nya personer och grupper får ett namn direkt. Ett namn kan inte ändras i efterhand (då slutar delade länkar fungera).
create or replace function public.set_handle() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then new.handle := old.handle; end if;
  if new.handle is null then new.handle := public.free_handle(new.name); end if;
  return new;
end $$;
drop trigger if exists profiles_handle on public.profiles;
create trigger profiles_handle before insert or update on public.profiles for each row execute function public.set_handle();
drop trigger if exists groups_handle on public.groups;
create trigger groups_handle before insert or update on public.groups for each row execute function public.set_handle();

-- Alla som redan finns: äldst först får det rena namnet (grupper och personer i samma ordning).
do $$
declare r record;
begin
  for r in (select 'g' as t, id, name, created_at from groups where handle is null
            union all select 'p', id, name, created_at from profiles where handle is null order by created_at) loop
    if r.t = 'g' then update groups set handle = public.free_handle(r.name) where id = r.id;
    else update profiles set handle = public.free_handle(r.name) where id = r.id; end if;
  end loop;
end $$;

select 'ok' as adresser, (select count(*) from groups where handle is null) as grupper_utan, (select count(*) from profiles where handle is null) as personer_utan;
