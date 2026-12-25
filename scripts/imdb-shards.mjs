// Splits IMDb's official ratings dataset (title.ratings.tsv.gz from
// https://datasets.imdbws.com) into 1000 small JSON files, so the app can
// look up one title's rating by downloading ~30 KB instead of ~9 MB.
//
//   node scripts/imdb-shards.mjs title.ratings.tsv.gz out/ \
//     [--episodes title.episode.tsv.gz] [--tmdb-movie wd-movie.tsv] [--tmdb-show wd-show.tsv]
//
// A title "tt0816692" lands in r/692.json (its number mod 1000) as
//   { "816692": [8.7, 2412345] }   // [rating, votes]
// With the episode dataset, every rated episode is also filed under its show
// in e/NNN.json (the show's number mod 1000):
//   { "903747": { "1": [[1, 9.0, 41000, 959621], ...], "2": [...], "_": { "1": 7, "2": 13 } } }
//   // season -> [[episode, rating, votes, the episode's own IMDb number], ...]
//   // "_"    -> how many episodes each season has (rated or not), left out
//   //           when IMDb's numbering has gaps
// With TMDB -> IMDb id maps (Wikidata SPARQL results as TSV), the ratings are
// also written keyed by TMDB id, one file per type, for the offline catalog:
//   t/movie.json  { "157336": [8.7, 2412345], ... }
// and split by TMDB id mod 1000, for looking up a few titles at a time:
//   x/movie/336.json  { "157336": [8.7, 2412345], ... }
// Run daily by .github/workflows/imdb-ratings.yml, which publishes the
// files on the `imdb-ratings` branch.
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const episodesInput = flag('--episodes');
const tmdbMaps = { movie: flag('--tmdb-movie'), show: flag('--tmdb-show') };
const [input, outDir = 'out'] = args;
if (!input) {
  console.error('Usage: node scripts/imdb-shards.mjs title.ratings.tsv.gz out/ [--episodes F] [--tmdb-movie F] [--tmdb-show F]');
  process.exit(1);
}
const MIN_VOTES = 10; // drop titles almost nobody rated (keeps the files small)
const MIN_EPISODE_VOTES = 5;

const tsv = (file) => createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });

const shards = Array.from({ length: 1000 }, () => []);
const ratings = new Map(); // id -> [rating, votes], for joining episodes and TMDB ids
let kept = 0;
let total = 0;
for await (const line of tsv(input)) {
  if (!line.startsWith('tt')) continue; // header
  total++;
  const [tconst, rating, votes] = line.split('\t');
  const n = Number(votes);
  const id = Number(tconst.slice(2));
  if (n >= MIN_EPISODE_VOTES) ratings.set(id, [Number(rating), n]);
  if (n < MIN_VOTES) continue;
  shards[id % 1000].push(`"${id}":[${Number(rating)},${n}]`);
  kept++;
}

/** { season: episode count }, or null unless seasons run 1..n and episodes 1..m without gaps. */
function sizesOf(bySeason) {
  const nums = Object.keys(bySeason || {}).map(Number).sort((a, b) => a - b);
  if (!nums.length || nums.some((n, i) => n !== i + 1)) return null;
  const out = {};
  for (const n of nums) {
    const eps = new Set(bySeason[n]);
    let max = 0;
    for (const e of eps) if (e > max) max = e;
    if (max !== eps.size) return null;
    out[n] = max;
  }
  return out;
}

// Episodes: group rated episodes by show and season.
let episodes = 0;
const shows = new Map(); // show id -> { season: [[ep, rating, votes, imdb number]] }
const numbers = new Map(); // show id -> { season: [every episode number] }
if (episodesInput) {
  for await (const line of tsv(episodesInput)) {
    if (!line.startsWith('tt')) continue;
    const [tconst, parent, season, episode] = line.split('\t');
    if (season === '\\N' || episode === '\\N') continue;
    const showId = Number(parent.slice(2));
    if (Number(season) >= 1 && Number(episode) >= 1) {
      if (!numbers.has(showId)) numbers.set(showId, {});
      (numbers.get(showId)[season] ||= []).push(Number(episode));
    }
    const r = ratings.get(Number(tconst.slice(2)));
    if (!r) continue;
    if (!shows.has(showId)) shows.set(showId, {});
    const seasons = shows.get(showId);
    (seasons[season] ||= []).push([Number(episode), r[0], r[1], Number(tconst.slice(2))]);
    episodes++;
  }
  const eshards = Array.from({ length: 1000 }, () => []);
  for (const [showId, seasons] of shows) {
    for (const list of Object.values(seasons)) list.sort((a, b) => a[0] - b[0]);
    const sizes = sizesOf(numbers.get(showId));
    if (sizes) seasons._ = sizes;
    eshards[showId % 1000].push(`"${showId}":${JSON.stringify(seasons)}`);
  }
  mkdirSync(`${outDir}/e`, { recursive: true });
  eshards.forEach((rows, i) => writeFileSync(`${outDir}/e/${String(i).padStart(3, '0')}.json`, `{${rows.join(',')}}`));
}

