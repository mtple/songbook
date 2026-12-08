// Where songs are kept: always on this device, and also in the person's own database if they connect one.

// ---- This device -------------------------------------------------------------
// Songs live in the browser's IndexedDB storage. If the browser refuses that (some private modes),
// the smaller localStorage is used instead.

let opening;
const openStore = () =>
  (opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('songbook', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('kv');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('blocked'));
  }));

async function inStore(mode, run) {
  const db = await openStore();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const request = run(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

let fallback = false; // true when IndexedDB can't be used

export async function readSongs() {
  let legacy = null; // songs saved by earlier versions of the app, or by the fallback
  try {
    legacy = JSON.parse(localStorage.getItem('songs'));
  } catch {}
  try {
    const stored = await inStore('readonly', (store) => store.get('songs'));
    if (Array.isArray(stored)) return stored;
    if (Array.isArray(legacy)) await writeSongs(legacy);
  } catch {
    fallback = true;
  }
  return Array.isArray(legacy) ? legacy : [];
}

export async function writeSongs(songs) {
  try {
    if (fallback) localStorage.setItem('songs', JSON.stringify(songs));
    else {
      await inStore('readwrite', (store) => store.put(songs, 'songs'));
      localStorage.removeItem('songs');
    }
  } catch {
    throw new Error('Couldn’t save to this device. Its storage may be full or switched off.');
  }
}

// Ask the browser not to clear this site's storage when the device runs low on space.
export const askToKeep = () => navigator.storage?.persist?.().catch(() => {});

// ---- The person's own database (Supabase) -------------------------------------
// A connection is { url, key, token }: the project's address, its publishable key, and the token
// the database hands out when the right password is entered. The database checks the token on
// every request, so nothing can be read or changed without it.

export function databaseAddress(input) {
  let value = String(input || '').trim();
  if (/^[a-z0-9]{15,30}$/.test(value)) value = `${value}.supabase.co`; // a bare project id
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error('That doesn’t look like a database address.');
  }
  if (!url.hostname.includes('.') && url.hostname !== 'localhost') throw new Error('That doesn’t look like a database address.');
  return url.origin;
}

async function call(conn, path, { method = 'GET', body, prefer } = {}) {
  const headers = { apikey: conn.key, 'content-type': 'application/json' };
  if (conn.key.startsWith('eyJ')) headers.authorization = `Bearer ${conn.key}`; // older-style keys
  if (conn.token) headers['x-app-key'] = conn.token;
  if (prefer) headers.prefer = prefer;
  let response;
  try {
    response = await fetch(`${conn.url}/rest/v1/${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw problem('unreachable', 'Can’t reach your database. Check the address and your connection.');
  }
  const raw = await response.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {}
  if (response.ok) return data;
  const code = data?.code;
  if (code === 'P0001') throw problem('refused', data.message); // a message written for people, from the setup script
  if (code === '42501') throw problem('locked', 'This device needs your Songbook password again. Open Settings to reconnect.');
  if (code === 'PGRST202' || code === 'PGRST205' || code === '42P01' || code === '42883') {
    throw problem('not-set-up', 'That database isn’t set up for Songbook yet. Run the setup script in it first.');
  }
  if (response.status === 401 || response.status === 403) throw problem('bad-key', 'That key wasn’t accepted by the database.');
  if (response.status === 540) throw problem('paused', 'Your database is paused. Restore it from your Supabase dashboard. Nothing is lost.');
  throw problem('error', `The database returned an error (${response.status}).`);
}

function problem(kind, message) {
  const error = new Error(message);
  error.kind = kind;
  return error;
}

// { configured: has a password been set?, authed: is this device's token accepted? }
export const databaseState = (conn) => call(conn, 'rpc/auth_state', { method: 'POST', body: {} });

// Sets the password (first time) or checks it, and returns the token for this device.
export async function databaseLogin(conn, password, firstTime) {
  const token = await call(conn, firstTime ? 'rpc/auth_setup' : 'rpc/auth_login', { method: 'POST', body: { password } });
  if (!token) throw problem('wrong-password', 'Wrong password.');
  return token;
}

export const listSongs = (conn) => call(conn, 'songs?select=*&order=created_at.desc');

export async function insertSongs(conn, songs) {
  const saved = [];
  for (let i = 0; i < songs.length; i += 50) {
    saved.push(...(await call(conn, 'songs', { method: 'POST', body: songs.slice(i, i + 50), prefer: 'return=representation' })));
  }
  return saved;
}

export async function updateSong(conn, id, changes) {
  const rows = await call(conn, `songs?id=eq.${id}`, { method: 'PATCH', body: changes, prefer: 'return=representation' });
  if (rows[0]) return rows[0];
  // No row came back: either this device's token is no longer accepted, or the song is gone.
  if (!(await databaseState(conn)).authed) throw problem('locked', 'This device needs your Songbook password again. Open Settings to reconnect.');
  throw problem('missing', 'That song is no longer in your database.');
}

export const deleteSong = (conn, id) => call(conn, `songs?id=eq.${id}`, { method: 'DELETE' });
