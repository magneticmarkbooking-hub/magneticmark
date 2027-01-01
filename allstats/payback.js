/* Panel "Earnings & payback" w allstats (Marek 2026-12-04). Wszystkie piosenki z katalogu i wszystkie
   kampanie Meta z trzech kont (widok v_song_payback); wersje utworu (Radio Edit, Extended) razem.
   Zarobek ze streamow Spotify (S4A, cały katalog) dzien po dniu kontra wydatek na reklamy Meta,
   i czy kazde wydanie sie zwrocilo. Stawka Spotify liczona z wgranego results.csv (Spotify z DistroKid
   podzielone przez streamy S4A, te same utwory, ostatni zaksiegowany miesiac; pazdziernik 2026: 3,09 USD za 1000), bez pliku 3,26.
   YouTube: filmy z wyswietlen x stawka Content ID, YouTube Music i reszta sklepow jako dzienna srednia. Dane: widoki v_streams_daily, v_spend_daily, v_song_payback
   przez /api/sb (stats-api.js). Pieniadze przychodza z DistroKid okolo 57 dni po miesiacu. */
(function () {
  const RATE_PER_1000 = 3.26;
  const PALETTE = ['#3d91f4', '#ff7ae0', '#facc15', '#1ed760', '#a78bfa', '#fb923c', '#22d3ee', '#f87171'];
  const CATALOG_COLOR = 'rgba(255,255,255,0.28)';
  const RANGES = { '90': 90, '365': 365 };
  const TOP_SONGS = 7;            // ile piosenek ma wlasny kolor na wykresie, reszta jako Other songs
  const state = { range: '90', streams: [], spend: [], releases: [], titles: {}, top: [], showAll: false,
    dk: { bySong: {}, total: 0, lastSpotifyMonth: null, postings: [] },
    model: { rate: RATE_PER_1000, rateFrom: null, otherDaily: 0, otherFrom: null, pending: [], ytDaily: 0, ytFrom: null, ytRates: {}, ytMusicSong: {}, ytMusicDaily: 0, ytFilmAvg: {}, ytLastMonth: null, ytLastDay: '' },
    yt: { byDay: {}, songDaily: {} }, dkYt: [] };
  const daysIn = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  const monthEnd = (m) => `${m}-${String(daysIn(m)).padStart(2, '0')}`;
  const sumByMonth = (rowsIn) => rowsIn.reduce((o, r) => ({ ...o, [r.sale_month]: (o[r.sale_month] || 0) + Number(r.earnings || 0) }), {});

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n, dec) => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: dec ?? 0, maximumFractionDigits: dec ?? 0 });
  const num = (n) => Number(n || 0).toLocaleString('en-US');
  const earn = (streams) => streams * state.model.rate / 1000;
  const FORECAST_DAYS = 30;       // prognoza do przodu na wykresie zarobku dziennego
  const HISTORY_DAYS = 30;        // dni wstecz na tym wykresie
  const RATE_MONTHS = 3;          // ile ostatnich miesiecy YouTube do liczenia stawki
  // Spotify: tylko ostatni zaksiegowany miesiac, bo zmiana stawki (mocniejszy dolar) zostaje na kolejne miesiace.
  const SPOTIFY_RATE_MONTHS = 1;
  const OTHER_MONTHS = 2;         // ile ostatnich miesiecy YouTube Music i reszty do sredniej dziennej
  const MIN_YT_VIEWS = 500;       // ponizej tylu wyswietlen filmu stawka Content ID jest przypadkowa
  const PAID_MONTHS = 3;          // ile ostatnich miesiecy z wplywem na konto pokazac obok spodziewanych
  const PAYOUT_LAG_DAYS = 57;     // DistroKid ksieguje Spotify okolo 57 dni po koncu miesiaca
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
.pb-table th,.pb-table td{padding:8px 6px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.pb-table th:first-child,.pb-table td:first-child{text-align:left}
.pb-table th{font-size:12px;color:var(--gray);font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.pb-ok{color:#1ed760;font-weight:700}.pb-no{color:#facc15}
.pb-bar{display:inline-block;width:30px;height:6px;border-radius:3px;background:rgba(255,255,255,.1);vertical-align:middle;margin-left:8px;overflow:hidden}
.pb-bar i{display:block;height:100%;background:#1ed760}
.pb-foot{font-size:12px;color:var(--gray);margin-top:10px;line-height:1.5}
.pb-songs td small{display:none}
@media (max-width:1160px){
.pb-songs thead{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.pb-songs,.pb-songs tbody{display:block}
.pb-songs tr{display:grid;grid-template-columns:repeat(4,1fr);gap:8px 14px;padding:14px 0;border-bottom:1px solid rgba(255,255,255,.09)}
.pb-songs td{display:block;padding:0;border:0;text-align:left;font-size:14px;white-space:normal}
.pb-songs td small{display:block;color:var(--gray);font-size:12px}
.pb-songs td:first-child{grid-column:1/-1;color:#fff;font-size:15px;font-weight:600}}
@media (max-width:560px){.pb-songs tr{grid-template-columns:1fr 1fr}}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  // Strony po 1000 wierszy (limit PostgREST), po 5 naraz, az przyjdzie niepelna strona.
  // Kazde zapytanie musi miec jednoznaczne sortowanie, inaczej strony gubia i dubluja wiersze.
  async function rows(path) {
    const page = async (offset) => {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}&limit=1000&offset=${offset}`, { headers: { apikey: SUPABASE_ANON_KEY } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    };
    const out = [];
    for (let start = 0; start < 30000; start += 5000) {
      const pages = await Promise.all([0, 1, 2, 3, 4].map((i) => page(start + i * 1000)));
      pages.forEach((p) => out.push(...p));
      if (pages.some((p) => p.length < 1000)) break;
    }
    return out;
  }

  // Dymek po przeciwnej stronie kursora niz polowa wykresu, zeby nie zaslanial ogladanego miejsca.
  function placeTip(x, w, width) {
    const gap = 16;
    const pos = x > width / 2 ? x - w - gap : x + gap;
    return Math.min(Math.max(0, pos), Math.max(0, width - w));
  }

  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
    return 10 * p;
  }

  function colorOf(slug) {
    const i = state.top.indexOf(slug);
    return i < 0 ? CATALOG_COLOR : PALETTE[i % PALETTE.length];
  }
  const titleOf = (slug) => (slug === 'catalog' ? 'Other songs' : state.titles[slug] || slug);

  // Najwieksze piosenki z ostatnich 90 dni dostaja kolor, reszta laczy sie w Other songs.
  function pickTop() {
    const days = [...new Set(state.streams.map((r) => r.day))].sort().slice(-90);
    const from = days[0] || '';
    const sum = {};
    state.streams.forEach((r) => { if (r.day >= from) sum[r.slug] = (sum[r.slug] || 0) + r.streams; });
    state.top = Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, TOP_SONGS).map(([s]) => s);
  }

  // Mapy dzien -> {slug: streamy} i dzien -> wydatek.
  function indexData() {
    const byDay = {}, spend = {};
    state.streams.forEach((r) => {
      const key = state.top.includes(r.slug) ? r.slug : 'catalog';
      const day = (byDay[r.day] = byDay[r.day] || {});
      day[key] = (day[key] || 0) + r.streams;
    });
    state.spend.forEach((r) => { spend[r.day] = (spend[r.day] || 0) + Number(r.spend_usd || 0); });
    const days = Object.keys(byDay).sort();
    return { byDay, spend, days };
  }

  // YouTube w dwoch czesciach (2026-12-23), bo maja rozne zrodla:
  // 1. Content ID, czyli filmy na kanale: wplywy ida za wyswietleniami filmu tej piosenki. Teckno Lady
  //    3,35 i 3,18 USD za 1000 wyswietlen (wrzesien, pazdziernik), SOF 2,3 do 2,7 przez 8 miesiecy.
  //    Dzien = wyswietlenia z YouTube Analytics x stawka piosenki z ostatnich zaksiegowanych miesiecy.
  //    Piosenka bez wplywow Content ID (np. The Glen, 100 tys. wyswietlen) ma stawke 0.
  // 2. YouTube Music (Premium, reklamy, audio): brak danych na biezaco, dzienna srednia z ostatnich miesiecy.
  // Test wsteczny: pazdziernik 2026 z bledem -9%, sama srednia dzienna calego YouTube -51%.
  function ytModel(ytRows) {
    const posted = window.MMEarnings.postedMonths(sumByMonth(ytRows));
    const rateFrom = posted.slice(-RATE_MONTHS), musicFrom = posted.slice(-OTHER_MONTHS);
    const films = {};
    ytRows.forEach((r) => {
      if (r.kind !== 'contentid' || !(Number(r.earnings) > 0) || !rateFrom.includes(r.sale_month)) return;
      const views = Object.entries(state.yt.songDaily[r.slug] || {})
        .reduce((s, [d, v]) => s + (d.startsWith(r.sale_month) ? v : 0), 0);
      if (!views) return;
      const f = films[r.slug] || { usd: 0, views: 0 };
      films[r.slug] = { usd: f.usd + Number(r.earnings), views: f.views + views };
    });
    const ytRates = Object.fromEntries(Object.entries(films)
      .filter(([, f]) => f.views >= MIN_YT_VIEWS).map(([slug, f]) => [slug, f.usd / f.views]));
    const days = musicFrom.reduce((s, k) => s + daysIn(k), 0);
    const ytMusicSong = {};
    ytRows.forEach((r) => {
      if (!musicFrom.includes(r.sale_month) || (r.kind === 'contentid' && ytRates[r.slug])) return;
      ytMusicSong[r.slug] = (ytMusicSong[r.slug] || 0) + Number(r.earnings || 0) / days;
    });
    const ytMusicDaily = Object.values(ytMusicSong).reduce((s, v) => s + v, 0);
    const lastDays = Object.keys(state.yt.byDay).sort().slice(-7);
    const ytFilmAvg = Object.fromEntries(Object.entries(ytRates).map(([slug, rate]) =>
      [slug, lastDays.reduce((s, d) => s + ((state.yt.songDaily[slug] || {})[d] || 0), 0) / Math.max(1, lastDays.length) * rate]));
    return {
      ytRates, ytMusicSong, ytMusicDaily, ytFilmAvg, ytFrom: musicFrom, ytRateFrom: rateFrom,
      ytLastMonth: posted[posted.length - 1] || null, ytLastDay: lastDays[lastDays.length - 1] || '',
      ytDaily: ytMusicDaily + Object.values(ytFilmAvg).reduce((s, v) => s + v, 0),   // dzien prognozy
    };
  }

  // Zarobek dnia z filmow piosenki; dni bez danych YouTube (ostatnie 2-3 dni i prognoza) biora srednia z 7 dni.
  const ytFilmSong = (slug, day) => {
    const m = state.model;
    if (!m.ytRates[slug]) return 0;
    return day > m.ytLastDay ? m.ytFilmAvg[slug] : ((state.yt.songDaily[slug] || {})[day] || 0) * m.ytRates[slug];
  };
  const ytFilms = (day) => Object.keys(state.model.ytRates).reduce((s, slug) => s + ytFilmSong(slug, day), 0);
  const ytDay = (day) => ytFilms(day) + state.model.ytMusicDaily;
  const ytSongDay = (slug, day) => ytFilmSong(slug, day) + (state.model.ytMusicSong[slug] || 0);
  function sumDays(from, to, fn) {
    let sum = 0;
    if (from && to) for (let d = from; d <= to; d = addDays(d, 1)) sum += fn(d);
    return sum;
  }

  // Model zarobku z wgranego DistroKid: stawka Spotify za 1000 streamow S4A, dzienna srednia YouTube
  // i reszty sklepow, oraz miesiace Spotify czekajace na zaksiegowanie (spodziewane wyplaty).
  function buildModel(dkSong) {
    const m = { rate: RATE_PER_1000, rateFrom: null, otherDaily: 0, otherFrom: null, pending: [] };
    const s4aMonth = {}, s4aDays = {}, s4aSongs = new Set();
    state.streams.forEach((r) => {
      const k = r.day.slice(0, 7);
      s4aMonth[k] = (s4aMonth[k] || 0) + r.streams;
      s4aSongs.add(k + ' ' + r.slug);
      (s4aDays[k] = s4aDays[k] || new Set()).add(r.day);
    });
    // spotRated: tylko utwory ze streamami w S4A. Usuniety ze Spotify utwor (Let's Go Crazy, pazdziernik 2026) dalej
    // ma wplywy, a streamow juz nie, wiec zawyzal stawke o 5 do 20% i prognoze razem z nia.
    const spot = {}, spotRated = {}, other = {}, yt = {};
    dkSong.forEach((r) => {
      const e = Number(r.earnings || 0), k = r.sale_month;
      if (r.store_group === 'Spotify') {
        spot[k] = (spot[k] || 0) + e;
        if (s4aSongs.has(k + ' ' + r.slug)) spotRated[k] = (spotRated[k] || 0) + e;
      } else if (r.store_group === 'YouTube') yt[k] = (yt[k] || 0) + e;
      else other[k] = (other[k] || 0) + e;
    });
    Object.assign(m, ytModel(state.dkYt.length ? state.dkYt
      : dkSong.filter((r) => r.store_group === 'YouTube').map((r) => ({ ...r, kind: 'music' }))));
    const full = (k) => s4aDays[k] && s4aDays[k].size >= daysIn(k) - 1;
    const spotMonths = window.MMEarnings.postedMonths(spot);
    const rateMonths = spotMonths.filter((k) => full(k) && s4aMonth[k] > 0).slice(-SPOTIFY_RATE_MONTHS);
    if (rateMonths.length) {
      const e = rateMonths.reduce((s, k) => s + (spotRated[k] || 0), 0), st = rateMonths.reduce((s, k) => s + s4aMonth[k], 0);
      if (st > 0 && e > 0) { m.rate = e / st * 1000; m.rateFrom = rateMonths; }
    }
    const otherMonths = Object.keys(other).sort().slice(-OTHER_MONTHS);
    if (otherMonths.length) {
      m.otherDaily = otherMonths.reduce((s, k) => s + other[k], 0) / otherMonths.reduce((s, k) => s + daysIn(k), 0);
      m.otherFrom = otherMonths;
    }
    const lastSpot = spotMonths[spotMonths.length - 1] || null;
    m.ytPartial = Object.fromEntries(Object.entries(yt).filter(([k]) => m.ytLastMonth && k > m.ytLastMonth));
    m.pending = Object.keys(s4aMonth).filter((k) => !lastSpot || k > lastSpot).sort().map((k) => ({
      month: k, streams: s4aMonth[k], complete: full(k),
      amount: Math.max(0, s4aMonth[k] * m.rate / 1000 - (spot[k] || 0)),   // zaksiegowana juz czesc miesiaca jest w saldzie
      expected: addDays(monthEnd(k), PAYOUT_LAG_DAYS),
    }));
    return m;
  }

  // Wyplaty DistroKid, ktore jeszcze nie przyszly (Marek 2026-12-20, 2026-12-25): po jednej na miesiac
  // Spotify, liczone w earnings-math.js. Saldo = wszystkie zaksiegowania minus wyplaty z distrokid_withdrawals.
  // Kwoty rosna codziennie: Spotify ze streamow S4A, YouTube z modelu ytDay.
  function payoutModel(withdrawals) {
    const m = state.model;
    const posted = state.dk.postings.reduce((s, p) => s + Number(p.earnings || 0), 0);
    const withdrawn = withdrawals.reduce((s, w) => s + Number(w.amount_usd || 0), 0);
    const lastDay = state.streams.length ? state.streams[state.streams.length - 1].day : null;
    const lastOut = withdrawals.length ? withdrawals[withdrawals.length - 1].withdrawn_on : '';
    const balanceSpotify = state.dk.postings.filter((p) => p.inserted >= lastOut).reduce((s, p) => s + Number(p.spotify || 0), 0);
    const next = window.MMEarnings.upcomingPayouts({
      pending: m.pending, balance: withdrawals.length ? Math.max(0, posted - withdrawn) : 0, balanceSpotify, ytLastMonth: m.ytLastMonth,
      lastDay, ytDay, otherDaily: m.otherDaily, ytPartial: m.ytPartial, today: new Date().toISOString().slice(0, 10),
    });
    const paid = window.MMEarnings.paidPayouts(withdrawals, state.dk.postings);
    return { ...next, lastDay, paid, months: window.MMEarnings.payoutMonths({ ...next, paid, paidMonths: PAID_MONTHS }) };
  }

  // Kafelek: gotowe saldo (mozna zlecic od razu) albo najblizsza spodziewana wyplata.
  function nextPayoutTile(pay, tile) {
    if (pay.ready) return tile('Ready to withdraw', usd(pay.ready.total), `already posted at DistroKid, in the bank ≈ ${pay.ready.bank}`, 'good');
    const n = pay.lines[0];
    if (!n) return '';
    return tile('Next DistroKid payout', usd(n.total), `in the bank ≈ ${n.bank}, posted at DistroKid ≈ ${n.expected}. Spotify ${usd(n.spotify)} + YouTube ≈ ${usd(n.youtube)} + other ≈ ${usd(n.other + n.balance)}${n.complete ? '' : ', still growing'}`);
  }

  // Zarobek dnia ze wszystkich sklepow: Spotify ze streamow S4A, YouTube (ytDay) i srednia reszty sklepow.
  const dayEarn = (streams, day) => earn(streams) + ytDay(day) + state.model.otherDaily;

  function kpisHtml(ix) {
    const last = ix.days[ix.days.length - 1];
    const total = (d) => Object.values(ix.byDay[d] || {}).reduce((s, v) => s + v, 0);
    const sumLast = (n) => ix.days.slice(-n).reduce((s, d) => s + total(d), 0);
    const sumEarn = (n) => ix.days.slice(-n).reduce((s, d) => s + dayEarn(total(d), d), 0);
    const spendAll = state.releases.reduce((s, r) => s + Number(r.spend_usd || 0), 0);
    const earnedAll = state.releases.reduce((s, r) => s + earnedOf(r).total, 0);
    const songsWithAds = state.releases.filter((r) => r.slug !== 'other' && Number(r.spend_usd) > 0);
    const paid = songsWithAds.filter((r) => earnedOf(r).total >= Number(r.spend_usd)).length;
    // ostatnie wieksze zaksiegowanie (DistroKid dopisuje tez dni z groszami)
    const lastPost = state.dk.postings.filter((p) => Number(p.earnings) >= 50).pop();
    const pay = state.model.payout;
    const fc = forecastSeries(ix);
    const fc30 = fc.future.reduce((s, p) => s + p.total, 0);
    const k = (label, value, note, cls) => `<div class="pb-kpi ${cls || ''}"><span>${label}</span><b>${value}</b>${note ? `<i>${note}</i>` : ''}</div>`;
    return `<div class="pb-kpis">
      ${k('Earned ' + (last ? last.slice(5).replace('-', '/') : ''), usd(dayEarn(total(last), last), 2), `Spotify ${usd(earn(total(last)))} · YouTube ${usd(ytDay(last))} · other ${usd(state.model.otherDaily)}`)}
      ${k('Last 7 days', usd(sumEarn(7)), usd(sumEarn(7) / 7, 2) + ' / day')}
      ${k('Last 28 days', usd(sumEarn(28)), num(sumLast(28)) + ' streams')}
      ${k('Next 30 days', usd(fc30), 'forecast, all stores')}
      ${pay ? nextPayoutTile(pay, k) : ''}
      ${pay ? k('Waiting at DistroKid', usd(pay.total), `in the bank in ${pay.months.expected.map((x) => x.month).join(', ')}; data up to ${pay.lastDay || '—'}, grows every day (see Payouts below)`) : ''}
      ${k('Earned all time', usd(earnedAll), Math.round(earnedAll / Math.max(1, spendAll) * 100) + '% of ad spend', earnedAll >= spendAll ? 'good' : 'bad')}
      ${state.dk.total ? k('DistroKid paid', usd(state.dk.total), lastPost ? 'last posting ' + lastPost.inserted + ': ' + usd(lastPost.earnings) : '') : k('DistroKid', '—', 'upload results.csv')}
      ${k('Ad spend', usd(spendAll), 'Meta, all accounts')}
      ${k('Songs paid back', `${paid}/${songsWithAds.length}`, 'songs that had ads')}
    </div>`;
  }

  function chartHtml(ix) {
    const n = RANGES[state.range];
    const days = ix.days.slice(-n);
    const slugs = ['catalog', ...state.top.slice().reverse()];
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
    const legend = [...state.top.map((s) => [s, titleOf(s)]), ['catalog', 'Other songs']]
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
        slugs.slice().reverse().filter((sl) => day[sl]).map((sl) => `<br><span style="color:${colorOf(sl)}">■</span> ${esc(titleOf(sl))}: ${usd(earn(day[sl]), 2)}`).join('') +
        (ix.spend[d] ? `<br><span style="color:#f87171">■</span> Ad spend: ${usd(ix.spend[d], 2)}` : '');
      tip.style.display = 'block';
      const left = geo.x(i) / geo.W * r.width;
      tip.style.left = placeTip(left, tip.offsetWidth, r.width) + 'px';
    });
    box.querySelector('.pb-hit').addEventListener('mouseleave', () => { tip.style.display = 'none'; cur.setAttribute('visibility', 'hidden'); });
  }

  // Prognoza: srednia dzienna streamow z ostatnich 7 dni (calego katalogu), od dnia po ostatnich danych S4A;
  // pasmo = odchylenie dni od trendu z 28 dni. YouTube: filmy ze sredniej 7 dni + srednia YouTube Music.
  // 2026-12-10: wczesniej trend liniowy z 28 dni. Test wsteczny styczen-listopad 2026 (suma 30 dni):
  // trend mylil sie srednio o 28,6%, srednia z 7 dni o 18,7% (od sierpnia 12,2%), wiec zostaje srednia.
  function forecastSeries(ix) {
    const total = (d) => Object.values(ix.byDay[d] || {}).reduce((s, v) => s + v, 0);
    const hist = ix.days.slice(-HISTORY_DAYS).map((d) => ({ day: d, streams: total(d) }));
    const base = ix.days.slice(-28).map((d) => total(d));
    const n = base.length, other = state.model.otherDaily, ytF = state.model.ytDaily;
    const histOut = hist.map((h) => ({ ...h, spotify: earn(h.streams), youtube: ytDay(h.day), total: dayEarn(h.streams, h.day) }));
    if (n < 7) return { hist: histOut, future: [] };
    const xm = (n - 1) / 2, ym = base.reduce((s, v) => s + v, 0) / n;
    let num2 = 0, den = 0;
    base.forEach((v, i) => { num2 += (i - xm) * (v - ym); den += (i - xm) ** 2; });
    const slope = den ? num2 / den : 0, icpt = ym - slope * xm;
    const sd = Math.sqrt(base.reduce((s, v, i) => s + (v - (icpt + slope * i)) ** 2, 0) / Math.max(1, n - 2));
    const avg7 = base.slice(-7).reduce((s, v) => s + v, 0) / 7;
    const lastDay = ix.days[ix.days.length - 1];
    const future = [];
    for (let k = 1; k <= FORECAST_DAYS; k++) {
      const s = avg7;
      future.push({ day: addDays(lastDay, k), streams: s, spotify: earn(s), youtube: ytF, total: earn(s) + ytF + other,
        lo: earn(Math.max(0, s - sd)) + ytF + other, hi: earn(s + sd) + ytF + other });
    }
    return { hist: histOut, future };
  }

  function forecastHtml(ix) {
    const fc = forecastSeries(ix);
    const pts = [...fc.hist, ...fc.future];
    if (!pts.length) return '';
    const W = 1000, H = 250, PL = 56, PR = 20, PT = 16, PB = 26;
    const max = niceMax(Math.max(1, ...pts.map((p) => p.hi || p.total)));
    const x = (i) => PL + (pts.length < 2 ? 0 : i * (W - PL - PR) / (pts.length - 1));
    const y = (v) => PT + (H - PT - PB) * (1 - v / max);
    const hN = fc.hist.length;
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Daily earnings, last 30 days and forecast">`;
    [0, 0.5, 1].forEach((f) => { svg += `<line x1="${PL}" x2="${W - PR}" y1="${y(max * f)}" y2="${y(max * f)}" stroke="rgba(255,255,255,${f ? .12 : .3})"/><text x="${PL - 8}" y="${y(max * f) + 4}" text-anchor="end" font-size="11" fill="rgba(255,255,255,.55)">${usd(max * f)}</text>`; });
    const step = Math.ceil(pts.length / 10);
    pts.forEach((p, i) => { if (i % step === 0 || i === pts.length - 1) svg += `<text x="${x(i)}" y="${H - 7}" text-anchor="middle" font-size="11" fill="rgba(255,255,255,.55)">${p.day.slice(5).replace('-', '/')}</text>`; });
    const poly = (top, bot, color, op) => `<polygon points="${top.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')} ${bot.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).reverse().join(' ')}" fill="${color}" fill-opacity="${op}"/>`;
    const h = fc.hist;
    svg += poly(h.map((p) => p.spotify), h.map(() => 0), '#3d91f4', .75) +
      poly(h.map((p) => p.spotify + p.youtube), h.map((p) => p.spotify), '#ff4e45', .75) +
      poly(h.map((p) => p.total), h.map((p) => p.spotify + p.youtube), '#a78bfa', .75);
    if (fc.future.length) {
      const off = hN - 1, f = [h[hN - 1], ...fc.future];
      const xf = (i) => x(off + i);
      svg += `<polygon points="${f.map((p, i) => `${xf(i).toFixed(1)},${y(p.hi ?? p.total).toFixed(1)}`).join(' ')} ${f.map((p, i) => `${xf(i).toFixed(1)},${y(p.lo ?? p.total).toFixed(1)}`).reverse().join(' ')}" fill="#facc15" fill-opacity=".12"/>`;
      svg += `<polyline points="${f.map((p, i) => `${xf(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(' ')}" fill="none" stroke="#facc15" stroke-width="2" stroke-dasharray="6 4"/>`;
      svg += `<line x1="${x(off)}" x2="${x(off)}" y1="${PT}" y2="${H - PB}" stroke="rgba(255,255,255,.35)" stroke-dasharray="2 3"/><text x="${x(off) + 4}" y="${PT + 10}" font-size="11" fill="rgba(255,255,255,.6)">forecast →</text>`;
    }
    // te same kwoty co tabela Payouts i kafelek Next DistroKid payout
    (state.model.payout ? state.model.payout.lines : []).forEach((l) => {
      const i = pts.findIndex((p) => p.day === l.expected);
      if (i < 0) return;
      svg += `<line x1="${x(i)}" x2="${x(i)}" y1="${PT}" y2="${H - PB}" stroke="#1ed760" stroke-width="1.5"/><text x="${x(i) - 4}" y="${PT + 24}" text-anchor="end" font-size="11" fill="#1ed760">DistroKid ≈ ${usd(l.total)} (Spotify ${l.month} + YouTube ${l.ytMonth})</text>`;
    });
    svg += `<line class="pb-cur" y1="${PT}" y2="${H - PB}" stroke="rgba(255,255,255,.45)" visibility="hidden"/><rect class="pb-hit" x="${PL}" y="${PT}" width="${W - PL - PR}" height="${H - PT - PB}" fill="transparent"/></svg>`;
    state.fcGeo = { pts, W, PL, PR, x, hN };
    const sumH = h.reduce((s, p) => s + p.total, 0), sumF = fc.future.reduce((s, p) => s + p.total, 0);
    return `<div class="pb-legend"><span style="color:#fff;font-weight:600">Daily earnings: last ${hN} days ${usd(sumH)} · next ${fc.future.length} days ≈ ${usd(sumF)}</span>
      <span><em style="background:#3d91f4"></em>Spotify</span><span><em style="background:#ff4e45"></em>YouTube (videos + YT Music avg)</span><span><em style="background:#a78bfa"></em>Other stores (avg)</span><span><em style="background:#facc15"></em>Forecast</span><span><em style="background:#1ed760"></em>Expected DistroKid posting</span></div>
      <div class="pb-chart pb-fc">${svg}<div class="pb-tip"></div></div>`;
  }

  function attachForecastTip(box) {
    if (!box || !state.fcGeo) return;
    const g = state.fcGeo, svgEl = box.querySelector('svg'), tip = box.querySelector('.pb-tip'), cur = box.querySelector('.pb-cur');
    box.querySelector('.pb-hit').addEventListener('mousemove', (ev) => {
      const r = svgEl.getBoundingClientRect();
      const vx = (ev.clientX - r.left) * g.W / r.width;
      const i = Math.max(0, Math.min(g.pts.length - 1, Math.round((vx - g.PL) / ((g.W - g.PL - g.PR) / Math.max(1, g.pts.length - 1)))));
      const p = g.pts[i];
      cur.setAttribute('x1', g.x(i)); cur.setAttribute('x2', g.x(i)); cur.setAttribute('visibility', 'visible');
      tip.innerHTML = `<strong>${p.day}</strong>${i >= g.hN ? ' · forecast' : ''}<br>Total: <b>${usd(p.total, 2)}</b>${p.lo != null ? ` (${usd(p.lo)}–${usd(p.hi)})` : ''}<br>Spotify: ${usd(p.spotify, 2)} (${num(Math.round(p.streams))} streams)<br>YouTube: ${usd(p.youtube, 2)} (videos ${usd(ytFilms(p.day), 2)}${p.day > state.model.ytLastDay ? ', 7-day average' : ''} + YT Music avg ${usd(state.model.ytMusicDaily, 2)})<br>Other stores: ${usd(state.model.otherDaily, 2)}`;
      tip.style.display = 'block';
      const left = g.x(i) / g.W * r.width;
      tip.style.left = placeTip(left, tip.offsetWidth, r.width) + 'px';
    });
    box.querySelector('.pb-hit').addEventListener('mouseleave', () => { tip.style.display = 'none'; cur.setAttribute('visibility', 'hidden'); });
  }

  // Dzienne streamy jednej piosenki (bez laczenia w Other songs).
  function songDaily(slug) {
    const out = {};
    state.streams.forEach((r) => { if (r.slug === slug) out[r.day] = r.streams; });
    return out;
  }

  // Zarobek piosenki: prawdziwe wplywy DistroKid (wszystkie sklepy) plus szacunek streamow S4A
  // z dni po ostatnim zaksiegowanym miesiacu Spotify. Bez danych DistroKid sam szacunek S4A.
  function earnedOf(r) {
    const est = earn(Number(r.streams_all || 0));
    if (!state.dk.total) return { total: est, paid: null, pending: est };
    const paid = state.dk.bySong[r.slug] || 0;
    const m = state.dk.lastSpotifyMonth;
    const after = m ? addDays(m + '-01', 32).slice(0, 7) + '-01' : '0000';
    const daily = songDaily(r.slug);
    const pendingSpotify = earn(Object.entries(daily).filter(([d]) => d >= after).reduce((s, [, v]) => s + v, 0));
    // YouTube z dni po ostatnim zaksiegowanym miesiacu: filmy tej piosenki i jej srednia YouTube Music
    const ym = state.model.ytLastMonth;
    const ytAfter = ym ? addDays(ym + '-01', 32).slice(0, 7) + '-01' : null;
    const lastDay = state.streams.length ? state.streams[state.streams.length - 1].day : null;
    const pendingYt = sumDays(ytAfter, lastDay, (d) => ytSongDay(r.slug, d));
    const pending = pendingSpotify + pendingYt;
    return { total: paid + pending, paid, pending };
  }

  // Dzien zwrotu: pierwszy dzien, w ktorym skumulowany zarobek >= skumulowany wydatek. Gdy reklamy
  // ruszyly przed poczatkiem dziennej historii (12 miesiecy), daty nie da sie policzyc.
  function paybackDay(r, daily, days) {
    if (!r.ads_from || (r.first_day && r.ads_from < r.first_day)) return null;
    const spendBy = {};
    state.spend.filter((x) => x.slug === r.slug).forEach((x) => { spendBy[x.day] = Number(x.spend_usd || 0); });
    let e = 0, s = 0;
    for (const d of days) {
      e += earn(daily[d] || 0);
      s += spendBy[d] || 0;
      if (s > 0 && e >= s) return d;
    }
    return null;
  }

  // Nazwy kolumn sa tez przy liczbach: na wezszym ekranie wiersz uklada sie w kilka linii zamiast przewijac sie w bok.
  const COLUMNS = ['Ads ran', 'Ad spend', 'Streams', 'DistroKid paid', 'Earned', 'Return', 'Paid back', '$/month now'];
  const HINTS = { Earned: 'DistroKid paid + Spotify streams not posted yet' };
  const cells = (values) => values.map((v, i) => `<td${HINTS[COLUMNS[i]] ? ` title="${HINTS[COLUMNS[i]]}"` : ''}><small>${COLUMNS[i]}</small>${v}</td>`).join('');

  function songRow(r, days) {
    const daily = songDaily(r.slug);
    const spend = Number(r.spend_usd || 0), ea = earnedOf(r), earned = ea.total;
    const recent = days.slice(-7).reduce((s, d) => s + (daily[d] || 0), 0) / 7;
    const ret = spend > 0 ? earned / spend : null;
    let status = '<span style="opacity:.5">no ads</span>';
    if (r.slug === 'other') status = '<span style="opacity:.5">no song</span>';
    else if (spend > 0 && earned >= spend) {
      const pb = paybackDay(r, daily, days);
      status = `<span class="pb-ok">✓ ${pb || 'yes'}</span>`;
    } else if (spend > 0) {
      const perDay = earn(recent);
      const daysLeft = perDay > 0 ? Math.ceil((spend - earned) / perDay) : Infinity;
      status = `<span class="pb-no">${daysLeft <= 365 ? 'in ~' + daysLeft + ' days' : 'not at this pace'}</span>`;
    }
    const pct = ret == null ? '—' : `${num(Math.round(ret * 100))}%<span class="pb-bar"><i style="width:${Math.min(100, ret * 100)}%"></i></span>`;
    const ads = r.ads_from ? `${esc(r.ads_from.slice(2, 7))}–${esc(r.ads_to.slice(2, 7))}` : (r.campaigns > 0 ? 'no data' : '—');
    return `<tr><td title="${r.released ? 'Released ' + esc(r.released) : ''}"><span style="color:${colorOf(r.slug)}">■</span> ${esc(r.title || r.slug)}</td>
      ${cells([ads, usd(spend), num(r.streams_all), ea.paid == null ? '—' : usd(ea.paid), usd(earned), pct, status, usd(earn(recent) * 30)])}</tr>`;
  }

  function tableHtml(ix) {
    const withAds = state.releases.filter((r) => Number(r.spend_usd) > 0 || r.campaigns > 0);
    const noAds = state.releases.filter((r) => !(Number(r.spend_usd) > 0 || r.campaigns > 0));
    const list = state.showAll ? [...withAds, ...noAds] : withAds;
    const more = noAds.length ? `<button type="button" class="pb-more" style="margin-top:10px;padding:6px 12px;border-radius:999px;border:1px solid rgba(255,255,255,.15);background:transparent;color:#fff;font:inherit;font-size:13px;cursor:pointer">${state.showAll ? 'Hide songs without ads' : `Show ${noAds.length} songs without ads`}</button>` : '';
    return `<table class="pb-table pb-songs"><thead><tr><th>Song</th>${COLUMNS.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${list.map((r) => songRow(r, ix.days)).join('')}</tbody></table>${more}`;
  }

  function render() {
    const el = document.getElementById('paybackBody');
    const ix = indexData();
    if (!ix.days.length) { el.innerHTML = '<p class="empty-state">No Spotify data yet.</p>'; return; }
    const ch = chartHtml(ix);
    const fcHtml = forecastHtml(ix);
    el.style.minHeight = '';   // zdejmuje rezerwacje miejsca z czasu ladowania
    el.innerHTML = `${kpisHtml(ix)}<div class="pb-card">${fcHtml}</div><div class="pb-card">${ch.html}</div><div class="pb-card">${tableHtml(ix)}</div>
      <p class="pb-foot">Earned = money DistroKid posted (all stores, from the uploaded results.csv) plus Spotify streams after the last posted Spotify month × $${state.model.rate.toFixed(2)} per 1,000${state.model.rateFrom ? ' (DistroKid Spotify ÷ S4A streams, ' + state.model.rateFrom.join(', ') + ')' : ' (default rate, no DistroKid file)'}. Daily earnings = Spotify streams × that rate + YouTube + other stores at ${usd(state.model.otherDaily)} a day. YouTube = views of each video on the channel × its Content ID rate (DistroKid Content ID ÷ channel views, ${(state.model.ytRateFrom || []).join(', ')}: ${Object.entries(state.model.ytRates).map(([s, r]) => `${esc(state.titles[s] || s)} $${(r * 1000).toFixed(2)}`).join(', ') || 'none'} per 1,000) + YouTube Music at ${usd(state.model.ytMusicDaily)} a day (DistroKid average, ${(state.model.ytFrom || []).join(', ')}; no live data exists for it). Back-tested on October 2026: off by 9%. Earned adds the same for each song after the last posted YouTube month. Forecast = average daily streams of the last 7 days (back-tested on 2026: off by 19% on average over 30 days, a 28-day trend was off by 29%). All versions of a song (Radio Edit, Original, Extended) count together. DistroKid pays about 57 days after the end of the month. Ad spend = all Meta campaigns on all ad accounts, PLN converted at the NBP rate; Meta keeps spend data for 37 months, so campaigns from 2022–2023 show no data. Payback date = first day cumulative earnings passed cumulative ad spend (only when the ads ran inside the 12-month daily history).</p>`;
    attachTip(el.querySelector('.pb-chart:not(.pb-fc)'), ix, ch.days, ch.geo, ch.slugs);
    attachForecastTip(el.querySelector('.pb-fc'));
    const more = el.querySelector('.pb-more');
    if (more) more.addEventListener('click', () => { state.showAll = !state.showAll; render(); });
  }

  let lastLoad = 0;

  async function load() {
    const el = document.getElementById('paybackBody');
    if (!el) return;
    const thisLoad = lastLoad += 1;   // starsze wczytanie nie moze nadpisac nowszego (Update data w trakcie pierwszego)
    try {
      const since = addDays(new Date().toISOString().slice(0, 10), -400);
      const [streams, spend, songs, dkSong, dkPost, ytCh, ytSong, dkWithdrawals, dkYt] = await Promise.all([
        rows(`v_streams_daily?select=day,slug,streams&day=gte.${since}&order=day.asc,slug.asc`),
        rows(`v_spend_daily?select=slug,day,spend_usd&order=day.asc,slug.asc`),
        rows(`v_song_payback?select=*&order=slug.asc`),
        rows(`v_dk_song_month?select=slug,sale_month,store_group,earnings&order=slug.asc,sale_month.asc,store_group.asc`).catch(() => []),
        rows(`v_dk_postings?select=inserted,earnings,spotify&order=inserted.asc`).catch(() => []),
        rows(`yt_channel_daily?select=day,views&order=day.asc`).catch(() => []),
        rows(`v_yt_song_daily?select=slug,day,views&order=slug.asc,day.asc`).catch(() => []),
        rows(`distrokid_withdrawals?select=withdrawn_on,amount_usd,bank_date&order=withdrawn_on.asc`).catch(() => []),
        rows(`v_dk_yt_month?select=slug,sale_month,kind,earnings&order=slug.asc,sale_month.asc,kind.asc`).catch(() => []),
      ]);
      if (thisLoad !== lastLoad) return;
      const songDaily = {};
      ytSong.forEach((r) => { (songDaily[r.slug] = songDaily[r.slug] || {})[r.day] = r.views; });
      state.yt = { byDay: Object.fromEntries(ytCh.map((r) => [r.day, r.views])), songDaily };
      state.dkYt = dkYt;
      const lastOf = (group) => window.MMEarnings.postedMonths(sumByMonth(dkSong.filter((r) => r.store_group === group))).pop() || null;
      const lastPosted = { Spotify: lastOf('Spotify'), YouTube: lastOf('YouTube') };
      const bySong = {};
      let total = 0;
      dkSong.forEach((r) => {
        const e = Number(r.earnings || 0);
        total += e;
        // miesiac zaksiegowany w czesci liczy sie z szacunku (earnedOf), nie z wplywow
        if (lastPosted[r.store_group] && r.sale_month > lastPosted[r.store_group]) return;
        bySong[r.slug] = (bySong[r.slug] || 0) + e;
      });
      state.dk = { bySong, total, lastSpotifyMonth: lastPosted.Spotify, postings: dkPost };
      state.streams = streams;
      state.spend = spend;
      state.model = buildModel(dkSong);
      state.model.payout = payoutModel(dkWithdrawals);
      window.MM_EARNINGS_MODEL = state.model;   // dla payouts.js i tax.js (spodziewane wyplaty)
      songs.forEach((r) => { state.titles[r.slug] = r.title; });
      // piosenki bez streamow i bez reklam, ale z wplywami DistroKid (utwory zdjete ze Spotify) tez w tabeli
      state.releases = songs.filter((r) => Number(r.spend_usd) > 0 || r.campaigns > 0 || Number(r.streams_all) > 0 || bySong[r.slug])
        .sort((a, b) => Number(b.spend_usd) - Number(a.spend_usd) || earnedOf(b).total - earnedOf(a).total);
      pickTop();
      render();
      document.dispatchEvent(new Event('mm-earnings-ready'));
    } catch (err) {
      if (thisLoad !== lastLoad) return;
      console.error('payback', err);
      el.innerHTML = '<p class="empty-state">Could not load earnings. Refresh the page.</p>';
      document.dispatchEvent(new Event('mm-earnings-failed'));   // Payouts i Tax tez musza to pokazac, bo Earnings moze byc ukryte
    }
  }

  // Podpiete od razu, a nie po pierwszym wczytaniu: inaczej dane pobrane w jego trakcie by przepadly.
  const TABS = ['earnings', 'payouts', 'tax'];
  document.addEventListener('mm-distrokid-imported', () => { if (TABS.some(MMTabs.wasLoaded)) load(); });
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('.pb-range button[data-r]').forEach((b) => b.addEventListener('click', () => {
      state.range = b.dataset.r;
      document.querySelectorAll('.pb-range button[data-r]').forEach((x) => x.classList.toggle('on', x === b));
      if (state.streams.length) render();
    }));
  });

  // Payouts i Tax biora z tego modelu spodziewane wyplaty, dlatego wczytuje go kazda z trzech zakladek
  MMTabs.register(['earnings', 'payouts', 'tax'], load);   // te same co TABS, test czyta liste stad
})();
