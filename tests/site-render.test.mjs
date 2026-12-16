// node --test tests/site-render.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { esc, isUpcoming, renderEvents, renderPress, renderTracks } from '../site-render.js';

const readJson = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'));
const NOW = new Date('2026-12-16T12:00:00Z');

test('escapes HTML special characters', () => {
  assert.equal(esc(`<b a="1">'&`), '&lt;b a=&quot;1&quot;&gt;&#39;&amp;');
});

test('treats an event as upcoming until the end of its day', () => {
  assert.equal(isUpcoming({ date: '2026-12-16' }, NOW), true);
  assert.equal(isUpcoming({ date: '2026-12-15' }, NOW), false);
});

test('shows at most ten tracks and keeps their titles in the HTML', () => {
  const html = renderTracks(readJson('tracks.json'));
  assert.equal(html.match(/class="track-card"/g).length, 10);
  assert.match(html, /Share Your Happiness/);
});

test('shows tickets only for upcoming events and sorts newest first', () => {
  const events = [
    { date: '2026-08-14', name: 'Old', location: 'A', tickets: 'https://example.com/old' },
    { date: '2027-01-10', name: 'New', location: 'B', tickets: 'https://example.com/new' },
  ];
  const html = renderEvents(events, 'en', NOW);
  assert.ok(html.indexOf('New') < html.indexOf('Old'));
  assert.match(html, /example\.com\/new/);
  assert.doesNotMatch(html, /example\.com\/old/);
});

test('survives entries without a date', () => {
  const html = renderEvents([{ name: 'Broken' }, { date: '2027-01-10', name: 'Fine', location: 'B' }], 'pl', NOW);
  assert.match(html, /Fine/);
  assert.doesNotMatch(html, /Broken/);
  assert.doesNotMatch(renderTracks([{ title: 'No date' }]), /NaN|undefined/);
});

test('renders press excerpts in the page language', () => {
  const html = renderPress(readJson('press.json'), 'de');
  assert.match(html, />20\. Juni 2024</);
  assert.match(html, />Artikel lesen</);
});

test('every JSON entry has a valid date', () => {
  for (const file of ['tracks.json', 'events.json', 'press.json']) {
    for (const entry of readJson(file)) assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/, `${file}: ${JSON.stringify(entry)}`);
  }
});
