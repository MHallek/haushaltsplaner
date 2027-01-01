import { createClient } from 'npm:@supabase/supabase-js@2.89.0';

const origin = 'https://mhallek.github.io';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type, x-retry-count, traceparent, tracestate, baggage',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
};
const reply = (status: number, payload: Record<string, unknown>) => Response.json(payload, { status, headers });
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const schema = 'familienkonto' as const;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const encode = new TextEncoder();
function key(map: string, legacy: string): string {
  return JSON.parse(Deno.env.get(map) ?? '{}').default || Deno.env.get(legacy) || '';
}
function newCode(): string {
  const number = new Uint32Array(1);
  do { crypto.getRandomValues(number); } while (number[0] >= 4_200_000_000);
  return String(number[0] % 100_000_000).padStart(8, '0');
}
async function codeHash(pepper: string, user: string, request: string, code: string) {
  const hmac = await crypto.subtle.importKey('raw', encode.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = await crypto.subtle.sign('HMAC', hmac, encode.encode(`${user}:${request}:${code}`));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async req => {
  const requestOrigin = req.headers.get('origin');
  if (requestOrigin && requestOrigin !== origin) return reply(403, { message: 'Nicht erlaubte Herkunft.' });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { message: 'Nur POST erlaubt.' });
  const token = /^Bearer ([A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) return reply(401, { message: 'Melde dich erneut an.' });
  try {
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const publicKey = key('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
    const adminKey = key('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
    const brevo = Deno.env.get('BREVO_API_KEY') ?? '';
    const sender = Deno.env.get('FK_SENDER_EMAIL') ?? '';
    const pepper = Deno.env.get('FK_EMAIL_PEPPER') ?? '';
    if (!url || !publicKey || !adminKey || !brevo || !sender || pepper.length < 32)
      return reply(503, { message: 'Der E-Mail-Wechsel ist noch nicht eingerichtet.' });
    const verification = createClient(url, publicKey, { auth });
    const { data: { user }, error } = await verification.auth.getUser(token);
    if (error || !user?.email || !user.email_confirmed_at || user.is_anonymous)
      return reply(401, { message: 'Melde dich erneut mit deinem Familienkonto an.' });
    const actor = user.id;
    const oldEmail = user.email.toLowerCase();
    const caller = createClient(url, publicKey, { auth, db: { schema }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const member = await caller.from('fk_members').select('id').eq('id', actor).eq('active', true).maybeSingle();
    if (member.error || !member.data) return reply(403, { message: 'Kein aktiver Familienzugang.' });
    const raw = await req.text();
    if (raw.length > 4096) return reply(400, { message: 'Ungültige Anfrage.' });
    const input = (() => { try { return JSON.parse(raw); } catch { return null; } })();
    const admin = createClient(url, adminKey, { auth, db: { schema } });

    if (input?.action === 'start') {
      const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
      const password = typeof input.password === 'string' ? input.password : '';
      if (!/^[^\s@]+@[^\s@]+[.][^\s@]+$/.test(email) || email.length > 254 || !password || password.length > 1024 || email === oldEmail)
        return reply(400, { message: 'Gib eine andere E-Mail-Adresse und dein Passwort ein.' });
      const limit = await admin.rpc('fk_email_attempt', { actor_arg: actor });
      if (limit.error) return reply(503, { message: 'Das SQL für den E-Mail-Wechsel fehlt oder ist nicht erreichbar.' });
      if (!limit.data) return reply(429, { message: 'Zu viele Versuche. Warte bis zu 15 Minuten.' });
      const checked = await verification.auth.signInWithPassword({ email: oldEmail, password });
      if (checked.data.session) await verification.auth.signOut({ scope: 'local' }).catch(() => {});
      if (checked.error || checked.data.user?.id !== actor || !checked.data.session)
        return checked.error?.status === 429
          ? reply(429, { message: 'Zu viele Versuche. Warte etwas und versuche es erneut.' })
          : reply(400, { message: 'Passwort stimmt nicht. Falls du noch keins kennst, lege es in den Kontoeinstellungen fest.' });
      const request = crypto.randomUUID(), code = newCode();
      const issued = await admin.rpc('fk_email_issue', {
        actor_arg: actor, request_arg: request, old_arg: oldEmail, new_arg: email,
        hash_arg: await codeHash(pepper, actor, request, code),
      });
      if (issued.error || !issued.data) return reply(409, { message: 'Der Wechsel konnte nicht begonnen werden. Melde dich ggf. neu an.' });
      const sent = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
        headers: { 'api-key': brevo, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ sender: { name: 'Familienkonto', email: sender }, to: [{ email }],
          subject: 'Bestätige deine neue E-Mail-Adresse',
          textContent: `Dein Code für den E-Mail-Wechsel: ${code}\n\nDer Code ist 10 Minuten gültig. Gib ihn nur in Familienkonto ein. Wenn du nichts angefordert hast, ignoriere die Nachricht.`,
        }),
      });
      if (!sent.ok) return reply(502, { message: 'Brevo hat die Mail nicht angenommen. Prüfe API-Schlüssel und Absender.' });
      return reply(200, { request });
    }

    if (input?.action === 'confirm') {
      const request = typeof input.request === 'string' ? input.request : '';
      const code = typeof input.code === 'string' ? input.code.trim() : '';
      if (!uuid.test(request) || !/^[0-9]{8}$/.test(code)) return reply(400, { message: 'Gib den achtstelligen Code ein.' });
      const verified = await admin.rpc('fk_email_consume', { actor_arg: actor, request_arg: request,
        hash_arg: await codeHash(pepper, actor, request, code) });
      if (verified.error) return reply(503, { message: 'Der Antrag konnte nicht geprüft werden.' });
      if (typeof verified.data !== 'string') return reply(400, { message: 'Der Code ist falsch, verbraucht oder abgelaufen. Fordere bei Bedarf einen neuen an.' });
      const updated = await admin.auth.admin.updateUserById(actor, { email: verified.data, email_confirm: true });
      if (updated.error || updated.data.user?.email !== verified.data)
        return reply(409, { message: 'Die Adresse konnte nicht gespeichert werden. Prüfe, ob sie bereits genutzt wird, und starte den Wechsel ggf. neu.' });
      return reply(200, { email: verified.data });
    }
    return reply(400, { message: 'Unbekannte Aktion.' });
  } catch {
    return reply(502, { message: 'Der E-Mail-Wechsel ist gerade nicht erreichbar.' });
  }
});
