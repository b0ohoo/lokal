'use strict';

const path = require('path');

function splitDirs(value) {
  if (!value) return [];
  return String(value)
    .split(path.delimiter)
    .map((item) => item.trim())
    .filter(Boolean);
}

function loadConfig(env = process.env) {
  const port = Number.parseInt(env.PORT || '7555', 10);
  const scanIntervalMs = Number.parseInt(env.SCAN_INTERVAL_MS || '300000', 10);

  return {
    port: Number.isFinite(port) && port > 0 ? port : 7555,
    host: env.HOST || '0.0.0.0',
    moviesDirs: splitDirs(env.MOVIES_DIR || '/media/movies'),
    seriesDirs: splitDirs(env.SERIES_DIR || '/media/series'),
    publicUrl: (env.ADDON_PUBLIC_URL || '').replace(/\/+$/, ''),
    addonId: env.ADDON_ID || 'community.lokal',
    addonName: env.ADDON_NAME || 'Lokal',
    addonDescription:
      env.ADDON_DESCRIPTION || 'Pretražuje lokalne foldere za filmove i serije',
    scanIntervalMs: Number.isFinite(scanIntervalMs) ? scanIntervalMs : 300000,
    tmdbApiKey: env.TMDB_API_KEY || '',
    version: '1.0.0',
  };
}

module.exports = { loadConfig, splitDirs };
