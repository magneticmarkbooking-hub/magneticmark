/* Panel „Ad sets in Meta”: automat dnia 1 (funkcja Supabase ad-guard, Marek 2026-12-04).
   Czyta ad_guard_adsets i ad_guard_campaigns przez /api/sb (worker, haslo paneli).
   Przelacznik wstawia polecenie do ad_guard_commands; funkcja wykonuje je od razu w Mecie.
   Dane odswieza funkcja co 5 minut, panel czyta je co minute. Wymaga stats-api.js i RELEASE_SLUG. */
(function () {
  const REFRESH_MS = 60 * 1000;
  const COMMAND_POLL_MS = 5 * 1000;
  const COMMAND_POLL_TRIES = 12;
  const GUARD_LABEL = {
    czeka: 'Waiting',
    zostaje: 'Keeps (has click)',
    wylaczony_auto: 'Paused by guard',
    wylaczony_recznie: 'Paused manually',
    wlaczony_recznie: 'Turned on manually',
  };
  const state = { rows: [], campaign: null, ruleEnabled: true, lastError: null, period: 'today', sortKey: 'spend', sortDir: -1, pending: {} };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
  const shortName = (name) => String(name || '').replace(/^.*? - (Standard|Broad) - /, '$1 ');

  async function api(path, init) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, Object.assign({ headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' } }, init || {}));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.status === 204 || res.status === 201 ? null : res.json();
  }

  function metrics(r) {
    const spend = Number(state.period === 'today' ? r.spend_today : r.spend_total);
    const clicks = Number(state.period === 'today' ? r.clicks_today : r.clicks_total);
    return { spend, clicks, cpr: clicks > 0 ? spend / clicks : null };
  }

  function sortedRows() {
    const key = state.sortKey, dir = state.sortDir;
    return state.rows.slice().sort((a, b) => {
      let va, vb;
      if (key === 'name') { va = shortName(a.name); vb = shortName(b.name); return dir * va.localeCompare(vb, 'en', { numeric: true }); }
      if (key === 'on') { va = a.status === 'ACTIVE' ? 1 : 0; vb = b.status === 'ACTIVE' ? 1 : 0; }
      else { va = metrics(a)[key]; vb = metrics(b)[key]; }
      // brak kosztu (0 klikniec) zawsze na koncu, niezaleznie od kierunku
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return dir * (va - vb);
    });
  }

  function guardBarHtml() {
    const updated = state.rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '');
    const stale = !updated || Date.now() - Date.parse(updated) > 15 * 60 * 1000;
    const err = state.lastError;
    const status = !state.ruleEnabled ? 'OFF: nothing gets paused automatically'
      : !updated ? 'ON, waiting for the first data from Meta'
      : stale ? 'ON, but no update for over 15 minutes' : 'ON';
    return `<div class="ag-guardbar${state.ruleEnabled ? '' : ' ag-off'}${stale ? ' ag-stale' : ''}">
      <label class="ag-switch" title="Turn the automatic pausing on or off"><input type="checkbox" id="agRuleSwitch" ${state.ruleEnabled ? 'checked' : ''}><span></span></label>
      <span><b>Guard ${esc(status)}</b> · last run ${esc(hhmm(updated) || '—')}${err ? ` · last error ${esc(hhmm(err.created_at))}: ${esc(err.reason)}` : ''}</span></div>`;
  }

  function summaryHtml() {
    const count = (g) => state.rows.filter((r) => r.guard === g).length;
    const active = state.rows.filter((r) => r.status === 'ACTIVE').length;
    const spend = state.rows.reduce((s, r) => s + metrics(r).spend, 0);
    const clicks = state.rows.reduce((s, r) => s + metrics(r).clicks, 0);
    const updated = state.rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '');
    const c = state.campaign;
    const day1 = c ? `Day 1 rule: ${esc(c.day1)} from ${esc(String(c.start_time).slice(0, 5))}, pause at ${usd(c.threshold_usd)} with no button click.` : '';
    return `<div class="ag-summary">
      <span class="ag-chip">On <b>${active}</b>/${state.rows.length}</span>
      <span class="ag-chip ag-keep">Keeps <b>${count('zostaje')}</b></span>
      <span class="ag-chip ag-auto">Paused by guard <b>${count('wylaczony_auto')}</b></span>
      <span class="ag-chip">Waiting <b>${count('czeka')}</b></span>
      <span class="ag-chip">Spend <b>${usd(spend)}</b></span>
      <span class="ag-chip">Clicks <b>${clicks}</b></span>
      <span class="ag-chip">Cost per click <b>${clicks ? usd(spend / clicks) : '—'}</b></span>
    </div>
    <p class="panel-foot">${day1} Meta data updated ${esc(hhmm(updated))}, refreshed every 5 minutes. Spend in Meta lags 5 to 15 minutes.</p>`;
  }

  function th(key, label) {
    const arrow = state.sortKey === key ? (state.sortDir < 0 ? ' ▼' : ' ▲') : '';
    return `<th class="ag-sort${key === 'name' ? ' ag-left' : ''}" data-sort="${key}">${label}${arrow}</th>`;
  }

  function render() {
    const el = document.getElementById('agTable');
    if (!el) return;
    if (!state.rows.length) { el.innerHTML = guardBarHtml() + '<p class="empty-state">No Meta data yet. The guard fills this table every 5 minutes.</p>'; return; }
    const body = sortedRows().map((r) => {
      const m = metrics(r), on = r.status === 'ACTIVE', busy = state.pending[r.adset_id];
      const guard = GUARD_LABEL[r.guard] || r.guard;
      const when = r.guard_at && r.guard !== 'czeka' ? ` <small>${esc(hhmm(r.guard_at))}</small>` : '';
      return `<tr class="ag-row ag-g-${esc(r.guard)}">
        <td><label class="ag-switch" title="${on ? 'Pause' : 'Turn on'} this ad set">
          <input type="checkbox" data-adset="${esc(r.adset_id)}" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''}><span></span></label>
          ${busy ? '<small>saving…</small>' : ''}</td>
        <td class="ag-left" title="${esc(r.name)}">${esc(shortName(r.name))}<br><small>${esc(r.effective_status || '')}</small></td>
        <td>${usd(m.spend)}</td><td>${m.clicks}</td><td>${m.cpr == null ? '—' : usd(m.cpr)}</td>
        <td class="ag-left"><span class="ag-pill">${esc(guard)}</span>${when}</td></tr>`;
    }).join('');
    el.innerHTML = guardBarHtml() + summaryHtml() + `<table class="adset-table ag-table"><thead><tr>
      ${th('on', 'On')}${th('name', 'Ad set')}${th('spend', 'Spend')}${th('clicks', 'Clicks')}${th('cpr', 'Cost per click')}<th class="ag-left">Guard</th>
      </tr></thead><tbody>${body}</tbody></table>`;
  }

  async function load() {
    try {
      const [rows, camps] = await Promise.all([
        api(`ad_guard_adsets?release_slug=eq.${encodeURIComponent(RELEASE_SLUG)}&select=*`),
        api(`ad_guard_campaigns?release_slug=eq.${encodeURIComponent(RELEASE_SLUG)}&select=*`),
      ]);
      state.rows = rows || [];
      state.campaign = (camps || [])[0] || null;
      if (state.campaign) {
        const id = encodeURIComponent(state.campaign.campaign_id);
        const [sw, errs] = await Promise.all([
          api(`ad_guard_switch?campaign_id=eq.${id}&select=rule_enabled`),
          api(`ad_guard_log?action=eq.error&select=reason,created_at&order=id.desc&limit=1`),
        ]);
        state.ruleEnabled = !(sw && sw[0] && sw[0].rule_enabled === false);
        const e = (errs || [])[0];
        state.lastError = e && Date.now() - Date.parse(e.created_at) < 24 * 3600 * 1000 ? e : null;
      }
      document.getElementById('agPanel').hidden = false;
      render();
    } catch (err) {
      const el = document.getElementById('agTable');
      if (el) el.innerHTML = '<p class="empty-state">Could not load ad set data. Refresh the page.</p>';
    }
  }

  async function toggleRule(input) {
    if (!state.campaign) { input.checked = !input.checked; return; }
    const on = input.checked;
    if (!window.confirm(on ? 'Turn the guard ON? It will pause ad sets at the threshold with no click.' : 'Turn the guard OFF? Nothing will be paused automatically.')) { input.checked = !on; return; }
    try {
      await api('ad_guard_switch', { method: 'POST', body: JSON.stringify({ campaign_id: state.campaign.campaign_id, rule_enabled: on, updated_at: new Date().toISOString() }) });
    } catch (err) { window.alert('Could not change the guard. Try again.'); }
    await load();
  }

  async function toggle(input) {
    const id = input.dataset.adset;
    const row = state.rows.find((r) => r.adset_id === id);
    const want = input.checked ? 'ACTIVE' : 'PAUSED';
    const verb = want === 'ACTIVE' ? 'Turn ON' : 'PAUSE';
    if (!row || !window.confirm(`${verb} ad set "${shortName(row.name)}"?`)) { input.checked = !input.checked; return; }
    state.pending[id] = true; render();
    try {
      await api('ad_guard_commands', { method: 'POST', body: JSON.stringify({ adset_id: id, want_status: want }) });
      for (let i = 0; i < COMMAND_POLL_TRIES; i++) {
        await new Promise((r) => setTimeout(r, COMMAND_POLL_MS));
        const fresh = await api(`ad_guard_adsets?adset_id=eq.${encodeURIComponent(id)}&select=*`);
        if (fresh && fresh[0] && fresh[0].status === want) { Object.assign(row, fresh[0]); break; }
      }
    } catch (err) {
      window.alert('Could not change the ad set. Try again in a moment.');
    }
    delete state.pending[id];
    await load();
  }

  document.addEventListener('DOMContentLoaded', () => {
    const panel = document.getElementById('agPanel');
    if (!panel) return;
    panel.addEventListener('click', (e) => {
      const head = e.target.closest('th[data-sort]');
      if (head) {
        const key = head.dataset.sort;
        state.sortDir = state.sortKey === key ? -state.sortDir : (key === 'name' ? 1 : -1);
        state.sortKey = key; render(); return;
      }
      const tab = e.target.closest('[data-period]');
      if (tab) {
        state.period = tab.dataset.period;
        panel.querySelectorAll('[data-period]').forEach((b) => b.classList.toggle('active', b === tab));
        render();
      }
    });
    panel.addEventListener('change', (e) => {
      if (e.target.matches('input[data-adset]')) toggle(e.target);
      else if (e.target.id === 'agRuleSwitch') toggleRule(e.target);
    });
    load();
    setInterval(() => { if (!Object.keys(state.pending).length) load(); }, REFRESH_MS);
  });
})();
