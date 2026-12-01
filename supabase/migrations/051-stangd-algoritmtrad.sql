-- 051: Feedbacktrådar kan stängas (egen flik). Tråden "Gör en algoritm" i o/feedback, som hemskärmens
-- "Justera din algoritm" länkar till.
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status is null or status in ('planerad', 'klar', 'stangd'));

create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback; v_slug text; v_label text;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  select slug into v_slug from forums where id = f.forum_id;
  v_label := case p_status when 'planerad' then 'planerad' when 'klar' then 'klar' when 'stangd' then 'stängd' else 'förslag' end;
  update feedback set status = p_status where id = p_id;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || v_label);
  if p_status is not null and f.author_id <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, link, body) values (f.author_id, 'status', auth.uid(), '#/o/' || coalesce(v_slug, 'feedback') || '/' || p_id,
      'markerade din tråd ”' || left(f.title, 60) || '” som ' || v_label);
  end if;
end $$;

-- Tråden om algoritmen (skrivs av Redaktionen – den första i Redaktionen som skapades).
insert into public.feedback (id, forum_id, author_id, title, body, last_activity_at)
select 'a1a0a1a0-0000-4000-8000-000000000001', (select id from public.forums where slug = 'feedback'),
  (select user_id from public.editors where accepted_at is not null order by accepted_at limit 1),
  'Gör en algoritm',
  'Hemskärmen har en enkel algoritm: du väljer utgångsläge (hela världen, ditt land, din region, din stad eller din stadsdel) och om det ska sorteras på senaste eller mest kommenterade. Algoritmer styr vad vi ser – vi vill att vår ska tjäna vårt gemensamma syfte, och därför är den öppen och går att ändra. Hur vill du att den ska fungera? Skriv förslag och kommentera här.',
  now()
where not exists (select 1 from public.feedback where id = 'a1a0a1a0-0000-4000-8000-000000000001')
  and exists (select 1 from public.editors where accepted_at is not null);

-- Forumtrådar kan länka till andra forumtrådar (inte bara inlägg).
alter table public.feedback add column if not exists thread_ids uuid[] not null default '{}';
drop function if exists public.set_thread_posts(uuid, uuid[]);
create or replace function public.set_thread_posts(p_id uuid, p_posts uuid[], p_threads uuid[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from feedback where id = p_id and author_id = auth.uid()) then raise exception 'Bara den som skrev tråden kan ändra den.'; end if;
  if coalesce(array_length(p_posts, 1), 0) + coalesce(array_length(p_threads, 1), 0) > 20 then raise exception 'Högst 20 länkar per tråd.'; end if;
  update feedback set post_ids = coalesce(p_posts, '{}'), thread_ids = array(select x from unnest(coalesce(p_threads, '{}')) x where x <> p_id) where id = p_id;
end $$;
grant execute on function public.set_thread_posts(uuid, uuid[], uuid[]) to authenticated;

select (select title from public.feedback where id = 'a1a0a1a0-0000-4000-8000-000000000001') as algoritmtrad;
