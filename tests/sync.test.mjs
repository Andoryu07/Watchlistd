// Sync merge rules and token handling (no network: pure functions).
import assert from 'node:assert/strict';

export const tests = {
  async 'merge: newest edit wins, deletes stick, duplicates combine'({ page }) {
    const r = await page.evaluate(async () => {
      const { merge } = await import('/js/sync.js');
      const empty = () => ({ movies: [], shows: [], diary: [] });
      const local = { stores: empty(), tombstones: [], lists: [], listsAt: '' };
      const remote = { stores: empty(), tombstones: [], lists: [], listsAt: '' };
      local.stores.movies.push({ id: 'a', title: 'Heat', rating: 8, updatedAt: '2026-01-02' });
      remote.stores.movies.push({ id: 'a', title: 'Heat', rating: 9, updatedAt: '2026-01-03' });
      local.stores.movies.push({ id: 'b', title: 'Gone', updatedAt: '2026-01-01' });
      remote.tombstones.push({ s: 'movies', id: 'b', at: '2026-01-05' });
      local.stores.movies.push({ id: 'c1', sourceId: 'tmdb:9', title: 'Dup', rating: 7, updatedAt: '2026-01-01' });
      remote.stores.movies.push({ id: 'c2', sourceId: 'tmdb:9', title: 'Dup', favorite: true, updatedAt: '2026-01-02' });
      const { merged } = merge(local, remote);
      return merged.stores.movies.map((m) => `${m.id}:${m.rating ?? '-'}`).sort();
    });
    assert.equal(r.length, 2, `merged: ${r}`);
    assert.ok(r.includes('a:9'), 'remote edit is newer');
    assert.ok(!r.some((x) => x.startsWith('b:')), 'deleted on the other device');
  },

  async 'tokens: cleaning, checks and expiry warning'({ page }) {
    const r = await page.evaluate(async () => {
      const s = await import('/js/sync.js');
      const tok = `github_pat_11ABC${'x'.repeat(70)}`;
      const soon = new Date(Date.now() + 3 * 864e5).toISOString();
      localStorage.setItem('sync-config', JSON.stringify({ repo: 'me/r', token: tok, device: 'd', expiry: { at: soon, source: 'github' } }));
      return {
        cleaned: s.cleanToken(` "${tok}"\n`) === tok,
        bad: Boolean(s.tokenProblem('hello')),
        days: s.daysLeft(),
        soon: s.expiresSoon(),
        link: s.parseSetup(s.setupLink())?.token === tok,
      };
    });
    assert.deepEqual(r, { cleaned: true, bad: true, days: 3, soon: true, link: true });
  },
};
