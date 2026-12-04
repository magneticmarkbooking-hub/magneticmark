/* Wgrywanie wplywow z DistroKid w allstats (Marek 2026-12-04).
   Marek pobiera results.csv w DistroKid (Bank -> See excruciating detail -> Download) i wybiera go tutaj.
   Przegladarka czyta plik (ok. 25 MB), sumuje wiersze do (miesiac sprzedazy, dzien zaksiegowania, sklep, ISRC)
   i wysyla je do /api/distrokid-import (worker, sesja panelu). Plik zawiera cala historie, wiec kazde
   wgranie nadpisuje te same klucze; nic sie nie dubluje. Po imporcie panel "Earnings & payback" sie odswieza. */
(function () {
  const REQUIRED = ['Date Inserted', 'Sale Month', 'Store', 'Title', 'ISRC', 'Quantity', 'Earnings (USD)'];

  // Parser CSV z cudzyslowami (pola z przecinkami w tytulach).
  function parseLine(line) {
    const out = [];
    let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (q) {
        if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out;
  }

  function aggregate(text) {
    const lines = text.replace(/^﻿/, '').split(/\r?\n/);
    const head = parseLine(lines[0]);
    const idx = Object.fromEntries(REQUIRED.map((k) => [k, head.indexOf(k)]));
    const missing = REQUIRED.filter((k) => idx[k] < 0);
    if (missing.length) throw new Error('This is not DistroKid results.csv (missing: ' + missing.join(', ') + ')');
    const map = new Map();
    let total = 0;
    for (let i = 1; i < lines.length; i++) {
      if (!lines[i]) continue;
      const f = parseLine(lines[i]);
      const e = Number(f[idx['Earnings (USD)']]) || 0;
      const key = [f[idx['Sale Month']], f[idx['Date Inserted']], f[idx.Store], f[idx.ISRC]].join('|');
      const row = map.get(key) || { sale_month: f[idx['Sale Month']], inserted: f[idx['Date Inserted']], store: f[idx.Store], isrc: f[idx.ISRC] || '', title: f[idx.Title], quantity: 0, earnings: 0 };
      row.quantity += Number(f[idx.Quantity]) || 0;
      row.earnings += e;
      map.set(key, row);
      total += e;
    }
    const rows = [...map.values()].map((r) => ({ ...r, earnings: Math.round(r.earnings * 1e6) / 1e6 }));
    return { rows, total, lines: lines.length - 1 };
  }

  async function upload(file, status) {
    status.textContent = 'Reading ' + file.name + '…';
    const { rows, total, lines } = aggregate(await file.text());
    status.textContent = `Sending ${rows.length.toLocaleString('en-US')} rows (${lines.toLocaleString('en-US')} lines, $${Math.round(total).toLocaleString('en-US')})…`;
    const res = await fetch('/api/distrokid-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rows }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'HTTP ' + res.status);
    status.textContent = `Imported. DistroKid total $${Number(body.total_usd).toLocaleString('en-US')}, last posting ${body.last_inserted}.`;
    document.dispatchEvent(new Event('mm-distrokid-imported'));
  }

  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('dkUploadBtn');
    const input = document.getElementById('dkFile');
    const status = document.getElementById('dkStatus');
    if (!btn || !input || !status) return;
    btn.addEventListener('click', () => input.click());
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      btn.disabled = true;
      try { await upload(file, status); } catch (err) { status.textContent = 'Import failed: ' + err.message; }
      btn.disabled = false;
      input.value = '';
    });
  });
})();
