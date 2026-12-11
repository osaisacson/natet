-- 063: Marknaden har också "Bortbytes" (byts mot något annat, inget pris).
alter table public.posts drop constraint if exists posts_stance_check;
alter table public.posts add constraint posts_stance_check check (stance is null or stance in ('behovs', 'finns', 'tips', 'saljes', 'kopes', 'skankes', 'bytes'));
select 'ok' as bortbytes;
