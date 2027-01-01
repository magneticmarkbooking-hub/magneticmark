/* Biblioteka najlepszych reklam w allstats (Marek 2027-01-01: "to nam pomoze przy przyszlych reklamach",
   "nie moga byc tylko miniatury, to musi byc hook, jaki fragment piosenki itp").
   Kazda reklama ma hook, fragment utworu (od ktorej sekundy, kiedy drop, slowa), ujecie i wynik. Widoki Clips, Hooks
   i Song parts lacza te same rzeczy z roznych wydan, zeby bylo widac, co wygrywa czesciej niz raz.

   Wydania mialy rozne ceny klikniecia (Let It Be 0,13 USD, Fish Bang 0,29), dlatego reklama jest porownywana ze srednia
   swojego wydania, nie z kwota. Dane: ad-library.json, sklada go ad_library.py ze skilla nowe-wydanie w trakcie kampanii i po
   jej koncu. Bez liczb na zywo z ad_guard_adsets: tam klikniecie to sesja na stronie, a tu klikniecie z Mety (starsze
   wydania maja tylko te), i mieszanie obu zmienialoby srednie. Trwajaca kampanie pokazuje panel wydania. */
(function (root) {
  const PRIOR_CLICKS = 100;     // tyle "przecietnych" klikniec dostaje kazda reklama na start, zeby 40 tanich klikow nie wygralo z 1000
  const EMPTY_SHARE = 0.25;     // tyle odsluchow na klikniecie albo mniej to klikanie bez sluchania (Marek, lekcja 25)
  const EMPTY_FROM = 8;         // od tylu klikniec to juz nie przypadek
  const SHORT_LIST = 12;
  const PARTS = [[2.75, 'Drop in the first 2.5 s'], [4.75, 'Drop after 3 to 4 s'], [Infinity, 'Drop after 5 s or later']];
  const NO_DROP = 'No drop in the ad';

  // ---------- obliczenia (testy: tests/ad-library.test.mjs) ----------
  const average = (r) => r.usd / r.clicks;
  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);

  // Odsluchy 30 s+ sa od A Love That Save Me (2026-10-28). heard i heardOf to odsluchy i klikniecia z tych samych sesji.
  const listening = (ads) => {
    const known = ads.filter((a) => a.heardOf > 0);
    return known.length ? { heard: sum(known, (a) => a.heard), heardOf: sum(known, (a) => a.heardOf) } : { heard: null, heardOf: null };
  };

  // Ten sam film z tym samym hookiem i fragmentem w kilku ad setach (Standard, Broad, kopia) to jedna reklama.
  function merge(ads) {
    const keyOf = (a) => [a.release, a.clip, a.hook, a.start].join('|');
    return [...new Set(ads.map(keyOf))].map((key) => {
      const own = ads.filter((a) => keyOf(a) === key).sort((a, b) => b.clicks - a.clicks);
      return { ...own[0], usd: sum(own, (a) => a.usd), clicks: sum(own, (a) => a.clicks), names: own.map((a) => a.name), ...listening(own) };
    });
  }

  // Tani klik bez sluchania nic nie daje, wiec takie reklamy ida na koniec listy.
  const isEmpty = (a) => a.heardOf >= EMPTY_FROM && a.heard / a.heardOf <= EMPTY_SHARE;
  const byRank = (a, b) => isEmpty(a) - isEmpty(b) || a.rank - b.rank;

  /* vs: -0.25 = klikniecie o 25% tansze niz srednia tego wydania. rank: to samo, ale ostrozniej przy malej liczbie klikow. */
  function score(lib) {
    return merge(lib.ads).map((a) => {
      const avg = average(lib.releases[a.release]);
      return { ...a, avg, cpc: a.usd / a.clicks, vs: a.usd / (a.clicks * avg) - 1, rank: (a.usd / avg + PRIOR_CLICKS) / (a.clicks + PRIOR_CLICKS) };
    }).sort(byRank);
  }

  function group(ads, keyOf) {
    const keys = [...new Set(ads.map(keyOf))];
    return keys.map((key) => {
      const own = ads.filter((a) => keyOf(a) === key);
      const expected = sum(own, (a) => a.clicks * a.avg), usd = sum(own, (a) => a.usd), clicks = sum(own, (a) => a.clicks);
      return { key, ads: own, releases: [...new Set(own.map((a) => a.release))], usd, clicks, ...listening(own), vs: usd / expected - 1,
        rank: (sum(own, (a) => a.usd / a.avg) + PRIOR_CLICKS) / (clicks + PRIOR_CLICKS) };
    }).sort(byRank);
  }

  const partOf = (a) => (a.drop == null ? NO_DROP : PARTS.find(([max]) => a.drop <= max)[1]);
  const songTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  root.MMAdLibrary = { merge, score, group, partOf, songTime };
  if (typeof document === 'undefined') return;

  // ---------- wyglad ----------
  const state = { view: 'ads', release: '', showAll: false, lib: null };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n, d = 2) => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
  const num = (n) => Number(n).toLocaleString('en-US');
  const titleOf = (slug) => state.lib.releases[slug].title;
  const safeLink = (u) => (/^https:\/\/www\.instagram\.com\//.test(u || '') ? u : null);

  function vsHtml(vs) {
    const p = Math.round(Math.abs(vs) * 100);
    if (p === 0) return '<b class="al-same">average</b>';
    return vs < 0 ? `<b class="al-good">▼ ${p}% cheaper</b>` : `<b class="al-bad">▲ ${p}% dearer</b>`;
  }

  const heardPct = (a) => (a.heardOf ? Math.round(a.heard / a.heardOf * 100) : null);
  // opis zamiast cudzyslowu, gdy na filmie nie ma hooka, tylko slowa piosenki
  const hookHtml = (hook) => (/^(Lyrics on screen|No text)/.test(hook) ? esc(hook) : `“${esc(hook)}”`);

  function songHtml(a) {
    const drop = a.drop == null ? 'no drop in the ad' : a.drop < 0.3 ? 'starts on the drop' : `drop after ${a.drop} s`;
    return `<b>${esc(songTime(a.start))}</b> of the song, ${esc(drop)}${a.lyrics ? `<q>${esc(a.lyrics)}</q>` : ''}`;
  }

  function adHtml(a, i) {
    const link = safeLink(a.link);
    const pic = `<img src="ads/${esc(a.id)}.jpg" width="72" height="128" alt="" loading="lazy">`;
    return `<li class="al-ad">${link ? `<a class="al-pic" href="${esc(link)}" target="_blank" rel="noopener" aria-label="Watch the ad: ${esc(state.lib.clips[a.clip])}">${pic}<span aria-hidden="true">▶</span></a>` : `<span class="al-pic">${pic}</span>`}
      <div class="al-what"><h3><span>#${i + 1}</span> ${hookHtml(a.hook)}</h3>
        <dl><dt>Song</dt><dd>${songHtml(a)}</dd><dt>Clip</dt><dd>${esc(state.lib.clips[a.clip])}</dd><dt>Release</dt><dd>${esc(titleOf(a.release))} <small>${esc(a.names.length > 1 ? `${a.names[0]} and ${a.names.length - 1} more` : a.names[0])}</small></dd></dl></div>
      <div class="al-num">${vsHtml(a.vs)}<span>than the release average</span><strong>${usd(a.cpc)}</strong><span>a click, ${num(a.clicks)} clicks for ${usd(a.usd, 0)}</span>${heardPct(a) == null ? '' : `<span class="${isEmpty(a) ? 'al-empty' : ''}"><b>${heardPct(a)}%</b> listened 30 s+</span>`}</div></li>`;
  }

  const GROUPS = {
    clips: { name: 'Clip', key: (a) => a.clip, label: (k) => state.lib.clips[k], pic: true },
    hooks: { name: 'Hook', key: (a) => a.hook, label: (k) => k },
    parts: { name: 'Song part', key: partOf, label: (k) => k },
  };

  function groupHtml(ads) {
    const g = GROUPS[state.view];
    const list = group(ads, g.key);
    const rows = (state.showAll ? list : list.slice(0, SHORT_LIST)).map((x) => `<tr>
      <td><div class="al-name">${g.pic ? `<img src="ads/${esc(x.ads[0].id)}.jpg" width="36" height="64" alt="" loading="lazy">` : ''}<span>${esc(g.label(x.key))}</span></div></td>
      <td>${vsHtml(x.vs)}</td><td>${num(x.clicks)}</td><td>${usd(x.usd, 0)}</td>${heardPct(x) == null ? '<td class="rr-na">no data</td>' : `<td class="${isEmpty(x) ? 'al-bad' : ''}">${heardPct(x)}%</td>`}<td class="al-rel">${x.releases.map((s) => `<span>${esc(titleOf(s))}</span>`).join('')}</td></tr>`).join('');
    return { count: list.length, html: `<div class="rr-scroll"><table class="al-table"><thead><tr><th>${g.name}</th><th>Click vs release average</th><th>Clicks</th><th>Spent</th><th>Listened 30 s+</th><th>Used in</th></tr></thead><tbody>${rows}</tbody></table></div>` };
  }

  function render() {
    const el = document.getElementById('adLibraryBody');
    const ads = score(state.lib).filter((a) => !state.release || a.release === state.release);
    const view = state.view === 'ads'
      ? { count: ads.length, html: `<ol class="al-list">${(state.showAll ? ads : ads.slice(0, SHORT_LIST)).map(adHtml).join('')}</ol>` }
      : groupHtml(ads);
    const more = view.count > SHORT_LIST ? `<button type="button" class="al-more">${state.showAll ? 'Show fewer' : `Show all ${view.count}`}</button>` : '';
    el.innerHTML = `${view.html}${more}<p class="rr-note">Only ads that spent at least $5, so ads cut early are not here. Each ad is compared with the average click of its own release, because prices differ between releases. Ads with more clicks count more in the order, and ads where 25% or fewer listened go last. Listens of 30 s+ are measured since A Love That Save Me. Press a picture to watch the ad on Instagram. Numbers from Meta, saved on ${esc(state.lib.saved)}.</p>`;
    const button = el.querySelector('.al-more');
    if (button) button.addEventListener('click', () => { state.showAll = !state.showAll; render(); el.querySelector('.al-more').focus({ preventScroll: true }); });
  }

  async function load() {
    const el = document.getElementById('adLibraryBody');
    if (!el) return;
    try {
      const res = await fetch('ad-library.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.lib = await res.json();
      const select = document.getElementById('adLibraryRelease');
      Object.entries(state.lib.releases).reverse().forEach(([slug, r]) => select.append(new Option(r.title, slug)));
      select.addEventListener('change', () => { state.release = select.value; state.showAll = false; render(); });
      document.querySelectorAll('[data-library]').forEach((b) => b.addEventListener('click', () => {
        state.view = b.dataset.library;
        state.showAll = false;
        document.querySelectorAll('[data-library]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
        render();
      }));
      render();
    } catch (err) {
      console.error('ad-library', err);
      el.innerHTML = '<p class="empty-state">Could not load the ad library. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})(typeof window === 'undefined' ? globalThis : window);
