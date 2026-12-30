-- =====================================================================
-- Nätet – databas för Supabase
-- Klistra in hela filen i Supabase → SQL Editor → Run.
-- Kör sedan seed.sql om du vill ha exempeldata.
-- =====================================================================

-- ---------- Tabeller --------------------------------------------------

create table public.profiles (
  id uuid primary key,                      -- samma id som auth.users (exempelanvändare saknar inloggning)
  name text not null,
  nickname text,
  avatar_url text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Var man håller till – syns bara för en själv (se policyn längre ner).
create table public.home_places (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  country text, region text, city text,
  postcode text,                     -- stadsdelen räknas från de tre första siffrorna
  district text,                     -- stadsdelens namn (från OpenStreetMap), om det hittades
  updated_at timestamptz not null default now()
);

create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text not null default '',
  homepage text,
  imported_from text,              -- t.ex. 'byggemenskaper.se': hämtad därifrån, visas med en banner tills gruppen fått en egen admin
  country text,                              -- land, region och stad: flödet kan visas per plats
  region text,
  city text,
  address text,                              -- gatuadress eller område, visas på kartan
  postcode text,
  lat double precision,
  lng double precision,
  avatar_url text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now(),
  succession_notified_at timestamptz         -- när admins mejlades om att gruppen saknar aktiv admin
);

create table public.group_members (
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

create table public.highlights (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  title text not null,
  post_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create table public.categories (
  name text primary key,
  created_at timestamptz not null default now()
);

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.groups(id) on delete set null,
  caption text not null default '',
  kind text not null default 'vanlig' check (kind in ('vanlig', 'finansiering', 'lokal')),
  is_resource boolean not null default false,  -- något andra kan ha nytta av (har ämnen, är finansiering eller lokal)
  categories text[] not null default '{}',     -- ämnen, t.ex. Energi, Byggmetod, Off-grid
  space_functions text[] not null default '{}', -- lokaler: vad lokalen kan användas till
  space_cost text check (space_cost in ('gratis', 'gentjanst', 'kostar')),
  space_price text,
  is_event boolean not null default false,     -- evenemang: datum, tid, plats och anmälan
  event_start timestamptz,
  event_end timestamptz,
  event_address text,
  event_postcode text,
  event_city text,
  event_region text,
  event_country text,
  event_lat double precision,
  event_lng double precision,
  event_rsvp boolean not null default true,   -- får folk anmäla intresse?
  fin_total numeric check (fin_total is null or fin_total > 0),
  fin_mode text check (fin_mode in ('single', 'split')),
  fin_expires_at timestamptz,
  fin_closed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
create index posts_created_idx on public.posts (created_at desc);
create index posts_group_idx on public.posts (group_id);
create index posts_author_idx on public.posts (author_id);

create table public.post_slides (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  position int not null default 0,
  image_url text not null,
  text text not null default ''
);
create index post_slides_post_idx on public.post_slides (post_id);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  group_id uuid references public.groups(id) on delete set null,      -- ansökningar görs i en grupps namn
  parent_id uuid references public.comments(id) on delete cascade,    -- svar i tråd
  body text not null,
  created_at timestamptz not null default now(),
  applied_amount numeric,                      -- satt om kommentaren är en ansökan
  status text check (status in ('applied', 'granted', 'denied', 'paid')),
  decided_at timestamptz,
  paid_at timestamptz
);
create index comments_post_idx on public.comments (post_id);

-- Swishnummer/bankkonto. Syns bara för den som sökt och den som delar ut.
create table public.payouts (
  comment_id uuid primary key references public.comments(id) on delete cascade,
  details text not null
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null,                          -- comment | application | decision | paid | admin
  actor_id uuid references public.profiles(id) on delete set null,
  post_id uuid references public.posts(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  body text not null,
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null references public.profiles(id) on delete cascade,
  to_id uuid not null references public.profiles(id) on delete cascade,
  body text not null check (length(trim(body)) > 0),
  read boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_to_idx on public.messages (to_id, created_at desc);
create index messages_from_idx on public.messages (from_id, created_at desc);

-- Mejl som ska skickas (t.ex. när en grupp saknar aktiv admin). Se README.
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  to_email text not null,
  subject text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

insert into public.categories (name) values ('Energi'), ('Byggmetod'), ('Off-grid'), ('Vatten'), ('Avfall'), ('Mat'), ('Ekonomi');

-- ---------- Hjälpfunktioner -------------------------------------------

-- Medlem = godkänd (verifierad) av en admin, eller admin. "Gå med" utan godkännande är bara en förfrågan.
create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid() and (verified or role = 'admin'));
$$;

create or replace function public.is_admin(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid() and role = 'admin');
$$;

-- ---------- Triggers ---------------------------------------------------

-- Ny inloggning → ny profil (namnet skickas med vid registrering)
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
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Den som skapar en grupp blir admin
create or replace function public.on_group_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.created_by is not null then
    insert into group_members (group_id, user_id, role) values (new.id, new.created_by, 'admin')
    on conflict (group_id, user_id) do update set role = 'admin';
  end if;
  return new;
end $$;
create trigger group_created after insert on public.groups
  for each row execute function public.on_group_created();

-- Nytt inlägg = aktivitet i gruppen
create or replace function public.on_post_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.group_id is not null then
    update groups set last_activity_at = now() where id = new.group_id;
  end if;
  return new;
end $$;
create trigger post_created after insert on public.posts
  for each row execute function public.on_post_created();

-- Ny kommentar = aktivitet på inlägget och i gruppen, + notiser
create or replace function public.on_comment_created() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_post posts; v_parent comments; v_group text;
begin
  select * into v_post from posts where id = new.post_id;
  if new.parent_id is not null then
    select * into v_parent from comments where id = new.parent_id;
    if v_parent.post_id is distinct from new.post_id then raise exception 'Svaret hör inte till samma inlägg.'; end if;
  end if;
  update posts set last_activity_at = now() where id = new.post_id;
  if v_post.group_id is not null then
    update groups set last_activity_at = now() where id = v_post.group_id;
  end if;
  if v_post.author_id <> new.author_id then
    select name into v_group from groups where id = new.group_id;
    insert into notifications (user_id, kind, actor_id, post_id, body)
    values (
      v_post.author_id,
      case when new.status = 'applied' then 'application' else 'comment' end,
      new.author_id, new.post_id,
      case when new.status = 'applied' then 'ansökte om ' || new.applied_amount || ' kr för ' || coalesce(v_group, 'sin grupp')
           when new.parent_id is not null then 'svarade i en tråd på ditt inlägg: ' || left(new.body, 80)
           else 'kommenterade: ' || left(new.body, 80) end
    );
  end if;
  if v_parent.id is not null and v_parent.author_id <> new.author_id and v_parent.author_id <> v_post.author_id then
    insert into notifications (user_id, kind, actor_id, post_id, body)
    values (v_parent.author_id, 'reply', new.author_id, new.post_id, 'svarade på din kommentar: ' || left(new.body, 80));
  end if;
  return new;
end $$;
create trigger comment_created after insert on public.comments
  for each row execute function public.on_comment_created();

-- En grupp med medlemmar ska alltid ha minst en admin.
-- Lämnar sista admin → den som varit med längst blir admin.
create or replace function public.ensure_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_gid uuid; v_user uuid; v_name text;
begin
  v_gid := case when tg_op = 'DELETE' then old.group_id else new.group_id end;
  if not exists (select 1 from groups where id = v_gid) then return null; end if;
  if exists (select 1 from group_members where group_id = v_gid and role = 'admin') then return null; end if;
  select user_id into v_user from group_members where group_id = v_gid order by joined_at limit 1;
  if v_user is null then return null; end if;
  perform set_config('app.auto_promote', '1', true);
  update group_members set role = 'admin' where group_id = v_gid and user_id = v_user;
  perform set_config('app.auto_promote', '', true);
  select name into v_name from groups where id = v_gid;
  insert into notifications (user_id, kind, group_id, body)
  values (v_user, 'admin', v_gid, 'Du är nu admin för ' || v_name || ' eftersom gruppen saknade admin.');
  return null;
end $$;
create trigger group_members_admin after delete or update on public.group_members
  for each row execute function public.ensure_group_admin();

-- Notis när någon görs till admin
create or replace function public.on_admin_granted() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if new.role = 'admin' and old.role <> 'admin' and auth.uid() is not null and auth.uid() <> new.user_id
     and coalesce(current_setting('app.auto_promote', true), '') <> '1' then
    select name into v_name from groups where id = new.group_id;
    insert into notifications (user_id, kind, actor_id, group_id, body)
    values (new.user_id, 'admin', auth.uid(), new.group_id, 'gjorde dig till admin för ' || v_name);
  end if;
  return new;
end $$;
create trigger group_members_admin_granted after update on public.group_members
  for each row execute function public.on_admin_granted();

-- ---------- Funktioner som appen anropar ------------------------------

-- Markera att man är aktiv (används för att se om admins är inaktiva)
create or replace function public.touch() returns void
language sql security definer set search_path = public as $$
  update profiles set last_seen_at = now() where id = auth.uid();
$$;

create or replace function public.apply_for_funding(p_post uuid, p_group uuid, p_body text, p_amount numeric, p_payout text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_post posts; v_used numeric; v_amount numeric := p_amount; v_id uuid;
begin
  if auth.uid() is null then raise exception 'Du måste vara inloggad.'; end if;
  if p_group is null or not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid()) then
    raise exception 'Välj en grupp du är med i att söka för.';
  end if;
  select * into v_post from posts where id = p_post;
  if v_post.id is null or v_post.fin_total is null then raise exception 'Inlägget är ingen finansiering.'; end if;
  if v_post.author_id = auth.uid() then raise exception 'Du kan inte söka från din egen finansiering.'; end if;
  if v_post.fin_closed or (v_post.fin_expires_at is not null and v_post.fin_expires_at < now()) then
    raise exception 'Finansieringen är stängd.';
  end if;
  if v_post.fin_mode = 'single' then v_amount := v_post.fin_total; end if;
  if v_amount is null or v_amount <= 0 then raise exception 'Ange ett belopp.'; end if;
  select coalesce(sum(applied_amount), 0) into v_used from comments where post_id = p_post and status in ('granted', 'paid');
  if v_amount > v_post.fin_total - v_used then
    raise exception 'Beloppet är större än det som finns kvar (% kr).', v_post.fin_total - v_used;
  end if;
  if coalesce(trim(p_body), '') = '' then raise exception 'Skriv en motivering.'; end if;
  if coalesce(trim(p_payout), '') = '' then raise exception 'Ange swishnummer eller bankkonto.'; end if;
  insert into comments (post_id, author_id, group_id, body, applied_amount, status)
  values (p_post, auth.uid(), p_group, trim(p_body), v_amount, 'applied') returning id into v_id;
  insert into payouts (comment_id, details) values (v_id, trim(p_payout));
  return v_id;
end $$;

create or replace function public.decide_application(p_comment uuid, p_decision text)
returns void language plpgsql security definer set search_path = public as $$
declare v_c comments; v_post posts; v_used numeric;
begin
  select * into v_c from comments where id = p_comment;
  select * into v_post from posts where id = v_c.post_id;
  if v_post.author_id is distinct from auth.uid() then raise exception 'Bara den som delar ut pengarna kan besluta.'; end if;
  if v_c.status is distinct from 'applied' then raise exception 'Ansökan är redan behandlad.'; end if;
  if p_decision not in ('granted', 'denied') then raise exception 'Ogiltigt beslut.'; end if;
  if p_decision = 'granted' then
    select coalesce(sum(applied_amount), 0) into v_used from comments where post_id = v_post.id and status in ('granted', 'paid');
    if v_c.applied_amount > v_post.fin_total - v_used then raise exception 'Det finns inte tillräckligt kvar för att bevilja.'; end if;
  end if;
  update comments set status = p_decision, decided_at = now() where id = p_comment;
  insert into notifications (user_id, kind, actor_id, post_id, body)
  values (v_c.author_id, 'decision', auth.uid(), v_post.id,
          case when p_decision = 'granted' then 'beviljade din ansökan på ' || v_c.applied_amount || ' kr'
               else 'avslog din ansökan' end);
  -- Den som sökt får ett meddelande (syns under meddelanden uppe till höger)
  insert into messages (from_id, to_id, body)
  values (auth.uid(), v_c.author_id,
          case when p_decision = 'granted'
               then 'Er ansökan på ' || v_c.applied_amount || ' kr har beviljats. Jag hör av mig när pengarna är skickade. #/post/' || v_post.id
               else 'Er ansökan på ' || v_c.applied_amount || ' kr fick tyvärr avslag den här gången. #/post/' || v_post.id end);
end $$;

create or replace function public.mark_paid(p_comment uuid)
returns void language plpgsql security definer set search_path = public as $$
declare v_c comments; v_post posts;
begin
  select * into v_c from comments where id = p_comment;
  select * into v_post from posts where id = v_c.post_id;
  if v_post.author_id is distinct from auth.uid() then raise exception 'Bara den som delar ut pengarna kan markera utbetalningar.'; end if;
  if v_c.status is distinct from 'granted' then raise exception 'Ansökan är inte beviljad.'; end if;
  update comments set status = 'paid', paid_at = now() where id = p_comment;
  insert into notifications (user_id, kind, actor_id, post_id, body)
  values (v_c.author_id, 'paid', auth.uid(), v_post.id, 'har skickat ' || v_c.applied_amount || ' kr till dig');
  insert into messages (from_id, to_id, body)
  values (auth.uid(), v_c.author_id, 'Nu har jag skickat ' || v_c.applied_amount || ' kr till er. #/post/' || v_post.id);
end $$;

-- Körs varje natt (se cron.sql). Om en grupp inte haft någon aktiv admin på ett år:
-- 1) admins mejlas, 2) efter 30 dagar utan reaktion blir den som varit medlem längst admin.
create or replace function public.admin_succession() returns void
language plpgsql security definer set search_path = public as $$
declare g record; v_user uuid;
begin
  for g in select * from groups loop
    if exists (
      select 1 from group_members m join profiles p on p.id = m.user_id
      where m.group_id = g.id and m.role = 'admin' and p.last_seen_at > now() - interval '1 year'
    ) then
      if g.succession_notified_at is not null then
        update groups set succession_notified_at = null where id = g.id;
      end if;
    elsif g.succession_notified_at is null then
      insert into email_outbox (to_email, subject, body)
      select u.email,
             'Gruppen ' || g.name || ' saknar aktiv admin',
             'Hej! Ingen admin i ' || g.name || ' har loggat in på ett år. Om ingen admin loggar in inom 30 dagar blir den medlem som varit med längst admin. Logga in för att behålla din roll.'
      from group_members m join auth.users u on u.id = m.user_id
      where m.group_id = g.id and m.role = 'admin' and u.email is not null;
      update groups set succession_notified_at = now() where id = g.id;
    elsif g.succession_notified_at < now() - interval '30 days' then
      select m.user_id into v_user
      from group_members m join profiles p on p.id = m.user_id
      where m.group_id = g.id and m.role = 'member' and p.last_seen_at > now() - interval '1 year'
      order by m.joined_at limit 1;
      if v_user is not null then
        perform set_config('app.auto_promote', '1', true);
        update group_members set role = 'admin' where group_id = g.id and user_id = v_user;
        perform set_config('app.auto_promote', '', true);
        insert into notifications (user_id, kind, group_id, body)
        values (v_user, 'admin', g.id, 'Du är nu admin för ' || g.name || ' eftersom gruppen saknat aktiv admin i ett år.');
      end if;
      update groups set succession_notified_at = null where id = g.id;
    end if;
  end loop;
end $$;
revoke execute on function public.admin_succession() from public, anon, authenticated;

-- ---------- Behörigheter (Row Level Security) -------------------------

alter table public.profiles enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.highlights enable row level security;
alter table public.categories enable row level security;
alter table public.posts enable row level security;
alter table public.post_slides enable row level security;
alter table public.comments enable row level security;
alter table public.payouts enable row level security;
alter table public.notifications enable row level security;
alter table public.messages enable row level security;
alter table public.email_outbox enable row level security;   -- inga regler = bara servern kommer åt

create policy "profiler syns för inloggade" on public.profiles for select to authenticated using (true);
create policy "egen profil kan ändras" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

alter table public.home_places enable row level security;
create policy "egen plats" on public.home_places for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Platser där det finns grupper, för förslagen när man skapar konto (innan man är inloggad).
-- Bara land, region och stad – inga namn eller andra uppgifter.
create or replace function public.group_places() returns table (country text, region text, city text)
language sql stable security definer set search_path = public as $$
  select country, region, city from groups where country is not null;
$$;
grant execute on function public.group_places() to anon, authenticated;

create policy "grupper syns" on public.groups for select to authenticated using (true);
create policy "alla kan skapa grupper" on public.groups for insert to authenticated with check (created_by = auth.uid());
create policy "admins ändrar grupp" on public.groups for update to authenticated using (public.is_admin(id));
create policy "admins tar bort grupp" on public.groups for delete to authenticated using (public.is_admin(id));

create policy "medlemskap syns" on public.group_members for select to authenticated using (true);
create policy "öppet att gå med" on public.group_members for insert to authenticated with check (user_id = auth.uid() and role = 'member');
create policy "admins ändrar roller" on public.group_members for update to authenticated using (public.is_admin(group_id));
create policy "lämna eller ta bort" on public.group_members for delete to authenticated using (user_id = auth.uid() or public.is_admin(group_id));

create policy "höjdpunkter syns" on public.highlights for select to authenticated using (true);
create policy "medlemmar skapar höjdpunkter" on public.highlights for insert to authenticated with check (public.is_member(group_id));
create policy "medlemmar ändrar höjdpunkter" on public.highlights for update to authenticated using (public.is_member(group_id));
create policy "medlemmar tar bort höjdpunkter" on public.highlights for delete to authenticated using (public.is_member(group_id));

create policy "kategorier syns" on public.categories for select to authenticated using (true);
create policy "alla kan skapa kategorier" on public.categories for insert to authenticated with check (length(trim(name)) between 1 and 40);

create policy "inlägg syns" on public.posts for select to authenticated using (true);
create policy "posta själv, i egna grupper" on public.posts for insert to authenticated
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id)));
create policy "författaren ändrar" on public.posts for update to authenticated
  using (author_id = auth.uid()) with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id)));
create policy "författaren eller gruppadmin tar bort" on public.posts for delete to authenticated
  using (author_id = auth.uid() or (group_id is not null and public.is_admin(group_id)));

create policy "bilder syns" on public.post_slides for select to authenticated using (true);
create policy "författaren hanterar bilder" on public.post_slides for all to authenticated
  using (exists (select 1 from posts p where p.id = post_id and p.author_id = auth.uid()))
  with check (exists (select 1 from posts p where p.id = post_id and p.author_id = auth.uid()));

create policy "kommentarer syns" on public.comments for select to authenticated using (true);
create policy "vanliga kommentarer" on public.comments for insert to authenticated
  with check (author_id = auth.uid() and status is null and applied_amount is null and group_id is null);
create policy "ta bort egen kommentar" on public.comments for delete to authenticated
  using (author_id = auth.uid() and (status is null or status in ('applied', 'denied')));

create policy "utbetalningsuppgifter syns för båda parter" on public.payouts for select to authenticated using (
  exists (select 1 from comments c join posts p on p.id = c.post_id
          where c.id = comment_id and (c.author_id = auth.uid() or p.author_id = auth.uid()))
);

create policy "egna notiser" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "markera notiser lästa" on public.notifications for update to authenticated using (user_id = auth.uid());

create policy "egna meddelanden" on public.messages for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());
create policy "skicka meddelanden" on public.messages for insert to authenticated with check (from_id = auth.uid() and to_id <> auth.uid());
create policy "markera meddelanden lästa" on public.messages for update to authenticated using (to_id = auth.uid());

