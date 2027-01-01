/* Sekcja "Payouts" w allstats (Marek 2026-12-25): ile pieniedzy wplywa na konto w danym miesiacu.
   Gora: miesiace, w ktorych pieniadze dopiero przyjda, dol: trzy ostatnie miesiace z wplywem.
   Kwoty w drodze tylko z danych, ktore mamy (Spotify for Artists, YouTube, DistroKid), do ostatniego
   dnia z danymi, wiec rosna co dzien. Model liczy payback.js (window.MM_EARNINGS_MODEL.payout.months),
   wzory w earnings-math.js. */
(function () {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const usd = (n) => '$' + Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: 0 });
  const monthName = (m) => `${MONTHS[+m.slice(5, 7) - 1]} ${m.slice(0, 4)}`;
  const day = (d) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1].slice(0, 3)} ${d.slice(0, 4)}`;

  const css = `.po-section{margin:0 0 48px}
.po-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.po-head h2{font-family:var(--font-display);font-size:28px;color:#fff}
.po-head p{font-size:14px;color:var(--gray)}.po-head p b{color:#fff;font-size:18px;font-variant-numeric:tabular-nums}
.po-card{background:var(--card-bg);border:1px solid var(--card-border);border-radius:14px;padding:8px 18px 14px}
.po-table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
.po-table th,.po-table td{padding:10px 8px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.po-table th:first-child,.po-table td:first-child{text-align:left}
.po-table thead th{font-size:12px;color:var(--gray);font-weight:600}
.po-table tbody th{font-size:12px;color:var(--gray);font-weight:600;padding-top:18px}
.po-table td small{display:block;font-size:12px;color:var(--gray);margin-top:2px}
.po-total{color:#fff;font-weight:700;font-size:16px}
.po-paid td{color:var(--gray)}.po-paid .po-total{color:#1ed760}
.po-table td .po-grow{color:#facc15}.po-table td .po-closed{color:#1ed760}
@media(max-width:480px){.po-card{padding:6px 10px 12px}.po-table th,.po-table td{padding-left:5px;padding-right:5px}}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  // Gotowe do wyplaty moze byc tylko czesc miesiaca, wtedy etykieta podaje kwote tej czesci.
  const status = (m) => {
    if (m.readyTotal && m.banks.length === 1) return ['po-closed', 'posted, withdraw now'];
    if (m.readyTotal) return ['po-closed', `${usd(m.readyTotal)} ready to withdraw now`];
    return m.isGrowing ? ['po-grow', 'still growing'] : ['po-closed', 'closed'];
  };
  const bankDays = (m, isExact) => m.banks.map((b) => `${isExact ? '' : '≈ '}${day(b)}`).join('<br>');

  const expectedRow = (m) => `<tr><td>${monthName(m.month)}<small class="${status(m)[0]}">${status(m)[1]}</small></td>
    <td class="po-total">≈ ${usd(m.total)}</td><td>${bankDays(m, false)}</td><td>${usd(m.spotify)}</td><td>${usd(m.rest)}</td></tr>`;

  const receivedRow = (m) => `<tr class="po-paid"><td>${monthName(m.month)}</td><td class="po-total">${usd(m.total)}</td>
    <td>${bankDays(m, m.isBankExact)}</td><td>${usd(m.spotify)}</td><td>${usd(m.rest)}</td></tr>`;

  // Jedno zdanie o opoznieniu zamiast miesiecy streamow w kazdym wierszu.
  const lagNote = (l) => (l ? `Streams are paid about three months later: ${monthName(l.bank)} pays Spotify from ${monthName(l.month)} and YouTube from ${monthName(l.ytMonth)}, and so on.` : '');

  function render() {
    const el = document.getElementById('payoutsBody');
    const pay = window.MM_EARNINGS_MODEL && window.MM_EARNINGS_MODEL.payout;
    if (!el || !pay) return;
    if (!pay.months.expected.length && !pay.months.received.length) { el.innerHTML = '<p class="empty-state">No payouts yet.</p>'; return; }
    document.getElementById('payoutsSum').innerHTML = `<b>≈ ${usd(pay.total)}</b> on the way`;
    el.innerHTML = `<div class="po-card"><div style="overflow-x:auto"><table class="po-table">
      <thead><tr><th>Month</th><th>You get</th><th>In the bank</th><th>Spotify</th><th>YouTube + other</th></tr></thead>
      <tbody>${pay.months.expected.map(expectedRow).join('')}</tbody>
      ${pay.months.received.length ? `<tbody><tr><th colspan="5">Already received</th></tr>${pay.months.received.map(receivedRow).join('')}</tbody>` : ''}
    </table></div>
    <p class="pb-foot">Month = when the money reaches your bank account. ${lagNote(pay.lines[0])} Counted only from data that is already in, up to ${pay.lastDay ? day(pay.lastDay) : '—'}, with no forecast, so open months grow every day. Spotify = streams × the DistroKid rate of the last three posted months (back-tested on January to September 2026: off by 9% at most). YouTube is the least certain part. Bank date assumes you request the payout within two days of posting.</p></div>`;
  }

  document.addEventListener('mm-earnings-ready', render);
  document.addEventListener('mm-earnings-failed', () => {
    const el = document.getElementById('payoutsBody');
    if (el && !window.MM_EARNINGS_MODEL) el.innerHTML = '<p class="empty-state">Could not load payouts. Refresh the page.</p>';
  });
})();
