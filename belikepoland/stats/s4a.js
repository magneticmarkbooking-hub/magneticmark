/* Panel "Spotify for Artists" w stylu strony S4A (Marek 2026-12-04): kafelki Streams, Listeners,
   Streams / Listener, Playlist adds, Saves z sumami 28 dni (s4a_totals, liczby 1:1 jak w S4A)
   i zmiana do poprzednich 28 dni; klik w kafelek zmienia wykres. Wykres warstwowy z wybranej
   metryki, na nim linie ze strony wydania (Views, Clicks, Listens 30 s+) na prawej osi,
   wlaczane przyciskami. Dane strony z buildDailyMap(dailyEventsCache) ze stats.js.
   Dane S4A z funkcji s4a-sync (dwa razy dziennie). Wymaga stats-api.js i RELEASE_SLUG. */
(function () {
  const METRICS = [
    { key: 'streams', label: 'Streams' },
    { key: 'listeners', label: 'Listeners' },
    { key: 'streams_per_listener', label: 'Streams / Listener', dec: 3 },
    { key: 'playlist_adds', label: 'Playlist adds' },
    { key: 'saves', label: 'Saves' },
  ];
  const OVERLAYS = [
    { key: 'views', label: 'Views', color: '#8b5cf6', on: false },
    { key: 'clicks', label: 'Clicks', color: '#facc15', on: true },
    { key: 'listens', label: 'Listens 30 s+', color: '#ff7ae0', on: true },
  ];
  const S4A_LINE = '#3d91f4';
  const state = { metric: 'streams', rows: [], totals: null, status: '', extra: '' };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n, dec) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });

  const css = `.s4a-tabs{display:flex;flex-wrap:wrap;gap:4px;margin:6px 0 14px}
.s4a-tab{flex:1 1 150px;text-align:left;padding:12px 14px;border-radius:6px;border:0;background:transparent;color:rgba(255,255,255,.65);cursor:pointer;font:inherit;transition:background .15s}
.s4a-tab:hover{background:rgba(255,255,255,.05)}
.s4a-tab.on{background:rgba(255,255,255,.1);color:#fff}
.s4a-tab span{display:block;font-size:13px}
.s4a-tab b{display:block;font-size:17px;color:#fff;margin-top:4px;font-variant-numeric:tabular-nums}
.s4a-tab i{font-style:normal;font-size:11px;margin-left:6px}
.s4a-up{color:#1ed760}.s4a-down{color:#f87171}
.s4a-ovl{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.s4a-chipbtn{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:rgba(255,255,255,.04);color:rgba(255,255,255,.55);font:inherit;font-size:12px;cursor:pointer}
.s4a-chipbtn.on{color:#fff;background:rgba(255,255,255,.1)}
.s4a-chipbtn em{width:9px;height:9px;border-radius:50%;display:inline-block}
.s4a-chart{position:relative}
.s4a-chart svg{width:100%;height:auto;display:block}
.s4a-tip{position:absolute;pointer-events:none;background:#181818;border:1px solid rgba(255,255,255,.15);border-radius:6px;padding:8px 10px;font-size:12px;line-height:1.5;white-space:nowrap;display:none;z-index:5}
.s4a-summary{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0 0}
.s4a-chip{font-size:12px;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.7)}
.s4a-chip b{color:#fff;margin-left:4px}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  async function api(path) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  // Ladna gorna granica osi: 1, 2, 2.5, 5 razy potega 10.
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  // Gladka krzywa monotoniczna (bez przestrzeliwania ponizej zera), jak na wykresie S4A.
  function smoothPath(pts) {
    if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
    const n = pts.length, d = [], m = [];
    for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
    m.push(d[0]);
    for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2);
    m.push(d[n - 2]);
    let s = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
    for (let i = 0; i < n - 1; i++) {
      const h = (pts[i + 1][0] - pts[i][0]) / 3;
      s += ` C${(pts[i][0] + h).toFixed(1)},${(pts[i][1] + m[i] * h).toFixed(1)} ${(pts[i + 1][0] - h).toFixed(1)},${(pts[i + 1][1] - m[i + 1] * h).toFixed(1)} ${pts[i + 1][0].toFixed(1)},${pts[i + 1][1].toFixed(1)}`;
    }
    return s;
  }

  function metricValue(r, key) {
    if (key === 'streams_per_listener') return r.listeners ? r.streams / r.listeners : 0;
    return r[key] || 0;
  }

  function pageDaily() {
    try {
      if (typeof buildDailyMap === 'function' && typeof dailyEventsCache !== 'undefined' && dailyEventsCache.length) {
        return buildDailyMap(dailyEventsCache);
      }
    } catch (e) { /* stats.js jeszcze nie gotowe */ }
    return null;
  }

  function tabsHtml() {
    return METRICS.map((m) => {
      const t = state.totals && state.totals[m.key];
      const sum = m.key === 'streams_per_listener' ? null : state.rows.reduce((s, r) => s + (r[m.key] || 0), 0);
      const val = t ? Number(t.current_period_agg) : sum;
      const pct = t && t.period_change_pct != null && t.period_change_pct !== '' ? Number(t.period_change_pct) : null;
      const change = pct == null || !isFinite(pct) ? '' : `<i class="${pct >= 0 ? 's4a-up' : 's4a-down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(0)}%</i>`;
      return `<button type="button" class="s4a-tab${m.key === state.metric ? ' on' : ''}" data-m="${m.key}"><span>${m.label}${change}</span><b>${val == null ? '—' : fmt(val, m.dec)}</b></button>`;
    }).join('');
  }

  function overlayHtml(page) {
    const s4a = `<span class="s4a-chipbtn on" style="cursor:default"><em style="background:${S4A_LINE}"></em>Spotify (left axis)</span>`;
    if (!page) return `<div class="s4a-ovl">${s4a}</div>`;
    return `<div class="s4a-ovl">${s4a}${OVERLAYS.map((o) =>
      `<button type="button" class="s4a-chipbtn${o.on ? ' on' : ''}" data-o="${o.key}"><em style="background:${o.color}"></em>${o.label}</button>`).join('')}
      <span class="s4a-chipbtn" style="cursor:default;border:0;background:none">this page, right axis</span></div>`;
  }

  function chartSvg(days, page) {
    const metric = METRICS.find((m) => m.key === state.metric);
    const W = 900, H = 260, PL = 52, PR = page ? 40 : 14, PT = 14, PB = 28;
    const vals = days.map((r) => metricValue(r, state.metric));
    const max = niceMax(Math.max(...vals));
    const ovl = page ? OVERLAYS.filter((o) => o.on && days.some((r) => page[r.day] && page[r.day][o.key] != null)) : [];
    const omax = niceMax(Math.max(1, ...ovl.flatMap((o) => days.map((r) => (page[r.day] || {})[o.key] || 0))));
    const x = (i) => PL + (days.length === 1 ? 0 : i * (W - PL - PR) / (days.length - 1));
    const y = (v, top) => PT + (H - PT - PB) * (1 - v / top);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Spotify ${esc(metric.label)} per day">`;
    [0, 0.5, 1].forEach((f) => {
      svg += `<line x1="${PL}" x2="${W - PR}" y1="${y(max * f, max)}" y2="${y(max * f, max)}" stroke="rgba(255,255,255,${f ? 0.25 : 0.4})" stroke-width="1"/>` +
        `<text x="${PL - 8}" y="${y(max * f, max) + 4}" text-anchor="end" font-size="11" fill="rgba(255,255,255,.55)">${fmt(max * f, metric.dec && max < 10 ? 1 : 0)}</text>`;
      if (ovl.length) svg += `<text x="${W - PR + 8}" y="${y(omax * f, omax) + 4}" font-size="11" fill="${ovl[ovl.length - 1].color}">${fmt(omax * f)}</text>`;
    });
    const step = Math.ceil(days.length / 7);
    days.forEach((r, i) => {
      if (i % step === 0 || i === days.length - 1) svg += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.55)">${r.day.slice(5).replace('-', '/')}</text>`;
    });
    const pts = vals.map((v, i) => [x(i), y(v, max)]);
    const line = smoothPath(pts);
    svg += `<path d="${line} L${x(days.length - 1)},${y(0, max)} L${x(0)},${y(0, max)} Z" fill="${S4A_LINE}" fill-opacity="0.18"/>` +
      `<path d="${line}" fill="none" stroke="${S4A_LINE}" stroke-width="2.2"/>`;
    ovl.forEach((o) => {
      const op = days.map((r, i) => [x(i), y((page[r.day] || {})[o.key] || 0, omax)]);
      svg += `<path d="${smoothPath(op)}" fill="none" stroke="${o.color}" stroke-width="1.8" stroke-dasharray="${o.key === 'views' ? '4 3' : ''}"/>`;
    });
    svg += `<line class="s4a-cursor" x1="0" x2="0" y1="${PT}" y2="${H - PB}" stroke="rgba(255,255,255,.4)" visibility="hidden"/>`;
    svg += `<rect x="${PL}" y="${PT}" width="${W - PL - PR}" height="${H - PT - PB}" fill="transparent" class="s4a-hit"/></svg>`;
    return { svg, geo: { W, PL, PR, n: days.length, x }, ovl };
  }

  function attachTooltip(box, days, page, geo, ovl) {
    const svgEl = box.querySelector('svg');
    const tip = box.querySelector('.s4a-tip');
    const cursor = box.querySelector('.s4a-cursor');
    const metric = METRICS.find((m) => m.key === state.metric);
    box.querySelector('.s4a-hit').addEventListener('mousemove', (ev) => {
      const r = svgEl.getBoundingClientRect();
      const vx = (ev.clientX - r.left) * geo.W / r.width;
      const i = Math.max(0, Math.min(geo.n - 1, Math.round((vx - geo.PL) / ((geo.W - geo.PL - geo.PR) / Math.max(1, geo.n - 1)))));
      const d = days[i];
      cursor.setAttribute('x1', geo.x(i)); cursor.setAttribute('x2', geo.x(i)); cursor.setAttribute('visibility', 'visible');
      const p = page && page[d.day] ? page[d.day] : null;
      tip.innerHTML = `<strong>${esc(d.day)}</strong><br>${metric.label}: <b>${fmt(metricValue(d, state.metric), metric.dec)}</b>` +
        (p ? ovl.map((o) => `<br><span style="color:${o.color}">●</span> ${o.label}: <b>${fmt(p[o.key])}</b>`).join('') : '');
      tip.style.display = 'block';
      const left = (geo.x(i) / geo.W) * r.width;
      // po przeciwnej stronie kursora niz polowa wykresu, zeby nie zaslanial ogladanego miejsca
      const pos = left > r.width / 2 ? left - tip.offsetWidth - 16 : left + 16;
      tip.style.left = Math.min(Math.max(0, pos), Math.max(0, r.width - tip.offsetWidth)) + 'px';
      tip.style.top = '0px';
    });
    box.querySelector('.s4a-hit').addEventListener('mouseleave', () => { tip.style.display = 'none'; cursor.setAttribute('visibility', 'hidden'); });
  }

  function render() {
    const el = document.getElementById('s4aTable');
    if (!el || !state.rows.length) return;
    const days = state.rows.slice().sort((a, b) => (a.day < b.day ? -1 : 1));
    const page = pageDaily();
    const { svg, geo, ovl } = chartSvg(days, page);
    el.innerHTML = `<div class="s4a-tabs">${tabsHtml()}</div>${overlayHtml(page)}
      <div class="s4a-chart">${svg}<div class="s4a-tip"></div></div>
      ${state.extra}<p class="panel-foot">${state.status}. Last 28 days from Spotify for Artists, updated twice a day with about one day of delay. ▲▼ = change vs the previous 28 days.</p>`;
    el.querySelectorAll('.s4a-tab').forEach((b) => b.addEventListener('click', () => { state.metric = b.dataset.m; render(); }));
    el.querySelectorAll('button[data-o]').forEach((b) => b.addEventListener('click', () => {
      const o = OVERLAYS.find((x) => x.key === b.dataset.o); o.on = !o.on; render();
    }));
    attachTooltip(el.querySelector('.s4a-chart'), days, page, geo, ovl);
  }

  // Sumuje kilka utworow wydania (zwykle jeden) w jeden szereg i jedne sumy.
  function mergeTotals(list) {
    if (list.length === 1) return list[0].data;
    if (!list.length) return null;
    const out = {};
    ['streams', 'listeners', 'saves', 'playlist_adds'].forEach((k) => {
      out[k] = { current_period_agg: list.reduce((s, t) => s + Number((t.data[k] || {}).current_period_agg || 0), 0) };
    });
    return out;
  }

  async function load() {
    const panel = document.getElementById('s4aPanel');
    const el = document.getElementById('s4aTable');
    if (!panel || !el) return;
    try {
      const slug = encodeURIComponent(RELEASE_SLUG);
      const [tracks, ads, camps, logs] = await Promise.all([
        api(`s4a_tracks?release_slug=eq.${slug}&select=track_id,title`),
        api(`ad_guard_adsets?release_slug=eq.${slug}&select=spend_total`),
        api(`ad_guard_campaigns?release_slug=eq.${slug}&select=day1`),
        api('s4a_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
      ]);
      panel.hidden = false;
      const last = (logs || [])[0];
      state.status = last ? `Last sync ${new Date(last.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}${last.ok ? '' : ' · ERROR: ' + esc(last.message)}` : 'Not synced yet';
      if (!tracks || !tracks.length) {
        el.innerHTML = `<p class="empty-state">The track is not linked yet. It is added after the release, when its Spotify ID is known.</p><p class="panel-foot">${state.status}</p>`;
        return;
      }
      // Po jednym zapytaniu na utwor: worker /api/sb odrzuca nawiasy, wiec bez track_id=in.(...)
      const q = (t, table, sel) => api(`${table}?track_id=eq.${encodeURIComponent(t.track_id)}&select=${sel}`);
      const [daily, totals] = await Promise.all([
        Promise.all(tracks.map((t) => q(t, 's4a_daily', 'day,streams,listeners,saves,playlist_adds&order=day.desc&limit=400'))),
        Promise.all(tracks.map((t) => q(t, 's4a_totals', 'data'))),
      ]);
      const byDay = {};
      daily.flat().forEach((d) => {
        const r = byDay[d.day] || (byDay[d.day] = { day: d.day, streams: 0, listeners: 0, saves: 0, playlist_adds: 0 });
        ['streams', 'listeners', 'saves', 'playlist_adds'].forEach((k) => { r[k] += Number(d[k] || 0); });
      });
      state.rows = Object.values(byDay).sort((a, b) => (a.day < b.day ? 1 : -1)).slice(0, 28);
      state.totals = mergeTotals(totals.flat());
      const start = camps && camps[0] ? camps[0].day1 : null;
      const since = state.rows.filter((r) => start && r.day >= start).reduce((s, r) => s + r.streams, 0);
      const spend = (ads || []).reduce((s, a) => s + Number(a.spend_total || 0), 0);
      const chip = (label, value) => `<span class="s4a-chip">${label} <b>${value}</b></span>`;
      state.extra = start ? `<div class="s4a-summary">${chip('Streams since ' + esc(start), fmt(since))}${spend > 0 && since > 0 ? chip('Ad cost per stream', '$' + (spend / since).toFixed(3)) : ''}</div>` : '';
      render();
      // Linie strony dochodza, gdy stats.js pobierze zdarzenia.
      let tries = 0;
      const wait = setInterval(() => {
        if (pageDaily() || ++tries > 40) { clearInterval(wait); if (tries <= 40) render(); }
      }, 500);
    } catch (err) {
      panel.hidden = false;
      el.innerHTML = '<p class="empty-state">Could not load Spotify data. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})();
