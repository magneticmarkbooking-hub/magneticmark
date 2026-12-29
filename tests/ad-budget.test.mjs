// node --test tests/ad-budget.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/budget.js');
await import('../fadetheworldaway/stats/calendar.js');
const { plan, html, message } = globalThis.MM_BUDGET;
const ads = (n, budget = 5, spentToday = 4) => Array.from({ length: n }, () => ({ budget, spentToday }));
const run = (extra) => plan({ total: 1000, days: 28, day1: '2026-12-28', today: '2026-12-29', spent: 249, ads: ads(8), ...extra });

test('too fast: says when the money ends and the even daily amount', () => {
  const p = run();
  assert.deepEqual([p.day, p.lastDay, p.daysLeft, p.rate, p.state, p.endDay, p.daysEarly], [2, '2027-01-24', 26, 40, 'fast', '2027-01-17', 7]);
  assert.equal(p.even.toFixed(2), ((1000 - 249 - 8) / 26).toFixed(2));
  assert.ok(message(p).includes('17 Jan') && message(p).includes('7 days early') && message(p).includes('$28.58'));
});

test('too slow: says how much stays unspent', () => {
  const p = run({ ads: ads(3) });
  assert.equal(p.state, 'slow');
  assert.equal(Math.round(p.unspent), Math.round(1000 - 249 - 3 - 15 * 26));
});

test('close to the plan is on track', () => {
  assert.equal(run({ ads: ads(6, 5, 5) }).state, 'even');
});

test('before the start, stopped, finished and spent campaigns', () => {
  assert.equal(run({ today: '2026-12-20', spent: 0 }).state, 'before');
  assert.ok(message(run({ today: '2026-12-20', spent: 0 })).includes('28 Dec'));
  assert.equal(run({ ads: [] }).state, 'stopped');
  assert.equal(run({ today: '2027-01-24' }).state, 'done');
  assert.equal(run({ today: '2027-02-10' }).state, 'done');
  assert.equal(run({ spent: 1200 }).state, 'done');
  for (const extra of [{}, { ads: [] }, { today: '2026-12-20', spent: 0 }, { today: '2027-02-10' }, { spent: 1200 }]) assert.ok(!/NaN|Infinity|undefined/.test(html(run(extra))));
});

test('calendar still marks days and a range after the move', () => {
  const days = { '2026-12-28': { spend: 193.57, clicks: 420 }, '2026-12-29': { spend: 50, clicks: 0 }, '2026-12-30': { spend: 40, clicks: 100 } };
  const out = globalThis.MM_CALENDAR.html({ days, from: '2026-12-28', to: '2026-12-30', month: null, range: true, rangeStart: null });
  assert.equal((out.match(/ag-day active/g) || []).length, 2);
  assert.equal((out.match(/ag-day ag-in/g) || []).length, 1);
  assert.ok(out.includes('December 2026') && out.includes('no clicks') && out.includes('$0.46'));
  assert.equal(globalThis.MM_CALENDAR.shiftMonth('2026-12', 1), '2027-01');
});
