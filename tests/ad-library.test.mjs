// node --test tests/ad-library.test.mjs
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { test } from 'node:test';
import '../allstats/ad-library.js';

const L = globalThis.MMAdLibrary;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 0.001, `${actual} != ${expected}`);
const LIB = {
  releases: { one: { title: 'One', usd: 100, clicks: 500 }, two: { title: 'Two', usd: 60, clicks: 100 } },
  clips: { girls: 'Two girls', car: 'Car' },
  ads: [
    { id: '1', release: 'one', clip: 'girls', hook: 'Banger', start: 25, drop: 2, usd: 15, clicks: 100 },
    { id: '2', release: 'two', clip: 'girls', hook: 'Rave', start: 25, drop: 4, usd: 24, clicks: 50 },
    { id: '3', release: 'two', clip: 'car', hook: 'Banger', start: 0, drop: null, usd: 12, clicks: 10 },
  ],
};

test('compares every ad with the average of its own release', () => {
  const ads = L.score(LIB);
  near(ads.find((a) => a.id === '1').vs, 0.15 / 0.2 - 1);
  near(ads.find((a) => a.id === '2').vs, 0.48 / 0.6 - 1);
  near(ads.find((a) => a.id === '3').vs, 1.2 / 0.6 - 1);
});

test('ranks an ad with many clicks above a lucky one with a few', () => {
  const lib = { ...LIB, ads: [
    { id: 'lucky', release: 'one', clip: 'car', usd: 3, clicks: 40 },
    { id: 'proven', release: 'one', clip: 'girls', usd: 130, clicks: 1000 },
  ] };
  assert.deepEqual(L.score(lib).map((a) => a.id), ['proven', 'lucky']);
});

test('the same film in two ad sets counts as one ad', () => {
  const same = { release: 'one', clip: 'car', hook: 'Banger', start: 25 };
  const merged = L.merge([{ ...same, id: 'a', name: 'Standard', usd: 2, clicks: 10 }, { ...same, id: 'b', name: 'Broad', usd: 3, clicks: 30 }, { ...same, id: 'c', name: 'Later part', start: 78, usd: 1, clicks: 4 }]);
  assert.equal(merged.length, 2);
  assert.deepEqual([merged[0].id, merged[0].usd, merged[0].clicks, merged[0].names], ['b', 5, 40, ['Broad', 'Standard']]);
});

test('share of listens uses only the ads that have them', () => {
  const ads = [{ id: 'a', release: 'one', clip: 'car', hook: 'h', start: 1, name: 'x', usd: 1, clicks: 10, heard: 6, heardOf: 10 }, { id: 'b', release: 'two', clip: 'car', hook: 'h', start: 1, name: 'y', usd: 1, clicks: 900 }];
  const [g] = L.group(L.score({ ...LIB, ads }), (a) => a.clip);
  assert.deepEqual([g.heard, g.heardOf], [6, 10]);
  assert.equal(L.merge([ads[1]])[0].heard, null);
});

test('cheap clicks without listening go last', () => {
  const base = { release: 'one', hook: 'h', start: 1, name: 'x' };
  const ads = [{ ...base, id: 'empty', clip: 'car', usd: 2, clicks: 100, heard: 10, heardOf: 100 }, { ...base, id: 'dear', clip: 'girls', usd: 40, clicks: 100, heard: 50, heardOf: 100 }];
  assert.deepEqual(L.score({ ...LIB, ads }).map((a) => a.id), ['dear', 'empty']);
});

test('groups the same clip across releases and weighs it by clicks', () => {
  const g = L.group(L.score(LIB), (a) => a.clip).find((x) => x.key === 'girls');
  assert.deepEqual(g.releases, ['one', 'two']);
  assert.equal(g.clicks, 150);
  near(g.vs, 39 / (100 * 0.2 + 50 * 0.6) - 1);
});

test('names the song part by the time to the drop', () => {
  assert.equal(L.partOf({ drop: 2 }), 'Drop in the first 2.5 s');
  assert.equal(L.partOf({ drop: 4 }), 'Drop after 3 to 4 s');
  assert.equal(L.partOf({ drop: 8.8 }), 'Drop after 5 s or later');
  assert.equal(L.partOf({ drop: null }), 'No drop in the ad');
});

test('shows song time as minutes and seconds', () => {
  assert.equal(L.songTime(25.35), '0:25');
  assert.equal(L.songTime(78), '1:18');
});

test('the saved library is complete: release, clip, hook, song part and thumbnail for every ad', () => {
  const dir = new URL('../allstats/', import.meta.url);
  const lib = JSON.parse(readFileSync(new URL('ad-library.json', dir), 'utf8'));
  assert.ok(lib.ads.length > 80);
  lib.ads.forEach((a) => {
    assert.ok(lib.releases[a.release], `${a.id} release`);
    assert.ok(lib.clips[a.clip], `${a.id} clip ${a.clip}`);
    assert.ok(a.hook && a.hook.trim(), `${a.id} hook`);
    assert.ok(Number.isFinite(a.start), `${a.id} start`);
    assert.ok(a.usd > 0 && a.clicks > 0, `${a.id} numbers`);
    assert.ok(existsSync(new URL(`ads/${a.id}.jpg`, dir)), `${a.id} thumbnail`);
  });
  assert.equal(new Set(lib.ads.map((a) => a.id)).size, lib.ads.length);
});
