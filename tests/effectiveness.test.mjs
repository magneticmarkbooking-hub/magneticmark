// node --test tests/effectiveness.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../allstats/effectiveness.js';

const E = globalThis.MMEffect;
const HIT_A = { streams: [100, 100, 100], saves: [10, 10, 10] };
const HIT_B = { streams: [300, 300, 300], saves: [30, 30, 30] };

test('100% means the same pace as the average of the hits on the same day', () => {
  assert.deepEqual(E.pace({ streams: [200, 200], saves: [20, 20] }, [HIT_A, HIT_B]), [100, 100]);
});

test('counts streams and saves equally and adds the days up', () => {
  // dzien 1: streamy 50%, zapisy 100%; dzien 2 lacznie: streamy 100%, zapisy 50%
  assert.deepEqual(E.pace({ streams: [100, 300], saves: [20, 0] }, [HIT_A, HIT_B]), [75, 75]);
});

test('has one point for every day with data, at most 28', () => {
  const long = { streams: Array(40).fill(1), saves: Array(40).fill(1) };
  assert.equal(E.pace(long, [long]).length, 28);
  assert.deepEqual(E.pace({ streams: [], saves: [] }, [HIT_A]), []);
});

test('a day without any hit to compare with ends the line instead of inventing a number', () => {
  assert.deepEqual(E.pace({ streams: [200, 200, 200, 200], saves: [20, 20, 20, 20] }, [HIT_A, HIT_B]).length, 3);
  assert.deepEqual(E.pace({ streams: [5], saves: [5] }, []), []);
});

test('sums the tracks of one release by day and fills a missing day with zero', () => {
  const rows = [
    { day: '2026-09-28', streams: 10, saves: 1 }, { day: '2026-09-28', streams: 5, saves: 2 },
    { day: '2026-09-30', streams: 7, saves: 0 },
  ];
  assert.deepEqual(E.daily(rows, '2026-09-28'), { streams: [15, 0, 7], saves: [3, 0, 0] });
  assert.deepEqual(E.daily([], '2026-09-28'), { streams: [], saves: [] });
});

test('compares streams only with the ad money of the same days', () => {
  const rows = [{ day: '2026-12-28', spend_usd: '100' }, { day: '2026-12-30', spend_usd: 20 }, { day: '2026-12-31', spend_usd: 30 }, { day: '2027-01-01', spend_usd: 15 }];
  assert.equal(E.spendFor(rows, '2026-12-28', 3), 120);
  assert.equal(E.spendFor(rows, '2026-12-28', 0), 0);
});

test('puts the result into words', () => {
  assert.equal(E.verdict(104), 'on the pace of your hits');
  assert.equal(E.verdict(70), 'behind your hits');
  assert.equal(E.verdict(20), 'far behind your hits');
});

test('asks the server only in the form it accepts', () => {
  const song = { slug: 'a', released: '2026-12-28' };
  [E.songsPath(), E.tracksPath(), E.dailyPath('abc', song), E.spendPath(song)].forEach((path) => {
    new URL(path, 'https://x.test/').searchParams.forEach((value, key) => assert.ok(!key.includes('.') && !/[()]/.test(key + value), `${key}=${value}`));
  });
  assert.match(E.dailyPath('abc', song), /day=gte\.2026-12-28&day=lte\.2027-01-24/);
});
