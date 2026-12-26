import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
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

// Uruchamia presave.js z podstawioną przeglądarką i zwraca adres, który dostał przycisk.
function buttonHref(userAgent, search = "?utm_source=ig") {
  const label = { textContent: "Pre-save on Spotify" };
  const button = { href: "https://distrokid.com/hyperfollow/magneticmark/x", dataset: { hyperfollow: "x" },
    addEventListener() {}, querySelector: () => label };
  const context = {
    navigator: { userAgent }, URLSearchParams, encodeURIComponent,
    location: { search, host: "magneticmarkdj.com", pathname: "/belikepoland/presave/" },
    document: { getElementById: (id) => (id === "spotifyBtn" ? button : { hidden: true }), addEventListener() {} },
  };
  vm.runInNewContext(read("presave/presave.js"), context);
  return { href: button.href, label: label.textContent };
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

test("Instagram na Androidzie: przycisk wychodzi do przeglądarki", () => {
  const { href } = buttonHref("Mozilla/5.0 (Linux; Android 16; X; wv) Chrome/143.0 Mobile Safari/537.36 Instagram 410.0");
  assert.match(href, /^intent:\/\/magneticmarkdj\.com\/belikepoland\/presave\/\?utm_source=ig&again=1#Intent;scheme=https;/);
});

test("Instagram na iPhonie: własne wyjście Instagrama", () => {
  assert.match(buttonHref(`${IPHONE} Mobile/15E148 Instagram 410.0`).href, /^instagram:\/\/extbrowser\/\?url=https%3A%2F%2Fmagneticmarkdj\.com/);
});

test("zwykła przeglądarka: przycisk bez zmian, po przejściu nowy napis", () => {
  const safari = `${IPHONE} Version/26.2 Mobile/15E148 Safari/604.1`;
  assert.match(buttonHref(safari).href, /^https:\/\/distrokid\.com\//);
  assert.equal(buttonHref(safari, "?again=1").label, "Tap again to pre-save");
});
