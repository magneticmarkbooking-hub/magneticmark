/* Panel "Ad sets in Meta" i Autopilot (funkcja Supabase ad-guard, Marek 2026-12-04, do 2026-12-31 "Guard").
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
   Kalendarz: jeden dzien albo zakres dat ("2026-12-28..2027-01-03"), dzisiejszy dzien zawsze na zywo.
   Propozycje nad tabela: reguly w ad-rules.js, wyglad w proposals.js, przelacznik Autopilota w autopilot.js.
   Kazda decyzja (panel, zwykly przelacznik, zmiana budzetu, Autopilot) zapisuje sie w ad_proposals z rankingiem.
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
    wylaczony_auto: 'Paused by Autopilot',
    wylaczony_recznie: 'Paused manually',
    wlaczony_recznie: 'Turned on manually',
  };
  // Dzien z kalendarza: co sie stalo z reklama tego dnia (ad_guard_log), [opis, kolor jak guard]
  const DAY_ACTION = {
    stays: ['Keeps (has click)', 'zostaje'],
    auto_pause: ['Paused by Autopilot', 'wylaczony_auto'],
    auto_budget: ['Budget raised by Autopilot', 'zostaje'],
    manual_pause: ['Paused manually', 'wylaczony_recznie'],
    manual_activate: ['Turned on manually', 'wlaczony_recznie'],
    budget: ['Budget changed', 'czeka'],
  };
  // Kolumny do sortowania po kilku naraz i kierunek na start (1: od najmniejszych, -1: od najwiekszych)
  const DEFAULT_DIR = { rank: 1, europe: -1, budget: -1, spend: -1, clicks: -1, cpr: 1, listens: -1, cpl: 1, rate: -1, views: -1 };
  const COLUMN_LABEL = { rank: 'Rank', europe: 'Europe', budget: 'Budget/day', spend: 'Spend', clicks: 'Button clicks', cpr: 'Cost per click', listens: 'Listens 30 s+', cpl: 'Cost per listen', rate: 'Listen rate', views: 'Views' };
  const TZ = 'Europe/Warsaw';
  const DAY_MS = 24 * 3600 * 1000;
  const PAGE_ROWS = 1000;                    // Supabase oddaje najwyzej tyle wierszy naraz
  const RECENT_DAYS = 3;                     // tyle pelnych dni patrza wstecz propozycje
  const BULK_POLL_TRIES = 30;                // wylaczenie kilkudziesieciu reklam trwa do 2 minut
  const STALE_MS = 30 * 60 * 1000;           // starsze dane z Mety: bez propozycji
  const MANUAL_ACTIONS = ['manual_pause', 'manual_activate', 'budget'];   // zmiany Marka w ad_guard_log
  const SLUG = typeof RELEASE_SLUG !== 'undefined' ? RELEASE_SLUG : '';
  const COLLAPSE_KEY = 'mm_ag_collapsed_' + SLUG;
  const HIDE_OFF_KEY = 'mm_ag_hideoff_' + SLUG;
  const state = {
    rows: [], campaign: null, ruleEnabled: true, lastError: null, campCmd: null, campBusy: false,
    period: 'today', sortKey: 'spend', sortDir: -1, pending: {},
    multi: false, multiKeys: [], userSorted: false,
    hideOff: localStorage.getItem(HIDE_OFF_KEY) === '1',
    calOpen: false, calMonth: null, calDays: {}, dayData: {}, calRange: false, rangeStart: null,
    recent: null, keptToday: {}, decidedToday: false, autoDone: null, decisionsDay: null, decisionsKey: '', shownPlan: null, shownKey: '', ranks: {}, europe: () => null, budgetPlan: null,
    prop: { editing: false, picked: new Set(), raise: false, showStay: false, busy: false, message: '', auto: '' },
    collapsed: localStorage.getItem(COLLAPSE_KEY) === '1',
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const pctTxt = (a, b) => (b ? Math.round((a / b) * 100) + '%' : '—');
  const percent = (share) => (share == null ? '—' : Math.round(share * 100) + '%');
  const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
  const shortName = (name) => String(name || '').replace(/^.*? - (Standard|Broad) - /, '$1 ');
  const numberOf = (name) => (String(name || '').match(/ - (\d{2}) /) || [])[1] || '';
  const adOn = (r) => (r.ad_status || r.status) === 'ACTIVE';

  async function api(path, init) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, Object.assign({ headers: { apikey: SUPABASE_ANON_KEY, 'Content-Type': 'application/json' } }, init || {}));
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.status === 204 || res.status === 201 ? null : res.json();
  }

  async function apiPages(path) {
    const out = [];
    for (let offset = 0; ; offset += PAGE_ROWS) {
      const rows = await api(`${path}&limit=${PAGE_ROWS}&offset=${offset}`) || [];
      out.push(...rows);
      if (rows.length < PAGE_ROWS) return out;
    }
  }

  const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ });
  const dayOf = (iso) => dayFormat.format(new Date(iso));
  const todayKey = () => dayFormat.format(new Date());
  const hourNow = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date()));
  const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);
  const isDates = (period) => period !== 'today' && period !== 'total';
  // "2026-12-28" albo "2026-12-28..2027-01-03" z kalendarza
  function bounds(period) {
    const [from, to] = period.split('..');
    return { from, to: to || from };
  }
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  function periodLabel(period) {
    const { from, to } = bounds(period);
    return from === to ? dayLabel(from) : `${dayLabel(from)} to ${dayLabel(to)}`;
  }

  // Sesje podzielone na dni (czas polski), grupy per ad set liczone raz na okres (groupAdsets ze stats.js).
  let dayCache = { source: null, sessions: {}, groups: {} };
  function readSessions() {
    const source = window.MM_SESSIONS || [];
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
  }
  function sessionsBetween(from, to) {
    readSessions();
    return Object.keys(dayCache.sessions).filter((d) => d >= from && d <= to).flatMap((d) => dayCache.sessions[d]);
  }
  function groupsBetween(from, to) {
    if (!window.MM_SESSIONS || typeof groupAdsets !== 'function') return {};
    readSessions();
    const key = `${from}..${to}`;
    if (!dayCache.groups[key]) dayCache.groups[key] = Object.fromEntries(groupAdsets(sessionsBetween(from, to)).map((g) => [g.name, g]));
    return dayCache.groups[key];
  }

  // Odsluchy, wejscia i CTR z naszego pomiaru, z tego samego okresu co wydatek.
  function sessionStats(r) {
    const { from, to } = bounds(state.period === 'today' ? todayKey() : state.period);
    const groups = state.period === 'total' ? (window.MM_ADSET_GROUPS || {}) : groupsBetween(from, to);
    return groups[r.adset_id] || { views: 0, clicks: 0, opens: 0, listens: 0, mob: 0, quick: 0 };
  }

  function periodSpend(r) {
    if (state.period === 'today') return Number(r.spend_today);
    if (state.period === 'total') return Number(r.spend_total);
    if (spendUnknown()) return null;
    const data = state.dayData[state.period];
    return ((data && data.spend[r.adset_id]) || 0) + (hasToday(state.period) ? Number(r.spend_today) : 0);
  }
  const hasToday = (period) => bounds(period).from <= todayKey() && bounds(period).to >= todayKey();
  // Dni z kalendarza, dla ktorych nie ma jeszcze wydatku reklam (zapis co godzine, dzisiaj idzie na zywo).
  function missingDays() {
    const data = isDates(state.period) && state.dayData[state.period];
    if (!data) return [];
    const { from, to } = bounds(state.period);
    return Object.keys(state.calDays).filter((d) => d >= from && d <= to && d !== todayKey() && !data.days.has(d));
  }
  // Klikniecia obejmuja caly zakres, wiec przy brakujacym dniu koszt reklamy bylby za niski: pokazujemy kreske.
  const spendUnknown = () => missingDays().length > 0;

  function metrics(r) {
    const s = sessionStats(r);
    const spend = periodSpend(r);
    const clicks = Number(state.period === 'today' ? r.clicks_today : state.period === 'total' ? r.clicks_total : s.clicks);
    return {
      // klikniecie bez wydatku w tym okresie (np. spozniony klik po wylaczeniu) nie ma kosztu, nie jest za $0.00
      spend, clicks, cpr: clicks > 0 && spend > 0 ? spend / clicks : null,
      listens: s.listens, cpl: s.listens > 0 && spend > 0 ? spend / s.listens : null,
      views: s.views, budget: r.daily_budget == null ? null : Number(r.daily_budget),
      rank: state.ranks[r.adset_id] || null, europe: state.europe(r.adset_id),
      rate: s.clicks ? s.listens / s.clicks : null, ctr: pctTxt(s.clicks, s.views),
    };
  }

  const hiddenCount = () => state.rows.filter((r) => !adOn(r)).length;
  // Reklama w trakcie zmiany zostaje widoczna, zeby bylo widac "saving…".
  const visibleRows = () => state.rows.filter((r) => !state.hideOff || adOn(r) || state.pending[r.adset_id]);

  // Suma miejsc w wybranych kolumnach, w kierunku wybranym strzalka; brak wartosci to ostatnie miejsce.
  function combinedOrder(rows) {
    const values = rows.map(metrics);
    const placeOf = ({ key, dir }, i) => {
      const mine = values[i][key];
      if (mine == null) return rows.length;
      return 1 + values.filter((v) => v[key] != null && dir * (v[key] - mine) < 0).length;
    };
    return rows
      .map((row, i) => {
        const places = state.multiKeys.map((column) => placeOf(column, i));
        return { row, sum: places.reduce((a, b) => a + b, 0), first: places[0], spend: values[i].spend };
      })
      .sort((a, b) => a.sum - b.sum || a.first - b.first || b.spend - a.spend)
      .map((x) => x.row);
  }

  // Kolumna Rank (Marek 2026-12-29): ranking z wybranego okresu, wsrod reklam widocznych w tabeli, ktore wtedy wydaly
  // cokolwiek (RULES.rankMin).
  // Rubryka z propozycjami ma wlasny ranking (do dnia 3 od startu, od dnia 4 z ostatnich 3 pelnych dni), wiec
  // ogladanie starych dni nie zmienia propozycji, a numer w tabeli moze byc inny niz w rubryce.
  function periodRanks() {
    if (!window.MM_PROPOSALS || !window.MM_SESSIONS || spendUnknown()) return {};
    const ads = visibleRows().map((r) => Object.assign({ adset_id: r.adset_id }, metrics(r))).filter((ad) => ad.spend >= window.MM_PROPOSALS.RULES.rankMin);
    return Object.fromEntries(window.MM_PROPOSALS.withRanking(ads).map((ad) => [ad.adset_id, ad.rank]));
  }

  // Zdanie nad tabela, gdy wlaczone reklamy nie maja w tym okresie wydatku albo jest go za malo na pewny ranking.
  function rankNote() {
    if (!window.MM_PROPOSALS || !window.MM_SESSIONS || spendUnknown()) return '';
    const { rankMin, rankSteady } = window.MM_PROPOSALS.RULES;
    const running = visibleRows().filter(adOn).map((r) => Number(periodSpend(r) || 0));
    const without = running.filter((spend) => spend < rankMin).length;
    const early = running.some((spend) => spend >= rankMin && spend < rankSteady);
    const text = (without ? `No rank yet for ${without} of ${running.length} ads that are on: Meta shows no spend for them in the chosen period. ` : '')
      + (early ? `The rank is still early: under ${usd(rankSteady)} spent per ad it can change a lot.` : '');
    return text ? `<p class="agp-note">${text}</p>` : '';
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

  // Dzien kampanii: 1 = dzien startu, 0 i mniej = przed startem.
  function campaignDay() {
    return state.campaign ? Math.round((Date.parse(todayKey()) - Date.parse(String(state.campaign.day1).slice(0, 10))) / DAY_MS) + 1 : 0;
  }

  function autopilotBarHtml() {
    if (!state.campaign) return '';
    const updated = state.rows.reduce((m, r) => (r.updated_at > m ? r.updated_at : m), '');
    const err = state.lastError;
    return window.MM_AUTOPILOT.barHtml({
      on: state.ruleEnabled, day: campaignDay(), threshold: state.campaign.threshold_usd, lastRun: hhmm(updated),
      stale: !updated || Date.now() - Date.parse(updated) > 15 * 60 * 1000, done: state.autoDone, decided: state.decidedToday,
      error: err ? `${hhmm(err.created_at)}: ${err.reason}` : '',
    });
  }

  function summaryHtml() {
    const count = (g) => state.rows.filter((r) => r.guard === g).length;
    const on = state.rows.filter(adOn).length;
    let spend = 0, clicks = 0, listens = 0;
    state.rows.forEach((r) => { const m = metrics(r); spend += m.spend; clicks += m.clicks; listens += m.listens; });
    if (spendUnknown()) {   // suma kampanii z Mety jest znana takze dla brakujacych dni
      const { from, to } = bounds(state.period);
      spend = Object.keys(state.calDays).filter((d) => d >= from && d <= to && d !== todayKey()).reduce((s, d) => s + state.calDays[d], 0)
        + (hasToday(state.period) ? state.rows.reduce((s, r) => s + Number(r.spend_today), 0) : 0);
    }
    const c = state.campaign;
    const day1 = c ? `Autopilot on day 1: ${esc(c.day1)} from ${esc(String(c.start_time).slice(0, 5))}, an ad is paused at ${usd(c.threshold_usd)} with no button click.` : '';
    return `<div class="ag-summary">
      <span class="ag-chip">Ads on <b>${on}</b>/${state.rows.length}</span>
      <span class="ag-chip ag-keep">Keeps <b>${count('zostaje')}</b></span>
      <span class="ag-chip ag-auto">Paused by Autopilot <b>${count('wylaczony_auto')}</b></span>
      <span class="ag-chip">Waiting <b>${count('czeka')}</b></span>
      <span class="ag-chip">Spend <b>${usd(spend)}</b></span>
      <span class="ag-chip">Button clicks <b>${clicks}</b></span>
      <span class="ag-chip">Cost per click <b>${clicks && spend ? usd(spend / clicks) : '—'}</b></span>
      <span class="ag-chip">Listens 30 s+ <b>${listens}</b></span>
      <span class="ag-chip">Cost per listen <b>${listens && spend ? usd(spend / listens) : '—'}</b></span>
      <span class="ag-chip">From Europe <b>${percent(state.europe())}</b></span>
    </div>
    <p class="panel-foot">${day1} All numbers follow the chosen period (Today, Since start or dates from the calendar); a visit counts on the day of its click. Meta spend lags 5 to 15 minutes. Rank compares the ads shown in the table that spent anything in that period: listens and clicks for the same money. Europe is the share of people from Europe among those who clicked the button. Click a header to sort, a budget to change it, an ad to see its trend.</p>`;
  }

  // Pasek nad tabela: chowanie wylaczonych i sortowanie po kilku kolumnach.
  function toolsHtml() {
    const off = hiddenCount();
    const picked = state.multiKeys.map((c, i) => `<span class="ag-sortchip"><button type="button" data-sortflip="${c.key}" title="Flip the direction">${i + 1}. ${esc(COLUMN_LABEL[c.key])} <b>${c.dir < 0 ? '▼' : '▲'}</b></button><button type="button" data-sortdrop="${c.key}" aria-label="Remove ${esc(COLUMN_LABEL[c.key])} from sorting">×</button></span>`).join('');
    const hint = !state.multi ? '' : picked ? '▲ lowest first, ▼ highest first. Click to flip.' : 'Click the column headers you want to combine, for example Cost per click and Listens 30 s+.';
    return `<div class="ag-tools">
      <button class="ag-tab${state.hideOff ? ' active' : ''}" id="agHideOff" type="button" aria-pressed="${state.hideOff}">${state.hideOff ? 'Show' : 'Hide'} turned off ads (${off})</button>
      <button class="ag-tab${state.multi ? ' active' : ''}" id="agMulti" type="button" aria-pressed="${state.multi}">Sort by several columns</button>
      ${state.multi ? picked : ''}${hint ? `<span class="ag-hint">${hint}</span>` : ''}</div>`;
  }

  function th(key, label, cls) {
    const extra = cls ? ' ' + cls : '';
    if (state.multi) {
      if (!DEFAULT_DIR[key]) return `<th class="${extra.trim()}">${label}</th>`;
      const place = state.multiKeys.findIndex((c) => c.key === key);
      const mark = place < 0 ? '' : ` <span class="ag-order">${place + 1}${state.multiKeys[place].dir < 0 ? '▼' : '▲'}</span>`;
      return `<th class="ag-sort${extra}${place < 0 ? '' : ' ag-picked'}" data-sort="${key}">${label}${mark}</th>`;
    }
    const arrow = state.sortKey === key ? (state.sortDir < 0 ? ' ▼' : ' ▲') : '';
    return `<th class="ag-sort${extra}" data-sort="${key}">${label}${arrow}</th>`;
  }

  // Kolumna Autopilot: teraz albo (daty z kalendarza) ostatnia zmiana z tych dni, reszta zmian w podpowiedzi.
  function guardInfo(r) {
    if (!isDates(state.period)) {
      return { guard: r.guard, label: GUARD_LABEL[r.guard] || r.guard, when: r.guard_at && r.guard !== 'czeka' ? hhmm(r.guard_at) : '', title: '' };
    }
    const data = state.dayData[state.period];
    const events = ((data && data.log[r.adset_id]) || []).filter((e) => DAY_ACTION[e.action]);
    const last = events[events.length - 1];
    if (!last) return { guard: 'czeka', label: 'No change', when: '', title: '' };
    const [label, guard] = DAY_ACTION[last.action];
    const { from, to } = bounds(state.period);
    const stamp = (iso) => (from === to ? hhmm(iso) : `${dayLabel(dayOf(iso))} ${hhmm(iso)}`);
    return { guard, label, when: stamp(last.created_at), title: events.map((e) => `${stamp(e.created_at)} ${DAY_ACTION[e.action][0]}`).join(', ') };
  }

  // ---------- kalendarz ----------

  // Dni do wyboru: z wydatkiem w Mecie i dzisiaj. Klikniecia tylko z reklam tej tabeli.
  function calendarDays() {
    const ids = new Set(state.rows.map((r) => r.adset_id));
    const days = {};
    Object.keys(state.calDays).forEach((day) => {
      const clicks = Object.values(groupsBetween(day, day)).reduce((s, g) => s + (ids.has(g.name) ? g.clicks : 0), 0);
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
    const chosen = state.period === 'total' ? {} : bounds(state.period === 'today' ? todayKey() : state.period);
    return window.MM_CALENDAR.html({ days: calendarDays(), from: chosen.from, to: chosen.to, month: state.calMonth, range: state.calRange, rangeStart: state.rangeStart });
  }

  function renderPeriod() {
    document.querySelectorAll('#agPanel [data-period]').forEach((b) => b.classList.toggle('active', b.dataset.period === state.period));
    const btn = document.getElementById('agCalBtn');
    if (btn) {
      btn.classList.toggle('active', isDates(state.period));
      btn.setAttribute('aria-expanded', String(state.calOpen));
      btn.textContent = `📅 ${isDates(state.period) ? periodLabel(state.period) : 'Calendar'}`;
    }
    const cal = document.getElementById('agCal');
    if (cal) {
      cal.hidden = !state.calOpen;
      cal.innerHTML = state.calOpen ? calendarHtml() : '';
    }
  }

  async function loadDates(period) {
    const { from, to } = bounds(period);
    const logFrom = new Date(Date.parse(from + 'T00:00:00Z') - DAY_MS).toISOString();
    const logTo = new Date(Date.parse(to + 'T00:00:00Z') + 2 * DAY_MS).toISOString();
    const [spendRows, logRows] = await Promise.all([
      apiPages(`ad_spend_daily?release_slug=eq.${encodeURIComponent(SLUG)}&day=gte.${from}&day=lte.${to}&select=adset_id,day,spend&order=day.asc,adset_id.asc`),
      // dziennik jest dodatkiem: bez niego dzien i tak ma wydatek i klikniecia
      apiPages(`ad_guard_log?created_at=gte.${logFrom}&created_at=lt.${logTo}&action=neq.error&select=adset_id,action,created_at&order=id.asc`).catch(() => []),
    ]);
    const spend = {}, days = new Set(), log = {};
    spendRows.filter((x) => x.day !== todayKey()).forEach((x) => {
      spend[x.adset_id] = (spend[x.adset_id] || 0) + Number(x.spend);
      days.add(x.day);
    });
    logRows.filter((e) => dayOf(e.created_at) >= from && dayOf(e.created_at) <= to).forEach((e) => { (log[e.adset_id] = log[e.adset_id] || []).push(e); });
    return { spend, days, log };
  }

  // Zakres: pierwsze klikniecie to poczatek (od razu go widac), drugie to koniec.
  function pickDay(day) {
    if (!state.calRange) return setPeriod(day);
    if (!state.rangeStart) {
      state.rangeStart = day;
      return setPeriod(day);
    }
    const [from, to] = [state.rangeStart, day].sort();
    state.rangeStart = null;
    return setPeriod(from === to ? from : `${from}..${to}`);
  }

  async function setPeriod(period) {
    const next = period === todayKey() ? 'today' : period;
    const previous = state.period;
    state.period = next;
    render();
    if (!isDates(next)) return;
    try {
      state.dayData[next] = await loadDates(next);   // zawsze swieze, zapamietane daty widac w trakcie
    } catch (err) {
      if (state.dayData[next] || state.period !== next) return;
      state.period = isDates(previous) && !state.dayData[previous] ? 'today' : previous;
      window.alert('Could not load these dates. Try again in a moment.');
    }
    render();
  }

  // Co minute: Meta i klikniecia (load), nowe zdarzenia strony (stats.js) i wybrany dzien z kalendarza.
  async function refreshAll() {
    const dates = isDates(state.period) ? state.period : null;
    await Promise.all([
      typeof refreshStats === 'function' ? refreshStats().catch(() => {}) : null,
      dates ? loadDates(dates).then((data) => { state.dayData[dates] = data; }).catch(() => {}) : null,
    ]);
    await load();
  }

  function sortBy(key, additive) {
    if (additive && !state.multi) startMulti();
    if (state.multi) {
      if (!DEFAULT_DIR[key]) return;
      // kolejne klikniecia w naglowek: wybierz, odwroc kierunek, usun
      const column = state.multiKeys.find((c) => c.key === key);
      if (!column) state.multiKeys = state.multiKeys.concat({ key, dir: DEFAULT_DIR[key], flipped: false });
      else if (!column.flipped) flipColumn(key);
      else dropColumn(key);
      return;
    }
    state.sortDir = state.sortKey === key ? -state.sortDir : (key === 'name' || key === 'rank' ? 1 : -1);
    state.sortKey = key;
    state.userSorted = true;
  }

  function flipColumn(key) {
    state.multiKeys = state.multiKeys.map((c) => (c.key === key ? { key, dir: -c.dir, flipped: true } : c));
  }
  function dropColumn(key) {
    state.multiKeys = state.multiKeys.filter((c) => c.key !== key);
  }

  // Kolumna wybrana wczesniej zostaje jako pierwsza, ze swoim kierunkiem.
  function startMulti() {
    state.multi = true;
    state.multiKeys = state.userSorted && DEFAULT_DIR[state.sortKey] ? [{ key: state.sortKey, dir: state.sortDir, flipped: false }] : [];
  }

  // ---------- propozycje wylaczenia (proposals.js) ----------

  // Udzial Europy wsrod osob, ktore kliknely przycisk i maja znany kraj; bez ID: wszystkie reklamy razem.
  function europeShare(sessions) {
    const seen = {}, all = { all: 0, europe: 0 };
    const ids = new Set(state.rows.map((r) => r.adset_id));
    sessions.forEach((s) => {
      if (!s.click || !s.country || !ids.has(s.adset)) return;
      const europe = window.MM_PROPOSALS.EUROPE.has(s.country) ? 1 : 0;
      [seen[s.adset] = seen[s.adset] || { all: 0, europe: 0 }, all].forEach((x) => { x.all++; x.europe += europe; });
    });
    const share = (x) => (x && x.all ? x.europe / x.all : null);
    return (id) => share(id ? seen[id] : all);
  }
  function periodEurope() {
    if (!window.MM_SESSIONS || !window.MM_PROPOSALS) return () => null;
    if (state.period === 'total') return europeShare(window.MM_SESSIONS);
    const { from, to } = bounds(state.period === 'today' ? todayKey() : state.period);
    return europeShare(sessionsBetween(from, to));
  }

  // ---------- plan budzetu (budget.js) ----------

  function budgetPlan() {
    const saved = state.budgetPlan || {}, base = window.MM_BUDGET.DEFAULTS;
    return { total: Number(saved.total_usd || base.total), days: Number(saved.days || base.days) };
  }
  function budgetState() {
    if (!window.MM_BUDGET || !state.campaign) return null;
    const running = state.campaign.meta_status === 'ACTIVE' ? state.rows.filter((r) => adOn(r) && r.status === 'ACTIVE') : [];
    return window.MM_BUDGET.plan(Object.assign(budgetPlan(), {
      day1: String(state.campaign.day1).slice(0, 10), today: todayKey(), spent: state.rows.reduce((s, r) => s + Number(r.spend_total), 0),
      ads: running.map((r) => ({ budget: Number(r.daily_budget || 0), spentToday: Number(r.spend_today) })),
    }));
  }
  function budgetHtml() {
    const now = budgetState();
    return now ? window.MM_BUDGET.html(now) : '';
  }
  async function changePlan(field) {
    const now = budgetPlan(), isDays = field === 'days';
    const typed = window.prompt(isDays ? 'How many days should the budget last (1 to 120)?' : 'Planned amount for the whole campaign in USD:', isDays ? now.days : now.total);
    if (typed == null) return;
    const value = Number(String(typed).replace(',', '.'));
    if (!(value >= 1 && value <= (isDays ? 120 : 100000)) || (isDays && !Number.isInteger(value))) { window.alert(isDays ? 'Type a whole number from 1 to 120.' : 'Type an amount from 1 to 100000.'); return; }
    const row = { campaign_id: state.campaign.campaign_id, total_usd: isDays ? now.total : value, days: isDays ? value : now.days, updated_at: new Date().toISOString() };
    try { await api('ad_budget_plan', { method: 'POST', body: JSON.stringify(row) }); } catch (err) { window.alert('Could not save the plan. Try again.'); }
    await load();
  }

  // Plan na teraz albo null, gdy kampania stoi, dane sa stare albo jeszcze nie wczytane.
  function proposalPlan() {
    const c = state.campaign;
    const live = state.rows.filter((r) => r.ad_id && r.ad_status === 'ACTIVE' && r.status === 'ACTIVE');
    if (!window.MM_PROPOSALS || !window.MM_SESSIONS || !state.recent || !c || c.meta_status !== 'ACTIVE' || !live.length) return null;
    const updated = Math.max(...live.map((r) => Date.parse(r.updated_at) || 0));
    if (Date.now() - updated > STALE_MS) return null;
    const today = todayKey(), first = String(c.day1).slice(0, 10);
    const day = campaignDay();
    // bez dzisiejszych decyzji Marka nie ma propozycji, inaczej ta sama moglaby wrocic drugi raz
    if (day < 1 || state.decisionsDay !== today) return null;
    const dates = [];
    for (let n = RECENT_DAYS; n >= 1; n--) dates.push(isoDay(Date.parse(today) - n * DAY_MS));
    const share = europeShare(window.MM_SESSIONS), totals = window.MM_ADSET_GROUPS || {}, lastClick = {};
    window.MM_SESSIONS.forEach((s) => { if (s.clickAt && !(lastClick[s.adset] > s.clickAt)) lastClick[s.adset] = s.clickAt; });
    const measured = (group) => ({ clicks: group ? group.clicks : 0, listens: group ? group.listens : 0 });
    const ads = live.map((r) => {
      const id = r.adset_id;
      return {
        adset_id: id, label: shortName(r.name), nn: numberOf(r.name), budget: Number(r.daily_budget || 0),
        spend: Number(r.spend_total), clicks: Number(r.clicks_total), listens: measured(totals[id]).listens, europe: share(id),
        quiet: lastClick[id] ? (Date.now() - Date.parse(lastClick[id])) / 60000 : null,
        today: { spend: Number(r.spend_today), clicks: Number(r.clicks_today), listens: measured(groupsBetween(today, today)[id]).listens },
        days: dates.filter((d) => d >= first).map((d) => Object.assign({ spend: (state.recent[d] || {})[id] || 0 }, measured(groupsBetween(d, d)[id]))),
      };
    });
    const totalSpend = state.rows.reduce((s, r) => s + Number(r.spend_total), 0);
    // potrzebny tylko w dniu 2: wszystko, co kampania wydala przed dzisiaj
    const day1Spend = totalSpend - state.rows.reduce((s, r) => s + Number(r.spend_today), 0);
    const budget = budgetPlan(), pace = budgetState();
    return window.MM_PROPOSALS.plan({
      day, hour: hourNow(), ads, totalSpend, day1Spend, spentToday: totalSpend - day1Spend, pace: pace ? pace.even : null,
      kept: state.keptToday, decidedToday: state.decidedToday, planDays: budget.days, planTotal: budget.total,
    });
  }

  // Marek zatwierdza dokladnie to, co widzi: w trakcie edycji i zapisu plan sie nie zmienia.
  function proposalHtml() {
    const frozen = (state.prop.editing || state.prop.busy) && state.shownPlan;
    if (!frozen) { state.shownPlan = proposalPlan(); state.shownKey = state.decisionsKey; }
    state.prop.auto = window.MM_AUTOPILOT.proposalNote({ on: state.ruleEnabled, day: campaignDay(), hour: hourNow(), plan: state.shownPlan, decided: state.decidedToday });
    return state.shownPlan ? window.MM_PROPOSALS.html(state.shownPlan, state.prop) : '';
  }

  // Reklama w zapisie decyzji: numer w rankingu i liczby z tej chwili, z tego uczy sie bot.
  const brief = ({ adset_id, label, code, rank, score, budget, spend, clicks, listens, europe }) => ({ adset_id, label, code, rank, score, budget, spend, clicks, listens, europe });
  // Zapis decyzji to nauka na pozniej: gdy sie nie uda, zmiana w Mecie i tak idzie. true = zapisane.
  function saveDecision(plan, fields) {
    const record = Object.assign({
      release_slug: SLUG, campaign_id: state.campaign.campaign_id, campaign_day: campaignDay(),
      proposed: plan ? plan.off.map(brief) : [], ranking: plan ? plan.off.concat(plan.stay).map(brief) : [],
    }, fields);
    return api('ad_proposals', { method: 'POST', body: JSON.stringify(record) }).then(() => true, () => false);
  }

  // Dzisiejsze decyzje: zapisy w ad_proposals i zmiany Marka z dziennika. key zmienia sie z kazda nowa.
  // Worker nie przepuszcza filtra in.(...), dlatego rodzaj zmiany wybieramy tutaj.
  async function loadDecisions() {
    const id = encodeURIComponent(state.campaign.campaign_id), from = new Date(Date.now() - 2 * DAY_MS).toISOString();
    const [saved, manual] = await Promise.all([
      api(`ad_proposals?campaign_id=eq.${id}&created_at=gte.${from}&select=id,kept,created_at,source,turned_off,budgets,result&order=id.asc`),
      apiPages(`ad_guard_log?created_at=gte.${from}&action=neq.error&select=id,adset_id,action,created_at&order=id.asc`),
    ]);
    const isToday = (x) => dayOf(x.created_at) === todayKey(), ids = new Set(state.rows.map((r) => r.adset_id));
    const today = saved.filter(isToday), changes = manual.filter((x) => MANUAL_ACTIONS.includes(x.action) && isToday(x) && ids.has(x.adset_id));
    return { today, changes, key: [todayKey(), today.length, changes.length].join(' ') };
  }

  function decisionQuestion(plan, chosen, raise) {
    const before = plan.budgetBefore, after = before - chosen.reduce((s, ad) => s + ad.budget, 0) + (raise ? raise.to - raise.from : 0);
    const off = chosen.length ? `Turn OFF ${chosen.length} ${chosen.length === 1 ? 'ad' : 'ads'}:\n${chosen.map((ad) => ad.label).join('\n')}\n\n` : '';
    const up = raise ? `Raise the budget of ${raise.label} from ${usd(raise.from)} to ${usd(raise.to)} a day.\n\n` : '';
    return `${off}${up}Daily budget: ${usd(before)} to ${usd(after)}. OK?`;
  }

  async function decide(ids, withRaise) {
    const plan = state.shownPlan;
    if (!plan || state.prop.busy) return;
    const chosen = plan.off.concat(plan.stay).filter((ad) => ids.has(ad.adset_id));
    const kept = Object.fromEntries(plan.off.filter((ad) => !ids.has(ad.adset_id)).map((ad) => [ad.adset_id, ad.code]));
    const raise = withRaise && plan.raise && !ids.has(plan.raise.adset_id) ? plan.raise : null;
    if ((chosen.length || raise) && !window.confirm(decisionQuestion(plan, chosen, raise))) return;
    // lista mogla sie zestarzec w trakcie edycji albo pytania: Autopilot lub inne okno juz cos zmienilo
    const shownKey = state.shownKey, fresh = await loadDecisions().catch(() => null);
    if (!fresh || fresh.key !== shownKey) {
      Object.assign(state.prop, { editing: false, message: fresh ? 'Nothing was changed: something else was decided in the meantime. Check the new list.' : 'Nothing was changed: could not check today\'s decisions. Try again.' });
      await load();
      return;
    }
    const touched = chosen.map((ad) => ad.adset_id).concat(raise ? raise.adset_id : []);
    Object.assign(state.prop, { editing: false, busy: true, message: '' });
    touched.forEach((id) => { state.pending[id] = true; });
    render();
    let message = '';
    try {
      if (chosen.length) await api('ad_guard_commands', { method: 'POST', body: JSON.stringify(chosen.map((ad) => ({ adset_id: ad.adset_id, want_status: 'PAUSED' }))) });
      const saved = await saveDecision(plan, {
        turned_off: chosen.map((ad) => ad.adset_id), kept, budgets: raise ? [{ adset_id: raise.adset_id, from: raise.from, to: raise.to }] : [],
        changed: chosen.length !== plan.off.length || Object.keys(kept).length > 0 || !!plan.raise !== !!raise,
      });
      if (saved) { Object.assign(state.keptToday, kept); state.decidedToday = true; }
      const result = chosen.length ? await waitUntilOff(chosen) : { left: 0, text: '' };
      message = result.text + (raise ? await raiseBudget(raise, result.left) : '');
      if (!message) message = saved ? 'Saved: nothing changes today.' : 'Could not save your choice. Nothing was changed, try again.';
    } catch (err) {
      message = 'Could not finish the changes. Check the table and try again.';
    }
    touched.forEach((id) => { delete state.pending[id]; });
    Object.assign(state.prop, { busy: false, message });
    await load();
  }

  async function waitUntilOff(chosen) {
    let left = chosen;
    for (let i = 0; i < BULK_POLL_TRIES && left.length; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const rows = await api(`ad_guard_adsets?release_slug=eq.${encodeURIComponent(SLUG)}&select=adset_id,ad_status`).catch(() => null);
      if (!rows) continue;
      const paused = new Set(rows.filter((r) => r.ad_status === 'PAUSED').map((r) => r.adset_id));
      left = chosen.filter((ad) => !paused.has(ad.adset_id));
    }
    const done = chosen.length - left.length;
    return { left: left.length, text: left.length ? `${done} of ${chosen.length} ads are off. Still on: ${left.map((ad) => ad.label).join(', ')}. If they are still on in 5 minutes, use their switches.`
      : `Done: ${done} ${done === 1 ? 'ad' : 'ads'} turned off.` };
  }

  // Budzet idzie w gore dopiero, gdy wylaczane reklamy sa juz wylaczone, zeby dzienna kwota nie urosla.
  async function raiseBudget(raise, stillOn) {
    const cents = Math.round(raise.to * 100), path = `ad_guard_adsets?adset_id=eq.${encodeURIComponent(raise.adset_id)}&select=daily_budget`;
    if (stillOn) return ` The budget of ${raise.label} was not raised.`;
    const now = (await api(path) || [])[0];
    if (!now || Math.round(Number(now.daily_budget) * 100) !== Math.round(raise.from * 100)) return ` The budget of ${raise.label} was not raised, because it changed in the meantime.`;
    await api('ad_guard_commands', { method: 'POST', body: JSON.stringify([{ adset_id: raise.adset_id, daily_budget_cents: cents }]) });
    for (let i = 0; i < POLL_TRIES; i++) {
      await new Promise((r) => setTimeout(r, POLL_MS));
      const fresh = (await api(path).catch(() => []) || [])[0];
      if (fresh && Math.round(Number(fresh.daily_budget) * 100) === cents) return ` ${raise.label} now has ${usd(raise.to)} a day.`;
    }
    return ` No answer yet about the budget of ${raise.label}, check the table in 5 minutes.`;
  }

  // Klikniecia w rubryce z propozycjami; true, gdy klikniecie bylo tutaj.
  function proposalClick(target) {
    const hit = (id) => target.closest('#' + id);
    if (hit('agpApprove')) decide(new Set(state.shownPlan.off.map((ad) => ad.adset_id)), true);
    else if (hit('agpSave')) decide(new Set(state.prop.picked), state.prop.raise);
    else if (hit('agpEdit')) Object.assign(state.prop, { editing: true, message: '', raise: !!state.shownPlan.raise, picked: new Set(state.shownPlan.off.map((ad) => ad.adset_id)) });
    else if (hit('agpCancel')) state.prop.editing = false;
    else if (hit('agpStay')) state.prop.showStay = !state.prop.showStay;
    else return false;
    render();
    return true;
  }

  function proposalPick(input) {
    if (input.id === 'agpRaise') state.prop.raise = input.checked;
    else if (input.checked) state.prop.picked.add(input.dataset.propose); else state.prop.picked.delete(input.dataset.propose);
    const save = document.getElementById('agpSave');
    if (save) save.textContent = window.MM_PROPOSALS.saveLabel(state.prop.picked.size, state.prop.raise);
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
      <td class="ag-rank" title="Ranking of the ads in this table for the chosen period: the most listens at the lowest cost, #1 is the best.">${m.rank ? '#' + m.rank : '—'}</td>
      <td>${thumb}</td>
      <td class="ag-left"><button type="button" class="ag-name" aria-haspopup="dialog">${esc(shortName(r.name))}</button><br><small>${esc(r.ad_effective_status || r.effective_status || '')}</small></td>
      <td><button class="ag-budget" data-budget="${esc(r.adset_id)}" title="Change daily budget" ${busy ? 'disabled' : ''}>${m.budget == null ? '—' : usd(m.budget)}</button></td>
      <td>${m.spend == null ? '—' : usd(m.spend)}</td><td>${m.clicks}</td><td>${m.cpr == null ? '—' : usd(m.cpr)}</td>
      <td class="col-key">${m.listens}</td><td>${m.cpl == null ? '—' : usd(m.cpl)}</td>
      <td>${percent(m.rate)}</td><td>${percent(m.europe)}</td>
      <td>${m.views}</td><td>${m.ctr}</td>
      <td class="ag-left"${g.title ? ` title="${esc(g.title)}"` : ''}><span class="ag-pill">${esc(g.label)}</span>${when}</td></tr>`;
  }

  function render() {
    const el = document.getElementById('agTable');
    if (!el) return;
    const toggle = document.getElementById('agCollapse');
    if (toggle) toggle.textContent = state.collapsed ? 'Show ads ▾' : 'Hide ads ▴';
    renderPeriod();
    if (!state.rows.length) { el.innerHTML = campaignBarHtml() + autopilotBarHtml() + '<p class="empty-state">No Meta data yet. This table updates every 5 minutes.</p>'; return; }
    state.europe = periodEurope();
    const top = campaignBarHtml() + budgetHtml() + autopilotBarHtml() + proposalHtml();
    const dates = isDates(state.period);
    if (dates && !state.dayData[state.period]) { el.innerHTML = top + `<p class="empty-state">Loading ${esc(periodLabel(state.period))}…</p>`; return; }
    const unsaved = missingDays();
    const missing = unsaved.length ? `<p class="empty-state">Spend per ad is not saved yet for ${esc(unsaved.map(dayLabel).join(', '))}. It updates every 30 minutes.</p>` : '';
    const changes = !dates ? 'Autopilot' : state.period.includes('..') ? 'Changes in these days' : 'Changes that day';
    state.ranks = periodRanks();
    const rows = sortedRows();
    const body = rows.length ? rows.map(rowHtml).join('') : '<tr><td colspan="15" class="empty-state">All ads are turned off. Click "Show turned off ads" to see them.</td></tr>';
    const table = state.collapsed ? '' : `${toolsHtml()}${rankNote()}<table class="adset-table ag-table"><thead><tr>
      ${th('on', dates ? 'Ad on now' : 'Ad on')}${th('rank', 'Rank')}<th></th>${th('name', 'Ad set', 'ag-left')}${th('budget', 'Budget/day')}${th('spend', 'Spend')}${th('clicks', 'Button clicks')}${th('cpr', 'Cost per click')}
      ${th('listens', 'Listens 30 s+', 'col-key')}${th('cpl', 'Cost per listen')}${th('rate', 'Listen rate')}${th('europe', 'Europe')}${th('views', 'Views')}<th>CTR</th><th class="ag-left">${changes}</th>
      </tr></thead><tbody>${body}</tbody></table>`;
    el.innerHTML = top + summaryHtml() + missing + table;
    document.dispatchEvent(new Event('mm-ag-render'));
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
      // zaraz po polnocy, przed pierwszym przebiegiem automatu, "today" w bazie to jeszcze wczoraj
      state.rows = (rows || []).map((r) => (r.updated_at && dayOf(r.updated_at) !== todayKey() ? Object.assign({}, r, { spend_today: 0, clicks_today: 0 }) : r));
      state.campaign = (camps || [])[0] || null;
      if (state.campaign) {
        const id = encodeURIComponent(state.campaign.campaign_id);
        const recentFrom = isoDay(Date.parse(todayKey()) - RECENT_DAYS * DAY_MS);
        const [sw, errs, cmds, spendDays, recent, decisions, plans] = await Promise.all([
          api(`ad_guard_switch?campaign_id=eq.${id}&select=rule_enabled`),
          api('ad_guard_log?action=eq.error&select=reason,created_at&order=id.desc&limit=1'),
          api(`ad_guard_campaign_commands?campaign_id=eq.${id}&select=want_status,created_at,done_at,result&order=id.desc&limit=1`).catch(() => []),
          api(`meta_spend_daily?campaign_id=eq.${id}&select=day,spend_usd&order=day.asc`).catch(() => null),
          apiPages(`ad_spend_daily?campaign_id=eq.${id}&day=gte.${recentFrom}&select=adset_id,day,spend&order=day.asc,adset_id.asc`).catch(() => null),
          loadDecisions().catch(() => null),
          api(`ad_budget_plan?campaign_id=eq.${id}&select=total_usd,days`).catch(() => null),
        ]);
        if (plans) state.budgetPlan = plans[0] || null;
        if (recent) {
          state.recent = {};
          recent.forEach((x) => { (state.recent[x.day] = state.recent[x.day] || {})[x.adset_id] = Number(x.spend); });
        }
        if (decisions) {
          const { today, changes, key } = decisions;
          state.decisionsKey = key;
          state.keptToday = Object.assign({}, ...today.map((x) => x.kept));
          state.autoDone = today.filter((x) => x.source === 'autopilot').pop() || null;
          // zmiana zwyklym przelacznikiem albo budzetu to tez decyzja na dzis
          state.decidedToday = today.length > 0 || changes.length > 0;
          state.decisionsDay = todayKey();
        }
        if (spendDays) state.calDays = Object.fromEntries(spendDays.filter((x) => Number(x.spend_usd) > 0).map((x) => [x.day, Number(x.spend_usd)]));
        state.campCmd = (cmds || [])[0] || null;
        state.ruleEnabled = !(sw && sw[0] && sw[0].rule_enabled === false);   // bez wiersza wlaczony, tak samo na serwerze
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

  // record: co zapisac jako decyzje Marka, razem z rankingiem sprzed zmiany
  async function sendCommand(row, body, done, record) {
    const plan = state.shownPlan;
    state.pending[row.adset_id] = true; render();
    try {
      await api('ad_guard_commands', { method: 'POST', body: JSON.stringify(Object.assign({ adset_id: row.adset_id }, body)) });
      for (let i = 0; i < POLL_TRIES; i++) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const fresh = await api(`ad_guard_adsets?adset_id=eq.${encodeURIComponent(row.adset_id)}&select=*`);
        if (fresh && fresh[0] && done(fresh[0])) {
          await saveDecision(plan, Object.assign({ source: 'manual', changed: true }, record));
          break;
        }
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
    sendCommand(row, { want_status: want }, (f) => f.ad_status === want, { [want === 'PAUSED' ? 'turned_off' : 'turned_on']: [row.adset_id] });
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
    sendCommand(row, { daily_budget_cents: cents }, (f) => Math.round(Number(f.daily_budget) * 100) === cents,
      { budgets: [{ adset_id: row.adset_id, from: row.daily_budget == null ? null : Number(row.daily_budget), to: cents / 100 }] });
  }

  // Wlaczenie albo wylaczenie calej kampanii w Mecie (Marek klika, funkcja ad-guard wykonuje).
  async function toggleCampaign(input) {
    const c = state.campaign;
    if (!c || state.campBusy) { input.checked = !input.checked; return; }
    const want = input.checked ? 'ACTIVE' : 'PAUSED';
    const lb = liveBudget();
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
    const early = today < String(c.day1)
      ? `\n\nDay 1 is ${c.day1}. Before ${c.day1} ${String(c.start_time).slice(0, 5)} Autopilot does not pause anything.` : '';
    const auto = state.ruleEnabled ? `\n\nAutopilot is ON and decides by itself. ${window.MM_AUTOPILOT.RULE_TEXT} To decide yourself, turn it off.` : '\n\nAutopilot is OFF: nothing is paused by itself, also on day 1.';
    const msg = want === 'ACTIVE'
      ? `Turn ON the whole campaign?\n\n${lb.ads} ads are on, daily budget up to ${usd(lb.budget)}. They start spending as soon as Meta approves them.${early}${auto}`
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
        if (i === POLL_TRIES - 1) failed = 'no answer yet, check again in a minute';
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
    if (!window.confirm(window.MM_AUTOPILOT.confirmText(on, { day: campaignDay(), hour: hourNow() }))) { input.checked = !on; return; }
    try {
      await api('ad_guard_switch', { method: 'POST', body: JSON.stringify({ campaign_id: state.campaign.campaign_id, rule_enabled: on, updated_at: new Date().toISOString() }) });
    } catch (err) { window.alert('Could not change Autopilot. Try again.'); }
    await load();
  }

  // Dla okienka z trendem reklamy (trend.js).
  window.MM_AG = {
    api, label: (r) => shortName(r.name), number: (r) => numberOf(r.name), today: todayKey,
    row: (id) => state.rows.find((r) => r.adset_id === id), groups: (day) => groupsBetween(day, day),
    firstDay: () => (state.campaign ? String(state.campaign.day1).slice(0, 10) : null),
    totals: () => {   // od startu, tylko reklamy, te same liczby co "Since start"
      if (!state.rows.length) return null;
      const sum = (read) => state.rows.reduce((s, r) => s + Number(read(r) || 0), 0), groups = window.MM_ADSET_GROUPS || {};
      return { spend: sum((r) => r.spend_total), today: sum((r) => r.spend_today), clicks: sum((r) => r.clicks_total), listens: sum((r) => (groups[r.adset_id] || {}).listens) };
    },
  };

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
      if (day) { pickDay(day.dataset.day); return; }
      const mode = e.target.closest('button[data-calmode]');
      if (mode) { state.calRange = mode.dataset.calmode === 'range'; state.rangeStart = null; render(); return; }
      if (proposalClick(e.target)) return;
      const flip = e.target.closest('button[data-sortflip]');
      if (flip) { flipColumn(flip.dataset.sortflip); render(); return; }
      const drop = e.target.closest('button[data-sortdrop]');
      if (drop) { dropColumn(drop.dataset.sortdrop); render(); return; }
      const month = e.target.closest('button[data-month]');
      if (month) { state.calMonth = month.dataset.month; render(); return; }
      if (e.target.closest('#agCalBtn')) {
        state.calOpen = !state.calOpen;
        state.calMonth = null;
        state.rangeStart = null;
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
      const planned = e.target.closest('button[data-plan]');
      if (planned) { changePlan(planned.dataset.plan); return; }
      const budget = e.target.closest('button[data-budget]');
      if (budget) changeBudget(budget);
    });
    panel.addEventListener('change', (e) => {
      if (e.target.matches('input[data-adset]')) toggleAd(e.target);
      else if (e.target.matches('input[data-propose], #agpRaise')) proposalPick(e.target);
      else if (e.target.id === 'agRuleSwitch') toggleRule(e.target);
      else if (e.target.id === 'agCampSwitch') toggleCampaign(e.target);
    });
    document.addEventListener('mm-stats-ready', render);
    load();
    setInterval(() => { if (!Object.keys(state.pending).length && !state.campBusy) refreshAll(); }, REFRESH_MS);
  });
})();
