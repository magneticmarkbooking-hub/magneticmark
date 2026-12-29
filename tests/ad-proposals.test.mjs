// node --test tests/ad-proposals.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/proposals.js');
const { plan, html, withRanking, WEIGHTS } = globalThis.MM_PROPOSALS;

let id = 0;
const ad = (spend, clicks, listens, extra = {}) => ({ adset_id: String(++id), label: 'Ad ' + id, nn: '01', budget: 5, spend, clicks, listens, europe: 0.7, today: { spend: 0, clicks: 0, listens: 0 }, days: [], ...extra });
const day = (spend, clicks) => ({ spend, clicks, listens: 0 });
const run = (campaignDay, ads, extra = {}) => plan({ day: campaignDay, ads, day1Spend: 100, totalSpend: 200, kept: {}, ...extra });
const codes = (p) => Object.fromEntries(p.off.concat(p.stay).map((x) => [x.adset_id, x.code]));

// Dzien 2 wydania z 2026-12-29 o 10:05: [wydatek, klikniecia, odsluchy, czy Marek wylaczyl]
const DAY_2 = [[8.34, 22, 9, 1], [8.41, 28, 16, 0], [7.39, 20, 6, 1], [9.25, 28, 17, 0], [7.91, 27, 18, 0], [7.83, 28, 16, 0], [8.3, 22, 10, 1], [8.44, 24, 12, 1],
  [8.15, 19, 10, 1], [9.63, 48, 25, 0], [8.4, 31, 15, 0], [8.88, 26, 15, 1], [7.73, 41, 10, 0], [8.46, 27, 17, 0], [8.3, 19, 9, 1], [7.39, 18, 9, 1]];

test('day 2 proposes exactly the ads Marek turned off by hand', () => {
  const ads = DAY_2.map(([s, c, l]) => ad(s, c, l));
  const p = run(2, ads, { day1Spend: 193.57 });
  const expected = ads.filter((_, i) => DAY_2[i][3]).map((x) => x.adset_id).sort();
  assert.deepEqual(p.off.map((x) => x.adset_id).sort(), expected);
  assert.equal(p.budgetBefore, 80);
  assert.equal(p.budgetAfter, 40);
});

test('ranking gives number 1 to the ad with the most listens at the lowest cost', () => {
  const ads = DAY_2.map(([s, c, l]) => ad(s, c, l));
  const p = run(2, ads, { day1Spend: 193.57 });
  assert.deepEqual([p.stay[0].spend, p.stay[0].rank, p.stay[0].places], [9.63, 1, [1, 1, 2, 1]]);
  assert.deepEqual(p.stay.concat(p.off).map((x) => x.rank).sort((a, b) => a - b), ads.map((_, i) => i + 1));
});

test('listens weigh more than clicks and the weights add up to 100', () => {
  assert.equal(Object.values(WEIGHTS).reduce((a, b) => a + b, 0), 100);
  const cheapClicks = { adset_id: 'clicks', spend: 9, clicks: 45, listens: 11 }, listens = { adset_id: 'listens', spend: 9, clicks: 30, listens: 18 };
  assert.deepEqual(withRanking([cheapClicks, listens]).sort((a, b) => a.rank - b.rank).map((x) => x.adset_id), ['listens', 'clicks']);
});

test('a small difference in cost moves the score a little, not a whole place', () => {
  const [a, b, c] = withRanking([[10, 50, 25], [10, 49, 24.9], [10, 25, 12]].map(([spend, clicks, n], i) => ({ adset_id: String(i), spend, clicks, listens: n })));
  assert.equal(a.score, 100);
  assert.ok(b.score > 98 && c.score < 55);
});

test('an ad without clicks or listens gets zero, not an error', () => {
  const [none, some] = withRanking([{ adset_id: 'n', spend: 1, clicks: 0, listens: 0 }, { adset_id: 's', spend: 1, clicks: 1, listens: 0 }]);
  assert.deepEqual([none.score, none.rank, some.rank], [0, 2, 1]);
  assert.ok(Number.isFinite(some.score));
});

