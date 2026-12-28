// An index of movies on IMDb that aren't linked to TMDB, so the app can also
// find films TMDB doesn't have, also ones still in the making. Built from IMDb's official datasets
// (https://datasets.imdbws.com) by .github/workflows/imdb-ratings.yml.
//
//   node scripts/imdb-movies.mjs out/ --basics F --ratings F [--crew F --names F] [--linked wd-movie.tsv]
//
// Search files, m/NNN.json: a title is filed under the first three letters of
// each of its words; NNN is a hash of those letters (js/imdbindex.js):
//   [[imdb number, title, year, votes, original title (if different)], ...]
// Details, mi/NNN.json (NNN = the IMDb number mod 1000):
//   { "1234": [title, year, minutes, "Genre,Genre", "Director, Director", original title] }
import { createReadStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { indexWords, bucketOf, pad3 as pad } from '../js/imdbindex.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : null; };
const files = { basics: flag('--basics'), ratings: flag('--ratings'), crew: flag('--crew'), names: flag('--names'), linked: flag('--linked') };
const [outDir = 'out'] = args;
if (!files.basics || !files.ratings) {
  console.error('Usage: node scripts/imdb-movies.mjs out/ --basics F --ratings F [--crew F --names F] [--linked F]');
  process.exit(1);
}

/** Fewest votes a title needs to be listed, per IMDb type. */
const MIN_VOTES = { movie: 5, tvMovie: 5, tvSpecial: 10, video: 10, short: 30, tvShort: 30 };
/**
 * Movies in the making have no votes yet: those without a year or from this
 * year on are listed too.
 */
const THIS_YEAR = new Date().getUTCFullYear();
const inTheMaking = (type, year) => type === 'movie' && (year === '\\N' || Number(year) >= THIS_YEAR);
const lines = (file) => createInterface({ input: createReadStream(file).pipe(createGunzip()), crlfDelay: Infinity });

const linked = new Set();
if (files.linked) for (const m of readFileSync(files.linked, 'utf8').matchAll(/tt(\d+)/g)) linked.add(Number(m[1]));

const votes = new Map();
for await (const line of lines(files.ratings)) {
  if (!line.startsWith('tt')) continue;
  const [tconst, , n] = line.split('\t');
  votes.set(Number(tconst.slice(2)), Number(n));
}

const movies = new Map(); // imdb number -> { title, original, year, minutes, genres, votes, directors }
for await (const line of lines(files.basics)) {
  if (!line.startsWith('tt')) continue;
  const [tconst, type, title, original, adult, year, , minutes, genres] = line.split('\t');
  const min = MIN_VOTES[type];
  if (!min || adult !== '0') continue;
  const id = Number(tconst.slice(2));
  const v = votes.get(id) || 0;
  if ((v < min && !inTheMaking(type, year)) || linked.has(id)) continue;
  movies.set(id, {
    title, original: original === title ? '' : original, votes: v,
    year: Number(year) || null, minutes: Number(minutes) || null, genres: genres === '\\N' ? '' : genres, directors: '',
  });
}

// Directors: ids first, then only the names that are needed.
if (files.crew && files.names) {
  const need = new Map(); // person number -> name
  const byMovie = new Map();
  for await (const line of lines(files.crew)) {
    if (!line.startsWith('tt')) continue;
    const tab = line.indexOf('\t');
    const id = Number(line.slice(2, tab));
    if (!movies.has(id)) continue;
    const list = line.slice(tab + 1, line.indexOf('\t', tab + 1));
    if (list === '\\N') continue;
    const people = list.split(',').slice(0, 3);
    byMovie.set(id, people);
    for (const p of people) need.set(p, '');
  }
  for await (const line of lines(files.names)) {
    const tab = line.indexOf('\t');
    const id = line.slice(0, tab);
    if (need.has(id)) need.set(id, line.slice(tab + 1, line.indexOf('\t', tab + 1)));
  }
  for (const [id, people] of byMovie) movies.get(id).directors = people.map((p) => need.get(p)).filter(Boolean).join(', ');
}

const search = Array.from({ length: 1000 }, () => []);
const details = Array.from({ length: 1000 }, () => []);
for (const [id, m] of movies) {
  const row = JSON.stringify([id, m.title, m.year, m.votes, ...(m.original ? [m.original] : [])]);
  for (const b of new Set(indexWords(`${m.title} ${m.original}`).map(bucketOf))) search[b].push(row);
  details[id % 1000].push(`"${id}":${JSON.stringify([m.title, m.year, m.minutes, m.genres, m.directors, m.original])}`);
}
mkdirSync(`${outDir}/m`, { recursive: true });
mkdirSync(`${outDir}/mi`, { recursive: true });
search.forEach((rows, i) => writeFileSync(`${outDir}/m/${pad(i)}.json`, `[${rows.join(',')}]`));
details.forEach((rows, i) => writeFileSync(`${outDir}/mi/${pad(i)}.json`, `{${rows.join(',')}}`));
console.log(`Indexed ${movies.size.toLocaleString()} movies that aren't linked to TMDB.`);
