import test from 'node:test';
import assert from 'node:assert/strict';
import { markChords, stripMarks, transposeChord, renderSheet, songChords, shapeFor, diagram } from '../public/chords.js';

const text = (html) => html.replace(/<\/div>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

test('chords are found on chord lines and left alone in lyrics', () => {
  const marked = markChords('Am      G   F\nA little song for Em and Dm');
  assert.equal(marked, '[ch]Am[/ch]      [ch]G[/ch]   [ch]F[/ch]\nA little song for Em and Dm');
  assert.equal(stripMarks(marked), 'Am      G   F\nA little song for Em and Dm');
});

test('labelled chord lines count too', () => {
  assert.equal(markChords('Intro: C G'), 'Intro: [ch]C[/ch] [ch]G[/ch]');
});

test('transposing keeps the chord type and bass note', () => {
  assert.equal(transposeChord('Am7', 2), 'Bm7');
  assert.equal(transposeChord('C/G', 2), 'D/A');
  assert.equal(transposeChord('F#m', -1), 'Fm');
  assert.equal(transposeChord('Bb', 12), 'Bb');
  assert.equal(transposeChord('hello', 3), 'hello');
});

test('a transposed chord stays over the same syllable', () => {
  const lines = text(renderSheet('[ch]G[/ch]     [ch]C[/ch]\nHello there', 1)).split('\n');
  assert.equal(lines[0], 'Ab    C#');
  assert.equal(lines[1], 'Hello there');
});

test('long lines wrap between words, with chords kept above their words', () => {
  const sheet = '[ch]C[/ch]               [ch]G[/ch]                 [ch]Am[/ch]\nI read the news today oh boy about a lucky man';
  const rows = text(renderSheet(sheet, 0, 24)).split('\n').filter(Boolean);
  assert.ok(rows.length >= 4);
  for (const row of rows) assert.ok(row.length <= 24, `"${row}" is too long`);
  assert.equal(rows[1], 'I read the news today ');
  assert.ok(rows[0].startsWith('C'));
  assert.equal(rows.filter((_, i) => i % 2).join(''), 'I read the news today oh boy about a lucky man');
});

test('tab staves are never wrapped', () => {
  const stave = 'e|--------------------------0---2---3-----------|';
  assert.ok(renderSheet(stave, 0, 20).includes(stave));
});

test('chord diagrams: open shapes, barre shapes and stored shapes', () => {
  assert.deepEqual(songChords('[ch]Am[/ch] [ch]G[/ch] [ch]Am[/ch]'), ['Am', 'G']);
  assert.deepEqual(shapeFor('Am'), [-1, 0, 2, 2, 1, 0]);
  assert.deepEqual(shapeFor('F#m'), [2, 4, 4, 2, 2, 2]);
  assert.deepEqual(shapeFor('Zz', { Zz: [1, 2, 3, 4, 5, 6] }), [1, 2, 3, 4, 5, 6]);
  assert.equal(shapeFor('not a chord'), null);
  assert.match(diagram('Am', shapeFor('Am')), /^<figure class="dg">.*<\/figure>$/);
});
