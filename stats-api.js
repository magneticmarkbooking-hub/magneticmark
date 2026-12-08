/* ===========================================================
   DANE DLA PANELI STATYSTYK (/allstats/ i /<wydanie>/stats/)
   ===========================================================
   Panele nie lacza sie juz z Supabase bezposrednio kluczem anon.
   Czytaja przez worker (/api/sb), ktory sprawdza haslo do paneli
   i sam dodaje klucz serwisowy. Klucz anon ma tylko prawo zapisu
   zdarzen ze stron wydan (SUPABASE_DANE.js zostaje dla landingow).

   Skrypty paneli dalej uzywaja SUPABASE_URL i SUPABASE_ANON_KEY,
   wiec wystarczy, ze strona panelu laduje ten plik zamiast
   SUPABASE_DANE.js. Wartosc klucza ponizej nic nie otwiera,
   worker ja ignoruje.
   =========================================================== */
const SUPABASE_URL = location.origin + "/api/sb";
const SUPABASE_ANON_KEY = "via-worker";

/* Pobiera wszystkie wiersze zapytania (np. "release_events?release_slug=eq.x&select=a,b").
   Supabase oddaje najwyzej 1000 wierszy naraz. Pierwsza strona zwraca tez liczbe
   wszystkich wierszy (Content-Range), a reszte stron pobieramy rownolegle, zamiast
   jedna po drugiej (Teckno Lady: 16 stron, wczesniej 6-8 s).
   Kolejnosc po id rosnaco: nowe zdarzenia dopisuja sie na koncu, wiec strony sie nie
   przesuwaja w trakcie pobierania. Wynik jest odwrocony (najnowsze pierwsze), jak wczesniej. */
const SB_PAGE_SIZE = 1000;
const SB_PARALLEL = 6;

async function sbFetchPage(query, from, withCount) {
  const headers = { 'apikey': SUPABASE_ANON_KEY, 'Range-Unit': 'items', 'Range': `${from}-${from + SB_PAGE_SIZE - 1}` };
  if (withCount) headers['Prefer'] = 'count=exact';
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${query}`, { headers });
  if (!res.ok) throw new Error('Supabase request failed: ' + res.status);
  const rows = await res.json();
  const total = Number(((res.headers.get('content-range') || '').split('/')[1]) || NaN);
  return { rows, total };
}

async function sbFetchAll(query) {
  const q = query + (query.includes('?') ? '&' : '?') + 'order=id.asc';
  const first = await sbFetchPage(q, 0, true);
  const pages = [first.rows];
  if (first.rows.length === SB_PAGE_SIZE) {
    const starts = [];
    if (Number.isFinite(first.total)) {
      for (let from = SB_PAGE_SIZE; from < first.total; from += SB_PAGE_SIZE) starts.push(from);
    }
    for (let i = 0; i < starts.length; i += SB_PARALLEL) {
      const batch = await Promise.all(starts.slice(i, i + SB_PARALLEL).map((from) => sbFetchPage(q, from, false)));
      batch.forEach((p) => pages.push(p.rows));
    }
    // brak liczby albo w miedzyczasie doszly wiersze: dociagamy po kolei do niepelnej strony
    let from = SB_PAGE_SIZE * pages.length;
    while (pages[pages.length - 1].length === SB_PAGE_SIZE && from <= 500000) {
      const p = await sbFetchPage(q, from, false);
      pages.push(p.rows);
      from += SB_PAGE_SIZE;
    }
  }
  return pages.flat().reverse();
}
