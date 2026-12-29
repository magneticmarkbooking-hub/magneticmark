/* Karty na gorze panelu (Marek 2026-12-29): wydatek, koszt odsluchu i streamy ze Spotify, wszystko od startu.
   Wydatek i koszt z tych samych liczb co tabela reklam (window.MM_AG), streamy z s4a_daily od dnia 1.
   Spotify for Artists oddaje dzien po dwoch dniach, dlatego przed pierwszymi danymi karta mowi, kiedy beda. */
(function (root) {
  const DAY_MS = 24 * 3600 * 1000;
  const S4A_DELAY_DAYS = 2;
  const S4A_HOUR = '7:20';

  const usd = (n) => '$' + Number(n).toFixed(2);
  const addDays = (day, n) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  /* rows: [{day, streams}] ze Spotify, day1: premiera albo null, today: dzis */
  function streamsCard({ rows, day1, today }) {
    if (!day1 || today < day1) return { value: '—', hint: 'after the release' };
    const since = rows.filter((r) => r.day >= day1);
    if (since.length) {
      const last = since.reduce((max, r) => (r.day > max ? r.day : max), since[0].day);
      return { value: since.reduce((s, r) => s + Number(r.streams || 0), 0).toLocaleString('en-US'), hint: `until ${dayLabel(last)}` };
    }
    const first = addDays(day1, S4A_DELAY_DAYS);
    return { value: '—', hint: today <= first ? `first data on ${dayLabel(first)}, about ${S4A_HOUR}` : 'no data from Spotify yet' };
  }

  /* totals: {spend, today, clicks, listens} z reklam od startu albo null bez kampanii */
  function costCards(totals) {
    if (!totals) return { spend: { value: '—', hint: 'no campaign yet' }, cost: { value: '—', hint: '' } };
    return {
      spend: { value: usd(totals.spend), hint: `${usd(totals.today)} today` },
      cost: { value: totals.listens && totals.spend ? usd(totals.spend / totals.listens) : '—', hint: totals.clicks && totals.spend ? `click ${usd(totals.spend / totals.clicks)}` : '' },
    };
  }

  root.MM_CARDS = { streamsCard, costCards };
  if (typeof document === 'undefined') return;

  const put = (id, card) => {
    const value = document.getElementById(id), hint = document.getElementById(id + 'Hint');
    if (value) value.textContent = card.value;
    if (hint) hint.textContent = card.hint;
  };
  let streamRows = null;

  function draw() {
    const ag = root.MM_AG;
    if (!ag) return;
    const { spend, cost } = costCards(ag.totals());
    put('spendValue', spend);
    put('costValue', cost);
    if (streamRows) put('streamsValue', streamsCard({ rows: streamRows, day1: ag.firstDay(), today: ag.today() }));
  }

  async function loadStreams() {
    const tracks = await root.MM_AG.api(`s4a_tracks?release_slug=eq.${encodeURIComponent(RELEASE_SLUG)}&select=track_id`) || [];
    const days = await Promise.all(tracks.map((t) => root.MM_AG.api(`s4a_daily?track_id=eq.${encodeURIComponent(t.track_id)}&select=day,streams&order=day.desc&limit=400`)));
    streamRows = days.flat().filter(Boolean);
    draw();
  }

  document.addEventListener('mm-ag-render', draw);
  document.addEventListener('DOMContentLoaded', () => {
    if (root.MM_AG) loadStreams().catch(() => put('streamsValue', { value: '—', hint: 'could not load' }));
  });
})(typeof window !== 'undefined' ? window : globalThis);
