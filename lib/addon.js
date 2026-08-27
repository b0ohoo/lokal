'use strict';

const { addonBuilder } = require('stremio-addon-sdk');
const { formatSize } = require('./library');

function publicUrlFrom(req, fallback) {
  if (fallback) return fallback.replace(/\/+$/, '');
  const proto = (req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return '';
  return `${proto}://${host}`;
}

function toStreams(entries, { publicUrl, type, imdbId }) {
  return entries.map((entry) => {
    const quality = entry.quality.label === 'Lokal' ? '' : entry.quality.label;
    const stream = {
      name: quality ? `Lokal\n${quality}` : 'Lokal',
      title: `${entry.name}\n${formatSize(entry.size)}`,
      description: `${entry.name}\n${formatSize(entry.size)}`,
      url: `${publicUrl}/play/${entry.token}`,
      behaviorHints: {
        filename: entry.name,
        videoSize: entry.size,
      },
    };

    if (type === 'series' && imdbId) {
      stream.behaviorHints.bingeGroup = `lokal-${imdbId}`;
    }

    if (entry.subtitles && entry.subtitles.length) {
      stream.subtitles = entry.subtitles.map((sub) => ({
        id: sub.token,
        url: `${publicUrl}/sub/${sub.token}`,
        lang: sub.lang,
      }));
    }

    return stream;
  });
}

function createAddon({ config, library, getPublicUrl }) {
  const builder = new addonBuilder({
    id: config.addonId,
    version: config.version,
    name: config.addonName,
    description: config.addonDescription,
    catalogs: [],
    resources: [
      {
        name: 'stream',
        types: ['movie', 'series'],
        idPrefixes: ['tt', 'tmdb'],
      },
    ],
    types: ['movie', 'series'],
    idPrefixes: ['tt', 'tmdb'],
  });

  builder.defineStreamHandler(async ({ type, id }) => {
    try {
      const entries = await library.find({ type, id });
      const publicUrl = getPublicUrl();
      const imdbId = String(id || '').split(':')[0];
      if (!entries.length) {
        return { streams: [], cacheMaxAge: 20 };
      }
      return {
        streams: toStreams(entries, { publicUrl, type, imdbId }),
        cacheMaxAge: 60,
        staleRevalidate: 120,
      };
    } catch (err) {
      console.error('[lokal] stream handler error:', err);
      return { streams: [] };
    }
  });

  return builder.getInterface();
}

module.exports = { createAddon, publicUrlFrom, toStreams };
