import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const slugs = readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/presave/index.html`, ROOT)))
  .map((d) => d.name);

test("są strony presave do sprawdzenia", () => {
  assert.ok(slugs.length >= 2);
});

for (const slug of slugs) {
  const html = read(`${slug}/presave/index.html`);

  test(`${slug}: przycisk prowadzi do HyperFollow tego samego skrótu`, () => {
    const [, href, shortcut] = html.match(/id="spotifyBtn" href="([^"]+)" data-hyperfollow="([^"]+)"/);
    assert.match(shortcut, /^[a-z0-9-]{1,80}$/);
    assert.equal(href, `https://distrokid.com/hyperfollow/magneticmark/${shortcut}`);
  });

  test(`${slug}: statystyki presave osobno od strony wydania`, () => {
    assert.ok(html.includes(`const RELEASE_SLUG = "${slug}-presave";`));
    assert.ok(!html.includes("ViewContent"));
  });

  test(`${slug}: wszystkie lokalne pliki istnieją, brak pustych pól`, () => {
    const base = new URL(`${slug}/presave/`, ROOT);
    const files = [...html.matchAll(/(?:src|href)="(\.\.\/[^"]+|\/presave\/[^"]+)"/g)].map((m) => m[1]);
    assert.ok(files.length > 8);
    for (const f of files) {
      const url = f.startsWith("/") ? new URL(`.${f}`, ROOT) : new URL(f, base);
      assert.ok(existsSync(url), f);
    }
    assert.ok(!html.includes("{{"));
  });
}

test("okienko przyjmuje tylko skrót, nigdy cudzy adres", () => {
  const go = read("presave/go.js");
  assert.ok(go.includes("/^[a-z0-9-]{1,80}$/.test(shortcut)"));
  assert.equal((go.match(/https:\/\//g) || []).length, 2);
  assert.equal((go.match(/https:\/\/distrokid\.com\//g) || []).length, 2);
});
