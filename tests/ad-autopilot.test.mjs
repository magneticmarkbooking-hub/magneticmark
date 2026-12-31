// node --test tests/ad-autopilot.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
await import('../fadetheworldaway/stats/ad-rules.js');
await import('../fadetheworldaway/stats/autopilot.js');
const { barHtml, statusText, confirmText, proposalNote } = globalThis.MM_AUTOPILOT;
const on = { on: true, day: 4, threshold: 0.5, lastRun: '10:05', stale: false, error: '', done: null, decided: false };
const plan = (extra = {}) => ({ off: [{}], raise: null, waiting: false, ...extra });

test('the bar says plainly what Autopilot does now', () => {
  assert.equal(statusText({ ...on, on: false }), 'OFF: nothing changes by itself, you approve');
  assert.equal(statusText({ ...on, day: 0 }), 'ON, starts on day 1');
  assert.equal(statusText({ ...on, day: 1 }), 'ON: pauses ads with no click at $0.50, expensive clicks and clicks without listens');
  assert.equal(statusText(on), 'ON: decides once a day, at 10:00, or at 20:00 when two ads are almost equal');
  assert.equal(statusText({ ...on, decided: true }), 'ON: you changed something today, so it decides again tomorrow');
  const done = { turned_off: ['1'], budgets: [{ to: 15 }], result: 'ok' };
  assert.equal(statusText({ ...on, done, decided: true }), 'ON: today it turned off 1 ad and raised the best ad to $15.00 a day');
  assert.match(statusText({ ...on, done: { ...done, result: 'Broad 1 not paused' } }), /has a problem: Broad 1 not paused/);
});

test('the bar escapes errors from the server', () => {
  assert.ok(!barHtml({ ...on, error: '<img src=x>' }).includes('<img src=x>'));
});

test('turning it on asks first and says it only touches ads', () => {
  const text = confirmText(true, { day: 4, hour: 9 });
  assert.ok(text.includes('decide by itself, without asking') && text.includes('never turns the campaign on or off') && text.includes('by $5.00'));
  assert.ok(!text.includes('within 5 minutes') && confirmText(true, { day: 4, hour: 17 }).includes('within 5 minutes'));
});

test('the proposal says when Autopilot will do it', () => {
  const note = (extra) => proposalNote({ on: true, day: 4, hour: 8, plan: plan(), decided: false, ...extra });
  assert.match(note({}), /at 10:00/);
  assert.match(note({ hour: 12 }), /within 5 minutes/);
  assert.match(note({ hour: 12, plan: plan({ off: [], waiting: true }) }), /at 20:00/);
  assert.match(note({ day: 1 }), /within 5 minutes/);
  assert.equal(note({ day: 1, plan: plan({ off: [] }) }), '');
  ['on', 'plan'].forEach((key) => assert.equal(note({ [key]: null }), ''));
  assert.equal(note({ decided: true }), '');
  assert.equal(note({ plan: plan({ off: [] }) }), '');
});

test('every release panel has the same files and loads them in the right order', () => {
  const read = (slug, name) => readFileSync(new URL(`../${slug}/stats/${name}`, import.meta.url), 'utf8');
  ['ad-rules.js', 'proposals.js', 'autopilot.js', 'adguard.js', 'budget.js'].forEach((name) => assert.equal(read('belikepoland', name), read('fadetheworldaway', name), name));
  ['fadetheworldaway', 'belikepoland'].forEach((slug) => {
    const places = ['budget.js', 'ad-rules.js', 'proposals.js', 'autopilot.js', 'adguard.js'].map((name) => read(slug, 'index.html').indexOf(`<script src="${name}">`));
    assert.ok(places.every((x, i) => x > 0 && (!i || x > places[i - 1])), `${slug}: ${places}`);
  });
});

// worker.js (isSimpleQuery) odrzuca nawiasy w filtrach: takie zapytanie dziala lokalnie, a na stronie daje blad 400
test('the panel sends no filter with brackets, the site proxy would refuse it', () => {
  ['adguard.js', 'trend.js', 'cards.js', 's4a.js', 's4a-insights.js', 'stats.js'].forEach((name) => {
    const code = readFileSync(new URL(`../fadetheworldaway/stats/${name}`, import.meta.url), 'utf8').split('\n').filter((line) => !line.trim().startsWith('//'));
    code.forEach((line) => assert.ok(!/=(in|or|and|not\.in)\.?\(/.test(line), `${name}: ${line.trim()}`));
  });
});
