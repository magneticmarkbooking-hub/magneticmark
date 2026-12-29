/* Kalendarz w panelu reklam: sam wyglad miesiaca, stan i klikniecia obsluguje adguard.js.
   Wydzielony z adguard.js 2026-12-29 bez zmiany dzialania. */
(function (root) {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const monthOf = (day) => day.slice(0, 7);
  function shiftMonth(month, n) {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  }

  /* days: {"2026-12-28": {spend, clicks}}, from i to: wybrane dni, month: ogladany miesiac albo null,
     range: wybor zakresu, rangeStart: pierwszy klikniety dzien zakresu. */
  function html({ days, from, to, month: shown, range, rangeStart }) {
    const known = Object.keys(days).sort();
    if (!known.length) return '<p class="empty-state">No days yet</p>';
    const month = shown || monthOf(to || known[known.length - 1]);
    const [y, m] = month.split('-').map(Number);
    const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;   // tydzien od poniedzialku
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const mark = (day) => (day === from || day === to ? ' active' : day > from && day < to ? ' ag-in' : '');
    let cells = '<span></span>'.repeat(blanks);
    for (let d = 1; d <= count; d++) {
      const day = `${month}-${String(d).padStart(2, '0')}`;
      const info = days[day];
      cells += info
        ? `<button type="button" class="ag-day${mark(day)}" data-day="${day}" aria-label="${esc(dayLabel(day))}, spend ${usd(info.spend)}"><b>${d}</b><span>${usd(info.spend)}</span><small>${info.clicks ? usd(info.spend / info.clicks) + '<em>/click</em>' : 'no clicks'}</small></button>`
        : `<span class="ag-day ag-day-empty"><b>${d}</b></span>`;
    }
    const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const step = !range ? '' : rangeStart ? `From ${dayLabel(rangeStart)}. Now click the last day.` : 'Click the first day.';
    return `<div class="ag-cal-mode">
        <button type="button" class="ag-tab${range ? '' : ' active'}" data-calmode="day">One day</button>
        <button type="button" class="ag-tab${range ? ' active' : ''}" data-calmode="range">Date range</button>
        ${step ? `<span class="ag-hint">${esc(step)}</span>` : ''}</div>
      <div class="ag-cal-head">
        <button type="button" class="ag-tab" data-month="${shiftMonth(month, -1)}" aria-label="Previous month" ${month <= monthOf(known[0]) ? 'disabled' : ''}>‹</button>
        <b>${esc(title)}</b>
        <button type="button" class="ag-tab" data-month="${shiftMonth(month, 1)}" aria-label="Next month" ${month >= monthOf(known[known.length - 1]) ? 'disabled' : ''}>›</button>
      </div>
      <div class="ag-cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => `<i>${n}</i>`).join('')}${cells}</div>`;
  }

  root.MM_CALENDAR = { html, shiftMonth };
})(typeof window !== 'undefined' ? window : globalThis);
