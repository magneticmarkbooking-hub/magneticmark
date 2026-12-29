/* Panel "Ad sets in Meta": automat dnia 1 (funkcja Supabase ad-guard, Marek 2026-12-04).
   Jedna tabela: dane z Mety (budzet, wydatek, status reklamy), klikniecia przycisku z automatu
   i odsluchy 30 s+ z naszego pomiaru (stats.js, window.MM_ADSET_GROUPS), w jednym wierszu na ad set.
   Przelacznik wlacza i wylacza REKLAME (ad creative), budzet zmienia sie na ad secie.
   Polecenia ida do ad_guard_commands przez /api/sb (worker, haslo paneli), funkcja wykonuje je od razu.
   Miniatury: stats/thumbs/NN.jpg i NN_big.jpg (podglad po najechaniu), NN z nazwy ad setu.
   Przelacznik calej kampanii (2026-12-20): polecenie do ad_guard_campaign_commands, ad-guard zmienia
   status kampanii w Mecie; stan kampanii z ad_guard_campaigns (meta_status, odswiezany co 5 min).
   Okres (2026-12-29): Today, Since start albo dzien z kalendarza. Wszystkie kolumny licza sie z tego
   samego okresu, takze odsluchy i wejscia (sesja nalezy do dnia klikniecia, bez klikniecia do dnia wejscia).
   Wydatek reklamy na dzien z ad_spend_daily (funkcja ad-daily-sync, co godzine), kalendarz z meta_spend_daily.
   Sortowanie po kilku kolumnach: suma miejsc reklamy w kazdej wybranej kolumnie, bo koszty prawie nigdy
   sie nie powtarzaja i zwykle "najpierw jedna, potem druga" nic by nie dalo.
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
  // Dzien z kalendarza: co sie stalo z reklama tego dnia (ad_guard_log), [opis, kolor jak guard]
  const DAY_ACTION = {
    stays: ['Keeps (has click)', 'zostaje'],
    auto_pause: ['Paused by guard', 'wylaczony_auto'],
    manual_pause: ['Paused manually', 'wylaczony_recznie'],
    manual_activate: ['Turned on manually', 'wlaczony_recznie'],
    budget: ['Budget changed', 'czeka'],
  };
  // Kolumny do sortowania po kilku naraz i kierunek, w ktorym jest lepiej (1: mniej, -1: wiecej)
  const BEST_DIR = { budget: -1, spend: -1, clicks: -1, cpr: 1, listens: -1, cpl: 1, rate: -1, views: -1 };
  const COLUMN_LABEL = { budget: 'Budget/day', spend: 'Spend', clicks: 'Button clicks', cpr: 'Cost per click', listens: 'Listens 30 s+', cpl: 'Cost per listen', rate: 'Listen rate', views: 'Views' };
  const TZ = 'Europe/Warsaw';
  const DAY_MS = 24 * 3600 * 1000;
  const SLUG = typeof RELEASE_SLUG !== 'undefined' ? RELEASE_SLUG : '';
  const COLLAPSE_KEY = 'mm_ag_collapsed_' + SLUG;
  const HIDE_OFF_KEY = 'mm_ag_hideoff_' + SLUG;
  const state = {
    rows: [], campaign: null, ruleEnabled: true, lastError: null, campCmd: null, campBusy: false,
    period: 'today', sortKey: 'spend', sortDir: -1, pending: {},
    multi: false, multiKeys: [], userSorted: false,
    hideOff: localStorage.getItem(HIDE_OFF_KEY) === '1',
    calOpen: false, calMonth: null, calDays: {}, dayData: {},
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

  const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ });
  const dayOf = (iso) => dayFormat.format(new Date(iso));
  const todayKey = () => dayFormat.format(new Date());
  const isDay = (period) => period !== 'today' && period !== 'total';
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  // Sesje podzielone na dni (czas polski), grupy per ad set liczone raz na dzien (groupAdsets ze stats.js).
  let dayCache = { source: null, sessions: {}, groups: {} };
  function dayGroups(day) {
    const source = window.MM_SESSIONS;
    if (!source || typeof groupAdsets !== 'function') return {};
    if (dayCache.source !== source) {
      const sessions = {};
      source.forEach((s) => {
        const at = s.clickAt || s.viewAt || s.openAt;
        if (!at) return;
        const d = dayOf(at);
        (sessions[d] = sessions[d] || []).push(s);
      });
      dayCache = { source, sessions, groups: {} };
    }
    if (!dayCache.groups[day]) {
      dayCache.groups[day] = Object.fromEntries(groupAdsets(dayCache.sessions[day] || []).map((g) => [g.name, g]));
    }
    return dayCache.groups[day];
  }

  // Odsluchy, wejscia i CTR z naszego pomiaru, z tego samego okresu co wydatek.
  function sessionStats(r) {
    const groups = state.period === 'total' ? (window.MM_ADSET_GROUPS || {})
      : dayGroups(state.period === 'today' ? todayKey() : state.period);
    return groups[r.adset_id] || { views: 0, clicks: 0, opens: 0, listens: 0, mob: 0, quick: 0 };
  }

  function periodSpend(r) {
    if (state.period === 'today') return Number(r.spend_today);
    if (state.period === 'total') return Number(r.spend_total);
    return daySpendMissing() ? null : state.dayData[state.period].spend[r.adset_id] || 0;
  }
  // Dzien z kalendarza, dla ktorego nie ma jeszcze wydatku reklam (zapis co godzine).
  function daySpendMissing() {
    const data = isDay(state.period) && state.dayData[state.period];
    return Boolean(data) && !Object.keys(data.spend).length;
  }

  function metrics(r) {
    const s = sessionStats(r);
    const spend = periodSpend(r);
    const clicks = Number(state.period === 'today' ? r.clicks_today : state.period === 'total' ? r.clicks_total : s.clicks);
    return {
      // klikniecie bez wydatku w tym okresie (np. spozniony klik po wylaczeniu) nie ma kosztu, nie jest za $0.00
      spend, clicks, cpr: clicks > 0 && spend > 0 ? spend / clicks : null,
      listens: s.listens, cpl: s.listens > 0 && spend > 0 ? spend / s.listens : null,
      views: s.views, budget: r.daily_budget == null ? null : Number(r.daily_budget),
      rate: s.clicks ? s.listens / s.clicks : null, ctr: pctTxt(s.clicks, s.views),
    };
  }

  const hiddenCount = () => state.rows.filter((r) => !adOn(r)).length;
  // Reklama w trakcie zmiany zostaje widoczna, zeby bylo widac "saving…".
  const visibleRows = () => state.rows.filter((r) => !state.hideOff || adOn(r) || state.pending[r.adset_id]);

  // Suma miejsc w wybranych kolumnach (1 = najlepsza reklama); brak wartosci to ostatnie miejsce.
  function combinedOrder(rows) {
    const values = rows.map(metrics);
    const placeOf = (key, i) => {
      const mine = values[i][key];
      if (mine == null) return rows.length;
      return 1 + values.filter((v) => v[key] != null && BEST_DIR[key] * (v[key] - mine) < 0).length;
    };
    return rows
      .map((row, i) => {
        const places = state.multiKeys.map((key) => placeOf(key, i));
        return { row, sum: places.reduce((a, b) => a + b, 0), first: places[0], spend: values[i].spend };
      })
      .sort((a, b) => a.sum - b.sum || a.first - b.first || b.spend - a.spend)
      .map((x) => x.row);
  }

  function sortedRows() {
    if (state.multi && state.multiKeys.length) return combinedOrder(visibleRows());
    const key = state.multi ? 'spend' : state.sortKey, dir = state.multi ? -1 : state.sortDir;
    return visibleRows().sort((a, b) => {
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
    if (daySpendMissing()) spend = state.calDays[state.period] || 0;   // suma kampanii z Mety jest znana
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
      <span class="ag-chip">Cost per listen <b>${listens ? usd(spend / listens) : '—'}</b></span>
    </div>
    <p class="panel-foot">${day1} All numbers follow the chosen period (Today, Since start or a day from the calendar); a visit counts on the day of its click. Meta spend lags 5 to 15 minutes. Click a header to sort, a budget to change it.</p>`;
  }

  // Pasek nad tabela: chowanie wylaczonych i sortowanie po kilku kolumnach.
  function toolsHtml() {
    const off = hiddenCount();
    const picked = state.multiKeys.map((k) => COLUMN_LABEL[k]).join(' + ');
    const hint = !state.multi ? '' : picked ? `Best overall in: <b>${esc(picked)}</b>` : 'Click the column headers you want to combine, for example Cost per click and Listens 30 s+.';
    return `<div class="ag-tools">
      <button class="ag-tab${state.hideOff ? ' active' : ''}" id="agHideOff" type="button" aria-pressed="${state.hideOff}">${state.hideOff ? 'Show' : 'Hide'} turned off ads (${off})</button>
      <button class="ag-tab${state.multi ? ' active' : ''}" id="agMulti" type="button" aria-pressed="${state.multi}">Sort by several columns</button>
      ${hint ? `<span class="ag-hint">${hint}</span>` : ''}</div>`;
  }

  function th(key, label, cls) {
    const extra = cls ? ' ' + cls : '';
    if (state.multi) {
      if (!BEST_DIR[key]) return `<th class="${extra.trim()}">${label}</th>`;
      const place = state.multiKeys.indexOf(key);
      const mark = place < 0 ? '' : ` <span class="ag-order">${place + 1}${BEST_DIR[key] < 0 ? '▼' : '▲'}</span>`;
      return `<th class="ag-sort${extra}${place < 0 ? '' : ' ag-picked'}" data-sort="${key}">${label}${mark}</th>`;
    }
    const arrow = state.sortKey === key ? (state.sortDir < 0 ? ' ▼' : ' ▲') : '';
    return `<th class="ag-sort${extra}" data-sort="${key}">${label}${arrow}</th>`;
  }

  // Kolumna Guard: teraz albo (dzien z kalendarza) ostatnia zmiana tego dnia, reszta zmian w podpowiedzi.
  function guardInfo(r) {
    if (!isDay(state.period)) {
      return { guard: r.guard, label: GUARD_LABEL[r.guard] || r.guard, when: r.guard_at && r.guard !== 'czeka' ? hhmm(r.guard_at) : '', title: '' };
    }
    const data = state.dayData[state.period];
    const events = ((data && data.log[r.adset_id]) || []).filter((e) => DAY_ACTION[e.action]);
    const last = events[events.length - 1];
    if (!last) return { guard: 'czeka', label: 'No change', when: '', title: '' };
    const [label, guard] = DAY_ACTION[last.action];
    return { guard, label, when: hhmm(last.created_at), title: events.map((e) => `${hhmm(e.created_at)} ${DAY_ACTION[e.action][0]}`).join(', ') };
  }

  // ---------- kalendarz ----------

  const monthOf = (day) => day.slice(0, 7);
  function shiftMonth(month, n) {
    const [y, m] = month.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
  }

  // Dni do wyboru: z wydatkiem w Mecie i dzisiaj. Klikniecia tylko z reklam tej tabeli.
  function calendarDays() {
    const ids = new Set(state.rows.map((r) => r.adset_id));
    const days = {};
    Object.keys(state.calDays).forEach((day) => {
      const clicks = Object.values(dayGroups(day)).reduce((s, g) => s + (ids.has(g.name) ? g.clicks : 0), 0);
      days[day] = { spend: state.calDays[day], clicks };
    });
    if (state.rows.length) {
      days[todayKey()] = {
        spend: state.rows.reduce((s, r) => s + Number(r.spend_today), 0),
        clicks: state.rows.reduce((s, r) => s + Number(r.clicks_today), 0),
      };
    }
    return days;
  }

  function calendarHtml() {
    const days = calendarDays();
    const known = Object.keys(days).sort();
    if (!known.length) return '<p class="empty-state">No days yet</p>';
    const month = state.calMonth || monthOf(isDay(state.period) ? state.period : known[known.length - 1]);
    const [y, m] = month.split('-').map(Number);
    const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;   // tydzien od poniedzialku
    const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const selected = state.period === 'today' ? todayKey() : state.period;
    let cells = '<span></span>'.repeat(blanks);
    for (let d = 1; d <= count; d++) {
      const day = `${month}-${String(d).padStart(2, '0')}`;
      const info = days[day];
      cells += info
        ? `<button type="button" class="ag-day${day === selected ? ' active' : ''}" data-day="${day}" aria-label="${esc(dayLabel(day))}, spend ${usd(info.spend)}"><b>${d}</b><span>${usd(info.spend)}</span><small>${info.clicks ? usd(info.spend / info.clicks) + '<em>/click</em>' : 'no clicks'}</small></button>`
        : `<span class="ag-day ag-day-empty"><b>${d}</b></span>`;
    }
    const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return `<div class="ag-cal-head">
        <button type="button" class="ag-tab" data-month="${shiftMonth(month, -1)}" aria-label="Previous month" ${month <= monthOf(known[0]) ? 'disabled' : ''}>‹</button>
        <b>${esc(title)}</b>
        <button type="button" class="ag-tab" data-month="${shiftMonth(month, 1)}" aria-label="Next month" ${month >= monthOf(known[known.length - 1]) ? 'disabled' : ''}>›</button>
      </div>
      <div class="ag-cal-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((n) => `<i>${n}</i>`).join('')}${cells}</div>`;
  }

  function renderPeriod() {
    document.querySelectorAll('#agPanel [data-period]').forEach((b) => b.classList.toggle('active', b.dataset.period === state.period));
    const btn = document.getElementById('agCalBtn');
    if (btn) {
      btn.classList.toggle('active', isDay(state.period));
      btn.setAttribute('aria-expanded', String(state.calOpen));
      btn.textContent = `📅 ${isDay(state.period) ? dayLabel(state.period) : 'Calendar'}`;
    }
    const cal = document.getElementById('agCal');
    if (cal) {
      cal.hidden = !state.calOpen;
      cal.innerHTML = state.calOpen ? calendarHtml() : '';
    }
  }

  async function loadDay(day) {
    const from = new Date(Date.parse(day + 'T00:00:00Z') - DAY_MS).toISOString();
    const to = new Date(Date.parse(day + 'T00:00:00Z') + 2 * DAY_MS).toISOString();
    const [spendRows, logRows] = await Promise.all([
      api(`ad_spend_daily?release_slug=eq.${encodeURIComponent(SLUG)}&day=eq.${day}&select=adset_id,spend`),
      // dziennik jest dodatkiem: bez niego dzien i tak ma wydatek i klikniecia
      api(`ad_guard_log?created_at=gte.${from}&created_at=lt.${to}&action=neq.error&select=adset_id,action,created_at&order=id.asc`).catch(() => []),
    ]);
    const log = {};
    (logRows || []).filter((e) => dayOf(e.created_at) === day).forEach((e) => { (log[e.adset_id] = log[e.adset_id] || []).push(e); });
    return { spend: Object.fromEntries((spendRows || []).map((x) => [x.adset_id, Number(x.spend)])), log };
  }

  async function setPeriod(period) {
    const next = period === todayKey() ? 'today' : period;
    const previous = state.period;
    state.period = next;
    render();
    if (!isDay(next)) return;
    try {
      state.dayData[next] = await loadDay(next);   // zawsze swieze, zapamietany dzien widac w trakcie
    } catch (err) {
      if (state.dayData[next] || state.period !== next) return;
      state.period = isDay(previous) && !state.dayData[previous] ? 'today' : previous;
      window.alert('Could not load this day. Try again in a moment.');
    }
    render();
  }

  // Co minute: Meta i klikniecia (load), nowe zdarzenia strony (stats.js) i wybrany dzien z kalendarza.
  async function refreshAll() {
    const day = isDay(state.period) ? state.period : null;
    await Promise.all([
      typeof refreshStats === 'function' ? refreshStats().catch(() => {}) : null,
      day ? loadDay(day).then((data) => { state.dayData[day] = data; }).catch(() => {}) : null,
    ]);
    await load();
  }

  function sortBy(key, additive) {
    if (additive && !state.multi) startMulti();
    if (state.multi) {
      if (!BEST_DIR[key]) return;
      state.multiKeys = state.multiKeys.includes(key) ? state.multiKeys.filter((k) => k !== key) : state.multiKeys.concat(key);
      return;
    }
    state.sortDir = state.sortKey === key ? -state.sortDir : (key === 'name' ? 1 : -1);
    state.sortKey = key;
    state.userSorted = true;
  }

  // Kolumna wybrana wczesniej zostaje jako pierwsza.
  function startMulti() {
    state.multi = true;
    state.multiKeys = state.userSorted && BEST_DIR[state.sortKey] ? [state.sortKey] : [];
  }

  function rowHtml(r) {
    const m = metrics(r), on = adOn(r), busy = state.pending[r.adset_id];
    const nn = numberOf(r.name);
    const thumb = nn ? `<span class="ag-thumb"><img src="thumbs/${nn}.jpg" alt="" loading="lazy"><img class="ag-big" src="thumbs/${nn}_big.jpg" alt="" loading="lazy"></span>` : '';
    const g = guardInfo(r);
    const when = g.when ? ` <small>${esc(g.when)}</small>` : '';
    return `<tr class="ag-row ag-g-${esc(g.guard)}">
      <td><label class="ag-switch" title="${on ? 'Pause' : 'Turn on'} this ad">
        <input type="checkbox" data-adset="${esc(r.adset_id)}" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''}><span></span></label>
        ${busy ? '<br><small>saving…</small>' : ''}</td>
      <td>${thumb}</td>
      <td class="ag-left" title="${esc(r.name)}">${esc(shortName(r.name))}<br><small>${esc(r.ad_effective_status || r.effective_status || '')}</small></td>
      <td><button class="ag-budget" data-budget="${esc(r.adset_id)}" title="Change daily budget" ${busy ? 'disabled' : ''}>${m.budget == null ? '—' : usd(m.budget)}</button></td>
      <td>${m.spend == null ? '—' : usd(m.spend)}</td><td>${m.clicks}</td><td>${m.cpr == null ? '—' : usd(m.cpr)}</td>
      <td class="col-key">${m.listens}</td><td>${m.cpl == null ? '—' : usd(m.cpl)}</td>
      <td>${m.rate == null ? '—' : Math.round(m.rate * 100) + '%'}</td>
      <td>${m.views}</td><td>${m.ctr}</td>
      <td class="ag-left"${g.title ? ` title="${esc(g.title)}"` : ''}><span class="ag-pill">${esc(g.label)}</span>${when}</td></tr>`;
  }

  function render() {
    const el = document.getElementById('agTable');
    if (!el) return;
    const toggle = document.getElementById('agCollapse');
    if (toggle) toggle.textContent = state.collapsed ? 'Show ads ▾' : 'Hide ads ▴';
    renderPeriod();
    if (!state.rows.length) { el.innerHTML = campaignBarHtml() + guardBarHtml() + '<p class="empty-state">No Meta data yet. The guard fills this table every 5 minutes.</p>'; return; }
    const day = isDay(state.period);
    if (day && !state.dayData[state.period]) { el.innerHTML = campaignBarHtml() + guardBarHtml() + `<p class="empty-state">Loading ${esc(dayLabel(state.period))}…</p>`; return; }
    const missing = daySpendMissing() ? '<p class="empty-state">Spend per ad is not saved for this day yet. It updates every hour.</p>' : '';
    const rows = sortedRows();
    const body = rows.length ? rows.map(rowHtml).join('') : '<tr><td colspan="13" class="empty-state">All ads are turned off. Click "Show turned off ads" to see them.</td></tr>';
    const table = state.collapsed ? '' : `${toolsHtml()}<table class="adset-table ag-table"><thead><tr>
      ${th('on', day ? 'Ad on now' : 'Ad on')}<th></th>${th('name', 'Ad set', 'ag-left')}${th('budget', 'Budget/day')}${th('spend', 'Spend')}${th('clicks', 'Button clicks')}${th('cpr', 'Cost per click')}
      ${th('listens', 'Listens 30 s+', 'col-key')}${th('cpl', 'Cost per listen')}${th('rate', 'Listen rate')}${th('views', 'Views')}<th>CTR</th><th class="ag-left">${day ? 'Changes that day' : 'Guard'}</th>
      </tr></thead><tbody>${body}</tbody></table>`;
    el.innerHTML = campaignBarHtml() + guardBarHtml() + summaryHtml() + missing + table;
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
        const [sw, errs, cmds, spendDays] = await Promise.all([
          api(`ad_guard_switch?campaign_id=eq.${id}&select=rule_enabled`),
          api('ad_guard_log?action=eq.error&select=reason,created_at&order=id.desc&limit=1'),
          api(`ad_guard_campaign_commands?campaign_id=eq.${id}&select=want_status,created_at,done_at,result&order=id.desc&limit=1`).catch(() => []),
          api(`meta_spend_daily?campaign_id=eq.${id}&select=day,spend_usd&order=day.asc`).catch(() => null),
        ]);
        if (spendDays) state.calDays = Object.fromEntries(spendDays.filter((x) => Number(x.spend_usd) > 0).map((x) => [x.day, Number(x.spend_usd)]));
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
        sortBy(head.dataset.sort, e.shiftKey || e.ctrlKey);
        render(); return;
      }
      const tab = e.target.closest('[data-period]');
      if (tab) { setPeriod(tab.dataset.period); return; }
      const day = e.target.closest('button[data-day]');
      if (day) { setPeriod(day.dataset.day); return; }
      const month = e.target.closest('button[data-month]');
      if (month) { state.calMonth = month.dataset.month; render(); return; }
      if (e.target.closest('#agCalBtn')) {
        state.calOpen = !state.calOpen;
        state.calMonth = null;
        render(); return;
      }
      if (e.target.closest('#agHideOff')) {
        state.hideOff = !state.hideOff;
        localStorage.setItem(HIDE_OFF_KEY, state.hideOff ? '1' : '0');
        render(); return;
      }
      if (e.target.closest('#agMulti')) {
        if (state.multi) state.multi = false; else startMulti();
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
    setInterval(() => { if (!Object.keys(state.pending).length && !state.campBusy) refreshAll(); }, REFRESH_MS);
  });
})();
