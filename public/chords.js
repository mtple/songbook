// Chord detection, transposing, sheet rendering and chord diagrams.

const PITCH = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const MAJOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const MINOR_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const CHORD =
  /^([A-G])([#b]?)((?:maj|min|m|M|dim|aug|sus|add|\+|°|ø)?\d*(?:(?:maj|min|m|M|dim|aug|sus|add|b|#|\+|-|no|\/(?=\d))\d*)*(?:\([^)]*\))?)(?:\/([A-G])([#b]?))?$/;
const FILLER = /^(x\d+|\d+x|[|\-–—/%*.:]+|n\.?c\.?|\(?(riff|hold|pause|stop|mute|muted|ring|let|twice)\)?)$/i;
const MARK = /\[ch\](.*?)\[\/ch\]/g;

export const isChord = (s) => CHORD.test(s);
export const stripMarks = (text) => text.replace(/\[\/?ch\]/g, '');
const escapeHtml = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const pitchOf = (letter, accidental) => (PITCH[letter] + (accidental === '#' ? 1 : accidental === 'b' ? 11 : 0)) % 12;
const isMinor = (quality) => /^m(?!aj)/.test(quality) || quality.startsWith('min');

export function transposeChord(name, steps) {
  const m = CHORD.exec(name);
  if (!m || steps % 12 === 0) return name;
  const shift = (letter, acc) => (pitchOf(letter, acc) + steps + 120) % 12;
  const root = (isMinor(m[3]) ? MINOR_NAMES : MAJOR_NAMES)[shift(m[1], m[2])];
  const bass = m[4] ? '/' + MINOR_NAMES[shift(m[4], m[5])] : '';
  return root + m[3] + bass;
}

// Plain "chords over lyrics" text -> same text with every chord wrapped in [ch]...[/ch].
export function markChords(plain) {
  return plain
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const hits = [];
      let chords = 0;
      let words = 0;
      let label = false;
      for (const m of line.matchAll(/\S+/g)) {
        const lead = /^[(|[]*/.exec(m[0])[0].length;
        const core = m[0].slice(lead).replace(/[)|\],;]+$/, '');
        if (isChord(core)) {
          chords++;
          hits.push([m.index + lead, core.length]);
        } else if (!FILLER.test(m[0])) {
          words++;
          if (m[0].endsWith(':')) label = true;
        }
      }
      if (!chords || chords < words || (chords === words && !label)) return line;
      let out = '';
      let at = 0;
      for (const [start, len] of hits) {
        out += line.slice(at, start) + '[ch]' + line.slice(start, start + len) + '[/ch]';
        at = start + len;
      }
      return out + line.slice(at);
    })
    .join('\n');
}

// One marked line -> its text after transposing, plus where the chords sit in it.
// Spacing is adjusted so every chord stays over the same syllable.
function layoutLine(line, steps) {
  const plain = stripMarks(line);
  if (/^\s*\[[^\]]+\]\s*$/.test(plain)) return { section: plain.trim().slice(1, -1), text: '', chords: [] };
  let text = '';
  let debt = 0; // how many columns the output has drifted from the original
  let at = 0;
  const chords = [];
  const add = (s) => {
    const spaces = /^ */.exec(s)[0].length;
    if (debt > 0 && spaces > 1) {
      const cut = Math.min(debt, spaces - 1);
      s = s.slice(cut);
      debt -= cut;
    } else if (debt < 0 && spaces > 0) {
      s = ' '.repeat(-debt) + s;
      debt = 0;
    }
    text += s;
  };
  for (const m of line.matchAll(MARK)) {
    if (m.index > at) add(line.slice(at, m.index));
    const name = transposeChord(m[1], steps);
    chords.push([text.length, text.length + name.length]);
    text += name;
    debt += name.length - m[1].length;
    at = m.index + m[0].length;
  }
  if (at < line.length) add(line.slice(at));
  return { text, chords };
}

