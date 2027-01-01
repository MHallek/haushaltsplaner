import { createClient } from 'npm:@supabase/supabase-js@2.89.0';

const origin = 'https://mhallek.github.io';
const headers = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
};
const reply = (status: number, body: Record<string, unknown>) => Response.json(body, { status, headers });
const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
function runtimeKey(map: string, fallback: string): string {
  const keys = JSON.parse(Deno.env.get(map) ?? '{}') as Record<string, string>;
  return keys.default || Deno.env.get(fallback) || '';
}

Deno.serve(async (req) => {
  if (req.headers.get('Origin') !== origin) return reply(403, { message: 'Öffne den Link in der Familienkonto-App.' });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST' || !req.headers.get('Content-Type')?.startsWith('application/json'))
    return reply(405, { message: 'Ungültiger Aufruf.' });
  try {
    if (!req.body) return reply(400, { message: 'Ungültige Eingabe.' });
    const reader = req.body.getReader();
    const decoder = new TextDecoder();
    let raw = '', size = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if ((size += value.byteLength) > 2048) {
        await reader.cancel();
        return reply(413, { message: 'Eingabe zu lang.' });
      }
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
    let input;
    try { input = JSON.parse(raw); } catch { return reply(400, { message: 'Ungültige Eingabe.' }); }
    const token = typeof input?.token === 'string' ? input.token : '';
    const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
    if (!/^v2-[0-9a-f]{64}$/.test(token) || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || /[\u0000-\u001f\u007f-\u009f]/.test(email))
      return reply(400, { message: 'Prüfe den Einladungslink und deine E-Mail-Adresse.' });
    const url = Deno.env.get('SUPABASE_URL') ?? '';
    const secret = runtimeKey('SUPABASE_SECRET_KEYS', 'SUPABASE_SERVICE_ROLE_KEY');
    const publishable = runtimeKey('SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_ANON_KEY');
    if (!url || !secret || !publishable) return reply(503, { message: 'Der Einladungsversand ist noch nicht eingerichtet.' });
    const admin = createClient(url, secret, { auth, db: { schema: 'familienkonto' } });
    const { data, error } = await admin.rpc('fk_link_mail', { token_arg: token, email_arg: email });
    if (error) return reply(503, { message: 'Die Einladungsdatenbank ist noch nicht erreichbar.' });
    if (data === 'invalid') return reply(410, { message: 'Der Link ist abgelaufen oder wurde bereits verwendet.' });
    if (data === 'exhausted') return reply(429, { message: 'Für diesen Link wurden zu viele Codes angefordert. Bitte um einen neuen Link.' });
    if (data === 'wait') return reply(429, { message: 'Warte eine Minute, bevor du einen neuen Code anforderst.' });
    if (data !== 'email' && data !== 'invite') return reply(503, { message: 'Einladung nicht verfügbar.' });
    const result = data === 'invite'
      ? await admin.auth.admin.inviteUserByEmail(email)
      : await createClient(url, publishable, { auth }).auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (result.error?.status === 429) return reply(429, { message: 'Warte kurz und fordere den Code erneut an.' });
    if (result.error) {
      console.warn('Familienlink: Auth-Versand fehlgeschlagen', result.error.status, result.error.code);
      return reply(502, { message: 'Der Code konnte nicht gesendet werden. Prüfe die Adresse oder versuche es später erneut.' });
    }
    return reply(200, { ok: true });
  } catch {
    return reply(503, { message: 'Der Einladungsversand ist gerade nicht erreichbar.' });
  }
});
