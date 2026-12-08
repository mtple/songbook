import { markChords, stripMarks, renderSheet, songChords, shapeFor, diagram, transposeChord } from './chords.js';
import { cleanSong, missingFrom, backupFile, readBackup } from './library.js';
import * as storage from './storage.js';

const REPO = 'https://github.com/mtple/songbook';

const app = document.getElementById('app');
const $ = (selector, root = document) => root.querySelector(selector);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const load = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {}
};

let songs = []; // every song, newest first; read from this device at start-up
const prefs = { size: 14, speed: 4, diagrams: true, sort: 'recent', theme: 'auto', ...load('prefs', {}) };
let conn = load('database', null); // { url, key, token } once the person has connected their own database
let cloud = 'ok'; // how that database is doing: 'ok', 'offline' or 'locked' (password needed again)
const backup = { at: null, changes: 0, ...load('backup', {}) }; // changes = edits since the last backup file
let view = '';
let query = '';
let current = null; // the song on screen
let redraw = () => {};

// ---- Changing the library ----------------------------------------------------
// Every change is saved on this device, and in the person's database too if one is connected.

const persist = () => storage.writeSongs(songs);

function noteChange(count = 1) {
  if (conn) return;
  backup.changes += count;
  save('backup', backup);
}

async function createSongs(list) {
  if (!list.length) return [];
  let fresh = list.map((fields) => cleanSong(fields));
  if (conn) fresh = (await storage.insertSongs(conn, fresh)).map((row) => cleanSong(row));
  const ids = new Set(fresh.map((song) => song.id));
  songs = [...fresh, ...songs.filter((song) => !ids.has(song.id))];
  await persist();
  noteChange(fresh.length);
  storage.askToKeep();
  return fresh;
}

async function changeSong(song, changes) {
  let next = cleanSong({ ...song, ...changes, updated_at: new Date().toISOString() });
  if (conn) {
    const sent = Object.fromEntries([...Object.keys(changes), 'updated_at'].map((field) => [field, next[field]]));
    next = cleanSong(await storage.updateSong(conn, song.id, sent));
  }
  songs = songs.map((s) => (s.id === song.id ? next : s));
  await persist();
  noteChange();
  return next;
}

async function removeSong(song) {
  if (conn) await storage.deleteSong(conn, song.id);
  songs = songs.filter((s) => s.id !== song.id);
  await persist();
  noteChange();
}

