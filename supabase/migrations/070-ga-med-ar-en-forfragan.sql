-- "Gå med" är en förfrågan: man står i kön tills en admin godkänt (verifierat) en.
-- Innan dess har man inga rättigheter i gruppen - kan inte lägga upp i gruppens namn, ändra projekt,
-- starta samtal i gruppen eller komma in i gruppens samtal. Admins räknas alltid som medlemmar.
-- (Privata inlägg krävde redan godkänd medlem - se sees_post.)
create or replace function public.is_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid() and (verified or role = 'admin'));
$$;
