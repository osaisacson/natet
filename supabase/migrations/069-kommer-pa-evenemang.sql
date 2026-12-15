-- "Kommer" på ett evenemang gav ett fel: notisen till den som ordnar läste kolumnen event_title,
-- som inte finns. Rubriken heter title. Kör i Supabase → SQL Editor.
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