-- Långtidsminnet: vem som vill spara vilket inlägg.
create table public.memory_votes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.memory_votes enable row level security;
create policy "minnesröster syns" on public.memory_votes for select to authenticated using (true);
create policy "rösta själv" on public.memory_votes for insert to authenticated with check (user_id = auth.uid());
create policy "ta tillbaka egen röst" on public.memory_votes for delete to authenticated using (user_id = auth.uid());

-- Evenemang: vem som är intresserad eller kommer.
create table public.event_rsvps (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  status text not null check (status in ('interested', 'going')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.event_rsvps enable row level security;
create policy "anmälningar syns" on public.event_rsvps for select to authenticated using (true);
create policy "anmäl dig själv" on public.event_rsvps for insert to authenticated with check (user_id = auth.uid());
create policy "ändra egen anmälan" on public.event_rsvps for update to authenticated using (user_id = auth.uid());
create policy "ta bort egen anmälan" on public.event_rsvps for delete to authenticated using (user_id = auth.uid());

-- ---------- Kalenderprenumeration och push-notiser ----------------

-- Inställningar som bara servern når (inga regler = ingen åtkomst från appen)
create table if not exists public.app_settings (key text primary key, value text not null);
alter table public.app_settings enable row level security;

-- Varje person får en hemlig kalenderlänk
create table if not exists public.user_secrets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  calendar_token uuid not null unique default gen_random_uuid()
);
alter table public.user_secrets enable row level security;
drop policy if exists "egen hemlighet" on public.user_secrets;
create policy "egen hemlighet" on public.user_secrets for select to authenticated using (user_id = auth.uid());

create or replace function public.my_calendar_token() returns uuid
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'Du måste vara inloggad.'; end if;
  insert into user_secrets (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select calendar_token into v from user_secrets where user_id = auth.uid();
  return v;
end $$;

-- Telefoner/webbläsare som vill ha push
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists "egna push-prenumerationer" on public.push_subscriptions;
create policy "egna push-prenumerationer" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Nytt meddelande eller ny ansökan → be serverfunktionen skicka en push
create extension if not exists pg_net;
create or replace function public.notify_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if tg_table_name = 'comments' then
    -- bara ansökningar (vanliga kommentarer ger ingen push); läses via to_jsonb eftersom meddelanden saknar fältet
    if (to_jsonb(new) ->> 'status') is distinct from 'applied' then return new; end if;
  end if;
  select value into v_url from app_settings where key = 'push_url';
  select value into v_secret from app_settings where key = 'push_secret';
  if v_url is null or v_secret is null then return new; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('type', tg_table_name, 'id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret)
  );
  return new;
end $$;
drop trigger if exists push_on_message on public.messages;
create trigger push_on_message after insert on public.messages for each row execute function public.notify_push();
drop trigger if exists push_on_application on public.comments;
create trigger push_on_application after insert on public.comments for each row execute function public.notify_push();

-- ---------- Bildlagring ------------------------------------------------

insert into storage.buckets (id, name, public) values ('media', 'media', true) on conflict (id) do nothing;

create policy "ladda upp egna bilder" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "bilder är publika" on storage.objects for select using (bucket_id = 'media');
create policy "ta bort egna bilder" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- Redaktionen, anmälningar, historik och feedback (012) ----------

-- ---------- Redaktionen ----------
create table if not exists public.editors (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  added_by uuid references public.profiles(id) on delete set null,
  added_at timestamptz not null default now()
);
alter table public.editors enable row level security;
drop policy if exists "redaktionen syns" on public.editors;
create policy "redaktionen syns" on public.editors for select to authenticated using (true);

create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from editors where user_id = auth.uid())
$$;

-- ---------- Anmälningar ----------
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('post', 'group', 'user', 'feedback')),
  target_id uuid not null,
  target_name text,
  reason text not null check (length(trim(reason)) between 1 and 1000),
  reporter_id uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  done_at timestamptz,
  done_by uuid references public.profiles(id) on delete set null
);
alter table public.reports enable row level security;
drop policy if exists "anmäl" on public.reports;
create policy "anmäl" on public.reports for insert to authenticated with check (reporter_id = auth.uid() and done_at is null);
drop policy if exists "redaktionen ser anmälningar" on public.reports;
create policy "redaktionen ser anmälningar" on public.reports for select to authenticated using (public.is_editor() or reporter_id = auth.uid());

-- ---------- Historik ----------
create table if not exists public.editor_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,          -- report_done | editor_add | editor_remove | delete_post | delete_group | delete_user | delete_feedback | feedback_status
  target_id uuid,
  summary text not null,
  created_at timestamptz not null default now(),
  reverted_at timestamptz,
  reverted_by uuid references public.profiles(id) on delete set null
);
alter table public.editor_log enable row level security;
drop policy if exists "redaktionen ser historiken" on public.editor_log;
create policy "redaktionen ser historiken" on public.editor_log for select to authenticated using (public.is_editor());

create or replace function public.need_editor() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from editors where user_id = auth.uid()) then
    raise exception 'Bara Redaktionen kan göra det.';
  end if;
end $$;

-- Ny anmälan → notis till Redaktionen
create or replace function public.on_report() returns trigger
language plpgsql security definer set search_path = public as $$
declare what text := case new.kind when 'post' then 'ett inlägg' when 'group' then 'gruppen ' || coalesce(new.target_name, '')
  when 'user' then coalesce(new.target_name, 'en användare') else 'ett feedbackinlägg' end;
begin
  insert into notifications (user_id, kind, actor_id, post_id, group_id, body)
  select e.user_id, 'report', new.reporter_id,
    case when new.kind = 'post' then new.target_id end, case when new.kind = 'group' then new.target_id end,
    'anmälde ' || what || ': ”' || left(new.reason, 120) || '” – finns i Redaktionens checklista'
  from editors e where e.user_id is distinct from new.reporter_id;
  return new;
end $$;
drop trigger if exists report_created on public.reports;
create trigger report_created after insert on public.reports for each row execute function public.on_report();

-- Bocka av / öppna en anmälan igen
create or replace function public.set_report_done(p_id uuid, p_done boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r reports;
begin
  perform need_editor();
  select * into r from reports where id = p_id;
  if r.id is null then raise exception 'Anmälan finns inte.'; end if;
  update reports set done_at = case when p_done then now() end, done_by = case when p_done then auth.uid() end where id = p_id;
  if p_done then
    insert into editor_log (actor_id, action, target_id, summary)
    values (auth.uid(), 'report_done', p_id, 'bockade av anmälan om ' || coalesce(r.target_name, 'innehåll') || ': ”' || left(r.reason, 80) || '”');
  end if;
end $$;

-- Lägg till eller ta bort någon ur Redaktionen
create or replace function public.set_editor(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform need_editor();
  select name into n from profiles where id = p_user;
  if n is null then raise exception 'Personen finns inte.'; end if;
  if p_on then
    if exists (select 1 from editors where user_id = p_user) then return; end if;
    insert into editors (user_id, added_by) values (p_user, auth.uid());
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_add', p_user, 'lade till ' || n || ' i Redaktionen');
    insert into notifications (user_id, kind, actor_id, body) values (p_user, 'admin', auth.uid(), 'lade till dig i Redaktionen');
  else
    if not exists (select 1 from editors where user_id = p_user) then return; end if;
    if (select count(*) from editors) <= 1 then raise exception 'Redaktionen måste ha minst en person.'; end if;
    delete from editors where user_id = p_user;
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_remove', p_user, 'tog bort ' || n || ' ur Redaktionen');
  end if;
end $$;

-- Ta bort inlägg, grupp, användare eller feedback (går inte att ångra)
create or replace function public.editor_delete(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform need_editor();
  if p_kind = 'post' then
    select coalesce(nullif(left(caption, 60), ''), 'inlägg') into n from posts where id = p_id;
    delete from posts where id = p_id;
  elsif p_kind = 'group' then
    select name into n from groups where id = p_id;
    delete from posts where group_id = p_id;
    delete from groups where id = p_id;
  elsif p_kind = 'user' then
    if p_id = auth.uid() then raise exception 'Ta bort ditt eget konto under Hjälp → Radera ditt konto.'; end if;
    select name into n from profiles where id = p_id;
    delete from profiles where id = p_id;
    delete from auth.users where id = p_id;
  elsif p_kind = 'feedback' then
    select left(title, 60) into n from feedback where id = p_id;
    delete from feedback where id = p_id;
  else raise exception 'Okänd typ.';
  end if;
  if n is null then raise exception 'Det finns inte (längre).'; end if;
  -- Anmälningar om det som togs bort bockas av
  update reports set done_at = now(), done_by = auth.uid() where target_id = p_id and done_at is null;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'delete_' || p_kind, p_id, 'tog bort ' || case p_kind when 'post' then 'inlägget ”' || n || '”'
    when 'group' then 'gruppen ' || n when 'user' then 'användaren ' || n else 'feedbacken ”' || n || '”' end);
end $$;

-- Ångra något i historiken (det som togs bort kan inte ångras)
create or replace function public.revert_log(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l editor_log;
begin
  perform need_editor();
  select * into l from editor_log where id = p_id;
  if l.id is null or l.reverted_at is not null then raise exception 'Redan ångrat.'; end if;
  if l.action = 'report_done' then
    update reports set done_at = null, done_by = null where id = l.target_id;
  elsif l.action = 'editor_add' then
    if (select count(*) from editors) <= 1 then raise exception 'Redaktionen måste ha minst en person.'; end if;
    delete from editors where user_id = l.target_id;
  elsif l.action = 'editor_remove' then
    insert into editors (user_id, added_by) values (l.target_id, auth.uid()) on conflict do nothing;
  elsif l.action = 'feedback_status' then
    update feedback set status = null where id = l.target_id;
  else raise exception 'Det här går inte att ångra.';
  end if;
  update editor_log set reverted_at = now(), reverted_by = auth.uid() where id = p_id;
  -- Den som gjorde det får veta att det ångrades
  if l.actor_id is distinct from auth.uid() then
    insert into notifications (user_id, kind, actor_id, body) values (l.actor_id, 'admin', auth.uid(), 'ångrade att du ' || l.summary);
  end if;
end $$;

-- ---------- Radera eget konto ----------
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Du är inte inloggad.'; end if;
  if exists (select 1 from editors where user_id = me) and (select count(*) from editors) <= 1 then
    raise exception 'Du är sista personen i Redaktionen. Lägg till någon annan först.';
  end if;
  delete from profiles where id = me;
  delete from auth.users where id = me;
end $$;

-- ---------- Feedback på appen ----------
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  title text not null check (length(trim(title)) between 3 and 140),
  body text not null check (length(trim(body)) between 1 and 4000),
  status text check (status in ('planerad', 'klar')),
  created_at timestamptz not null default now()
);
create table if not exists public.feedback_votes (
  feedback_id uuid not null references public.feedback(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  value smallint not null check (value in (-1, 1)),
  primary key (feedback_id, user_id)
);
create table if not exists public.feedback_comments (
  id uuid primary key default gen_random_uuid(),
  feedback_id uuid not null references public.feedback(id) on delete cascade,
  parent_id uuid references public.feedback_comments(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
alter table public.feedback_votes enable row level security;
alter table public.feedback_comments enable row level security;
drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to authenticated using (true);
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated with check (author_id = auth.uid() and status is null);
drop policy if exists "ta bort egen feedback" on public.feedback;
create policy "ta bort egen feedback" on public.feedback for delete to authenticated using (author_id = auth.uid());
drop policy if exists "röster syns" on public.feedback_votes;
create policy "röster syns" on public.feedback_votes for select to authenticated using (true);
drop policy if exists "egen röst" on public.feedback_votes;
create policy "egen röst" on public.feedback_votes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to authenticated using (true);
drop policy if exists "kommentera feedback" on public.feedback_comments;
create policy "kommentera feedback" on public.feedback_comments for insert to authenticated with check (author_id = auth.uid());
drop policy if exists "ta bort egen feedbackkommentar" on public.feedback_comments;
create policy "ta bort egen feedbackkommentar" on public.feedback_comments for delete to authenticated using (author_id = auth.uid() or public.is_editor());

-- Redaktionen sätter status (planerad, klar, inte nu) – syns för alla
create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  update feedback set status = p_status where id = p_id;
  if p_status is not null then
    insert into editor_log (actor_id, action, target_id, summary)
    values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || p_status);
    if f.author_id <> auth.uid() then
      insert into notifications (user_id, kind, actor_id, body) values (f.author_id, 'admin', auth.uid(), 'markerade din feedback ”' || left(f.title, 60) || '” som ' || p_status);
    end if;
  end if;
end $$;

-- Lägg till den första i Redaktionen för hand, t.ex.:
-- insert into public.editors (user_id) select id from public.profiles where name = 'Ditt Namn';

-- ---------- Låsta grupper (014) ----------
-- ---------- Låsta grupper ----------
-- En låst grupp går inte att gå med i själv. Gruppen Omställningsplatser är låst och dess medlemmar är Redaktionen.
alter table public.groups add column if not exists locked boolean not null default false;
update public.groups set locked = true where name = 'Omställningsplatser';

drop policy if exists "öppet att gå med" on public.group_members;
create policy "öppet att gå med" on public.group_members for insert to authenticated
  with check (user_id = auth.uid() and role = 'member'
    and not exists (select 1 from public.groups g where g.id = group_id and g.locked));

-- Medlemmarna i den låsta gruppen följer Redaktionen: läggs någon till eller tas bort där, följer gruppen med.
create or replace function public.sync_editor_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    insert into group_members (group_id, user_id, role)
    select g.id, new.user_id, 'admin' from groups g where g.locked and g.name = 'Omställningsplatser'
    on conflict (group_id, user_id) do update set role = 'admin';
    return new;
  else
    delete from group_members gm using groups g
    where gm.group_id = g.id and g.locked and g.name = 'Omställningsplatser' and gm.user_id = old.user_id;
    return old;
  end if;
end $$;
drop trigger if exists editors_sync_group on public.editors;
create trigger editors_sync_group after insert or delete on public.editors
  for each row execute function public.sync_editor_group();

-- ---------- Gruppadmins (016) ----------
-- Inlägg som gruppen: bara gruppens admins får välja det.
alter table public.posts add column if not exists as_group boolean not null default false;

drop policy if exists "posta själv, i egna grupper" on public.posts;
create policy "posta själv, i egna grupper" on public.posts for insert to authenticated
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.is_admin(group_id))));
drop policy if exists "författaren ändrar" on public.posts;
create policy "författaren ändrar" on public.posts for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.is_admin(group_id))));

-- Lägg till en medlem (bara gruppens admins, inte i låsta grupper). Personen får en notis.
create or replace function public.add_member(p_group uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  select * into g from groups where id = p_group;
  if g.id is null then raise exception 'Gruppen finns inte.'; end if;
  if not public.is_admin(p_group) then raise exception 'Bara gruppens admins kan lägga till medlemmar.'; end if;
  if g.locked then raise exception 'Gruppen är låst – medlemmarna är Redaktionen.'; end if;
  if not exists (select 1 from profiles where id = p_user) then raise exception 'Personen finns inte.'; end if;
  insert into group_members (group_id, user_id, role) values (p_group, p_user, 'member') on conflict do nothing;
  if found and p_user <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, group_id, body) values (p_user, 'admin', auth.uid(), p_group, 'lade till dig i ' || g.name);
  end if;
end $$;

-- ---------- Minne: kategori (017) ----------
alter table public.memory_votes add column if not exists theme text check (theme is null or length(trim(theme)) between 1 and 40);

-- ---------- Minnets kategorier (018) ----------

create table if not exists public.memory_themes (
  name text primary key check (length(trim(name)) between 1 and 40),
  position int not null default 100,
  created_at timestamptz not null default now()
);
alter table public.memory_themes enable row level security;
drop policy if exists "kategorier syns" on public.memory_themes;
create policy "kategorier syns" on public.memory_themes for select to authenticated using (true);
drop policy if exists "skapa kategori" on public.memory_themes;
create policy "skapa kategori" on public.memory_themes for insert to authenticated with check (position = 100);

insert into public.memory_themes (name, position) values
  ('Bygga & bo', 1), ('Mat & odling', 2), ('Energi', 3), ('Vatten & avfall', 4),
  ('Produktion & reparation', 5), ('Ekonomi & delning', 6), ('Rättvisa & organisering', 7), ('Relationer & gemenskap', 8)
on conflict (name) do nothing;
insert into public.memory_themes (name) select distinct theme from public.memory_votes where theme is not null on conflict (name) do nothing;

-- Redaktionens val för ett inlägg
alter table public.posts add column if not exists memory_theme text;

-- Byt namn på en kategori (finns det redan en med det nya namnet slås de ihop).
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
  update posts set memory_theme = n where memory_theme = p_old;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'theme_rename', null, 'bytte namn på kategorin ”' || p_old || '” till ”' || n || '” i Minne');
end $$;

-- Flytta ett inlägg till en annan kategori.
create or replace function public.set_post_theme(p_post uuid, p_theme text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := nullif(btrim(coalesce(p_theme, '')), ''); c text;
begin
  perform need_editor();
  if n is not null then insert into memory_themes (name) values (n) on conflict do nothing; end if;
  select coalesce(nullif(left(caption, 50), ''), 'inlägg') into c from posts where id = p_post;
  if c is null then raise exception 'Inlägget finns inte.'; end if;
  update posts set memory_theme = n where id = p_post;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'post_theme', p_post, 'flyttade ”' || c || '” till ' || coalesce('”' || n || '”', 'sparade kategorier') || ' i Minne');
end $$;

-- ---------- Länderna i appen (019) ----------
create or replace function public.available_countries() returns table (country text)
language sql stable security definer set search_path = public as $$
  select distinct btrim(c) from (
    select country as c from groups
    union select event_country from posts where is_event
    union select country from home_places
  ) x where coalesce(btrim(c), '') <> '' order by 1;
$$;
grant execute on function public.available_countries() to authenticated;

-- ---------- Platser med innehåll (020) ----------
create or replace function public.content_places()
returns table (country text, region text, city text, postcode text, district text)
language sql stable security definer set search_path = public as $$
  select distinct nullif(btrim(country), ''), nullif(btrim(region), ''), nullif(btrim(city), ''), nullif(btrim(postcode), ''), nullif(btrim(district), '') from (
    select country, region, city, postcode, null::text as district from groups
    union all
    select coalesce(p.event_country, g.country), p.event_region, p.event_city, p.event_postcode, null
      from posts p left join groups g on g.id = p.group_id where p.is_event and (p.event_city is not null or p.event_postcode is not null)
    union all
    select country, region, city, postcode, district from home_places
  ) x where coalesce(btrim(country), '') <> '';
$$;
grant execute on function public.content_places() to authenticated;

-- ---------- Minne: flera kategorier (021) ----------
update public.posts set memory_themes = array[memory_theme] where memory_theme is not null and memory_themes is null;

create or replace function public.set_post_themes(p_post uuid, p_themes text[]) returns void
language plpgsql security definer set search_path = public as $$
declare t text; list text[] := array(select distinct btrim(x) from unnest(coalesce(p_themes, '{}')) x where btrim(x) <> ''); c text;
begin
  perform need_editor();
  foreach t in array list loop insert into memory_themes (name) values (t) on conflict do nothing; end loop;
  select coalesce(nullif(left(caption, 50), ''), 'inlägg') into c from posts where id = p_post;
  if c is null then raise exception 'Inlägget finns inte.'; end if;
  update posts set memory_themes = case when cardinality(list) = 0 then null else list end, memory_theme = null where id = p_post;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'post_theme', p_post, 'satte kategorierna för ”' || c || '” i Minne: ' || coalesce(array_to_string(list, ', '), 'de sparade'));
end $$;