// Ratings keyed by TMDB id (from Wikidata's TMDB <-> IMDb links)
const tmdbCounts = {};
for (const [type, file] of Object.entries(tmdbMaps)) {
  if (!file) continue;
  const out = new Map();
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const m = line.match(/^"?(\d+)"?\t"?tt(\d+)"?/);
    if (!m || out.has(m[1])) continue;
    const r = ratings.get(Number(m[2]));
    if (r && r[1] >= MIN_VOTES) out.set(m[1], r);
  }
  mkdirSync(`${outDir}/t`, { recursive: true });
  writeFileSync(`${outDir}/t/${type}.json`, `{${[...out].map(([k, r]) => `"${k}":[${r[0]},${r[1]}]`).join(',')}}`);
  // The same, split by TMDB id mod 1000, for looking up a handful of titles (~2 KB a file)
  const parts = Array.from({ length: 1000 }, () => []);
  for (const [k, r] of out) parts[Number(k) % 1000].push(`"${k}":[${r[0]},${r[1]}]`);
  mkdirSync(`${outDir}/x/${type}`, { recursive: true });
  parts.forEach((rows, i) => writeFileSync(`${outDir}/x/${type}/${String(i).padStart(3, '0')}.json`, `{${rows.join(',')}}`));
  tmdbCounts[type] = out.size;
}

mkdirSync(`${outDir}/r`, { recursive: true });
shards.forEach((rows, i) => writeFileSync(`${outDir}/r/${String(i).padStart(3, '0')}.json`, `{${rows.join(',')}}`));
writeFileSync(`${outDir}/meta.json`, JSON.stringify({
  updatedAt: new Date().toISOString(),
  dataAt: process.env.DATA_AT || null, // when IMDb made its files
  titles: kept, minVotes: MIN_VOTES, shows: shows.size, episodes, minEpisodeVotes: MIN_EPISODE_VOTES, tmdb: tmdbCounts,
  source: 'https://datasets.imdbws.com/',
}));
writeFileSync(`${outDir}/README.md`, `# IMDb ratings for Watchlistd

Generated daily from IMDb's [non-commercial dataset](https://developer.imdb.com/non-commercial-datasets/)
by \`.github/workflows/imdb-ratings.yml\` on the main branch. Do not edit by hand:
this branch is replaced on every run.

\`r/NNN.json\` holds every title whose IMDb number mod 1000 is NNN, as
\`{ "816692": [rating, votes] }\` (titles with at least ${MIN_VOTES} votes).

\`e/NNN.json\` holds the rated episodes of every show whose IMDb number mod 1000
is NNN, as \`{ "903747": { "season": [[episode, rating, votes, IMDb number], ...], "_": { "season": size } } }\`
(episodes with at least ${MIN_EPISODE_VOTES} votes; \`_\` counts all of them).

\`m/NNN.json\` and \`mi/NNN.json\` index movies that aren't linked to TMDB, for
search (see scripts/imdb-movies.mjs on the main branch).

\`t/movie.json\` and \`t/show.json\` hold the same ratings keyed by TMDB id, as
\`{ "157336": [rating, votes] }\`, using Wikidata's TMDB/IMDb links (CC0).
\`x/movie/NNN.json\` and \`x/show/NNN.json\` split them by TMDB id mod 1000.

Information courtesy of IMDb (https://www.imdb.com). Used with permission.
`);
console.log(`Wrote ${kept.toLocaleString()} of ${total.toLocaleString()} titles into 1000 shards.`);
if (episodesInput) console.log(`Wrote ${episodes.toLocaleString()} episodes of ${shows.size.toLocaleString()} shows into 1000 shards.`);
for (const [type, n] of Object.entries(tmdbCounts)) console.log(`Wrote ${n.toLocaleString()} ${type} ratings keyed by TMDB id.`);
