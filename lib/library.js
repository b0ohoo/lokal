'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const VIDEO_EXT = new Set([
  '.mkv',
  '.mp4',
  '.avi',
  '.m4v',
  '.webm',
  '.mov',
  '.wmv',
  '.ts',
  '.m2ts',
]);

const SUB_EXT = new Set(['.srt', '.vtt', '.ass', '.ssa', '.sub']);

const SKIP_DIRS = new Set([
  '@eadir',
  '#recycle',
  '$recycle.bin',
  'system volume information',
  '@recycle',
  '.recycle',
  'lost+found',
]);

const QUALITY_RULES = [
  { re: /\b(2160p|4k|uhd)\b/i, label: '2160p', rank: 4 },
  { re: /\b1080p\b/i, label: '1080p', rank: 3 },
  { re: /\b720p\b/i, label: '720p', rank: 2 },
  { re: /\b(480p|576p|sd)\b/i, label: '480p', rank: 1 },
];

function extractImdbIds(text) {
  if (!text) return [];
  const found = String(text).match(/tt\d{7,}/gi) || [];
  return [...new Set(found.map((id) => id.toLowerCase()))];
}

function extractTmdbIds(text) {
  if (!text) return [];
  const ids = [];
  const re = /\{tmdb-(\d+)\}/gi;
  let m;
  while ((m = re.exec(text))) ids.push(m[1]);
  const loose = /(?:^|[^a-z0-9])tmdb[-_](\d+)/gi;
  while ((m = loose.exec(text))) ids.push(m[1]);
  return [...new Set(ids)];
}

