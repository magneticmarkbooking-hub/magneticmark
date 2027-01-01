/* ===========================================================
   MAGNETICMARK – All Stats hub (all-stats.js)
   ===========================================================
   Wczytuje releases.json i renderuje karty wydań. Każda karta linkuje do /[slug]/stats/ (panel statystyk wydania)
   i pokazuje skuteczność z wykresem (effectiveness.js, od 2027-01-01 w miejsce MagneticScore).
   Niżej: zapisy mailowe i aktywność na stronie (zakładka Website).
   =========================================================== */

// Supabase oddaje najwyzej 1000 wierszy na zapytanie. Strony pobiera rownolegle
// sbFetchAll z /stats-api.js.
async function fetchAllRows(baseUrl) {
  const query = baseUrl.replace(`${SUPABASE_URL}/rest/v1/`, '').replace(/&order=[^&]*/, '');
  return sbFetchAll(query);
}

async function loadReleases() {
  const grid = document.getElementById('releaseGrid');

  let releases;
  try {
    const res = await fetch('releases.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('releases.json fetch failed: ' + res.status);
    releases = await res.json();
  } catch (err) {
    console.error(err);
    grid.innerHTML = '<p class="empty-state">Could not load releases list.</p>';
    return;
  }

  if (!Array.isArray(releases) || releases.length === 0) {
    grid.innerHTML = '<p class="empty-state">No releases yet.</p>';
    return;
  }

  releases.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  grid.innerHTML = `<h2 class="release-heading">Releases</h2>${releases.map((r) => renderCard(r)).join('')}<p class="release-note">${MMEffect.note()}</p>`;
  shownReleases = releases;
  await fillEffectiveness(releases);
}

let shownReleases = [];

// Karty sa widoczne od razu, skutecznosc dochodzi chwile pozniej.
function fillEffectiveness(releases) {
  return MMEffect.fill(releases.map((r) => ({
    slug: r.slug, release_date: r.release_date, el: document.querySelector(`.release-card-wrap[data-slug="${r.slug}"] [data-role="effect"]`),
  })));
}

function renderCard(r) {
  const slug = r.slug;
  const title = r.title || slug;
  const cover = r.cover || '';
  const platform = r.platform || '';
  const dateLabel = formatMonth(r.date);
  return `
    <div class="release-card-wrap" data-slug="${slug}">
      <a class="release-card" href="../${slug}/stats/">
        ${cover ? `<img class="release-card-cover" src="${cover}" alt="${title}" loading="lazy">` : ''}
        <div class="release-card-body">
          <div class="release-card-title">${title}</div>
          <div class="release-card-meta">
            <span>${[platform, dateLabel].filter(Boolean).join(' · ')}</span>
            <span class="release-card-arrow">View stats →</span>
          </div>
        </div>
      </a>
      ${MMEffect.box()}
    </div>
  `;
}

function formatMonth(yyyyMm) {
  if (!yyyyMm) return '';
  const [year, month] = yyyyMm.split('-');
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const idx = parseInt(month, 10) - 1;
  return months[idx] ? `${months[idx]} ${year}` : yyyyMm;
}

function isSupabaseConfigured() {
  return typeof SUPABASE_URL !== 'undefined' && SUPABASE_URL.indexOf('PLACEHOLDER') !== 0;
}

MMTabs.register(['releaseGrid'], loadReleases);
document.addEventListener('mm-distrokid-imported', () => { if (shownReleases.length) fillEffectiveness(shownReleases); });   // po Update data
MMTabs.register(['website'], loadEmailSignups);


/* ===========================================================
   EMAIL SIGNUPS - lista zapisanych adresów (tabela email_signups)
   z możliwością eksportu do CSV. Maile wpisane przez popup na
   stronie głównej (script.js -> submitEmailPopup()).
   =========================================================== */

let emailSignupsCache = [];

async function loadEmailSignups() {
  const countEl = document.getElementById('emailCount');
  const listEl = document.getElementById('emailList');
  const exportBtn = document.getElementById('exportCsvBtn');

  if (!isSupabaseConfigured()) {
    countEl.textContent = 'Supabase not configured yet.';
    return;
  }

  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/email_signups?select=email,created_at&order=created_at.desc`,
      { headers: { 'apikey': SUPABASE_ANON_KEY } }
    );
    if (!res.ok) throw new Error('email_signups fetch failed: ' + res.status);
    emailSignupsCache = await res.json();
  } catch (err) {
    console.error(err);
    countEl.textContent = 'Could not load email signups right now.';
    return;
  }

  countEl.textContent = `${emailSignupsCache.length} signup${emailSignupsCache.length === 1 ? '' : 's'}`;

  if (emailSignupsCache.length === 0) {
    listEl.innerHTML = '<p class="empty-state" style="padding:16px;">No signups yet.</p>';
    exportBtn.disabled = true;
    return;
  }

  listEl.innerHTML = emailSignupsCache.map((row) => `
    <div class="email-list-row">
      <span class="email-list-address">${escapeHtml(row.email)}</span>
      <span class="email-list-date">${formatDate(row.created_at)}</span>
    </div>
  `).join('');

  exportBtn.disabled = false;
  exportBtn.onclick = exportEmailsToCsv;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function formatDate(isoString) {
  if (!isoString) return '';
  const d = new Date(isoString);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function exportEmailsToCsv() {
  if (emailSignupsCache.length === 0) return;

  const header = 'email,created_at';
  const rows = emailSignupsCache.map((row) => {
    // Cudzysłów wokół email na wszelki wypadek (gdyby zawierał przecinek
    // - w praktyce e-maile nie zawierają przecinków, ale to bezpieczne).
    const email = `"${(row.email || '').replace(/"/g, '""')}"`;
    return `${email},${row.created_at || ''}`;
  });
  const csvContent = [header, ...rows].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `magneticmark-email-signups-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}


/* ===========================================================
   SITE EVENTS – aktywność na stronie głównej
   Tabela: site_events (id, created_at, event_type, content_name)
   =========================================================== */

let siteEventsDays = 7; // aktywny filtr

const SE_LABELS = {
  'Booking Button':      '🎯 Klik Booking (hero)',
  'Listen Button':       '🎵 Klik Słuchaj (hero)',
  'Nav Contact':         '📌 Klik Kontakt (nav)',
  'Press Pack Download': '📦 Pobranie Press Pack',
  'Email Click':         '✉️ Klik Email (mailto)',
  'Email Copy':          '📋 Kopiowanie emaila',
};

function seLabel(content_name) {
  if (SE_LABELS[content_name]) return SE_LABELS[content_name];
  // Wydania i platformy streamingowe
  if (content_name && content_name.length > 0) return '▶️ ' + content_name;
  return content_name || '—';
}

async function loadSiteEvents(days) {
  siteEventsDays = days;
  const totalEl  = document.getElementById('seTotalCount');
  const listEl   = document.getElementById('seRankList');
  if (!totalEl || !listEl) return;

  totalEl.textContent = 'Ładowanie…';
  listEl.innerHTML = '';

  if (!isSupabaseConfigured()) {
    totalEl.textContent = 'Supabase not configured.';
    return;
  }

  try {
    let url = SUPABASE_URL + '/rest/v1/site_events?select=event_type,content_name,created_at&order=created_at.desc';
    if (days > 0) {
      const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
      url += '&created_at=gte.' + encodeURIComponent(since);
    }

    const events = await fetchAllRows(url);

    totalEl.textContent = events.length === 0
      ? 'Brak danych dla wybranego okresu.'
      : events.length + ' zdarzeń';

    if (events.length === 0) return;

    // Agregat — zlicz per content_name
    const counts = {};
    events.forEach(e => {
      const key = e.content_name || '—';
      counts[key] = (counts[key] || 0) + 1;
    });

    // Sortuj malejąco
    const sorted = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    const max = sorted[0][1];

    listEl.innerHTML = sorted.map(([name, count]) => {
      const pct = Math.round((count / max) * 100);
      return `
        <div class="se-rank-row">
          <span class="se-rank-label">${seLabel(name)}</span>
          <div class="se-rank-bar-wrap">
            <div class="se-rank-bar" style="width:${pct}%"></div>
          </div>
          <span class="se-rank-count">${count}</span>
        </div>`;
    }).join('');

  } catch (err) {
    console.error(err);
    totalEl.textContent = 'Błąd ładowania danych.';
  }
}

// Inicjalizacja filtrów
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.se-filter-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.se-filter-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      loadSiteEvents(parseInt(btn.dataset.days, 10));
    });
  });
});
MMTabs.register(['website'], () => loadSiteEvents(7));
