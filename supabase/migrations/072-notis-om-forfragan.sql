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
