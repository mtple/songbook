# Songbook

Your own chords and lyrics, without the ads.

Paste a link to a chords page (an Ultimate Guitar page, for example) and the song is saved to your songbook. No account, no sign-up, nothing to pay for.

**Use it here:** https://songbook-matt-lee.vercel.app

## What it does

- **Add a song from a link.** Paste the address of a chords page and Songbook fetches the chords and lyrics. You can also paste or type a song in by hand.
- **Play along.** Auto-scroll with adjustable speed, bigger or smaller text, and the screen stays awake while a song is open.
- **Transpose.** Move a song up or down a key; the chords stay above the right words.
- **Chord diagrams** for the chords in each song.
- **Works offline** and can be installed on your phone's home screen like an app. Pull down from the top of the page to refresh.
- **Light and dark mode.**
- **No account.** Your songs are saved on your own device. Nobody else can see them.

## Where your songs are kept

Songs are saved in your browser, on the device you're using. That means:

- A phone and a laptop each have their own separate songbook, unless you connect a database (below).
- Clearing your browser's data for the site removes the songs.
- **On an iPhone or iPad,** add Songbook to your Home Screen *before* adding songs (Share button, then "Add to Home Screen"). The Home Screen app keeps its own library, and Safari can clear data saved by a website you haven't visited for a while.

So keep a backup. There are two ways.

### Backup files

In **Settings**, "Save a backup file" downloads every song as a single file. "Restore from a file" reads one back in, on the same device or a different one, and skips songs you already have.

### Connect your own database

Optional. If you connect a free database that you own, your songs are also saved there, and every device you connect shares the same songbook. It takes about five minutes to set up, once.

1. Create a free account at [supabase.com](https://supabase.com) and create a new project. Any name and region will do. Wait a minute for it to finish setting up.
2. In the project, open **SQL Editor**. Paste in the whole of [`supabase/setup.sql`](supabase/setup.sql) and press **Run**. This creates the table for your songs and a password lock.
3. Find the project's address and key: press **Connect** at the top of the project page, or look in **Project Settings** under **API**. You need two things:
   - the **Project URL**, which looks like `https://abcdefgh.supabase.co`
   - the **publishable key**, which starts with `sb_publishable_` (the older `anon` key works too)

   Never use the *secret* or *service_role* key.
4. In Songbook, open **Settings**, and under **Your own database** paste in the address and the key, type a password, and press **Connect**. Because the database is new, you'll be asked to type the password a second time, and it becomes your Songbook password: the one you'll type on your other devices.

Songs already on that device are copied into the database.

**On your other devices:** in Settings on a connected device, press "Copy link for another device". On the other device, open that link, or paste it into the "Database address" box in Settings (do this if you use Songbook from your phone's Home Screen, because links open in the browser instead). Then enter your password.

**How the password works.** The password is stored, scrambled, inside your own database. A device that enters it correctly is handed a long random token, and the database refuses to show or change any song without that token. The password never goes to the Songbook website; your device talks directly to your database.

**Forgot the password?** There are no accounts, so there is no "reset by email". Instead, open your Supabase project's SQL Editor and run:

```sql
delete from private.auth;
delete from private.login_failures;
```

Your songs are not touched. The next device to connect chooses a new password, and your other devices will ask for it.

**Good to know:** Supabase pauses free projects that haven't been used for about a week. If Songbook says your database is paused, open your Supabase dashboard and press "Restore". Nothing is lost, and your songs stay available on your device in the meantime.

## Host your own copy

The shared site above is free to use, but everyone's song imports pass through it. If you use Songbook a lot, or want to change it, run your own copy. It fits comfortably in Vercel's free plan.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fmtple%2Fsongbook)

There is nothing to configure. Two optional settings (environment variables) exist for people who also connect a database: set `SUPABASE_URL` to your database address and `SUPABASE_KEY` to its publishable key, and a small daily job keeps your free database from being paused.

## For developers

No build step and no dependencies. You need Node.js 22 or newer.

```bash
npm run dev
```

```bash
npm test
```

| Path | What it is |
| --- | --- |
| `public/` | The whole app: plain HTML, CSS and JavaScript modules, served as-is. |
| `public/app.js` | The screens: library, song view, editor, settings. |
| `public/chords.js` | Chord detection, transposing, line wrapping, chord diagrams. |
| `public/library.js` | Song records: tidying, merging, backup files. |
| `public/storage.js` | Saving to the device (IndexedDB) and to a connected database. |
| `public/sw.js` | Service worker: keeps a copy of the app for offline use. |
| `api/import.js` | The one server function the app needs. Fetches a chords page and returns the song. Stores nothing. |
| `api/keepalive.js` | Optional daily ping for a self-hosted copy's database. |
| `lib/` | Page fetching and parsing used by `api/import.js`. |
| `supabase/setup.sql` | Sets up a person's own database. |
| `test/` | Tests, run with Node's built-in test runner. |

### How importing works

A browser isn't allowed to read another website's pages, so `api/import.js` fetches the page on the visitor's behalf and hands back only the song it found. Ultimate Guitar pages are read from the data embedded in the page; on other sites the largest block of preformatted text is taken as the chord sheet. It only fetches public web addresses, and nothing is logged or stored.

## A note on the songs themselves

Songbook is a tool for keeping your own personal copy of songs you play. It doesn't come with any songs and doesn't share yours with anyone. Chords, tabs and lyrics belong to their authors and publishers, so please respect their rights and the terms of the sites you import from. This project is not affiliated with Ultimate Guitar or any other site.

## License

[MIT](LICENSE)
