'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const {
  Library,
  extractImdbIds,
  extractTmdbIds,
  parseEpisode,
  parseStremioId,
  parseQuality,
  normalizeTitle,
  titleYearKey,
} = require('../lib/library');
const { makeLibraryTree, rmrf, mockResolver } = require('./helpers');

describe('extractImdbIds', () => {
  it('čita Sonarr {imdb-tt...}', () => {
    assert.deepEqual(extractImdbIds('Breaking Bad (2008) {imdb-tt0903747}'), ['tt0903747']);
  });

  it('ne skraćuje duži IMDb ID na kraći prefiks', () => {
    assert.deepEqual(extractImdbIds('trap tt13756660'), ['tt13756660']);
    assert.equal(extractImdbIds('trap tt13756660').includes('tt1375666'), false);
  });
});

describe('extractTmdbIds', () => {
  it('čita Radarr {tmdb-123} token', () => {
    assert.deepEqual(extractTmdbIds('Inception (2010) {tmdb-27205}'), ['27205']);
  });

  it('ne miješa tmdb-27205 s tmdb-272050', () => {
    assert.deepEqual(extractTmdbIds('Prefix Trap (1999) {tmdb-272050}'), ['272050']);
  });
});

describe('normalizeTitle', () => {
  it('izjednačuje CleanTitle i Cinemeta ime s dvotočkom', () => {
    assert.equal(
      normalizeTitle('Spider-Man No Way Home'),
      normalizeTitle('Spider-Man: No Way Home'),
    );
    assert.equal(titleYearKey('Spider-Man: No Way Home', 2021), 'spider man no way home|2021');
  });
});

describe('parseEpisode', () => {
  it('prepoznaje S01E02, s01e01 i 1x02', () => {
    assert.deepEqual(parseEpisode('Breaking Bad - S01E02 - Cat.mkv'), { season: 1, episodes: [2] });
    assert.deepEqual(parseEpisode('Game.of.Thrones.s01e01.1080p.mkv'), { season: 1, episodes: [1] });
    assert.deepEqual(parseEpisode('Other.Show.1x02.mkv'), { season: 1, episodes: [2] });
  });

  it('prepoznaje double episode S01E03-E04', () => {
    assert.deepEqual(parseEpisode('Show - S01E03-E04 - Double.mkv'), { season: 1, episodes: [3, 4] });
  });

  it('ignora datoteke bez sezone/epizode', () => {
    assert.equal(parseEpisode('random.mkv'), null);
  });
});

describe('parseStremioId', () => {
  it('razbija film i seriju', () => {
    assert.deepEqual(parseStremioId('tt1375666'), {
      imdbId: 'tt1375666',
      tmdbId: null,
      season: null,
      episode: null,
    });
    assert.deepEqual(parseStremioId('tt0903747:1:2'), {
      imdbId: 'tt0903747',
      tmdbId: null,
      season: 1,
      episode: 2,
    });
  });

  it('razbija tmdb: ID', () => {
    assert.deepEqual(parseStremioId('tmdb:27205'), {
      imdbId: null,
      tmdbId: '27205',
      season: null,
      episode: null,
    });
  });
});

describe('parseQuality', () => {
  it('rangira 2160p iznad 1080p', () => {
    assert.equal(parseQuality('movie.2160p.mkv').rank > parseQuality('movie.1080p.mkv').rank, true);
  });
});

