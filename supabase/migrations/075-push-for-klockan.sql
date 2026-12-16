-- 075: Allt som hamnar på klockan i appen (gillat, taggad, svar, godkänd …) skickar också en push, så att
-- telefonen får veta det och siffran på appikonen stämmer när appen är stängd. Förut skickades bara
-- meddelanden, samtal och ansökningar. Push-funktionen (typen notifications) måste vara driftsatt först.
drop trigger if exists push_on_notification on public.notifications;
create trigger push_on_notification after insert on public.notifications for each row execute function public.notify_push();
select count(*) as triggers from pg_trigger where tgname = 'push_on_notification';
