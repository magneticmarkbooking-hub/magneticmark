/* Panel "Ad sets in Meta": automat dnia 1 (funkcja Supabase ad-guard, Marek 2026-12-04).
   Jedna tabela: dane z Mety (budzet, wydatek, status reklamy), klikniecia przycisku z automatu
   i odsluchy 30 s+ z naszego pomiaru (stats.js, window.MM_ADSET_GROUPS), w jednym wierszu na ad set.
   Przelacznik wlacza i wylacza REKLAME (ad creative), budzet zmienia sie na ad secie.
   Polecenia ida do ad_guard_commands przez /api/sb (worker, haslo paneli), funkcja wykonuje je od razu.
   Miniatury: stats/thumbs/NN.jpg i NN_big.jpg (podglad po najechaniu), NN z nazwy ad setu.
   Przelacznik calej kampanii (2026-12-20): polecenie do ad_guard_campaign_commands, ad-guard zmienia
   status kampanii w Mecie; stan kampanii z ad_guard_campaigns (meta_status, odswiezany co 5 min).
   Wymaga stats-api.js, RELEASE_SLUG i (dla odsluchow) stats.js. */
(function () {
  const REFRESH_MS = 60 * 1000;
  const POLL_MS = 5 * 1000;
  const POLL_TRIES = 12;
  const MIN_BUDGET = 1, MAX_BUDGET = 100;
  const GUARD_LABEL = {
    czeka: 'Waiting',
    zostaje: 'Keeps (has click)',
    wylaczony_auto: 'Paused by guard',
    wylaczony_recznie: 'Paused manually',
    wlaczony_recznie: 'Turned on manually',
  };
  const COLLAPSE_KEY = 'mm_ag_collapsed_' + (typeof RELEASE_SLUG !== 'undefined' ? RELEASE_SLUG : '');
  const state = {
    rows: [], campaign: null, ruleEnabled: true, lastError: null, campCmd: null, campBusy: false,
    period: 'today', sortKey: 'spend', sortDir: -1, pending: {},
    collapsed: localStorage.getItem(COLLAPSE_KEY) === '1',
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const pctTxt = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
  const shortName = (name) => String(name || '').replace(/^.*? - (Standard|Broad) - /, '$1 ');
  const numberOf = (name) => (String(name || '').match(/ - (\d{2}) /) || [])[1] || '';
  const adOn = (r) => (r.ad_status || r.status) === 'ACTIVE';

  async function api(path, init) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, Object.assign({ headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' } }, init || {}));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.status === 204 || res.status === 201 ? null : res.json();
  }

  // Odsluchy, wejscia i CTR z naszego pomiaru: liczone od startu (stats.js grupuje po ID ad setu).
  function sessionStats(r) {
    const g = (window.MM_ADSET_GROUPS || {})[r.adset_id];
    return g || { views: 0, clicks: 0, opens: 0, listens: 0, mob: 0, quick: 0 };
  }

  function metrics(r) {
    const spend = Number(state.period === 'today' ? r.spend_today : r.spend_total);
    const clicks = Number(state.period === 'today' ? r.clicks_today : r.clicks_total);
    const s = sessionStats(r);
    return {
      spend, clicks, cpr: clicks > 0 ? spend / clicks : null,
      listens: s.listens, cpl: s.listens > 0 ? Number(r.spend_total) / s.listens : null,
      views: s.views, budget: r.daily_budget == null ? null : Number(r.daily_budget),
      rate: s.clicks ? s.listens / s.clicks : null,
    };
  }

  function sortedRows() {
    const key = state.sortKey, dir = state.sortDir;
    return state.rows.slice().sort((a, b) => {
      if (key === 'name') return dir * shortName(a.name).localeCompare(shortName(b.name), 'en', { numeric: true });
      const va = key === 'on' ? (adOn(a) ? 1 : 0) : metrics(a)[key];
      const vb = key === 'on' ? (adOn(b) ? 1 : 0) : metrics(b)[key];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;   // brak wartosci (np. 0 klikniec) zawsze na koncu
      if (vb == null) return -1;
      return dir * (va - vb);
    });
  }

  // Ile reklam ruszy i ile moga wydac dziennie po wlaczeniu kampanii (ad set i reklama wlaczone).
  function liveBudget() {
    const live = state.rows.filter((r) => adOn(r) && r.status === 'ACTIVE');
    return { ads: live.length, budget: live.reduce((s, r) => s + Number(r.daily_budget || 0), 0) };
  }

  function campaignBarHtml() {
    const c = state.campaign;
    if (!c) return '';
    const on = c.meta_status === 'ACTIVE';
    const lb = liveBudget();
    const cmd = state.campCmd;
    const cmdErr = cmd && cmd.result && !/^ok/.test(cmd.result) && Date.now() - Date.parse(cmd.created_at) < 24 * 3600 * 1000
      ? ` · last switch ${esc(hhmm(cmd.created_at))}: ${esc(cmd.result)}` : '';
    const meta = c.meta_status ? `Meta: ${esc(c.meta_effective_status || c.meta_status)}, checked ${esc(hhmm(c.status_checked_at) || '—')}` : 'Meta status: waiting for the first check';
    return `<div class="ag-guardbar ag-campbar${on ? '' : ' ag-camp-off'}${cmdErr ? ' ag-stale' : ''}">
      <label class="ag-switch" title="Turn the whole campaign on or off"><input type="checkbox" id="agCampSwitch" ${on ? 'checked' : ''} ${state.campBusy || !c.meta_status ? 'disabled' : ''}><span></span></label>
      <span><b>Campaign ${on ? 'ON' : 'OFF'}</b>${state.campBusy ? ' · saving…' : ''} · ${meta} · ${lb.ads} ads on, up to ${usd(lb.budget)} a day${cmdErr}</span></div>`;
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
    const on = state.rows.filter(adOn).length;
    let spend = 0, clicks = 0, listens = 0;
    state.rows.forEach((r) => { const m = metrics(r); spend += m.spend; clicks += m.clicks; listens += m.listens; });
    const totalSpend = state.rows.reduce((s, r) => s + Number(r.spend_total), 0);
    const c = state.campaign;
    const day1 = c ? `Day 1 rule: ${esc(c.day1)} from ${esc(String(c.start_time).slice(0, 5))}, an ad is paused at ${usd(c.threshold_usd)} with no button click.` : '';
    return `<div class="ag-summary">
      <span class="ag-chip">Ads on <b>${on}</b>/${state.rows.length}</span>
      <span class="ag-chip ag-keep">Keeps <b>${count('zostaje')}</b></span>
      <span class="ag-chip ag-auto">Paused by guard <b>${count('wylaczony_auto')}</b></span>
      <span class="ag-chip">Waiting <b>${count('czeka')}</b></span>
      <span class="ag-chip">Spend <b>${usd(spend)}</b></span>
      <span class="ag-chip">Button clicks <b>${clicks}</b></span>
      <span class="ag-chip">Cost per click <b>${clicks ? usd(spend / clicks) : '—'}</b></span>
      <span class="ag-chip">Listens 30 s+ <b>${listens}</b></span>
      <span class="ag-chip">Cost per listen <b>${listens ? usd(totalSpend / listens) : '—'}</b></span>
    </div>
    <p class="panel-foot">${day1} Spend and clicks follow the Today / Since start switch; listens and views are counted since start. Meta spend lags 5 to 15 minutes. Click a header to sort, a budget to change it.</p>`;
  }

  function th(key, label, cls) {
    const arrow = state.sortKey === key ? (state.sortDir < 0 ? ' ▼' : ' ▲') : '';
    return `<th class="ag-sort${cls ? ' ' + cls : ''}" data-sort="${key}">${label}${arrow}</th>`;
  }

  function rowHtml(r) {
    const m = metrics(r), on = adOn(r), busy = state.pending[r.adset_id];
    const nn = numberOf(r.name);
    const thumb = nn ? `<span class="ag-thumb"><img src="thumbs/${nn}.jpg" alt="" loading="lazy"><img class="ag-big" src="thumbs/${nn}_big.jpg" alt="" loading="lazy"></span>` : '';
    const when = r.guard_at && r.guard !== 'czeka' ? ` <small>${esc(hhmm(r.guard_at))}</small>` : '';
    return `<tr class="ag-row ag-g-${esc(r.guard)}">
      <td><label class="ag-switch" title="${on ? 'Pause' : 'Turn on'} this ad">
        <input type="checkbox" data-adset="${esc(r.adset_id)}" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''}><span></span></label>
        ${busy ? '<br><small>saving…</small>' : ''}</td>
      <td>${thumb}</td>
      <td class="ag-left" title="${esc(r.name)}">${esc(shortName(r.name))}<br><small>${esc(r.ad_effective_status || r.effective_status || '')}</small></td>
      <td><button class="ag-budget" data-budget="${esc(r.adset_id)}" title="Change daily budget" ${busy ? 'disabled' : ''}>${m.budget == null ? '—' : usd(m.budget)}</button></td>
      <td>${usd(m.spend)}</td><td>${m.clicks}</td><td>${m.cpr == null ? '—' : usd(m.cpr)}</td>
      <td class="col-key">${m.listens}</td><td>${m.cpl == null ? '—' : usd(m.cpl)}</td>
      <td>${m.rate == null ? '—' : Math.round(m.rate * 100) + '%'}</td>
      <td>${m.views}</td><td>${pctTxt(sessionStats(r).clicks, m.views)}</td>
      <td class="ag-left"><span class="ag-pill">${esc(GUARD_LABEL[r.guard] || r.guard)}</span>${when}</td></tr>`;
  }

  function render() {
    const el = document.getElementById('agTable');
    if (!el) return;
    const toggle = document.getElementById('agCollapse');
    if (toggle) toggle.textContent = state.collapsed ? 'Show ads ▾' : 'Hide ads ▴';
    if (!state.rows.length) { el.innerHTML = campaignBarHtml() + guardBarHtml() + '<p class="empty-state">No Meta data yet. The guard fills this table every 5 minutes.</p>'; return; }
    const table = state.collapsed ? '' : `<table class="adset-table ag-table"><thead><tr>
      ${th('on', 'Ad on')}<th></th>${th('name', 'Ad set', 'ag-left')}${th('budget', 'Budget/day')}${th('spend', 'Spend')}${th('clicks', 'Button clicks')}${th('cpr', 'Cost per click')}
      ${th('listens', 'Listens 30 s+', 'col-key')}${th('cpl', 'Cost per listen')}${th('rate', 'Listen rate')}${th('views', 'Views')}<th>CTR</th><th class="ag-left">Guard</th>
      </tr></thead><tbody>${sortedRows().map(rowHtml).join('')}</tbody></table>`;
    el.innerHTML = campaignBarHtml() + guardBarHtml() + summaryHtml() + table;
  }

  // Pozostale zrodla (link w bio itp.) zostaja w starej tabeli "Ad sets and sources", bez ad setow z tej tabeli.
  function refreshOtherSources() {
    window.MM_GUARD_IDS = new Set(state.rows.map((r) => r.adset_id));
    if (window.MM_SESSIONS && typeof renderAdsetTable === 'function') renderAdsetTable(window.MM_SESSIONS);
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
        const [sw, errs, cmds] = await Promise.all([
          api(`ad_guard_switch?campaign_id=eq.${id}&select=rule_enabled`),
          api('ad_guard_log?action=eq.error&select=reason,created_at&order=id.desc&limit=1'),
          api(`ad_guard_campaign_commands?campaign_id=eq.${id}&select=want_status,created_at,done_at,result&order=id.desc&limit=1`).catch(() => []),
        ]);
        state.campCmd = (cmds || [])[0] || null;
        state.ruleEnabled = !(sw && sw[0] && sw[0].rule_enabled === false);
        const e = (errs || [])[0];
        state.lastError = e && Date.now() - Date.parse(e.created_at) < 24 * 3600 * 1000 ? e : null;
      }
      document.getElementById('agPanel').hidden = !state.campaign && !state.rows.length;
      render();
      refreshOtherSources();
    } catch (err) {
      const el = document.getElementById('agTable');
      if (el) el.innerHTML = '<p class="empty-state">Could not load ad data. Refresh the page.</p>';
    }
  }

  async function sendCommand(row, body, done) {
    state.pending[row.adset_id] = true; render();
    try {
      await api('ad_guard_commands', { method: 'POST', body: JSON.stringify(Object.assign({ adset_id: row.adset_id }, body)) });
      for (let i = 0; i < POLL_TRIES; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const fresh = await api(`ad_guard_adsets?adset_id=eq.${encodeURIComponent(row.adset_id)}&select=*`);
        if (fresh && fresh[0] && done(fresh[0])) break;
      }
    } catch (err) {
      window.alert('Could not change it. Try again in a moment.');
    }
    delete state.pending[row.adset_id];
    await load();
  }

  function toggleAd(input) {
    const row = state.rows.find((r) => r.adset_id === input.dataset.adset);
    const want = input.checked ? 'ACTIVE' : 'PAUSED';
    if (!row || !window.confirm(`${want === 'ACTIVE' ? 'Turn ON' : 'PAUSE'} the ad in "${shortName(row.name)}"?`)) { input.checked = !input.checked; return; }
    sendCommand(row, { want_status: want }, (f) => f.ad_status === want);
  }

  function changeBudget(btn) {
    const row = state.rows.find((r) => r.adset_id === btn.dataset.budget);
    if (!row) return;
    const now = row.daily_budget == null ? '' : Number(row.daily_budget).toFixed(2);
    const typed = window.prompt(`Daily budget in USD for "${shortName(row.name)}" (${MIN_BUDGET} to ${MAX_BUDGET}):`, now);
    if (typed == null) return;
    const value = Number(String(typed).replace(',', '.'));
    if (!(value >= MIN_BUDGET && value <= MAX_BUDGET)) { window.alert(`Budget must be between ${MIN_BUDGET} and ${MAX_BUDGET} USD.`); return; }
    const cents = Math.round(value * 100);
    sendCommand(row, { daily_budget_cents: cents }, (f) => Math.round(Number(f.daily_budget) * 100) === cents);
  }

  // Wlaczenie albo wylaczenie calej kampanii w Mecie (Marek klika, funkcja ad-guard wykonuje).
  async function toggleCampaign(input) {
    const c = state.campaign;
    if (!c || state.campBusy) { input.checked = !input.checked; return; }
    const want = input.checked ? 'ACTIVE' : 'PAUSED';
    const lb = liveBudget();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
    const early = today < String(c.day1)
      ? `\n\nDay 1 is ${c.day1}. Before ${c.day1} ${String(c.start_time).slice(0, 5)} the guard does not pause anything.` : '';
    const msg = want === 'ACTIVE'
      ? `Turn ON the whole campaign?\n\n${lb.ads} ads are on, daily budget up to ${usd(lb.budget)}. They start spending as soon as Meta approves them.${early}`
      : 'PAUSE the whole campaign? All ads stop showing.';
    if (!window.confirm(msg)) { input.checked = !input.checked; return; }
    state.campBusy = true; render();
    let failed = '';
    try {
      const since = Date.now();
      await api('ad_guard_campaign_commands', { method: 'POST', body: JSON.stringify({ campaign_id: c.campaign_id, want_status: want }) });
      for (let i = 0; i < POLL_TRIES; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const last = (await api(`ad_guard_campaign_commands?campaign_id=eq.${encodeURIComponent(c.campaign_id)}&select=want_status,created_at,done_at,result&order=id.desc&limit=1`) || [])[0];
        if (last && last.done_at && Date.parse(last.created_at) >= since - 60000) {
          if (!/^ok/.test(last.result || '')) failed = last.result || 'unknown error';
          break;
        }
        if (i === POLL_TRIES - 1) failed = 'no answer from the guard yet, check again in a minute';
      }
    } catch (err) {
      failed = 'could not send the command';
    }
    state.campBusy = false;
    if (failed) window.alert(`Campaign not changed: ${failed}`);
    await load();
  }

  async function toggleRule(input) {
    if (!state.campaign) { input.checked = !input.checked; return; }
    const on = input.checked;
    if (!window.confirm(on ? 'Turn the guard ON? It will pause ads at the threshold with no click.' : 'Turn the guard OFF? Nothing will be paused automatically.')) { input.checked = !on; return; }
    try {
      await api('ad_guard_switch', { method: 'POST', body: JSON.stringify({ campaign_id: state.campaign.campaign_id, rule_enabled: on, updated_at: new Date().toISOString() }) });
    } catch (err) { window.alert('Could not change the guard. Try again.'); }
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
        render(); return;
      }
      if (e.target.closest('#agCollapse')) {
        state.collapsed = !state.collapsed;
        localStorage.setItem(COLLAPSE_KEY, state.collapsed ? '1' : '0');
        render(); return;
      }
      const budget = e.target.closest('button[data-budget]');
      if (budget) changeBudget(budget);
    });
    panel.addEventListener('change', (e) => {
      if (e.target.matches('input[data-adset]')) toggleAd(e.target);
      else if (e.target.id === 'agRuleSwitch') toggleRule(e.target);
      else if (e.target.id === 'agCampSwitch') toggleCampaign(e.target);
    });
    document.addEventListener('mm-stats-ready', render);
    load();
    setInterval(() => { if (!Object.keys(state.pending).length && !state.campBusy) load(); }, REFRESH_MS);
  });
})();