// HTML for columns a..b of a laid-out line.
function slice({ text, chords }, a, b) {
  let html = '';
  let at = a;
  for (const [start, end] of chords) {
    if (end <= a || start >= b) continue;
    html += escapeHtml(text.slice(at, start)) + `<b class="ch">${escapeHtml(text.slice(start, end))}</b>`;
    at = end;
  }
  return html + escapeHtml(text.slice(at, b));
}

// Where to break a chord line (and the lyric line under it) so both fit in `cols` columns.
// Breaks fall between words and never through a chord, so chords stay over their words.
function breaks(upper, lower, cols) {
  const words = (lower || upper).text;
  const end = Math.max(upper.text.length, lower ? lower.text.length : 0);
  const inChord = (p) => upper.chords.some(([start, stop]) => start < p && p < stop);
  const betweenWords = (p) => p >= words.length || (words[p - 1] === ' ' && words[p] !== ' ');
  const points = [0];
  let from = 0;
  while (end - from > cols) {
    let p = from + cols;
    while (p > from + 8 && !(betweenWords(p) && !inChord(p))) p--;
    if (p <= from + 8) {
      p = from + cols;
      while (inChord(p) && p > from + 1) p--;
    }
    points.push(p);
    from = p;
  }
  points.push(end);
  return points;
}

// The whole sheet as HTML, wrapped to `cols` columns.
export function renderSheet(marked, steps = 0, cols = 1000) {
  const lines = marked.split('\n').map((line) => layoutLine(line, steps));
  const row = (html, wrap) => `<div class="${wrap ? 'l wrap' : 'l'}">${html || ' '}</div>`;
  let html = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.section) html += row(`<span class="sec">${escapeHtml(line.section)}</span>`);
    else if (!line.chords.length) html += row(escapeHtml(line.text), !/[-|]{3}/.test(line.text)); // tab staves never wrap
    else {
      const next = lines[i + 1];
      const lyric = next && !next.section && !next.chords.length && next.text.trim() && !/[-|]{3}/.test(next.text) ? next : null;
      const points = breaks(line, lyric, cols);
      for (let k = 0; k + 1 < points.length; k++) {
        const chordRow = slice(line, points[k], points[k + 1]);
        if (chordRow.trim() || !lyric) html += row(chordRow);
        if (lyric && points[k] < lyric.text.length) html += row(slice(lyric, points[k], points[k + 1]));
      }
      if (lyric) i++;
    }
  }
  return html;
}

export function songChords(marked, steps = 0) {
  const seen = new Set();
  for (const m of marked.matchAll(MARK)) seen.add(transposeChord(m[1], steps));
  return [...seen];
}

// ---- Chord diagrams -------------------------------------------------------

