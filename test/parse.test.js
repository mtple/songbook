import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePage, decodeEntities } from '../lib/parse.js';
import { isPrivateAddress } from '../lib/fetch-page.js';

const ugPage = (data) => {
  const store = JSON.stringify({ store: { page: { data } } }).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return `<html><body><div class="js-store" data-content="${store}"></div></body></html>`;
};

test('an Ultimate Guitar page becomes a song', () => {
  const html = ugPage({
    tab: { song_name: 'Test Song', artist_name: 'Some Band', tab_url: 'https://tabs.ultimate-guitar.com/tab/some-band/test-song-chords-1' },
    tab_view: {
      wiki_tab: { content: '[Verse]\r\n[tab][ch]Am[/ch]    [ch]G[/ch]\r\nWords & more words[/tab]\r\n' },
      meta: { capo: 2, tonality: 'Am', tuning: { name: 'Drop D', value: 'D A D G B E' } },
      applicature: { Am: [{ frets: [0, 1, 2, 2, 0, -1] }] },
    },
  });
  const song = parsePage(html, 'https://tabs.ultimate-guitar.com/tab/x');
  assert.equal(song.title, 'Test Song');
  assert.equal(song.artist, 'Some Band');
  assert.equal(song.content, '[Verse]\n[ch]Am[/ch]    [ch]G[/ch]\nWords & more words');
  assert.equal(song.capo, 2);
  assert.equal(song.key, 'Am');
  assert.equal(song.tuning, 'Drop D (D A D G B E)');
  assert.deepEqual(song.shapes, { Am: [-1, 0, 2, 2, 1, 0] });
  assert.equal(song.marked, true);
});

test('an Ultimate Guitar page with no text version explains itself', () => {
  assert.throws(() => parsePage(ugPage({ tab: { type: 'Pro' }, tab_view: {} }), 'https://tabs.ultimate-guitar.com/tab/x'), /no text version/);
});

test('an Ultimate Guitar page that is not a song says so', () => {
  assert.throws(() => parsePage(ugPage({ results: [] }), 'https://www.ultimate-guitar.com/search.php?value=x'), /isn't a song/);
});

test('other sites: the biggest <pre> block is the sheet', () => {
  const html = '<title>A Song &amp; Chords</title><pre>tiny</pre><pre>C       G\nThese are the words to the song<br>Am      F\nAnd some more of them</pre>';
  const song = parsePage(html, 'https://example.com/song');
  assert.equal(song.title, 'A Song & Chords');
  assert.equal(song.content, 'C       G\nThese are the words to the song\nAm      F\nAnd some more of them');
  assert.equal(song.marked, false);
  assert.throws(() => parsePage('<p>nothing here</p>', 'https://example.com/'), /Couldn't find a chord sheet/);
});

test('HTML entities are decoded', () => {
  assert.equal(decodeEntities('&lt;b&gt; &#39;x&#x27; &nbsp;&unknown;'), "<b> 'x'  &unknown;");
});

test('private network addresses are recognised', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1']) {
    assert.equal(isPrivateAddress(ip), true, ip);
  }
  for (const ip of ['8.8.8.8', '172.32.0.1', '104.18.2.3', '2606:4700::1111']) assert.equal(isPrivateAddress(ip), false, ip);
});