async function importPage(url) {
  let response;
  try {
    response = await fetch('/api/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }) });
  } catch {
    throw new Error('Can’t reach the internet right now.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Something went wrong (${response.status}).`);
  return data;
}

// ---- Routing ---------------------------------------------------------------

function route() {
  stopScroll();
  releaseWake();
  current = null;
  if (takeConnectLink()) return;
  const [, page, id] = location.hash.split('/');
  const song = songs.find((s) => s.id === id);
  view = page === 's' && song ? 'song' : (page === 'e' && song) || page === 'new' ? 'edit' : page === 'settings' ? 'settings' : 'library';
  if (view === 'song') showSong(song);
  else if (view === 'edit') showEditor(page === 'new' ? null : song);
  else if (view === 'settings') showSettings();
  else showLibrary();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// A link made on another device (Settings, "Copy link for another device") carries the database's
// address and key: /#connect?url=...&key=... It never carries the password.
let offered = null;
function takeConnectLink() {
  if (!location.hash.startsWith('#connect?')) return false;
  const params = new URLSearchParams(location.hash.slice(9));
  offered = { url: params.get('url') || '', key: params.get('key') || '' };
  history.replaceState(null, '', '/#/settings');
  route();
  return true;
}

// ---- Library ---------------------------------------------------------------

function showLibrary() {
  app.innerHTML = `
    <header class="bar"><h1>Songbook</h1><button class="ghost" id="sort"></button><a class="ghost icon gear" href="#/settings" aria-label="Settings" title="Settings">⚙︎</a></header>
    ${conn && cloud === 'offline' ? '<p class="note">Can’t reach your database right now. Showing the copy saved on this device.</p>' : ''}
    ${conn && cloud === 'locked' ? '<p class="note">This device needs your Songbook password again. <a href="#/settings">Reconnect</a></p>' : ''}
    ${!conn && songs.length && backup.changes >= 5 ? '<p class="note" id="backupHint">Your songs are saved only on this device. <button class="ghost" id="backupNow">Save a backup file</button> <button class="ghost" id="backupLater">Later</button></p>' : ''}
    ${iosHint() ? '<p class="note" id="iosHint">On an iPhone, add Songbook to your Home Screen before adding songs: tap the Share button in Safari, then “Add to Home Screen”. The Home Screen app keeps its own library, and Safari can clear songs saved in the browser if you don’t visit for a while. <button class="ghost" id="iosHintOk">Got it</button></p>' : ''}
    <p class="note" id="installHint" hidden>Put Songbook on your Home Screen. It opens like any other app and works offline. <span class="acts"><button class="btn primary" id="installNow">Install</button><button class="btn" id="installLater">Not now</button></span></p>
    <input type="search" id="q" placeholder="Search songs and artists" aria-label="Search songs and artists" value="${esc(query)}">
    <ul class="list" id="list"></ul>
    <p class="foot">Songbook is free and open source. <a href="${REPO}" target="_blank" rel="noopener">See the code on GitHub</a></p>
    <button class="fab" id="addBtn">＋ Add song</button>`;
  const draw = () => {
    $('#sort').textContent = prefs.sort === 'recent' ? 'Newest first' : 'A to Z';
    const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const needle = fold(query.trim());
    const shown = songs
      .filter((s) => !needle || fold(`${s.title} ${s.artist}`).includes(needle))
      .sort((a, b) => (prefs.sort === 'recent' ? b.created_at.localeCompare(a.created_at) : a.title.localeCompare(b.title)));
    $('#list').innerHTML = shown.length
      ? shown.map((s) => `<li><a href="#/s/${s.id}"><b>${esc(s.title)}</b><span>${esc(s.artist)}</span></a></li>`).join('')
      : `<li class="empty">${songs.length ? 'No songs match that search.' : 'No songs yet. Tap “Add song” and paste a link to a chords page. Songs are saved on this device, so there’s no account to set up.'}</li>`;
  };
  draw();
  $('#q').oninput = (e) => {
    query = e.target.value;
    draw();
  };
  $('#sort').onclick = () => {
    prefs.sort = prefs.sort === 'recent' ? 'title' : 'recent';
    save('prefs', prefs);
    draw();
  };
  $('#addBtn').onclick = () => openAdd();
  offerInstall();
  $('#installNow').onclick = async () => {
    installEvent.prompt();
    await installEvent.userChoice;
    installEvent = null;
    offerInstall();
  };
  $('#installLater').onclick = () => {
    save('installHintSeen', true);
    offerInstall();
  };
  if ($('#iosHintOk')) {
    $('#iosHintOk').onclick = () => {
      save('iosHintSeen', true);
      $('#iosHint').remove();
    };
  }
  if ($('#backupHint')) {
    $('#backupNow').onclick = async () => {
      if (await exportBackup()) $('#backupHint').remove();
    };
    $('#backupLater').onclick = () => {
      backup.changes = 0;
      save('backup', backup);
      $('#backupHint').remove();
    };
  }
}

// Installing as an app is for phones and tablets only. Browsers that support it hand us an install prompt,
// which we offer on the home screen; iPhones need a manual step. Computers aren't offered an install at all:
// taking the app's manifest off the page stops the browser from suggesting one in its address bar.
const handheld = matchMedia('(pointer: coarse)').matches;
if (!handheld) document.querySelector('link[rel="manifest"]')?.remove();
let installEvent = null;
const offerInstall = () => {
  if ($('#installHint')) $('#installHint').hidden = !(handheld && installEvent && !load('installHintSeen', false));
};
window.addEventListener('appinstalled', () => {
  installEvent = null;
  offerInstall();
});
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  offerInstall();
});
const iosHint = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !navigator.standalone && !load('iosHintSeen', false);

// ---- Add by link -----------------------------------------------------------

const addDialog = $('#add');
const firstLink = (text) => {
  const m = /https?:\/\/\S+/i.exec(text) || /\b[\w-]+(\.[\w-]+)+\/\S*/.exec(text);
  return m ? (m[0].startsWith('http') ? m[0] : `https://${m[0]}`) : null;
};

function openAdd(link = '') {
  $('#link').value = link;
  setStatus('#addStatus', '');
  $('#addGo').disabled = false;
  if (!addDialog.open) addDialog.showModal();
  if (link) addSong();
}

function setStatus(selector, message, bad = false) {
  const el = $(selector);
  el.textContent = message;
  el.classList.toggle('bad', bad);
}

async function addSong() {
  const url = firstLink($('#link').value);
  if (!url) return setStatus('#addStatus', 'Paste a link to a chords page first.', true);
  $('#addGo').disabled = true;
  setStatus('#addStatus', 'Fetching the song…');
  try {
    const { marked, ...song } = await importPage(url);
    if (!marked) song.content = markChords(song.content);
    const existing = songs.find((s) => s.source_url && s.source_url === song.source_url);
    const saved = existing || (await createSongs([song]))[0];
    addDialog.close();
    location.hash = `#/s/${saved.id}`;
  } catch (e) {
    setStatus('#addStatus', e.message, true);
  }
  $('#addGo').disabled = false;
}

$('#addForm').onsubmit = (e) => {
  e.preventDefault();
  addSong();
};
$('#addCancel').onclick = () => addDialog.close();
$('#addPaste').onclick = () => addDialog.close();

// ---- Song view -------------------------------------------------------------

let charRatio = 0; // width of one monospace character as a fraction of the font size
function measure(sheet) {
  if (charRatio) return charRatio;
  const probe = document.createElement('span');
  probe.style.cssText = 'position:absolute;visibility:hidden;font-size:100px';
  probe.textContent = '0'.repeat(20);
  sheet.append(probe);
  charRatio = probe.getBoundingClientRect().width / 2000 || 0.6;
  probe.remove();
  return charRatio;
}

function showSong(song) {
  current = song;
  app.innerHTML = `
    <header class="bar">
      <a class="ghost icon" href="#/" aria-label="Back to all songs">‹</a>
      <div class="ttl"><b>${esc(song.title)}</b><span>${esc(song.artist)}</span></div>
      <button class="ghost icon" id="more" aria-label="Song options">⋯</button>
    </header>
    <div class="chips" id="chips"></div>
    <div class="dgs" id="dgs"></div>
    <div class="sheet" id="sheet"></div>
    <nav class="tools" aria-label="Song controls">
      <div class="grp"><span>Key</span><button data-act="down" aria-label="Transpose down">−</button><output id="steps"></output><button data-act="up" aria-label="Transpose up">+</button></div>
      <div class="grp"><span>Text</span><button data-act="smaller" aria-label="Smaller text">A−</button><button data-act="bigger" aria-label="Bigger text">A+</button></div>
      <div class="grp"><span>Speed <b id="speed"></b></span><button data-act="slower" aria-label="Scroll slower">−</button><button data-act="play" id="play"></button><button data-act="faster" aria-label="Scroll faster">+</button></div>
    </nav>`;
  const sheet = $('#sheet');
  const draw = () => {
    const steps = song.transpose || 0;
    const signed = steps > 6 ? steps - 12 : steps;
    $('#steps').textContent = signed > 0 ? `+${signed}` : signed;
    const chips = [];
    if (song.capo) chips.push(`Capo ${song.capo}`);
    if (song.key) chips.push(`Key ${transposeChord(song.key, steps)}`);
    if (song.tuning) chips.push(song.tuning);
    $('#chips').innerHTML = chips.map((c) => `<span>${esc(c)}</span>`).join('');
    // Long lines are wrapped to however many characters fit across the screen at this text size.
    sheet.style.fontSize = `${prefs.size}px`;
    const columns = Math.max(16, Math.floor((sheet.clientWidth - 32) / (prefs.size * measure(sheet)) + 0.01));
    sheet.innerHTML = renderSheet(song.content, steps, columns);
    $('#dgs').innerHTML = prefs.diagrams
      ? songChords(song.content, steps)
          .map((name) => [name, shapeFor(name, steps ? null : song.shapes)])
          .filter(([, frets]) => frets)
          .map(([name, frets]) => diagram(name, frets))
          .join('')
      : '';
  };
  draw();
  redraw = draw;
  setPlay();
  holdWake();

  let saveTimer;
  const transpose = (by) => {
    song.transpose = ((song.transpose || 0) + by + 12) % 12;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      persist().catch(() => {});
      if (conn) storage.updateSong(conn, song.id, { transpose: song.transpose }).catch(() => {});
    }, 700);
  };
  const actions = {
    down: () => transpose(-1),
    up: () => transpose(1),
    smaller: () => (prefs.size = Math.max(9, prefs.size - 1)),
    bigger: () => (prefs.size = Math.min(30, prefs.size + 1)),
    slower: () => (prefs.speed = Math.max(1, prefs.speed - 1)),
    faster: () => (prefs.speed = Math.min(SPEEDS.length, prefs.speed + 1)),
    play: () => (scrolling ? stopScroll() : startScroll()),
  };
  $('.tools').onclick = (e) => {
    const act = e.target.closest('button')?.dataset.act;
    if (!act) return;
    actions[act]();
    save('prefs', prefs);
    setPlay();
    if (act !== 'play' && act !== 'slower' && act !== 'faster') draw();
  };
  $('#more').onclick = () => {
    const source = $('[data-menu="source"]');
    source.hidden = !song.source_url;
    if (song.source_url) source.href = song.source_url;
    $('[data-menu="diagrams"]').textContent = prefs.diagrams ? 'Hide chord diagrams' : 'Show chord diagrams';
    $('#menu').showModal();
  };
}

