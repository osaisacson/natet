-- 057: Taggar i beskrivningen av grupper, aktörer och personer (#kultur #boende #ekonomi …).
-- Taggarna plockas ur texten automatiskt och används i sök.
alter table public.groups add column if not exists tags text[] not null default '{}';
alter table public.profiles add column if not exists tags text[] not null default '{}';

create or replace function public.text_tags(t text) returns text[]
language sql immutable as $$
  select coalesce(array_agg(distinct lower(regexp_replace(m[1], '-+$', ''))), '{}')
  from regexp_matches(regexp_replace(coalesce(t, ''), '@\[[^\]\n]*\]\([^)]*\)|https?://\S+', ' ', 'g'),
    '(?:^|[^[:alnum:]_&/#\\])#([[:alnum:]_][[:alnum:]_-]{0,39})', 'g') as m;
$$;

create or replace function public.fill_text_tags() returns trigger
language plpgsql as $$
begin
  if tg_table_name = 'groups' then new.tags := public.text_tags(new.description);
  else new.tags := public.text_tags(new.bio); end if;
  return new;
end $$;
drop trigger if exists groups_tags on public.groups;
create trigger groups_tags before insert or update of description on public.groups for each row execute function public.fill_text_tags();
drop trigger if exists profiles_tags on public.profiles;
create trigger profiles_tags before insert or update of bio on public.profiles for each row execute function public.fill_text_tags();

update public.groups set tags = public.text_tags(description) where description ~ '#';
update public.profiles set tags = public.text_tags(bio) where bio ~ '#';

select public.text_tags('Vi jobbar med #kultur, #Boende och #ekonomi! https://x.se/#nej') as test;
