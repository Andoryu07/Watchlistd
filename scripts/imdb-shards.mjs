// Splits IMDb's official ratings dataset (title.ratings.tsv.gz from
// https://datasets.imdbws.com) into 1000 small JSON files, so the app can
// look up one title's rating by downloading ~30 KB instead of ~9 MB.
//
//   node scripts/imdb-shards.mjs title.ratings.tsv.gz out/
//
// A title "tt0816692" lands in shard 692 (its number mod 1000) as
//   { "816692": [8.7, 2412345] }   // [rating, votes]
// Run daily by .github/workflows/imdb-ratings.yml, which publishes the
// files on the `imdb-ratings` branch.
import { createReadStream, mkdirSync, writeFileSync } from 'node:fs';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';

const [input, outDir = 'out'] = process.argv.slice(2);
if (!input) {
  console.error('Usage: node scripts/imdb-shards.mjs title.ratings.tsv.gz out/');
  process.exit(1);
}
const MIN_VOTES = 10; // drop titles almost nobody rated (keeps the files small)

const shards = Array.from({ length: 1000 }, () => []);
const lines = createInterface({ input: createReadStream(input).pipe(createGunzip()), crlfDelay: Infinity });
let kept = 0;
let total = 0;
for await (const line of lines) {
  if (!line.startsWith('tt')) continue; // header
  total++;
  const [tconst, rating, votes] = line.split('\t');
  const n = Number(votes);
  if (n < MIN_VOTES) continue;
  const id = Number(tconst.slice(2));
  shards[id % 1000].push(`"${id}":[${Number(rating)},${n}]`);
  kept++;
}

mkdirSync(`${outDir}/r`, { recursive: true });
shards.forEach((rows, i) => writeFileSync(`${outDir}/r/${String(i).padStart(3, '0')}.json`, `{${rows.join(',')}}`));
writeFileSync(`${outDir}/meta.json`, JSON.stringify({ updatedAt: new Date().toISOString(), titles: kept, minVotes: MIN_VOTES, source: 'https://datasets.imdbws.com/title.ratings.tsv.gz' }));
writeFileSync(`${outDir}/README.md`, `# IMDb ratings for Watchlistd

Generated daily from IMDb's [non-commercial dataset](https://developer.imdb.com/non-commercial-datasets/)
by \`.github/workflows/imdb-ratings.yml\` on the main branch. Do not edit by hand:
this branch is replaced on every run.

\`r/NNN.json\` holds every title whose IMDb number mod 1000 is NNN, as
\`{ "816692": [rating, votes] }\` (titles with at least ${MIN_VOTES} votes).

Information courtesy of IMDb (https://www.imdb.com). Used with permission.
`);
console.log(`Wrote ${kept.toLocaleString()} of ${total.toLocaleString()} titles into 1000 shards.`);
