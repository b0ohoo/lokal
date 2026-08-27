'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server');
const { makeLibraryTree, rmrf, listen, request, writeFile, mockResolver } = require('./helpers');

describe('HTTP addon + stream', () => {
  let tree;
  let ctx;

  before(async () => {
    tree = makeLibraryTree();
    const app = createApp({
      moviesDirs: [tree.movies],
      seriesDirs: [tree.series],
      publicUrl: '',
      disableScanInterval: true,
      resolver: mockResolver(),
      env: {
        PORT: '0',
        MOVIES_DIR: tree.movies,
        SERIES_DIR: tree.series,
        ADDON_PUBLIC_URL: '',
        SCAN_INTERVAL_MS: '0',
      },
    });
    ctx = await listen(app);
  });

  after(async () => {
    await ctx.close();
    rmrf(tree.root);
  });

  it('servira manifest s stream resursom', async () => {
    const res = await request(ctx.base, '/manifest.json');
    assert.equal(res.status, 200);
    assert.equal(res.json.id, 'community.lokal');
    assert.deepEqual(res.json.types, ['movie', 'series']);
    const stream = res.json.resources.find((r) => r === 'stream' || r.name === 'stream');
    assert.ok(stream);
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
  });

  it('health pokazuje indeksirane filmove i epizode', async () => {
    const res = await request(ctx.base, '/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.ok, true);
    assert.ok(res.json.stats.files >= 8);
  });

  it('vraća lokalni stream za film i URL koji nije samo basename', async () => {
    const res = await request(ctx.base, '/stream/movie/tt1375666.json');
    assert.equal(res.status, 200);
    assert.ok(res.json.streams.length >= 2);
    const url = res.json.streams[0].url;
    assert.match(url, /\/play\/[a-f0-9]{32}$/);
    assert.equal(url.startsWith(ctx.base), true);
    assert.equal(url.includes('Inception'), false);
  });

  it('prazan rezultat kad datoteke nema', async () => {
    const res = await request(ctx.base, '/stream/movie/tt0000001.json');
    assert.equal(res.status, 200);
    assert.deepEqual(res.json.streams, []);
  });

  it('nalazi seriju tt:season:episode i servira sadržaj + range', async () => {
    const res = await request(ctx.base, '/stream/series/tt0903747:1:2.json');
    assert.equal(res.status, 200);
    assert.equal(res.json.streams.length, 1);
    assert.match(res.json.streams[0].description, /S01E02/);
    assert.equal(res.json.streams[0].subtitles.length, 2);

    const playPath = new URL(res.json.streams[0].url).pathname;
    const file = await request(ctx.base, playPath);
    assert.equal(file.status, 200);
    assert.equal(file.text, 'bb-102');
    assert.equal(file.headers.get('accept-ranges'), 'bytes');
    assert.match(file.headers.get('content-type'), /video/);

    const ranged = await fetch(`${ctx.base}${playPath}`, { headers: { Range: 'bytes=0-2' } });
    assert.equal(ranged.status, 206);
    assert.equal(ranged.headers.get('content-range'), 'bytes 0-2/6');
    assert.equal(await ranged.text(), 'bb-');
  });

  it('HEAD na play radi', async () => {
    const listed = await request(ctx.base, '/stream/movie/tt0468569.json');
    const playPath = new URL(listed.json.streams[0].url).pathname;
    const res = await fetch(`${ctx.base}${playPath}`, { method: 'HEAD' });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), '11');
  });

  it('blokira nepoznati token (nema path traversal)', async () => {
    const res = await request(ctx.base, '/play/../../../etc/passwd');
    assert.ok(res.status >= 400);
  });

  it('servira titlove', async () => {
    const listed = await request(ctx.base, '/stream/series/tt0903747:1:2.json');
    const hr = listed.json.streams[0].subtitles.find((s) => s.lang === 'hr');
    const subPath = new URL(hr.url).pathname;
    const file = await request(ctx.base, subPath);
    assert.equal(file.status, 200);
    assert.equal(file.text, 'hrvatski');
  });

  it('rescan vidi novi film', async () => {
    writeFile(
      path.join(tree.movies, 'Dune (2021) {tmdb-438631}', 'Dune (2021).mkv'),
      'dune',
    );
    const before = await request(ctx.base, '/stream/movie/tt1160419.json');
    assert.equal(before.json.streams.length, 0);

    const scan = await request(ctx.base, '/rescan', { method: 'POST' });
    assert.equal(scan.json.ok, true);

    const after = await request(ctx.base, '/stream/movie/tt1160419.json');
    assert.equal(after.json.streams.length, 1);
  });

  it('range izvan datoteke je 416', async () => {
    const listed = await request(ctx.base, '/stream/movie/tt0468569.json');
    const playPath = new URL(listed.json.streams[0].url).pathname;
    const ranged = await fetch(`${ctx.base}${playPath}`, { headers: { Range: 'bytes=999-1000' } });
    assert.equal(ranged.status, 416);
  });
});

describe('public URL override', () => {
  let tree;
  let ctx;

  before(async () => {
    tree = makeLibraryTree();
    const app = createApp({
      moviesDirs: [tree.movies],
      seriesDirs: [tree.series],
      publicUrl: 'https://addon.lolo.casa',
      disableScanInterval: true,
      resolver: mockResolver(),
      env: { SCAN_INTERVAL_MS: '0' },
    });
    ctx = await listen(app);
  });

  after(async () => {
    await ctx.close();
    rmrf(tree.root);
  });

  it('u stream URL stavlja javni HTTPS host, ne localhost', async () => {
    const res = await request(ctx.base, '/stream/movie/tt0468569.json');
    assert.equal(res.json.streams[0].url.startsWith('https://addon.lolo.casa/play/'), true);
  });
});
