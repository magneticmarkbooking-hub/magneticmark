/* Przycisk "Update data" w allstats (Marek 2026-12-05): pobiera swieze dane ze wszystkich zrodel
   i pokazuje postep. Kroki ida po kolei przez /api/refresh (worker, sesja paneli):
   Meta (wydatki), Spotify for Artists (wydania), katalog S4A (porcje po 8 utworow), DistroKid
   (zlecenie raportu, potem czekanie na gotowy plik i import). Po zakonczeniu panel sie przeladowuje.
   Pod przyciskiem: kiedy ostatnio odswiezylo sie kazde zrodlo (takze automatycznie z crona). */
(function () {
  const CATALOG_BATCH = 8;         // utworow katalogu na jedna porcje (s4a-sync, CATALOG_BATCH)
  const CATALOG_FRESH_H = 6;       // utwory odswiezone w tylu godzinach pomijamy (S4A ma dane raz na dzien)
  const DK_FRESH_H = 24;           // raport DistroKid zamawiamy tylko, gdy ostatni import jest starszy
  const DK_POLL_TRIES = 10;        // ile razy sprawdzac, czy raport DistroKid jest gotowy
  const DK_POLL_MS = 15000;

  const css = `.rf-wrap{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 16px;margin:-14px 0 18px}
.rf-details{flex:1 1 260px;min-width:0}
.rf-details summary{padding:10px 0;color:#b9b3d6;font-size:14px;cursor:pointer}
.rf-details summary:hover{color:#fff}
.rf-details[open]{flex-basis:100%}
.rf-details.has-error summary{color:#ff9d8a}
.rf-btn{align-self:flex-start;padding:9px 18px;border-radius:999px;border:1px solid rgba(255,255,255,.25);background:linear-gradient(135deg,#6600ff,#0055ff);color:#fff;font:inherit;font-weight:600;cursor:pointer}
.rf-btn:disabled{opacity:.55;cursor:default}
.rf-steps{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px}
.rf-step{background:rgba(255,255,255,.04);border:1px solid rgba(123,47,255,.25);border-radius:10px;padding:9px 12px;font-size:13px}
.rf-step b{display:block;color:#fff;margin-bottom:3px}
.rf-step span{color:var(--gray)}
.rf-bar{height:5px;border-radius:3px;background:rgba(255,255,255,.08);margin-top:6px;overflow:hidden}
.rf-bar i{display:block;height:100%;width:0;background:#1ed760;transition:width .4s}
.rf-step.err .rf-bar i{background:#f87171}.rf-step.err span{color:#f87171}
.rf-step.run .rf-bar i{background:#facc15}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);

  const STEPS = [
    { id: 'meta', label: 'Meta ad spend' },
    { id: 's4a', label: 'Spotify for Artists' },
    { id: 'catalog', label: 'Catalog streams' },
    { id: 'youtube', label: 'YouTube views' },
    { id: 'dk', label: 'DistroKid' },
  ];
  const ago = (iso) => {
    if (!iso) return 'never';
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    return m < 60 ? `${m} min ago` : m < 48 * 60 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
  };

  async function api(path) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_ANON_KEY } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function step(id) {
    const res = await fetch('/api/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ step: id }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'HTTP ' + res.status);
    return body;
  }

  function setStep(id, text, pct, cls) {
    const el = document.querySelector(`.rf-step[data-id="${id}"]`);
    if (!el) return;
    el.className = 'rf-step ' + (cls || '');
    el.querySelector('span').textContent = text;
    el.querySelector('.rf-bar i').style.width = Math.round(pct) + '%';
    summarize();
  }

  // Jedno zdanie zamiast pieciu kafelkow: co trwa, co sie nie udalo, a gdy wszystko gra, tylko tyle.
  let lastNews = '';
  function summarize() {
    const box = document.querySelector('.rf-details');
    const names = (cls) => [...box.querySelectorAll(`.rf-step.${cls} b`)].map((b) => b.textContent);
    const running = names('run'), failed = names('err');
    const waiting = [...box.querySelectorAll('.rf-step span')].some((s) => /^(never|…)/.test(s.textContent));
    box.classList.toggle('has-error', failed.length > 0);
    box.querySelector('summary').textContent = running.length ? `Updating: ${running.join(', ')}…`
      : failed.length ? `Problem with: ${failed.join(', ')}` : waiting ? 'See when the sources were updated' : 'All sources work, see when they were updated';
    // otwiera sie raz na nowa sytuacje: kto zamknie szczegoly w trakcie pobierania, ma je zamkniete
    const news = `${running.length > 0}|${failed.join()}`;
    if (news !== lastNews && (running.length || failed.length)) box.open = true;
    lastNews = news;
  }

  // Kiedy ostatnio odswiezylo sie kazde zrodlo (tez z automatu).
  async function showLast() {
    const [meta, s4a, dkLog, dkImp, yt] = await Promise.all([
      api('meta_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
      api('s4a_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
      api('distrokid_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
      api('distrokid_imports?select=created_at,last_inserted,source&order=id.desc&limit=1'),
      api('yt_sync_log?select=ok,message,created_at&order=id.desc&limit=1'),
    ]);
    setStep('youtube', yt[0] ? `${yt[0].ok ? 'updated' : 'error'} ${ago(yt[0].created_at)}` : 'never', 100, yt[0] && !yt[0].ok ? 'err' : '');
    // dziennik Mety: kazdy przebieg (cron co godzine i przycisk), takze gdy nic nie wydano
    setStep('meta', meta[0] ? `${meta[0].ok ? 'checked' : 'error'} ${ago(meta[0].created_at)} · ${meta[0].message}` : 'never', 100, meta[0] && !meta[0].ok ? 'err' : '');
    setStep('s4a', s4a[0] ? `${s4a[0].ok ? 'updated' : 'error'} ${ago(s4a[0].created_at)}` : 'never', 100, s4a[0] && !s4a[0].ok ? 'err' : '');
    setStep('catalog', 'every 10 min at 6–7 and 14–15 UTC', 100);
    const imp = dkImp[0], log = dkLog[0];
    const dkText = imp ? `imported ${ago(imp.created_at)} (${imp.source || 'upload'}), postings to ${imp.last_inserted}` : 'never imported';
    setStep('dk', log && !log.ok && (!imp || log.created_at > imp.created_at) ? `${dkText} · last try: ${log.message}` : dkText, 100, log && !log.ok && (!imp || log.created_at > imp.created_at) ? 'err' : '');
  }

  async function runDistrokid() {
    // swiezy import: bez zamawiania raportu (DistroKid ksieguje glownie raz w miesiacu, zamowienie i czekanie trwa do 2,5 min)
    const imp = (await api('distrokid_imports?select=created_at&order=id.desc&limit=1').catch(() => []))[0];
    if (imp && Date.now() - new Date(imp.created_at).getTime() < DK_FRESH_H * 3600000) {
      return `up to date, imported ${ago(imp.created_at)}`;
    }
    setStep('dk', 'requesting report…', 10, 'run');
    const req = await step('dk-request');
    if (req.error) throw new Error(req.error);
    for (let i = 1; i <= DK_POLL_TRIES; i++) {
      setStep('dk', `waiting for DistroKid file (${i}/${DK_POLL_TRIES})…`, 10 + i * 8, 'run');
      await new Promise((r) => setTimeout(r, DK_POLL_MS));
      const r = await step('dk-download');
      if (r.ok && !r.skipped) return `imported $${Number(r.total_usd).toLocaleString('en-US')} total, postings to ${r.last_inserted}`;
      if (r.error && r.error !== 'no file yet') throw new Error(r.error);
    }
    return 'report not ready yet, the next automatic run will import it';
  }

  async function run(btn) {
    btn.disabled = true;
    const tasks = [
      ['meta', async () => { setStep('meta', 'updating…', 40, 'run'); const r = await step('meta'); if (!r.ok && r.error) throw new Error(r.error); return r.rows ? `${r.rows} days, $${r.spent_usd ?? 0} since ${r.since || 'start'} (${r.campaigns} campaigns)` : `no ad spend since ${r.since || 'start'} (${r.campaigns ?? 0} campaigns checked)`; }],
      ['s4a', async () => { setStep('s4a', 'updating releases…', 40, 'run'); const r = await step('s4a'); if (!r.ok) throw new Error(r.error || (r.failed || []).join('; ')); return `${r.tracks} releases, ${r.rows} days`; }],
      ['catalog', async () => {
        // tylko utwory nieodswiezone od CATALOG_FRESH_H godzin (cron robi caly katalog dwa razy dziennie)
        // lista utworow przez worker; gdy sie nie uda, caly katalog jak wczesniej (8 porcji)
        const res = await fetch(`${SUPABASE_URL}/rest/v1/s4a_tracks?active=eq.true&kind=eq.catalog&select=track_id,synced_at`, { headers: { apikey: SUPABASE_ANON_KEY } }).catch(() => null);
        const all = res && res.ok ? await res.json() : null;
        const cutoff = Date.now() - CATALOG_FRESH_H * 3600000;
        const stale = all ? all.filter((t) => !t.synced_at || new Date(t.synced_at).getTime() < cutoff) : Array(CATALOG_BATCH * 8).fill(0);
        const rounds = Math.ceil(stale.length / CATALOG_BATCH);
        if (!rounds) return `up to date (all ${all.length} songs synced in the last ${CATALOG_FRESH_H} h)`;
        let rows = 0;
        for (let i = 1; i <= rounds; i++) {
          setStep('catalog', `batch ${i}/${rounds}…`, (i - 1) / rounds * 100, 'run');
          const r = await step('catalog');
          rows += r.rows || 0;
          if (!r.ok) throw new Error((r.failed || []).join('; ') || r.error || 'failed');
        }
        return `${stale.length} songs, ${rows} days in ${rounds} batches`;
      }],
      ['youtube', async () => { setStep('youtube', 'updating…', 40, 'run'); const r = await step('youtube'); if (!r.ok) throw new Error(r.error || 'failed'); return `${r.videos} videos, ${r.rows} days`; }],
      ['dk', runDistrokid],
    ];
    // zrodla rownolegle; Spotify i katalog po kolei, bo dziela limit zapytan S4A (http 429)
    const fns = Object.fromEntries(tasks);
    const runOne = async (id) => {
      try { setStep(id, 'done: ' + await fns[id](), 100); } catch (err) { setStep(id, 'error: ' + err.message, 100, 'err'); }
    };
    const lanes = [['meta'], ['s4a', 'catalog'], ['youtube'], ['dk']];
    await Promise.all(lanes.map(async (lane) => { for (const id of lane) await runOne(id); }));
    btn.disabled = false;
    btn.textContent = 'Update data';
    document.dispatchEvent(new Event('mm-distrokid-imported'));   // przeladowuje panel Earnings & payback
  }

  document.addEventListener('DOMContentLoaded', () => {
    const wrap = document.getElementById('refreshBox');
    if (!wrap) return;
    wrap.className = 'rf-wrap';
    // szczegoly zwiniete, zeby nie zabieraly miejsca nad kazda zakladka; otwieraja sie same przy pobieraniu i przy bledzie
    wrap.innerHTML = `<button type="button" class="rf-btn">Update data</button>
      <details class="rf-details"><summary>Checking sources…</summary><div class="rf-steps">${STEPS.map((s) =>
      `<div class="rf-step" data-id="${s.id}"><b>${s.label}</b><span>…</span><div class="rf-bar"><i></i></div></div>`).join('')}</div></details>`;
    const btn = wrap.querySelector('.rf-btn');
    btn.addEventListener('click', () => { btn.textContent = 'Updating…'; run(btn); });
    showLast().catch((err) => { console.error('refresh', err); document.querySelector('.rf-details summary').textContent = 'Could not check when the sources were updated'; });
  });
})();
