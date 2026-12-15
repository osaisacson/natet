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
