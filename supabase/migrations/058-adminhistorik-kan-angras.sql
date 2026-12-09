-- 058: Det som hänt i gruppens admintråd säger vem eller vilken grupp det gällde, så att det kan ångras
-- (verifiering av medlemmar och vänner). Ändrar inget som redan finns – lägger bara till två kolumner.
alter table public.group_admin_log add column if not exists kind text;
alter table public.group_admin_log add column if not exists target_id uuid;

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

select count(*) filter (where column_name in ('kind', 'target_id')) as nya_kolumner from information_schema.columns where table_name = 'group_admin_log';
