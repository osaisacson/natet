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