$('#menu').onclick = async (e) => {
  const choice = e.target.dataset.menu;
  if (!choice && e.target !== $('#menu')) return;
  $('#menu').close();
  const song = current;
  if (!song) return;
  if (choice === 'edit') location.hash = `#/e/${song.id}`;
  if (choice === 'diagrams') {
    prefs.diagrams = !prefs.diagrams;
    save('prefs', prefs);
    redraw();
  }
  if (choice === 'delete' && confirm(`Delete “${song.title}” from your songbook?`)) {
    try {
      await removeSong(song);
      location.hash = '#/';
    } catch (err) {
      alert(err.message);
    }
  }
};

// Re-wrap the song when the screen's width changes (rotating the phone, resizing a window).
let lastWidth = window.innerWidth;
window.addEventListener('resize', () => {
  if (window.innerWidth === lastWidth) return;
  lastWidth = window.innerWidth;
  if (current) redraw();
});

// Pull down from the top of the page to refresh (touch screens). An app on a phone's Home Screen has
// no reload button, so this is how to fetch the newest version of the app and the newest songs.
const PULL = 90; // how far to pull, in pixels
const puller = $('#pull');
let pull = null; // { x, y, far } while a finger that started at the top of the page is down
const showPull = (far, label) => {
  puller.textContent = label;
  puller.style.transform = `translate(-50%, ${Math.min(far, PULL * 1.3) * 0.7}px)`;
  puller.style.opacity = Math.min(1, far / (PULL * 0.6));
};
window.addEventListener(
  'touchstart',
  (e) => {
    // Not while typing or editing (a refresh would lose the words), and not over a dialog.
    const busy = view === 'edit' || $('dialog[open]') || e.target.closest?.('input, textarea, .tools');
    pull = !busy && window.scrollY <= 0 && e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, far: 0 } : null;
  },
  { passive: true }
);
window.addEventListener(
  'touchmove',
  (e) => {
    if (!pull) return;
    const across = Math.abs(e.touches[0].clientX - pull.x);
    pull.far = e.touches[0].clientY - pull.y;
    if (window.scrollY > 0 || e.touches.length > 1 || (pull.far < 20 && across > 20)) {
      pull = null; // scrolling the page, pinching, or swiping sideways
      return showPull(0, '');
    }
    if (pull.far > 10) showPull(pull.far, pull.far >= PULL ? 'Release to refresh' : 'Pull to refresh');
  },
  { passive: true }
);
const endPull = () => {
  const refresh = pull && pull.far >= PULL;
  pull = null;
  if (!refresh) return showPull(0, '');
  showPull(PULL, 'Refreshing…');
  location.reload();
};
window.addEventListener('touchend', endPull);
window.addEventListener('touchcancel', () => {
  pull = null;
  showPull(0, '');
});

