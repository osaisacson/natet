-- 068: Nivån appen startar på väljs nu i Algoritm (sparas i webbläsaren), inte i profilen.
-- Kolumnen level i home_places tas bort, och nya konton sparar inte längre någon nivå.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb); h jsonb := m->'home';
begin
  insert into profiles (id, name, nickname, avatar_url)
  values (
    new.id,
    coalesce(nullif(trim(m->>'name'), ''), nullif(trim(m->>'full_name'), ''), split_part(new.email, '@', 1)),
    nullif(trim(m->>'nickname'), ''),
    coalesce(nullif(m->>'avatar_url', ''), nullif(m->>'picture', ''))   -- profilbild från Google
  );
  if jsonb_typeof(h) = 'object' and nullif(trim(h->>'country'), '') is not null then
    insert into home_places (user_id, country, region, city, postcode, district)
    values (new.id, trim(h->>'country'), nullif(trim(h->>'region'), ''), nullif(trim(h->>'city'), ''),
      nullif(trim(h->>'postcode'), ''), nullif(h->>'district', ''));
  end if;
  return new;
end $$;
alter table public.home_places drop column if exists level;
select 'ok' as utan_startniva;
