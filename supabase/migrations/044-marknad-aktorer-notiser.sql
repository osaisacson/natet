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
    select p.author_id, 'rsvp', new.user_id, p.id, 'kommer på ' || coalesce(nullif(p.event_title, ''), 'ditt evenemang') from posts p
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

select (select count(*) from public.groups where verified_at is null) as grupper_att_verifiera,
       (select count(*) from cron.job where jobname in ('rensa-notiser', 'insamlingar')) as cron_jobb;
