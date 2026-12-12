-- 065: "Bara de jag följer" - ett nytt val under Välj vem som kan se det (inlägg, trådar och samtal).
-- Valet sparas som ett särskilt id i visible_to (samma som FOLLOWING_ID i js/util.js). Då ser de personer som den
-- som postar följer, och verifierade medlemmar i grupper den följer. Författaren och Redaktionen ser alltid allt.
-- Ingen tabell ändras: bara reglerna för vem som ser vad, och vem som får notis när den nämns.

-- Ser p_user något som är begränsat till p_visible och postat av p_author?
create or replace function public.sees_post(p_visible uuid[], p_author uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = p_user
    or exists (select 1 from editors where user_id = p_user and accepted_at is not null)
    or exists (select 1 from group_members where user_id = p_user and group_id = any(p_visible) and (verified or role = 'admin'))
    or ('00000000-0000-4000-8000-00000000f011'::uuid = any(p_visible) and exists (
      select 1 from follows f where f.follower_id = p_author and (f.user_id = p_user
        or exists (select 1 from group_members gm where gm.group_id = f.group_id and gm.user_id = p_user and (gm.verified or gm.role = 'admin')))));
$$;
revoke execute on function public.sees_post(uuid[], uuid, uuid) from public, anon, authenticated;

create or replace function public.can_see_post(p_visible uuid[], p_author uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_visible is null or cardinality(p_visible) = 0 or p_author = auth.uid() or public.is_editor()
    or (auth.uid() is not null and public.sees_post(p_visible, p_author, auth.uid()));
$$;

-- Omnämnanden: den som nämns får notis bara om den ser posten (nu även "Bara de jag följer").
create or replace function public.notify_mentions() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_text text; v_post uuid; v_author uuid; v_what text; v_vis uuid[]; u uuid; r text; v_link text; gname text;
begin
  if tg_table_name = 'posts' then
    if tg_op = 'UPDATE' and new.caption is not distinct from old.caption then return new; end if;
    v_text := new.caption; v_post := new.id; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i ett inlägg';
  elsif tg_table_name = 'comments' then
    v_text := new.body; v_post := new.post_id; v_author := new.author_id; v_what := 'nämnde dig i en kommentar';
    select visible_to into v_vis from posts where id = new.post_id;
  elsif tg_table_name = 'feedback' then
    if tg_op = 'UPDATE' and new.body is not distinct from old.body then return new; end if;
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i en forumtråd';
    select coalesce(nullif(new.visible_to, '{}'), visible_to), '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select coalesce(nullif(f.visible_to, '{}'), fo.visible_to), '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when not public.sees_post(v_vis, v_author, u);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x
      union select distinct btrim(y) from regexp_matches(coalesce(v_text, ''), '\{\{poster:([^}\n]*)\}\}', 'g') as x, unnest(string_to_array(x[1], ',')) as y where btrim(y) ~ '^p:[0-9a-f-]{36}$'
    loop
      if left(r, 2) = 'g:' then
        select name into gname from groups where id = substr(r, 3)::uuid;
        continue when gname is null;
        insert into notifications (user_id, kind, actor_id, post_id, group_id, link, body)
        select gm.user_id, 'mention', v_author, v_post, substr(r, 3)::uuid, v_link, 'hänvisade till ' || gname
        from group_members gm where gm.group_id = substr(r, 3)::uuid and gm.role = 'admin' and gm.user_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = gm.user_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ' || gname and coalesce(n.post_id::text, n.link, '') = coalesce(v_post::text, v_link, ''));
      else
        insert into notifications (user_id, kind, actor_id, post_id, link, body)
        select p.author_id, 'mention', v_author, v_post, coalesce(v_link, '#/post/' || coalesce(v_post, p.id)), 'hänvisade till ditt inlägg'
        from posts p where p.id = substr(r, 3)::uuid and p.author_id <> v_author
          and not exists (select 1 from notifications n where n.user_id = p.author_id and n.kind = 'mention' and n.actor_id = v_author
            and n.body = 'hänvisade till ditt inlägg' and coalesce(n.link, '') = coalesce(v_link, '#/post/' || coalesce(v_post, p.id), ''));
      end if;
    end loop;
  end if;
  return new;
end $$;

select 'ok' as bara_de_jag_foljer;
