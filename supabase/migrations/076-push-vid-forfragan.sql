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
