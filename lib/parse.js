const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

export const decodeEntities = (s) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
  });

const tidy = (text) =>
  text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .replace(/^\n+|\n+$/g, '');

// Ultimate Guitar ships the whole tab as JSON inside a data attribute.
export function parseUltimateGuitar(html, url) {
  const m = /class="js-store"\s+data-content="([^"]*)"/.exec(html);
  if (!m) throw new Error('Could not find the song on that Ultimate Guitar page.');
  let data;
  try {
    data = JSON.parse(decodeEntities(m[1])).store.page.data;
  } catch {
    throw new Error('Could not read that Ultimate Guitar page.');
  }
  if (!data.tab) throw new Error("That Ultimate Guitar page isn't a song. Open the song's chords page and use that link.");
  const tab = data.tab;
  const view = data.tab_view || {};
  const raw = view.wiki_tab?.content;
  if (!raw) {
    throw new Error(
      `That page is a${tab.type ? ` "${tab.type}"` : 'n interactive'} tab with no text version. Pick a "Chords" or "Tab" version of the song instead.`
    );
  }
  const meta = view.meta || {};
  const shapes = {};
  for (const [name, variants] of Object.entries(view.applicature || {})) {
    const frets = variants?.[0]?.frets;
    if (Array.isArray(frets) && frets.length <= 8) shapes[name] = [...frets].reverse();
  }
  const tuning = meta.tuning?.value && meta.tuning.name !== 'Standard' ? `${meta.tuning.name} (${meta.tuning.value})` : null;
  return {
    title: tab.song_name || 'Untitled',
    artist: tab.artist_name || '',
    content: tidy(raw.replace(/\[\/?tab\]/g, '')),
    capo: Number.isInteger(meta.capo) && meta.capo > 0 ? meta.capo : null,
    key: meta.tonality || tab.tonality_name || null,
    tuning,
    source_url: tab.tab_url || url,
    shapes: Object.keys(shapes).length ? shapes : null,
    marked: true,
  };
}

// Any other site: take the biggest <pre> block, which is where chord sites put the sheet.
export function parseGeneric(html, url) {
  let best = '';
  for (const m of html.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi)) {
    if (m[1].length > best.length) best = m[1];
  }
  const text = tidy(decodeEntities(best.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')));
  if (text.length < 40) throw new Error("Couldn't find a chord sheet on that page. You can paste the text in instead.");
  const titleTag = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = decodeEntities(titleTag?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  return { title: title || 'Untitled', artist: '', content: text, capo: null, key: null, tuning: null, source_url: url, shapes: null, marked: false };
}

export const parsePage = (html, url) =>
  /(^|\.)ultimate-guitar\.com$/.test(new URL(url).hostname) ? parseUltimateGuitar(html, url) : parseGeneric(html, url);
