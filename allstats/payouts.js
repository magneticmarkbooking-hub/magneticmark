/* Sekcja "Payouts" w allstats (Marek 2026-12-25): wyplaty DistroKid z trzech ostatnich miesiecy,
   ktore jeszcze nie przyszly, i trzy ostatnie juz wyplacone. Kwoty tylko z danych, ktore mamy
   (Spotify for Artists, YouTube, DistroKid), do ostatniego dnia z danymi, wiec rosna co dzien.
   Model liczy payback.js (window.MM_EARNINGS_MODEL.payout, wzory w earnings-math.js). */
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

  // Kwota i data w banku zaraz po miesiacu, zeby na telefonie bylo je widac bez przewijania.
  const readyRow = (r) => `<tr><td>Balance<small class="po-closed">posted, withdraw now</small></td>
    <td class="po-total">${usd(r.total)}</td><td>≈ ${day(r.bank)}</td><td colspan="3"></td><td>posted</td></tr>`;

  const lineRow = (l, lastDay) => `<tr><td>${monthName(l.month)}<small class="${l.complete ? 'po-closed' : 'po-grow'}">${l.complete ? 'closed' : `growing, to ${day(lastDay).slice(0, -5)}`}</small></td>
    <td class="po-total">≈ ${usd(l.total)}</td><td>≈ ${day(l.bank)}</td>
    <td>${usd(l.spotify)}<small>${Number(l.streams).toLocaleString('en-US')} streams</small></td>
    <td>${usd(l.youtube)}<small>${monthName(l.ytMonth)}</small></td>
    <td>${usd(l.other + l.balance)}</td><td>≈ ${day(l.expected)}</td></tr>`;

  const paidRow = (p) => `<tr class="po-paid"><td>${day(p.withdrawn_on)}</td><td class="po-total">${usd(p.total)}</td>
    <td>${p.isBankExact ? '' : '≈ '}${day(p.bank)}</td><td>${usd(p.spotify)}</td><td colspan="2">${usd(p.rest)}<small>YouTube + other</small></td><td>paid</td></tr>`;

  function render() {
    const el = document.getElementById('payoutsBody');
    const pay = window.MM_EARNINGS_MODEL && window.MM_EARNINGS_MODEL.payout;
    if (!el || !pay) return;
    if (!pay.lines.length && !pay.ready && !pay.paid.length) { el.innerHTML = '<p class="empty-state">No payouts yet.</p>'; return; }
    document.getElementById('payoutsSum').innerHTML = `<b>≈ ${usd(pay.total)}</b> on the way`;
    el.innerHTML = `<div class="po-card"><div style="overflow-x:auto"><table class="po-table">
      <thead><tr><th>Month</th><th>Payout</th><th>In the bank</th><th>Spotify</th><th>YouTube</th><th>Other</th><th>At DistroKid</th></tr></thead>
      <tbody>${pay.ready ? readyRow(pay.ready) : ''}${pay.lines.map((l) => lineRow(l, pay.lastDay)).join('')}</tbody>
      ${pay.paid.length ? `<tbody><tr><th colspan="7">Last payouts, already paid</th></tr>${pay.paid.map(paidRow).join('')}</tbody>` : ''}
    </table></div>
    <p class="pb-foot">Counted only from data that is already in, up to ${pay.lastDay ? day(pay.lastDay) : '—'}, with no forecast, so open months grow every day. One payout = Spotify of the month + YouTube and other stores of the next month, because DistroKid posts them together about 57 days after the month ends. Spotify = streams × the DistroKid rate of the last three posted months (back-tested on January to September 2026: off by 9% at most). YouTube is the least certain part. Bank date assumes you request the payout within two days of posting.</p></div>`;
  }

  document.addEventListener('mm-earnings-ready', render);
})();
