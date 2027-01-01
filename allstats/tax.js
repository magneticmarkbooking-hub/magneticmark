/* Rubryka "Tax" w allstats (Marek 2026-12-05). Szacunek PIT za rok z tantiem DistroKid wg ustalen
   z doradca (2026-12-03, vault 23 Muzyka i Produkcja):
   - przychod w dniu wplywu na konto (nie zaksiegowania w DistroKid); bez daty z wyciagu szacunek:
     data wyplaty + 2 dni robocze, w tabeli da sie wpisac prawdziwy dzien wplywu,
   - kurs sredni NBP (tabela A) z ostatniego dnia roboczego przed dniem wplywu (api.nbp.pl),
   - prawa majatkowe: 50% kosztow autorskich, limit kosztow 120 000 zl rocznie,
   - skala: 12% do 120 000 zl dochodu, 32% powyzej, kwota zmniejszajaca 3 600 zl,
   - podatek pobrany w USA (1042-S) odliczany (PIT/ZG); wspolne rozliczenie z zona jako opcja.
   Pola z PIT-11 (dochod z etatu, zaliczki) i inne przychody z muzyki wpisuje Marek, zapis w tax_inputs.
   2026-12-25: rok 2027 i nastepne same pojawiaja sie na liscie, gdy pierwsza wyplata ma w nich wplynac.
   Obok kwot juz otrzymanych panel liczy podatek razem ze spodziewanymi wyplatami (tabela Payouts).
   Wzory w earnings-math.js. Szacunek, nie porada podatkowa. */
