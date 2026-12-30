-- 082: Visa var man håller till, ner till postnummer - bara för den som godkänt det.
-- shown_at är när personen godkände. Tomt = bara personen själv kan läsa platsen, som tidigare. Ingen befintlig plats
-- blir synlig av den här filen. Besökare utan konto kan aldrig läsa platserna.
alter table public.home_places add column if not exists shown_at timestamptz;

drop policy if exists "godkänd plats syns" on public.home_places;
create policy "godkänd plats syns" on public.home_places for select to authenticated using (shown_at is not null);

-- Nya konton: krysset följer med när kontot skapas.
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
    insert into home_places (user_id, country, region, city, postcode, district, shown_at)
    values (new.id, trim(h->>'country'), nullif(trim(h->>'region'), ''), nullif(trim(h->>'city'), ''),
      nullif(trim(h->>'postcode'), ''), nullif(h->>'district', ''), case when m->>'show_place' = 'true' then now() end);
  end if;
  return new;
end $$;

-- Så att appen känner till den nya kolumnen direkt.
notify pgrst, 'reload schema';
