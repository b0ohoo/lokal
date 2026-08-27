'use strict';

const fs = require('fs');
const path = require('path');

const MIME = {
  '.mkv': 'video/x-matroska',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.mov': 'video/quicktime',
  '.wmv': 'video/x-ms-wmv',
  '.ts': 'video/mp2t',
  '.m2ts': 'video/mp2t',
  '.srt': 'application/x-subrip',
  '.vtt': 'text/vtt',
  '.ass': 'text/x-ssa',
  '.ssa': 'text/x-ssa',
  '.sub': 'text/plain',
};

function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

function parseRange(header, size) {
  if (!header) return null;
  const m = /^bytes=(\d*)-(\d*)$/i.exec(String(header).trim());
  if (!m) return false;

  let start;
  let end;
  if (m[1] === '' && m[2] !== '') {
    const suffix = Number.parseInt(m[2], 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return false;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number.parseInt(m[1], 10);
    end = m[2] === '' ? size - 1 : Number.parseInt(m[2], 10);
  }

  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || start > end) {
    return false;
  }
  return { start, end: Math.min(end, size - 1) };
}

function setCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  res.setHeader(
    'Access-Control-Expose-Headers',
    'Accept-Ranges, Content-Range, Content-Length, Content-Type',
  );
}

function sendFile(req, res, filePath, downloadName) {
  setCors(res);

  let stat;
  try {
    stat = fs.statSync(filePath);
  } catch {
    res.status(404).end('Not found');
    return;
  }
  if (!stat.isFile()) {
    res.status(404).end('Not found');
    return;
  }

  const size = stat.size;
  const type = mimeFor(filePath);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', type);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  if (downloadName) {
    res.setHeader('Content-Disposition', `inline; filename="${downloadName.replace(/"/g, '')}"`);
  }

  const range = parseRange(req.headers.range, size);
  if (req.headers.range && range === false) {
    res.setHeader('Content-Range', `bytes */${size}`);
    res.status(416).end();
    return;
  }

  const start = range ? range.start : 0;
  const end = range ? range.end : size - 1;
  const chunkSize = size === 0 ? 0 : end - start + 1;

  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  } else {
    res.status(200);
  }
  res.setHeader('Content-Length', chunkSize);

  if (req.method === 'HEAD') {
    res.end();
    return;
  }

  if (size === 0) {
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath, { start, end });
  stream.on('error', () => {
    if (!res.headersSent) res.status(500);
    res.end();
  });
  stream.pipe(res);
}

module.exports = { sendFile, parseRange, mimeFor, setCors };