test('ranking follows the numbers of the chosen period', () => {
  const week = (a, b) => Object.fromEntries(withRanking([{ adset_id: 'a', ...a }, { adset_id: 'b', ...b }]).map((x) => [x.adset_id, x.rank]));
  const strong = { spend: 20, clicks: 100, listens: 50 }, weak = { spend: 20, clicks: 60, listens: 20 };
  assert.deepEqual(week(strong, weak), { a: 1, b: 2 });
  assert.deepEqual(week(weak, strong), { a: 2, b: 1 });
});

test('day 1 follows the click cost lessons', () => {
  const cases = [[ad(0.3, 0, 0), 'waiting'], [ad(0.62, 0, 0), 'no_click'], [ad(0.9, 2, 0), 'good'], [ad(0.7, 1, 0), 'no_listen'],
    [ad(1.4, 2, 1), 'fewer_listens'], [ad(0.7, 1, 1), 'check_thumb'], [ad(1.2, 1, 1), 'over_1']];
  const p = run(1, cases.map(([a]) => a));
  assert.deepEqual(cases.map(([a]) => codes(p)[a.adset_id]), cases.map(([, code]) => code));
  assert.equal(p.off.length, 4);
});

test('day 1 gives no rank to an ad with under 1 USD spent', () => {
  const lucky = ad(0.3, 2, 2), solid = ad(2, 8, 5), weak = ad(2, 5, 2);
  const p = run(1, [lucky, solid, weak]);
  const row = (x) => p.stay.concat(p.off).find((y) => y.adset_id === x.adset_id);
  assert.deepEqual([row(lucky), row(solid), row(weak)].map((x) => x.rank), [null, 1, 2]);
  assert.ok(html(p, { editing: true, picked: new Set(), showStay: false, busy: false, message: '' }).includes('agp-rank">—<'));
});

test('day 2 of a usual release goes down to 40 USD at most', () => {
  const p = run(2, Array.from({ length: 12 }, (_, i) => ad(5, 20 - i, 10)), { day1Spend: 70 });
  assert.equal(p.budgetAfter, 35);
});

// Dzien 3 wydania, 2026-12-30 o 00:07: [nazwa, wydatek, klikniecia, odsluchy] dnia 1 i dnia 2
const DAY_3 = [['B33', 5.31, 20, 14, 5.88, 26, 11], ['B40', 6.48, 33, 19, 6.28, 37, 17], ['S14', 5.79, 19, 7, 6.56, 29, 17], ['S27', 5.5, 17, 11, 6.07, 24, 10],
  ['S33', 5.38, 18, 10, 6.01, 20, 13], ['S40', 6.26, 20, 12, 6.09, 20, 10], ['S45', 5.11, 24, 7, 5.57, 32, 8], ['S58', 5.7, 16, 9, 5.98, 20, 13]];
const full = (spend, clicks, listens) => ({ spend, clicks, listens });
const withDays = (days, extra = {}) => {
  const all = (key) => days.reduce((s, d) => s + d[key], 0);
  return ad(all('spend'), all('clicks'), all('listens'), { days: days.slice(-3), ...extra });
};

test('day 3 proposes the lowest ads in the ranking, not one from the middle', () => {
  const ads = DAY_3.map(([label, s1, c1, l1, s2, c2, l2]) => withDays([full(s1, c1, l1), full(s2, c2, l2)], { label }));
  const p = run(3, ads, { day1Spend: 193.57, totalSpend: 262.23 });
  assert.deepEqual(p.off.map((x) => [x.label, x.rank]), [['S40', 8], ['S58', 7]]);
  assert.equal(p.budgetAfter, 30);
  // klik 0,3005 pokazuje sie jako 0,30, wiec nie jest powyzej granicy
  assert.equal(p.stay.find((x) => x.label === 'S33').reason, 'Higher in the ranking');
  assert.ok(html(p, { editing: false, picked: new Set(), showStay: true, busy: false, message: '' }).includes('2 of 8 ads: click over $0.30 since start. So the 2 lowest ads in the ranking should go.'));
});

test('day 3 keeps 20 USD a day', () => {
  const bad = () => withDays([full(5, 15, 10), full(5, 15, 10)]);
  const p = run(3, [withDays([full(5, 25, 12), full(5, 25, 13)]), bad(), bad(), bad(), bad(), bad()]);
  assert.equal(p.budgetAfter, 20);
  assert.equal(p.stay.filter((x) => x.code === 'minimum').length, 3);
});

