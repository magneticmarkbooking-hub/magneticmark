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

test('loads a section only when its tab is opened, and only once', () => {
  const loader = T.createLoader();
  const calls = [];
  loader.onFirstShow(['race'], () => calls.push('race'));
  loader.onFirstShow(['earnings', 'tax'], () => calls.push('model'));
  assert.deepEqual(calls, []);
  loader.show('tax');
  loader.show('tax');
  loader.show('earnings');
  assert.deepEqual(calls, ['model']);
  loader.show('race');
  assert.deepEqual(calls, ['model', 'race']);
});

test('a section registered after its tab was opened loads at once', () => {
  const loader = T.createLoader();
  let count = 0;
  loader.show('race');
  loader.onFirstShow(['race'], () => { count += 1; });
  assert.equal(count, 1);
  assert.equal(loader.wasShown('race'), true);
  assert.equal(loader.wasShown('tax'), false);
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
    const waits = [...read(name).matchAll(/MMTabs\.onFirstShow\(\[([^\]]+)\]/g)].flatMap((m) => m[1].split(',').map((x) => x.trim().replace(/'/g, '')));
    waits.forEach((id) => { assert.ok(ids.includes(id), `${name}: ${id}`); loaded.add(id); });
    if (waits.length) assert.ok(scripts.indexOf('tabs.js') < scripts.indexOf(name), name);
  });
  assert.deepEqual([...loaded].sort(), [...ids].sort());
});