// Auto-scroll, and keeping the screen awake while a song is open.
const SPEEDS = [6, 9, 13, 18, 24, 32, 42, 55, 72]; // pixels per second
let scrolling = false;
let lastTick = 0;
let target = 0; // where the page should be; kept ourselves because browsers round tiny scroll steps away

function startScroll() {
  scrolling = true;
  target = window.scrollY;
  lastTick = performance.now();
  setPlay();
  requestAnimationFrame(tick);
}
function stopScroll() {
  scrolling = false;
  setPlay();
}
function setPlay() {
  const button = $('#play');
  if (!button) return;
  button.textContent = scrolling ? '❚❚' : '▶';
  button.setAttribute('aria-label', scrolling ? 'Pause auto-scroll' : 'Start auto-scroll');
  button.setAttribute('aria-pressed', scrolling);
  $('#speed').textContent = prefs.speed;
}
function tick(now) {
  if (!scrolling) return;
  if (Math.abs(window.scrollY - target) > 4) target = window.scrollY; // the player scrolled by hand
  target += (Math.min(now - lastTick, 250) / 1000) * SPEEDS[prefs.speed - 1];
  lastTick = now;
  window.scrollTo(0, target);
  if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1) return stopScroll();
  requestAnimationFrame(tick);
}

let wake = null;
async function holdWake() {
  try {
    wake = await navigator.wakeLock?.request('screen');
  } catch {}
}
function releaseWake() {
  wake?.release().catch(() => {});
  wake = null;
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && current) holdWake();
});

