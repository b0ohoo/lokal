'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { MetaResolver, parseCinemeta } = require('../lib/resolver');

describe('parseCinemeta', () => {
  it('čita ime, godinu i moviedb_id', () => {
    const parsed = parseCinemeta({
      meta: { name: 'Inception', releaseInfo: '2010', moviedb_id: 27205 },
    });
    assert.deepEqual(parsed, { name: 'Inception', year: 2010, tmdbId: '27205' });
  });

  it('radi i bez tmdb id-a', () => {
    const parsed = parseCinemeta({ meta: { name: 'Inception', year: '2010' } });
    assert.equal(parsed.tmdbId, null);
    assert.equal(parsed.year, 2010);
  });
});

describe('MetaResolver', () => {
  it('pogađa Cinemeta pa cacheira', async () => {
    let calls = 0;
    const resolver = new MetaResolver({
      fetchImpl: async () => {
        calls += 1;
        return {
          ok: true,
          json: async () => ({ meta: { name: 'Inception', releaseInfo: '2010', moviedb_id: 27205 } }),
        };
      },
    });
    const a = await resolver.resolveMovie('tt1375666');
    const b = await resolver.resolveMovie('tt1375666');
    assert.equal(calls, 1);
    assert.equal(a.tmdbId, '27205');
    assert.equal(b.name, 'Inception');
  });

  it('kad Cinemeta padne, vrati null a ne baci', async () => {
    const resolver = new MetaResolver({
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    assert.equal(await resolver.resolveMovie('tt1375666'), null);
  });
});
