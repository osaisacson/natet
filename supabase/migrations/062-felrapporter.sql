-- 062: Automatiska felrapporter. Appen skickar oväntade fel hit (errors.js) och de hamnar som kommentarer i tråden
-- "Felrapporter" under Feedback (o/feedback). Tråden och kommentarerna står på Redaktionen, inte på den som
-- råkade ut för felet – vem det var sparas inte. Samma fel skrivs bara en gång per dygn, och högst 100 om dagen.
create or replace function public.report_error(p_message text, p_where text, p_detail text) returns void
language plpgsql security definer set search_path = public as $$
declare v_forum uuid; v_thread uuid; v_author uuid; v_group uuid; v_msg text; v_body text;
begin
  if auth.uid() is null then return; end if;
  v_msg := left(regexp_replace(coalesce(p_message, ''), '\s+', ' ', 'g'), 300);
  if length(trim(v_msg)) = 0 then return; end if;
  select id into v_forum from forums where slug = 'feedback';
  if v_forum is null then return; end if;
  select id into v_thread from feedback where forum_id = v_forum and title = 'Felrapporter' order by created_at limit 1;
  if v_thread is null then
    v_author := coalesce((select user_id from editors order by added_at limit 1), auth.uid());
    select id into v_group from groups where locked order by created_at limit 1;
    insert into feedback (forum_id, author_id, title, body, group_id, as_group)
    values (v_forum, v_author, 'Felrapporter',
      'Hit skickar appen automatiskt fel som uppstår hos användarna: vad som gick fel, var i appen och vilken sorts telefon eller dator. Inte vem det hände eller vad man skrev. Samma fel visas en gång per dygn.',
      v_group, v_group is not null)
    returning id into v_thread;
  end if;
  select author_id into v_author from feedback where id = v_thread;
  -- Samma fel en gång per dygn, och högst 100 rapporter om dagen.
  if exists (select 1 from feedback_comments where feedback_id = v_thread and created_at > now() - interval '1 day' and left(body, length(v_msg) + 1) = v_msg || E'\n') then return; end if;
  if (select count(*) from feedback_comments where feedback_id = v_thread and created_at > now() - interval '1 day') >= 100 then return; end if;
  v_body := left(v_msg || E'\n' || concat_ws(' · ', nullif(left(coalesce(p_where, ''), 120), ''), nullif(left(coalesce(p_detail, ''), 200), '')), 2000);
  insert into feedback_comments (feedback_id, author_id, body) values (v_thread, v_author, v_body);
end $$;
revoke execute on function public.report_error(text, text, text) from public, anon;
grant execute on function public.report_error(text, text, text) to authenticated;
select 'ok' as felrapporter;
