import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUCKETS,
  SIZES,
  biteVars,
  bucketFor,
  cacheKey,
  svgUri,
} from './key.ts';

test('a bucket is the smallest raster at least as wide as the drawing on screen', () => {
  assert.equal(bucketFor(44, 1), 96);
  assert.equal(bucketFor(44, 2), 96);
  assert.equal(bucketFor(44, 3), 160);
  assert.equal(bucketFor(120, 2), 256);
  assert.equal(bucketFor(260, 2), 640);
  // Past the largest it stays the largest; a silly ratio counts as 1, and
  // anything past 3 as 3.
  assert.equal(bucketFor(5000, 3), 640);
  assert.equal(bucketFor(90, Number.NaN), 96);
  assert.equal(bucketFor(100, 9), bucketFor(100, 3));
});

test('every size has a bucket, and the buckets rise', () => {
  for (const width of Object.values(SIZES)) {
    for (const dpr of [1, 2, 3])
      assert.ok(BUCKETS.includes(bucketFor(width, dpr)));
  }
  assert.deepEqual(
    [...BUCKETS].sort((a, b) => a - b),
    [...BUCKETS]
  );
});

test('one key per species and bucket', () => {
  assert.equal(cacheKey(1118, 256), '1118@256');
  assert.notEqual(cacheKey(1118, 256), cacheKey(1118, 160));
  assert.notEqual(cacheKey(111, 256), cacheKey(1118, 256));
  const keys = new Set<string>();
  for (let id = 0; id < 1440; id += 37)
    for (const b of BUCKETS) keys.add(cacheKey(id, b));
  assert.equal(keys.size, Math.ceil(1440 / 37) * BUCKETS.length);
});

test('an SVG becomes a data URI an <img> can show', () => {
  const uri = svgUri(
    '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0"/></svg>'
  );
  assert.match(uri, /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  assert.doesNotMatch(uri, /[<>"#]/);
});

test('bite positions are percentages of the drawing box', () => {
  assert.deepEqual(
    biteVars({
      bites: [
        { x: 100, y: 120 },
        { x: 50, y: 24 },
        { x: 200, y: 240 },
      ],
      r: 20,
      top: { x: 0, y: 0 },
      cap: { x0: 0, y0: 0, x1: 200, y1: 240 },
    }),
    {
      '--br': '10.0%',
      '--b1x': '50.0%',
      '--b1y': '50.0%',
      '--b2x': '25.0%',
      '--b2y': '10.0%',
      '--b3x': '100.0%',
      '--b3y': '100.0%',
    }
  );
});

test('on a flat cap each bite sits just outside the outline, and smaller', () => {
  // A lens 150 wide and 30 tall: a bite on its top surface moves up, one at
  // its right rim moves right.
  const shape = {
    bites: [
      { x: 175, y: 75 },
      { x: 150, y: 62 },
      { x: 120, y: 60 },
    ],
    r: 20,
    top: { x: 100, y: 60 },
    cap: { x0: 25, y0: 60, x1: 175, y1: 90 },
  };
  const round = biteVars(shape);
  const flat = biteVars(shape, true);
  const num = (v: Record<string, string>, k: string) => parseFloat(v[k] ?? '');
  assert.ok(num(flat, '--br') < num(round, '--br'));
  assert.ok(num(flat, '--b1x') > num(round, '--b1x'), 'the rim bite moves out');
  assert.ok(num(flat, '--b2y') < num(round, '--b2y'), 'a top bite moves up');
  assert.ok(num(flat, '--b3y') < num(round, '--b3y'));
});
