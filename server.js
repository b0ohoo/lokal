'use strict';

const express = require('express');
const { getRouter } = require('stremio-addon-sdk');
const { loadConfig } = require('./lib/config');
const { Library } = require('./lib/library');
const { MetaResolver } = require('./lib/resolver');
const { createAddon, publicUrlFrom } = require('./lib/addon');
const { sendFile, setCors } = require('./lib/range');

function createApp(overrides = {}) {
  const config = { ...loadConfig(overrides.env || process.env), ...overrides.config };
  if (overrides.moviesDirs) config.moviesDirs = overrides.moviesDirs;
  if (overrides.seriesDirs) config.seriesDirs = overrides.seriesDirs;
  if (overrides.publicUrl != null) config.publicUrl = String(overrides.publicUrl).replace(/\/+$/, '');

  const resolver =
    overrides.resolver !== undefined
      ? overrides.resolver
      : new MetaResolver({ tmdbApiKey: config.tmdbApiKey });

  const library =
    overrides.library ||
    new Library({
      moviesDirs: config.moviesDirs,
      seriesDirs: config.seriesDirs,
      resolver,
    });

  library.scan();

  let derivedPublicUrl = config.publicUrl;
  const getPublicUrl = () => derivedPublicUrl || config.publicUrl || '';

  const addonInterface = createAddon({ config, library, getPublicUrl });
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use((req, res, next) => {
    const derived = publicUrlFrom(req, config.publicUrl);
    if (derived) derivedPublicUrl = derived;
    next();
  });

  app.use((req, res, next) => {
    if (req.method === 'OPTIONS') {
      setCors(res);
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/health', (req, res) => {
    setCors(res);
    res.json({
      ok: true,
      name: config.addonName,
      lastScan: library.lastScan,
      stats: library.stats,
    });
  });

  app.post('/rescan', (req, res) => {
    const stats = library.scan();
    setCors(res);
    res.json({ ok: true, lastScan: library.lastScan, stats });
  });

  const sendToken = (req, res) => {
    const entry = library.resolve(req.params.token);
    if (!entry) {
      setCors(res);
      res.status(404).end('Not found');
      return;
    }
    sendFile(req, res, entry.path, entry.name);
  };

  app.get('/play/:token', sendToken);
  app.head('/play/:token', sendToken);
  app.get('/sub/:token', sendToken);
  app.head('/sub/:token', sendToken);

  app.use(getRouter(addonInterface));

  let timer = null;
  if (config.scanIntervalMs > 0 && !overrides.disableScanInterval) {
    timer = setInterval(() => {
      try {
        const stats = library.scan();
        console.log('[lokal] rescan', stats);
      } catch (err) {
        console.error('[lokal] rescan failed:', err);
      }
    }, config.scanIntervalMs);
    if (typeof timer.unref === 'function') timer.unref();
  }

  app.locals.library = library;
  app.locals.config = config;
  app.locals.stop = () => {
    if (timer) clearInterval(timer);
  };

  return app;
}

function start(overrides = {}) {
  const config = { ...loadConfig(overrides.env || process.env), ...overrides.config };
  const app = createApp(overrides);
  const port = overrides.port || config.port;
  const host = overrides.host || config.host;

  const server = app.listen(port, host, () => {
    console.log(`[lokal] addon na http://${host}:${port}/manifest.json`);
    console.log(`[lokal] filmovi: ${app.locals.config.moviesDirs.join(', ') || '(nema)'}`);
    console.log(`[lokal] serije: ${app.locals.config.seriesDirs.join(', ') || '(nema)'}`);
    console.log(`[lokal] indeks:`, app.locals.library.stats);
  });

  const shutdown = () => {
    app.locals.stop();
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return server;
}

if (require.main === module) {
  start();
}

module.exports = { createApp, start };
