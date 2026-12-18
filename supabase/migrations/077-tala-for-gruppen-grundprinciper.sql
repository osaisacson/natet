-- 077: Bara admins i grupper som Redaktionen verifierat kan publicera SOM gruppen (inlägg och forumtrådar).
-- Verifieringen betyder att Redaktionen har kollat att gruppen sköts av någon som får tala för den.
-- Feedback: Förslag får märket "behöver mer diskussion", och Grundprinciper (bara Åsa skriver dem, ingen röstning,
-- ordningen bestäms genom att dra).

-- ---------- Tala för gruppen ----------
create or replace function public.can_speak_for(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin(g) and exists (select 1 from groups where id = g and (verified_at is not null or locked));
$$;
grant execute on function public.can_speak_for(uuid) to authenticated;

drop policy if exists "posta själv, i egna grupper" on public.posts;
create policy "posta själv, i egna grupper" on public.posts for insert to authenticated
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));
drop policy if exists "författaren ändrar" on public.posts;
create policy "författaren ändrar" on public.posts for update to authenticated
  using (author_id = auth.uid())
  with check (author_id = auth.uid() and (group_id is null or public.is_member(group_id))
    and (not as_group or (group_id is not null and public.can_speak_for(group_id))));

-- ---------- Feedback: märken och grundprinciper ----------
alter table public.feedback drop constraint if exists feedback_status_check;
alter table public.feedback add constraint feedback_status_check check (status is null or status in ('planerad', 'diskussion', 'klar', 'stangd'));
alter table public.feedback add column if not exists kind text not null default 'forslag' check (kind in ('forslag', 'princip'));
alter table public.feedback add column if not exists position int;

-- Den enda som skriver grundprinciperna (Åsa Isacson).
create or replace function public.is_principles_owner() returns boolean
language sql stable as $$ select auth.uid() = '052e7410-7946-4b86-8374-324ec679e327'::uuid; $$;

drop policy if exists "skriv feedback" on public.feedback;
create policy "skriv feedback" on public.feedback for insert to authenticated
  with check (author_id = auth.uid() and status is null and public.can_see_forum(forum_id)
    and (kind = 'forslag' or public.is_principles_owner())
    and (group_id is null or public.is_member(group_id)) and (not as_group or public.can_speak_for(group_id)));

-- Grundprinciper går inte att rösta på.
drop policy if exists "egen röst" on public.feedback_votes;
create policy "egen röst" on public.feedback_votes for all to authenticated using (user_id = auth.uid())
  with check (user_id = auth.uid() and not exists (select 1 from feedback f where f.id = feedback_id and f.kind = 'princip'));

-- Ordningen på grundprinciperna (dra för att flytta).
create or replace function public.set_principle_order(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_principles_owner() then raise exception 'Bara den som skriver grundprinciperna kan ändra ordningen.'; end if;
  update feedback f set position = x.n from unnest(p_ids) with ordinality as x(id, n) where f.id = x.id and f.kind = 'princip';
end $$;
grant execute on function public.set_principle_order(uuid[]) to authenticated;

create or replace function public.set_feedback_status(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare f feedback; v_slug text; v_label text;
begin
  perform need_editor();
  select * into f from feedback where id = p_id;
  if f.id is null then raise exception 'Finns inte.'; end if;
  select slug into v_slug from forums where id = f.forum_id;
  v_label := case p_status when 'planerad' then 'planerad' when 'diskussion' then 'behöver mer diskussion' when 'klar' then 'klar' when 'stangd' then 'stängd' else 'förslag' end;
  update feedback set status = p_status where id = p_id;
  insert into editor_log (actor_id, action, target_id, summary)
  values (auth.uid(), 'feedback_status', p_id, 'satte ”' || left(f.title, 60) || '” som ' || v_label);
  if p_status is not null and f.author_id <> auth.uid() then
    insert into notifications (user_id, kind, actor_id, link, body) values (f.author_id, 'status', auth.uid(), '#/o/' || coalesce(v_slug, 'feedback') || '/' || p_id,
      'markerade din tråd ”' || left(f.title, 60) || '” som ' || v_label);
  end if;
end $$;

update public.forums set description = 'Nätet ägs inte av någon, utan är en allmänning. Det är ett gemensamt verktyg som vi kan forma på det sätt som passar oss bäst. Grundprinciperna som vi lutar oss emot kommer från forskning om vad som definierar teknologi som är i vår tjänst (convivial technology) från teknologi som behandlar människor som resurser att utvinna.'
where slug = 'feedback';
