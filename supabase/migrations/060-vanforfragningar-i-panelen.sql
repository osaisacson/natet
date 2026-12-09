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
