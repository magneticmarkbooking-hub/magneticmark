/* Panel "Earnings & payback" w allstats (Marek 2026-12-04).
   Zarobek ze streamow Spotify (S4A, cały katalog) dzien po dniu kontra wydatek na reklamy Meta,
   i czy kazde wydanie sie zwrocilo. Stawka: 3,26 USD netto za 1000 streamow S4A (wyplaty DistroKid,
   pamiec distrokid-wyplaty-prognoza). Dane: widoki v_streams_daily, v_spend_daily, v_release_payback
   przez /api/sb (stats-api.js). Pieniadze przychodza z DistroKid okolo 57 dni po miesiacu. */
(function () {
  const RATE_PER_1000 = 3.26;
  const PALETTE = ['#3d91f4', '#ff7ae0', '#facc15', '#1ed760', '#a78bfa', '#fb923c', '#22d3ee', '#f87171'];
  const CATALOG_COLOR = 'rgba(255,255,255,0.28)';
  const RANGES = { '90': 90, '365': 365 };
  const state = { range: '90', streams: [], spend: [], releases: [], titles: {} };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n, dec) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 0 });
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const earn = (streams) => streams * RATE_PER_1000 / 1000;
  const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

  const css = `.pb-section{margin:0 0 48px}
.pb-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.pb-head h2{font-family:var(--font-display);font-size:28px;color:#fff;letter-spacing:.5px}
.pb-range{display:flex;gap:4px}
.pb-range button{padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:transparent;color:rgba(255,255,255,.6);font:inherit;font-size:13px;cursor:pointer}
.pb-range button.on{background:rgba(255,255,255,.12);color:#fff}
.pb-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:10px;margin-bottom:16px}
.pb-kpi{background:var(--card-bg);border:1px solid var(--card-border);border-radius:12px;padding:14px 16px}
.pb-kpi span{display:block;font-size:12px;color:var(--gray);text-transform:uppercase;letter-spacing:.06em}
.pb-kpi b{display:block;font-family:var(--font-display);font-size:26px;color:#fff;margin-top:4px;font-variant-numeric:tabular-nums}
.pb-kpi i{font-style:normal;font-size:12px;color:var(--gray)}
.pb-kpi.good b{color:#1ed760}.pb-kpi.bad b{color:#f87171}
.pb-card{background:var(--card-bg);border:1px solid var(--card-border);border-radius:14px;padding:18px 18px 12px;margin-bottom:14px}
.pb-legend{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;color:var(--gray);margin-bottom:8px}
.pb-legend em{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.pb-chart{position:relative}.pb-chart svg{width:100%;height:auto;display:block}
.pb-tip{position:absolute;top:0;pointer-events:none;background:#14101f;border:1px solid rgba(255,255,255,.15);border-radius:8px;padding:8px 10px;font-size:12px;line-height:1.55;white-space:nowrap;display:none;z-index:5}
.pb-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.pb-table th,.pb-table td{padding:9px 7px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.pb-table th:first-child,.pb-table td:first-child{text-align:left}
.pb-table th{font-size:12px;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.pb-ok{color:#1ed760;font-weight:700}.pb-no{color:#facc15}
.pb-bar{display:inline-block;width:54px;height:6px;border-radius:3px;background:rgba(255,255,255,.1);vertical-align:middle;margin-left:8px;overflow:hidden}
.pb-bar i{display:block;height:100%;background:#1ed760}
.pb-foot{font-size:12px;color:var(--gray);margin-top:10px;line-height:1.5}
.pb-scroll{overflow-x:auto}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  async function rows(path) {
    const out = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&limit=1000&offset=${offset}`, { headers: { apikey: SUPABASE_ANON_KEY } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const page = await res.json();
      out.push(...page);
      if (page.length < 1000) break;
    }
    return out;
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  function colorOf(slug) {
    if (slug === 'catalog') return CATALOG_COLOR;
    const i = state.releases.findIndex((r) => r.slug === slug);
    return PALETTE[(i < 0 ? 0 : i) % PALETTE.length];
  }

  // Mapy dzien -> {slug: streamy} i dzien -> wydatek.
  function indexData() {
    const byDay = {}, spend = {};
    state.streams.forEach((r) => { (byDay[r.day] = byDay[r.day] || {})[r.slug] = r.streams; });
    state.spend.forEach((r) => { spend[r.day] = (spend[r.day] || 0) + Number(r.spend_usd || 0); });
    const days = Object.keys(byDay).sort();
    return { byDay, spend, days };
  }

  function kpisHtml(ix) {
    const last = ix.days[ix.days.length - 1];
    const total = (d) => Object.values(ix.byDay[d] || {}).reduce((s, v) => s + v, 0);
    const sumLast = (n) => ix.days.slice(-n).reduce((s, d) => s + total(d), 0);
    const spendAll = state.releases.reduce((s, r) => s + Number(r.spend_usd || 0), 0);
    const earnedReleases = state.releases.reduce((s, r) => s + earn(Number(r.streams_total || 0)), 0);
    const paid = state.releases.filter((r) => Number(r.spend_usd) > 0 && earn(Number(r.streams_total)) >= Number(r.spend_usd)).length;
    const withAds = state.releases.filter((r) => Number(r.spend_usd) > 0).length;
    const k = (label, value, note, cls) => `<div class="pb-kpi ${cls || ''}"><span>${label}</span><b>${value}</b>${note ? `<i>${note}</i>` : ''}</div>`;
    return `<div class="pb-kpis">
      ${k('Earned ' + (last ? last.slice(5).replace('-', '/') : ''), usd(earn(total(last)), 2), num(total(last)) + ' streams')}
      ${k('Last 7 days', usd(earn(sumLast(7))), usd(earn(sumLast(7)) / 7, 2) + ' / day')}
      ${k('Last 28 days', usd(earn(sumLast(28))), num(sumLast(28)) + ' streams')}
      ${k('Last 12 months', usd(earn(sumLast(365))), 'whole catalog')}
      ${k('Ad spend', usd(spendAll), 'Meta, all releases')}
      ${k('Releases paid back', `${paid}/${withAds}`, 'earned ' + usd(earnedReleases) + ' vs ' + usd(spendAll), paid === withAds ? 'good' : '')}
    </div>`;
  }

  function chartHtml(ix) {
    const n = RANGES[state.range];
    const days = ix.days.slice(-n);
    const slugs = ['catalog', ...state.releases.map((r) => r.slug).reverse()];
    const W = 1000, H = 280, PL = 56, PR = 56, PT = 12, PB = 26;
    const stackTop = days.map((d) => slugs.reduce((s, sl) => s + earn((ix.byDay[d] || {})[sl] || 0), 0));
    const max = niceMax(Math.max(...stackTop, 1));
    const smax = niceMax(Math.max(1, ...days.map((d) => ix.spend[d] || 0)));
    const x = (i) => PL + (days.length < 2 ? 0 : i * (W - PL - PR) / (days.length - 1));
    const y = (v, top) => PT + (H - PT - PB) * (1 - v / top);
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily earnings and ad spend">`;
    [0, 0.5, 1].forEach((f) => {
      svg += `<line x1="${PL}" x2="${W - PR}" y1="${y(max * f, max)}" y2="${y(max * f, max)}" stroke="rgba(255,255,255,${f ? .12 : .3})"/>` +
        `<text x="${PL - 8}" y="${y(max * f, max) + 4}" text-anchor="end" font-size="11" fill="rgba(255,255,255,.55)">${usd(max * f)}</text>` +
        `<text x="${W - PR + 8}" y="${y(smax * f, smax) + 4}" font-size="11" fill="#f87171">${usd(smax * f)}</text>`;
    });
    const step = Math.ceil(days.length / 8);
    days.forEach((d, i) => { if (i % step === 0 || i === days.length - 1) svg += `<text x="${x(i)}" y="${H - 7}" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.55)">${d.slice(5).replace('-', '/')}</text>`; });
    const base = days.map(() => 0);
    slugs.forEach((sl) => {
      const top = days.map((d, i) => base[i] + earn((ix.byDay[d] || {})[sl] || 0));
      if (top.every((v, i) => v === base[i])) return;
      const up = top.map((v, i) => `${x(i).toFixed(1)},${y(v, max).toFixed(1)}`);
      const down = base.map((v, i) => `${x(i).toFixed(1)},${y(v, max).toFixed(1)}`).reverse();
      svg += `<polygon points="${up.join(' ')} ${down.join(' ')}" fill="${colorOf(sl)}" fill-opacity="${sl === 'catalog' ? 1 : .75}"/>`;
      top.forEach((v, i) => { base[i] = v; });
    });
    svg += `<polyline points="${days.map((d, i) => `${x(i).toFixed(1)},${y(ix.spend[d] || 0, smax).toFixed(1)}`).join(' ')}" fill="none" stroke="#f87171" stroke-width="1.6" stroke-dasharray="4 3"/>`;
    svg += `<line class="pb-cur" y1="${PT}" y2="${H - PB}" stroke="rgba(255,255,255,.45)" visibility="hidden"/><rect class="pb-hit" x="${PL}" y="${PT}" width="${W - PL - PR}" height="${H - PT - PB}" fill="transparent"/></svg>`;
    const legend = [...state.releases.map((r) => [r.slug, state.titles[r.slug] || r.slug]), ['catalog', 'Rest of catalog']]
      .map(([sl, name]) => `<span><em style="background:${colorOf(sl)}"></em>${esc(name)}</span>`).join('') +
      '<span><em style="background:#f87171"></em>Ad spend (right axis)</span>';
    return { html: `<div class="pb-legend">${legend}</div><div class="pb-chart">${svg}<div class="pb-tip"></div></div>`, days, geo: { W, PL, PR, x }, slugs };
  }

  function attachTip(box, ix, days, geo, slugs) {
    const svgEl = box.querySelector('svg'), tip = box.querySelector('.pb-tip'), cur = box.querySelector('.pb-cur');
    box.querySelector('.pb-hit').addEventListener('mousemove', (ev) => {
      const r = svgEl.getBoundingClientRect();
      const vx = (ev.clientX - r.left) * geo.W / r.width;
      const i = Math.max(0, Math.min(days.length - 1, Math.round((vx - geo.PL) / ((geo.W - geo.PL - geo.PR) / Math.max(1, days.length - 1)))));
      const d = days[i], day = ix.byDay[d] || {};
      const total = Object.values(day).reduce((s, v) => s + v, 0);
      cur.setAttribute('x1', geo.x(i)); cur.setAttribute('x2', geo.x(i)); cur.setAttribute('visibility', 'visible');
      tip.innerHTML = `<strong>${d}</strong> · ${usd(earn(total), 2)} (${num(total)} streams)` +
        slugs.slice().reverse().filter((sl) => day[sl]).map((sl) => `<br><span style="color:${colorOf(sl)}">■</span> ${esc(sl === 'catalog' ? 'Rest of catalog' : state.titles[sl] || sl)}: ${usd(earn(day[sl]), 2)}`).join('') +
        (ix.spend[d] ? `<br><span style="color:#f87171">■</span> Ad spend: ${usd(ix.spend[d], 2)}` : '');
      tip.style.display = 'block';
      const left = geo.x(i) / geo.W * r.width;
      tip.style.left = Math.min(Math.max(0, left + 12), r.width - tip.offsetWidth) + 'px';
    });
    box.querySelector('.pb-hit').addEventListener('mouseleave', () => { tip.style.display = 'none'; cur.setAttribute('visibility', 'hidden'); });
  }

  // Dzien zwrotu: pierwszy dzien, w ktorym skumulowany zarobek >= skumulowany wydatek (po starcie reklam).
  function paybackDay(slug, ix) {
    let e = 0, s = 0;
    const spendBy = {};
    state.spend.filter((r) => r.slug === slug).forEach((r) => { spendBy[r.day] = Number(r.spend_usd || 0); });
    for (const d of ix.days) {
      e += earn((ix.byDay[d] || {})[slug] || 0);
      s += spendBy[d] || 0;
      if (s > 0 && e >= s) return d;
    }
    return null;
  }

  function tableHtml(ix) {
    const body = state.releases.map((r) => {
      const spend = Number(r.spend_usd || 0), earned = earn(Number(r.streams_total || 0));
      const recent = ix.days.slice(-7).reduce((s, d) => s + ((ix.byDay[d] || {})[r.slug] || 0), 0) / 7;
      const ret = spend > 0 ? earned / spend : null;
      const pb = spend > 0 ? paybackDay(r.slug, ix) : null;
      let status = '—';
      if (spend > 0 && pb) status = `<span class="pb-ok">✓ ${pb}</span>`;
      else if (spend > 0) {
        const left = spend - earned, perDay = earn(recent);
        status = `<span class="pb-no">${perDay > 0 ? 'in ~' + Math.ceil(left / perDay) + ' days' : 'not yet'}</span>`;
      }
      const pct = ret == null ? '—' : `${Math.round(ret * 100)}%<span class="pb-bar"><i style="width:${Math.min(100, ret * 100)}%"></i></span>`;
      return `<tr><td><span style="color:${colorOf(r.slug)}">■</span> ${esc(state.titles[r.slug] || r.title || r.slug)}</td>
        <td>${r.ads_from ? esc(r.ads_from.slice(5).replace('-', '/')) + '–' + esc(r.ads_to.slice(5).replace('-', '/')) : '—'}</td><td>${usd(spend)}</td><td>${num(r.streams_total)}</td>
        <td>${usd(earned)}</td><td>${pct}</td><td>${status}</td><td>${num(Math.round(recent))}</td><td>${usd(earn(recent) * 30)}</td></tr>`;
    }).join('');
    return `<div class="pb-scroll"><table class="pb-table"><thead><tr><th>Release</th><th>Ads ran</th><th>Ad spend</th><th>Streams</th><th>Earned</th><th>Return</th><th>Paid back</th><th>Streams/day</th><th>$/month now</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function render() {
    const el = document.getElementById('paybackBody');
    const ix = indexData();
    if (!ix.days.length) { el.innerHTML = '<p class="empty-state">No Spotify data yet.</p>'; return; }
    const ch = chartHtml(ix);
    el.innerHTML = `${kpisHtml(ix)}<div class="pb-card">${ch.html}</div><div class="pb-card">${tableHtml(ix)}</div>
      <p class="pb-foot">Earnings = Spotify streams from Spotify for Artists × $${RATE_PER_1000} per 1,000 (net DistroKid rate). Spotify only, YouTube and other stores not included. DistroKid pays about 57 days after the end of the month. Ad spend = Meta, PLN converted at the NBP rate. Payback date = first day cumulative earnings passed cumulative ad spend.</p>`;
    attachTip(el.querySelector('.pb-chart'), ix, ch.days, ch.geo, ch.slugs);
  }

  async function load() {
    const el = document.getElementById('paybackBody');
    if (!el) return;
    try {
      const rel = await fetch('releases.json', { cache: 'no-store' }).then((r) => r.json()).catch(() => []);
      rel.forEach((r) => { state.titles[r.slug] = r.title; });
      const order = rel.map((r) => r.slug);
      const since = addDays(new Date().toISOString().slice(0, 10), -400);
      const [streams, spend, payback] = await Promise.all([
        rows(`v_streams_daily?select=day,slug,streams&day=gte.${since}&order=day.asc`),
        rows(`v_spend_daily?select=slug,day,spend_usd&order=day.asc`),
        rows(`v_release_payback?select=*`),
      ]);
      state.streams = streams;
      state.spend = spend;
      state.releases = payback.sort((a, b) => {
        const ia = order.indexOf(a.slug), ib = order.indexOf(b.slug);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
      render();
      document.querySelectorAll('.pb-range button').forEach((b) => b.addEventListener('click', () => {
        state.range = b.dataset.r;
        document.querySelectorAll('.pb-range button').forEach((x) => x.classList.toggle('on', x === b));
        render();
      }));
    } catch (err) {
      el.innerHTML = '<p class="empty-state">Could not load earnings. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})();
