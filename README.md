# IMDb ratings for Watchlistd

Generated daily from IMDb's [non-commercial dataset](https://developer.imdb.com/non-commercial-datasets/)
by `.github/workflows/imdb-ratings.yml` on the main branch. Do not edit by hand:
this branch is replaced on every run.

`r/NNN.json` holds every title whose IMDb number mod 1000 is NNN, as
`{ "816692": [rating, votes] }` (titles with at least 10 votes).

`e/NNN.json` holds the rated episodes of every show whose IMDb number mod 1000
is NNN, as `{ "903747": { "season": [[episode, rating, votes, IMDb number], ...], "_": { "season": size } } }`
(episodes with at least 5 votes; `_` counts all of them).

`m/NNN.json` and `mi/NNN.json` index movies that aren't linked to TMDB, for
search (see scripts/imdb-movies.mjs on the main branch).

`t/movie.json` and `t/show.json` hold the same ratings keyed by TMDB id, as
`{ "157336": [rating, votes] }`, using Wikidata's TMDB/IMDb links (CC0).
`x/movie/NNN.json` and `x/show/NNN.json` split them by TMDB id mod 1000.

Information courtesy of IMDb (https://www.imdb.com). Used with permission.
