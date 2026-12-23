/* Panel "Spotify insights" pod panelem Spotify for Artists (Marek 2026-12-04):
   1) zarobek i zwrot wydania (streamy S4A x 3,26 USD / 1000 kontra wydatek Meta),
   2) przyrost: streamy dziennie przed reklamami, w trakcie, po ich koncu i teraz,
   3) skad sa streamy (S4A source of streams): algorytm, playlisty, biblioteka, profil, z wykresem
      algorytm kontra aktywni sluchacze dzien po dniu i wydatkiem na reklamy,
   4) kraje: streamy S4A z 28 dni kontra klikniecia na stronie wydania w tym samym oknie.
   Dane przez /api/sb (stats-api.js): v_release_payback, v_spend_daily, s4a_sources, s4a_countries,
   s4a_tracks, s4a_daily; klikniecia z dailyEventsCache (stats.js). */
(function () {
  const RATE_PER_1000 = 3.26;
  const SOURCE_LABELS = {
    PERSONALIZED_PLAYLISTS_AUTOPLAY_AND_MIXES: ['Algorithm (autoplay, Radio, mixes, Discover)', '#3d91f4'],
    EDITORIAL_AND_PERSONALIZED_EDITORIAL_PLAYLIST: ['Spotify editorial playlists', '#22d3ee'],
    OTHER_LISTENERS_PLAYLISTS: ["Other listeners' playlists", '#a78bfa'],
    LISTENERS_OWN_PLAYLIST_AND_LIBRARY: ["Listeners' own playlists & library", '#1ed760'],
    ARTIST_PROFILE_AND_CATALOG: ['Your profile & catalog', '#facc15'],
    QUEUE_AND_OTHER_ACTIVE: ['Queue, search and other active', '#fb923c'],
    OTHER: ['Other', 'rgba(255,255,255,.35)'],
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const usd = (n, dec) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 0 });
  const earn = (s) => s * RATE_PER_1000 / 1000;
  const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  let regionNames = null;
  try { regionNames = new Intl.DisplayNames(['en'], { type: 'region' }); } catch (e) { /* stara przegladarka */ }
  const countryName = (c) => { try { return (regionNames && regionNames.of(c)) || c; } catch (e) { return c; } };

  const css = `.si-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:4px 0 18px}
.si-kpi{background:rgba(255,255,255,.05);border-radius:8px;padding:11px 13px}
.si-kpi span{display:block;font-size:12px;color:rgba(255,255,255,.6)}
.si-kpi b{display:block;font-size:19px;color:#fff;margin-top:3px;font-variant-numeric:tabular-nums}
.si-kpi i{font-style:normal;font-size:11px;color:rgba(255,255,255,.5)}
.si-good b{color:#1ed760}.si-warn b{color:#facc15}
.si-h3{font-size:14px;color:#fff;margin:18px 0 8px;font-weight:700}
.si-bars{display:grid;gap:6px}
.si-bar{display:grid;grid-template-columns:minmax(180px,260px) 1fr 110px;gap:10px;align-items:center;font-size:13px}
.si-bar .t{height:8px;border-radius:4px;background:rgba(255,255,255,.08);overflow:hidden}
.si-bar .t i{display:block;height:100%}
.si-bar .v{text-align:right;font-variant-numeric:tabular-nums;color:rgba(255,255,255,.8)}
.si-chart svg{width:100%;height:auto;display:block}
.si-legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:rgba(255,255,255,.6);margin:4px 0}
.si-legend em{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.si-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.si-table th,.si-table td{padding:6px 9px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.si-table th:first-child,.si-table td:first-child{text-align:left}
.si-table th{color:rgba(255,255,255,.55);font-weight:600}
.si-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:22px}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  async function api(path) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  const kpi = (label, value, note, cls) => `<div class="si-kpi ${cls || ''}"><span>${label}</span><b>${value}</b>${note ? `<i>${note}</i>` : ''}</div>`;
  const avg = (rows, from, to) => {
    const sel = rows.filter((r) => r.day >= from && r.day <= to);
    return sel.length ? sel.reduce((s, r) => s + r.streams, 0) / sel.length : null;
  };

  function moneyHtml(pb, daily) {
    const spend = Number(pb.spend_usd || 0), earned = earn(Number(pb.streams_total || 0));
    const last = daily[daily.length - 1];
    const week = daily.slice(-7).reduce((s, r) => s + r.streams, 0) / Math.max(1, Math.min(7, daily.length));
    const ret = spend > 0 ? earned / spend : null;
    return `<div class="si-grid">
      ${kpi('Earned ' + (last ? last.day.slice(5).replace('-', '/') : ''), usd(earn(last ? last.streams : 0), 2), num(last ? last.streams : 0) + ' streams')}
      ${kpi('Earning per day now', usd(earn(week), 2), 'avg of last 7 days')}
      ${kpi('Earned since release', usd(earned), num(pb.streams_total) + ' streams')}
      ${kpi('Ad spend', usd(spend), pb.ads_from ? pb.ads_from + ' → ' + pb.ads_to : 'no ads yet')}
      ${kpi('Return', ret == null ? '—' : Math.round(ret * 100) + '%', ret == null ? '' : ret >= 1 ? 'paid back' : usd(spend - earned) + ' to go', ret == null ? '' : ret >= 1 ? 'si-good' : 'si-warn')}
    </div>`;
  }

  // Przyrost: srednie streamy dziennie przed reklamami, w trakcie, 7 dni po koncu i ostatnie 7 dni.
  function upliftHtml(pb, daily) {
    if (!pb.ads_from || !daily.length) return '';
    const last = daily[daily.length - 1].day;
    const before = avg(daily, addDays(pb.ads_from, -7), addDays(pb.ads_from, -1));
    const during = avg(daily, pb.ads_from, pb.ads_to);
    const ended = pb.ads_to < addDays(last, -1);
    const after = ended ? avg(daily, addDays(pb.ads_to, 1), addDays(pb.ads_to, 7)) : null;
    const now = avg(daily, addDays(last, -6), last);
    const keep = during && now != null ? now / during : null;
    return `<div class="si-h3">Streams per day around the ads</div><div class="si-grid">
      ${kpi('7 days before ads', before == null ? 'released with ads' : num(before), '')}
      ${kpi('While ads ran', during == null ? '—' : num(during), pb.ads_from + ' → ' + pb.ads_to)}
      ${kpi('7 days after ads', after == null ? (ended ? '—' : 'ads still running') : num(after), '')}
      ${kpi('Last 7 days', now == null ? '—' : num(now), keep == null ? '' : Math.round(keep * 100) + '% of the ad period', keep != null && keep >= 1 ? 'si-good' : '')}
    </div>`;
  }

  // Zrodla: zbior 28 dni jako paski i 120 dni jako wykres algorytm/aktywni/inne z wydatkiem.
  function sourcesHtml(src, spendByDay) {
    if (!src.length) return '';
    const byDay = {};
    src.forEach((r) => { (byDay[r.day] = byDay[r.day] || {})[r.source] = r.streams; });
    const days = Object.keys(byDay).sort();
    const last28 = days.slice(-28);
    const sum = (k) => last28.reduce((s, d) => s + ((byDay[d] || {})[k] || 0), 0);
    const active = sum('ALL_ACTIVE_SOURCES'), programmed = sum('ALL_PROGRAMMED_SOURCES'), other = sum('OTHER');
    const parts = {
      PERSONALIZED_PLAYLISTS_AUTOPLAY_AND_MIXES: sum('PERSONALIZED_PLAYLISTS_AUTOPLAY_AND_MIXES'),
      EDITORIAL_AND_PERSONALIZED_EDITORIAL_PLAYLIST: sum('EDITORIAL_AND_PERSONALIZED_EDITORIAL_PLAYLIST'),
      OTHER_LISTENERS_PLAYLISTS: sum('OTHER_LISTENERS_PLAYLISTS'),
      LISTENERS_OWN_PLAYLIST_AND_LIBRARY: sum('LISTENERS_OWN_PLAYLIST_AND_LIBRARY'),
      ARTIST_PROFILE_AND_CATALOG: sum('ARTIST_PROFILE_AND_CATALOG'),
      OTHER: other,
    };
    parts.QUEUE_AND_OTHER_ACTIVE = Math.max(0, active - parts.LISTENERS_OWN_PLAYLIST_AND_LIBRARY - parts.ARTIST_PROFILE_AND_CATALOG);
    const total = active + programmed + other || 1;
    const bars = Object.entries(parts).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
      const [label, color] = SOURCE_LABELS[k];
      return `<div class="si-bar"><span>${label}</span><span class="t"><i style="width:${(v / total * 100).toFixed(1)}%;background:${color}"></i></span><span class="v">${num(v)} · ${(v / total * 100).toFixed(0)}%</span></div>`;
    }).join('');
    // wykres warstwowy: zaprogramowane (algorytm + playlisty), aktywne, inne
    const W = 900, H = 200, PL = 50, PR = 48, PT = 10, PB = 24;
    const series = [['ALL_PROGRAMMED_SOURCES', '#3d91f4'], ['ALL_ACTIVE_SOURCES', '#1ed760'], ['OTHER', 'rgba(255,255,255,.35)']];
    const tops = days.map((d) => series.reduce((s, [k]) => s + ((byDay[d] || {})[k] || 0), 0));
    const max = niceMax(Math.max(1, ...tops));
    const smax = niceMax(Math.max(1, ...days.map((d) => spendByDay[d] || 0)));
    const x = (i) => PL + (days.length < 2 ? 0 : i * (W - PL - PR) / (days.length - 1));
    const y = (v, top) => PT + (H - PT - PB) * (1 - v / top);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Stream sources per day">`;
    [0, 0.5, 1].forEach((f) => {
      svg += `<line x1="${PL}" x2="${W - PR}" y1="${y(max * f, max)}" y2="${y(max * f, max)}" stroke="rgba(255,255,255,${f ? .12 : .3})"/><text x="${PL - 6}" y="${y(max * f, max) + 4}" text-anchor="end" font-size="11" fill="rgba(255,255,255,.55)">${num(max * f)}</text>` +
        `<text x="${W - PR + 6}" y="${y(smax * f, smax) + 4}" font-size="11" fill="#f87171">${usd(smax * f)}</text>`;
    });
    const step = Math.ceil(days.length / 8);
    days.forEach((d, i) => { if (i % step === 0 || i === days.length - 1) svg += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.55)">${d.slice(5).replace('-', '/')}</text>`; });
    const base = days.map(() => 0);
    series.forEach(([k, color]) => {
      const top = days.map((d, i) => base[i] + ((byDay[d] || {})[k] || 0));
      svg += `<polygon points="${top.map((v, i) => `${x(i).toFixed(1)},${y(v, max).toFixed(1)}`).join(' ')} ${base.map((v, i) => `${x(i).toFixed(1)},${y(v, max).toFixed(1)}`).reverse().join(' ')}" fill="${color}" fill-opacity=".8"/>`;
      top.forEach((v, i) => { base[i] = v; });
    });
    svg += `<polyline points="${days.map((d, i) => `${x(i).toFixed(1)},${y(spendByDay[d] || 0, smax).toFixed(1)}`).join(' ')}" fill="none" stroke="#f87171" stroke-width="1.6" stroke-dasharray="4 3"/></svg>`;
    return `<div class="si-h3">Where streams come from (last 28 days) · algorithm and playlists ${(programmed / total * 100).toFixed(0)}%</div>
      <div class="si-bars">${bars}</div>
      <div class="si-legend" style="margin-top:14px"><span><em style="background:#3d91f4"></em>Algorithm &amp; playlists</span><span><em style="background:#1ed760"></em>Active (library, profile, queue)</span><span><em style="background:rgba(255,255,255,.35)"></em>Other</span><span><em style="background:#f87171"></em>Ad spend (right axis)</span></div>
      <div class="si-chart">${svg}</div>`;
  }

  // Kraje: streamy S4A z 28 dni i klikniecia w przycisk na stronie w tym samym oknie.
  function countriesHtml(countries) {
    if (!countries.length) return '';
    const from = countries[0].from_date, to = countries[0].to_date;
    const clicks = {};
    try {
      (typeof dailyEventsCache !== 'undefined' ? dailyEventsCache : []).forEach((ev) => {
        const day = (ev.created_at || '').slice(0, 10);
        if (ev.event_type === 'click' && day >= from && day <= to && ev.country) clicks[ev.country] = (clicks[ev.country] || 0) + 1;
      });
    } catch (e) { /* stats.js bez danych */ }
    const codes = new Set([...countries.map((c) => c.country), ...Object.keys(clicks)]);
    const streams = Object.fromEntries(countries.map((c) => [c.country, c.streams]));
    const rows = [...codes].map((c) => ({ c, s: streams[c] || 0, k: clicks[c] || 0 })).sort((a, b) => b.s - a.s).slice(0, 15);
    const clickOnly = [...codes].map((c) => ({ c, s: streams[c] || 0, k: clicks[c] || 0 })).filter((r) => r.k >= 10).sort((a, b) => (a.s / a.k) - (b.s / b.k)).slice(0, 8);
    const tr = (r) => `<tr><td>${esc(countryName(r.c))}</td><td>${num(r.s)}</td><td>${num(r.k)}</td><td>${r.k ? (r.s / r.k).toFixed(1) : '—'}</td></tr>`;
    return `<div class="si-h3">Countries · ${from} → ${to}</div><div class="si-cols">
      <div><table class="si-table"><thead><tr><th>Top by Spotify streams</th><th>Streams</th><th>Page clicks</th><th>Streams / click</th></tr></thead><tbody>${rows.map(tr).join('')}</tbody></table></div>
      <div><table class="si-table"><thead><tr><th>Most clicks, fewest streams</th><th>Streams</th><th>Page clicks</th><th>Streams / click</th></tr></thead><tbody>${clickOnly.map(tr).join('') || '<tr><td colspan="4">Not enough clicks yet</td></tr>'}</tbody></table>
      <p class="panel-foot">Countries with at least 10 clicks, sorted by streams per click. Low numbers point to countries to cut from targeting.</p></div></div>`;
  }

  async function load() {
    const el = document.getElementById('s4aInsights');
    const panel = document.getElementById('s4aInsightsPanel');
    if (!el || !panel) return;
    try {
      const slug = encodeURIComponent(RELEASE_SLUG);
      const [tracks, payback, spend] = await Promise.all([
        api(`s4a_tracks?release_slug=eq.${slug}&select=track_id`),
        api(`v_release_payback?slug=eq.${slug}&select=*`),
        api(`v_spend_daily?slug=eq.${slug}&select=day,spend_usd&order=day.asc`),
      ]);
      if (!tracks.length || !payback.length) return;
      const id = encodeURIComponent(tracks[0].track_id);
      const [daily, src, countries] = await Promise.all([
        api(`s4a_daily?track_id=eq.${id}&select=day,streams&order=day.asc&limit=400`),
        api(`s4a_sources?track_id=eq.${id}&select=day,source,streams&order=day.asc&limit=2000`),
        api(`s4a_countries?track_id=eq.${id}&select=country,streams,from_date,to_date&order=streams.desc&limit=300`),
      ]);
      const spendByDay = Object.fromEntries(spend.map((r) => [r.day, Number(r.spend_usd || 0)]));
      const draw = () => {
        el.innerHTML = moneyHtml(payback[0], daily) + upliftHtml(payback[0], daily) + sourcesHtml(src, spendByDay) + countriesHtml(countries) +
          `<p class="panel-foot">Earnings = Spotify streams × $${RATE_PER_1000} per 1,000 (net DistroKid rate). Sources and countries from Spotify for Artists, updated twice a day.</p>`;
      };
      panel.hidden = false;
      draw();
      // klikniecia wg kraju dochodza, gdy stats.js pobierze zdarzenia
      let tries = 0;
      const wait = setInterval(() => {
        const ready = typeof dailyEventsCache !== 'undefined' && dailyEventsCache.length;
        if (ready || ++tries > 40) { clearInterval(wait); if (ready) draw(); }
      }, 500);
    } catch (err) {
      panel.hidden = false;
      el.innerHTML = '<p class="empty-state">Could not load Spotify insights. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})();
