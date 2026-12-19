-- 080: En grupps admins kan neka en kopplingsförfrågan. Förfrågan tas bort, utan notis till den andra gruppen.
-- Det som står i den andra gruppens historik om att kopplingen togs bort tas också bort; i den egna står "nekade kopplingen".
create or replace function public.decline_group_friend(p_group uuid, p_from uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text;
begin
  if not public.is_admin(p_group) then raise exception 'Bara gruppens admins kan neka en koppling.'; end if;
  if exists (select 1 from group_friends where group_id = p_group and friend_id = p_from) then
    raise exception 'Ni är redan kopplade - ta bort kopplingen i stället.';
  end if;
  delete from group_friends where group_id = p_from and friend_id = p_group;
  if not found then return; end if;
  -- Ingen rad om det i den andra gruppens historik, och notiserna om förfrågan behövs inte längre.
  delete from group_admin_log where group_id = p_from and target_id = p_group and kind = 'unfriend' and created_at = now();
  delete from notifications where kind = 'friend' and group_id = p_from and link = '#/grupp/' || p_group || '/admin';
  select name into v_name from groups where id = p_from;
  insert into group_admin_log (group_id, actor_id, summary, kind, target_id) values (p_group, auth.uid(), 'nekade kopplingen från ' || coalesce(v_name, 'en grupp'), 'unfriend', p_from);
end $$;
grant execute on function public.decline_group_friend(uuid, uuid) to authenticated;
