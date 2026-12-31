// node --test tests/ad-proposals.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/ad-rules.js');
await import('../fadetheworldaway/stats/proposals.js');
const { plan, html, saveLabel, withRanking, WEIGHTS } = globalThis.MM_PROPOSALS;

let id = 0;
const ad = (spend, clicks, listens, extra = {}) => ({ adset_id: String(++id), label: 'Ad ' + id, nn: '01', budget: 5, spend, clicks, listens, europe: 0.7, today: { spend: 0, clicks: 0, listens: 0 }, days: [], ...extra });
const day = (spend, clicks) => ({ spend, clicks, listens: 0 });
const run = (campaignDay, ads, extra = {}) => plan({ day: campaignDay, ads, day1Spend: 100, totalSpend: 200, kept: {}, ...extra });
const codes = (p) => Object.fromEntries(p.off.concat(p.stay).map((x) => [x.adset_id, x.code]));

// Dzien 2 wydania z 2026-12-29 o 10:05: [wydatek, klikniecia, odsluchy, czy Marek wylaczyl]
const DAY_2 = [[8.34, 22, 9, 1], [8.41, 28, 16, 0], [7.39, 20, 6, 1], [9.25, 28, 17, 0], [7.91, 27, 18, 0], [7.83, 28, 16, 0], [8.3, 22, 10, 1], [8.44, 24, 12, 1],
  [8.15, 19, 10, 1], [9.63, 48, 25, 0], [8.4, 31, 15, 0], [8.88, 26, 15, 1], [7.73, 41, 10, 0], [8.46, 27, 17, 0], [8.3, 19, 9, 1], [7.39, 18, 9, 1]];

test('the ranking puts at the bottom exactly the ads Marek turned off by hand on day 2', () => {
  const ads = DAY_2.map(([s, c, l]) => ad(s, c, l));
  const bottom = withRanking(ads).filter((x) => x.rank > 8).map((x) => x.adset_id).sort();
  assert.deepEqual(bottom, ads.filter((_, i) => DAY_2[i][3]).map((x) => x.adset_id).sort());
});

// kazda reklama: zadane 5 USD, dzis wydane 2, zostaja 3
const manyAds = (count) => Array.from({ length: count }, (_, i) => { const d = full(5, 32 - i / 2, 16 - i / 4); return withDays([d, d, d], { today: { spend: 2, clicks: 8, listens: 4 } }); });

test('day 2 spends up to 100 USD and day 3 up to 50, counted from the money really spent', () => {
  const day2 = run(2, manyAds(40), { day1Spend: 260, spentToday: 40 });
  assert.deepEqual([day2.stay.length, day2.todayEnd], [20, 100]);   // wydane 40 plus 20 razy 3 USD
  assert.equal(run(2, manyAds(40), { day1Spend: 150, spentToday: 40 }).todayEnd <= 75, true);
  const day3 = run(3, manyAds(20), { spentToday: 14, pace: 28 });
  assert.deepEqual([day3.stay.length, day3.todayEnd], [12, 50]);
});

test('late in the evening enough ads stay for the next day', () => {
  assert.equal(run(2, manyAds(40), { day1Spend: 260, spentToday: 130, hour: 22 }).budgetAfter, 50);
  assert.equal(run(3, manyAds(20), { spentToday: 90, pace: 28, hour: 22 }).budgetAfter, 30);
});

test('from day 4 the daily budgets go down to the plan', () => {
  const p = run(4, manyAds(30), { pace: 28, hour: 20 });
  assert.equal(p.budgetAfter, 25);   // plan 28: zejscie do 25, nastepne dni po 5 USD dla numeru 1
  assert.ok(p.off.length > 20);
});

test('ranking gives number 1 to the ad with the most listens at the lowest cost', () => {
  const ads = DAY_2.map(([s, c, l]) => ad(s, c, l));
  const p = run(2, ads, { day1Spend: 193.57 });
  assert.equal(p.off.length, 0);   // 80 USD dziennie miesci sie w planie na dzien 2
  assert.deepEqual([p.stay[0].spend, p.stay[0].rank, p.stay[0].places], [9.63, 1, [1, 2]]);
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
  assert.ok(b.score > 98 && c.score < 70);
});

