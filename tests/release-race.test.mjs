// node --test tests/release-race.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../allstats/release-race.js';

const R = globalThis.MMRace;
const SONGS = [
  { slug: 'old', title: 'Old', released: '2024-01-01' },
  { slug: 'a', title: 'Song A', released: '2026-10-01' },
  { slug: 'b', title: 'Song B', released: '2026-12-28' },
  { slug: 'next', title: 'Next', released: '2027-01-25' },
  { slug: 'none', title: 'No date', released: null },
];
const ROWS = [
  { slug: 'a', day: '2026-09-30', streams: 5 },
  { slug: 'a', day: '2026-10-01', streams: 10 },
  { slug: 'a', day: '2026-10-03', streams: 30 },
  { slug: 'b', day: '2026-12-28', streams: 7 },
  { slug: 'b', day: '2026-12-29', streams: 8 },
];

test('counts days from the release and fills a missing day with zero', () => {
  const list = R.series(ROWS, SONGS, '2026-01-01');
  assert.deepEqual(list.find((s) => s.slug === 'a').values, [10, 0, 30]);
  assert.deepEqual(list.find((s) => s.slug === 'b').values, [7, 8]);
});

test('puts the newest release first and leaves out songs without streams or too old', () => {
  assert.deepEqual(R.series(ROWS, SONGS, '2026-01-01').map((s) => s.slug), ['b', 'a']);
});

// worker.js (isSimpleQuery) odrzuca nawiasy i kropki w nazwach: takie zapytanie dziala lokalnie, a na stronie daje blad 400
test('asks the server only in the form it accepts', () => {
  [R.songsPath(), R.streamsPath({ slug: 'a', released: '2026-10-01' })].forEach((path) => {
    new URL(path, 'https://x.test/').searchParams.forEach((value, key) => {
      assert.ok(!key.includes('.') && !/[()]/.test(key + value), `${key}=${value}`);
    });
  });
});

test('adds up streams for the total view', () => {
  assert.deepEqual(R.cumulative([10, 0, 30]), [10, 10, 40]);
});

test('averages the last seven days and uses what is there at the start', () => {
  assert.deepEqual(R.average7([7, 14, 21]), [7, 10.5, 14]);
  assert.equal(R.average7([0, 0, 0, 0, 0, 0, 0, 7])[7], 1);
});

test('compares week 3 with week 2 only when both weeks are complete', () => {
  const grow = [...Array(7).fill(1), ...Array(7).fill(10), ...Array(7).fill(15)];
  assert.ok(Math.abs(R.week3Change(grow) - 0.5) < 1e-9);
  assert.equal(R.week3Change(grow.slice(0, 20)), null);
  assert.equal(R.week3Change(Array(21).fill(0)), null);
});

test('sums the first days or gives null before they are complete', () => {
  assert.equal(R.firstDays([1, 2, 3], 3), 6);
  assert.equal(R.firstDays([1, 2, 3], 7), null);
});

test('a picked line keeps its colour when another one is removed', () => {
  let picked = R.toggle(R.toggle(R.toggle({}, 'a'), 'b'), 'c');
  const colorC = picked.c;
  picked = R.toggle(picked, 'b');
  assert.equal(picked.c, colorC);
  assert.equal(picked.b, undefined);
  assert.equal(R.toggle(picked, 'd').d, 1);
});

test('does not pick more lines than there are colours', () => {
  const full = ['a', 'b', 'c', 'd', 'e'].reduce((p, s) => R.toggle(p, s), {});
  assert.deepEqual(R.toggle(full, 'f'), full);
});

test('keeps end labels apart without changing their order', () => {
  const y = R.spread([100, 102, 104], 14, 10, 200);
  assert.ok(y[1] - y[0] >= 14 && y[2] - y[1] >= 14);
  const low = R.spread([195, 199], 14, 10, 200);
  assert.ok(low[1] <= 200 && low[1] - low[0] >= 14);
});
