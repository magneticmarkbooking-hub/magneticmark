/* Rubryka "Tax" w allstats (Marek 2026-12-05). Szacunek PIT za rok z tantiem DistroKid wg ustalen
   z doradca (2026-12-03, vault 23 Muzyka i Produkcja):
   - przychod w dniu wplywu na konto (nie zaksiegowania w DistroKid); bez daty z wyciagu szacunek:
     data wyplaty + 2 dni robocze, w tabeli da sie wpisac prawdziwy dzien wplywu,
   - kurs sredni NBP (tabela A) z ostatniego dnia roboczego przed dniem wplywu (api.nbp.pl),
   - prawa majatkowe: 50% kosztow autorskich, limit kosztow 120 000 zl rocznie,
   - skala: 12% do 120 000 zl dochodu, 32% powyzej, kwota zmniejszajaca 3 600 zl,
   - podatek pobrany w USA (1042-S) odliczany (PIT/ZG); wspolne rozliczenie z zona jako opcja.
   Pola z PIT-11 (dochod z etatu, zaliczki) i inne przychody z muzyki wpisuje Marek, zapis w tax_inputs.
   Szacunek, nie porada podatkowa. */
(function () {
  const KUP_RATE = 0.5;
  const KUP_LIMIT = 120000;
  const THRESHOLD = 120000;
  const TAX_FREE_REDUCTION = 3600;
  const LOW = 0.12, HIGH = 0.32;
  const BANK_DAYS = 2;              // wyplata DistroKid -> wplyw na konto (dni robocze), gdy brak daty z wyciagu
  const US_TAX_RATIO = 0.0039;      // szacunek podatku USA, gdy brak kwoty z maila (2026: 72,44 USD z 18 531 USD)

  const state = { year: new Date().getFullYear(), withdrawals: [], inputs: {}, rates: [], includeNext: false };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pln = (n) => Number(n || 0).toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' zł';
  const usd = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isoDay = (d) => d.toISOString().slice(0, 10);
  const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); };
  const addBusinessDays = (day, n) => { let d = day; while (n > 0) { d = addDays(d, 1); const w = new Date(d + 'T00:00:00Z').getUTCDay(); if (w !== 0 && w !== 6) n--; } return d; };

  const css = `.tx-section{margin:0 0 48px}
.tx-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.tx-head h2{font-family:var(--font-display);font-size:28px;color:#fff}
.tx-head select{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:5px 10px;font:inherit}
.tx-grid{display:grid;grid-template-columns:minmax(280px,1fr) minmax(280px,1fr);gap:14px}
@media(max-width:820px){.tx-grid{grid-template-columns:1fr}}
.tx-card{background:var(--card-bg);border:1px solid var(--card-border);border-radius:14px;padding:16px 18px}
.tx-card h3{font-size:14px;color:#fff;margin-bottom:10px;font-weight:700}
.tx-row{display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px;font-variant-numeric:tabular-nums}
.tx-row span{color:var(--gray)}.tx-row b{color:#fff}
.tx-row.big{font-size:18px;border-bottom:0;padding-top:12px}.tx-row.big b{font-family:var(--font-display);font-size:28px}
.tx-pay b{color:#f87171}.tx-refund b{color:#1ed760}
.tx-form label{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;color:var(--gray);padding:5px 0}
.tx-form input[type=number]{width:140px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#fff;padding:6px 8px;font:inherit;text-align:right}
.tx-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.tx-table th,.tx-table td{padding:7px 6px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.tx-table th:first-child,.tx-table td:first-child{text-align:left}
.tx-table th{font-size:12px;color:var(--gray);font-weight:600}
.tx-table input[type=date]{background:transparent;border:1px solid rgba(255,255,255,.15);border-radius:6px;color:#fff;padding:3px 5px;font:inherit;color-scheme:dark}
.tx-est{color:#facc15;font-size:11px;margin-left:4px}
.tx-foot{font-size:12px;color:var(--gray);margin-top:10px;line-height:1.5}
.tx-next{margin-top:10px;font-size:13px;color:var(--text);background:rgba(250,204,21,.07);border:1px solid rgba(250,204,21,.25);border-radius:10px;padding:10px 12px}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  async function api(path, init) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, Object.assign({ headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' } }, init || {}));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.status === 204 || init ? null : res.json();
  }

  // Kursy USD/PLN z NBP (tabela A) od grudnia roku poprzedniego do dzis (max 93 dni na zapytanie).
  async function loadRates(year) {
    const out = [];
    const end = isoDay(new Date()) < `${year}-12-31` ? isoDay(new Date()) : `${year}-12-31`;
    for (let s = `${year - 1}-12-15`; s <= end; s = addDays(s, 90)) {
      const e = addDays(s, 89) < end ? addDays(s, 89) : end;
      const r = await fetch(`https://api.nbp.pl/api/exchangerates/rates/a/usd/${s}/${e}/?format=json`).catch(() => null);
      if (r && r.ok) (await r.json()).rates.forEach((q) => out.push({ day: q.effectiveDate, mid: q.mid, no: q.no }));
    }
    return out.sort((a, b) => (a.day < b.day ? -1 : 1));
  }

  // Kurs z ostatniego dnia roboczego przed dniem wplywu.
  function rateBefore(day) {
    let best = null;
    for (const r of state.rates) { if (r.day < day) best = r; else break; }
    return best || state.rates[state.rates.length - 1] || null;
  }

  const bankDate = (w) => w.bank_date || addBusinessDays(w.withdrawn_on, BANK_DAYS);
  const usTax = (w) => (w.us_tax_usd != null ? Number(w.us_tax_usd) : Number(w.amount_usd) * US_TAX_RATIO);

  function taxScale(d) {
    if (d <= 0) return 0;
    return d <= THRESHOLD ? Math.max(0, d * LOW - TAX_FREE_REDUCTION) : THRESHOLD * LOW - TAX_FREE_REDUCTION + (d - THRESHOLD) * HIGH;
  }

  // Spodziewana nastepna wyplata (z panelu Earnings: Spotify czekajace na zaksiegowanie + saldo).
  function nextPayout() {
    const m = window.MM_EARNINGS_MODEL;
    if (!m || !m.pending || !m.pending.length) return null;
    const p = m.pending[0];
    const arrive = addBusinessDays(addDays(p.expected, 2), BANK_DAYS + 3);
    // ta sama kwota co kafelek Next DistroKid payout: Spotify + YouTube + reszta sklepow + saldo (2026-12-20)
    if (m.payout && m.payout.next) return { amount: m.payout.next.total, month: p.month, posted: p.expected, arrive };
    const yt30 = (m.ytDaily || 0) * 30;   // YouTube i reszta ksieguja sie co miesiac obok Spotify (dzienna srednia z DistroKid)
    return { amount: p.amount + yt30 + (m.otherDaily || 0) * 30, month: p.month, posted: p.expected, arrive };
  }

  function compute() {
    const y = String(state.year);
    const rows = state.withdrawals.map((w) => {
      const bd = bankDate(w), r = rateBefore(bd);
      return { ...w, bd, rate: r, pln: r ? Number(w.amount_usd) * r.mid : 0, usPln: r ? usTax(w) * r.mid : 0 };
    }).filter((w) => w.bd.startsWith(y)).sort((a, b) => (a.bd < b.bd ? -1 : 1));
    const nx = nextPayout();
    const nextIn = state.includeNext && nx ? (() => { const r = rateBefore(isoDay(new Date())); return r ? { pln: nx.amount * r.mid, usPln: nx.amount * US_TAX_RATIO * r.mid } : null; })() : null;
    const i = state.inputs;
    const musicIncome = rows.reduce((s, w) => s + w.pln, 0) + Number(i.other_income || 0) + (nextIn ? nextIn.pln : 0);
    const kup = Math.min(musicIncome * KUP_RATE, KUP_LIMIT);
    const musicDochod = musicIncome - kup;
    const emp = Number(i.employment_income || 0);
    const usCredit = rows.reduce((s, w) => s + w.usPln, 0) + (nextIn ? nextIn.usPln : 0);
    let tax, paid, taxWithoutMusic;
    if (i.joint) {
      const both = emp + musicDochod + Number(i.spouse_income || 0);
      tax = 2 * taxScale(both / 2);
      taxWithoutMusic = 2 * taxScale((emp + Number(i.spouse_income || 0)) / 2);
      paid = Number(i.employment_tax_paid || 0) + Number(i.spouse_tax_paid || 0);
    } else {
      tax = taxScale(emp + musicDochod);
      taxWithoutMusic = taxScale(emp);
      paid = Number(i.employment_tax_paid || 0);
    }
    const due = tax - paid - usCredit;
    const musicTax = tax - taxWithoutMusic;
    return { rows, musicIncome, kup, musicDochod, emp, usCredit, tax, paid, due, musicTax, nx, kupCapped: musicIncome * KUP_RATE > KUP_LIMIT };
  }

  function render() {
    const el = document.getElementById('taxBody');
    if (!el) return;
    const c = compute(), i = state.inputs;
    const row = (label, value, cls) => `<div class="tx-row ${cls || ''}"><span>${label}</span><b>${value}</b></div>`;
    const payRows = c.rows.map((w) => `<tr><td>${esc(w.withdrawn_on)}</td>
      <td><input type="date" data-w="${esc(w.withdrawn_on)}" value="${esc(w.bd)}">${w.bank_date ? '' : '<span class="tx-est">est.</span>'}</td>
      <td>${usd(w.amount_usd)}</td><td>${usd(usTax(w))}${w.us_tax_usd == null ? '<span class="tx-est">est.</span>' : ''}</td>
      <td>${w.rate ? w.rate.mid.toFixed(4) + ' <span style="opacity:.55">(' + esc(w.rate.day.slice(5)) + ')</span>' : '—'}</td><td>${pln(w.pln)}</td></tr>`).join('');
    const nx = c.nx;
    el.innerHTML = `<div class="tx-grid">
      <div class="tx-card"><h3>PIT ${state.year} (estimate)</h3>
        ${row('Music income (DistroKid' + (Number(i.other_income) ? ' + other' : '') + ')', pln(c.musicIncome))}
        ${row(`Author costs 50%${c.kupCapped ? ' (limit 120 000 zł reached)' : ''}`, '− ' + pln(c.kup))}
        ${row('Music net income', pln(c.musicDochod))}
        ${row('Employment net income (PIT-11)', pln(c.emp))}
        ${row(i.joint ? 'Tax (joint with spouse)' : 'Tax (individual)', pln(c.tax))}
        ${row('Tax already paid by employer', '− ' + pln(c.paid))}
        ${row('US tax withheld (PIT/ZG)', '− ' + pln(c.usCredit))}
        ${row(c.due >= 0 ? 'To pay by 30 April' : 'Refund', pln(Math.abs(c.due)), 'big ' + (c.due >= 0 ? 'tx-pay' : 'tx-refund'))}
        ${row('Tax caused by music', `${pln(c.musicTax)} · put aside ${c.musicIncome ? Math.round(c.musicTax / c.musicIncome * 100) : 0}% of each payout`)}
        ${nx ? `<div class="tx-next"><label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" id="txNext" ${state.includeNext ? 'checked' : ''}>
          <span>Next payout ≈ ${usd(nx.amount)} (Spotify ${esc(nx.month)} posts ≈ ${esc(nx.posted)}). Requested right away it lands ≈ ${esc(nx.arrive)}${nx.arrive.startsWith(String(state.year)) ? '' : ', already next year'}. Tick to see the tax if it arrives in ${state.year}.</span></label></div>` : ''}
      </div>
      <div class="tx-card tx-form"><h3>Your numbers (PIT-11 and other)</h3>
        <label>Employment income: revenue − costs − social ZUS (PIT-11, zł)<input type="number" step="0.01" data-k="employment_income" value="${Number(i.employment_income || 0)}"></label>
        <label>Income tax advances only: „zaliczka na podatek” (PIT-11, zł)<input type="number" step="0.01" data-k="employment_tax_paid" value="${Number(i.employment_tax_paid || 0)}"></label>
        <label>Other music income, e.g. YouTube AdSense (zł)<input type="number" step="0.01" data-k="other_income" value="${Number(i.other_income || 0)}"></label>
        <label style="justify-content:flex-start;gap:8px;cursor:pointer"><input type="checkbox" data-k="joint" ${i.joint ? 'checked' : ''}>Joint with spouse (ask the advisor first)</label>
        ${i.joint ? `<label>Spouse net income (zł)<input type="number" step="0.01" data-k="spouse_income" value="${Number(i.spouse_income || 0)}"></label>
        <label>Spouse tax paid (zł)<input type="number" step="0.01" data-k="spouse_tax_paid" value="${Number(i.spouse_tax_paid || 0)}"></label>` : ''}
        <p class="tx-foot">Saved automatically. Advances = only the income tax the employer withheld, not ZUS, not health insurance, not the employer’s costs.</p>
      </div></div>
      <div class="tx-card" style="margin-top:14px"><h3>DistroKid payouts that count for ${state.year} (by the day money reached the bank)</h3>
        <div style="overflow-x:auto"><table class="tx-table"><thead><tr><th>Payout</th><th>Reached bank</th><th>USD</th><th>US tax</th><th>NBP rate (day)</th><th>PLN</th></tr></thead>
        <tbody>${payRows || '<tr><td colspan="6">No payouts yet</td></tr>'}</tbody></table></div>
        <p class="tx-foot">Income date = day the money reached your account (advisor, 3 Dec 2026). Without a bank date the panel assumes payout + ${BANK_DAYS} business days (est.); type the real date from the statement and it is saved. Rate = NBP table A from the last business day before that day. Author costs 50% up to 120 000 zł a year. Scale 12% up to 120 000 zł, 32% above, minus 3 600 zł. US tax from DistroKid e-mails, est. ${(US_TAX_RATIO * 100).toFixed(2)}% where missing; final numbers from form 1042-S. Estimate, not tax advice.</p>
      </div>`;
    el.querySelectorAll('input[data-k]').forEach((inp) => inp.addEventListener('change', () => saveInput(inp)));
    el.querySelectorAll('input[data-w]').forEach((inp) => inp.addEventListener('change', () => saveBankDate(inp)));
    const nxBox = el.querySelector('#txNext');
    if (nxBox) nxBox.addEventListener('change', () => { state.includeNext = nxBox.checked; render(); });
  }

  async function saveInput(inp) {
    const k = inp.dataset.k;
    state.inputs[k] = inp.type === 'checkbox' ? inp.checked : Number(inp.value || 0);
    render();
    const body = [{ year: state.year, ...state.inputs, updated_at: new Date().toISOString() }];
    delete body[0].created_at;
    await api('tax_inputs?on_conflict=year', { method: 'POST', body: JSON.stringify(body) }).catch(() => {});
  }

  async function saveBankDate(inp) {
    const w = state.withdrawals.find((x) => x.withdrawn_on === inp.dataset.w);
    if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) return;
    w.bank_date = inp.value;
    render();
    await api('distrokid_withdrawals?on_conflict=withdrawn_on', { method: 'POST', body: JSON.stringify([{ withdrawn_on: w.withdrawn_on, amount_usd: w.amount_usd, bank_date: w.bank_date, updated_at: new Date().toISOString() }]) }).catch(() => {});
  }

  async function load() {
    const el = document.getElementById('taxBody');
    if (!el) return;
    try {
      const sel = document.getElementById('taxYear');
      const [w, inp, rates] = await Promise.all([
        api('distrokid_withdrawals?select=*&order=withdrawn_on.asc'),
        api(`tax_inputs?year=eq.${state.year}&select=*`),
        loadRates(state.year),
      ]);
      state.withdrawals = w;
      state.inputs = inp[0] || { year: state.year };
      state.rates = rates;
      if (sel && !sel.options.length) {
        const years = [...new Set(w.map((x) => +bankDate(x).slice(0, 4)))].sort((a, b) => b - a);
        if (!years.includes(state.year)) years.unshift(state.year);
        sel.innerHTML = years.map((y) => `<option ${y === state.year ? 'selected' : ''}>${y}</option>`).join('');
        sel.addEventListener('change', () => { state.year = +sel.value; load(); });
      }
      render();
    } catch (err) {
      el.innerHTML = '<p class="empty-state">Could not load tax data. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
  document.addEventListener('mm-earnings-ready', render);   // nastepna wyplata z modelu panelu Earnings
})();