// ---- Editor ----------------------------------------------------------------

function showEditor(song) {
  const back = song ? `#/s/${song.id}` : '#/';
  app.innerHTML = `
    <header class="bar"><a class="ghost icon" href="${back}" aria-label="Back">‹</a><h1>${song ? 'Edit song' : 'New song'}</h1></header>
    <form class="form" id="edit">
      <label>Title <input name="title" required value="${esc(song?.title)}"></label>
      <label>Artist <input name="artist" value="${esc(song?.artist)}"></label>
      <div class="row3">
        <label>Capo <input name="capo" type="number" min="0" max="12" inputmode="numeric" value="${esc(song?.capo)}"></label>
        <label>Key <input name="key" value="${esc(song?.key)}"></label>
        <label>Tuning <input name="tuning" value="${esc(song?.tuning)}"></label>
      </div>
      <label>Chords and lyrics <textarea name="content" rows="22" spellcheck="false" autocapitalize="off" placeholder="Paste the chords and lyrics here">${esc(song ? stripMarks(song.content) : '')}</textarea></label>
      <p class="hint">Keep chords on their own line above the lyrics. They are picked up automatically.</p>
      <p class="status" id="editStatus" role="status"></p>
      <div class="row"><a class="btn" href="${back}">Cancel</a><button class="btn primary">Save</button></div>
    </form>`;
  $('#edit').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const unchanged = song && stripMarks(song.content) === f.content.replace(/\r\n?/g, '\n');
    const body = {
      title: f.title.trim(),
      artist: f.artist.trim(),
      capo: parseInt(f.capo, 10) || null,
      key: f.key.trim() || null,
      tuning: f.tuning.trim() || null,
      content: unchanged ? song.content : markChords(f.content),
    };
    setStatus('#editStatus', 'Saving…');
    try {
      const saved = song ? await changeSong(song, body) : (await createSongs([body]))[0];
      location.hash = `#/s/${saved.id}`;
    } catch (err) {
      setStatus('#editStatus', err.message, true);
    }
  };
}

// ---- Settings: appearance, backup files, and the person's own database ----------

