/* Przycisk "Reset stats": na stale usuwa zdarzenia tego wydania (release_events) przez worker
   (/api/stats-reset, tylko zalogowany panel). Maile i reczne statystyki zostaja. Marek 2026-12-04. */
(function () {
  async function resetStats() {
    const slug = RELEASE_SLUG;
    if (!window.confirm('Delete ALL stats of this release permanently? Views, clicks and listens will be gone. This cannot be undone.')) return;
    const typed = window.prompt(`Type the release name to confirm: ${slug}`);
    if (typed !== slug) { window.alert('Name did not match. Nothing was deleted.'); return; }
    const btn = document.getElementById('resetStatsBtn');
    btn.disabled = true; btn.textContent = 'Deleting…';
    try {
      const res = await fetch('/api/stats-reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug, confirm: typed }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || res.status);
      window.alert(`Deleted ${data.deleted} events. Stats start from zero now.`);
      location.reload();
    } catch (err) {
      window.alert('Could not reset stats: ' + err.message);
      btn.disabled = false; btn.textContent = 'Reset stats';
    }
  }
  document.addEventListener('DOMContentLoaded', () => {
    const btn = document.getElementById('resetStatsBtn');
    if (btn) btn.addEventListener('click', resetStats);
  });
})();
