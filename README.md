# Movies & TV

A personal, offline-first tracker for movies and TV shows. It runs entirely in
the browser, stores everything on the device and can be installed on a phone
as a Progressive Web App (PWA).

## Features

- Rate movies on a 1–10 scale (decimals allowed) and write a review
- Rate every episode of a TV show plus an overall show score
- Episode rating graph (heatmap grid and line chart per season)
- Favorites and a watchlist
- A diary of when you watched what, grouped by month
- Works offline, no account, no server

## Running locally

It is a static site with no build step. Serve the folder with any static file
server, for example:

```bash
python3 -m http.server 8000
```

and open <http://localhost:8000>.