function showSettings(message = '') {
  const host = conn ? new URL(conn.url).hostname : '';
  const count = `${songs.length} song${songs.length === 1 ? '' : 's'}`;
  app.innerHTML = `
    <header class="bar"><a class="ghost icon" href="#/" aria-label="Back to all songs">‹</a><h1>Settings</h1></header>
    <section class="set">
      <h2>Appearance</h2>
      <div class="seg" role="group" aria-label="Colour theme">
        ${[['auto', 'Match device'], ['light', 'Light'], ['dark', 'Dark']].map(([value, label]) => `<button data-theme-choice="${value}" aria-pressed="${prefs.theme === value}">${label}</button>`).join('')}
      </div>
    </section>
    <section class="set">
      <h2>Backup</h2>
      <p>${count} saved on this device. ${conn ? 'They are also in your database.' : 'A backup file is the only other copy, so save one now and then.'}</p>
      <div class="row start">
        <button class="btn" id="export" ${songs.length ? '' : 'disabled'}>Save a backup file</button>
        <input type="file" id="restore" accept=".json,application/json" class="visually-hidden">
        <label class="btn" for="restore">Restore from a file</label>
      </div>
      <p class="status" id="backupStatus" role="status">${backup.at ? `Last backup file saved ${new Date(backup.at).toLocaleDateString()}.` : ''}</p>
    </section>
    <section class="set">
      <h2>Your own database</h2>
      ${conn ? `
      <p>Connected to <b>${esc(host)}</b>. Your songs are saved there and on this device.</p>
      ${cloud === 'locked' ? `
      <form class="form" id="unlock">
        <label>This device needs your Songbook password again <input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
        <button class="btn primary">Reconnect</button>
      </form>` : ''}
      ${cloud === 'offline' ? '<p class="note">Can’t reach it right now. Showing the copy saved on this device.</p>' : ''}
      <div class="row start">
        <button class="btn" id="copyLink">Copy link for another device</button>
        <button class="btn danger" id="disconnect">Disconnect this device</button>
      </div>` : `
      <p>Optional. Connect a free database that you own to keep a copy of your songs online and share them between your devices. <a href="${REPO}#connect-your-own-database" target="_blank" rel="noopener">How to set one up</a></p>
      <form class="form" id="connect">
        <label>Database address, or a link copied from another device <input name="url" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="https://abcdefgh.supabase.co" value="${esc(offered?.url)}"></label>
        <label>Publishable key <input name="key" required autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sb_publishable_…" value="${esc(offered?.key)}"></label>
        <label>Songbook password <input type="password" name="password" required minlength="8" autocomplete="current-password"></label>
        <p class="hint">Connecting a new database? Choose a password here. You’ll type the same one on your other devices.</p>
        <label id="repeatField" hidden>Type the password again <input type="password" name="repeat" minlength="8" autocomplete="new-password"></label>
        <p class="status" id="databaseStatus" role="status">${esc(message)}</p>
        <button class="btn primary" id="connectGo">Connect</button>
      </form>`}
      ${conn ? `<p class="status" id="databaseStatus" role="status">${esc(message)}</p>` : ''}
    </section>
    <section class="set">
      <h2>About</h2>
      <p>Songbook is free and open source. <a href="${REPO}" target="_blank" rel="noopener">Source code and instructions on GitHub</a></p>
    </section>`;

  for (const button of app.querySelectorAll('[data-theme-choice]')) {
    button.onclick = () => {
      prefs.theme = button.dataset.themeChoice;
      save('prefs', prefs);
      window.applyTheme(prefs.theme);
      for (const other of app.querySelectorAll('[data-theme-choice]')) other.setAttribute('aria-pressed', other === button);
    };
  }

  $('#export').onclick = async () => {
    if (await exportBackup()) setStatus('#backupStatus', 'Backup file saved.');
  };
  $('#restore').onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setStatus('#backupStatus', 'Reading the file…');
    try {
      const found = readBackup(await file.text());
      const added = await createSongs(missingFrom(songs, found));
      const skipped = found.length - added.length;
      showSettings();
      setStatus('#backupStatus', `Added ${added.length} song${added.length === 1 ? '' : 's'}.${skipped ? ` ${skipped} already here.` : ''}`);
    } catch (err) {
      setStatus('#backupStatus', err.message, true);
    }
    e.target.value = '';
  };

  if (conn) {
    $('#copyLink').onclick = async () => {
      const link = `${location.origin}/#connect?${new URLSearchParams({ url: conn.url, key: conn.key })}`;
      try {
        await navigator.clipboard.writeText(link);
        setStatus('#databaseStatus', 'Link copied. Open it on your other device, or paste it into the “Database address” box there, then enter your password.');
      } catch {
        prompt('Copy this link and open it on your other device:', link);
      }
    };
    $('#disconnect').onclick = () => {
      if (!confirm('Disconnect this device from your database? Your songs stay on this device and in the database.')) return;
      conn = null;
      cloud = 'ok';
      localStorage.removeItem('database');
      showSettings('Disconnected. Your songs are still on this device.');
    };
    if ($('#unlock')) {
      $('#unlock').onsubmit = async (e) => {
        e.preventDefault();
        try {
          conn.token = await storage.databaseLogin(conn, new FormData(e.target).get('password'), false);
          save('database', conn);
          cloud = 'ok';
          await refresh();
          showSettings('Reconnected.');
        } catch (err) {
          setStatus('#databaseStatus', err.message, true);
        }
      };
    }
    return;
  }

  // Connecting: the database is asked whether it already has a password. If it does, the one typed
  // here is checked. If it doesn't (a brand-new database), the person types it a second time and it
  // becomes their Songbook password.
  const form = $('#connect');
  const go = $('#connectGo');
  const forget = () => {
    $('#repeatField').hidden = true;
    form.repeat.required = false;
  };
  form.key.oninput = forget;
  form.url.oninput = () => {
    // Pasting a whole "link for another device" here fills in both boxes. (A link can't open an
    // app that was added to a phone's Home Screen, so pasting is the way in there.)
    const at = form.url.value.indexOf('#connect?');
    if (at >= 0) {
      const params = new URLSearchParams(form.url.value.slice(at + 9));
      form.url.value = params.get('url') || '';
      form.key.value = params.get('key') || '';
    }
    forget();
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    go.disabled = true;
    go.textContent = 'Connecting…';
    setStatus('#databaseStatus', '');
    try {
      const target = { url: storage.databaseAddress(form.url.value), key: form.key.value.trim() };
      const firstTime = !(await storage.databaseState(target)).configured;
      if (firstTime && $('#repeatField').hidden) {
        $('#repeatField').hidden = false;
        form.repeat.required = true;
        form.repeat.focus();
        setStatus('#databaseStatus', 'This database is new, so this becomes your Songbook password. Type it again to confirm.');
      } else if (firstTime && form.password.value !== form.repeat.value) {
        setStatus('#databaseStatus', 'Those two passwords are different.', true);
      } else {
        target.token = await storage.databaseLogin(target, form.password.value, firstTime);
        // Songs on this device that the database doesn't have yet are added to it; nothing is dropped.
        const theirs = (await storage.listSongs(target)).map((row) => cleanSong(row));
        const mine = missingFrom(theirs, songs);
        const sent = (await storage.insertSongs(target, mine)).map((row) => cleanSong(row));
        conn = target;
        cloud = 'ok';
        offered = null;
        save('database', conn);
        songs = [...sent, ...theirs].sort((a, b) => b.created_at.localeCompare(a.created_at));
        await persist();
        return showSettings(`Connected.${mine.length ? ` ${mine.length} song${mine.length === 1 ? '' : 's'} from this device added to your database.` : ''}`);
      }
    } catch (err) {
      setStatus('#databaseStatus', err.message, true);
    }
    go.disabled = false;
    go.textContent = 'Connect';
  };
  if (offered?.url && offered?.key) form.password.focus();
}

