import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSong, missingFrom, backupFile, readBackup } from '../public/library.js';

test('a new song gets an id, dates and tidy fields', () => {
  const song = cleanSong({ title: '  Let It Be ', artist: 'The Beatles', content: 'C G', capo: 3, extra: 'dropped' });
  assert.match(song.id, /^[0-9a-f-]{36}$/);
  assert.equal(song.title, 'Let It Be');
  assert.equal(song.capo, 3);
  assert.equal(song.transpose, 0);
  assert.equal(song.created_at, song.updated_at);
  assert.equal('extra' in song, false);
});

test('unsafe or malformed values are dropped', () => {
  const song = cleanSong({ title: '', content: 'x', capo: 99, source_url: 'javascript:alert(1)', transpose: -1, shapes: { Am: [-1, 0, 2, 2, 1, 0], Bad: ['<img>', 1, 2] } });
  assert.equal(song.title, 'Untitled');
  assert.equal(song.capo, null);
  assert.equal(song.source_url, null);
  assert.equal(song.transpose, 11);
  assert.deepEqual(song.shapes, { Am: [-1, 0, 2, 2, 1, 0] });
});

test('cleaning a clean song changes nothing', () => {
  const song = cleanSong({ title: 'A', content: 'B', source_url: 'https://example.com/a', created_at: '2026-01-02T03:04:05+00:00' });
  assert.deepEqual(cleanSong(song), song);
  assert.equal(song.created_at, '2026-01-02T03:04:05.000Z');
});

test('merging skips songs that are already there', () => {
  const a = cleanSong({ title: 'A', content: 'one', source_url: 'https://example.com/a' });
  const b = cleanSong({ title: 'B', content: 'two' });
  const sameLink = cleanSong({ title: 'A again', content: 'different', source_url: 'https://example.com/a' });
  const sameWords = cleanSong({ title: 'B', content: 'two' });
  const fresh = cleanSong({ title: 'C', content: 'three' });
  assert.deepEqual(missingFrom([a, b], [a, sameLink, sameWords, fresh, fresh]), [fresh]);
});

test('a backup file round-trips', () => {
  const songs = [cleanSong({ title: 'A', content: 'one' }), cleanSong({ title: 'B', content: 'two' })];
  assert.deepEqual(readBackup(JSON.stringify(backupFile(songs))), songs);
  assert.deepEqual(readBackup(JSON.stringify(songs)), songs); // a bare list works too
});

test('files that are not backups are refused', () => {
  assert.throws(() => readBackup('not json'), /isn’t a Songbook backup/);
  assert.throws(() => readBackup('{"hello":1}'), /isn’t a Songbook backup/);
  assert.deepEqual(readBackup('{"songs":[null, 5, {"title":"no content"}]}'), []);
});
