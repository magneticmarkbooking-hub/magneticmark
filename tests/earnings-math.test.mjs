// node --test tests/earnings-math.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../allstats/earnings-math.js';

const M = globalThis.MMEarnings;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.01, `${actual} != ${expected}`);
const PENDING = [
  { month: '2026-10', streams: 1000, amount: 5000, complete: true, expected: '2026-12-27' },
  { month: '2026-11', streams: 1000, amount: 5500, complete: true, expected: '2027-01-26' },
  { month: '2026-12', streams: 800, amount: 4000, complete: false, expected: '2027-02-26' },
];
const INPUT = { pending: PENDING, balance: 21, ytLastMonth: '2026-10', lastDay: '2026-12-23', ytDay: () => 10, otherDaily: 1, today: '2026-12-25' };

test('pairs each Spotify month with YouTube of the following month, only up to the last day with data', () => {
  const { lines, ready, total } = M.upcomingPayouts(INPUT);
  assert.equal(ready, null);
  assert.deepEqual(lines.map((l) => [l.month, l.ytMonth, l.youtube, l.other, l.complete]), [
    ['2026-10', '2026-11', 300, 30, true],
    ['2026-11', '2026-12', 230, 23, false],
    ['2026-12', '2027-01', 0, 0, false],
  ]);
  near(lines[0].total, 5000 + 300 + 30 + 21);
  near(total, 5351 + 5753 + 4000);
});

test('expects the October payout in the bank in January 2027', () => {
  assert.equal(M.upcomingPayouts(INPUT).lines[0].bank, '2027-01-05');
});

test('moves an overdue posting to today', () => {
  const [first] = M.upcomingPayouts({ ...INPUT, today: '2026-12-30' }).lines;
  assert.equal(first.expected, '2026-12-30');
  assert.equal(first.bank, '2027-01-08');
});

test('shows a posted balance as ready to withdraw and does not count it twice', () => {
  const { ready, lines, total } = M.upcomingPayouts({ ...INPUT, pending: PENDING.slice(1), ytLastMonth: '2026-11', balance: 10000 });
  assert.equal(ready.total, 10000);
  assert.equal(lines[0].balance, 0);
  assert.equal(lines[0].youtube, 230);
  near(total, 10000 + 5753 + 4000);
});

test('adds older unposted YouTube months to the first payout', () => {
  const { lines } = M.upcomingPayouts({ ...INPUT, ytLastMonth: '2026-09' });
  assert.equal(lines[0].youtube, (31 + 30) * 10);
  assert.equal(lines[1].youtube, 230);
});

test('works without any DistroKid file', () => {
  const { lines, total } = M.upcomingPayouts({ ...INPUT, ytLastMonth: null, lastDay: null, balance: 0 });
  assert.equal(lines[0].youtube, 0);
  near(total, 14500);
});

const WITHDRAWALS = [
  { withdrawn_on: '2026-10-30', amount_usd: 100 }, { withdrawn_on: '2026-12-04', amount_usd: 300, bank_date: '2026-12-09' }, { withdrawn_on: '2026-10-06', amount_usd: 50 },
];
const POSTINGS = [{ inserted: '2026-10-28', spotify: 90 }, { inserted: '2026-11-27', spotify: 180 }, { inserted: '2026-12-04', spotify: 7 }];

test('splits every paid payout into Spotify and the rest', () => {
  assert.deepEqual(M.paidPayouts(WITHDRAWALS, POSTINGS).map((r) => [r.bank, r.isBankExact, r.spotify, r.rest]), [
    ['2026-10-08', false, 0, 50], ['2026-11-03', false, 90, 10], ['2026-12-09', true, 180, 120],
  ]);
});

test('labels money by the month it reaches the bank, not by the month of streams', () => {
  const next = M.upcomingPayouts(INPUT);
  const { expected, received } = M.payoutMonths({ ...next, paid: M.paidPayouts(WITHDRAWALS, POSTINGS), paidMonths: 2 });
  assert.deepEqual(expected.map((m) => [m.month, m.total, m.isGrowing]), [['2027-01', 5351, false], ['2027-02', 5753, true], ['2027-03', 4000, true]]);
  assert.deepEqual(received.map((m) => [m.month, m.total, m.isBankExact]), [['2026-12', 300, true], ['2026-11', 100, false]]);
});

test('adds up a ready balance and a payout that land in the same month', () => {
  const next = M.upcomingPayouts({ ...INPUT, balance: 700, balanceSpotify: 200 });
  const [january] = M.payoutMonths({ ...next, paid: [], paidMonths: 3 }).expected;
  near(january.total, 700 + 5330);
  near(january.spotify, 5200);
  near(january.rest, 500 + 330);
  assert.equal(january.banks.length, 2);
  assert.equal(january.readyTotal, 700);
});

test('applies the tax scale: zero to 30 000, 12% to 120 000, 32% above', () => {
  assert.equal(M.taxScale(30000), 0);
  near(M.taxScale(120000), 10800);
  near(M.taxScale(150000), 20400);
});

test('caps author costs at 120 000', () => {
  const r = M.yearTax({ musicPln: 300000, usTaxPln: 1000, inputs: {} });
  assert.equal(r.costs, 120000);
  assert.equal(r.isCostLimit, true);
  near(r.tax, 10800 + 60000 * 0.32);
  near(r.due, 10800 + 19200 - 1000);
});

test('separates the tax caused by music from employment tax', () => {
  const r = M.yearTax({ musicPln: 100000, usTaxPln: 0, inputs: { employment_income: 60000, employment_tax_paid: 3600 } });
  near(r.tax, 110000 * 0.12 - 3600);
  near(r.musicTax, 6000);
  near(r.due, 6000);
});

test('counts joint settlement as twice the tax on half of the income', () => {
  const r = M.yearTax({ musicPln: 200000, usTaxPln: 0, inputs: { joint: true, spouse_income: 40000, spouse_tax_paid: 1200 } });
  near(r.tax, 2 * (70000 * 0.12 - 3600));
  near(r.due, r.tax - 1200);
});

test('never refunds US tax above the Polish tax on music', () => {
  const small = M.yearTax({ musicPln: 50000, usTaxPln: 195, inputs: {} });
  assert.equal(small.tax, 0);
  assert.equal(small.due, 0);
  const withJob = M.yearTax({ musicPln: 20000, usTaxPln: 5000, inputs: { employment_income: 90000 } });
  near(withJob.usTax, withJob.tax * 0.1);
});

test('treats a month with only its first cents or a correction as not posted yet', () => {
  assert.deepEqual(M.postedMonths({ '2026-10': 3167, '2026-09': 2783, '2026-11': 5 }), ['2026-09', '2026-10']);
  assert.deepEqual(M.postedMonths({ '2026-06': 2316, '2026-07': -587 }), ['2026-06']);
  assert.deepEqual(M.postedMonths({ '2026-08': 257, '2026-09': 2783 }), ['2026-08', '2026-09']);
  assert.deepEqual(M.postedMonths({ '2026-08': 257 }), ['2026-08']);
  assert.deepEqual(M.postedMonths({}), []);
});

test('takes the already posted part of an open YouTube month off the estimate', () => {
  const base = { ...INPUT, balance: 200 };
  const partial = M.upcomingPayouts({ ...base, ytPartial: { '2026-11': 100 } });
  assert.deepEqual(partial.lines.map((l) => l.youtube), [200, 230, 0]);
  near(partial.total, M.upcomingPayouts(base).total - 100);
  assert.equal(M.upcomingPayouts({ ...base, ytPartial: { '2026-11': 999 } }).lines[0].youtube, 0);
});