(function () {
  const { TAX, BANK_DAYS, US_TAX_RATIO, addDays, bankDate, usTax, yearTax } = window.MMEarnings;
  const PAYOUTS_A_YEAR = 12;
  const state = { year: new Date().getFullYear(), withdrawals: [], inputs: {}, rates: [], isLoaded: false };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pln = (n) => Number(n || 0).toLocaleString('pl-PL', { minimumFractionDigits: 0, maximumFractionDigits: 0 }) + ' zł';
  const usd = (n) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const isoDay = (d) => d.toISOString().slice(0, 10);

  const css = `.tx-section{margin:0 0 48px}
.tx-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.tx-head h2{font-family:var(--font-display);font-size:28px;color:#fff}
.tx-head select{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:5px 10px;font:inherit}
.tx-grid{display:grid;grid-template-columns:minmax(280px,1fr) minmax(280px,1fr);gap:14px}
@media(max-width:820px){.tx-grid{grid-template-columns:1fr}}
.tx-card{background:var(--card-bg);border:1px solid var(--card-border);border-radius:14px;padding:16px 18px}
.tx-card h3{font-size:14px;color:#fff;margin-bottom:10px;font-weight:700}
.tx-form label{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:13px;color:var(--gray);padding:5px 0}
.tx-form input[type=number]{width:140px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.15);border-radius:8px;color:#fff;padding:6px 8px;font:inherit;text-align:right}
.tx-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.tx-table th,.tx-table td{padding:7px 6px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.tx-table th:first-child,.tx-table td:first-child{text-align:left}
.tx-table th{font-size:12px;color:var(--gray);font-weight:600}
.tx-table input[type=date]{background:transparent;border:1px solid rgba(255,255,255,.15);border-radius:6px;color:#fff;padding:3px 5px;font:inherit;color-scheme:dark}
.tx-est{color:#facc15;font-size:11px;margin-left:4px}
.tx-table tr.tx-exp td{color:#facc15}
.tx-cols{display:grid;grid-template-columns:1fr auto auto;font-size:14px;font-variant-numeric:tabular-nums}
.tx-cols>*{padding:6px 0 6px 18px;border-bottom:1px solid rgba(255,255,255,.06);text-align:right;color:#fff;font-weight:700}
.tx-cols>span{padding-left:0;text-align:left;color:var(--gray);font-weight:400}
.tx-cols>i{font-style:normal;font-size:12px;font-weight:600;color:var(--gray)}
.tx-cols>.tx-sum{font-family:var(--font-display);font-size:24px;border-bottom:0}.tx-cols>span.tx-sum{font:inherit;font-size:16px;align-self:center}
.tx-pace{margin-top:12px;font-size:14px;line-height:1.5;color:var(--text);background:rgba(250,204,21,.07);border:1px solid rgba(250,204,21,.25);border-radius:10px;padding:10px 12px}.tx-pace b{color:#facc15}
.tx-err{color:#f87171;font-size:13px;margin-top:8px}
.tx-foot{font-size:12px;color:var(--gray);margin-top:10px;line-height:1.5}`;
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
    // przyszly rok wybrany przed 15 grudnia: wystarcza ostatnie dwa tygodnie, liczy sie ostatni znany kurs
    const recent = addDays(end, -14), first = `${year - 1}-12-15`;
    for (let s = first < recent ? first : recent; s <= end; s = addDays(s, 90)) {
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

  // Spodziewane wyplaty (model panelu Earnings), ktore wplyna w danym roku. Kurs: ostatni znany NBP.
  function expectedPayouts() {
    const pay = window.MM_EARNINGS_MODEL && window.MM_EARNINGS_MODEL.payout;
    if (!pay) return [];
    const ready = pay.ready ? [{ label: 'balance, withdraw now', total: pay.ready.total, bank: pay.ready.bank }] : [];
    return [...ready, ...pay.lines.map((l) => ({ label: `on the way${l.complete ? '' : ', still growing'}`, total: l.total, bank: l.bank }))];
  }

  const inPln = (row) => { const rate = rateBefore(row.bd); return { ...row, rate, pln: rate ? row.usd * rate.mid : 0, usPln: rate ? row.us * rate.mid : 0 }; };

  function compute() {
    const inYear = (row) => row.bd.startsWith(String(state.year));
    const received = state.withdrawals
      .map((w) => ({ label: w.withdrawn_on, bd: bankDate(w), usd: Number(w.amount_usd), us: usTax(w), w }))
      .filter(inYear).map(inPln).sort((a, b) => (a.bd < b.bd ? -1 : 1));
    const expected = expectedPayouts()
      .map((e) => ({ label: e.label, bd: e.bank, usd: e.total, us: e.total * US_TAX_RATIO })).filter(inYear).map(inPln);
    const tax = (rows) => yearTax({ musicPln: rows.reduce((s, r) => s + r.pln, 0), usTaxPln: rows.reduce((s, r) => s + r.usPln, 0), inputs: state.inputs });
    return { received, expected, now: tax(received), all: tax([...received, ...expected]) };
  }

  // Lata z wyplatami, takze spodziewanymi, i biezacy rok; najnowszy pierwszy.
  function fillYears() {
    const sel = document.getElementById('taxYear');
    if (!sel) return;
    const banks = [...state.withdrawals.map(bankDate), ...expectedPayouts().map((e) => e.bank)];
    const years = [...new Set([state.year, new Date().getFullYear(), ...banks.map((b) => +b.slice(0, 4))])].sort((a, b) => b - a);
    sel.innerHTML = years.map((y) => `<option ${y === state.year ? 'selected' : ''}>${y}</option>`).join('');
  }

  // Karta PIT: jedna kolumna, a gdy w tym roku maja jeszcze wplynac wyplaty, druga razem z nimi.
  function pitHtml(c) {
    const i = state.inputs, cols = c.expected.length ? [c.now, c.all] : [c.now];
    const row = (label, fn, cls) => `<span class="${cls || ''}">${label}</span>${cols.length < 2 ? '<b></b>' : ''}${cols.map((t) => `<b class="${cls || ''}">${fn(t)}</b>`).join('')}`;
    const due = (t) => `<span style="color:${t.due >= 0 ? '#f87171' : '#1ed760'}">${t.due >= 0 ? '' : 'refund '}${pln(Math.abs(t.due))}</span>`;
    const share = (t) => `${pln(t.musicTax)} (${t.musicIncome ? Math.round(t.musicTax / t.musicIncome * 100) : 0}%)`;
    return `<div class="tx-cols">
      ${cols.length > 1 ? '<span></span><i>received</i><i>+ on the way</i>' : ''}
      ${row('Music income (DistroKid' + (Number(i.other_income) ? ' + other' : '') + ')', (t) => pln(t.musicIncome))}
      ${row(`Author costs 50%${c.all.isCostLimit ? ` (limit ${pln(TAX.kupLimit)} reached)` : ''}`, (t) => '− ' + pln(t.costs))}
      ${row('Music net income', (t) => pln(t.musicNet))}
      ${row('Employment net income (PIT-11)', (t) => pln(t.employment))}
      ${row(i.joint ? 'Tax (joint with spouse)' : 'Tax (individual)', (t) => pln(t.tax))}
      ${row('Tax already paid by employer', (t) => '− ' + pln(t.paid))}
      ${row('US tax withheld (PIT/ZG)', (t) => '− ' + pln(t.usTax))}
      ${row('Tax caused by music', share)}
      ${row(`To pay by 30 April ${state.year + 1}`, due, 'tx-sum')}
    </div>${paceHtml(c)}${state.year > TAX.checkedTo ? `<p class="tx-err">Tax rules were checked for ${TAX.checkedTo}. Check the scale and limits for ${state.year}.</p>` : ''}`;
  }

  // Podatek rosnie skokowo w ciagu roku (32% i limit kosztow), wiec procent z pierwszych wyplat zaniza.
  // Ile odkladac pokazuje caly rok z 12 wyplatami takimi jak ostatnia zamknieta.
  function paceHtml(c) {
    const pay = window.MM_EARNINGS_MODEL && window.MM_EARNINGS_MODEL.payout;
    const rate = state.rates[state.rates.length - 1];
    if (!c.expected.length || !rate) return '';
    const last = [...pay.lines].reverse().find((l) => l.complete) || pay.ready || pay.paid[pay.paid.length - 1];
    if (!last) return '';
    const musicPln = last.total * PAYOUTS_A_YEAR * rate.mid;
    const t = yearTax({ musicPln, usTaxPln: musicPln * US_TAX_RATIO, inputs: state.inputs });
    const round = (n) => pln(Math.round(n / 1000) * 1000);
    return `<p class="tx-pace"><b>Put aside ≈ ${Math.round((t.musicTax - t.usTax) / t.musicIncome * 100)}% of each payout.</b> If all ${PAYOUTS_A_YEAR} payouts of ${state.year} were like the latest closed one (${usd(last.total)}), music income would be ≈ ${round(t.musicIncome)} and the tax on it ≈ ${round(t.musicTax - t.usTax)}. The first payouts of the year look cheaper, because 32% and the cost limit come later.</p>`;
  }

  function payRowsHtml(c) {
    const rate = (r) => (r.rate ? r.rate.mid.toFixed(4) + ' <span style="opacity:.55">(' + esc(r.rate.day.slice(5)) + ')</span>' : '—');
    const est = '<span class="tx-est">est.</span>';
    const received = c.received.map((r) => `<tr><td>${esc(r.label)}</td>
      <td><input type="date" aria-label="Bank date for ${esc(r.label)}" data-w="${esc(r.label)}" value="${esc(r.bd)}">${r.w.bank_date ? '' : est}</td>
      <td>${usd(r.usd)}</td><td>${usd(r.us)}${r.w.us_tax_usd == null ? est : ''}</td><td>${rate(r)}</td><td>${pln(r.pln)}</td></tr>`);
    const expected = c.expected.map((r) => `<tr class="tx-exp"><td>${esc(r.label)}</td><td>≈ ${esc(r.bd)}</td>
      <td>≈ ${usd(r.usd)}</td><td>≈ ${usd(r.us)}</td><td>${rate(r)}</td><td>≈ ${pln(r.pln)}</td></tr>`);
    return [...received, ...expected].join('') || '<tr><td colspan="6">No payouts yet</td></tr>';
  }

  function render() {
    const el = document.getElementById('taxBody');
    if (!el || !state.isLoaded) return;
    fillYears();
    const c = compute(), i = state.inputs;
    el.innerHTML = `${state.isForecastMissing ? '<p class="tx-err" role="alert">Expected payouts could not be loaded, so “on the way” is too low. Refresh the page.</p>' : ''}<div class="tx-grid">
      <div class="tx-card"><h3>PIT ${state.year} (estimate)</h3>${pitHtml(c)}</div>
      <div class="tx-card tx-form"><h3>Your numbers (PIT-11 and other)</h3>
        <label>Employment income: revenue − costs − social ZUS (PIT-11, zł)<input type="number" step="0.01" data-k="employment_income" value="${Number(i.employment_income || 0)}"></label>
        <label>Income tax advances only: „zaliczka na podatek” (PIT-11, zł)<input type="number" step="0.01" data-k="employment_tax_paid" value="${Number(i.employment_tax_paid || 0)}"></label>
        <label>Other music income, e.g. YouTube AdSense (zł)<input type="number" step="0.01" data-k="other_income" value="${Number(i.other_income || 0)}"></label>
        <label style="justify-content:flex-start;gap:8px;cursor:pointer"><input type="checkbox" data-k="joint" ${i.joint ? 'checked' : ''}>Joint with spouse (ask the advisor first)</label>
        ${i.joint ? `<label>Spouse net income (zł)<input type="number" step="0.01" data-k="spouse_income" value="${Number(i.spouse_income || 0)}"></label>
        <label>Spouse tax paid (zł)<input type="number" step="0.01" data-k="spouse_tax_paid" value="${Number(i.spouse_tax_paid || 0)}"></label>` : ''}
        <p class="tx-foot">Saved automatically. Advances = only the income tax the employer withheld, not ZUS, not health insurance, not the employer’s costs.</p>
        <p class="tx-err" id="taxSaveError" role="alert" hidden></p>
      </div></div>
      <div class="tx-card" style="margin-top:14px"><h3>DistroKid payouts that count for ${state.year} (by the day money reached the bank)</h3>
        <div style="overflow-x:auto"><table class="tx-table"><thead><tr><th>Payout</th><th>Reached bank</th><th>USD</th><th>US tax</th><th>NBP rate (day)</th><th>PLN</th></tr></thead>
        <tbody>${payRowsHtml(c)}</tbody></table></div>
        <p class="tx-foot">Income date = day the money reached your account (advisor, 3 Dec 2026). Without a bank date the panel assumes payout + ${BANK_DAYS} business days (est.); type the real date from the statement and it is saved. Yellow rows are on the way: estimated from streams and views so far, at the latest NBP rate; each one turns into a real payout by itself after you withdraw it. Rate = NBP table A from the last business day before that day. Author costs 50% up to 120 000 zł a year. Scale 12% up to 120 000 zł, 32% above, minus 3 600 zł (the same in 2026 and 2027, the new scale was vetoed on 27 Nov 2026). US tax from DistroKid e-mails, est. ${(US_TAX_RATIO * 100).toFixed(2)}% where missing; final numbers from form 1042-S. Estimate, not tax advice.</p>
      </div>`;
    el.querySelectorAll('input[data-k]').forEach((inp) => inp.addEventListener('change', () => saveInput(inp)));
    el.querySelectorAll('input[data-w]').forEach((inp) => inp.addEventListener('change', () => saveBankDate(inp)));
  }

  // Zapis pola; gdy sie nie uda, widac to pod formularzem (wczesniej blad znikal po cichu).
  async function save(path, row) {
    const failed = await api(path, { method: 'POST', body: JSON.stringify([row]) }).then(() => null, (err) => err);
    const box = document.getElementById('taxSaveError');
    if (!box) return;
    box.hidden = !failed;
    box.textContent = failed ? `Not saved (${failed.message}). Refresh the page and try again.` : '';
  }

  async function saveInput(inp) {
    const k = inp.dataset.k;
    state.inputs[k] = inp.type === 'checkbox' ? inp.checked : Number(inp.value || 0);
    render();
    await save('tax_inputs?on_conflict=year', { ...state.inputs, year: state.year, updated_at: new Date().toISOString() });
  }

  async function saveBankDate(inp) {
    const w = state.withdrawals.find((x) => x.withdrawn_on === inp.dataset.w);
    if (!w || !/^\d{4}-\d{2}-\d{2}$/.test(inp.value)) return;
    w.bank_date = inp.value;
    render();
    await save('distrokid_withdrawals?on_conflict=withdrawn_on', { withdrawn_on: w.withdrawn_on, amount_usd: w.amount_usd, bank_date: w.bank_date, updated_at: new Date().toISOString() });
  }

  async function load() {
    const el = document.getElementById('taxBody');
    if (!el) return;
    const year = state.year, thisLoad = state.lastLoad = (state.lastLoad || 0) + 1;
    state.isLoaded = false;   // pola jednego roku nie moga zapisac sie do drugiego w trakcie wczytywania
    try {
      const [w, inp, rates] = await Promise.all([
        api('distrokid_withdrawals?select=*&order=withdrawn_on.asc'),
        api(`tax_inputs?year=eq.${year}&select=*`),
        loadRates(year),
      ]);
      if (thisLoad !== state.lastLoad) return;   // w miedzyczasie wybrano inny rok albo przyszly nowsze dane
      state.withdrawals = w;
      state.inputs = inp[0] || { year };
      state.rates = rates;
      state.isLoaded = true;
      render();
    } catch (err) {
      if (thisLoad !== state.lastLoad) return;
      el.innerHTML = '<p class="empty-state">Could not load tax data. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const sel = document.getElementById('taxYear');
    if (sel) sel.addEventListener('change', () => { state.year = +sel.value; document.getElementById('taxBody').innerHTML = '<p class="empty-state">Loading tax estimate…</p>'; load(); });
  });
  MMTabs.onFirstShow(['tax'], load);
  const forecast = (isMissing) => () => { state.isForecastMissing = isMissing; render(); };
  document.addEventListener('mm-earnings-failed', forecast(true));
  document.addEventListener('mm-earnings-ready', forecast(false));        // spodziewane wyplaty z modelu panelu Earnings
  document.addEventListener('mm-distrokid-imported', () => { if (MMTabs.wasShown('tax')) load(); });      // nowe wyplaty po Update data albo wgraniu CSV
})();
