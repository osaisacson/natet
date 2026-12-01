-- 052: "Justera din algoritm" länkar till den befintliga tråden "Gör en algoritm" (av Erik Berg).
-- Dubbletten som skapades i 051 tas bort (inga kommentarer eller röster).
delete from public.feedback where id = 'a1a0a1a0-0000-4000-8000-000000000001'
  and not exists (select 1 from public.feedback_comments where feedback_id = 'a1a0a1a0-0000-4000-8000-000000000001');
select (select count(*) from public.feedback where title = 'Gör en algoritm') as tradar_kvar;
