'use strict';

function parseYear(value) {
  if (value == null) return null;
  const m = String(value).match(/(18|19|20)\d{2}/);
  return m ? Number.parseInt(m[0], 10) : null;
}

function tmdbFromUnknown(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return String(Math.trunc(value));
  const m = String(value).match(/(\d{1,10})/);
  return m ? m[1] : null;
}

function parseCinemeta(data) {
  const meta = data && data.meta ? data.meta : data;
  if (!meta || typeof meta !== 'object') return null;

  const name = meta.name || meta.title || null;
  const year = parseYear(meta.releaseInfo || meta.year || meta.released);
  const tmdbId =
    tmdbFromUnknown(meta.moviedb_id) ||
    tmdbFromUnknown(meta.tmdb_id) ||
    tmdbFromUnknown(meta.tmdbId) ||
    tmdbFromUnknown(meta.movie_id) ||
    tmdbFromUnknown((JSON.stringify(meta).match(/themoviedb\.org\/movie\/(\d+)/) || [])[1]);

  if (!name && !tmdbId) return null;
  return { name, year, tmdbId };
}

class MetaResolver {
  constructor({ fetchImpl = fetch, tmdbApiKey = '', timeoutMs = 5000 } = {}) {
    this.fetchImpl = fetchImpl;
    this.tmdbApiKey = tmdbApiKey;
    this.timeoutMs = timeoutMs;
    this.cache = new Map();
  }

  async resolveMovie(imdbId) {
    const id = String(imdbId || '').toLowerCase();
    if (!id.startsWith('tt')) return null;
    if (this.cache.has(id)) return this.cache.get(id);

    const pending = this._load(id)
      .then((result) => {
        this.cache.set(id, result);
        return result;
      })
      .catch((err) => {
        this.cache.delete(id);
        console.warn(`[lokal] meta ${id}: ${err.message}`);
        return null;
      });

    this.cache.set(id, pending);
    return pending;
  }

  async _load(imdbId) {
    const cinemeta = await this._fromCinemeta(imdbId);
    const tmdb = this.tmdbApiKey ? await this._fromTmdb(imdbId) : null;
    if (!cinemeta && !tmdb) return null;
    return {
      name: (tmdb && tmdb.name) || (cinemeta && cinemeta.name) || null,
      year: (tmdb && tmdb.year) || (cinemeta && cinemeta.year) || null,
      tmdbId: (tmdb && tmdb.tmdbId) || (cinemeta && cinemeta.tmdbId) || null,
    };
  }

  async _fromCinemeta(imdbId) {
    const url = `https://v3-cinemeta.strem.io/meta/movie/${encodeURIComponent(imdbId)}.json`;
    const data = await this._getJson(url);
    return parseCinemeta(data);
  }

  async _fromTmdb(imdbId) {
    const url =
      `https://api.themoviedb.org/3/find/${encodeURIComponent(imdbId)}` +
      `?external_source=imdb_id&api_key=${encodeURIComponent(this.tmdbApiKey)}`;
    const data = await this._getJson(url);
    const movie = data && Array.isArray(data.movie_results) ? data.movie_results[0] : null;
    if (!movie) return null;
    return {
      name: movie.title || movie.original_title || null,
      year: parseYear(movie.release_date),
      tmdbId: tmdbFromUnknown(movie.id),
    };
  }

  async _getJson(url) {
    const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(this.timeoutMs) });
    if (!res.ok) return null;
    return res.json();
  }
}

module.exports = { MetaResolver, parseCinemeta, parseYear };
