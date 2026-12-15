-- 067: Den som startade ett samtal (och Redaktionen) kan byta dess namn (n/namn). Fasta samtal som n/feedback behåller sitt.
create or replace function public.guard_forum() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if old.pinned then new.slug := old.slug; end if;
  new.created_by := old.created_by;
  if not public.is_editor() then new.pinned := old.pinned; end if;
  return new;
end $$;
select 'ok' as byt_namn_pa_samtal;
