// node --test tests/ad-cards.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/cards.js');
await import('../fadetheworldaway/stats/countries.js');
const { streamsCard, costCards } = globalThis.MM_CARDS;
const { rows, html } = globalThis.MM_COUNTRIES;

test('streams: before the release, waiting, late and with data', () => {
  const day1 = '2026-12-28';
  assert.equal(streamsCard({ rows: [], day1: null, today: '2026-12-29' }).hint, 'after the release');
  assert.equal(streamsCard({ rows: [], day1: '2027-01-25', today: '2026-12-29' }).hint, 'after the release');
  assert.equal(streamsCard({ rows: [], day1, today: '2026-12-29' }).hint, 'first data on 30 Dec, about 7:20');
  assert.equal(streamsCard({ rows: [], day1, today: '2027-01-02' }).hint, 'no data from Spotify yet');
  assert.deepEqual(streamsCard({ rows: [{ day: '2026-12-29', streams: 700 }, { day: '2026-12-28', streams: 650 }, { day: '2026-12-20', streams: 9 }], day1, today: '2026-12-31' }), { value: '1,350', hint: 'until 29 Dec' });
});

test('spend and cost per listen come from the ads', () => {
  assert.deepEqual(costCards({ spend: 240, today: 40, clicks: 600, listens: 300 }), { spend: { value: '$240.00', hint: '$40.00 today' }, cost: { value: '$0.80', hint: 'click $0.40' } });
  assert.equal(costCards({ spend: 0, today: 0, clicks: 0, listens: 0 }).cost.value, '—');
  assert.equal(costCards(null).spend.value, '—');
});

const person = (country, click, app, ret) => ({ country, view: true, click, app, ret });
const people = [person('DE', true, 'open', null), person('DE', true, 'open', 12), person('SA', false, null, null), person('SA', true, 'open', 45), person('SA', false, null, null), person(null, true, 'none', null)];

test('countries count visits, clicks and listens per person', () => {
  const by = Object.fromEntries(rows(people).map((r) => [r.name, [r.visits, r.clicks, r.listens]]));
  assert.deepEqual(by, { Germany: [2, 2, 1], 'Saudi Arabia': [3, 1, 1], Unknown: [1, 1, 0] });
});

test('an unknown country is always last', () => {
  const out = html(rows([...people, person(null, true, 'open', null), person(null, true, 'open', null), person(null, true, 'open', null)]), { key: 'listens', all: true });
  assert.ok(out.indexOf('Unknown') > out.indexOf('Saudi Arabia'));
});

test('countries sort, shorten and add up', () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ code: 'X' + i, name: 'Land ' + i, listens: i, clicks: 40 - i, visits: 50 }));
  const short = html(many, { key: 'listens', all: false });
  assert.equal((short.match(/<tr>/g) || []).length, 14);
  assert.ok(short.indexOf('Land 19') < short.indexOf('Land 18') && short.includes('Show all 20 countries') && short.includes('190'));
  assert.equal((html(many, { key: 'clicks', all: true }).match(/<tr>/g) || []).length, 22);
  assert.ok(html(many, { key: 'clicks', all: true }).indexOf('Land 0<') < html(many, { key: 'clicks', all: true }).indexOf('Land 1<'));
  assert.ok(!html([{ name: '<b>x', listens: 1, clicks: 1, visits: 1 }], { key: 'listens', all: false }).includes('<b>x'));
});