-- Byte av namn på en kategori följer med i inläggens listor.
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
  update posts set memory_theme = n where memory_theme = p_old;
  update posts set memory_themes = array(select distinct x from unnest(array_replace(memory_themes, p_old, n)) x) where p_old = any(memory_themes);
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'theme_rename', null, 'bytte namn på kategorin ”' || p_old || '” till ”' || n || '” i Minne');
end $$;

-- ---------- Minne: flera val när man sparar (022) ----------
alter table public.memory_votes add column if not exists themes text[];
update public.memory_votes set themes = array[theme] where theme is not null and themes is null;

-- Byte av namn på en kategori följer med i allas val.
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
  values (auth.uid(), 'theme_rename', null, 'bytte namn på kategorin ”' || p_old || '” till ”' || n || '” i Minne');
end $$;

-- ---------- Inläggets plats (024) ----------
alter table public.posts add column if not exists country text;
alter table public.posts add column if not exists region text;
alter table public.posts add column if not exists city text;
alter table public.posts add column if not exists postcode text;

-- Evenemang i samma stad som gruppen får gruppens postnummer om adressen saknar det (t.ex. Sjöbergen, 426 71).
update public.posts p set event_postcode = g.postcode
from public.groups g
where p.is_event and p.event_postcode is null and p.group_id = g.id and g.postcode is not null
  and (p.event_city is null or lower(p.event_city) = lower(g.city));

-- Platsväljaren: grupper, inlägg utan grupp (deras egen plats) och personer.
create or replace function public.content_places()
returns table (country text, region text, city text, postcode text, district text)
language sql stable security definer set search_path = public as $$
  select distinct nullif(btrim(country), ''), nullif(btrim(region), ''), nullif(btrim(city), ''), nullif(btrim(postcode), ''), nullif(btrim(district), '') from (
    select country, region, city, postcode, null::text as district from groups
    union all
    select country, region, city, postcode, null from posts where group_id is null
    union all
    select country, region, city, postcode, district from home_places
  ) x where coalesce(btrim(country), '') <> '';
$$;

create or replace function public.available_countries() returns table (country text)
language sql stable security definer set search_path = public as $$
  select distinct btrim(c) from (
    select country as c from groups
    union select country from posts where group_id is null
    union select country from home_places
  ) x where coalesce(btrim(c), '') <> '' order by 1;
$$;

-- 027: Redaktionen modererar hela plattformen och tar hand om grupper som saknar admin.
-- * Gruppen Omställningsplatser heter nu Redaktion.
-- * Den som läggs till i Redaktionen måste godkänna sina befogenheter innan de gäller.
-- * En grupp utan admin sköts av Redaktionen. Ingen blir admin automatiskt längre:
--   en medlem kan be om att bli admin (med ett kort meddelande), Redaktionen godkänner,
--   och personen bekräftar att den läst vad det innebär innan den blir admin.
-- * Åsa Isacson är inte längre admin för grupperna (det behövdes bara innan Redaktionen fanns).

-- ---------- Redaktion ----------
update public.groups set name = 'Redaktion',
  description = 'Redaktionen ansvarar för plattformen Omställningsplatser och modererar den: går igenom anmälningar, kan ta bort inlägg, grupper och konton som bryter mot villkoren, tar hand om grupper som saknar admin och godkänner nya gruppadmins. Bara Redaktionen kan lägga till nya medlemmar här.'
where locked and name = 'Omställningsplatser';

alter table public.editors add column if not exists accepted_at timestamptz;
update public.editors set accepted_at = coalesce(accepted_at, added_at, now());

-- Bara den som godkänt sina befogenheter räknas som Redaktionen.
create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from editors where user_id = auth.uid() and accepted_at is not null)
$$;
create or replace function public.need_editor() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from editors where user_id = auth.uid() and accepted_at is not null) then
    raise exception 'Bara Redaktionen kan göra det.';
  end if;
end $$;

-- Gruppen Redaktion följer de som godkänt (och lämnar man Redaktionen lämnar man gruppen).
create or replace function public.sync_editor_group() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    if new.accepted_at is not null then
      insert into group_members (group_id, user_id, role)
      select g.id, new.user_id, 'admin' from groups g where g.locked
      on conflict (group_id, user_id) do update set role = 'admin';
    end if;
    return new;
  end if;
  delete from group_members gm using groups g where gm.group_id = g.id and g.locked and gm.user_id = old.user_id;
  return old;
end $$;
drop trigger if exists editors_sync_group on public.editors;
create trigger editors_sync_group after insert or update or delete on public.editors
  for each row execute function public.sync_editor_group();

-- Lägg till i Redaktionen: personen får en fråga och måste godkänna först.
create or replace function public.set_editor(p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform need_editor();
  select name into n from profiles where id = p_user;
  if n is null then raise exception 'Personen finns inte.'; end if;
  if p_on then
    if exists (select 1 from editors where user_id = p_user) then return; end if;
    insert into editors (user_id, added_by, accepted_at) values (p_user, auth.uid(), null);
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_add', p_user, 'bjöd in ' || n || ' till Redaktionen');
    insert into notifications (user_id, kind, actor_id, body) values (p_user, 'admin', auth.uid(), 'bjöd in dig till Redaktionen – öppna appen för att läsa och godkänna');
  else
    if not exists (select 1 from editors where user_id = p_user) then return; end if;
    if (select count(*) from editors where accepted_at is not null and user_id <> p_user) < 1 then raise exception 'Redaktionen måste ha minst en person.'; end if;
    delete from editors where user_id = p_user;
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_remove', p_user, 'tog bort ' || n || ' ur Redaktionen');
  end if;
end $$;

-- Den inbjudna godkänner (eller tackar nej).
create or replace function public.accept_editor(p_yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  if not exists (select 1 from editors where user_id = auth.uid() and accepted_at is null) then raise exception 'Ingen inbjudan att svara på.'; end if;
  select name into n from profiles where id = auth.uid();
  if p_yes then
    update editors set accepted_at = now() where user_id = auth.uid();
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_accept', auth.uid(), 'godkände sina befogenheter och är nu med i Redaktionen');
  else
    delete from editors where user_id = auth.uid();
    insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'editor_decline', auth.uid(), 'tackade nej till Redaktionen');
  end if;
end $$;

-- ---------- Gruppadmins ----------
-- En grupp utan admin sköts av Redaktionen.
create or replace function public.is_admin(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid() and role = 'admin')
    or (public.is_editor() and not exists (select 1 from group_members where group_id = g and role = 'admin'));
$$;

-- Ingen blir admin automatiskt längre när sista admin lämnar: gruppen går till Redaktionen.
create or replace function public.ensure_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  return null;
end $$;

-- Inaktiva admins: efter ett år utan inloggning mejlas de, och efter 30 dagar till lämnar de över gruppen till Redaktionen.
create or replace function public.admin_succession() returns void
language plpgsql security definer set search_path = public as $$
declare g record;
begin
  for g in select * from groups where not locked loop
    if not exists (select 1 from group_members where group_id = g.id and role = 'admin') then continue; end if;
    if exists (
      select 1 from group_members m join profiles p on p.id = m.user_id
      where m.group_id = g.id and m.role = 'admin' and p.last_seen_at > now() - interval '1 year'
    ) then
      if g.succession_notified_at is not null then update groups set succession_notified_at = null where id = g.id; end if;
    elsif g.succession_notified_at is null then
      insert into email_outbox (to_email, subject, body)
      select u.email, 'Gruppen ' || g.name || ' saknar aktiv admin',
             'Hej! Ingen admin i ' || g.name || ' har loggat in på ett år. Om ingen admin loggar in inom 30 dagar tar Redaktionen över gruppen, och medlemmarna kan be om att bli admin. Logga in för att behålla din roll.'
      from group_members m join auth.users u on u.id = m.user_id
      where m.group_id = g.id and m.role = 'admin' and u.email is not null;
      update groups set succession_notified_at = now() where id = g.id;
    elsif g.succession_notified_at < now() - interval '30 days' then
      update group_members set role = 'member' where group_id = g.id and role = 'admin';
      update groups set succession_notified_at = null where id = g.id;
    end if;
  end loop;
end $$;

-- Förfrågningar om att bli admin för en grupp utan admin.
create table if not exists public.admin_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.groups(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  message text not null check (length(trim(message)) between 3 and 1000),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'accepted')),
  decided_by uuid references public.profiles(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.admin_requests enable row level security;
drop policy if exists "egna och Redaktionens" on public.admin_requests;
create policy "egna och Redaktionens" on public.admin_requests for select to authenticated using (user_id = auth.uid() or public.is_editor());

create or replace function public.request_admin(p_group uuid, p_message text) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  select * into g from groups where id = p_group;
  if g.id is null or g.locked then raise exception 'Det går inte för den här gruppen.'; end if;
  if not exists (select 1 from group_members where group_id = p_group and user_id = auth.uid()) then raise exception 'Gå med i gruppen först.'; end if;
  if exists (select 1 from group_members where group_id = p_group and role = 'admin') then raise exception 'Gruppen har redan en admin – fråga dem.'; end if;
  if exists (select 1 from admin_requests where group_id = p_group and user_id = auth.uid() and status in ('pending', 'approved')) then raise exception 'Du har redan frågat.'; end if;
  insert into admin_requests (group_id, user_id, message) values (p_group, auth.uid(), btrim(p_message));
  insert into notifications (user_id, kind, actor_id, group_id, body)
  select e.user_id, 'admin', auth.uid(), p_group, 'vill bli admin för ' || g.name || ' – finns i Redaktionens checklista'
  from editors e where e.accepted_at is not null and e.user_id <> auth.uid();
end $$;

create or replace function public.decide_admin_request(p_id uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r admin_requests; gname text; uname text;
begin
  perform need_editor();
  select * into r from admin_requests where id = p_id;
  if r.id is null or r.status <> 'pending' then raise exception 'Förfrågan är redan behandlad.'; end if;
  select name into gname from groups where id = r.group_id;
  select name into uname from profiles where id = r.user_id;
  update admin_requests set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now() where id = p_id;
  insert into notifications (user_id, kind, actor_id, group_id, body) values (r.user_id, 'admin', auth.uid(), r.group_id,
    case when p_approve then 'godkände att du blir admin för ' || gname || ' – öppna appen och bekräfta' else 'godkände inte att du blir admin för ' || gname end);
  insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'admin_request', p_id,
    case when p_approve then 'godkände ' else 'avslog ' end || uname || ' som admin för ' || gname);
end $$;

-- Personen bekräftar att den läst vad det innebär, och blir admin.
create or replace function public.accept_admin_role(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r admin_requests;
begin
  select * into r from admin_requests where id = p_id and user_id = auth.uid();
  if r.id is null or r.status <> 'approved' then raise exception 'Det finns inget godkännande att bekräfta.'; end if;
  insert into group_members (group_id, user_id, role) values (r.group_id, r.user_id, 'admin')
  on conflict (group_id, user_id) do update set role = 'admin';
  update admin_requests set status = 'accepted' where id = p_id;
end $$;

-- 028: Grupper, inlägg och platser som har region eller stad men saknar land hör till Sverige
-- (t.ex. Tempo Nordvärmland hamnade under "Andra länder" i platsväljaren).
update public.groups set country = 'Sverige' where coalesce(btrim(country), '') = '' and (region is not null or city is not null);
update public.posts set country = 'Sverige' where group_id is null and coalesce(btrim(country), '') = '' and (region is not null or city is not null);
update public.home_places set country = 'Sverige' where coalesce(btrim(country), '') = '' and (region is not null or city is not null);

-- 030: "Nytt sen sist" följer kontot, inte webbläsaren.
-- Ett besök börjar när man öppnar appen efter mer än 30 minuter borta. Då sparas när man senast var aktiv
-- som prev_visit_at, och det är det som räknas som "sist" (nya inlägg och uppdateringar av appen sen dess).
alter table public.profiles add column if not exists visit_started_at timestamptz;
alter table public.profiles add column if not exists prev_visit_at timestamptz;

create or replace function public.begin_visit() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare p profiles; fresh boolean;
begin
  select * into p from profiles where id = auth.uid();
  if p.id is null then return null; end if;
  fresh := p.visit_started_at is null or p.last_seen_at < now() - interval '30 minutes';
  update profiles set
    prev_visit_at = case when fresh then p.last_seen_at else prev_visit_at end,
    visit_started_at = case when fresh then now() else visit_started_at end,
    last_seen_at = now()
  where id = auth.uid()
  returning prev_visit_at into p.prev_visit_at;
  return p.prev_visit_at;
end $$;

-- 031: Vem ser inlägget? Som standard alla. Den som postar kan välja att bara vissa grupper ser det
-- (visible_to = gruppernas id). Författaren och Redaktionen ser alltid inlägget.
alter table public.posts add column if not exists visible_to uuid[];

create or replace function public.can_see_post(p_visible uuid[], p_author uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = auth.uid() or public.is_editor()
    or exists (select 1 from group_members where user_id = auth.uid() and group_id = any(p_visible));
$$;

drop policy if exists "inlägg syns" on public.posts;
create policy "inlägg syns" on public.posts for select to authenticated using (public.can_see_post(visible_to, author_id));

-- Bilder och kommentarer följer inlägget.
drop policy if exists "bilder syns" on public.post_slides;
create policy "bilder syns" on public.post_slides for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "kommentarer syns" on public.comments;
create policy "kommentarer syns" on public.comments for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));

-- 032: Mejlen i email_outbox skickas (via funktionen mejl och Gmail).
-- * Nya mejl i kön skickas direkt.
-- * Ett mejl som inte gick iväg försöks igen varje timme, högst 5 gånger.
alter table public.email_outbox add column if not exists claimed_at timestamptz;
alter table public.email_outbox add column if not exists attempts int not null default 0;
alter table public.email_outbox add column if not exists error text;

-- Funktionen tar ett gäng mejl åt gången och markerar dem, så att samma mejl aldrig skickas två gånger.
create or replace function public.claim_outbox(p_limit int default 40) returns setof public.email_outbox
language sql security definer set search_path = public as $$
  update email_outbox o set claimed_at = now(), attempts = o.attempts + 1
  where o.id in (
    select id from email_outbox
    where sent_at is null and attempts < 5 and (claimed_at is null or claimed_at < now() - interval '10 minutes')
    order by created_at limit p_limit
    for update skip locked)
  returning o.*;
$$;
revoke execute on function public.claim_outbox(int) from public, anon, authenticated;

create or replace function public.send_outbox() returns void
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  select value into v_url from app_settings where key = 'mejl_url';
  select value into v_secret from app_settings where key = 'push_secret';
  if v_url is null or v_secret is null then return; end if;
  if not exists (select 1 from email_outbox where sent_at is null and attempts < 5) then return; end if;
  perform net.http_post(url := v_url, body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
end $$;
revoke execute on function public.send_outbox() from public, anon, authenticated;

create or replace function public.on_outbox() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public.send_outbox();
  return null;
end $$;
drop trigger if exists outbox_send on public.email_outbox;
create trigger outbox_send after insert on public.email_outbox for each statement execute function public.on_outbox();

-- 034: Gilla (hjärta) på inlägg och kommentarer, video i inlägg, verifierade grupper och medlemmar,
-- samt samtal med flera personer eller med en hel grupp (med notiser som går att stänga av).

-- ---------- Gilla ----------
create table if not exists public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);
alter table public.post_likes enable row level security;
alter table public.comment_likes enable row level security;
-- Gillningar följer inlägget: syns bara för den som ser inlägget.
drop policy if exists "gillningar syns" on public.post_likes;
create policy "gillningar syns" on public.post_likes for select to authenticated using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "gilla själv" on public.post_likes;
create policy "gilla själv" on public.post_likes for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "ta tillbaka gillning" on public.post_likes;
create policy "ta tillbaka gillning" on public.post_likes for delete to authenticated using (user_id = auth.uid());
drop policy if exists "gillningar syns" on public.comment_likes;
create policy "gillningar syns" on public.comment_likes for select to authenticated using (exists (select 1 from public.comments c where c.id = comment_id));
drop policy if exists "gilla själv" on public.comment_likes;
create policy "gilla själv" on public.comment_likes for insert to authenticated with check (user_id = auth.uid() and exists (select 1 from public.comments c where c.id = comment_id));
drop policy if exists "ta tillbaka gillning" on public.comment_likes;
create policy "ta tillbaka gillning" on public.comment_likes for delete to authenticated using (user_id = auth.uid());

-- Den som skrev inlägget får en notis när någon gillar det.
create or replace function public.on_post_like() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, post_id, body)
  select p.author_id, 'like', new.user_id, p.id, 'gillade ditt inlägg' from posts p
  where p.id = new.post_id and p.author_id <> new.user_id
    and not exists (select 1 from notifications n where n.kind = 'like' and n.post_id = p.id and n.actor_id = new.user_id);
  return new;
end $$;
drop trigger if exists post_liked on public.post_likes;
create trigger post_liked after insert on public.post_likes for each row execute function public.on_post_like();

-- ---------- Video ----------
alter table public.post_slides add column if not exists media_type text not null default 'image';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'post_slides_media_type_check') then
    alter table public.post_slides add constraint post_slides_media_type_check check (media_type in ('image', 'video'));
  end if;
end $$;

-- ---------- Verifierade grupper (Redaktionen) ----------
alter table public.groups add column if not exists verified_at timestamptz;
alter table public.groups add column if not exists verified_by uuid references public.profiles(id) on delete set null;

-- Bara Redaktionen kan verifiera – även om en admin ändrar gruppen själv.
create or replace function public.guard_group_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_editor() then return new; end if;
  if tg_op = 'INSERT' then new.verified_at := null; new.verified_by := null;
  else new.verified_at := old.verified_at; new.verified_by := old.verified_by; end if;
  return new;
end $$;
drop trigger if exists groups_guard_verified on public.groups;
create trigger groups_guard_verified before insert or update on public.groups for each row execute function public.guard_group_verified();

create or replace function public.set_group_verified(p_group uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare n text;
begin
  perform need_editor();
  select name into n from groups where id = p_group;
  if n is null then raise exception 'Gruppen finns inte.'; end if;
  update groups set verified_at = case when p_on then now() end, verified_by = case when p_on then auth.uid() end where id = p_group;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'group_verify', p_group, case when p_on then 'verifierade gruppen ' else 'tog bort verifieringen av ' end || n);
end $$;

-- ---------- Verifierade medlemmar (gruppens admins) ----------
alter table public.group_members add column if not exists verified boolean not null default false;
alter table public.group_members add column if not exists verified_by uuid references public.profiles(id) on delete set null;

create or replace function public.guard_member_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.verified and (tg_op = 'INSERT' or not old.verified) and not public.is_admin(new.group_id) then
    new.verified := false; new.verified_by := null;
  end if;
  return new;
end $$;
drop trigger if exists group_members_guard_verified on public.group_members;
create trigger group_members_guard_verified before insert or update on public.group_members for each row execute function public.guard_member_verified();

create or replace function public.set_member_verified(p_group uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare gname text;
begin
  if not public.is_admin(p_group) then raise exception 'Bara gruppens admins kan verifiera medlemmar.'; end if;
  select name into gname from groups where id = p_group;
  update group_members set verified = p_on, verified_by = case when p_on then auth.uid() end where group_id = p_group and user_id = p_user;
  if not found then raise exception 'Personen är inte med i gruppen.'; end if;
  if p_on and p_user <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, group_id, body) values (p_user, 'admin', auth.uid(), p_group, 'verifierade dig som medlem i ' || gname);
  end if;
end $$;

