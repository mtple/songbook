// Plain helpers for song records: tidying them up, merging lists, and reading and writing backup files.
// No browser-only code in here, so it can be tested with Node.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const text = (value, max) => (value == null ? '' : String(value).slice(0, max));
const date = (value) => {
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString();
};

// Chord fingerings: { "Am": [-1, 0, 2, 2, 1, 0], ... }. Anything that isn't a short list of fret numbers is dropped.
function cleanShapes(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const shapes = {};
  for (const [name, frets] of Object.entries(raw).slice(0, 300)) {
    const ok = Array.isArray(frets) && frets.length >= 3 && frets.length <= 8 && frets.every((f) => Number.isInteger(f) && f >= -1 && f <= 30);
    if (ok && name.length <= 40) shapes[name] = frets;
  }
  return Object.keys(shapes).length ? shapes : null;
}

// Whatever comes in (an imported page, a backup file, a database row) -> a well-formed song.
export function cleanSong(raw, now = new Date().toISOString()) {
  const link = text(raw.source_url, 1000).trim();
  return {
    id: UUID.test(raw.id) ? raw.id.toLowerCase() : crypto.randomUUID(),
    title: text(raw.title, 300).trim() || 'Untitled',
    artist: text(raw.artist, 300).trim(),
    content: text(raw.content, 300000),
    capo: Number.isInteger(raw.capo) && raw.capo > 0 && raw.capo < 25 ? raw.capo : null,
    key: text(raw.key, 20).trim() || null,
    tuning: text(raw.tuning, 100).trim() || null,
    source_url: /^https?:\/\//i.test(link) ? link : null,
    shapes: cleanShapes(raw.shapes),
    transpose: Number.isInteger(raw.transpose) ? ((raw.transpose % 12) + 12) % 12 : 0,
    favorite: raw.favorite === true,
    created_at: date(raw.created_at) || now,
    updated_at: date(raw.updated_at) || now,
  };
}

const sameWords = (a, b) => a.title === b.title && a.artist === b.artist && a.content === b.content;

// The songs in `incoming` that `existing` doesn't already have.
export function missingFrom(existing, incoming) {
  const have = [...existing];
  const added = [];
  for (const song of incoming) {
    const known = have.some((s) => s.id === song.id || (song.source_url && s.source_url === song.source_url) || sameWords(s, song));
    if (known) continue;
    have.push(song);
    added.push(song);
  }
  return added;
}

export const backupFile = (songs, now = new Date().toISOString()) => ({ app: 'songbook', version: 1, exported_at: now, songs });

// The text of a backup file -> a list of songs.
export function readBackup(fileText) {
  let data;
  try {
    data = JSON.parse(fileText);
  } catch {
    throw new Error('That file isn’t a Songbook backup.');
  }
  const list = Array.isArray(data) ? data : data?.songs;
  if (!Array.isArray(list)) throw new Error('That file isn’t a Songbook backup.');
  return list.filter((item) => item && typeof item === 'object' && typeof item.content === 'string').map((item) => cleanSong(item));
}
