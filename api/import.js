// POST /api/import { url } -> the song found on that page.
// Browsers can't read other sites' pages directly, so this small function fetches the page for them.
// It stores nothing and only ever returns a parsed chord sheet, never the raw page.
import { fetchPage } from '../lib/fetch-page.js';
import { parsePage } from '../lib/parse.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

export async function POST(request) {
  try {
    const { url } = await request.json();
    const page = await fetchPage(String(url || '').trim());
    return json(parsePage(page.html, page.url));
  } catch (e) {
    const timedOut = e.name === 'TimeoutError' || e.name === 'AbortError';
    return json({ error: timedOut ? 'The page took too long to load.' : e.message || 'Could not import that link.' }, 422);
  }
}