test('from day 3 every proposed ad ranks below every ad that stays', () => {
  let seed = 7;
  const random = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (seed % (to - from + 1)); };
  let proposed = 0;
  for (let round = 0; round < 400; round++) {
    const day = 3 + (round % 6);
    const ads = Array.from({ length: random(5, 8) }, () => withDays(Array.from({ length: Math.min(3, day - 1) }, () => { const c = random(8, 30); return full(5, c, random(0, c)); }), { budget: [5, 5, 10, 15][random(0, 3)] }));
    const p = run(day, ads);
    proposed += p.off.length;
    const stays = p.stay.filter((x) => x.code !== 'super').map((x) => x.rank);
    p.off.forEach((x) => assert.ok(stays.every((rank) => rank < x.rank), `day ${day}: #${x.rank} is off, but a lower ad stays`));
  }
  assert.ok(proposed > 100);
});

test('from day 4 an expensive ad high in the ranking stays and the lowest one goes', () => {
  const same = (s, c, l) => [full(s, c, l), full(s, c, l), full(s, c, l)];
  const good = Array.from({ length: 4 }, () => withDays(same(5, 25, 12)));
  const expensive = withDays(same(5, 15, 14)), lowest = withDays(same(5, 18, 3));
  const p = run(8, good.concat(expensive, lowest));
  assert.deepEqual(p.off.map((x) => x.adset_id), [lowest.adset_id]);
  assert.equal(p.stay.find((x) => x.adset_id === expensive.adset_id).reason, 'Higher in the ranking, but click over $0.30 for 3 days in a row');
});

test('from day 4 the ranking uses the last 3 full days, not the good start', () => {
  const week = (s, c, l) => [full(s, c, l), full(s, c, l), full(s, c, l)];
  const steady = Array.from({ length: 4 }, () => withDays(week(5, 20, 9)));
  const faded = ad(100, 600, 350, { label: 'Faded', days: week(5, 8, 3) });
  const p = run(12, steady.concat(faded));
  assert.deepEqual(p.off.map((x) => [x.label, x.rank, x.spend, x.clicks]), [['Faded', 5, 15, 24]]);
  assert.ok(p.off[0].warning.includes('more expensive'));
  assert.ok(html(p, { editing: false, picked: new Set(), showStay: false, busy: false, message: '' }).includes('Ranking from the last 3 full days'));
});

test('an ad without full days is new: no rank and never proposed', () => {
  const week = [full(5, 10, 3), full(5, 10, 3), full(5, 10, 3)];
  const fresh = ad(3, 1, 0, { label: 'Fresh', days: [full(0, 0, 0), full(0, 0, 0), full(3, 1, 0)] });
  const p = run(10, [fresh].concat(Array.from({ length: 6 }, () => withDays(week))));
  const row = p.stay.find((x) => x.label === 'Fresh');
  assert.deepEqual([row.code, row.rank], ['new', null]);
  assert.equal(p.budgetBefore, 35);
  assert.ok(html(p, { editing: true, picked: new Set(), showStay: false, busy: false, message: '' }).includes('>New</strong>'));
});

test('a raised budget does not let a lower ad stay instead of a higher one', () => {
  const ads = [[15, 40], [15, 35], [15, 30], [5, 25]].map(([budget, n]) => withDays([full(5, n, n / 5), full(5, n, n / 5)], { budget, label: String(n) }));
  [2, 3].forEach((day) => assert.deepEqual(run(day, ads).off.map((x) => x.label), ['25', '30']));
});

test('after the campaign plan the box still shows numbers since start', () => {
  const p = run(30, [ad(50, 250, 100, { days: [full(5, 25, 9), full(5, 25, 9), full(5, 25, 9)] })]);
  assert.deepEqual([p.recent, p.off.concat(p.stay)[0].spend], [false, 50]);
});

