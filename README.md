# Movies & TV

A personal, offline-first tracker for movies and TV shows. It runs entirely in
the browser, stores everything on the device and can be installed on a phone
as a Progressive Web App (PWA). No account, no server, no social features.

## Features

- **Movies** – rate on a 1–10 star scale (decimals allowed, e.g. 7.8) and write a review
- **TV shows** – rate every episode, mark episodes watched, plus an overall show score
- **Episode graph** – heatmap grid (seasons × episodes, coloured by rating band)
  and a line chart with one line per season and its average
- **Favorites** and a **watchlist** (with a random "tonight's pick")
- **Diary** – log when you watched something (date, rating, rewatch, note),
  grouped by month
- **Backup** – export/import everything as a JSON file
- Works offline once loaded; posters are cached as you browse

## Where the data lives

Everything (ratings, reviews, diary, the episode lists) is stored in the
browser's IndexedDB on your device. Nothing is uploaded anywhere.

Movie/show details are looked up online only when you search and add a title:

- **TV shows** – [TVmaze](https://www.tvmaze.com/api), no key required
- **Movies** – [TMDB](https://www.themoviedb.org/), needs a free personal API key
  (Settings → Movie database). With a key, TMDB is also used for TV shows.
- Anything can also be added **manually** (title, year, episodes per season).

Because the data only lives on the device, **export a backup now and then**
(Settings → Export backup) and keep the file somewhere safe (iCloud Drive,
Google Drive…). Import it again to restore or move to a new phone.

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

- **iPhone (Safari):** open the site → Share button → **Add to Home Screen**
- **Android (Chrome):** open the site → ⋮ menu → **Install app** / **Add to Home screen**

Installing matters on iPhone: Safari may clear data of websites that are not
visited for a while, but apps added to the Home Screen keep their storage.

Updates: after new code is pushed, the app picks it up in the background and
uses it on the next launch.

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
css/style.css           styles
js/app.js               hash router
js/db.js                IndexedDB storage + backup
js/api.js               TMDB / TVmaze lookups
js/media.js             creating and updating movie/show records
js/components/          rating input, episode graph, diary logging, shared detail UI
js/views/               library, search, movie, show, diary, watchlist, settings
```