function normalizeTitle(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function titleYearKey(title, year) {
  const norm = normalizeTitle(title);
  const y = String(year || '');
  if (!norm || !y) return null;
  return `${norm}|${y}`;
}

function extractTitleYears(fullPath) {
  const results = [];
  const seen = new Set();
  for (const part of String(fullPath).split(/[\\/]/)) {
    const m = part.match(/^(.+?)\s+\((\d{4})\)/);
    if (!m) continue;
    const key = titleYearKey(m[1], m[2]);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    results.push({ title: m[1].trim(), year: Number.parseInt(m[2], 10), key });
  }
  return results;
}

function parseNfoIds(text) {
  const imdbIds = extractImdbIds(text);
  const tmdbIds = [];
  const tmdbTag = String(text).match(/<tmdbid>\s*(\d+)\s*<\/tmdbid>/i);
  if (tmdbTag) tmdbIds.push(tmdbTag[1]);
  const tmdbUrl = String(text).match(/themoviedb\.org\/movie\/(\d+)/i);
  if (tmdbUrl) tmdbIds.push(tmdbUrl[1]);
  return { imdbIds: [...new Set(imdbIds)], tmdbIds: [...new Set(tmdbIds)] };
}

function collectNfoIds(videoPath) {
  const imdbIds = [];
  const tmdbIds = [];
  const dirs = [path.dirname(videoPath)];
  const parent = path.dirname(dirs[0]);
  if (parent && parent !== dirs[0]) dirs.push(parent);

  for (const dir of dirs) {
    let names;
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const name of names) {
      if (!name.toLowerCase().endsWith('.nfo')) continue;
      const full = path.join(dir, name);
      let text = '';
      try {
        const stat = fs.statSync(full);
        if (stat.size > 256 * 1024) continue;
        text = fs.readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      const parsed = parseNfoIds(text);
      imdbIds.push(...parsed.imdbIds);
      tmdbIds.push(...parsed.tmdbIds);
    }
  }
  return {
    imdbIds: [...new Set(imdbIds)],
    tmdbIds: [...new Set(tmdbIds)],
  };
}

function parseEpisode(filename) {
  const name = String(filename);

  const ranges = [
    /s(\d{1,2})[.\-_ ]?e(\d{1,3})[.\-_ ]?(?:e|&e|&|-e|-)(\d{1,3})\b/i,
    /s(\d{1,2})[.\-_ ]?e(\d{1,3})\b/i,
    /\b(\d{1,2})x(\d{1,3})\b/i,
  ];

  for (const re of ranges) {
    const m = name.match(re);
    if (!m) continue;
    const season = Number.parseInt(m[1], 10);
    const episodeStart = Number.parseInt(m[2], 10);
    const episodeEnd = m[3] ? Number.parseInt(m[3], 10) : episodeStart;
    if (!Number.isFinite(season) || !Number.isFinite(episodeStart)) continue;
    const end = Number.isFinite(episodeEnd) && episodeEnd >= episodeStart ? episodeEnd : episodeStart;
    const episodes = [];
    for (let ep = episodeStart; ep <= end; ep += 1) episodes.push(ep);
    return { season, episodes };
  }

  return null;
}

function parseQuality(name) {
  for (const rule of QUALITY_RULES) {
    if (rule.re.test(name)) return { label: rule.label, rank: rule.rank };
  }
  return { label: 'Lokal', rank: 0 };
}

function tokenFor(absPath) {
  return crypto.createHash('sha256').update(absPath).digest('hex').slice(0, 32);
}

function formatSize(bytes) {
  const n = Number(bytes) || 0;
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let value = n;
  let i = -1;
  do {
    value /= 1024;
    i += 1;
  } while (value >= 1024 && i < units.length - 1);
  return `${value.toFixed(2)} ${units[i]}`;
}

function parseStremioId(id) {
  const raw = String(id || '');

  const tmdbEpisode = raw.match(/^tmdb:(?:tv:|series:)?(\d+):(\d+):(\d+)$/i);
  if (tmdbEpisode) {
    return {
      imdbId: null,
      tmdbId: tmdbEpisode[1],
      season: Number.parseInt(tmdbEpisode[2], 10),
      episode: Number.parseInt(tmdbEpisode[3], 10),
    };
  }

  const tmdbMovie = raw.match(/^tmdb:(?:movie:)?(\d+)$/i);
  if (tmdbMovie) {
    return { imdbId: null, tmdbId: tmdbMovie[1], season: null, episode: null };
  }

  const [head, seasonStr, episodeStr] = raw.split(':');
  const season = seasonStr ? Number.parseInt(seasonStr, 10) : null;
  const episode = episodeStr ? Number.parseInt(episodeStr, 10) : null;
  return {
    imdbId: (head || '').toLowerCase() || null,
    tmdbId: null,
    season: Number.isFinite(season) ? season : null,
    episode: Number.isFinite(episode) ? episode : null,
  };
}

function subtitleLang(fileName, videoBase) {
  const lower = fileName.toLowerCase();
  const ext = path.extname(lower);
  let rest = path.basename(lower, ext);
  const base = videoBase.toLowerCase();
  if (rest.startsWith(base)) rest = rest.slice(base.length).replace(/^[.\-_ ]+/, '');

  const map = {
    en: 'en',
    eng: 'en',
    english: 'en',
    hr: 'hr',
    hrv: 'hr',
    cro: 'hr',
    croatian: 'hr',
    sr: 'sr',
    srp: 'sr',
    serbian: 'sr',
    bs: 'bs',
    bos: 'bs',
    bosnian: 'bs',
    sl: 'sl',
    slv: 'sl',
    de: 'de',
    ger: 'de',
    german: 'de',
    fr: 'fr',
    fre: 'fr',
    fra: 'fr',
    es: 'es',
    spa: 'es',
    it: 'it',
    ita: 'it',
    pt: 'pt',
    por: 'pt',
    ru: 'ru',
    rus: 'ru',
    nl: 'nl',
    dut: 'nl',
    pl: 'pl',
    pol: 'pl',
    cs: 'cs',
    cze: 'cs',
    hu: 'hu',
    hun: 'hu',
    tr: 'tr',
    tur: 'tr',
    und: 'und',
  };

  const token = rest.split(/[.\-_ ]+/)[0];
  if (token && map[token]) return map[token];
  return 'und';
}

function findSubtitles(videoPath) {
  const dir = path.dirname(videoPath);
  const videoBase = path.basename(videoPath, path.extname(videoPath));
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const subs = [];
  for (const name of names) {
    const ext = path.extname(name).toLowerCase();
    if (!SUB_EXT.has(ext)) continue;
    const base = path.basename(name, ext);
    if (base === videoBase || base.startsWith(`${videoBase}.`) || base.startsWith(`${videoBase}-`)) {
      const full = path.join(dir, name);
      subs.push({
        path: full,
        name,
        lang: subtitleLang(name, videoBase),
        token: tokenFor(full),
        size: safeSize(full),
      });
    }
  }
  return subs;
}

function safeSize(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function walkVideos(root) {
  const results = [];
  if (!root) return results;

  let rootStat;
  try {
    rootStat = fs.statSync(root);
  } catch (err) {
    console.warn(`[lokal] preskačem nedostupni folder ${root}: ${err.message}`);
    return results;
  }
  if (!rootStat.isDirectory()) {
    console.warn(`[lokal] nije direktorij: ${root}`);
    return results;
  }

  const stack = [root];
  while (stack.length) {
    const current = stack.pop();
    let items;
    try {
      items = fs.readdirSync(current, { withFileTypes: true });
    } catch (err) {
      console.warn(`[lokal] ne mogu čitati ${current}: ${err.message}`);
      continue;
    }

    for (const item of items) {
      if (!item.name || item.name.startsWith('.')) continue;
      if (item.isDirectory() && SKIP_DIRS.has(item.name.toLowerCase())) continue;

      const full = path.join(current, item.name);
      if (item.isDirectory()) {
        stack.push(full);
        continue;
      }
      const ext = path.extname(item.name).toLowerCase();
      if (VIDEO_EXT.has(ext)) results.push(full);
    }
  }
  return results;
}

function seriesKey(imdbId, season, episode) {
  return `${imdbId}:${season}:${episode}`;
}

function sortEntries(list) {
  return list.sort((a, b) => b.quality.rank - a.quality.rank || b.size - a.size);
}

function pushUnique(map, key, entry) {
  if (!key) return;
  if (!map.has(key)) map.set(key, []);
  const list = map.get(key);
  if (!list.some((item) => item.token === entry.token)) list.push(entry);
}

class Library {
  constructor({ moviesDirs = [], seriesDirs = [], resolver = null } = {}) {
    this.moviesDirs = moviesDirs;
    this.seriesDirs = seriesDirs;
    this.resolver = resolver;
    this.moviesByImdb = new Map();
    this.moviesByTmdb = new Map();
    this.moviesByTitleYear = new Map();
    this.series = new Map();
    this.byToken = new Map();
    this.lastScan = null;
    this.stats = { movies: 0, episodes: 0, files: 0, errors: 0 };
  }

  scan() {
    const moviesByImdb = new Map();
    const moviesByTmdb = new Map();
    const moviesByTitleYear = new Map();
    const series = new Map();
    const byToken = new Map();
    let files = 0;

    const addEntry = (kind, filePath, extra) => {
      const name = path.basename(filePath);
      const quality = parseQuality(name);
      const size = safeSize(filePath);
      const token = tokenFor(filePath);
      const subtitles = findSubtitles(filePath);
      const entry = {
        kind,
        path: filePath,
        name,
        size,
        token,
        quality,
        subtitles,
        ...extra,
      };
      byToken.set(token, entry);
      for (const sub of subtitles) {
        byToken.set(sub.token, {
          kind: 'subtitle',
          path: sub.path,
          name: sub.name,
          size: sub.size,
          token: sub.token,
        });
      }
      files += 1;
      return entry;
    };

    for (const dir of this.moviesDirs) {
      for (const filePath of walkVideos(dir)) {
        const nfo = collectNfoIds(filePath);
        const imdbIds = [...new Set([...extractImdbIds(filePath), ...nfo.imdbIds])];
        const tmdbIds = [...new Set([...extractTmdbIds(filePath), ...nfo.tmdbIds])];
        const titleYears = extractTitleYears(filePath);
        if (!imdbIds.length && !tmdbIds.length && !titleYears.length) continue;

        const entry = addEntry('movie', filePath, { imdbIds, tmdbIds, titleYears });
        for (const imdbId of imdbIds) pushUnique(moviesByImdb, imdbId, entry);
        for (const tmdbId of tmdbIds) pushUnique(moviesByTmdb, tmdbId, entry);
        for (const item of titleYears) pushUnique(moviesByTitleYear, item.key, entry);
      }
    }

    for (const dir of this.seriesDirs) {
      for (const filePath of walkVideos(dir)) {
        const ids = extractImdbIds(filePath);
        const parsed = parseEpisode(path.basename(filePath));
        if (!ids.length || !parsed) continue;
        const entry = addEntry('series', filePath, {
          imdbIds: ids,
          season: parsed.season,
          episodes: parsed.episodes,
        });
        for (const imdbId of ids) {
          for (const episode of parsed.episodes) {
            pushUnique(series, seriesKey(imdbId, parsed.season, episode), entry);
          }
        }
      }
    }

    for (const list of moviesByImdb.values()) sortEntries(list);
    for (const list of moviesByTmdb.values()) sortEntries(list);
    for (const list of moviesByTitleYear.values()) sortEntries(list);
    for (const list of series.values()) sortEntries(list);

    this.moviesByImdb = moviesByImdb;
    this.moviesByTmdb = moviesByTmdb;
    this.moviesByTitleYear = moviesByTitleYear;
    this.series = series;
    this.byToken = byToken;
    this.lastScan = new Date().toISOString();
    this.stats = {
      movies: new Set([...moviesByTmdb.keys(), ...moviesByImdb.keys(), ...moviesByTitleYear.keys()]).size,
      episodes: series.size,
      files,
      errors: 0,
    };
    return this.stats;
  }

  async find({ type, id }) {
    const parsed = parseStremioId(id);

    if (type === 'movie') {
      const seen = new Set();
      const out = [];
      const add = (list) => {
        for (const entry of list || []) {
          if (seen.has(entry.token)) continue;
          seen.add(entry.token);
          out.push(entry);
        }
      };

      if (parsed.imdbId && parsed.imdbId.startsWith('tt')) add(this.moviesByImdb.get(parsed.imdbId));
      if (parsed.tmdbId) add(this.moviesByTmdb.get(String(parsed.tmdbId)));

      if (parsed.imdbId && parsed.imdbId.startsWith('tt') && this.resolver && !out.length) {
        const meta = await this.resolver.resolveMovie(parsed.imdbId);
        if (meta) {
          if (meta.tmdbId) add(this.moviesByTmdb.get(String(meta.tmdbId)));
          if (meta.name && meta.year) add(this.moviesByTitleYear.get(titleYearKey(meta.name, meta.year)));
        }
      }

      return sortEntries(out);
    }

    if (type === 'series') {
      if (!parsed.imdbId || !parsed.imdbId.startsWith('tt')) return [];
      if (parsed.season == null || parsed.episode == null) return [];
      return this.series.get(seriesKey(parsed.imdbId, parsed.season, parsed.episode)) || [];
    }

    return [];
  }

  resolve(token) {
    return this.byToken.get(token) || null;
  }
}

module.exports = {
  Library,
  extractImdbIds,
  extractTmdbIds,
  extractTitleYears,
  normalizeTitle,
  titleYearKey,
  parseEpisode,
  parseQuality,
  parseStremioId,
  parseNfoIds,
  formatSize,
  tokenFor,
  VIDEO_EXT,
};
