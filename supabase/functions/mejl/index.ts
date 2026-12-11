// Skickar mejlen i email_outbox via Resend, från Nätet <hello@natet.org>.
// Anropas av databasen när nya mejl läggs i kön (och en gång i timmen för att försöka igen).
// Driftsätt med "Verify JWT" avstängt; skyddas av push_secret i app_settings, som push-funktionen.
// Kräver en hemlighet under Edge Functions → Secrets:
//   RESEND_API_KEY = API-nyckeln från resend.com (domänen natet.org måste vara verifierad där)
import { createClient } from 'npm:@supabase/supabase-js@2';

const FROM = 'Nätet <hello@natet.org>';
const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

Deno.serve(async (req) => {
  const { data: rows } = await sb.from('app_settings').select('key, value').eq('key', 'push_secret');
  const secret = rows?.[0]?.value;
  if (!secret || req.headers.get('x-push-secret') !== secret) return new Response('Nej', { status: 401 });

  const key = Deno.env.get('RESEND_API_KEY');
  if (!key) return new Response('Resend är inte inställt (RESEND_API_KEY)', { status: 500 });

  // Hämtar och "låser" upp till 40 mejl åt gången, så att två anrop aldrig skickar samma mejl.
  const { data: batch, error } = await sb.rpc('claim_outbox', { p_limit: 40 });
  if (error) return new Response(error.message, { status: 500 });

  let sent = 0, failed = 0;
  for (const m of batch || []) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, reply_to: 'hello@natet.org', to: [m.to_email], subject: m.subject, text: m.body }),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
      await sb.from('email_outbox').update({ sent_at: new Date().toISOString(), error: null }).eq('id', m.id);
      sent++;
    } catch (e) {
      await sb.from('email_outbox').update({ error: String((e as Error)?.message || e).slice(0, 500), claimed_at: null }).eq('id', m.id);
      failed++;
    }
  }
  return new Response(JSON.stringify({ sent, failed }), { headers: { 'Content-Type': 'application/json' } });
});
