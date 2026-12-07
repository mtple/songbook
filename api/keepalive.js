// Optional, for people who host their own copy of Songbook and connect their own database.
// Free Supabase databases are paused after a week without use. Set SUPABASE_URL (the database address)
// and SUPABASE_KEY (its publishable key) on your Vercel project and this runs once a day (see vercel.json)
// to keep yours awake. Without those settings it does nothing.
export async function GET() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, '');
  const key = process.env.SUPABASE_KEY;
  if (!url || !key) return Response.json({ ok: true, skipped: 'No database configured.' });
  const headers = { apikey: key, 'content-type': 'application/json' };
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`; // older-style keys
  try {
    const response = await fetch(`${url}/rest/v1/rpc/auth_state`, { method: 'POST', headers, body: '{}', signal: AbortSignal.timeout(10000) });
    return Response.json({ ok: response.ok }, { status: response.ok ? 200 : 502 });
  } catch {
    return Response.json({ ok: false }, { status: 502 });
  }
}
