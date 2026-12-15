-- 066: Ett projekts omslagsbild kan vara vilken bild som helst i projektets inlägg.
-- Utan vald bild (eller om bilden raderas) är omslaget första bilden i projektets första inlägg, som förut.
alter table public.highlights add column if not exists cover_slide_id uuid references public.post_slides(id) on delete set null;
select 'ok' as omslagsbild;
