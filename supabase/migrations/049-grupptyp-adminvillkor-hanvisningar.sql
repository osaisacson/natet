-- 049: Grupper anger själva om de främst är en grupp (utför saker på plats) eller en aktör (stöttar andra
-- initiativ). Redaktionen verifierar fortfarande – det här är bara gruppens eget val.
-- Den som skapar en grupp bekräftar att den blir admin. Staden tas från adressen.
-- Hänvisningar (@) till grupper och inlägg ger notiser till gruppens admins och inläggets författare.

alter table public.groups add column if not exists self_type text check (self_type is null or self_type in ('group', 'actor'));
alter table public.groups add column if not exists admin_terms_at timestamptz;

-- Staden ur adressen ("… 414 47 Göteborg" → Göteborg) när den inte är angiven.
create or replace function public.fill_group_city() returns trigger
language plpgsql security definer set search_path = public as $$
declare m text[];
begin
  if nullif(btrim(coalesce(new.city, '')), '') is null and new.address is not null then
    m := regexp_match(new.address, '\d{3} ?\d{2}\s+([^,]+)$');
    if m is not null then new.city := regexp_replace(btrim(m[1]), '\s+kommun$', ''); end if;
  end if;
  return new;
end $$;
drop trigger if exists groups_fill_city on public.groups;
create trigger groups_fill_city before insert or update of address, city on public.groups for each row execute function public.fill_group_city();

-- Hänvisningar: personer (som förut), grupper (admins får veta) och inlägg (författaren får veta).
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
    v_text := new.body; v_author := new.author_id; v_vis := new.visible_to; v_what := 'nämnde dig i en forumtråd';
    v_link := '#/o/' || (select slug from forums where id = new.forum_id) || '/' || new.id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select visible_to, '#/o/' || (select slug from forums where id = f.forum_id) || '/' || f.id into v_vis, v_link from feedback f where f.id = new.feedback_id;
  end if;
  -- Personer
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
  -- Grupper och inlägg (bara när det man skriver syns för alla, så att ingen får veta om något de inte ser)
  if v_vis is null or cardinality(v_vis) = 0 then
    for r in select distinct x[1] from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([gp]:[0-9a-f-]{36})\)', 'g') as x loop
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
drop trigger if exists feedback_mentions on public.feedback;
create trigger feedback_mentions after insert or update of body on public.feedback for each row execute function public.notify_mentions();
drop trigger if exists feedback_comments_mentions on public.feedback_comments;
create trigger feedback_comments_mentions after insert on public.feedback_comments for each row execute function public.notify_mentions();

select (select count(*) from public.groups where city is null) as grupper_utan_stad,
       (select count(*) from pg_trigger where tgname in ('feedback_mentions', 'feedback_comments_mentions', 'groups_fill_city')) as triggers;