test('one decision a day from day 3', () => {
  const ads = Array.from({ length: 6 }, () => withDays([full(5, 10, 3), full(5, 10, 3)]));
  assert.equal(run(3, ads).off.length, 2);
  const after = run(3, ads, { decidedToday: true });
  assert.equal(after.off.length, 0);
  assert.equal(after.why, 'You already decided today. The next proposal comes tomorrow.');
});

test('from day 4 one or two bad days are not enough', () => {
  const keep = Array.from({ length: 4 }, () => ad(20, 100, 50, { days: [day(5, 25), day(5, 25), day(5, 25)] }));
  const twoBad = ad(20, 90, 40, { days: [day(5, 25), day(5, 10), day(5, 10)] });
  const threeBad = ad(20, 60, 30, { days: [day(5, 10), day(5, 12), day(5, 0)] });
  const superAd = ad(15, 100, 60, { days: [day(5, 10), day(5, 12), day(5, 10)] });
  const p = run(9, keep.concat(twoBad, threeBad, superAd));
  assert.deepEqual(p.off.map((x) => x.adset_id), [threeBad.adset_id]);
});

test('a click that got more expensive is only a warning with the number of times', () => {
  const was = { today: { spend: 0, clicks: 0, listens: 0 } };
  const expensive = ad(115, 840, 400, { ...was, days: [day(5, 13), day(5, 14), day(5, 13)] });
  const cheap = ad(115, 1000, 400, { ...was, days: [day(5, 30), day(5, 30), day(5, 30)] });
  const silent = ad(115, 800, 400, { ...was, days: [day(5, 0), day(5, 0), day(5, 0)] });
  const steady = ad(115, 400, 200, { ...was, days: [day(5, 17), day(5, 17), day(5, 17)] });
  const p = run(23, [expensive, cheap, silent, steady]);
  const warning = Object.fromEntries(p.stay.concat(p.off).map((x) => [x.adset_id, x.warning]));
  assert.equal(p.off.length, 0);
  assert.equal(warning[expensive.adset_id], 'click is 3.0x more expensive, $0.38 in the last 3 days, $0.13 before');
  assert.equal(warning[cheap.adset_id], '');
  assert.equal(warning[silent.adset_id], 'no click in the last 3 days, $15.00 spent');
  assert.equal(warning[steady.adset_id], '');
  const box = html(p, { editing: false, picked: new Set(), showStay: false, busy: false, message: '' });
  assert.ok(box.includes('Nothing to turn off') && box.includes('3.0x more expensive'));
});

test('no price warning before there is something to compare', () => {
  assert.equal(run(4, [ad(15, 40, 20, { days: [day(5, 20), day(5, 10), day(5, 10)] })]).stay[0].warning, '');
});

test('from day 4 a raised budget over 40 USD is not cut', () => {
  assert.equal(run(6, Array.from({ length: 12 }, () => ad(20, 100, 50, { days: [day(5, 25), day(5, 25), day(5, 25)] }))).off.length, 0);
});

test('after the plan only clicks at 0.15 USD or less keep running', () => {
  const cheap = ad(50, 400, 200, { days: [day(5, 40), day(5, 38), day(5, 35)] });
  const normal = ad(50, 250, 100, { days: [day(5, 25), day(5, 25), day(5, 25)] });
  assert.deepEqual(run(30, [cheap, normal]).off.map((x) => x.adset_id), [normal.adset_id]);
  assert.deepEqual(run(20, [cheap, normal], { totalSpend: 1001 }).off.map((x) => x.adset_id), [normal.adset_id]);
});

test('an ad kept today does not come back for the same reason, but does for a new one', () => {
  const one = ad(0.7, 1, 0);
  assert.equal(run(1, [one], { kept: { [one.adset_id]: 'no_listen' } }).off.length, 0);
  assert.equal(run(1, [{ ...one, spend: 1.2 }], { kept: { [one.adset_id]: 'no_listen' } }).off.length, 1);
});

test('names are escaped in the box', () => {
  const p = run(1, [{ ...ad(1.2, 1, 1), label: '<img src=x onerror=1>' }]);
  const box = html(p, { editing: true, picked: new Set(), showStay: true, busy: false, message: '<b>' });
  assert.ok(!box.includes('<img src=x'));
  assert.ok(box.includes('Keep all ads on'));
});
