/* Kraje w panelu (Marek 2026-12-29): odsluchy 30 s+, klikniecia i wejscia, od startu, wszystkie zrodla.
   Jedna osoba (sesja) liczy sie raz. Klikniecie w naglowek sortuje, przycisk pokazuje wszystkie kraje. */
(function (root) {
  const SHORT_LIST = 12;
  const COLUMNS = [['listens', 'Listens 30 s+'], ['clicks', 'Clicks'], ['visits', 'Visits']];
  const names = typeof Intl !== 'undefined' && Intl.DisplayNames ? new Intl.DisplayNames(['en'], { type: 'region' }) : null;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function nameOf(code) {
    if (!code) return 'Unknown';
    try { return (names && names.of(code)) || code; } catch (e) { return code; }
  }

  // Odsluch jak w calym panelu: apka otwarta i brak powrotu albo powrot po 30 s lub pozniej.
  const listened = (s) => s.app === 'open' && (s.ret == null || s.ret >= 30);

  function rows(sessions) {
    const map = {};
    sessions.forEach((s) => {
      const code = s.country || '';
      const r = map[code] = map[code] || { code, name: nameOf(s.country), listens: 0, clicks: 0, visits: 0 };
      if (s.view) r.visits++;
      if (s.click) r.clicks++;
      if (listened(s)) r.listens++;
    });
    return Object.values(map).filter((r) => r.visits || r.clicks || r.listens);
  }

  function sorted(list, key) {
    const order = [key, ...COLUMNS.map(([k]) => k)];
    // nierozpoznany kraj zawsze na koncu
    return list.slice().sort((a, b) => (a.code === '') - (b.code === '') || order.reduce((d, k) => d || b[k] - a[k], 0) || a.name.localeCompare(b.name));
  }

  /* ui: {key: kolumna sortowania, all: czy pokazac wszystkie} */
  function html(list, ui) {
    if (!list.length) return '<p class="empty-state">No data yet</p>';
    const shown = ui.all ? sorted(list, ui.key) : sorted(list, ui.key).slice(0, SHORT_LIST);
    const total = (k) => list.reduce((s, r) => s + r[k], 0);
    const cells = (value) => COLUMNS.map(([k]) => `<td${k === 'listens' ? ' class="col-key"' : ''}>${value(k)}</td>`).join('');
    const head = COLUMNS.map(([k, label]) => `<th class="${k === 'listens' ? 'col-key' : ''}" aria-sort="${ui.key === k ? 'descending' : 'none'}"><button type="button" class="co-sort" data-country-sort="${k}">${label}${ui.key === k ? ' ▼' : ''}</button></th>`).join('');
    const more = list.length > SHORT_LIST ? `<button type="button" class="ag-tab" data-country-all>${ui.all ? 'Show fewer' : `Show all ${list.length} countries`}</button>` : '';
    return `<table class="adset-table co-table"><thead><tr><th>Country</th>${head}</tr></thead>
      <tbody>${shown.map((r) => `<tr><td>${esc(r.name)}</td>${cells((k) => r[k])}</tr>`).join('')}</tbody>
      <tfoot><tr><td>All countries</td>${cells(total)}</tr></tfoot></table>${more}`;
  }

  const ui = { key: 'listens', all: false };
  let current = [];
  function render(sessions) {
    current = rows(sessions);
    const el = document.getElementById('countryList');
    if (el) el.innerHTML = html(current, ui);
  }

  root.MM_COUNTRIES = { rows, html, render };
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', () => {
    const el = document.getElementById('countryList');
    if (!el) return;
    el.addEventListener('click', (e) => {
      const sort = e.target.closest('[data-country-sort]');
      if (sort) ui.key = sort.dataset.countrySort;
      else if (e.target.closest('[data-country-all]')) ui.all = !ui.all;
      else return;
      el.innerHTML = html(current, ui);
    });
  });
})(typeof window !== 'undefined' ? window : globalThis);
