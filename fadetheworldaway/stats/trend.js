/* Okienko z trendem jednej reklamy (Marek 2026-12-29): najechanie na nazwe reklamy pokazuje je obok,
   klikniecie w wiersz przypina (na telefonie zawsze klikniecie, okienko na dole ekranu).
   Dwa wykresy dzien po dniu: koszt odsluchu i kliku (jedna os, USD) oraz liczba odsluchow i klikniec.
   Wydatek na dzien z ad_spend_daily, klikniecia i odsluchy z sesji strony, dzisiaj na zywo jak w tabeli.
   Dane i narzedzia daje adguard.js (window.MM_AG), zdarzenie "mm-ag-render" odswieza otwarte okienko. */
(function (root) {
  const DAY_MS = 24 * 3600 * 1000;
  const MAX_DAYS = 60;
  const OPEN_DELAY_MS = 250, CLOSE_DELAY_MS = 250;
  const CACHE_MS = 5 * 60 * 1000;
  const W = 380, PL = 40, PR = 44, PT = 10, PB = 20;
  // Kolory jak w reszcie panelu (odsluchy roz, klikniecia zloto), stopnie sprawdzone na tle okienka
  const SERIES = {
    listens: { color: '#e85fc9', cost: 'Cost per listen', count: 'Listens 30 s+' },
    clicks: { color: '#bd9000', cost: 'Cost per click', count: 'Button clicks' },
  };
  const KEYS = ['listens', 'clicks'];

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => (n == null ? '—' : '$' + n.toFixed(2));
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  // Koszt tylko z dnia, w ktorym byl i wydatek, i wynik; inaczej przerwa w linii.
  const costOf = (d, key) => (d.spend > 0 && d[key] > 0 ? d.spend / d[key] : null);

  function niceTop(value) {
    if (!(value > 0)) return 1;
    const power = 10 ** Math.floor(Math.log10(value));
    return [1, 2, 3, 4, 5, 6, 8, 10].map((m) => m * power).find((top) => top >= value - 1e-9);
  }

  /* days: [{day, spend, clicks, listens}] dzien po dniu, bez dziur. */
  function frame(days, height, top, tick) {
    const step = (W - PL - PR) / days.length;
    const x = (i) => PL + step * (i + 0.5);
    const y = (v) => PT + (height - PT - PB) * (1 - v / top);
    const grid = [0, 0.5, 1].map((f) => `<line x1="${PL}" x2="${W - PR}" y1="${y(top * f)}" y2="${y(top * f)}" class="tr-grid"/><text x="${PL - 6}" y="${y(top * f) + 3.5}" text-anchor="end" class="tr-axis">${tick(top * f)}</text>`).join('');
    const every = Math.ceil(days.length / 5);
    const last = days.length - 1;
    // ostatni dzien zawsze podpisany, sasiad zbyt blisko niego nie
    const labels = days.map((d, i) => (i === last || (i % every === 0 && last - i >= every) ? `<text x="${x(i)}" y="${height - 5}" text-anchor="middle" class="tr-axis">${i === last && d.today ? 'today' : dayLabel(d.day)}</text>` : '')).join('');
    return { step, x, y, grid: grid + labels };
  }

  function hitAreas(days, f, height) {
    return days.map((d, i) => `<rect x="${f.x(i) - f.step / 2}" y="0" width="${f.step}" height="${height}" fill="transparent" data-tr-day="${i}"/>`).join('');
  }

  function costChart(days, picked) {
    const H = 150;
    const values = KEYS.flatMap((k) => days.map((d) => costOf(d, k))).filter((v) => v != null);
    if (!values.length) return '<p class="tr-empty">No cost yet: no click with spend.</p>';
    const top = niceTop(Math.max(...values));
    const f = frame(days, H, top, (v) => '$' + v.toFixed(2));
    const dense = days.length > 14;   // przy wielu dniach kropka tylko tam, gdzie patrzysz
    const lines = KEYS.map((key) => {
      let path = '', pen = false;
      const dots = days.map((d, i) => {
        const cost = costOf(d, key);
        if (cost == null) { pen = false; return ''; }
        path += `${pen ? 'L' : 'M'}${f.x(i).toFixed(1)},${f.y(cost).toFixed(1)}`;
        pen = true;
        const alone = (i === 0 || costOf(days[i - 1], key) == null) && (i === days.length - 1 || costOf(days[i + 1], key) == null);
        if (dense && i !== picked && !alone) return '';
        return `<circle cx="${f.x(i).toFixed(1)}" cy="${f.y(cost).toFixed(1)}" r="${i === picked ? 5.5 : 4}" fill="${SERIES[key].color}" class="tr-dot"/>`;
      }).join('');
      return `<path d="${path}" fill="none" stroke="${SERIES[key].color}" class="tr-line"/>${dots}`;
    }).join('');
    // wartosc przy koncu linii, z ostatniego dnia z wynikiem; przy zbyt bliskich koncach zostaje legenda i odczyt
    const ends = KEYS.map((key) => days.map((d) => costOf(d, key)).reduce((a, v, i) => (v == null ? a : { i, v }), null)).filter(Boolean);
    const apart = ends.length < 2 || Math.abs(f.y(ends[0].v) - f.y(ends[1].v)) >= 13;
    const endLabels = apart ? ends.map((e) => `<text x="${f.x(e.i) + 9}" y="${f.y(e.v) + 4}" class="tr-value">${usd(e.v)}</text>`).join('') : '';
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cost per listen and cost per click, day by day">${f.grid}<line x1="${f.x(picked)}" x2="${f.x(picked)}" y1="${PT}" y2="${H - PB}" class="tr-cross"/>${lines}${endLabels}${hitAreas(days, f, H)}</svg>`;
  }

  function countChart(days, picked) {
    const H = 120;
    const top = niceTop(Math.max(1, ...days.flatMap((d) => KEYS.map((k) => d[k]))));
    const f = frame(days, H, top, (v) => (Number.isInteger(v) ? String(v) : ''));
    const width = Math.min(24, Math.max(2, (f.step - Math.min(8, f.step * 0.28)) / 2 - 1));
    const bars = days.map((d, i) => KEYS.map((key, n) => {
      if (!d[key]) return '';
      const left = f.x(i) + (n ? 1 : -1 - width), topY = f.y(d[key]), base = f.y(0), r = Math.min(4, width / 2, base - topY);
      return `<path d="M${left},${base}V${topY + r}Q${left},${topY} ${left + r},${topY}H${left + width - r}Q${left + width},${topY} ${left + width},${topY + r}V${base}Z" fill="${SERIES[key].color}"${i === picked ? '' : ' opacity="0.75"'}/>`;
    }).join('')).join('');
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Listens and button clicks, day by day">${f.grid}${bars}${hitAreas(days, f, H)}</svg>`;
  }

  const legend = (kind) => `<div class="tr-legend">${KEYS.map((k) => `<span><i class="${kind === 'cost' ? 'tr-key-line' : 'tr-key-bar'}" style="background:${SERIES[k].color}"></i>${SERIES[k][kind]}</span>`).join('')}</div>`;

  function readout(d) {
    const result = d.spend || d.clicks || d.listens;
    return `<div class="tr-read" aria-live="polite"><b>${dayLabel(d.day)}${d.today ? ', still running' : ''}</b>
      ${result ? `<span>${usd(d.spend)} spent</span><span><b>${d.listens}</b> listens at <b>${usd(costOf(d, 'listens'))}</b></span><span><b>${d.clicks}</b> clicks at <b>${usd(costOf(d, 'clicks'))}</b></span>` : '<span>Did not run</span>'}</div>`;
  }

  function tableHtml(days) {
    return `<div class="tr-table"><table><thead><tr><th>Day</th><th>Spend</th><th>Listens</th><th>Per listen</th><th>Clicks</th><th>Per click</th></tr></thead><tbody>${days.slice().reverse().map((d) => `<tr><td>${dayLabel(d.day)}</td><td>${usd(d.spend)}</td><td>${d.listens}</td><td>${usd(costOf(d, 'listens'))}</td><td>${d.clicks}</td><td>${usd(costOf(d, 'clicks'))}</td></tr>`).join('')}</tbody></table></div>`;
  }

  /* ad: {label, nn, on, days}, ui: {picked, table, pinned} */
  function html(ad, ui) {
    const picked = ui.picked == null || ui.picked >= ad.days.length ? ad.days.length - 1 : ui.picked;
    const thumb = ad.nn ? `<img src="thumbs/${esc(ad.nn)}.jpg" alt="">` : '';
    const head = `<div class="tr-head">${thumb}<div><b>${esc(ad.label)}</b><small>${ad.on ? 'Ad on' : 'Ad off'} · day by day</small></div>
      <button type="button" class="ag-tab" data-tr-table aria-pressed="${ui.table}">${ui.table ? 'Chart' : 'Table'}</button><button type="button" class="tr-close" data-tr-close aria-label="Close">×</button></div>`;
    if (!ad.days.length) return `${head}<p class="tr-empty">No data for this ad yet.</p>`;
    if (ui.table) return head + tableHtml(ad.days);
    return `${head}${readout(ad.days[picked])}${legend('cost')}${costChart(ad.days, picked)}${legend('count')}${countChart(ad.days, picked)}`;
  }

  // Kazdy dzien od pierwszego z danymi do dzis, takze te, w ktorych reklama nie szla.
  function fillDays(first, today, read) {
    const days = [];
    for (let t = Math.max(Date.parse(first), Date.parse(today) - (MAX_DAYS - 1) * DAY_MS); t <= Date.parse(today); t += DAY_MS) {
      const day = new Date(t).toISOString().slice(0, 10);
      days.push(Object.assign({ day, today: day === today }, read(day)));
    }
    return days;
  }

  root.MM_TREND = { html, fillDays, costOf };
  if (typeof document === 'undefined') return;

  // ---------- okienko ----------

  const cache = {};
  const ui = { id: null, pinned: false, picked: null, table: false, timer: null, failed: false };
  let box = null;

  function seriesOf(id) {
    const ag = root.MM_AG, row = ag.row(id), spend = cache[id] && cache[id].spend;
    if (!row || !spend) return null;
    const today = ag.today();
    const first = [ag.firstDay(), ...Object.keys(spend)].filter(Boolean).sort()[0] || today;
    const days = fillDays(first, today, (day) => {
      const g = ag.groups(day)[id] || { clicks: 0, listens: 0 };
      return day === today ? { spend: Number(row.spend_today), clicks: Number(row.clicks_today), listens: g.listens }
        : { spend: spend[day] || 0, clicks: g.clicks, listens: g.listens };
    });
    return { label: ag.label(row), nn: ag.number(row), on: row.ad_status === 'ACTIVE', days };
  }

  async function loadSpend(id) {
    if (cache[id] && Date.now() - cache[id].at < CACHE_MS) return;
    const rows = await root.MM_AG.api(`ad_spend_daily?adset_id=eq.${encodeURIComponent(id)}&select=day,spend&order=day.asc`);
    cache[id] = { at: Date.now(), spend: Object.fromEntries((rows || []).map((x) => [x.day, Number(x.spend)])) };
  }

  function draw() {
    if (!ui.id) return;
    const ad = seriesOf(ui.id);
    box.classList.toggle('tr-pinned', ui.pinned);
    box.innerHTML = ad ? html(ad, ui) : `<p class="tr-empty">${ui.failed ? 'Could not load this ad. Try again in a moment.' : 'Loading…'}</p>`;
  }

  // Obok nazwy reklamy, zawsze w calosci na ekranie; na waskim ekranie uklad daje CSS (dol ekranu).
  function place(anchor) {
    const a = anchor.getBoundingClientRect(), b = box.getBoundingClientRect(), gap = 12;
    const right = a.right + gap + b.width <= window.innerWidth - gap;
    box.style.left = `${right ? a.right + gap : Math.max(gap, a.left - gap - b.width)}px`;
    box.style.top = `${Math.max(gap, Math.min(a.top - 40, window.innerHeight - b.height - gap))}px`;
  }

  async function open(id, anchor, pinned) {
    clearTimeout(ui.timer);
    Object.assign(ui, { id, pinned, picked: ui.id === id ? ui.picked : null, failed: false });
    box.hidden = false;
    draw(); place(anchor);
    try { await loadSpend(id); } catch (err) { if (!cache[id]) ui.failed = true; }
    if (ui.id !== id) return;
    draw();
    if (anchor.isConnected) place(anchor);
  }

  function close() {
    clearTimeout(ui.timer);
    Object.assign(ui, { id: null, pinned: false, picked: null });
    box.hidden = true;
  }

  const later = (ms, fn) => { clearTimeout(ui.timer); ui.timer = setTimeout(fn, ms); };
  const idOf = (row) => { const input = row && row.querySelector('[data-adset]'); return input ? input.dataset.adset : null; };

  document.addEventListener('DOMContentLoaded', () => {
    const table = document.getElementById('agTable');
    if (!table || !root.MM_AG) return;
    box = document.createElement('div');
    box.className = 'tr-box';
    box.id = 'trendBox';
    box.hidden = true;
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', 'Ad trend');
    document.body.appendChild(box);
    const canHover = window.matchMedia('(hover: hover) and (min-width: 721px)');

    table.addEventListener('mouseover', (e) => {
      const name = e.target.closest('.ag-name');
      if (!name || ui.pinned || !canHover.matches) return;
      const id = idOf(name.closest('.ag-row'));
      if (id === ui.id) { clearTimeout(ui.timer); return; }
      later(OPEN_DELAY_MS, () => open(id, name, false));
    });
    table.addEventListener('mouseout', (e) => {
      if (!e.target.closest('.ag-name') || ui.pinned) return;
      later(CLOSE_DELAY_MS, close);
    });
    table.addEventListener('click', (e) => {
      const row = e.target.closest('.ag-row');
      if (!row || (e.target.closest('button, input, label, a') && !e.target.closest('.ag-name'))) return;
      const id = idOf(row);
      if (ui.pinned && ui.id === id) close(); else open(id, row.querySelector('.ag-name'), true);
    });

    box.addEventListener('mouseenter', () => clearTimeout(ui.timer));
    box.addEventListener('mouseleave', () => { if (!ui.pinned) later(CLOSE_DELAY_MS, close); });
    const pick = (e) => {
      const hit = e.target.closest('[data-tr-day]');
      if (!hit || Number(hit.dataset.trDay) === ui.picked) return;
      ui.picked = Number(hit.dataset.trDay);
      draw();
    };
    box.addEventListener('mousemove', pick);
    box.addEventListener('click', (e) => {
      if (e.target.closest('[data-tr-close]')) { close(); return; }
      if (e.target.closest('[data-tr-table]')) { ui.table = !ui.table; ui.pinned = true; draw(); return; }
      pick(e);
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && ui.id) close(); });
    document.addEventListener('click', (e) => { if (ui.pinned && !box.contains(e.target) && !table.contains(e.target) && e.target.isConnected) close(); });
    window.addEventListener('scroll', () => { if (ui.id && !ui.pinned) close(); }, { passive: true });
    document.addEventListener('mm-ag-render', () => { if (ui.id) { loadSpend(ui.id).catch(() => {}).then(draw); } });
  });
})(typeof window !== 'undefined' ? window : globalThis);
