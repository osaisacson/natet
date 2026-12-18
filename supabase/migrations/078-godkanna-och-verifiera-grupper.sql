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
