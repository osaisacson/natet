-- 050: Det är samtalen (o/namn) som har grupp, plats och räckvidd – och kan vara bara för en grupp.
-- Trådarna i ett samtal ärver det. (Kolumnerna på trådarna från 048 används inte längre.)

alter table public.forums add column if not exists group_id uuid references public.groups(id) on delete set null;
alter table public.forums add column if not exists country text;
alter table public.forums add column if not exists region text;
alter table public.forums add column if not exists city text;
alter table public.forums add column if not exists postcode text;
alter table public.forums add column if not exists reach text check (reach is null or reach in ('district', 'city', 'region', 'country'));
alter table public.forums add column if not exists visible_to uuid[];

drop trigger if exists forums_fill_region on public.forums;
create trigger forums_fill_region before insert or update of city, region on public.forums for each row execute function public.fill_region();

-- Ett samtal som bara är för en grupp syns för gruppens verifierade medlemmar (och den som startade det, och Redaktionen).
create or replace function public.can_see_forum(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from forums x where x.id = f and public.can_see_post(x.visible_to, x.created_by));
$$;

drop policy if exists "samtal syns" on public.forums;
create policy "samtal syns" on public.forums for select to authenticated using (public.can_see_post(visible_to, created_by));
drop policy if exists "starta samtal" on public.forums;
create policy "starta samtal" on public.forums for insert to authenticated
  with check (created_by = auth.uid() and not pinned and (group_id is null or public.is_member(group_id)));

-- Trådar och kommentarer följer samtalet.
update public.feedback set group_id = null, country = null, region = null, city = null, postcode = null, reach = null, visible_to = null
where group_id is not null or country is not null or visible_to is not null;
drop policy if exists "feedback syns" on public.feedback;
create policy "feedback syns" on public.feedback for select to authenticated using (public.can_see_forum(forum_id));
drop policy if exists "feedbackkommentarer syns" on public.feedback_comments;
create policy "feedbackkommentarer syns" on public.feedback_comments for select to authenticated
  using (exists (select 1 from feedback f where f.id = feedback_id and public.can_see_forum(f.forum_id)));
drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and coalesce(array_length(post_ids, 1), 0) <= 20 and public.can_see_forum(forum_id));
drop trigger if exists feedback_fill_region on public.feedback;

-- Hänvisningar i forumet: synligheten kommer från samtalet.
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
    select visible_to, '#/o/' || slug || '/' || new.id into v_vis, v_link from forums where id = new.forum_id;
  else
    v_text := new.body; v_author := new.author_id; v_what := 'nämnde dig i forumet';
    select fo.visible_to, '#/o/' || fo.slug || '/' || f.id into v_vis, v_link from feedback f join forums fo on fo.id = f.forum_id where f.id = new.feedback_id;
  end if;
  for u in select distinct x[1]::uuid from regexp_matches(coalesce(v_text, ''), '@\[[^\]\n]{1,80}\]\(([0-9a-f-]{36})\)', 'g') as x loop
    continue when u = v_author or not exists (select 1 from profiles where id = u);
    continue when v_vis is not null and cardinality(v_vis) > 0
      and not exists (select 1 from group_members where user_id = u and group_id = any(v_vis) and (verified or role = 'admin'))
      and not exists (select 1 from editors where user_id = u and accepted_at is not null);
    continue when tg_table_name = 'posts' and exists (select 1 from notifications where user_id = u and kind = 'mention' and post_id = v_post and body = v_what);
    insert into notifications (user_id, kind, actor_id, post_id, link, body) values (u, 'mention', v_author, v_post, v_link, v_what);
  end loop;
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

select (select count(*) from public.forums) as samtal, (select count(*) from public.feedback where visible_to is not null) as tradar_med_egen_synlighet;
