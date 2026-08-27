'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function writeFile(filePath, contents = 'video') {
  mkdirp(path.dirname(filePath));
  fs.writeFileSync(filePath, contents);
}

const MOVIE_META = {
  tt1375666: { name: 'Inception', year: 2010, tmdbId: '27205' },
  tt0468569: { name: 'The Dark Knight', year: 2008, tmdbId: '155' },
  tt1160419: { name: 'Dune', year: 2021, tmdbId: '438631' },
  tt10872600: { name: 'Spider-Man: No Way Home', year: 2021, tmdbId: '634649' },
};

function mockResolver(extra = {}) {
  const map = { ...MOVIE_META, ...extra };
  return {
    resolveMovie: async (imdbId) => map[String(imdbId).toLowerCase()] || null,
  };
}

function makeLibraryTree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lokal-'));
  const movies = path.join(root, 'movies');
  const series = path.join(root, 'series');

  writeFile(
    path.join(movies, 'Inception (2010) {tmdb-27205}', 'Inception (2010) {tmdb-27205} [1080p].mkv'),
    'inception-1080',
  );
  writeFile(
    path.join(movies, 'Inception (2010) {tmdb-27205}', 'Inception (2010) {tmdb-27205} [2160p].mkv'),
    'inception-2160-content',
  );
  writeFile(
    path.join(movies, 'The Dark Knight (2008) {tmdb-155}', 'The Dark Knight (2008).mp4'),
    'dark-knight',
  );
  writeFile(
    path.join(movies, 'Spider-Man No Way Home (2021) {tmdb-634649}', 'Spider-Man No Way Home (2021).mkv'),
    'spiderman',
  );
  writeFile(
    path.join(movies, 'No Id Movie', 'random.mkv'),
    'should-not-match',
  );
  writeFile(
    path.join(movies, 'Prefix Trap (1999) {tmdb-272050}', 'trap.mkv'),
    'prefix-trap',
  );

  writeFile(
    path.join(movies, 'Nfo Movie (2018) {tmdb-111}', 'Nfo Movie (2018).mkv'),
    'nfo-movie',
  );
  writeFile(
    path.join(movies, 'Nfo Movie (2018) {tmdb-111}', 'Nfo Movie (2018).nfo'),
    '<movie><title>Nfo Movie</title><tmdbid>111</tmdbid><imdbid>tt5555555</imdbid></movie>',
  );

  const bb = path.join(series, 'Breaking Bad (2008) {imdb-tt0903747}');
  writeFile(path.join(bb, 'Season 01', 'Breaking Bad - S01E01 - Pilot.mkv'), 'bb-101');
  writeFile(path.join(bb, 'Season 01', "Breaking Bad - S01E02 - Cat's in the Bag.mkv"), 'bb-102');
  writeFile(path.join(bb, 'Season 01', "Breaking Bad - S01E02 - Cat's in the Bag.en.srt"), 'english sub');
  writeFile(path.join(bb, 'Season 01', "Breaking Bad - S01E02 - Cat's in the Bag.hr.srt"), 'hrvatski');
  writeFile(path.join(bb, 'Season 02', 'Breaking Bad - S02E01.mkv'), 'bb-201');
  writeFile(path.join(bb, 'Season 01', 'Breaking Bad - S01E03-E04 - Double.mkv'), 'bb-double');

  writeFile(
    path.join(series, 'Game of Thrones (2011) {imdb-tt0944947}', 'Game.of.Thrones.s01e01.1080p.mkv'),
    'got-101',
  );
  writeFile(
    path.join(series, 'Other Show (2020) {imdb-tt1111111}', 'Other.Show.1x02.mkv'),
    'other-102',
  );

  return { root, movies, series };
}

function rmrf(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function listen(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        server,
        port,
        base: `http://127.0.0.1:${port}`,
        close: () =>
          new Promise((done) => {
            app.locals.stop();
            server.close(() => done());
          }),
      });
    });
  });
}

async function request(base, urlPath, options = {}) {
  const res = await fetch(`${base}${urlPath}`, options);
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, headers: res.headers, text, json };
}

module.exports = { makeLibraryTree, rmrf, listen, request, writeFile, mockResolver, MOVIE_META };
