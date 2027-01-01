/* Wykres "Releases compared" w allstats (Marek 2027-01-01: porownanie wydan "bardziej w formie wykresu liniowego").
   Streamy ze Spotify liczone od dnia premiery, wiec dzien 1 kazdego wydania lezy w tym samym miejscu.
   Najnowsze wydanie i wybrane do porownania maja kolor, reszta jest szara w tle (wiecej niz 5 kolorow
   naraz nie da sie odroznic). Klikniecie nazwy dodaje albo zdejmuje linie.
   Dane: v_song_payback (tytul, premiera) i v_streams_daily przez /api/sb (stats-api.js). */
(function (root) {
  const DAY_MS = 24 * 3600 * 1000;
  const COLORS = ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b'];   // sprawdzone na tle panelu, takze dla daltonistow
  const DEFAULT_PICKS = ['raveforme', 'tecknolady', 'isabella'];            // trzy najwieksze wydania 2026
  const SINCE = '2025-12-01';
  const WEEK = 7;
  const SMOOTH_FROM = 60;        // przy dluzszym zakresie srednia z 7 dni, inaczej widac glownie weekendy
  const PAGE = 1000;

  // ---------- obliczenia (testy: tests/release-race.test.mjs) ----------
  const dayNumber = (day, released) => Math.round((Date.parse(day) - Date.parse(released)) / DAY_MS);
  const sum = (list) => list.reduce((s, v) => s + v, 0);

  /* [{slug, title, released, values: [dzien 1, dzien 2, ...]}], najnowsze pierwsze */
  function series(rows, songs, since) {
    return songs.filter((s) => s.released && s.released >= since).map((s) => {
      const byDay = new Map(rows.filter((r) => r.slug === s.slug).map((r) => [dayNumber(r.day, s.released), Number(r.streams || 0)]));
      const last = Math.max(-1, ...byDay.keys());
      return { slug: s.slug, title: s.title, released: s.released, values: Array.from({ length: last + 1 }, (_, i) => byDay.get(i) || 0) };
    }).filter((s) => s.values.length).sort((a, b) => (a.released < b.released ? 1 : -1));
  }

  const cumulative = (values) => values.reduce((out, v) => [...out, (out[out.length - 1] || 0) + v], []);
  const average7 = (values) => values.map((_, i) => {
    const part = values.slice(Math.max(0, i - WEEK + 1), i + 1);
    return sum(part) / part.length;
  });
  const firstDays = (values, n) => (values.length >= n ? sum(values.slice(0, n)) : null);

  // Tydzien 3 wobec tygodnia 2: trzy najwieksze wydania 2026 wtedy rosly, wiekszosc pozostalych spadala (vault 13.25).
  function week3Change(values) {
    if (values.length < 3 * WEEK) return null;
    const second = sum(values.slice(WEEK, 2 * WEEK));
    return second > 0 ? sum(values.slice(2 * WEEK, 3 * WEEK)) / second - 1 : null;
  }

  // Kolor nalezy do wydania: zdjecie jednej linii nie zmienia kolorow pozostalych.
  function toggle(picked, slug) {
    if (slug in picked) return Object.fromEntries(Object.entries(picked).filter(([s]) => s !== slug));
    const used = new Set(Object.values(picked));
    const free = COLORS.findIndex((_, i) => !used.has(i));
    return free < 0 ? picked : { ...picked, [slug]: free };
  }

  // Rozsuwa podpisy na koncach linii w pionie (ys rosnaco), zeby na siebie nie wchodzily.
  function spread(ys, gap, top, bottom) {
    const down = ys.reduce((out, y) => [...out, Math.max(y, out.length ? out[out.length - 1] + gap : top)], []);
    return down.reduceRight((out, y) => [Math.min(y, out.length ? out[0] - gap : bottom), ...out], []);
  }

  // Jedno zapytanie na wydanie: serwer (isSimpleQuery w worker.js) odrzuca nawiasy, wiec slug=in.(a,b) tu nie przejdzie.
  const songsPath = () => `v_song_payback?select=slug,title,released&released=gte.${SINCE}&order=released.desc`;
  const streamsPath = (song) => `v_streams_daily?select=day,slug,streams&slug=eq.${encodeURIComponent(song.slug)}&day=gte.${song.released}&order=day.asc`;

  root.MMRace = { songsPath, streamsPath, series, cumulative, average7, firstDays, week3Change, toggle, spread };
  if (typeof document === 'undefined') return;

  // ---------- wyglad ----------
  const state = { mode: 'daily', range: 28, list: [], picked: {} };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const compact = (n) => (n >= 1e6 ? `${+(n / 1e6).toFixed(1)}M` : n >= 1000 ? `${+(n / 1000).toFixed(1)}k` : String(Math.round(n)));
  const isSmooth = () => state.mode === 'daily' && state.range >= SMOOTH_FROM;

  function niceMax(v) {
    const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1))));
    return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
  }

  function shown(s) {
    const all = state.mode === 'total' ? cumulative(s.values) : isSmooth() ? average7(s.values) : s.values;
    return all.slice(0, state.range);
  }

  const W = 1000, H = 360, PL = 48, PR = 168, PT = 14, PB = 34, LABEL_GAP = 17, LABEL_RISE = 12, EDGE_SHARE = 0.8;

  function chartSvg() {
    const lines = state.list.map((s) => ({ ...s, points: shown(s), color: s.slug in state.picked ? COLORS[state.picked[s.slug]] : null }));
    const max = niceMax(Math.max(1, ...lines.flatMap((l) => l.points)));
    const x = (i) => PL + i * (W - PL - PR) / (state.range - 1);
    const y = (v) => PT + (H - PT - PB) * (1 - v / max);
    const path = (pts) => pts.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const grid = [0, 0.25, 0.5, 0.75, 1].map((f) => `<line x1="${PL}" x2="${W - PR}" y1="${y(max * f)}" y2="${y(max * f)}" class="rr-grid"/><text x="${PL - 8}" y="${y(max * f) + 4}" text-anchor="end" class="rr-axis">${compact(max * f)}</text>`).join('');
    const step = state.range <= WEEK ? 1 : state.range < SMOOTH_FROM ? WEEK : 2 * WEEK;
    const ticks = [1, ...Array.from({ length: Math.floor(state.range / step) }, (_, i) => (i + 1) * step)].filter((d, i, all) => all.indexOf(d) === i)
      .map((d) => `<text x="${x(d - 1)}" y="${H - 12}" text-anchor="middle" class="rr-axis">${d === 1 ? 'day 1' : d}</text>`).join('');
    const back = lines.filter((l) => !l.color).map((l) => `<polyline points="${path(l.points)}" class="rr-back"><title>${esc(l.title)}</title></polyline>`).join('');
    const front = lines.filter((l) => l.color).reverse();   // najnowsze rysowane na koncu, na wierzchu
    const isNewest = (l) => l.slug === state.list[0].slug;
    const drawn = front.map((l) => `<polyline points="${path(l.points)}" fill="none" stroke="${l.color}" stroke-width="${isNewest(l) ? 3.2 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`
      + `<circle cx="${x(l.points.length - 1).toFixed(1)}" cy="${y(l.points[l.points.length - 1]).toFixed(1)}" r="4.5" fill="${l.color}" class="rr-dot"/>`).join('');
    // podpisy: linie prawie pelne maja podpis przy krawedzi, krotsze nad swoim koncem; obie grupy sa rozsuwane
    const ends = front.map((l) => ({ ...l, ey: y(l.points[l.points.length - 1]), ex: x(l.points.length - 1) })).sort((a, b) => a.ey - b.ey);
    const reachesEdge = (l) => l.points.length >= state.range * EDGE_SHARE;
    const atEdge = ends.filter(reachesEdge), short = ends.filter((l) => !reachesEdge(l));
    const ly = spread(atEdge.map((l) => l.ey), LABEL_GAP, PT + 4, H - PB);
    const sy = spread(short.map((l) => l.ey - LABEL_RISE), LABEL_GAP, PT + 4, H - PB - LABEL_RISE);
    const label = (l, lx, yy) => `<text x="${lx}" y="${yy + 4}" class="rr-label${isNewest(l) ? ' rr-new' : ''}">${esc(l.title)} ${compact(l.points[l.points.length - 1])}</text>`;
    const labels = atEdge.map((l, i) => `<path d="M${l.ex + 6} ${l.ey} L${W - PR + 14} ${ly[i]} h6" stroke="${l.color}" class="rr-lead"/>${label(l, W - PR + 24, ly[i])}`).join('')
      + short.map((l, i) => label(l, l.ex + 12, sy[i])).join('');
    return {
      html: `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spotify streams counted from the release day, one line per release">${grid}${ticks}${back}${drawn}${labels}
        <line class="rr-cur" y1="${PT}" y2="${H - PB}" visibility="hidden"/><rect class="rr-hit" x="${PL}" y="${PT}" width="${W - PL - PR}" height="${H - PT - PB}" fill="transparent"/></svg>`,
      x, lines,
    };
  }

  function attachTip(box, chart) {
    const svg = box.querySelector('svg'), tip = box.querySelector('.rr-tip'), cur = box.querySelector('.rr-cur'), hit = box.querySelector('.rr-hit');
    const show = (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(state.range - 1, Math.round(((ev.clientX - r.left) * W / r.width - PL) / ((W - PL - PR) / (state.range - 1)))));
      const here = chart.lines.filter((l) => l.color && l.points.length > i).sort((a, b) => b.points[i] - a.points[i]);
      cur.setAttribute('x1', chart.x(i)); cur.setAttribute('x2', chart.x(i)); cur.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>Day ${i + 1}</b>${here.map((l) => `<span><i style="background:${l.color}"></i><strong>${num(l.points[i])}</strong> ${esc(l.title)}</span>`).join('')}`;
      tip.style.display = 'block';
      const left = chart.x(i) / W * r.width, w = tip.offsetWidth;
      tip.style.left = `${Math.max(0, left > r.width / 2 ? left - w - 14 : left + 14)}px`;
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    // palec: dymek zostaje po podniesieniu, do nastepnego dotkniecia
    hit.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'touch') return; tip.style.display = 'none'; cur.setAttribute('visibility', 'hidden'); });
  }

  function tableHtml() {
    const cell = (v) => (v == null ? '<td class="rr-na">not yet</td>' : `<td>${num(v)}</td>`);
    const change = (v) => (v == null ? '<td class="rr-na">not yet</td>' : `<td class="${v > 0 ? 'rr-up' : 'rr-down'}">${v > 0 ? '▲ +' : '▼ −'}${Math.abs(Math.round(v * 100))}%</td>`);
    return `<div class="rr-scroll"><table class="rr-table"><thead><tr><th>Release</th><th>Day 1</th><th>7 days</th><th>28 days</th><th>All time</th><th title="Streams in week 3 compared with week 2">Week 3 vs week 2</th></tr></thead><tbody>${state.list.map((s) =>
      `<tr><td>${esc(s.title)} <small>${esc(s.released)}</small></td>${cell(s.values[0])}${cell(firstDays(s.values, 7))}${cell(firstDays(s.values, 28))}${cell(sum(s.values))}${change(week3Change(s.values))}</tr>`).join('')}</tbody></table></div>`;
  }

  function render() {
    const el = document.getElementById('raceBody');
    if (!state.list.length) { el.innerHTML = '<p class="empty-state">No Spotify data yet.</p>'; return; }
    const chart = chartSvg();
    const isFull = Object.keys(state.picked).length >= COLORS.length;
    const names = state.list.map((s) => {
      const on = s.slug in state.picked;
      return `<button type="button" data-slug="${esc(s.slug)}" aria-pressed="${on}" ${!on && isFull ? 'disabled title="Take one line off first"' : ''}><i style="background:${on ? COLORS[state.picked[s.slug]] : 'rgba(255,255,255,.28)'}"></i>${esc(s.title)}</button>`;
    }).join('');
    el.innerHTML = `<div class="rr-names" role="group" aria-label="Releases on the chart">${names}</div>
      <div class="rr-chart">${chart.html}<div class="rr-tip"></div></div>
      <p class="rr-note">${state.mode === 'total' ? 'All streams since the release.' : isSmooth() ? 'Streams a day, average of 7 days.' : 'Streams a day.'} Click a name to add or remove a line. Spotify shows a day after two days.</p>
      ${tableHtml()}
      <p class="rr-note">Week 3 is an early sign: Rave For Me, Teckno Lady and Isabella grew then, most other releases fell. Only a few releases so far, so treat it as a hint.</p>`;
    attachTip(el.querySelector('.rr-chart'), chart);
    el.querySelectorAll('.rr-names button').forEach((b) => b.addEventListener('click', () => {
      state.picked = toggle(state.picked, b.dataset.slug);
      render();
      const again = el.querySelector(`.rr-names button[data-slug="${CSS.escape(b.dataset.slug)}"]`);
      if (again) again.focus();
    }));
  }

  async function read(path) {
    const out = [];
    for (let offset = 0; ; offset += PAGE) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&limit=${PAGE}&offset=${offset}`, { headers: { apikey: SUPABASE_ANON_KEY } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const page = await res.json();
      out.push(...page);
      if (page.length < PAGE) return out;
    }
  }

  async function load() {
    const el = document.getElementById('raceBody');
    if (!el) return;
    try {
      const songs = await read(songsPath());
      const rows = (await Promise.all(songs.map((s) => read(streamsPath(s))))).flat();
      state.list = series(rows, songs, SINCE);
      const first = state.list.length ? [state.list[0].slug] : [];
      if (!Object.keys(state.picked).length) state.picked = [...new Set([...first, ...DEFAULT_PICKS])].filter((s) => state.list.some((l) => l.slug === s)).reduce(toggle, {});
      render();
    } catch (err) {
      console.error('release-race', err);
      el.innerHTML = '<p class="empty-state">Could not load the comparison. Refresh the page.</p>';
    }
  }

  root.MMTabs.onFirstShow(['race'], load);
  document.addEventListener('mm-distrokid-imported', () => { if (root.MMTabs.wasShown('race')) load(); });   // po Update data
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-race]').forEach((b) => b.addEventListener('click', () => {
      const [key, value] = b.dataset.race.split(':');
      state[key] = key === 'range' ? Number(value) : value;
      document.querySelectorAll(`[data-race^="${key}:"]`).forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
      if (state.list.length) render();
    }));
  });
})(typeof window === 'undefined' ? globalThis : window);