// Hands the person a file holding every song. Returns true if it was saved.
async function exportBackup() {
  const name = `songbook-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(backupFile(songs), null, 1)], name, { type: 'application/json' });
  const touch = matchMedia('(pointer: coarse)').matches;
  try {
    if (touch && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] }); // phones: the share sheet offers "Save to Files"
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    }
  } catch {
    return false; // the share sheet was closed without saving
  }
  backup.at = new Date().toISOString();
  backup.changes = 0;
  save('backup', backup);
  return true;
}

// ---- Start-up ------------------------------------------------------------------

// Bring this device's copy up to date with the person's database.
async function refresh() {
  if (!conn) return;
  const before = cloud;
  try {
    if (!(await storage.databaseState(conn)).authed) cloud = 'locked';
    else {
      const fresh = (await storage.listSongs(conn)).map((row) => cleanSong(row));
      cloud = 'ok';
      if (JSON.stringify(fresh) !== JSON.stringify(songs)) {
        songs = fresh;
        await persist();
        if (view !== 'edit' && view !== 'settings') return route();
      }
    }
  } catch (err) {
    cloud = err.kind === 'locked' ? 'locked' : 'offline';
  }
  if (cloud !== before && view === 'library') showLibrary();
}

async function start() {
  songs = (await storage.readSongs()).map((song) => cleanSong(song));
  route();
  // A link handed over by a share sheet, shortcut or bookmarklet: /?add=<link>
  const params = new URLSearchParams(location.search);
  const shared = firstLink([params.get('add'), params.get('url'), params.get('text')].filter(Boolean).join(' '));
  if (shared) {
    history.replaceState(null, '', '/');
    openAdd(shared);
  }
  await refresh();
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start();