-- ---------- Samtal ----------
-- Ett samtal är antingen med utvalda personer (chat_members) eller med en hel grupp (group_id: alla medlemmar är med).
-- Meddelanden mellan två personer finns kvar i messages som förut.
create table if not exists public.chats (
  id uuid primary key default gen_random_uuid(),
  title text,
  group_id uuid unique references public.groups(id) on delete cascade,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create table if not exists public.chat_members (
  chat_id uuid not null references public.chats(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  muted boolean not null default false,
  last_read_at timestamptz not null default now(),
  added_at timestamptz not null default now(),
  primary key (chat_id, user_id)
);
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references public.chats(id) on delete cascade,
  from_id uuid references public.profiles(id) on delete set null,
  body text not null check (length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_chat_idx on public.chat_messages (chat_id, created_at desc);
alter table public.chats enable row level security;
alter table public.chat_members enable row level security;
alter table public.chat_messages enable row level security;

create or replace function public.in_chat(c uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chats ch where ch.id = c and (
    (ch.group_id is null and exists (select 1 from chat_members m where m.chat_id = c and m.user_id = auth.uid()))
    or (ch.group_id is not null and public.is_member(ch.group_id))));
$$;

drop policy if exists "egna samtal" on public.chats;
create policy "egna samtal" on public.chats for select to authenticated using (public.in_chat(id));
drop policy if exists "deltagare syns" on public.chat_members;
create policy "deltagare syns" on public.chat_members for select to authenticated using (public.in_chat(chat_id));
drop policy if exists "egen rad" on public.chat_members;
create policy "egen rad" on public.chat_members for update to authenticated using (user_id = auth.uid());
drop policy if exists "lämna samtal" on public.chat_members;
create policy "lämna samtal" on public.chat_members for delete to authenticated using (user_id = auth.uid());
drop policy if exists "meddelanden i egna samtal" on public.chat_messages;
create policy "meddelanden i egna samtal" on public.chat_messages for select to authenticated using (public.in_chat(chat_id));
drop policy if exists "skriv i egna samtal" on public.chat_messages;
create policy "skriv i egna samtal" on public.chat_messages for insert to authenticated with check (from_id = auth.uid() and public.in_chat(chat_id));

-- Nytt samtal med utvalda personer.
create or replace function public.create_chat(p_title text, p_users uuid[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Logga in först.'; end if;
  if coalesce(array_length(array_remove(p_users, auth.uid()), 1), 0) < 1 then raise exception 'Välj minst en person.'; end if;
  insert into chats (title, created_by) values (nullif(btrim(coalesce(p_title, '')), ''), auth.uid()) returning id into v_id;
  insert into chat_members (chat_id, user_id)
  select v_id, u from (select distinct unnest(array_append(p_users, auth.uid())) as u) x where exists (select 1 from profiles p where p.id = x.u);
  return v_id;
end $$;

create or replace function public.add_chat_members(p_chat uuid, p_users uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.in_chat(p_chat) or exists (select 1 from chats where id = p_chat and group_id is not null) then raise exception 'Det går inte här.'; end if;
  insert into chat_members (chat_id, user_id) select p_chat, u from unnest(p_users) u where exists (select 1 from profiles p where p.id = u)
  on conflict do nothing;
end $$;

-- Gruppens samtal: ett per grupp, alla medlemmar är med.
create or replace function public.group_chat(p_group uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_member(p_group) then raise exception 'Gå med i gruppen först.'; end if;
  select id into v_id from chats where group_id = p_group;
  if v_id is null then
    insert into chats (group_id, created_by) values (p_group, auth.uid()) on conflict (group_id) do nothing returning id into v_id;
    if v_id is null then select id into v_id from chats where group_id = p_group; end if;
  end if;
  return v_id;
end $$;

create or replace function public.mark_chat_read(p_chat uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.in_chat(p_chat) then return; end if;
  insert into chat_members (chat_id, user_id, last_read_at) values (p_chat, auth.uid(), now())
  on conflict (chat_id, user_id) do update set last_read_at = now();
end $$;

create or replace function public.set_chat_muted(p_chat uuid, p_muted boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.in_chat(p_chat) then raise exception 'Du är inte med i samtalet.'; end if;
  insert into chat_members (chat_id, user_id, muted) values (p_chat, auth.uid(), p_muted)
  on conflict (chat_id, user_id) do update set muted = p_muted;
end $$;

-- En persons samtal, med senaste meddelandet och antal olästa. _for används också av push-funktionen.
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
          else (select count(*) from group_members m4 where m4.group_id = c.group_id) end)::int
  from chats c
  left join groups g on g.id = c.group_id
  left join group_members gm on gm.group_id = c.group_id and gm.user_id = p_user
  left join chat_members cm on cm.chat_id = c.id and cm.user_id = p_user
  left join lateral (select body, from_id from chat_messages where chat_id = c.id order by created_at desc limit 1) lm on true
  left join profiles lp on lp.id = lm.from_id
  where (c.group_id is null and cm.user_id is not null) or (c.group_id is not null and gm.user_id is not null and (lm.body is not null or cm.user_id is not null))
  order by c.last_message_at desc;
$$;
revoke execute on function public.chats_for(uuid) from public, anon, authenticated;
create or replace function public.my_chats()
returns table (id uuid, title text, group_id uuid, group_name text, group_avatar text, last_message_at timestamptz,
  last_body text, last_from uuid, last_from_name text, unread int, muted boolean, member_names text, member_count int)
language sql stable security definer set search_path = public as $$ select * from public.chats_for(auth.uid()) $$;
create or replace function public.chat_unread_for(p_user uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(unread) filter (where not muted), 0)::int from public.chats_for(p_user);
$$;
revoke execute on function public.chat_unread_for(uuid) from public, anon, authenticated;
create or replace function public.my_chat_unread() returns int
language sql stable security definer set search_path = public as $$ select public.chat_unread_for(auth.uid()) $$;

-- Nytt meddelande: samtalet hamnar överst, och push skickas (push-funktionen hoppar över den som stängt av notiser).
create or replace function public.on_chat_message() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update chats set last_message_at = new.created_at where id = new.chat_id;
  insert into chat_members (chat_id, user_id, last_read_at) values (new.chat_id, new.from_id, new.created_at)
  on conflict (chat_id, user_id) do update set last_read_at = excluded.last_read_at;
  return new;
end $$;
drop trigger if exists chat_message_created on public.chat_messages;
create trigger chat_message_created after insert on public.chat_messages for each row execute function public.on_chat_message();
drop trigger if exists push_on_chat_message on public.chat_messages;
create trigger push_on_chat_message after insert on public.chat_messages for each row execute function public.notify_push();

-- 035: Region fylls i automatiskt, och Redaktionen är alltid verifierad.
-- * En grupp, ett inlägg eller en plats med stad men utan region får regionen från andra platser i samma stad
--   (t.ex. Göteborg → Västra Götalands län). Gäller både det som redan finns och allt som sparas framöver.
-- * Gruppen Redaktion och alla dess medlemmar är verifierade, och nya medlemmar blir det direkt.

-- ---------- Region från staden ----------
create or replace function public.region_for_city(p_country text, p_city text) returns text
language sql stable security definer set search_path = public as $$
  select region from (
    select region from groups where region is not null and lower(city) = lower(p_city) and coalesce(lower(country), 'sverige') = coalesce(lower(p_country), 'sverige')
    union all select region from home_places where region is not null and lower(city) = lower(p_city)
    union all select region from posts where region is not null and lower(city) = lower(p_city)
  ) x group by region order by count(*) desc limit 1;
$$;

create or replace function public.fill_region() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.region is null and nullif(btrim(coalesce(new.city, '')), '') is not null then
    new.region := public.region_for_city(new.country, new.city);
  end if;
  return new;
end $$;
drop trigger if exists groups_fill_region on public.groups;
create trigger groups_fill_region before insert or update of city, region on public.groups for each row execute function public.fill_region();
drop trigger if exists posts_fill_region on public.posts;
create trigger posts_fill_region before insert or update of city, region on public.posts for each row execute function public.fill_region();
drop trigger if exists home_places_fill_region on public.home_places;
create trigger home_places_fill_region before insert or update of city, region on public.home_places for each row execute function public.fill_region();

update public.groups set region = public.region_for_city(country, city) where region is null and city is not null;
update public.posts set region = public.region_for_city(country, city) where region is null and city is not null;
update public.home_places set region = public.region_for_city(country, city) where region is null and city is not null;

-- ---------- Redaktionen är verifierad ----------
-- Skydden mot att verifiera sig själv släpper igenom databasen själv (ingen inloggad) och den låsta gruppen.
create or replace function public.guard_group_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_editor() or new.locked then return new; end if;
  if tg_op = 'INSERT' then new.verified_at := null; new.verified_by := null;
  else new.verified_at := old.verified_at; new.verified_by := old.verified_by; end if;
  return new;
end $$;

create or replace function public.guard_member_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Redaktionens medlemmar är alltid verifierade.
  if exists (select 1 from groups g where g.id = new.group_id and g.locked) then new.verified := true; return new; end if;
  if auth.uid() is null then return new; end if;
  if new.verified and (tg_op = 'INSERT' or not old.verified) and not public.is_admin(new.group_id) then
    new.verified := false; new.verified_by := null;
  end if;
  return new;
end $$;

update public.groups set verified_at = coalesce(verified_at, now()) where locked;
update public.group_members gm set verified = true from public.groups g where g.id = gm.group_id and g.locked;

-- 036: Omnämnanden. @[Namn](id) i ett inlägg eller en kommentar ger personen en notis.
-- Bara den som får se inlägget får notisen, och ett inlägg som redigeras ger ingen ny notis till samma person.
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  else
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  end if;
  for u in select distinct r[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as r loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, body) values (u, 'mention', v_author, v_post, v_what);
  end loop;
  return new;
end $$;
drop trigger if exists posts_mentions on public.posts;
create trigger posts_mentions after insert or update of caption on public.posts for each row execute function public.notify_mentions();
drop trigger if exists comments_mentions on public.comments;
create trigger comments_mentions after insert on public.comments for each row execute function public.notify_mentions();

-- 037: Projekt (förr höjdpunkter) kan ha en beskrivning.
alter table public.highlights add column if not exists description text;

-- 038: Reagera med en emoji på meddelanden – både mellan två personer och i samtal med flera eller hela grupper.
-- Bara de som ser meddelandet ser reaktionerna och kan reagera.
create table if not exists public.dm_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create table if not exists public.chat_reactions (
  message_id uuid not null references public.chat_messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (char_length(emoji) between 1 and 16),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
alter table public.dm_reactions enable row level security;
alter table public.chat_reactions enable row level security;

create or replace function public.sees_dm(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from messages where id = m and auth.uid() in (from_id, to_id));
$$;
create or replace function public.sees_chat_message(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chat_messages x where x.id = m and public.in_chat(x.chat_id));
$$;

drop policy if exists "reaktioner syns" on public.dm_reactions;
create policy "reaktioner syns" on public.dm_reactions for select to authenticated using (public.sees_dm(message_id));
drop policy if exists "reagera själv" on public.dm_reactions;
create policy "reagera själv" on public.dm_reactions for insert to authenticated with check (user_id = auth.uid() and public.sees_dm(message_id));
drop policy if exists "ta bort egen reaktion" on public.dm_reactions;
create policy "ta bort egen reaktion" on public.dm_reactions for delete to authenticated using (user_id = auth.uid());

drop policy if exists "reaktioner syns" on public.chat_reactions;
create policy "reaktioner syns" on public.chat_reactions for select to authenticated using (public.sees_chat_message(message_id));
drop policy if exists "reagera själv" on public.chat_reactions;
create policy "reagera själv" on public.chat_reactions for insert to authenticated with check (user_id = auth.uid() and public.sees_chat_message(message_id));
drop policy if exists "ta bort egen reaktion" on public.chat_reactions;
create policy "ta bort egen reaktion" on public.chat_reactions for delete to authenticated using (user_id = auth.uid());

-- 039: Hur långt ut ett inlägg når.
alter table public.posts add column if not exists reach text check (reach is null or reach in ('district', 'city', 'region', 'country'));

-- 040: Redaktionen kan också verifiera medlemmar i en grupp (inte bara gruppens admins).
-- Sjöbergens plats rättas: Otterklintsvägen ligger i Sanna/Sjöbergen (414 47), inte i Hagen (426 71).
create or replace function public.set_member_verified(p_group uuid, p_user uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare gname text;
begin
  if not (public.is_admin(p_group) or public.is_editor()) then raise exception 'Bara gruppens admins och Redaktionen kan verifiera medlemmar.'; end if;
  select name into gname from groups where id = p_group;
  update group_members set verified = p_on, verified_by = case when p_on then auth.uid() end where group_id = p_group and user_id = p_user;
  if not found then raise exception 'Personen är inte med i gruppen.'; end if;
  if p_on and p_user <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, group_id, body) values (p_user, 'admin', auth.uid(), p_group, 'verifierade dig som medlem i ' || gname);
  end if;
end $$;

create or replace function public.guard_member_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from groups g where g.id = new.group_id and g.locked) then new.verified := true; return new; end if;
  if auth.uid() is null then return new; end if;
  if new.verified and (tg_op = 'INSERT' or not old.verified) and not (public.is_admin(new.group_id) or public.is_editor()) then
    new.verified := false; new.verified_by := null;
  end if;
  return new;
end $$;

-- 041: Beskrivning på profilen, och ett enklare sätt för finansiering och resurser.
-- * profiles.bio: en kort text om en själv.
-- * posts.stance: 'behovs' (något behövs), 'finns' (något finns att få/låna) eller 'tips' (bara finansiering).
-- * posts.amount och posts.deadline: valfritt belopp och sista dag – resten sköts i kommentarerna.
-- * De gamla finansieringsinläggen (med ansökningar och utbetalningar i appen) tas bort.
alter table public.profiles add column if not exists bio text check (bio is null or char_length(bio) <= 600);
alter table public.posts add column if not exists stance text;
alter table public.posts add column if not exists amount numeric check (amount is null or amount >= 0);
alter table public.posts add column if not exists deadline date;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'posts_stance_check') then
    alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips'));
  end if;
end $$;

-- ---------- 042: Insamlingar (Pengar behövs) ----------
-- 042: "Pengar behövs" fungerar som en enkel insamling (som Kickstarter).
-- * Den som lägger upp anger mål (amount), sista dag (deadline) och vart pengarna ska swishas (swish, swish_name).
-- * Andra lovar ett belopp (pledges). Ingen betalar förrän insamlingen genomförs.
-- * När sista dagen passerat: nått målet → genomförs direkt. Annars får den som lagt upp välja:
--   samla in ändå, förläng eller avbryt (decide_pledges).
-- * När den genomförs får alla som lovat en punkt i checklistan: swisha X kr till Y för Z. De bockar av när de betalat.
-- Hur mycket var och en lovat syns bara för personen själv och den som lagt upp. Alla ser summan och antalet.

alter table public.posts add column if not exists swish text check (swish is null or char_length(swish) <= 40);
alter table public.posts add column if not exists swish_name text check (swish_name is null or char_length(swish_name) <= 80);
alter table public.posts add column if not exists pledge_state text check (pledge_state is null or pledge_state in ('collect', 'cancelled'));
alter table public.posts add column if not exists pledged_total numeric not null default 0;
alter table public.posts add column if not exists pledgers int not null default 0;
alter table public.posts add column if not exists deadline_noticed date;

-- Summan, antalet och beslutet ändras bara av funktionerna nedan – inte genom att redigera inlägget.
create or replace function public.guard_post_pledges() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.pledges', true), '') = '1' then return new; end if;
  if tg_op = 'INSERT' then
    new.pledged_total := 0; new.pledgers := 0; new.pledge_state := null; new.deadline_noticed := null;
  else
    new.pledged_total := old.pledged_total; new.pledgers := old.pledgers; new.pledge_state := old.pledge_state; new.deadline_noticed := old.deadline_noticed;
  end if;
  return new;
end $$;
drop trigger if exists posts_guard_pledges on public.posts;
create trigger posts_guard_pledges before insert or update on public.posts for each row execute function public.guard_post_pledges();

create table if not exists public.pledges (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount numeric not null check (amount > 0 and amount <= 1000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  primary key (post_id, user_id)
);
alter table public.pledges enable row level security;

-- Insamlingen tar emot löften: pengar behövs, inte avgjord, och sista dagen har inte passerat.
create or replace function public.pledge_open(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = p and kind = 'finansiering' and stance = 'behovs'
    and pledge_state is null and (deadline is null or deadline >= (now() at time zone 'Europe/Stockholm')::date));
$$;
create or replace function public.is_post_author(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from posts where id = p and author_id = auth.uid());
$$;

drop policy if exists "egna löften och den som samlar in" on public.pledges;
create policy "egna löften och den som samlar in" on public.pledges for select to authenticated
  using (user_id = auth.uid() or public.is_post_author(post_id));
drop policy if exists "lova själv" on public.pledges;
create policy "lova själv" on public.pledges for insert to authenticated
  with check (user_id = auth.uid() and paid_at is null and public.pledge_open(post_id) and not public.is_post_author(post_id));
drop policy if exists "ändra eget löfte" on public.pledges;
create policy "ändra eget löfte" on public.pledges for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "ta tillbaka eget löfte" on public.pledges;
create policy "ta tillbaka eget löfte" on public.pledges for delete to authenticated
  using (user_id = auth.uid() and public.pledge_open(post_id));

-- Beloppet går bara att ändra medan insamlingen pågår; när den genomförs går bara "betalt" att bocka i.
create or replace function public.guard_pledge() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if new.amount is distinct from old.amount then
    if not public.pledge_open(new.post_id) then raise exception 'Insamlingen tar inte emot ändringar längre.'; end if;
    new.updated_at := now();
  end if;
  if new.paid_at is distinct from old.paid_at
     and not exists (select 1 from posts where id = new.post_id and pledge_state = 'collect') then
    raise exception 'Insamlingen är inte genomförd än – betala först när den är det.';
  end if;
  return new;
end $$;
drop trigger if exists pledges_guard on public.pledges;
create trigger pledges_guard before update on public.pledges for each row execute function public.guard_pledge();

-- Summa och antal på inlägget, plus en notis till den som samlar in.
create or replace function public.sum_pledges() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_post uuid := coalesce(new.post_id, old.post_id); v_author uuid;
begin
  perform set_config('app.pledges', '1', true);
  update posts set pledged_total = coalesce((select sum(amount) from pledges where post_id = v_post), 0),
    pledgers = (select count(*) from pledges where post_id = v_post) where id = v_post returning author_id into v_author;
  if tg_op = 'INSERT' and v_author is not null and v_author <> new.user_id then
    insert into notifications (user_id, kind, actor_id, post_id, body)
    values (v_author, 'pledge', new.user_id, v_post, 'stöttar din insamling med ' || to_char(new.amount, 'FM999G999G999') || ' kr');
  end if;
  return null;
end $$;
drop trigger if exists pledges_sum on public.pledges;
create trigger pledges_sum after insert or update of amount or delete on public.pledges for each row execute function public.sum_pledges();

-- Genomför: alla som lovat får en notis och en punkt i checklistan.
create or replace function public.collect_pledges(p uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v posts%rowtype;
begin
  perform set_config('app.pledges', '1', true);
  update posts set pledge_state = 'collect' where id = p and pledge_state is null returning * into v;
  if v.id is null then return; end if;
  insert into notifications (user_id, kind, actor_id, post_id, body)
  select user_id, 'pledge', v.author_id, p, 'Insamlingen genomförs – swisha ' || to_char(amount, 'FM999G999G999') || ' kr. Du hittar uppgifterna i checklistan.'
  from pledges where post_id = p;
end $$;
revoke execute on function public.collect_pledges(uuid) from public, anon, authenticated;

-- Den som lagt upp bestämmer vad som händer efter sista dagen: 'collect' (samla in ändå), 'extend' (ny sista dag) eller 'cancel'.
create or replace function public.decide_pledges(p_post uuid, p_decision text, p_deadline date default null) returns void
language plpgsql security definer set search_path = public as $$
declare v posts%rowtype;
begin
  select * into v from posts where id = p_post;
  if v.id is null or v.author_id <> auth.uid() then raise exception 'Bara den som lagt upp insamlingen kan bestämma.'; end if;
  if v.pledge_state is not null then raise exception 'Insamlingen är redan avgjord.'; end if;
  perform set_config('app.pledges', '1', true);
  if p_decision = 'collect' then
    if v.pledgers = 0 then raise exception 'Ingen har lovat något än.'; end if;
    perform public.collect_pledges(p_post);
  elsif p_decision = 'extend' then
    if p_deadline is null or p_deadline < (now() at time zone 'Europe/Stockholm')::date then raise exception 'Välj en ny sista dag, idag eller senare.'; end if;
    update posts set deadline = p_deadline, deadline_noticed = null where id = p_post;
    insert into notifications (user_id, kind, actor_id, post_id, body)
    select user_id, 'pledge', v.author_id, p_post, 'förlängde insamlingen till ' || to_char(p_deadline, 'YYYY-MM-DD') || ' – ditt löfte står kvar'
    from pledges where post_id = p_post;
  elsif p_decision = 'cancel' then
    update posts set pledge_state = 'cancelled' where id = p_post;
    insert into notifications (user_id, kind, actor_id, post_id, body)
    select user_id, 'pledge', v.author_id, p_post, 'avbröt insamlingen – du behöver inte betala något'
    from pledges where post_id = p_post;
  else raise exception 'Okänt beslut.'; end if;
end $$;
grant execute on function public.decide_pledges(uuid, text, date) to authenticated;

-- Varje timme: insamlingar vars sista dag passerat. Nått målet → genomförs. Annars en notis (en gång) om att välja nästa steg.
create or replace function public.settle_pledges() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := (now() at time zone 'Europe/Stockholm')::date;
begin
  perform set_config('app.pledges', '1', true);
  for r in select * from posts where kind = 'finansiering' and stance = 'behovs' and pledge_state is null
           and deadline is not null and deadline < today loop
    if r.amount is not null and r.pledged_total >= r.amount then
      perform public.collect_pledges(r.id); n := n + 1;
    elsif r.deadline_noticed is distinct from r.deadline then
      update posts set deadline_noticed = r.deadline where id = r.id;
      insert into notifications (user_id, kind, post_id, body)
      values (r.author_id, 'pledge', r.id, 'Tiden för din insamling är ute: ' || to_char(r.pledged_total, 'FM999G999G999') || ' kr av '
        || coalesce(to_char(r.amount, 'FM999G999G999'), '?') || ' kr. Välj om ni samlar in ändå, förlänger eller avbryter.');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke execute on function public.settle_pledges() from public, anon;
grant execute on function public.settle_pledges() to authenticated;

do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('insamlingar', '7 * * * *', 'select public.settle_pledges()');
  end if;
end $$;


-- ---------- 043: Forum och snabbare bilder ----------
-- 043: Forum (som ett litet Reddit) och snabbare bilder.
-- * Forum: samtal som heter o/namn. Varje samtal har trådar med röster och kommentarer i trådar.
--   Feedbacken blir samtalet o/feedback, fäst överst. Trådarna ligger kvar i tabellen feedback (nu med forum_id).
-- * En tråd kan visa befintliga inlägg från appen (post_ids). Bara inlägg man själv får se visas.
-- * Bilder: en liten version (thumb_url) och en suddig förhandsbild (placeholder) per bild.

-- ---------- Bilder ----------
alter table public.post_slides add column if not exists thumb_url text;
alter table public.post_slides add column if not exists placeholder text check (placeholder is null or char_length(placeholder) <= 3000);

-- ---------- Samtal ----------
create table if not exists public.forums (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9åäö][a-z0-9åäö-]{1,39}$'),
  description text check (description is null or char_length(description) <= 500),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  pinned boolean not null default false,
  created_at timestamptz not null default now(),
  last_activity_at timestamptz not null default now()
);
alter table public.forums enable row level security;
drop policy if exists "samtal syns" on public.forums;
create policy "samtal syns" on public.forums for select to authenticated using (true);
drop policy if exists "starta samtal" on public.forums;
create policy "starta samtal" on public.forums for insert to authenticated with check (created_by = auth.uid() and not pinned);
drop policy if exists "ändra eget samtal" on public.forums;
create policy "ändra eget samtal" on public.forums for update to authenticated
  using (created_by = auth.uid() or public.is_editor()) with check (created_by = auth.uid() or public.is_editor());
drop policy if exists "redaktionen tar bort samtal" on public.forums;
create policy "redaktionen tar bort samtal" on public.forums for delete to authenticated using (public.is_editor() and not pinned);

-- Bara Redaktionen fäster samtal, och namnet går inte att byta (länkar ska fungera).
create or replace function public.guard_forum() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  new.slug := old.slug; new.created_by := old.created_by;
  if not public.is_editor() then new.pinned := old.pinned; end if;
  return new;
end $$;
drop trigger if exists forums_guard on public.forums;
create trigger forums_guard before update on public.forums for each row execute function public.guard_forum();

insert into public.forums (slug, description, pinned, created_by)
values ('feedback', 'Förslag och problem med appen. Rösta upp det du också vill ha – Redaktionen flyttar det som ska göras till Planerade och sedan Klara.', true, null)
on conflict (slug) do update set pinned = true;

-- ---------- Trådar (tabellen feedback) ----------
alter table public.feedback add column if not exists forum_id uuid references public.forums(id) on delete cascade;
alter table public.feedback add column if not exists post_ids uuid[] not null default '{}';
alter table public.feedback add column if not exists last_activity_at timestamptz not null default now();
update public.feedback set forum_id = (select id from public.forums where slug = 'feedback') where forum_id is null;
update public.feedback f set last_activity_at = greatest(f.created_at, coalesce((select max(created_at) from public.feedback_comments c where c.feedback_id = f.id), f.created_at));
alter table public.feedback alter column forum_id set not null;
-- En tråd kan vara bara en rubrik (som på Reddit).
alter table public.feedback drop constraint if exists feedback_body_check;
alter table public.feedback add constraint feedback_body_check check (char_length(body) <= 4000);
alter table public.feedback alter column body set default '';
create index if not exists feedback_forum_idx on public.feedback (forum_id, last_activity_at desc);
update public.forums fo set last_activity_at = coalesce((select max(last_activity_at) from public.feedback f where f.forum_id = fo.id), fo.created_at);

-- Senaste aktivitet: ny tråd eller kommentar flyttar upp tråden och samtalet.
create or replace function public.forum_activity() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_forum uuid; v_thread uuid;
begin
  if tg_table_name = 'feedback' then v_thread := new.id; v_forum := new.forum_id;
  else
    v_thread := new.feedback_id;
    update feedback set last_activity_at = now() where id = v_thread returning forum_id into v_forum;
  end if;
  update forums set last_activity_at = now() where id = v_forum;
  return null;
end $$;
drop trigger if exists feedback_activity on public.feedback;
create trigger feedback_activity after insert on public.feedback for each row execute function public.forum_activity();
drop trigger if exists feedback_comment_activity on public.feedback_comments;
create trigger feedback_comment_activity after insert on public.feedback_comments for each row execute function public.forum_activity();

alter table public.notifications add column if not exists link text check (link is null or link ~ '^#/');

-- Den som skrivit tråden får en notis när någon kommenterar (eller svarar på ens kommentar).
create or replace function public.notify_forum_comment() returns trigger
language plpgsql security definer set search_path = public as $$
declare t feedback; v_to uuid; v_slug text;
begin
  select * into t from feedback where id = new.feedback_id;
  select slug into v_slug from forums where id = t.forum_id;
  v_to := coalesce((select author_id from feedback_comments where id = new.parent_id), t.author_id);
  if v_to is not null and v_to <> new.author_id then
    insert into notifications (user_id, kind, actor_id, link, body)
    values (v_to, 'forum', new.author_id, '#/o/' || v_slug || '/' || t.id, case when new.parent_id is null then 'kommenterade din tråd ”' else 'svarade dig i ”' end
      || left(t.title, 60) || '” i o/' || v_slug);
  end if;
  return null;
end $$;
drop trigger if exists feedback_comment_notify on public.feedback_comments;
create trigger feedback_comment_notify after insert on public.feedback_comments for each row execute function public.notify_forum_comment();

-- Den som skrivit tråden kan lägga till eller ta bort inlägg i den.
create or replace function public.set_thread_posts(p_id uuid, p_posts uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from feedback where id = p_id and author_id = auth.uid()) then raise exception 'Bara den som skrev tråden kan ändra den.'; end if;
  if coalesce(array_length(p_posts, 1), 0) > 20 then raise exception 'Högst 20 inlägg per tråd.'; end if;
  update feedback set post_ids = coalesce(p_posts, '{}') where id = p_id;
end $$;
grant execute on function public.set_thread_posts(uuid, uuid[]) to authenticated;

-- Nya trådar måste höra till ett samtal; status (Planerad/Klar) sätts bara av Redaktionen, som förut.
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and coalesce(array_length(post_ids, 1), 0) <= 20);


-- ---------- 044: Marknad, aktörer, notiser och redigering ----------
-- 044: Marknad, aktörer, fler notiser, redigera allt eget och Redaktionens gemensamma listor.

-- ---------- Marknad: säljes / köpes, med pris, enhet och mängd ----------
alter table public.posts drop constraint if exists posts_kind_check;
alter table public.posts add constraint posts_kind_check check (kind in ('vanlig', 'finansiering', 'lokal', 'marknad'));
alter table public.posts drop constraint if exists posts_stance_check;
alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips', 'saljes', 'kopes'));
alter table public.posts add column if not exists unit text check (unit is null or char_length(unit) <= 20);
alter table public.posts add column if not exists quantity numeric check (quantity is null or quantity >= 0);

-- ---------- Aktörer: grupper med ett större uppdrag (ljusblå ring i stället för grön) ----------
alter table public.groups add column if not exists actor boolean not null default false;
-- Grupper som Redaktionen tittat på men inte verifierat (så att listan inte växer för evigt).
alter table public.groups add column if not exists verify_skipped_at timestamptz;

-- Bara Redaktionen ändrar aktör och "tittat på" (gruppens admins kan annars uppdatera gruppen).
create or replace function public.guard_group_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_editor() or new.locked then return new; end if;
  if tg_op = 'INSERT' then new.verified_at := null; new.verified_by := null; new.actor := false; new.verify_skipped_at := null;
  else new.verified_at := old.verified_at; new.verified_by := old.verified_by; new.actor := old.actor; new.verify_skipped_at := old.verify_skipped_at; end if;
  return new;
end $$;

-- Verifiera som grupp eller aktör ('group' | 'actor' | 'none' | 'skip'). Gruppens admins får en notis.
create or replace function public.review_group(p_group uuid, p_as text) returns void
language plpgsql security definer set search_path = public as $$
declare n text; v_sum text;
begin
  perform need_editor();
  select name into n from groups where id = p_group;
  if n is null then raise exception 'Gruppen finns inte.'; end if;
  if p_as = 'group' or p_as = 'actor' then
    update groups set verified_at = now(), verified_by = auth.uid(), actor = (p_as = 'actor'), verify_skipped_at = null where id = p_group;
    v_sum := 'verifierade ' || n || case when p_as = 'actor' then ' som aktör' else ' som grupp' end;
    insert into notifications (user_id, kind, actor_id, group_id, link, body)
    select gm.user_id, 'verify', auth.uid(), p_group, '#/grupp/' || p_group,
      'verifierade ' || n || case when p_as = 'actor' then ' som aktör' else '' end
    from group_members gm where gm.group_id = p_group and gm.role = 'admin';
  elsif p_as = 'none' then
    update groups set verified_at = null, verified_by = null, actor = false where id = p_group;
    v_sum := 'tog bort verifieringen av ' || n;
  elsif p_as = 'skip' then
    update groups set verify_skipped_at = now() where id = p_group;
    v_sum := 'lät bli att verifiera ' || n || ' (just nu)';
  else raise exception 'Okänt val.'; end if;
  insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'group_review', p_group, v_sum);
end $$;
grant execute on function public.review_group(uuid, text) to authenticated;
-- Den gamla knappen (på gruppens sida) går via samma funktion.
create or replace function public.set_group_verified(p_group uuid, p_on boolean) returns void
language sql security definer set search_path = public as $$ select public.review_group(p_group, case when p_on then 'group' else 'none' end); $$;

-- ---------- Redaktionens kommentarer: en kort diskussion under en anmälan, grupp eller admin-förfrågan ----------
create table if not exists public.editor_notes (
  id uuid primary key default gen_random_uuid(),
  target_kind text not null check (target_kind in ('report', 'group', 'admin_request')),
  target_id uuid not null,
  author_id uuid references public.profiles(id) on delete set null default auth.uid(),
  body text not null check (char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists editor_notes_target_idx on public.editor_notes (target_kind, target_id, created_at);
alter table public.editor_notes enable row level security;
drop policy if exists "redaktionen läser" on public.editor_notes;
create policy "redaktionen läser" on public.editor_notes for select to authenticated using (public.is_editor());
drop policy if exists "redaktionen skriver" on public.editor_notes;
create policy "redaktionen skriver" on public.editor_notes for insert to authenticated with check (public.is_editor() and author_id = auth.uid());
drop policy if exists "ändra egen" on public.editor_notes;
create policy "ändra egen" on public.editor_notes for update to authenticated using (author_id = auth.uid() and public.is_editor()) with check (author_id = auth.uid());
drop policy if exists "ta bort egen" on public.editor_notes;
create policy "ta bort egen" on public.editor_notes for delete to authenticated using (author_id = auth.uid() and public.is_editor());

-- ---------- Redigera det man själv skrivit ----------
alter table public.comments add column if not exists edited_at timestamptz;
alter table public.feedback add column if not exists edited_at timestamptz;
alter table public.feedback_comments add column if not exists edited_at timestamptz;

drop policy if exists "ändra egen kommentar" on public.comments;
create policy "ändra egen kommentar" on public.comments for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists "ta bort egen kommentar" on public.comments;
create policy "ta bort egen kommentar" on public.comments for delete to authenticated using (author_id = auth.uid());
drop policy if exists "ändra egen tråd" on public.feedback;
create policy "ändra egen tråd" on public.feedback for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists "ändra egen forumkommentar" on public.feedback_comments;
create policy "ändra egen forumkommentar" on public.feedback_comments for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());

-- Bara texten går att ändra (inte status, belopp, samtal eller vem som skrev).
create or replace function public.guard_edit_text() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or coalesce(current_setting('app.pledges', true), '') = '1' then return new; end if;
  if tg_table_name = 'comments' then
    if old.status is not null and auth.uid() = old.author_id and new.body is distinct from old.body then raise exception 'En ansökan går inte att ändra – dra tillbaka den och sök igen.'; end if;
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    -- Status och belopp ändras bara via sina egna funktioner (de körs som databasen själv).
    if current_user not in ('postgres', 'supabase_admin') and auth.uid() = old.author_id then
      new.status := old.status; new.applied_amount := old.applied_amount; new.post_id := old.post_id; new.parent_id := old.parent_id; new.group_id := old.group_id;
    end if;
  elsif tg_table_name = 'feedback' then
    if (new.title, new.body, new.post_ids) is distinct from (old.title, old.body, old.post_ids) then new.edited_at := now(); end if;
    if current_user not in ('postgres', 'supabase_admin') then
      new.status := old.status; new.forum_id := old.forum_id; new.author_id := old.author_id; new.created_at := old.created_at; new.last_activity_at := old.last_activity_at;
    end if;
  elsif tg_table_name = 'feedback_comments' then
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    new.feedback_id := old.feedback_id; new.parent_id := old.parent_id; new.author_id := old.author_id;
  end if;
  return new;
end $$;
drop trigger if exists comments_guard_edit on public.comments;
create trigger comments_guard_edit before update on public.comments for each row execute function public.guard_edit_text();
drop trigger if exists feedback_guard_edit on public.feedback;
create trigger feedback_guard_edit before update on public.feedback for each row execute function public.guard_edit_text();
drop trigger if exists feedback_comments_guard_edit on public.feedback_comments;
create trigger feedback_comments_guard_edit before update on public.feedback_comments for each row execute function public.guard_edit_text();

-- ---------- Fler notiser ----------
-- Någon gillar ens kommentar (en gång per person och kommentar).
create or replace function public.on_comment_like() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, kind, actor_id, post_id, body)
  select c.author_id, 'like', new.user_id, c.post_id, 'gillade din kommentar: ' || left(c.body, 60) from comments c
  where c.id = new.comment_id and c.author_id <> new.user_id
    and not exists (select 1 from notifications n where n.kind = 'like' and n.post_id = c.post_id and n.actor_id = new.user_id and n.body like 'gillade din kommentar%');
  return new;
end $$;
drop trigger if exists comment_liked on public.comment_likes;
create trigger comment_liked after insert on public.comment_likes for each row execute function public.on_comment_like();

-- Någon kommer på ens evenemang.
create or replace function public.on_rsvp() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'going' and (tg_op = 'INSERT' or old.status is distinct from 'going') then
    insert into notifications (user_id, kind, actor_id, post_id, body)
    select p.author_id, 'rsvp', new.user_id, p.id, 'kommer på ' || coalesce(nullif(p.title, ''), 'ditt evenemang') from posts p
    where p.id = new.post_id and p.author_id <> new.user_id;
  end if;
  return new;
end $$;
drop trigger if exists rsvp_notify on public.event_rsvps;
create trigger rsvp_notify after insert or update on public.event_rsvps for each row execute function public.on_rsvp();

-- Status på en feedbacktråd: notisen leder till tråden.
create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback; v_slug text;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  select slug into v_slug from forums where id = f.forum_id;
  update feedback set status = p_status where id = p_id;
  if p_status is not null then
    insert into editor_log (actor_id, action, target_id, summary)
    values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || p_status);
    if f.author_id <> auth.uid() then
      insert into notifications (user_id, kind, actor_id, link, body) values (f.author_id, 'status', auth.uid(), '#/o/' || coalesce(v_slug, 'feedback') || '/' || p_id,
        'markerade din tråd ”' || left(f.title, 60) || '” som ' || p_status);
    end if;
  end if;
end $$;

-- ---------- Notiser hopar sig inte för evigt ----------
-- Lästa notiser äldre än 60 dagar och alla äldre än 180 dagar tas bort en gång per natt.
create or replace function public.prune_notifications() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from notifications where (read and created_at < now() - interval '60 days') or created_at < now() - interval '180 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.prune_notifications() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('rensa-notiser', '23 3 * * *', 'select public.prune_notifications()');
  end if;
end $$;


-- ---------- 045: Byt kategori ----------
-- 045: Byta kategori på en redan verifierad grupp (grupp ↔ aktör) syns som "ändrade … till …" i historiken.
create or replace function public.review_group(p_group uuid, p_as text) returns void
language plpgsql security definer set search_path = public as $$
declare g groups; v_sum text; v_label text;
begin
  perform need_editor();
  select * into g from groups where id = p_group;
  if g.id is null then raise exception 'Gruppen finns inte.'; end if;
  v_label := case when p_as = 'actor' then 'aktör' else 'grupp' end;
  if p_as = 'group' or p_as = 'actor' then
    if g.verified_at is not null and g.actor = (p_as = 'actor') then return; end if;
    update groups set verified_at = coalesce(g.verified_at, now()), verified_by = auth.uid(), actor = (p_as = 'actor'), verify_skipped_at = null where id = p_group;
    v_sum := case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'verifierade ' || g.name || ' som ' || v_label end;
    insert into notifications (user_id, kind, actor_id, group_id, link, body)
    select gm.user_id, 'verify', auth.uid(), p_group, '#/grupp/' || p_group,
      case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'verifierade ' || g.name || case when p_as = 'actor' then ' som aktör' else '' end end
    from group_members gm where gm.group_id = p_group and gm.role = 'admin';
  elsif p_as = 'none' then
    if g.verified_at is null then return; end if;
    update groups set verified_at = null, verified_by = null, actor = false, verify_skipped_at = now() where id = p_group;
    v_sum := 'tog bort verifieringen av ' || g.name;
  elsif p_as = 'skip' then
    update groups set verify_skipped_at = now() where id = p_group;
    v_sum := 'lät bli att verifiera ' || g.name || ' (just nu)';
  else raise exception 'Okänt val.'; end if;
  insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'group_review', p_group, v_sum);
end $$;


-- ---------- 046: Bibliotek ----------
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

insert into public.memory_themes (name) values ('Kolla Kolla!'), ('Inspo!') on conflict do nothing;

-- ---------- 047: Biblioteket, en kategori per inlägg ----------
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


-- ---------- 048: Verifierade ser gruppens innehåll, forumtrådar med plats ----------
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


-- ---------- 049: Grupptyp, adminvillkor, hänvisningar ----------
-- 049: Grupper anger själva om de främst är en grupp (utför saker på plats) eller en aktör (stöttar andra
-- initiativ). Redaktionen verifierar fortfarande – det här är bara gruppens eget val.
-- Den som skapar en grupp bekräftar att den blir admin. Staden tas från adressen.
-- Hänvisningar (@) till grupper och inlägg ger notiser till gruppens admins och inläggets författare.

alter table public.groups add column if not exists self_type text check (self_type is null or self_type in ('group', 'actor'));
alter table public.groups add column if not exists admin_terms_at timestamptz;

-- Staden ur adressen ("… 414 47 Göteborg" → Göteborg) när den inte är angiven.
create or replace function public.fill_group_city() returns trigger
language plpgsql security definer set search_path = public as $$
declare m text[];
begin
  if nullif(btrim(coalesce(new.city, '')), '') is null and new.address is not null then
    m := regexp_match(new.address, '\d{3} ?\d{2}\s+([^,]+)$');
    if m is not null then new.city := regexp_replace(btrim(m[1]), '\s+kommun$', ''); end if;
  end if;
  return new;
end $$;
drop trigger if exists groups_fill_city on public.groups;
create trigger groups_fill_city before insert or update of address, city on public.groups for each row execute function public.fill_group_city();

-- Hänvisningar: personer (som förut), grupper (admins får veta) och inlägg (författaren får veta).
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i en forumtråd';
    v_link := '#/o/' || (select slug from forums where id = new.forum_id) || '/' || new.id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select visible_to, '#/o/' || (select slug from forums where id = f.forum_id) || '/' || f.id into v_vis, v_link from feedback f where f.id = new.feedback_id;
  end if;
  -- Personer
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  -- Grupper och inlägg (bara när det man skriver syns för alla, så att ingen får veta om något de inte ser)
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists feedback_mentions on public.feedback;
create trigger feedback_mentions after insert or update of body on public.feedback for each row execute function public.notify_mentions();
drop trigger if exists feedback_comments_mentions on public.feedback_comments;
create trigger feedback_comments_mentions after insert on public.feedback_comments for each row execute function public.notify_mentions();


-- ---------- 050: Plats och grupp på samtalen ----------
-- 050: Det är samtalen (o/namn) som har grupp, plats och räckvidd – och kan vara bara för en grupp.
-- Trådarna i ett samtal ärver det. (Kolumnerna på trådarna från 048 används inte längre.)

alter table public.forums add column if not exists group_id uuid references public.groups(id) on delete set null;
alter table public.forums add column if not exists country text;
alter table public.forums add column if not exists region text;
alter table public.forums add column if not exists city text;
alter table public.forums add column if not exists postcode text;
alter table public.forums add column if not exists reach text check (reach is null or reach in ('district', 'city', 'region', 'country'));
alter table public.forums add column if not exists visible_to uuid[];

drop trigger if exists forums_fill_region on public.forums;
create trigger forums_fill_region before insert or update of city, region on public.forums for each row execute function public.fill_region();

-- Ett samtal som bara är för en grupp syns för gruppens verifierade medlemmar (och den som startade det, och Redaktionen).
create or replace function public.can_see_forum(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from forums x where x.id = f and public.can_see_post(x.visible_to, x.created_by));
$$;

drop policy if exists "samtal syns" on public.forums;
create policy "samtal syns" on public.forums for select to authenticated using (public.can_see_post(visible_to, created_by));
drop policy if exists "starta samtal" on public.forums;
create policy "starta samtal" on public.forums for insert to authenticated
  with check (created_by = auth.uid() and not pinned and (group_id is null or public.is_member(group_id)));

-- Trådar och kommentarer följer samtalet.
update public.feedback set group_id = null, country = null, region = null, city = null, postcode = null, reach = null, visible_to = null
where group_id is not null or country is not null or visible_to is not null;
drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to authenticated using (public.can_see_forum(forum_id));
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to authenticated
  using (exists (select 1 from feedback f where f.id = feedback_id and public.can_see_forum(f.forum_id)));
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and coalesce(array_length(post_ids, 1), 0) <= 20 and public.can_see_forum(forum_id));
drop trigger if exists feedback_fill_region on public.feedback;

-- Hänvisningar i forumet: synligheten kommer från samtalet.
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i en forumtråd';
    select visible_to, '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select fo.visible_to, '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;


-- ---------- 051: Stängd, länkar mellan trådar ----------
-- 051: Feedbacktrådar kan stängas (egen flik). Tråden "Gör en algoritm" i o/feedback, som hemskärmens
-- "Justera din algoritm" länkar till.
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status is null or status in ('planerad', 'klar', 'stangd'));

create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback; v_slug text; v_label text;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  select slug into v_slug from forums where id = f.forum_id;
  v_label := case p_status when 'planerad' then 'planerad' when 'klar' then 'klar' when 'stangd' then 'stängd' else 'förslag' end;
  update feedback set status = p_status where id = p_id;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || v_label);
  if p_status is not null and f.author_id <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, link, body) values (f.author_id, 'status', auth.uid(), '#/o/' || coalesce(v_slug, 'feedback') || '/' || p_id,
      'markerade din tråd ”' || left(f.title, 60) || '” som ' || v_label);
  end if;
