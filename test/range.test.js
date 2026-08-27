'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { parseRange } = require('../lib/range');

describe('parseRange', () => {
  it('bytes=0-499', () => {
    assert.deepEqual(parseRange('bytes=0-499', 1000), { start: 0, end: 499 });
  });

  it('bytes=500- otvara do kraja', () => {
    assert.deepEqual(parseRange('bytes=500-', 1000), { start: 500, end: 999 });
  });

  it('suffix bytes=-100', () => {
    assert.deepEqual(parseRange('bytes=-100', 1000), { start: 900, end: 999 });
  });

  it('izvan datoteke je false', () => {
    assert.equal(parseRange('bytes=1000-1001', 1000), false);
  });

  it('nema headera je null', () => {
    assert.equal(parseRange(undefined, 1000), null);
  });
});
