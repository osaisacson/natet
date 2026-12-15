-- 073: Förfrågningar om att gå med syns i gruppadminpanelen i Notiser och räknas på klockan (i appen).
-- Därför ingen separat notis längre - tar bort 072:s trigger och de notiser den skapade.
drop trigger if exists group_members_join_request on public.group_members;
drop function if exists public.notify_join_request();
delete from notifications where kind = 'join' and body like 'vill gå med i % - godkänn på adminsidan';
select (select count(*) from notifications where kind = 'join') as forfragningsnotiser_kvar,
       (select count(*) from pg_trigger where tgname = 'group_members_join_request') as trigger_kvar;
