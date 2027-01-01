// node --test tests/tabs.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import '../allstats/tabs.js';

const T = globalThis.MMTabs;
const IDS = ['earnings', 'payouts', 'tax'];
const read = (name) => readFileSync(new URL(`../allstats/${name}`, import.meta.url), 'utf8');

test('the address wins over the remembered tab, unknown names fall back to the first tab', () => {
  assert.equal(T.pick({ hash: '#tax', saved: 'payouts', ids: IDS }), 'tax');
  assert.equal(T.pick({ hash: '', saved: 'payouts', ids: IDS }), 'payouts');
  assert.equal(T.pick({ hash: '#old', saved: 'gone', ids: IDS }), 'earnings');
});

test('the opened tab loads first and only once', async () => {
  const loader = T.createLoader();
  const calls = [];
  loader.register(['race'], () => calls.push('race'));
  loader.register(['earnings', 'tax'], () => calls.push('model'));
  assert.deepEqual(calls, []);
  await loader.show('tax');
  await loader.show('tax');
  await loader.show('earnings');
  assert.deepEqual(calls, ['model']);
  assert.equal(loader.wasLoaded('tax'), true);
  assert.equal(loader.isReady('tax'), true);
  assert.equal(loader.isReady('race'), false);
  assert.equal(loader.wasLoaded('race'), false);
});

test('a section registered after its tab was opened loads at once', () => {
  const loader = T.createLoader();
  let count = 0;
  loader.show('race');
  loader.register(['race'], () => { count += 1; });
  assert.equal(count, 1);
});

test('the rest loads in the background one after another', async () => {
  const loader = T.createLoader();
  const log = [];
  const slow = (name) => async () => { log.push(`${name} start`); await new Promise((r) => setTimeout(r, 5)); log.push(`${name} end`); };
  ['a', 'b', 'c'].forEach((id) => loader.register([id], slow(id)));
  await loader.show('b');
  await loader.loadRest();
  assert.deepEqual(log, ['b start', 'b end', 'a start', 'a end', 'c start', 'c end']);
});

test('the background follows the order of the tabs, not of the scripts', async () => {
  const loader = T.createLoader();
  const log = [];
  [['website'], ['earnings', 'tax'], ['race']].forEach((ids) => loader.register(ids, () => log.push(ids[0])));
  await loader.loadRest(async () => {}, ['earnings', 'tax', 'race', 'website']);
  assert.deepEqual(log, ['earnings', 'race', 'website']);
});

test('a click jumps the queue and nothing loads twice', async () => {
  const loader = T.createLoader();
  const log = [];
  const slow = (name) => async () => { log.push(name); await new Promise((r) => setTimeout(r, 5)); };
  ['a', 'b', 'c'].forEach((id) => loader.register([id], slow(id)));
  const rest = loader.loadRest();
  await new Promise((r) => setTimeout(r, 1));
  loader.show('c');
  await rest;
  assert.deepEqual(log, ['a', 'c', 'b']);
});

test('a section that fails does not stop the others and is not busy any more', async () => {
  const states = [];
  const loader = T.createLoader(() => states.push(loader.isBusy('a')));
  const real = console.error;
  console.error = () => {};
  let isDone = false;
  loader.register(['a'], async () => { throw new Error('no data'); });
  loader.register(['b'], () => { isDone = true; });
  await loader.loadRest();
  console.error = real;
  assert.equal(isDone, true);
  assert.equal(loader.isBusy('a'), false);
  assert.equal(states[0], true);
});

test('arrow keys move between tabs and wrap around', () => {
  assert.equal(T.nextIndex('ArrowRight', 2, 3), 0);
  assert.equal(T.nextIndex('ArrowLeft', 0, 3), 2);
  assert.equal(T.nextIndex('End', 0, 3), 2);
  assert.equal(T.nextIndex('Enter', 0, 3), null);
});

test('every section script waits for its tab, and tabs.js comes before them', () => {
  const html = read('index.html');
  const ids = [...html.matchAll(/id="([\w-]+)"[^>]*data-tab=/g)].map((m) => m[1]);
  const scripts = [...html.matchAll(/<script src="([\w-]+\.js)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 7);
  const loaded = new Set();
  scripts.filter((s) => s !== 'tabs.js').forEach((name) => {
    const waits = [...read(name).matchAll(/MMTabs\.register\(\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/'/g, '')));
    waits.forEach((id) => { assert.ok(ids.includes(id), `${name}: ${id}`); loaded.add(id); });
    if (waits.length) assert.ok(scripts.indexOf('tabs.js') < scripts.indexOf(name), name);
  });
  assert.deepEqual([...loaded].sort(), [...ids].sort());
});
