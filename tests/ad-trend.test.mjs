// node --test tests/ad-trend.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/trend.js');
const { html, fillDays, costOf } = globalThis.MM_TREND;

const DATA = { '2026-12-28': [6, 20, 12], '2026-12-30': [5, 0, 0], '2027-01-01': [2, 8, 4] };
const read = (day) => { const [spend, clicks, listens] = DATA[day] || [0, 0, 0]; return { spend, clicks, listens }; };
const days = fillDays('2026-12-28', '2027-01-01', read);
const ui = { picked: null, table: false, pinned: false };

test('every day is there, also the days the ad did not run', () => {
  assert.deepEqual(days.map((d) => d.day), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  assert.equal(days.at(-1).today, true);
  assert.equal(fillDays('2026-01-01', '2026-12-31', read).length, 60);
});

test('a day without clicks or listens has no cost and breaks the line', () => {
  assert.equal(costOf(days[0], 'listens'), 0.5);
  assert.equal(costOf(days[1], 'clicks'), null);
  assert.equal(costOf(days[2], 'clicks'), null);
  const paths = html({ label: 'Ad', nn: '01', on: true, days }, ui).match(/<path d="(M[^"]*)" fill="none"/g);
  assert.equal(paths.length, 2);
  assert.ok(paths.every((p) => (p.match(/M/g) || []).length === 2 && !p.includes('L')));
});

test('shows the last day first and the picked day on demand', () => {
  assert.ok(html({ label: 'Ad', nn: '', on: true, days }, ui).includes('1 Jan, still running'));
  assert.ok(html({ label: 'Ad', nn: '', on: true, days }, { ...ui, picked: 1 }).includes('Did not run'));
});

test('works with one day, no days, no results and a table', () => {
  for (const list of [days.slice(0, 1), [], [{ day: '2026-12-28', spend: 1, clicks: 0, listens: 0 }]]) {
    const out = html({ label: 'Ad', nn: '', on: false, days: list }, ui);
    assert.ok(!/NaN|Infinity|undefined/.test(out));
  }
  assert.equal((html({ label: 'Ad', nn: '', on: true, days }, { ...ui, table: true }).match(/<tr>/g) || []).length, 6);
});

test('escapes the ad name', () => {
  assert.ok(!html({ label: '<img src=x>', nn: '', on: true, days }, ui).includes('<img src=x>'));
});