test('an ad without clicks or listens is last, without an error', () => {
  const [none, some] = withRanking([{ adset_id: 'n', spend: 1, clicks: 0, listens: 0 }, { adset_id: 's', spend: 1, clicks: 1, listens: 0 }]);
  assert.deepEqual([none.rank, some.rank], [2, 1]);
  assert.ok(Number.isFinite(none.score) && none.score < some.score);
  assert.deepEqual(withRanking([{ adset_id: 'n', spend: 1, clicks: 0, listens: 0 }]).map((x) => [x.score, x.rank]), [[0, 1]]);
});

test('ranking follows the numbers of the chosen period', () => {
  const week = (a, b) => Object.fromEntries(withRanking([{ adset_id: 'a', ...a }, { adset_id: 'b', ...b }]).map((x) => [x.adset_id, x.rank]));
  const strong = { spend: 20, clicks: 100, listens: 50 }, weak = { spend: 20, clicks: 60, listens: 20 };
  assert.deepEqual(week(strong, weak), { a: 1, b: 2 });
  assert.deepEqual(week(weak, strong), { a: 2, b: 1 });
});

test('day 1 follows the click cost lessons', () => {
  const q = (quiet) => ({ quiet });
  const cases = [[ad(0.3, 0, 0), 'waiting'], [ad(0.62, 0, 0), 'no_click'], [ad(0.9, 2, 0, q(90)), 'good'], [ad(1.2, 2, 0, q(90)), 'close'],
    [ad(0.7, 1, 0, q(29)), 'watch'], [ad(0.7, 1, 0, q(31)), 'quiet'], [ad(1.4, 2, 1, q(45)), 'quiet'], [ad(0.7, 1, 1, q(45)), 'watch'],
    [ad(0.7, 1, 1, q(61)), 'quiet_equal'], [ad(0.7, 1, 0), 'watch'], [ad(1.2, 1, 1, q(1)), 'over_1']];
  const good = Array.from({ length: 8 }, () => ad(2, 10, 5, q(5)));
  const p = run(1, good.concat(cases.map(([a]) => a)));
  assert.deepEqual(cases.map(([a]) => codes(p)[a.adset_id]), cases.map(([, code]) => code));
  assert.equal(p.off.length, 5);
});

test('day 1 spends about 200 USD, but never on an ad without a click', () => {
  const weak = Array.from({ length: 10 }, (_, i) => ad(0.7 + i / 100, 1, 0, { quiet: 90 })), silent = ad(0.6, 0, 0);
  const p = run(1, weak.concat(silent), { totalSpend: 180 });
  assert.deepEqual([p.stay.length, p.stay.every((x) => x.code === 'minimum')], [4, true]);   // 180 plus 4 razy 5 USD
  assert.equal(p.off.find((x) => x.adset_id === silent.adset_id).code, 'no_click');
  assert.equal(run(1, weak.concat(silent), { totalSpend: 210 }).stay.length, 0);
});

test('day 1 does not go over 300 USD, counted from the money really spent', () => {
  const many = Array.from({ length: 30 }, (_, i) => ad(2, 10 + i, 6, { today: { spend: 2, clicks: 10, listens: 6 } }));   // zadane 5, wydane 2, zostaja 3
  assert.equal(run(1, many, { totalSpend: 195 }).off.length, 0);
  const p = run(1, many, { totalSpend: 240 });
  assert.deepEqual([p.off.length, p.off[0].code, p.off[0].rank, p.todayEnd], [10, 'day1_max', 30, 300]);
});

test('day 1 pauses clicks without listens, unless listens are missing everywhere', () => {
  const good = Array.from({ length: 8 }, () => ad(2, 10, 5, { quiet: 5 })), few = (c, l, quiet = 20) => ad(2, c, l, { quiet });
  const off = (x, others = good) => run(1, others.concat(x)).off.map((y) => y.code);
  assert.deepEqual([off(few(5, 1)), off(few(4, 1)), off(few(5, 0))], [['few_listens'], ['few_listens'], ['few_listens']]);
  assert.deepEqual([off(few(5, 2)), off(few(5, 1, 10))], [[], []]);
  assert.deepEqual(off(few(5, 0), good.map((x) => ({ ...x, listens: 0, quiet: 90 }))), []);
});

