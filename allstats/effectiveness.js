/* Skutecznosc wydania na kartach w zakladce Releases (Marek 2027-01-01: zamiast MagneticScore z recznym wpisywaniem,
   "skutecznosc, cos w tym stylu, z wykresem liniowym").
   100% = tempo trzech najwiekszych wydan w tym samym dniu od premiery. Streamy i zapisy licza sie po polowie, od dnia 1
   lacznie, przez 28 dni kampanii. Wszystko z bazy (s4a_daily), nic sie nie wpisuje. Stare liczby wpisane recznie zostaja
   w tabeli release_manual_stats, ale nikt ich juz nie czyta. */
(function (root) {
  const HITS = ['raveforme', 'tecknolady', 'isabella'];
  const HITS_TEXT = 'Rave For Me, Teckno Lady and Isabella';
  const DAYS = 28;
  const DAY_MS = 24 * 3600 * 1000;
  const ON_PACE = 90, BEHIND = 50;
  const METRICS = ['streams', 'saves'];

  // ---------- obliczenia (testy: tests/effectiveness.test.mjs) ----------
  const sum = (list) => list.reduce((s, v) => s + v, 0);
  const cumulative = (list) => list.reduce((out, v) => [...out, (out[out.length - 1] || 0) + v], []);
  const addDays = (day, n) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

  /* Wiersze s4a_daily wszystkich utworow wydania (np. Fish Bang i Sister Edit) -> jedna liczba na dzien od premiery. */
  function daily(rows, released) {
    const at = (r) => Math.round((Date.parse(r.day) - Date.parse(released)) / DAY_MS);
    const days = rows.length ? Math.max(...rows.map(at)) + 1 : 0;
    const of = (metric) => Array.from({ length: days }, (_, i) => sum(rows.filter((r) => at(r) === i).map((r) => Number(r[metric] || 0))));
    return { streams: of('streams'), saves: of('saves') };
  }

  /* [procent w dniu 1, w dniu 2, ...] */
  function pace(release, hits) {
    const own = Object.fromEntries(METRICS.map((m) => [m, cumulative(release[m])]));
    const best = hits.map((h) => Object.fromEntries(METRICS.map((m) => [m, cumulative(h[m])])));
    const out = [];
    for (let i = 0; i < Math.min(DAYS, own.streams.length); i += 1) {
      const there = best.filter((h) => h.streams.length > i);
      const parts = METRICS.map((m) => [own[m][i], sum(there.map((h) => h[m][i])) / there.length]).filter(([, hit]) => hit > 0);
      if (!parts.length) break;
      out.push(Math.round(sum(parts.map(([mine, hit]) => mine / hit)) / parts.length * 100));
    }
    return out;
  }

  // Meta podaje wydatek od razu, a Spotify streamy po dwoch dniach: liczy sie tylko wydatek z dni, ktore maja juz streamy.
  const spendFor = (rows, released, days) => sum(rows.filter((r) => r.day < addDays(released, days)).map((r) => Number(r.spend_usd || 0)));

  const verdict = (score) => (score >= ON_PACE ? 'on the pace of your hits' : score >= BEHIND ? 'behind your hits' : 'far behind your hits');

  // Kazde zapytanie bez nawiasow: serwer (isSimpleQuery w worker.js) innych nie przyjmuje.
  const until = (song) => addDays(song.released, DAYS - 1);
  const songsPath = () => 'v_song_payback?select=slug,released&order=slug.asc';
  const tracksPath = () => 's4a_tracks?select=track_id,song&order=track_id.asc';
  const dailyPath = (trackId, song) => `s4a_daily?select=day,streams,saves&track_id=eq.${encodeURIComponent(trackId)}&day=gte.${song.released}&day=lte.${until(song)}&order=day.asc`;
  const spendPath = (song) => `v_spend_daily?select=day,spend_usd&slug=eq.${encodeURIComponent(song.slug)}&day=gte.${song.released}&day=lte.${until(song)}&order=day.asc`;

  root.MMEffect = { daily, pace, spendFor, verdict, songsPath, tracksPath, dailyPath, spendPath, note, box, fill };

  // ---------- wyglad ----------
  const num = (n) => Math.round(n).toLocaleString('en-US');
  const usd = (n) => `$${num(n)}`;
  const W = 280, H = 118, PL = 2, PR = 2, PT = 8, PB = 18;

  function note() {
    return `Effectiveness compares streams and saves since the release day with the average of ${HITS_TEXT} on the same day. 100% is the same pace. It counts by itself, 28 days from the release. Ad money is Meta only, TikTok ads are not counted.`;
  }

  // Miejsce na karcie od razu ma docelowa wysokosc, zeby karty nie skakaly po wczytaniu.
  function box() {
    return '<div class="ef-box" data-role="effect"><div class="ef-wait" aria-hidden="true"></div></div>';
  }

  function chart(line, top) {
    const x = (i) => PL + i * (W - PL - PR) / (DAYS - 1);
    const y = (v) => PT + (H - PT - PB) * (1 - v / top);
    const last = line.length - 1;
    const labelGap = line[last] >= ON_PACE ? 14 : -5;   // podpis po przeciwnej stronie niz koniec linii
    const points = line.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    return `<div class="ef-chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Effectiveness from day 1 to day ${line.length}, now ${line[last]}%">
      <line class="ef-hits" x1="${PL}" x2="${W - PR}" y1="${y(100)}" y2="${y(100)}"/><text class="ef-axis" x="${W - PR}" y="${y(100) + labelGap}" text-anchor="end">hits 100%</text>
      <line class="ef-base" x1="${PL}" x2="${W - PR}" y1="${H - PB}" y2="${H - PB}"/>
      ${last ? `<polyline class="ef-line draw" points="${points}"/>` : ''}<circle class="ef-dot" cx="${x(last).toFixed(1)}" cy="${y(line[last]).toFixed(1)}" r="4"/>
      <text class="ef-axis" x="${PL}" y="${H - 4}">day 1</text><text class="ef-axis" x="${W - PR}" y="${H - 4}" text-anchor="end">day ${DAYS}</text>
      <line class="ef-cur" y1="${PT}" y2="${H - PB}" visibility="hidden"/><rect class="ef-hit" x="0" y="0" width="${W}" height="${H}" fill="transparent"/></svg><div class="ef-tip"></div></div>`;
  }

  function attachTip(el, line) {
    const svg = el.querySelector('svg'), tip = el.querySelector('.ef-tip'), cur = el.querySelector('.ef-cur'), hit = el.querySelector('.ef-hit');
    const show = (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(line.length - 1, Math.round(((ev.clientX - r.left) * W / r.width - PL) / ((W - PL - PR) / (DAYS - 1)))));
      const at = PL + i * (W - PL - PR) / (DAYS - 1);
      cur.setAttribute('x1', at); cur.setAttribute('x2', at); cur.setAttribute('visibility', 'visible');
      tip.innerHTML = `<b>${line[i]}%</b> day ${i + 1}`;
      tip.style.display = 'block';
      const left = at / W * r.width;
      tip.style.left = `${Math.max(0, left > r.width / 2 ? left - tip.offsetWidth - 8 : left + 8)}px`;
    };
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', (ev) => { if (ev.pointerType === 'touch') return; tip.style.display = 'none'; cur.setAttribute('visibility', 'hidden'); });
  }

  const message = (text) => `<div class="ef-head"><span>Effectiveness</span></div><p class="ef-none">${text}</p>`;

  async function read(path) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function readRelease(song, tracks) {
    const [rows, spend] = await Promise.all([
      Promise.all(tracks.filter((t) => t.song === song.slug).map((t) => read(dailyPath(t.track_id, song)))),
      read(spendPath(song)),
    ]);
    const days = daily(rows.flat(), song.released);
    return { slug: song.slug, ...days, spend: spendFor(spend, song.released, days.streams.length) };
  }

  /* cards: [{slug, release_date, el}], el to miejsce z box(). */
  let lastFill = 0;
  async function fill(cards) {
    const thisFill = lastFill += 1;   // starsze wczytanie nie moze nadpisac nowszego (Update data w trakcie)
    try {
      const today = new Date().toISOString().slice(0, 10);
      const [songs, tracks] = await Promise.all([read(songsPath()), read(tracksPath())]);
      const released = Object.fromEntries(songs.filter((s) => s.released).map((s) => [s.slug, s.released]));
      const out = cards.filter((c) => released[c.slug] && released[c.slug] <= today).map((c) => c.slug);
      const slugs = [...new Set([...out, ...HITS])].filter((s) => released[s]);
      const data = Object.fromEntries((await Promise.all(slugs.map((slug) => readRelease({ slug, released: released[slug] }, tracks)))).map((d) => [d.slug, d]));
      if (thisFill !== lastFill) return;
      const hits = HITS.map((s) => data[s]).filter((d) => d && d.streams.length);
      const lines = Object.fromEntries(out.map((s) => [s, pace(data[s], hits)]));
      const top = Math.max(120, ...Object.values(lines).flat()) * 1.06;      // wspolna skala, zeby karty dalo sie porownac
      cards.forEach((c) => {
        const line = lines[c.slug], starts = released[c.slug] || c.release_date;
        if (!line || !line.length) {
          c.el.innerHTML = message(starts > today ? `Starts on the release day, ${starts}.` : data[c.slug] && starts >= addDays(today, -3) ? 'Spotify shows the first day after two days.' : 'No Spotify data for this song.');
          return;
        }
        const d = data[c.slug], score = line[line.length - 1], streams = sum(d.streams);
        const perDollar = d.spend > 0 ? num(streams / d.spend) : '—';
        c.el.innerHTML = `<div class="ef-head"><span>Effectiveness</span><b>${score}%</b></div>
          <p class="ef-verdict">${verdict(score)}, ${line.length < DAYS ? `day ${line.length} of ${DAYS}` : `after ${DAYS} days`}</p>${chart(line, top)}
          <dl class="ef-facts"><div><dt>Streams</dt><dd>${num(streams)}</dd></div><div><dt>Saves</dt><dd>${num(sum(d.saves))}</dd></div><div><dt>Meta ads</dt><dd>${usd(d.spend)}</dd></div><div><dt>Streams per $1</dt><dd>${perDollar}</dd></div></dl>`;
        attachTip(c.el, line);
      });
    } catch (err) {
      console.error('effectiveness', err);
      if (thisFill !== lastFill) return;
      // nieudane odswiezenie nie kasuje wykresow, ktore juz sa
      cards.filter((c) => !c.el.querySelector('.ef-chart')).forEach((c) => { c.el.innerHTML = message('Could not load this right now. Refresh the page.'); });
    }
  }
})(typeof window === 'undefined' ? globalThis : window);