describe('Library scan + find', () => {
  let tree;
  let library;

  before(() => {
    tree = makeLibraryTree();
    library = new Library({
      moviesDirs: [tree.movies],
      seriesDirs: [tree.series],
      resolver: mockResolver(),
    });
    library.scan();
  });

  after(() => {
    rmrf(tree.root);
  });

  it('nalazi film po TMDB ID-u iz Radarr mape kad Stremio pošalje IMDb', async () => {
    const found = await library.find({ type: 'movie', id: 'tt0468569' });
    assert.equal(found.length, 1);
    assert.match(found[0].name, /The Dark Knight/);
  });

  it('vraća sve kvalitete filma, 2160p prvi', async () => {
    const found = await library.find({ type: 'movie', id: 'tt1375666' });
    assert.equal(found.length, 2);
    assert.equal(found[0].quality.label, '2160p');
    assert.equal(found[1].quality.label, '1080p');
  });

  it('pogađa CleanTitle kad Cinemeta ima dvotočku u imenu', async () => {
    const found = await library.find({ type: 'movie', id: 'tt10872600' });
    assert.equal(found.length, 1);
    assert.match(found[0].name, /Spider-Man/);
  });

  it('nalazi film direktno po tmdb: ID-u bez Cinemete', async () => {
    const found = await library.find({ type: 'movie', id: 'tmdb:155' });
    assert.equal(found.length, 1);
  });

  it('ne vraća film koji nije u biblioteci', async () => {
    assert.equal((await library.find({ type: 'movie', id: 'tt9999999' })).length, 0);
  });

  it('ne miješa tmdb-27205 s tmdb-272050', async () => {
    const inception = await library.find({ type: 'movie', id: 'tt1375666' });
    const trap = await library.find({ type: 'movie', id: 'tmdb:272050' });
    assert.equal(inception.every((e) => !e.name.includes('trap')), true);
    assert.equal(trap.length, 1);
  });

  it('čita IMDb iz nfo pored filma, bez Cinemete', async () => {
    const offline = new Library({ moviesDirs: [tree.movies], seriesDirs: [tree.series] });
    offline.scan();
    const found = await offline.find({ type: 'movie', id: 'tt5555555' });
    assert.equal(found.length, 1);
    assert.match(found[0].name, /Nfo Movie/);
  });

  it('nalazi film samo po naslovu i godini ako TMDB ID nije u meta odgovoru', async () => {
    const titleOnly = new Library({
      moviesDirs: [tree.movies],
      seriesDirs: [tree.series],
      resolver: {
        resolveMovie: async (id) =>
          id === 'tt1375666' ? { name: 'Inception', year: 2010, tmdbId: null } : null,
      },
    });
    titleOnly.scan();
    const found = await titleOnly.find({ type: 'movie', id: 'tt1375666' });
    assert.equal(found.length, 2);
  });

  it('nalazi točnu epizodu serije iz TitleYear + {imdb-tt} mape', async () => {
    const found = await library.find({ type: 'series', id: 'tt0903747:1:2' });
    assert.equal(found.length, 1);
    assert.match(found[0].name, /S01E02/);
  });

  it('ne vraća krivu epizodu', async () => {
    const found = await library.find({ type: 'series', id: 'tt0903747:1:1' });
    assert.equal(found.length, 1);
    assert.match(found[0].name, /S01E01/);
  });

  it('pogađa s01e01 lowercase i 1x02', async () => {
    assert.equal((await library.find({ type: 'series', id: 'tt0944947:1:1' })).length, 1);
    assert.equal((await library.find({ type: 'series', id: 'tt1111111:1:2' })).length, 1);
  });

  it('double epizoda je dostupna za oba broja', async () => {
    assert.equal((await library.find({ type: 'series', id: 'tt0903747:1:3' })).length, 1);
    assert.equal((await library.find({ type: 'series', id: 'tt0903747:1:4' })).length, 1);
  });

  it('veže sidecar titlove uz epizodu', async () => {
    const found = await library.find({ type: 'series', id: 'tt0903747:1:2' });
    const langs = found[0].subtitles.map((s) => s.lang).sort();
    assert.deepEqual(langs, ['en', 'hr']);
  });

  it('serija bez sezone/epizode u Stremio ID-u ne vraća ništa', async () => {
    assert.equal((await library.find({ type: 'series', id: 'tt0903747' })).length, 0);
  });

  it('token se može resolvati natrag na datoteku', async () => {
    const found = await library.find({ type: 'movie', id: 'tt0468569' });
    const resolved = library.resolve(found[0].token);
    assert.equal(resolved.path, found[0].path);
  });
});