test('day 1 ranks an ad from its first cent', () => {
  const nothing = ad(0, 0, 0), first = ad(0.01, 1, 1), weak = ad(2, 5, 2);
  const p = run(1, [nothing, first, weak]);
  const row = (x) => p.stay.concat(p.off).find((y) => y.adset_id === x.adset_id);
  assert.deepEqual([row(nothing), row(first), row(weak)].map((x) => x.rank), [null, 1, 2]);
  assert.ok(html(p, { editing: true, picked: new Set(), showStay: false, busy: false, message: '' }).includes('agp-rank">—<'));
});

test('day 2 is at most half of day 1', () => {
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

test('day 3 waits until 20:00 when the lowest ads are almost equal, then proposes the lowest (lesson 19)', () => {
  const ads = DAY_3.map(([label, s1, c1, l1, s2, c2, l2]) => withDays([full(s1, c1, l1), full(s2, c2, l2)], { label }));
  const morning = run(3, ads, { day1Spend: 193.57, totalSpend: 262.23, hour: 8, pace: 28 });
  assert.deepEqual([morning.off.length, morning.raise, morning.waiting], [0, null, true]);
  assert.ok(html(morning, { editing: false, picked: new Set(), showStay: true, busy: false, message: '' }).includes('are almost equal. The decision waits until 20:00.'));
  const p = run(3, ads, { day1Spend: 193.57, totalSpend: 262.23, hour: 20 });
  assert.deepEqual(p.off.map((x) => [x.label, x.rank]), [['S40', 8], ['S58', 7]]);
  assert.equal(p.budgetAfter, 30);
  // klik 0,3005 pokazuje sie jako 0,30, wiec nie jest powyzej granicy
  assert.equal(p.stay.find((x) => x.label === 'S33').reason, 'Higher in the ranking');
  assert.ok(html(p, { editing: false, picked: new Set(), showStay: true, busy: false, message: '' }).includes('2 of 8 ads: click over $0.30 since start. So the 2 lowest ads in the ranking should go.'));
});

// ---------- rowna kwota, 2 najlepsze, podwyzka (Marek 2026-12-31) ----------

test('a bigger budget alone does not move an ad up', () => {
  const of = (factor) => withRanking([{ adset_id: 'small', spend: 5, clicks: 25, listens: 12.5 }, { adset_id: 'big', spend: 10, clicks: 50 / factor, listens: 25 / factor }]);
  const same = of(1);
  assert.ok(Math.abs(same[0].score - same[1].score) < 1e-9);
  assert.equal(of(1.05).find((x) => x.rank === 1).adset_id, 'small');
});

test('one lucky cheap click does not beat an ad with real data', () => {
  const list = withRanking([{ adset_id: 'lucky', spend: 0.03, clicks: 1, listens: 1 }, { adset_id: 'proven', spend: 25, clicks: 160, listens: 80 }, { adset_id: 'weak', spend: 5, clicks: 15, listens: 6 }]);
  assert.equal(list.find((x) => x.rank === 1).adset_id, 'proven');
});

// Fade The World Away: 28, 29, 30 grudnia i 31 grudnia do 15:05, budzety jak po podwyzce Broad 40 Drink
const FTWA = [['B40', 10, [6.48, 33, 19], [6.28, 37, 17], [6.02, 45, 20], [7.37, 48, 30]], ['B33', 5, [5.31, 20, 14], [5.88, 26, 11], [5.27, 30, 19], [2.74, 21, 7]],
  ['S14', 5, [5.79, 19, 7], [6.57, 29, 17], [4.89, 14, 11], [1.91, 11, 4]], ['S40', 5, [6.26, 20, 12], [6.11, 20, 10], [4.91, 32, 18], [2.36, 9, 2]],
  ['S58', 5, [5.7, 16, 9], [6.03, 20, 13], [5.23, 25, 11], [2.39, 11, 7]]];
const ftwa = () => FTWA.map(([label, budget, ...numbers]) => {
  const all = numbers.map((x) => full(...x));
  return withDays(all, { label, budget, days: all.slice(0, 3), today: all[3] });
});
const today = { totalSpend: 315, pace: 28, hour: 10 };

test('with enough data the lowest ads go, and number 1 gets 5 USD', () => {
  const p = run(4, ftwa().map((x) => ({ ...x, today: { spend: 0, clicks: 0, listens: 0 } })), today);
  assert.deepEqual([p.waiting, p.off.map((x) => x.label), p.off.every((x) => x.code === 'narrow')], [false, ['S58', 'S14'], true]);
  assert.deepEqual([p.raise.label, p.raise.from, p.raise.to, p.raise.high], ['B40', 10, 15, true]);
  assert.deepEqual([p.budgetBefore, p.budgetAfter], [30, 25]);
});

test('a decision that today puts in doubt waits half a day', () => {
  // 3 pelne dni: S40 wyraznie przed S14, z dzisiaj prawie rowno
  const morning = run(4, ftwa(), today);
  assert.deepEqual([morning.waiting, morning.off.length, morning.raise], [true, 0, null]);
  assert.match(morning.why, /^Not sure yet: S40 and S(14|58) are almost equal with today counted in\. The decision waits until 20:00\.$/);
  const evening = run(4, ftwa(), { ...today, hour: 20 });
  assert.deepEqual([evening.waiting, evening.off.length, evening.raise.label], [false, 2, 'B40']);
});

test('almost equal ads on the border wait for the evening', () => {
  const ads = ftwa(), s40 = ads.find((x) => x.label === 'S40'), s14 = ads.find((x) => x.label === 'S14');
  s40.days = s14.days.map((d) => ({ ...d }));
  const morning = run(4, ads, today);
  assert.deepEqual([morning.waiting, morning.off.length, morning.raise], [true, 0, null]);
  assert.equal(run(4, ads, { ...today, hour: 20 }).off.length, 2);
});

test('it stops at the 2 best ads and waits for data before that', () => {
  const [best, second, third] = ftwa();
  assert.equal(run(6, [best, second], { ...today, hour: 20 }).off.length, 0);
  assert.equal(run(4, [best, second, { ...third, spend: 14.9 }], { ...today, hour: 20 }).off.length, 0);
});

test('the raise is only for number 1, only 5 USD and only within the plan', () => {
  const two = ftwa().slice(0, 2);   // 15 USD dziennie
  const raise = (extra, ads = two) => run(6, ads, { ...today, ...extra }).raise;
  assert.deepEqual([raise({}).label, raise({}).to - raise({}).from], ['B40', 5]);
  assert.equal(raise({ pace: 17 }), null);
  assert.equal(raise({ pace: null }), null);
  assert.equal(raise({ pace: 90 }, two.map((x) => ({ ...x, budget: 20 }))), null);
  assert.equal(raise({ decidedToday: true }), null);
  assert.equal(raise({ totalSpend: 1000 }), null);
  const expensive = two.map((x) => ({ ...x, days: x.days.map((d) => ({ ...d, clicks: 10, listens: 5 })) }));
  assert.equal(raise({}, expensive), null);
});

test('turning ads off never goes below 20 USD a day or far below the plan', () => {
  const four = ftwa().slice(0, 4).map((x) => ({ ...x, budget: 5 })), evening = (pace) => { const p = run(5, four, { ...today, hour: 20, pace }); return [p.off.length, !!p.raise, p.budgetAfter]; };
  assert.deepEqual(evening(28), [0, true, 25]);
  assert.deepEqual(evening(20), [1, true, 20]);
  assert.deepEqual(evening(10), [0, false, 20]);
});

test('600 random campaigns: the lowest go, only number 1 gets 5 USD, the total stays in the plan', () => {
  let seed = 11;
  const random = (from, to) => { seed = (seed * 16807) % 2147483647; return from + (seed % (to - from + 1)); };
  let offs = 0, raises = 0;
  for (let round = 0; round < 600; round++) {
    const campaignDay = 3 + (round % 8), pace = random(12, 45), hour = [10, 20][round % 2];
    const ads = Array.from({ length: random(2, 14) }, () => withDays(Array.from({ length: Math.min(3, campaignDay - 1) }, () => { const c = random(6, 35); return full(random(4, 7), c, random(0, c)); }), { budget: [5, 5, 5, 10, 15][random(0, 4)] }));
    const p = run(campaignDay, ads, { pace, hour }), before = p.budgetBefore, budget = (list) => list.reduce((s, x) => s + x.budget, 0);
    const lowest = p.stay.filter((x) => x.code !== 'super').map((x) => x.rank);
    p.off.forEach((x) => assert.ok(lowest.every((rank) => rank < x.rank)));
    if (p.raise) assert.deepEqual([p.raise.to - p.raise.from, p.stay.find((x) => x.adset_id === p.raise.adset_id).rank], [5, 1]);
    assert.equal(p.budgetAfter, budget(p.stay) + (p.raise ? 5 : 0));
    assert.ok(p.budgetAfter >= Math.min(20, before), `${p.budgetAfter} from ${before}`);
    assert.ok(p.budgetAfter <= Math.max(before, 40) && (!p.raise || p.budgetAfter <= pace + 2.5));
    offs += p.off.length; raises += p.raise ? 1 : 0;
  }
  assert.ok(offs > 300 && raises > 50, `${offs} ${raises}`);
});

test('broken click tracking proposes nothing', () => {
  const lost = ftwa().map((x) => ({ ...x, days: x.days.slice(0, 2).concat({ spend: 5, clicks: 0, listens: 0 }) }));
  [4, 30].forEach((d) => {
    const p = run(d, lost, { ...today, hour: 20 });
    assert.deepEqual([p.off.length, p.raise], [0, null]);
    assert.match(p.why, /Tracking may be broken/);
  });
});

test('the box shows the raise and lets Marek untick it', () => {
  const p = run(4, ftwa(), { ...today, hour: 20 });
  const ui = { editing: false, picked: new Set(), raise: true, showStay: false, busy: false, message: '', auto: 'Autopilot decides' };
  const box = html(p, ui), edit = html(p, { ...ui, editing: true });
  assert.ok(box.includes('Budget from $10.00 to $15.00 a day') && box.includes('Over $10.00 a day') && box.includes('Autopilot decides'));
  assert.ok(box.includes('Turn off 2 of 5 ads, daily budget $30.00 to $25.00') && box.includes('Last 3 days and today: '));
  assert.ok(edit.includes('id="agpRaise" checked'));
  assert.deepEqual([saveLabel(1, true), saveLabel(0, true), saveLabel(2, false), saveLabel(0, false)], ['Turn off 1 ad, raise 1', 'Raise the budget', 'Turn off 2 ads', 'Keep all ads on']);
});

test('day 3 keeps 20 USD a day', () => {
  const bad = () => withDays([full(5, 15, 10), full(5, 15, 10)]);
  const p = run(3, [withDays([full(5, 25, 12), full(5, 25, 13)]), bad(), bad(), bad(), bad(), bad()], { hour: 20 });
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
  assert.deepEqual(run(2, ads, { day1Spend: 70 }).off.map((x) => x.label), ['25', '30']);
  assert.deepEqual(run(3, ads.map((x) => ({ ...x, budget: x.budget + 5 }))).off.map((x) => x.label), ['25', '30']);
});

test('after the campaign plan the box still shows numbers since start', () => {
  const p = run(30, [ad(50, 250, 100, { days: [full(5, 25, 9), full(5, 25, 9), full(5, 25, 9)] })]);
  assert.deepEqual([p.recent, p.off.concat(p.stay)[0].spend], [false, 50]);
});

test('one decision a day from day 3', () => {
  const ads = Array.from({ length: 6 }, () => withDays([full(5, 10, 3), full(5, 10, 3)]));
  assert.equal(run(3, ads, { hour: 20 }).off.length, 2);
  const after = run(3, ads, { decidedToday: true });
  assert.equal(after.off.length, 0);
  assert.equal(after.why, "Today's decision is made. The next one comes tomorrow.");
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
  const one = ad(0.7, 1, 0, { quiet: 40 }), good = Array.from({ length: 8 }, () => ad(2, 10, 5));
  assert.equal(run(1, good.concat(one)).off.length, 1);
  assert.equal(run(1, good.concat(one), { kept: { [one.adset_id]: 'quiet' } }).off.length, 0);
  assert.equal(run(1, good.concat({ ...one, spend: 1.2 }), { kept: { [one.adset_id]: 'quiet' } }).off.length, 1);
});

test('names are escaped in the box', () => {
  const p = run(1, [{ ...ad(1.2, 1, 1), label: '<img src=x onerror=1>' }]);
  const box = html(p, { editing: true, picked: new Set(), showStay: true, busy: false, message: '<b>' });
  assert.ok(!box.includes('<img src=x'));
  assert.ok(box.includes('Keep all ads on'));
});