const fromString = (s) => [...s].map((c) => (c === 'x' ? -1 : Number(c)));
const OPEN = Object.fromEntries(
  ('C:x32010 D:xx0232 E:022100 F:133211 G:320003 A:x02220 Am:x02210 Dm:xx0231 Em:022000 C7:x32310 D7:xx0212 E7:020100 ' +
    'G7:320001 A7:x02020 B7:x21202 Am7:x02010 Dm7:xx0211 Em7:022030 Cmaj7:x32000 Dmaj7:xx0222 Fmaj7:xx3210 Gmaj7:320002 ' +
    'Amaj7:x02120 Emaj7:021100 Dsus4:xx0233 Dsus2:xx0230 Asus4:x02230 Asus2:x02200 Esus4:022200 Csus2:x30013 Csus4:x33011 ' +
    'Gsus4:330013 Cadd9:x32030 A7sus4:x02030 E7sus4:020200 D7sus4:xx0213 G6:320000 C6:x32210 A6:x02222 D6:xx0202 E6:022120 ' +
    'Am6:x02212 Em6:022020 Dm6:xx0201 D/F#:2x0232 G/B:x20003 C/G:332010 C/B:x22010 Am/G:302210 Fadd9:xx3213')
    .split(' ')
    .map((pair) => pair.split(':'))
    .map(([name, frets]) => [name, fromString(frets)])
);
const X = null;
// Movable barre shapes: offsets from the fret where the root sits on the 6th (E) or 5th (A) string.
const E_FORM = { '': [0, 2, 2, 1, 0, 0], m: [0, 2, 2, 0, 0, 0], 7: [0, 2, 0, 1, 0, 0], m7: [0, 2, 0, 0, 0, 0], maj7: [0, 2, 1, 1, 0, 0], sus4: [0, 2, 2, 2, 0, 0], 5: [0, 2, 2, X, X, X], 6: [0, 2, 2, 1, 2, 0], '7sus4': [0, 2, 0, 2, 0, 0] };
const A_FORM = { '': [X, 0, 2, 2, 2, 0], m: [X, 0, 2, 2, 1, 0], 7: [X, 0, 2, 0, 2, 0], m7: [X, 0, 2, 0, 1, 0], maj7: [X, 0, 2, 1, 2, 0], sus4: [X, 0, 2, 2, 3, 0], sus2: [X, 0, 2, 2, 0, 0], '7sus4': [X, 0, 2, 0, 3, 0], 5: [X, 0, 2, 2, X, X], dim: [X, 0, 1, 2, 1, X], dim7: [X, 0, 1, 2, 1, 2], m7b5: [X, 0, 1, 0, 1, X], aug: [X, 0, 3, 2, 2, 1], add9: [X, 0, 2, 4, 2, 0], 9: [X, 0, 2, 4, 2, 3] };
const QUALITY = { min: 'm', M: '', maj: '', sus: 'sus4', '°': 'dim', '+': 'aug', ø: 'm7b5', M7: 'maj7', min7: 'm7', '7sus': '7sus4', '-': 'm' };

export function shapeFor(name, stored) {
  if (stored?.[name]) return stored[name];
  if (OPEN[name]) return OPEN[name];
  const m = CHORD.exec(name);
  if (!m) return null;
  const quality = QUALITY[m[3]] ?? m[3];
  const pitch = pitchOf(m[1], m[2]);
  const options = [
    [E_FORM[quality], (pitch + 8) % 12],
    [A_FORM[quality], (pitch + 3) % 12],
  ].filter(([form]) => form);
  if (!options.length) return m[4] ? shapeFor(name.slice(0, name.lastIndexOf('/')), stored) : null;
  const [form, fret] = options.sort((a, b) => a[1] - b[1])[0];
  return form.map((offset) => (offset === X ? -1 : offset + fret));
}

// frets: one number per string, lowest string first; -1 = not played, 0 = open.
export function diagram(name, frets) {
  const strings = frets.length;
  const fretted = frets.filter((f) => f > 0);
  const top = Math.max(0, ...fretted);
  const base = top <= 4 ? 1 : Math.min(...fretted);
  const rows = Math.max(4, top - base + 1);
  const gap = 40 / (strings - 1);
  const x = (i) => 7 + i * gap;
  const y = (row) => 14 + row * 11;
  let svg = '';
  for (let i = 0; i < strings; i++) svg += `<line x1="${x(i)}" y1="${y(0)}" x2="${x(i)}" y2="${y(rows)}"/>`;
  for (let r = 0; r <= rows; r++) svg += `<line x1="${x(0)}" y1="${y(r)}" x2="${x(strings - 1)}" y2="${y(r)}"${r === 0 && base === 1 ? ' class="nut"' : ''}/>`;
  frets.forEach((f, i) => {
    if (f < 0) svg += `<text x="${x(i)}" y="9" class="mk">×</text>`;
    else if (f === 0) svg += `<circle cx="${x(i)}" cy="6.5" r="2.3" class="open"/>`;
    else svg += `<circle cx="${x(i)}" cy="${y(f - base) + 5.5}" r="3.6" class="dot"/>`;
  });
  if (base > 1) svg += `<text x="52.5" y="${y(0) + 8}" class="fr">${base}fr</text>`;
  return `<figure class="dg"><figcaption>${escapeHtml(name)}</figcaption><svg viewBox="0 0 66 ${y(rows) + 4}" role="img" aria-label="${escapeHtml(name)} fingering: ${frets.map((f) => (f < 0 ? 'x' : f)).join(' ')}">${svg}</svg></figure>`;
}
