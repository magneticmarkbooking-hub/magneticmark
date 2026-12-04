/* Panel "Spotify (S4A)": dzienne streamy, sluchacze, zapisy i dodania do playlist z Spotify for Artists
   (funkcja Supabase s4a-sync, dwa razy dziennie). Koszt za stream = wydatek kampanii z tabeli reklam
   (ad_guard_adsets, od startu) podzielony przez streamy od dnia startu. Marek 2026-12-04.
   Wymaga stats-api.js i RELEASE_SLUG. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (n) => Number(n || 0).toLocaleString('en-GB');
  const usd = (n) => '$' + Number(n || 0).toFixed(n < 0.1 ? 3 : 2);

  // Wlasne style, zeby panel dzialal tez na starszych stronach statystyk (bez ag-* w stats.css).
  const css = `.s4a-summary{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 10px}
.s4a-chip{font-size:12px;padding:5px 10px;border-radius:999px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.7)}
.s4a-chip b{color:#fff;margin-left:4px}
.s4a-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
.s4a-table th,.s4a-table td{padding:6px 10px;text-align:right;border-bottom:1px solid rgba(255,255,255,.07);white-space:nowrap}
.s4a-table th:first-child,.s4a-table td:first-child{text-align:left}
.s4a-table th{font-weight:600;color:rgba(255,255,255,.6)}
.s4a-key{color:#1ed760;font-weight:700}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  async function api(path) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  async function load() {
    const panel = document.getElementById('s4aPanel');
    const el = document.getElementById('s4aTable');
    if (!panel || !el) return;
    try {
      const slug = encodeURIComponent(RELEASE_SLUG);
      const [tracks, ads, camps, logs] = await Promise.all([
        api(`s4a_tracks?release_slug=eq.${slug}&select=track_id,title`),
        api(`ad_guard_adsets?release_slug=eq.${slug}&select=spend_total`),
        api(`ad_guard_campaigns?release_slug=eq.${slug}&select=day1`),
        api('s4a_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
      ]);
      panel.hidden = false;
      const last = (logs || [])[0];
      const status = last ? `Last sync ${new Date(last.created_at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}${last.ok ? '' : ' · ERROR: ' + esc(last.message)}` : 'Not synced yet';
      if (!tracks || !tracks.length) {
        el.innerHTML = `<p class="empty-state">The track is not linked yet. It is added after the release, when its Spotify ID is known.</p><p class="panel-foot">${status}</p>`;
        return;
      }
      // Po jednym zapytaniu na utwor: worker /api/sb odrzuca nawiasy, wiec bez track_id=in.(...)
      const perTrack = await Promise.all(tracks.map((t) =>
        api(`s4a_daily?track_id=eq.${encodeURIComponent(t.track_id)}&select=day,streams,listeners,saves,playlist_adds&order=day.desc&limit=400`)));
      const days = perTrack.flat();
      const byDay = {};
      (days || []).forEach((d) => {
        const r = byDay[d.day] || (byDay[d.day] = { day: d.day, streams: 0, listeners: 0, saves: 0, playlist_adds: 0 });
        ['streams', 'listeners', 'saves', 'playlist_adds'].forEach((k) => { r[k] += Number(d[k] || 0); });
      });
      const rows = Object.values(byDay).sort((a, b) => (a.day < b.day ? 1 : -1));
      const start = camps && camps[0] ? camps[0].day1 : null;
      const sinceStart = rows.filter((r) => !start || r.day >= start);
      const sum = (k, list) => list.reduce((s, r) => s + r[k], 0);
      const spend = (ads || []).reduce((s, a) => s + Number(a.spend_total || 0), 0);
      const streamsSince = sum('streams', sinceStart);
      const chip = (label, value) => `<span class="s4a-chip">${label} <b>${value}</b></span>`;
      el.innerHTML = `<div class="s4a-summary">
          ${chip('Streams 28 days', num(sum('streams', rows)))}
          ${chip('Saves 28 days', num(sum('saves', rows)))}
          ${chip('Playlist adds 28 days', num(sum('playlist_adds', rows)))}
          ${start ? chip('Streams since ' + esc(start), num(streamsSince)) : ''}
          ${spend > 0 && streamsSince > 0 ? chip('Ad cost per stream', usd(spend / streamsSince)) : ''}
        </div>
        <table class="s4a-table"><thead><tr><th>Day</th><th class="s4a-key">Streams</th><th>Listeners</th><th>Streams / listener</th><th>Saves</th><th>Playlist adds</th></tr></thead><tbody>
        ${rows.slice(0, 28).map((r) => `<tr><td>${esc(r.day)}</td><td class="s4a-key">${num(r.streams)}</td><td>${num(r.listeners)}</td>
          <td>${r.listeners ? (r.streams / r.listeners).toFixed(2) : '—'}</td><td>${num(r.saves)}</td><td>${num(r.playlist_adds)}</td></tr>`).join('')}
        </tbody></table>
        <p class="panel-foot">${status}. Data from Spotify for Artists, updated twice a day; Spotify shows the previous day with about one day of delay. Listeners per day are unique per day, so they do not add up over days.</p>`;
    } catch (err) {
      panel.hidden = false;
      el.innerHTML = '<p class="empty-state">Could not load Spotify data. Refresh the page.</p>';
    }
  }

  document.addEventListener('DOMContentLoaded', load);
})();
