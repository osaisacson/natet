-- 045: Byta kategori på en redan verifierad grupp (grupp ↔ aktör) syns som "ändrade … till …" i historiken.
create or replace function public.review_group(p_group uuid, p_as text) returns void
language plpgsql security definer set search_path = public as $$
declare g groups; v_sum text; v_label text;
begin
  perform need_editor();
  select * into g from groups where id = p_group;
  if g.id is null then raise exception 'Gruppen finns inte.'; end if;
  v_label := case when p_as = 'actor' then 'aktör' else 'grupp' end;
  if p_as = 'group' or p_as = 'actor' then
    if g.verified_at is not null and g.actor = (p_as = 'actor') then return; end if;
    update groups set verified_at = coalesce(g.verified_at, now()), verified_by = auth.uid(), actor = (p_as = 'actor'), verify_skipped_at = null where id = p_group;
    v_sum := case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'verifierade ' || g.name || ' som ' || v_label end;
    insert into notifications (user_id, kind, actor_id, group_id, link, body)
    select gm.user_id, 'verify', auth.uid(), p_group, '#/grupp/' || p_group,
      case when g.verified_at is not null then 'ändrade ' || g.name || ' till ' || v_label else 'verifierade ' || g.name || case when p_as = 'actor' then ' som aktör' else '' end end
    from group_members gm where gm.group_id = p_group and gm.role = 'admin';
  elsif p_as = 'none' then
    if g.verified_at is null then return; end if;
    update groups set verified_at = null, verified_by = null, actor = false, verify_skipped_at = now() where id = p_group;
    v_sum := 'tog bort verifieringen av ' || g.name;
  elsif p_as = 'skip' then
    update groups set verify_skipped_at = now() where id = p_group;
    v_sum := 'lät bli att verifiera ' || g.name || ' (just nu)';
  else raise exception 'Okänt val.'; end if;
  insert into editor_log (actor_id, action, target_id, summary) values (auth.uid(), 'group_review', p_group, v_sum);
end $$;

select 'ok' as klart;