end $$;

-- Forumtrådar kan länka till andra forumtrådar (inte bara inlägg).
alter table public.feedback add column if not exists thread_ids uuid[] not null default '{}';
drop function if exists public.set_thread_posts(uuid, uuid[]);
create or replace function public.set_thread_posts(p_id uuid, p_posts uuid[], p_threads uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from feedback where id = p_id and author_id = auth.uid()) then raise exception 'Bara den som skrev tråden kan ändra den.'; end if;
  if coalesce(array_length(p_posts, 1), 0) + coalesce(array_length(p_threads, 1), 0) > 20 then raise exception 'Högst 20 länkar per tråd.'; end if;
  update feedback set post_ids = coalesce(p_posts, '{}'), thread_ids = array(select x from unnest(coalesce(p_threads, '{}')) x where x <> p_id) where id = p_id;
end $$;
grant execute on function public.set_thread_posts(uuid, uuid[], uuid[]) to authenticated;


-- ========== 053-text-besokare-folja-filer.sql ==========
-- 053: Ny editor (fet, kursiv, @, #, /), besökare utan konto, följa, omröstningar och filer i meddelanden.
-- * Räckvidden tas bort: platsen kommer från avsändaren och den som läser väljer själv hur långt ut den ser (algoritmen).
-- * Taggar skrivs i texten (#odling). Gamla taggar läggs sist i texten.
-- * Trådar med bifogade inlägg: inläggen blir @omnämnanden sist i texten. Kolumnerna post_ids/thread_ids tas bort.
-- * Forumtrådar får avsändare och "bara för gruppen" som inlägg.
-- * Inlägg kan ha en rubrik (textinlägg).
-- * Besökare (anon) kan läsa allt som inte är begränsat till en grupp.
-- * Bilder och filer i meddelanden tas bort 24 timmar efter att mottagaren sett dem (senast efter 7 dagar).

-- ---------- Rubrik på inlägg ----------
alter table public.posts add column if not exists title text check (title is null or char_length(title) <= 140);

-- ---------- Forumtrådar: avsändare och "bara för gruppen" ----------
alter table public.feedback add column if not exists as_group boolean not null default false;

drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to anon, authenticated
  using (public.can_see_forum(forum_id) and public.can_see_post(visible_to, author_id));
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to anon, authenticated
  using (exists (select 1 from feedback f where f.id = feedback_id and public.can_see_forum(f.forum_id) and public.can_see_post(f.visible_to, f.author_id)));
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and public.can_see_forum(forum_id)
    and (group_id is null or public.is_member(group_id)) and (not as_group or public.is_admin(group_id)));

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
    if (new.title, new.body) is distinct from (old.title, old.body) then new.edited_at := now(); end if;
    if current_user not in ('postgres', 'supabase_admin') then
      new.status := old.status; new.forum_id := old.forum_id; new.author_id := old.author_id; new.created_at := old.created_at; new.last_activity_at := old.last_activity_at;
      if new.group_id is distinct from old.group_id and new.group_id is not null and not public.is_member(new.group_id) then new.group_id := old.group_id; end if;
      if new.as_group and (new.group_id is null or not public.is_admin(new.group_id)) then new.as_group := false; end if;
    end if;
  elsif tg_table_name = 'feedback_comments' then
    if new.body is distinct from old.body then new.edited_at := now(); end if;
    new.feedback_id := old.feedback_id; new.parent_id := old.parent_id; new.author_id := old.author_id;
  end if;
  return new;
end $$;

-- ---------- Omnämnanden: även inlagda poster ({{poster:p:id,…}}), och trådens egen synlighet ----------
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i en forumtråd';
    select coalesce(nullif(new.visible_to, '{}'), visible_to), '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select coalesce(nullif(f.visible_to, '{}'), fo.visible_to), '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x
      union select distinct btrim(y) from regexp_matches(coalesce(v_text, ''), '\{\{poster:([^}\n]*)\}\}', 'g') as x, unnest(string_to_array(x[1], ',')) as y where btrim(y) ~ '^p:[0-9a-f-]{36}$'
    loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;

-- ---------- Finns det, och får jag se det? (för omnämnanden och inlagda poster – inga titlar läcker) ----------
create or replace function public.ref_access(p_ids uuid[]) returns table (id uuid, access text)
language sql stable security definer set search_path = public as $$
  select x.id, case
    when p.id is not null then case when public.can_see_post(p.visible_to, p.author_id) then 'ok' else 'restricted' end
    when f.id is not null then case when public.can_see_forum(f.forum_id) and public.can_see_post(f.visible_to, f.author_id) then 'ok' else 'restricted' end
    else 'gone' end
  from unnest(p_ids) as x(id) left join posts p on p.id = x.id left join feedback f on f.id = x.id;
$$;
grant execute on function public.ref_access(uuid[]) to anon, authenticated;

-- ---------- Omröstningar: alternativen står i texten, rösterna här ----------
create table if not exists public.poll_votes (
  poll_id uuid not null,
  user_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  option smallint not null check (option between 0 and 5),
  created_at timestamptz not null default now(),
  primary key (poll_id, user_id)
);
alter table public.poll_votes enable row level security;
drop policy if exists "egna röster" on public.poll_votes;
create policy "egna röster" on public.poll_votes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function public.poll_results(p_ids uuid[]) returns table (poll_id uuid, option smallint, n bigint, mine boolean)
language sql stable security definer set search_path = public as $$
  select v.poll_id, v.option, count(*), coalesce(bool_or(v.user_id = auth.uid()), false) from poll_votes v where v.poll_id = any(p_ids) group by v.poll_id, v.option;
$$;
grant execute on function public.poll_results(uuid[]) to anon, authenticated;

-- ---------- Följa personer, grupper och aktörer ----------
create table if not exists public.follows (
  follower_id uuid not null references public.profiles(id) on delete cascade default auth.uid(),
  user_id uuid references public.profiles(id) on delete cascade,
  group_id uuid references public.groups(id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (group_id is null)),
  check (user_id is distinct from follower_id)
);
create unique index if not exists follows_unique on public.follows (follower_id, coalesce(user_id, group_id));
alter table public.follows enable row level security;
drop policy if exists "egna följ" on public.follows;
create policy "egna följ" on public.follows for all to authenticated using (follower_id = auth.uid()) with check (follower_id = auth.uid());

-- ---------- Filer och bilder i meddelanden (privat lagring) ----------
insert into storage.buckets (id, name, public, file_size_limit) values ('meddelanden', 'meddelanden', false, 10485760)
on conflict (id) do update set public = false, file_size_limit = 10485760;

create table if not exists public.message_files (
  id uuid primary key default gen_random_uuid(),
  message_id uuid references public.messages(id) on delete cascade,
  chat_message_id uuid references public.chat_messages(id) on delete cascade,
  from_id uuid references public.profiles(id) on delete set null,
  path text not null unique,
  name text not null check (char_length(name) between 1 and 200),
  size bigint not null default 0,
  mime text,
  width int, height int,
  created_at timestamptz not null default now(),
  expires_at timestamptz,          -- 24 timmar efter att mottagaren sett det
  deleted_at timestamptz,          -- borttagen ur lagringen
  check ((message_id is null) <> (chat_message_id is null))
);
create index if not exists message_files_msg on public.message_files (message_id);
create index if not exists message_files_chat on public.message_files (chat_message_id);
create index if not exists message_files_due on public.message_files (expires_at) where deleted_at is null;
alter table public.message_files enable row level security;

create or replace function public.sees_message_file(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from message_files f
    left join messages m on m.id = f.message_id
    left join chat_messages c on c.id = f.chat_message_id
    where f.path = p_path and f.deleted_at is null
      and ((m.id is not null and auth.uid() in (m.from_id, m.to_id)) or (c.id is not null and public.in_chat(c.chat_id))));
$$;
drop policy if exists "filer i meddelanden syns" on public.message_files;
create policy "filer i meddelanden syns" on public.message_files for select to authenticated using (
  (message_id is not null and exists (select 1 from messages m where m.id = message_id and auth.uid() in (m.from_id, m.to_id)))
  or (chat_message_id is not null and exists (select 1 from chat_messages c where c.id = chat_message_id and public.in_chat(c.chat_id))));

drop policy if exists "ladda upp till meddelanden" on storage.objects;
create policy "ladda upp till meddelanden" on storage.objects for insert to authenticated
  with check (bucket_id = 'meddelanden' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "se filer i meddelanden" on storage.objects;
create policy "se filer i meddelanden" on storage.objects for select to authenticated
  using (bucket_id = 'meddelanden' and ((storage.foldername(name))[1] = auth.uid()::text or public.sees_message_file(name)));

-- Ett meddelande kan vara bara en bild eller fil (utan text).
alter table public.messages drop constraint if exists messages_body_check;
alter table public.messages add constraint messages_body_check check (char_length(body) <= 4000);
alter table public.chat_messages drop constraint if exists chat_messages_body_check;
alter table public.chat_messages add constraint chat_messages_body_check check (char_length(body) <= 4000);

-- Skicka ett meddelande med filer (allt eller inget). Filerna är redan uppladdade i ens egen mapp.
create or replace function public.attach_files(p_kind text, p_id uuid, p_files jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare f jsonb;
begin
  for f in select * from jsonb_array_elements(coalesce(p_files, '[]'::jsonb)) loop
    if split_part(f ->> 'path', '/', 1) <> auth.uid()::text then raise exception 'Fel sökväg.'; end if;
    insert into message_files (message_id, chat_message_id, from_id, path, name, size, mime, width, height)
    values (case when p_kind = 'dm' then p_id end, case when p_kind = 'chat' then p_id end, auth.uid(), f ->> 'path', left(coalesce(f ->> 'name', 'Fil'), 200),
      coalesce((f ->> 'size')::bigint, 0), f ->> 'mime', (f ->> 'width')::int, (f ->> 'height')::int);
  end loop;
end $$;
create or replace function public.send_message(p_to uuid, p_body text, p_files jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'Du är inte inloggad.'; end if;
  if btrim(coalesce(p_body, '')) = '' and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then raise exception 'Skriv något först.'; end if;
  if jsonb_array_length(coalesce(p_files, '[]'::jsonb)) > 10 then raise exception 'Högst 10 filer per meddelande.'; end if;
  insert into messages (from_id, to_id, body) values (auth.uid(), p_to, btrim(coalesce(p_body, ''))) returning id into v_id;
  perform public.attach_files('dm', v_id, p_files);
  return v_id;
end $$;
create or replace function public.send_chat_message(p_chat uuid, p_body text, p_files jsonb default '[]') returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.in_chat(p_chat) then raise exception 'Du är inte med i samtalet.'; end if;
  if btrim(coalesce(p_body, '')) = '' and jsonb_array_length(coalesce(p_files, '[]'::jsonb)) = 0 then raise exception 'Skriv något först.'; end if;
  if jsonb_array_length(coalesce(p_files, '[]'::jsonb)) > 10 then raise exception 'Högst 10 filer per meddelande.'; end if;
  insert into chat_messages (chat_id, from_id, body) values (p_chat, auth.uid(), btrim(coalesce(p_body, ''))) returning id into v_id;
  perform public.attach_files('chat', v_id, p_files);
  return v_id;
end $$;
revoke execute on function public.attach_files(text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.send_message(uuid, text, jsonb) to authenticated;
grant execute on function public.send_chat_message(uuid, text, jsonb) to authenticated;

-- Klockan börjar gå när mottagaren sett meddelandet (i ett samtal med flera: när alla sett det).
create or replace function public.on_dm_read() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.read and not old.read then
    update message_files set expires_at = now() + interval '24 hours' where message_id = new.id and expires_at is null;
  end if;
  return null;
end $$;
drop trigger if exists dm_read_files on public.messages;
create trigger dm_read_files after update of read on public.messages for each row execute function public.on_dm_read();

create or replace function public.on_chat_read() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update message_files f set expires_at = now() + interval '24 hours'
  from chat_messages c join chats ch on ch.id = c.chat_id
  where f.chat_message_id = c.id and c.chat_id = new.chat_id and f.expires_at is null and c.created_at <= new.last_read_at
    and not exists (
      select 1 from (
        select m.user_id from chat_members m where ch.group_id is null and m.chat_id = ch.id
        union select gm.user_id from group_members gm where ch.group_id is not null and gm.group_id = ch.group_id and (gm.verified or gm.role = 'admin')
      ) r
      where r.user_id is distinct from c.from_id
        and coalesce((select last_read_at from chat_members x where x.chat_id = ch.id and x.user_id = r.user_id), '-infinity') < c.created_at);
  return null;
end $$;
drop trigger if exists chat_read_files on public.chat_members;
create trigger chat_read_files after insert or update of last_read_at on public.chat_members for each row execute function public.on_chat_read();

-- Varje timme: be serverfunktionen ta bort filer vars tid gått ut (senast 7 dagar efter att de skickades).
create or replace function public.expire_message_files() returns void
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if not exists (select 1 from message_files where deleted_at is null and coalesce(expires_at, created_at + interval '7 days') < now()) then return; end if;
  select value into v_url from app_settings where key = 'push_url';
  select value into v_secret from app_settings where key = 'push_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(url := v_url, body := '{"type":"rensa-filer"}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret));
end $$;
revoke execute on function public.expire_message_files() from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('rensa-meddelandefiler', '41 * * * *', 'select public.expire_message_files()');
  end if;
end $$;

-- ---------- Besökare (utan konto) kan läsa det som inte är begränsat till en grupp ----------
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies
    where schemaname = 'public' and cmd = 'SELECT' and roles = '{authenticated}'
      and tablename = any (array['profiles', 'groups', 'group_members', 'highlights', 'categories', 'posts', 'post_slides', 'comments', 'memory_votes',
        'event_rsvps', 'editors', 'feedback_votes', 'memory_themes', 'post_likes', 'comment_likes', 'forums', 'deleted_groups'])
  loop
    execute format('alter policy %I on public.%I to anon, authenticated', r.policyname, r.tablename);
  end loop;
end $$;
grant execute on function public.can_see_post(uuid[], uuid) to anon;
grant execute on function public.can_see_forum(uuid) to anon;
grant execute on function public.is_editor() to anon;
do $$ begin
  begin grant execute on function public.group_places() to anon; exception when others then null; end;
  begin grant execute on function public.content_places() to anon; exception when others then null; end;
  begin grant execute on function public.available_countries() to anon; exception when others then null; end;
end $$;

-- ---------- Befintlig text: taggar och bifogade inlägg flyttas in i texten ----------
-- (Utan notiser eller "ändrad": det är appen som flyttar, inte den som skrev.)
alter table public.posts disable trigger user;
alter table public.feedback disable trigger user;

-- Taggar som inte redan står i texten läggs sist. Taggar med mellanslag får bindestreck.
update public.posts p set
  categories = array(select regexp_replace(btrim(c), '\s+', '-', 'g') from unnest(p.categories) c where btrim(c) <> ''),
  caption = btrim(coalesce(p.caption, '') || E'\n\n' || (
    select string_agg('#' || lower(regexp_replace(btrim(c), '\s+', '-', 'g')), ' ')
    from unnest(p.categories) c
    where btrim(c) <> '' and position(lower('#' || regexp_replace(btrim(c), '\s+', '-', 'g')) in lower(coalesce(p.caption, ''))) = 0))
where cardinality(p.categories) > 0
  and exists (select 1 from unnest(p.categories) c where btrim(c) <> '' and position(lower('#' || regexp_replace(btrim(c), '\s+', '-', 'g')) in lower(coalesce(p.caption, ''))) = 0);

-- Bifogade inlägg och trådar blir omnämnanden sist i trådens text.
create or replace function pg_temp.ref_label(t text) returns text language sql immutable as $$
  select coalesce(nullif(btrim(left(regexp_replace(regexp_replace(split_part(regexp_replace(coalesce(t, ''), '@\[([^\]\n]{1,80})\]\([^)]*\)', '\1', 'g'), E'\n', 1),
    '[\[\]()\n{}|*]', ' ', 'g'), '\s+', ' ', 'g'), 40)), ''), 'Inlägg');
$$;
update public.feedback f set body = btrim(coalesce(f.body, '') || E'\n\n' || (
  select string_agg(m, ' ' order by o) from (
    select '@[' || pg_temp.ref_label(p.caption) || '](p:' || p.id || ')' as m, array_position(f.post_ids, p.id) as o from public.posts p where p.id = any (f.post_ids)
    union all
    select '@[' || pg_temp.ref_label(t.title) || '](t:' || t.id || ')', 1000 + array_position(f.thread_ids, t.id) from public.feedback t where t.id = any (f.thread_ids)
  ) z))
where cardinality(f.post_ids) > 0 or cardinality(f.thread_ids) > 0;

alter table public.posts enable trigger user;
alter table public.feedback enable trigger user;

-- ---------- Bort med det som inte används längre ----------
drop function if exists public.set_thread_posts(uuid, uuid[], uuid[]);
drop function if exists public.set_thread_posts(uuid, uuid[]);
alter table public.feedback drop column if exists post_ids;
alter table public.feedback drop column if exists thread_ids;
alter table public.posts drop column if exists reach;
alter table public.feedback drop column if exists reach;
alter table public.forums drop column if exists reach;

select (select count(*) from public.posts where caption ~ '#[[:alnum:]]') as inlagg_med_taggar_i_texten,
       (select count(*) from public.feedback where body ~ '\]\((p|t):') as tradar_med_hanvisningar,
       (select count(*) from pg_policies where schemaname = 'public' and cmd = 'SELECT' and 'anon' = any (roles)) as policyer_for_besokare,
       (select count(*) from storage.buckets where id = 'meddelanden') as fillagring;

-- ========== 054-vanner-mellan-grupper.sql ==========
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

-- ========== 055-gruppadmins-gemensamma.sql ==========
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
alter table public.group_admin_notes add column if not exists about_id uuid;   -- svar på en händelse i tråden (raden i group_admin_log, eller personen/gruppen som vill vara med)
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
    new.group_id := old.group_id; new.parent_id := old.parent_id; new.author_id := old.author_id; new.about_id := old.about_id;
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
alter table public.group_admin_log add column if not exists kind text;        -- verify, unverify, friend, unfriend …
alter table public.group_admin_log add column if not exists target_id uuid;   -- personen eller gruppen det gällde
create index if not exists group_admin_log_group on public.group_admin_log (group_id, created_at);
alter table public.group_admin_log enable row level security;
drop policy if exists "admins läser historiken" on public.group_admin_log;
create policy "admins läser historiken" on public.group_admin_log for select to authenticated using (public.is_admin(group_id));

create or replace function public.log_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; g uuid; s text; k text; t uuid;
begin
  if auth.uid() is null then return null; end if;
  if tg_table_name = 'group_members' then
    g := coalesce(new.group_id, old.group_id);
    t := coalesce(new.user_id, old.user_id);
    select coalesce(name, 'någon') into who from profiles where id = t;
    who := coalesce(who, 'någon');
    if tg_op = 'INSERT' then
      if new.user_id = auth.uid() then return null; end if;
      s := 'lade till ' || who; k := 'add';
    elsif tg_op = 'DELETE' then
      if old.user_id = auth.uid() then s := who || ' gick ur gruppen'; else s := 'tog bort ' || who || ' ur gruppen'; end if;
      k := 'remove';
    else
      if new.verified is distinct from old.verified then
        s := case when new.verified then 'verifierade ' || who else 'tog bort verifieringen av ' || who end;
        k := case when new.verified then 'verify' else 'unverify' end;
      end if;
      if new.role is distinct from old.role then
        s := concat_ws(' · ', s, case when new.role = 'admin' then 'gjorde ' || who || ' till admin' else 'tog bort ' || who || ' som admin' end);
        k := case when k is null then 'role' else 'mixed' end;
      end if;
      if s is null then return null; end if;
    end if;
  else
    g := coalesce(new.group_id, old.group_id);
    t := coalesce(new.friend_id, old.friend_id);
    select name into who from groups where id = t;
    who := coalesce(who, 'en grupp');
    s := case when tg_op = 'INSERT' then 'la till ' || who || ' som vän' else 'tog bort ' || who || ' som vän' end;
    k := case when tg_op = 'INSERT' then 'friend' else 'unfriend' end;
  end if;
  -- Inte när gruppen eller kontot håller på att tas bort (då försvinner raderna ändå).
  if not exists (select 1 from groups where id = g) or not exists (select 1 from profiles where id = auth.uid()) then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary, kind, target_id) values (g, auth.uid(), s, k, t);
  return null;
end $$;
drop trigger if exists members_admin_log on public.group_members;
create trigger members_admin_log after insert or update or delete on public.group_members for each row execute function public.log_group_admin();
drop trigger if exists friends_admin_log on public.group_friends;
create trigger friends_admin_log after insert or delete on public.group_friends for each row execute function public.log_group_admin();

select (select count(*) from pg_trigger where tgname in ('members_admin_log', 'friends_admin_log', 'group_admin_note_insert')) as triggers;

-- ========== 056-vanner-bekraftas.sql ==========
-- 056: Vänskaper mellan grupper bekräftas av den andra gruppens admins. Lägger A till B blir det en förfrågan
-- hos B:s admins (notis + adminsidan). När B lägger till A tillbaka är kopplingen verifierad (åt båda håll).
create or replace function public.on_group_friend() returns trigger
language plpgsql security definer set search_path = public as $$
declare gname text; fname text; mutual boolean;
begin
  select name into gname from groups where id = new.group_id;
  select name into fname from groups where id = new.friend_id;
  mutual := exists (select 1 from group_friends where group_id = new.friend_id and friend_id = new.group_id);
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'friend', new.created_by, new.group_id,
    case when mutual then '#/grupp/' || new.group_id else '#/grupp/' || new.friend_id || '/admin' end,
    case when mutual then 'bekräftade vänskapen mellan ' || gname || ' och ' || fname
      else 'vill att ' || gname || ' och ' || fname || ' ska vara vänner – bekräfta på adminsidan' end
  from group_members gm where gm.group_id = new.friend_id and gm.role = 'admin' and gm.user_id is distinct from new.created_by;
  return null;
end $$;
select 'ok' as vanner_bekraftas;

-- ========== 057-taggar-i-beskrivningar.sql ==========
-- 057: Taggar i beskrivningen av grupper, aktörer och personer (#kultur #boende #ekonomi …).
-- Taggarna plockas ur texten automatiskt och används i sök.
alter table public.groups add column if not exists tags text[] not null default '{}';
alter table public.profiles add column if not exists tags text[] not null default '{}';

create or replace function public.text_tags(t text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct lower(regexp_replace(m[1], '-+$', ''))), '{}')
  from regexp_matches(regexp_replace(coalesce(t, ''), '@\[[^\]\n]*\]\([^)]*\)|https?://\S+', ' ', 'g'),
    '(?:^|[^[:alnum:]_&/#\\])#([[:alnum:]_][[:alnum:]_-]{0,39})', 'g') as m;
$$;

create or replace function public.fill_text_tags() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'groups' then new.tags := public.text_tags(new.description);
  else new.tags := public.text_tags(new.bio); end if;
  return new;
end $$;
drop trigger if exists groups_tags on public.groups;
create trigger groups_tags before insert or update of description on public.groups for each row execute function public.fill_text_tags();
drop trigger if exists profiles_tags on public.profiles;
create trigger profiles_tags before insert or update of bio on public.profiles for each row execute function public.fill_text_tags();

update public.groups set tags = public.text_tags(description) where description ~ '#';
update public.profiles set tags = public.text_tags(bio) where bio ~ '#';

select public.text_tags('Vi jobbar med #kultur, #Boende och #ekonomi! https://x.se/#nej') as test;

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

-- ========== 060-vanforfragningar-i-panelen.sql ==========
-- 060: Vänförfrågningar och bekräftelser i båda gruppernas paneler.
-- Lägger A till B står det "skickade en vänförfrågan till B" i A:s panel. När B lägger till A tillbaka står det
-- "bekräftade vänskapen med A" i B:s panel och "bekräftade vänskapen" (av B:s admin) i A:s panel, i tråden om B.
create or replace function public.log_group_admin() returns trigger
language plpgsql security definer set search_path = public as $$
declare who text; g uuid; s text; k text; t uuid; other uuid;
begin
  if auth.uid() is null then return null; end if;
  if tg_table_name = 'group_members' then
    g := coalesce(new.group_id, old.group_id);
    t := coalesce(new.user_id, old.user_id);
    select coalesce(name, 'någon') into who from profiles where id = t;
    who := coalesce(who, 'någon');
    if tg_op = 'INSERT' then
      if new.user_id = auth.uid() then return null; end if;
      s := 'lade till ' || who; k := 'add';
    elsif tg_op = 'DELETE' then
      if old.user_id = auth.uid() then s := who || ' gick ur gruppen'; else s := 'tog bort ' || who || ' ur gruppen'; end if;
      k := 'remove';
    else
      if new.verified is distinct from old.verified then
        s := case when new.verified then 'verifierade ' || who else 'tog bort verifieringen av ' || who end;
        k := case when new.verified then 'verify' else 'unverify' end;
      end if;
      if new.role is distinct from old.role then
        s := concat_ws(' · ', s, case when new.role = 'admin' then 'gjorde ' || who || ' till admin' else 'tog bort ' || who || ' som admin' end);
        k := case when k is null then 'role' else 'mixed' end;
      end if;
      if s is null then return null; end if;
    end if;
  else
    g := coalesce(new.group_id, old.group_id);
    t := coalesce(new.friend_id, old.friend_id);
    select name into who from groups where id = t;
    who := coalesce(who, 'en grupp');
    k := case when tg_op = 'INSERT' then 'friend' else 'unfriend' end;
    if tg_op = 'DELETE' then s := 'tog bort ' || who || ' som vän';
    elsif exists (select 1 from group_friends where group_id = new.friend_id and friend_id = new.group_id) then
      s := 'bekräftade vänskapen med ' || who; other := new.friend_id;
    else s := 'skickade en vänförfrågan till ' || who; end if;
  end if;
  -- Inte när gruppen eller kontot håller på att tas bort (då försvinner raderna ändå).
  if not exists (select 1 from groups where id = g) or not exists (select 1 from profiles where id = auth.uid()) then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary, kind, target_id) values (g, auth.uid(), s, k, t);
  -- En bekräftad vänskap syns också i den andra gruppens panel, i tråden om den här gruppen.
  if other is not null then
    insert into group_admin_log (group_id, actor_id, summary, kind, target_id) values (other, auth.uid(), 'bekräftade vänskapen', 'friend', g);
  end if;
  return null;
end $$;

-- Det som redan hänt: samma texter i efterhand.
update group_admin_log l set summary = case
    when exists (select 1 from group_friends r where r.group_id = l.target_id and r.friend_id = l.group_id and r.created_at < l.created_at)
      then 'bekräftade vänskapen med ' || g.name else 'skickade en vänförfrågan till ' || g.name end
  from groups g
  where g.id = l.target_id and l.kind = 'friend' and l.summary = 'la till ' || g.name || ' som vän';

-- Vänskaper som saknar sin rad (från innan historiken fanns): en rad med tiden då vänskapen lades till.
insert into group_admin_log (group_id, actor_id, summary, kind, target_id, created_at)
select f.group_id, f.created_by,
  case when exists (select 1 from group_friends r where r.group_id = f.friend_id and r.friend_id = f.group_id and r.created_at < f.created_at)
    then 'bekräftade vänskapen med ' || g.name else 'skickade en vänförfrågan till ' || g.name end,
  'friend', f.friend_id, f.created_at
from group_friends f join groups g on g.id = f.friend_id
where not exists (select 1 from group_admin_log l where l.group_id = f.group_id and l.target_id = f.friend_id and l.kind = 'friend');

-- Bekräftelser i den frågande gruppens panel.
insert into group_admin_log (group_id, actor_id, summary, kind, target_id, created_at)
select a.group_id, b.created_by, 'bekräftade vänskapen', 'friend', a.friend_id, b.created_at
from group_friends a join group_friends b on b.group_id = a.friend_id and b.friend_id = a.group_id and b.created_at > a.created_at
where not exists (select 1 from group_admin_log l where l.group_id = a.group_id and l.target_id = a.friend_id and l.summary = 'bekräftade vänskapen');

select (select count(*) from group_admin_log where summary = 'bekräftade vänskapen') as bekraftelser,
       (select count(*) from group_admin_log where summary like 'skickade en vänförfrågan%') as forfragningar;

-- ========== 061-bortskankes.sql ==========
-- 061: Marknaden har också "Bortskänkes" (gratis, att hämta).
alter table public.posts drop constraint if exists posts_stance_check;
alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips', 'saljes', 'kopes', 'skankes'));
select 'ok' as bortskankes;

-- ========== 062-felrapporter.sql ==========
-- 062: Automatiska felrapporter. Appen skickar oväntade fel hit (errors.js) och de hamnar som kommentarer i tråden
-- "Felrapporter" under Feedback (o/feedback). Tråden och kommentarerna står på Redaktionen, inte på den som
-- råkade ut för felet – vem det var sparas inte. Samma fel skrivs bara en gång per dygn, och högst 100 om dagen.
create or replace function public.report_error(p_message text, p_where text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
declare v_forum uuid; v_thread uuid; v_author uuid; v_group uuid; v_msg text; v_body text;
begin
  if auth.uid() is null then return; end if;
  v_msg := left(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g'), 300);
  if length(trim(v_msg)) = 0 then return; end if;
  select id into v_forum from forums where slug = 'feedback';
  if v_forum is null then return; end if;
  select id into v_thread from feedback where forum_id = v_forum and title = 'Felrapporter' order by created_at limit 1;
  if v_thread is null then
    v_author := coalesce((select user_id from editors order by added_at limit 1), auth.uid());
    select id into v_group from groups where locked order by created_at limit 1;
    insert into feedback (forum_id, author_id, title, body, group_id, as_group)
    values (v_forum, v_author, 'Felrapporter',
      'Hit skickar appen automatiskt fel som uppstår hos användarna: vad som gick fel, var i appen och vilken sorts telefon eller dator. Inte vem det hände eller vad man skrev. Samma fel visas en gång per dygn.',
      v_group, v_group is not null)
    returning id into v_thread;
  end if;
  select author_id into v_author from feedback where id = v_thread;
  -- Samma fel en gång per dygn, och högst 100 rapporter om dagen.
  if exists (select 1 from feedback_comments where feedback_id = v_thread and created_at > now() - interval '1 day' and left(body, length(v_msg) + 1) = v_msg || E'\n') then return; end if;
  if (select count(*) from feedback_comments where feedback_id = v_thread and created_at > now() - interval '1 day') >= 100 then return; end if;
  v_body := left(v_msg || E'\n' || concat_ws(' · ', nullif(left(coalesce(p_where, ''), 120), ''), nullif(left(coalesce(p_detail, ''), 200), '')), 2000);
  insert into feedback_comments (feedback_id, author_id, body) values (v_thread, v_author, v_body);
end $$;
revoke execute on function public.report_error(text, text, text) from public, anon;
grant execute on function public.report_error(text, text, text) to authenticated;
select 'ok' as felrapporter;

-- ========== 063-bortbytes.sql ==========
-- 063: Marknaden har också "Bortbytes" (byts mot något annat, inget pris).
alter table public.posts drop constraint if exists posts_stance_check;
alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips', 'saljes', 'kopes', 'skankes', 'bytes'));
select 'ok' as bortbytes;

-- ========== 064-adresser.sql ==========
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

-- ========== 065-bara-de-jag-foljer.sql ==========
-- 065: "Bara de jag följer" - ett nytt val under Välj vem som kan se det (inlägg, trådar och samtal).
-- Valet sparas som ett särskilt id i visible_to (samma som FOLLOWING_ID i js/util.js). Då ser de personer som den
-- som postar följer, och verifierade medlemmar i grupper den följer. Författaren och Redaktionen ser alltid allt.
-- Ingen tabell ändras: bara reglerna för vem som ser vad, och vem som får notis när den nämns.

-- Ser p_user något som är begränsat till p_visible och postat av p_author?
create or replace function public.sees_post(p_visible uuid[], p_author uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = p_user
    or exists (select 1 from editors where user_id = p_user and accepted_at is not null)
    or exists (select 1 from group_members where user_id = p_user and group_id = any(p_visible) and (verified or role = 'admin'))
    or ('00000000-0000-4000-8000-00000000f011'::uuid = any(p_visible) and exists (
      select 1 from follows f where f.follower_id = p_author and (f.user_id = p_user
        or exists (select 1 from group_members gm where gm.group_id = f.group_id and gm.user_id = p_user and (gm.verified or gm.role = 'admin')))));
$$;
revoke execute on function public.sees_post(uuid[], uuid, uuid) from public, anon, authenticated;

create or replace function public.can_see_post(p_visible uuid[], p_author uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = auth.uid() or public.is_editor()
    or (auth.uid() is not null and public.sees_post(p_visible, p_author, auth.uid()));
$$;

-- Omnämnanden: den som nämns får notis bara om den ser posten (nu även "Bara de jag följer").
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i en forumtråd';
    select coalesce(nullif(new.visible_to, '{}'), visible_to), '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select coalesce(nullif(f.visible_to, '{}'), fo.visible_to), '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when not public.sees_post(v_vis, v_author, u);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x
      union select distinct btrim(y) from regexp_matches(coalesce(v_text, ''), '\{\{poster:([^}\n]*)\}\}', 'g') as x, unnest(string_to_array(x[1], ',')) as y where btrim(y) ~ '^p:[0-9a-f-]{36}$'
    loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;

select 'ok' as bara_de_jag_foljer;

-- 066: omslagsbild i projekt
alter table public.highlights add column if not exists cover_slide_id uuid references public.post_slides(id) on delete set null;


-- 067: byta namn på samtal (utom fasta)
create or replace function public.guard_forum() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if old.pinned then new.slug := old.slug; end if;
  new.created_by := old.created_by;
  if not public.is_editor() then new.pinned := old.pinned; end if;
  return new;
end $$;

-- 068: startnivån ligger inte längre i profilen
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

-- ========== 071-kopplingar-inte-vanner.sql ==========
-- 071: Gruppers och aktörers nätverk heter Kopplingar, inte Vänner. Byter orden i texterna databasen skriver
-- (adminhistoriken och notiserna), både i funktionerna och i det som redan står.
create or replace function public.on_group_friend() returns trigger
language plpgsql security definer set search_path = public as $$
declare gname text; fname text; mutual boolean;
begin
  select name into gname from groups where id = new.group_id;
  select name into fname from groups where id = new.friend_id;
  mutual := exists (select 1 from group_friends where group_id = new.friend_id and friend_id = new.group_id);
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'friend', new.created_by, new.group_id,
    case when mutual then '#/grupp/' || new.group_id else '#/grupp/' || new.friend_id || '/admin' end,
    case when mutual then 'bekräftade kopplingen mellan ' || gname || ' och ' || fname
      else 'vill koppla ihop ' || gname || ' och ' || fname || ' - bekräfta på adminsidan' end
  from group_members gm where gm.group_id = new.friend_id and gm.role = 'admin' and gm.user_id is distinct from new.created_by;
  return null;
end $$;

-- log_group_admin och ändringsloggen för gruppinställningar: samma funktioner, nya ord.
do $$
declare f text;
begin
  for f in select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and p.proname <> 'on_group_friend'
             and pg_get_functiondef(p.oid) ~ '(vänskapen|vänförfrågan|som vän|på vänner|av vänner)' loop
    f := replace(f, '''tog bort '' || who || '' som vän''', '''tog bort kopplingen till '' || who');
    f := replace(f, 'bekräftade vänskapen', 'bekräftade kopplingen');
    f := replace(f, 'skickade en vänförfrågan till', 'skickade en kopplingsförfrågan till');
    f := replace(f, 'slog på vänner', 'slog på kopplingar');
    f := replace(f, 'stängde av vänner', 'stängde av kopplingar');
    f := replace(f, ''' som vän''', ''' som koppling''');
    execute f;
  end loop;
end $$;

-- Det som redan står.
update group_admin_log set summary = regexp_replace(summary, '^tog bort (.*) som vän$', 'tog bort kopplingen till \1') where summary ~ '^tog bort .* som vän$';
update group_admin_log set summary = regexp_replace(summary, '^la till (.*) som vän$', 'la till \1 som koppling') where summary ~ '^la till .* som vän$';
update group_admin_log set summary = replace(replace(replace(replace(summary,
  'bekräftade vänskapen', 'bekräftade kopplingen'), 'vänförfrågan', 'kopplingsförfrågan'),
  'slog på vänner', 'slog på kopplingar'), 'stängde av vänner', 'stängde av kopplingar')
  where summary ~ '(vänskapen|vänförfrågan|på vänner|av vänner)';
update notifications set body = 'vill koppla ihop ' || substring(body from '^vill att (.*) ska vara vänner') || ' - bekräfta på adminsidan'
  where kind = 'friend' and body ~ '^vill att .* ska vara vänner';
update notifications set body = replace(body, 'bekräftade vänskapen', 'bekräftade kopplingen') where kind = 'friend' and body like 'bekräftade vänskapen%';
update notifications set body = regexp_replace(body, ' som vän till ', ' som koppling till ') where kind = 'friend' and body ~ ' som vän till ';

select (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'
          and pg_get_functiondef(p.oid) ~ '(vänskap|vänförfrågan|som vän|på vänner|av vänner|vara vänner)') as funktioner_kvar,
       (select count(*) from group_admin_log where summary ~ '(vänskap|vänförfrågan|som vän|vänner)') as historik_kvar,
       (select count(*) from notifications where kind = 'friend' and body ~ '(vänskap|vän )|vänner') as notiser_kvar;

-- ========== 072-notis-om-forfragan.sql ==========
-- 072: "Gå med" är en förfrågan (070) - då måste gruppens admins få veta att någon väntar.
-- När någon själv går med (utan att vara godkänd) får gruppens admins en notis med länk till adminsidan.
create or replace function public.notify_join_request() returns trigger
language plpgsql security definer set search_path = public as $$
declare gname text; locked boolean;
begin
  if new.role <> 'member' or new.verified or new.user_id is distinct from auth.uid() then return null; end if;
  select name, groups.locked into gname, locked from groups where id = new.group_id;
  if locked then return null; end if;
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'join', new.user_id, new.group_id, '#/grupp/' || new.group_id || '/admin',
    'vill gå med i ' || gname || ' - godkänn på adminsidan'
  from group_members gm where gm.group_id = new.group_id and gm.role = 'admin' and gm.user_id <> new.user_id;
  return null;
end $$;
drop trigger if exists group_members_join_request on public.group_members;
create trigger group_members_join_request after insert on public.group_members
  for each row execute function public.notify_join_request();

-- De som redan väntar: deras grupps admins får notisen nu.
insert into notifications (user_id, kind, actor_id, group_id, link, body)
select a.user_id, 'join', m.user_id, m.group_id, '#/grupp/' || m.group_id || '/admin',
  'vill gå med i ' || g.name || ' - godkänn på adminsidan'
from group_members m join groups g on g.id = m.group_id
join group_members a on a.group_id = m.group_id and a.role = 'admin' and a.user_id <> m.user_id
where m.role = 'member' and not m.verified and not g.locked
  and not exists (select 1 from notifications n where n.kind = 'join' and n.user_id = a.user_id and n.actor_id = m.user_id and n.group_id = m.group_id);

select (select count(*) from notifications where kind = 'join') as forfragningsnotiser;

-- ========== 073-forfragan-via-adminpanelen.sql ==========
-- 073: Förfrågningar om att gå med syns i gruppadminpanelen i Notiser och räknas på klockan (i appen).
-- Därför ingen separat notis längre - tar bort 072:s trigger och de notiser den skapade.
drop trigger if exists group_members_join_request on public.group_members;
drop function if exists public.notify_join_request();
delete from notifications where kind = 'join' and body like 'vill gå med i % - godkänn på adminsidan';
select (select count(*) from notifications where kind = 'join') as forfragningsnotiser_kvar,
       (select count(*) from pg_trigger where tgname = 'group_members_join_request') as trigger_kvar;

-- ========== 074-radera-egna-filer.sql ==========
-- 074: Den som raderar sitt konto får också ta bort sina egna filer i meddelanden (bilderna i media gick redan).
drop policy if exists "ta bort egna filer i meddelanden" on storage.objects;
create policy "ta bort egna filer i meddelanden" on storage.objects for delete to authenticated
  using (bucket_id = 'meddelanden' and (storage.foldername(name))[1] = auth.uid()::text);

-- 075: Allt som hamnar på klockan i appen (gillat, taggad, svar, godkänd …) skickar också en push, så att
-- telefonen får veta det och siffran på appikonen stämmer när appen är stängd. Förut skickades bara
-- meddelanden, samtal och ansökningar. Push-funktionen (typen notifications) måste vara driftsatt först.
drop trigger if exists push_on_notification on public.notifications;
create trigger push_on_notification after insert on public.notifications for each row execute function public.notify_push();
select count(*) as triggers from pg_trigger where tgname = 'push_on_notification';

-- 076: När någon själv ber att få gå med i en grupp får gruppens admins en push. Ingen notis i listan: förfrågan syns
-- redan i gruppadminpanelen och räknas på klockan (073). Push-funktionen (typen group_members) måste vara driftsatt först.
create or replace function public.notify_join_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_url text; v_secret text;
begin
  if new.user_id is distinct from auth.uid() then return null; end if;   -- tillagd av en admin: ingen förfrågan
  select value into v_url from app_settings where key = 'push_url';
  select value into v_secret from app_settings where key = 'push_secret';
  if v_url is null or v_secret is null then return null; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('type', 'group_members', 'id', new.group_id, 'user', new.user_id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret)
  );
  return null;
end $$;
drop trigger if exists push_on_join_request on public.group_members;
create trigger push_on_join_request after insert on public.group_members for each row
  when (new.role = 'member' and not new.verified) execute function public.notify_join_push();
select tgname from pg_trigger where tgname in ('push_on_join_request', 'push_on_notification', 'group_friend_notify') order by 1;


-- ========== 077-tala-for-gruppen-grundprinciper.sql ==========
-- 077: Bara admins i grupper som Redaktionen verifierat kan publicera SOM gruppen (inlägg och forumtrådar).
-- Verifieringen betyder att Redaktionen har kollat att gruppen sköts av någon som får tala för den.
-- Feedback: Förslag får märket "behöver mer diskussion", och Grundprinciper (bara Åsa skriver dem, ingen röstning,
-- ordningen bestäms genom att dra).

-- ---------- Tala för gruppen ----------
create or replace function public.can_speak_for(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin(g) and exists (select 1 from groups where id = g and (verified_at is not null or locked));
$$;
grant execute on function public.can_speak_for(uuid) to authenticated;

drop policy if exists "posta själv, i egna grupper" on public.posts;
create policy "posta själv, i egna grupper" on public.posts for insert to authenticated
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));
drop policy if exists "författaren ändrar" on public.posts;
create policy "författaren ändrar" on public.posts for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));

-- ---------- Feedback: märken och grundprinciper ----------
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status is null or status in ('planerad', 'diskussion', 'klar', 'stangd'));
alter table public.feedback add column if not exists kind text not null default 'forslag' check (kind in ('forslag', 'princip'));
alter table public.feedback add column if not exists position int;

-- Den enda som skriver grundprinciperna (Åsa Isacson).
create or replace function public.is_principles_owner() returns boolean
language sql stable as $$ select auth.uid() = '052e7410-7946-4b86-8374-324ec679e327'::uuid; $$;

drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and public.can_see_forum(forum_id)
    and (kind = 'forslag' or public.is_principles_owner())
    and (group_id is null or public.is_member(group_id)) and (not as_group or public.can_speak_for(group_id)));

-- Grundprinciper går inte att rösta på.
drop policy if exists "egen röst" on public.feedback_votes;
create policy "egen röst" on public.feedback_votes for all to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and not exists (select 1 from feedback f where f.id = feedback_id and f.kind = 'princip'));

-- Ordningen på grundprinciperna (dra för att flytta).
create or replace function public.set_principle_order(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_principles_owner() then raise exception 'Bara den som skriver grundprinciperna kan ändra ordningen.'; end if;
  update feedback f set position = x.n from unnest(p_ids) with ordinality as x(id, n) where f.id = x.id and f.kind = 'princip';
end $$;
grant execute on function public.set_principle_order(uuid[]) to authenticated;

create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback; v_slug text; v_label text;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  select slug into v_slug from forums where id = f.forum_id;
  v_label := case p_status when 'planerad' then 'planerad' when 'diskussion' then 'behöver mer diskussion' when 'klar' then 'klar' when 'stangd' then 'stängd' else 'förslag' end;
  update feedback set status = p_status where id = p_id;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || v_label);
  if p_status is not null and f.author_id <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, link, body) values (f.author_id, 'status', auth.uid(), '#/o/' || coalesce(v_slug, 'feedback') || '/' || p_id,
      'markerade din tråd ”' || left(f.title, 60) || '” som ' || v_label);
  end if;
end $$;

update public.forums set description = 'Nätet ägs inte av någon, utan är en allmänning. Det är ett gemensamt verktyg som vi kan forma på det sätt som passar oss bäst. Grundprinciperna vi lutar oss emot kommer från forskning om vad som definierar teknologi som är i vår tjänst (convivial technology) från teknologi som behandlar människor som resurser att utvinna.'
where slug = 'feedback';


-- ---------- 078: Godkänna och verifiera grupper ----------
-- 078: Godkänna och verifiera är två olika saker.
-- Godkänna (verified_at, som tidigare): Redaktionen har tittat på en ny grupp eller aktör - då får den sin ring.
-- Verifiera (nytt, speaks_verified_at): Redaktionen har kollat att gruppen sköts av någon som har rätt att tala för den.
-- Då får gruppen en verifieringsbock, som personer har, och bara då kan gruppens admins publicera SOM gruppen.

alter table public.groups add column if not exists speaks_verified_at timestamptz;
alter table public.groups add column if not exists speaks_verified_by uuid references public.profiles(id) on delete set null;

-- Bara Redaktionen ändrar godkännande, verifiering, aktör och "tittat på".
create or replace function public.guard_group_verified() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_editor() or new.locked then return new; end if;
  if tg_op = 'INSERT' then new.verified_at := null; new.verified_by := null; new.actor := false; new.verify_skipped_at := null;
    new.speaks_verified_at := null; new.speaks_verified_by := null;
  else new.verified_at := old.verified_at; new.verified_by := old.verified_by; new.actor := old.actor; new.verify_skipped_at := old.verify_skipped_at;
    new.speaks_verified_at := old.speaks_verified_at; new.speaks_verified_by := old.speaks_verified_by; end if;
  return new;
end $$;

-- Tala för gruppen = verifierad (eller Redaktionens egen grupp).
create or replace function public.can_speak_for(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin(g) and exists (select 1 from groups where id = g and (speaks_verified_at is not null or locked));
$$;

-- Verifiera eller ta bort verifieringen. Gruppens admins får en notis.
create or replace function public.set_group_speaks(p_group uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare g groups;
begin
  perform need_editor();
  select * into g from groups where id = p_group;
  if g.id is null then raise exception 'Gruppen finns inte.'; end if;
  if (g.speaks_verified_at is not null) = p_on then return; end if;
  update groups set speaks_verified_at = case when p_on then now() end, speaks_verified_by = case when p_on then auth.uid() end where id = p_group;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'group_badge', p_group, case when p_on then 'verifierade ' || g.name else 'tog bort verifieringen av ' || g.name end);
  insert into notifications (user_id, kind, actor_id, group_id, link, body)
  select gm.user_id, 'verify', auth.uid(), p_group, '#/grupp/' || p_group,
    case when p_on then 'verifierade ' || g.name || ' - nu kan gruppens admins publicera som gruppen'
      else 'tog bort verifieringen av ' || g.name end
  from group_members gm where gm.group_id = p_group and gm.role = 'admin';
end $$;
grant execute on function public.set_group_speaks(uuid, boolean) to authenticated;

-- Godkänna som grupp eller aktör ('group' | 'actor' | 'none' | 'skip'). Samma som förut, men det heter godkänna.
-- Tar man bort godkännandet försvinner verifieringen också.
create or replace function public.review_group(p_group uuid, p_as text) returns void
language plpgsql security definer set search_path = public as $$
declare g groups; v_sum text; v_label text;
begin
  perform need_editor();
  select * into g from groups where id = p_group;
  if g.id is null then raise exception 'Gruppen finns inte.'; end if;
  v_label := case when p_as = 'actor' then 'aktör' else 'grupp' end;
  if p_as = 'group' or p_as = 'actor' then
    if g.verified_at is not null and g.actor = (p_as = 'actor') then return; end if;
    update groups set verified_at = coalesce(g.verified_at, now()), verified_by = auth.uid(), actor = (p_as = 'actor'), verify_skipped_at = null where id = p_group;
    v_sum := case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'godkände ' || g.name || ' som ' || v_label end;
    insert into notifications (user_id, kind, actor_id, group_id, link, body)
    select gm.user_id, 'verify', auth.uid(), p_group, '#/grupp/' || p_group,
      case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'godkände ' || g.name || case when p_as = 'actor' then ' som aktör' else '' end end
    from group_members gm where gm.group_id = p_group and gm.role = 'admin';
  elsif p_as = 'none' then
    if g.verified_at is null then return; end if;
    update groups set verified_at = null, verified_by = null, actor = false, verify_skipped_at = now(), speaks_verified_at = null, speaks_verified_by = null where id = p_group;
    v_sum := 'tog bort godkännandet av ' || g.name;
  elsif p_as = 'skip' then
    update groups set verify_skipped_at = now() where id = p_group;
    v_sum := 'lät bli att godkänna ' || g.name || ' (just nu)';
  else raise exception 'Okänt val.'; end if;
  insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'group_review', p_group, v_sum);
end $$;

-- Gruppens egen historik skiljer på godkänd och verifierad.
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
    s := s || (case when new.verified_at is null then 'tog bort godkännandet av gruppen'
      when new.actor then 'godkände gruppen som aktör (Redaktionen)' else 'godkände gruppen (Redaktionen)' end);
  end if;
  if new.speaks_verified_at is distinct from old.speaks_verified_at then
    s := s || (case when new.speaks_verified_at is null then 'tog bort verifieringen av gruppen (Redaktionen)'
      else 'verifierade gruppen (Redaktionen) - nu kan admins publicera som gruppen' end);
  end if;
  if cardinality(s) = 0 then return null; end if;
  insert into group_admin_log (group_id, actor_id, summary, kind) values (new.id, auth.uid(), array_to_string(s, ' · '), 'settings');
  return null;
end $$;

-- Tidigare hette godkännandet "verifiera" - historiken säger nu godkände, så det inte blandas ihop med bocken.
update public.editor_log set summary = replace(replace(replace(summary, 'verifierade ', 'godkände '), 'tog bort verifieringen av ', 'tog bort godkännandet av '), 'lät bli att verifiera ', 'lät bli att godkänna ')
where action in ('group_review', 'group_verify');
update public.group_admin_log set summary = replace(replace(replace(summary, 'verifierade gruppen som aktör (Redaktionen)', 'godkände gruppen som aktör (Redaktionen)'), 'verifierade gruppen (Redaktionen)', 'godkände gruppen (Redaktionen)'), 'tog bort verifieringen av gruppen', 'tog bort godkännandet av gruppen')
where kind = 'settings' and summary like '%verifier%gruppen%';


-- ---------- 079: Torget, Låna ----------
-- 079: Torget (förut Marknad) får valet Låna - någon vill låna något (inget pris).
alter table public.posts drop constraint if exists posts_stance_check;
alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips', 'saljes', 'kopes', 'skankes', 'bytes', 'lanas'));


-- ---------- 080: Neka en koppling ----------
-- 080: En grupps admins kan neka en kopplingsförfrågan. Förfrågan tas bort, utan notis till den andra gruppen.
-- Det som står i den andra gruppens historik om att kopplingen togs bort tas också bort; i den egna står "nekade kopplingen".
create or replace function public.decline_group_friend(p_group uuid, p_from uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_admin(p_group) then raise exception 'Bara gruppens admins kan neka en koppling.'; end if;
  if exists (select 1 from group_friends where group_id = p_group and friend_id = p_from) then
    raise exception 'Ni är redan kopplade - ta bort kopplingen i stället.';
  end if;
  delete from group_friends where group_id = p_from and friend_id = p_group;
  if not found then return; end if;
  -- Ingen rad om det i den andra gruppens historik, och notiserna om förfrågan behövs inte längre.
  delete from group_admin_log where group_id = p_from and target_id = p_group and kind = 'unfriend' and created_at = now();
  delete from notifications where kind = 'friend' and group_id = p_from and link = '#/grupp/' || p_group || '/admin';
  select name into v_name from groups where id = p_from;
  insert into group_admin_log (group_id, actor_id, summary, kind, target_id) values (p_group, auth.uid(), 'nekade kopplingen från ' || coalesce(v_name, 'en grupp'), 'unfriend', p_from);
end $$;
grant execute on function public.decline_group_friend(uuid, uuid) to authenticated;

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

-- ========== 082-visa-plats.sql ==========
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
