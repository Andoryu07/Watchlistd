# Watchlistd

A personal, offline-first tracker for movies and TV shows. It runs entirely in
the browser, stores everything on the device and can be installed on a phone
as a Progressive Web App (PWA) or as an Android app (APK). No account, no
server, no social features.

## Features

- **Movies** – rate on a 1–10 scale (decimals allowed, e.g. 7.8) and write a review
- **Public ratings** – TMDB / TVmaze scores shown next to yours for movies,
  shows and every episode (refreshed automatically every few days)
- **TV shows** – rate every episode, mark episodes watched, plus an overall show score;
  episodes include descriptions, still images and runtimes when available
- **Episode graph** – heatmap grid (seasons × episodes, coloured by rating band)
  and a line chart with one line per season and its average
- **Favorites** and a **watchlist** (with a random "tonight's pick" and
  suggestions based on what you rated highly)
- **Title pages** with cast, details, trailer and "More like this"
- **People** – tap an actor (or director / creator) to see their filmography,
  how much of it you've watched, and which episodes they appear in
- **Genres** – tap a genre to see your titles in it and explore popular,
  top rated and new ones
- **Previews** – opening a title from search, recommendations or a filmography
  doesn't add it; it's saved once you rate, log, favorite or watchlist it
- **Quick actions** – hover a poster (computer) or press and hold it (phone)
  to log it as watched, add it to your watchlist or favorite it
- **Rewatches** – once you've seen something, "Log" becomes "Rewatch"; diary
  entries record the date and time and mark rewatches
- **Continue watching** – the next episode of every show you're in the middle of
- **Trending** movies and shows on the search page (TMDB)
- **Diary** – log when you watched something (date, rating, rewatch, note),
  grouped by month, with a watch-activity calendar
- **Achievements** – 17 tiered badge categories (Bronze → Diamond) for movies,
  episodes, watch time, streaks, ratings, reviews, genres and more, plus special
  one-off badges; a pop-up celebrates each new unlock
- **Stats** – time spent watching per month, year or all time (movies vs TV),
  top genres, highest rated, most watched shows and your rating distribution
- **Backups** – automatic daily snapshots and backup files, export/import as JSON
- **Looks good everywhere** – phone layout with a floating tab bar, tablet and
  desktop layout with a side rail and two-column title pages
- **Themes** – system, dark, pure black (OLED) or light, plus 8 accent colours
- **Animations** – page transitions with posters morphing into the title page,
  swipe-to-close sheets and small touches throughout (turned off automatically
  if the device asks for reduced motion)
- **Offline mode** – your library always works offline; download the catalog
  (Settings → Offline mode) to search and open titles without a connection too

## Sync between devices

Settings → **Sync between devices** keeps the phone, the Android app and a
PC in step through a **private GitHub repository of yours** — no other
account or server:

1. [Create a private repository](https://github.com/new?name=watchlistd-sync&visibility=private),
   e.g. `watchlistd-sync`, and leave it empty.
2. [Create a fine-grained token](https://github.com/settings/personal-access-tokens/new):
   *Repository access → Only select repositories* → that repository, then
   *Permissions → Repository → Contents → Read and write*.
3. Paste both into Settings on each device.

Each device keeps its full library locally (so it works offline) and syncs
one compressed file, `watchlistd-sync.json.gz`, when the app opens, when you
come back to it and about 15 seconds after a change. The most recently
edited copy of every title and diary entry wins, deletions carry over, and a
title saved separately on two devices is combined into one. Your own lists
sync too; the TMDB key and snapshots stay per device. The token is stored
only on the device (`js/sync.js`).



## Wrapped (year in review)

A full-screen story of your year: hours watched, movies and episodes, your
biggest month, top movies and shows, favourite genres, the actor and
director you saw most, your biggest binge and longest streak, and what kind
of critic you are. The last slide shares a story-sized image of it all.
Open it from the Stats page (any year with at least 5 dated watches); from
December to February it's also on the Diary, with a one-time reminder.

## Seasons and movies from IMDb

- **Seasons:** some databases file a whole anime under one season, or number
  long-running shows by year. When IMDb's seasons fit the show, its episodes
  are regrouped that way (js/seasons.js); what you watched, rated and picked
  moves along. The show's ⋮ menu switches back to the database's own split.
- **Movies only on IMDb:** search lists them under "More from IMDb", and
  pasting an IMDb link finds that exact title. IMDb's datasets have the title,
  year, runtime, genres, directors and rating, but no poster or plot; a movie
  moves over to TMDB by itself once TMDB has it.

Both come from files a daily GitHub Actions job builds from IMDb's official
non-commercial datasets.

## Ratings

IMDb figures come from IMDb's official data files, which it makes once a day,
so they run about a day behind imdb.com (a new movie's vote count can differ
a lot). A GitHub Actions job looks for a new file around the clock, and the app
updates new and running titles as soon as there is one. TMDB and TVmaze scores
are live: refreshed when you open a title, and in the background.

## Cinema planner

Watchlist → Cinema planner: movies you want to see in the cinema and seasons
you're waiting for, on a ring you turn left and right, in order of date. Each
shows the Czech premiere, what to see before it (earlier movies of its series
from TMDB, or earlier seasons; add and remove as you like), and for movies the
showtimes at your cinemas with a link to buy.

Showtimes of all Cinema City and CineStar cinemas in Czechia are collected a
few times a day by `.github/workflows/cinema.yml` and published on the
`cinema` branch. CineStar prices come from its price lists (standard seat,
plus surcharges). Cinema City doesn't publish prices, so you enter what you
usually pay.

The first time a planned movie appears at your cinemas you're told so: in the
inbox behind the bell, and on Android with a phone notification from a check
that runs every few hours, also while the app is closed.

## Updates

Settings → Updates shows the installed version, checks for a new one and has
the *Update automatically* switch. When it's off, a window offers each new
version with what's changed. The Android app downloads the APK from the GitHub
release, checks it against the release's SHA-256 and hands it to Android's
installer, which only accepts the same signing key; automatic updates download
over Wi-Fi and install shortly after you leave the app. Android wants
"Allow from this source" switched on once; before Android 12 it also asks at
every update. The website reloads itself while in the background.

## Release notifications

Tap **Notify me** on a movie that isn't out yet, or on a show with episodes
still to come (also in the long-press menu). For shows you choose between
every new episode (mute single ones with their bell) or only the episodes
you pick. On the day it comes out:

- the **bell** on the Library page rings and lists it (plus everything
  coming up for what you follow)
- the **Android app** also sends a phone notification, scheduled ahead so
  it arrives even when the app is closed (time of day adjustable there)

Dates come from TMDB and are re-checked about daily while you use the app.
What you follow syncs between devices.

## Lists

Diary → **Lists** collects franchises, studios and people as lists in
release order, each numbered, with your progress, a "next up" title and the
same watched / in progress / watchlist bars as search.

- **Premade:** Marvel Cinematic Universe (movies and series), Despicable Me &
  Minions, Star Wars, Wizarding World, Middle-earth, James Bond, DCEU,
  MonsterVerse, Pixar, Studio Ghibli, Jurassic Park, Fast & Furious,
  Mission: Impossible, John Wick, Toy Story, Alien, Christopher Nolan and
  Pirates of the Caribbean. They're defined by name and looked up on TMDB
  the first time you open them (`js/lists.js`).
- **Hand-made:** name a list, then add titles with "Add to a list…" in a
  title's ⋮ menu or by holding a poster (untick to remove). Works offline
  and syncs like the rest.
- **From TMDB:** everything an actor appeared in or a director made, a TMDB
  collection, a studio, or a keyword, for movies, shows or both.

Lists need the TMDB key to load, are cached on the device (so they open
offline) and refresh weekly or with the refresh button.

## Where the data lives

Everything (ratings, reviews, diary, the episode lists) is stored in the
browser's IndexedDB on your device. Nothing is uploaded anywhere.

Movie/show details are looked up online only when you search and add a title:

- **TV shows** – [TVmaze](https://www.tvmaze.com/api), no key required
- **Movies** – [TMDB](https://www.themoviedb.org/), needs a free personal API key
  (Settings → Movie database). With a key, TMDB is also used for TV shows.
- Anything can also be added **manually** (title, year, episodes per season).

GitHub only hosts the app's code. Your library never leaves the device, so a
GitHub outage can't affect it, and the installed app keeps working offline.

### IMDb ratings

Title pages show the IMDb rating (linking to the title on imdb.com) next to
the TMDB score, and the library can be sorted by it. Shows also get IMDb
ratings for every episode: in the episode list, the episode sheet, the season
averages and as a source in the episode graph (Yours / TMDB / IMDb).

IMDb has no API a browser can use, so `.github/workflows/imdb-ratings.yml`
downloads IMDb's official [ratings and episode datasets](https://developer.imdb.com/non-commercial-datasets/)
once a day and splits them into small files on the `imdb-ratings` branch
(`scripts/imdb-shards.mjs`): `r/` for titles, `e/` for each show's episodes,
and `t/movie.json` / `t/show.json` with the ratings keyed by TMDB id (using
[Wikidata](https://www.wikidata.org)'s TMDB–IMDb links) for the offline catalog. The app looks a title up by its IMDb id (from
TMDB or TVmaze), downloading only the ~12 KB file that id falls into, and
stores the ratings with the title so they also work offline. Ratings in the
library are refreshed weekly.

Information courtesy of IMDb (https://www.imdb.com). Used with permission.

### Offline mode

Settings → Offline mode downloads a catalog of TMDB's best-known titles
(needs the TMDB key) into a separate IndexedDB database, so search and title
pages work with no connection:

| Size    | Movies with at least | Shows with at least |
|---------|----------------------|---------------------|
| Popular | 1000 votes           | 300 votes           |
| Broad   | 150 votes            | 60 votes            |
| Huge    | 30 votes             | 15 votes            |

Settings shows how many titles each size holds before you download (roughly
0.6 KB per title). The download also tags every title with its IMDb rating
(two files, about 2 MB, refreshed weekly). While you're offline, search uses the catalog. Titles
you add are saved from the catalog's data and marked for syncing, and their
cast, runtime and episode lists are fetched as soon as you're back online.
While online, the catalog picks up new releases once a week and keeps every
title you search for. It isn't part of backups and can be removed at any time.

"Save library images" stores every poster and backdrop of your library for
offline viewing. Other images are cached as you browse.

### Automatic backups

- **Daily snapshots** – once every 24 hours (and before any import, restore or
  "delete all") a full copy of the library is stored inside the app. The last
  14 days are kept and can be restored or saved as a file from Settings.
- **Daily backup file** – once every 24 hours the app either downloads a JSON
  backup automatically (desktop / Android) or shows a reminder banner you tap
  to save the file to Files, iCloud Drive or Google Drive (iPhone, where Safari
  doesn't allow silent downloads). Choose the mode in Settings → Backup.

Import a backup file to restore it or move to a new phone.

## Importing from Letterboxd

1. On letterboxd.com go to **Settings → Data → Export your data** and save the ZIP
2. In the app: **Settings → Import from Letterboxd**, choose the ZIP
3. Review what was found and start the import

Imported: diary entries (watch date, rating, rewatch, review, tags), every
watched and rated film, (optionally) the watchlist and (optionally) liked films
as favorites. Watchlist titles brought in by an earlier import can be removed
in one go from the import page.
Half-star ratings are doubled (★★★½ → 7.0). Each film is matched on TMDB by
title and year (needs the TMDB key), falling back to TV series for miniseries
Letterboxd lists as films. Matches that aren't certain (several titles share the
name and year, the year is off by one, or it was found as a TV series) are listed
under "Check matches" to confirm or change; films that can't be matched at all
can be searched by hand. The list stays in Settings until you've gone through it. Importing the same file again only adds
what's new, so an interrupted import can simply be restarted.

## Getting a TMDB API key

1. Create a free account at <https://www.themoviedb.org/signup>
2. Go to <https://www.themoviedb.org/settings/api> and request an API key
   (choose "Personal" / non-commercial use)
3. Copy either the **API Key** or the **API Read Access Token** into the app's
   Settings page

## Hosting on GitHub Pages

1. In the repository on GitHub open **Settings → Pages**
2. Under *Build and deployment* choose **Deploy from a branch**,
   branch **main**, folder **/ (root)**, and save
3. After a minute the app is live at `https://<username>.github.io/<repo>/`

There is no build step, the files in the repository are served as they are.

## Installing on your phone

### Android app (APK)

1. Open the [latest release](https://github.com/Andoryu07/Watchlistd/releases/latest) on your phone.
2. Download **Watchlistd.apk** and open it.
3. If Android asks, allow installing apps from your browser / file manager, then tap **Install**.

Direct link: <https://github.com/Andoryu07/Watchlistd/releases/latest/download/Watchlistd.apk>

The APK contains the whole app, so it starts without a connection. It keeps
its own library, separate from the browser version. To move your data, use
Settings → Backup → **Save backup** in the browser, then **Import** in the app.
Inside the app, backups go through the share sheet (Files, Google Drive, …),
and the automatic daily file is saved to *Documents/Watchlistd*.

### From the browser (PWA)

- **iPhone (Safari):** open the site → Share button → **Add to Home Screen**
- **Android (Chrome):** open the site → ⋮ menu → **Install app** / **Add to Home screen**

Installing matters on iPhone: Safari may clear data of websites that are not
visited for a while, but apps added to the Home Screen keep their storage.

Updates: after new code is pushed, the app picks it up in the background and
uses it on the next launch.

## Building the Android app

Every push to `main` that touches the app builds a new APK with GitHub Actions
(`.github/workflows/android.yml`) and publishes it as a release. The app is
wrapped with [Capacitor](https://capacitorjs.com/): `npm run build` copies the
web files into `www/`, and Capacitor puts them into the Android project in
`android/`.

Locally (needs Node 24, JDK 21 and the Android SDK):

```bash
npm install
npm run android:sync   # copy the web app into android/
npm run android:open   # open the project in Android Studio
```

`npm run icons` regenerates the launcher icons and splash screens from
`icons/icon.svg`.

### APK signing

Android only installs an update over an existing app when both are signed with
the same key. The build uses a key from these repository secrets
(*Settings → Secrets and variables → Actions*):

| Secret | Value |
| --- | --- |
| `MOVIESTV_KEYSTORE_BASE64` | the keystore file, base64 encoded |
| `MOVIESTV_KEYSTORE_PASSWORD` | keystore / key password |
| `MOVIESTV_KEY_ALIAS` | key alias |

To create a key once (keep the file and the password safe, and never commit them):

```bash
keytool -genkeypair -v -keystore moviestv.keystore -alias moviestv -keyalg RSA -keysize 2048 -validity 10000
```

```bash
base64 -w0 moviestv.keystore
```

Without these secrets the APK is still built, but it's signed with a throwaway
debug key, so a new version has to replace the old one by uninstalling first
(save a backup before that).

## Running locally

Serve the folder with any static file server, for example:

```bash
python3 -m http.server 8000
```

and open <http://localhost:8000>.

## Project structure

```
index.html              app shell
manifest.webmanifest    PWA manifest
sw.js                   service worker (offline cache)
android/                Android project (Capacitor)
capacitor.config.json   Android app id, name and settings
scripts/                build-web.mjs (copy into www/), make-icons.mjs, imdb-shards.mjs
assets/                 icon and splash sources for the Android app
css/style.css           base styles and themes
css/motion.css          transitions and animations
css/responsive.css      tablet / desktop layout
css/hq.css              the HQ design layer (paper, ink outlines, hard shadows, dock)
css/watchlistd.css      Watchlistd identity: ticket notches, marker titles, typographic posters, grain
js/app.js               hash router
js/native.js            Android-only bits: back button, system bars, sharing files
js/motion.js            page transitions and animation helpers
js/theme.js             theme and accent colour
js/db.js                IndexedDB storage + import/export
js/backup.js            automatic daily snapshots and backup files
js/stats.js             watch-time statistics
js/achievements.js      achievement badges and unlock tracking
js/api.js               TMDB / TVmaze lookups
js/catalog.js           offline catalog: download, search index, weekly top-up
js/imdb.js              IMDb rating lookups and the daily library sync
js/lists.js             premade and custom lists: definitions, TMDB lookups, cache
js/sync.js              sync through a private GitHub repo: merge, tombstones, auto-sync
js/swipe.js             swipe between tabs on phones
js/media.js             creating and updating movie/show records
js/components/          rating input, episode graph, diary logging, shared detail UI
js/views/               library, search, movie, show, diary, watchlist, settings
fonts/                  Bricolage Grotesque + JetBrains Mono (self-hosted, SIL Open Font License)
```

## Tests

```bash
npm test
```

runs the test suite in `tests/` in headless Chromium (Playwright): every
page opening without errors, rating and episodes, backup and restore, lists,
release notifications, stats, Wrapped, sync merging and tokens. It's offline
on purpose (seeded data, outside requests blocked). On GitHub it runs before
every APK build, and a failing test stops the release.
