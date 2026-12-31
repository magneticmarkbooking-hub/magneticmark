/* Autopilot w panelu (Marek 2026-12-31, wczesniej "Guard"): przelacznik i opisy, bez zapytan do bazy.
   Wlaczony: decyduje sam. Dzien 1 co 5 minut pauzuje reklamy bez klikniecia i z drogim kliknieciem, od dnia 2 raz dziennie robi to,
   co pokazuje rubryka z propozycjami (ad-rules.js). Wylaczony: nic nie dzieje sie samo, Marek zatwierdza.
   Nowa kampania ma go wlaczonego od dnia 1 (Marek 2026-12-31: "moze ruszyc od dnia 1, na poczatku dziala jak Guard").
   Decyzje wykonuje serwer: funkcja Supabase ad-guard (autopilot.js w jej folderze). */
(function (root) {
  const { usd, RULES } = root.MM_AD_RULES;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const at = (hour) => `${hour}:00`;
  const TIMES = `at ${at(RULES.decideHour)}, or at ${at(RULES.eveningHour)} when two ads are almost equal`;

  const RULE_TEXT = `Day 1: every 5 minutes it pauses ads that reach the limit with no click, and ads with a click over ${usd(RULES.day1Keep)} that get no new click for ${RULES.day1Quiet} minutes (${RULES.day1QuietEqual} when every click was a listen), or with ${RULES.day1Few} or more clicks and almost no listens. Day 1 spends about $${RULES.day1Low} to $${RULES.day1High}. From day 2 it decides once a day, ${TIMES}: it turns off the lowest ads in the ranking (day 2 spends up to $${RULES.day2Max}, day 3 up to $${RULES.day3Max}, then as much a day as lasts until the end of the plan) and can raise the budget of the #1 ad by ${usd(RULES.raiseStep)}.`;

  // Co Autopilot zrobil dzis (wiersz z ad_proposals), do paska i do rubryki.
  function doneText(done) {
    if (!done) return '';
    const off = (done.turned_off || []).length, raise = (done.budgets || [])[0];
    const parts = [off ? `turned off ${off} ad${off === 1 ? '' : 's'}` : '', raise ? `raised the best ad to ${usd(raise.to)} a day` : ''].filter(Boolean);
    if (done.result && done.result !== 'ok') return `today's decision has a problem: ${done.result}`;
    return `today it ${parts.join(' and ') || 'changed nothing'}`;
  }

  /* info: {on, day, threshold, lastRun, stale, error, done, decided} */
  function statusText({ on, day, threshold, done, decided }) {
    if (!on) return 'OFF: nothing changes by itself, you approve';
    if (day < 1) return 'ON, starts on day 1';
    if (day === 1) return `ON: pauses ads with no click at ${usd(threshold)}, expensive clicks and clicks without listens`;
    if (done) return `ON: ${doneText(done)}`;
    if (decided) return 'ON: you changed something today, so it decides again tomorrow';
    return `ON: decides once a day, ${TIMES}`;
  }

  function barHtml(info) {
    const wait = !info.on ? '' : !info.lastRun ? ' · waiting for the first data from Meta' : info.stale ? ' · no update for over 15 minutes' : '';
    const error = info.error ? ` · last error ${esc(info.error)}` : '';
    return `<div class="ag-guardbar${info.on ? '' : ' ag-off'}${info.stale ? ' ag-stale' : ''}">
      <label class="ag-switch" title="Turn Autopilot on or off"><input type="checkbox" id="agRuleSwitch" ${info.on ? 'checked' : ''}><span></span></label>
      <span><b>Autopilot ${esc(statusText(info))}</b>${wait} · last run ${esc(info.lastRun || '—')}${error}</span></div>`;
  }

  // Pytanie przed przelaczeniem: wlaczenie to zgoda na decyzje bez pytania, wiec mowi wprost, co i kiedy zrobi.
  function confirmText(on, { day, hour }) {
    if (!on) return 'Turn Autopilot OFF?\n\nNothing will be paused or raised by itself. Proposals still show up and you approve them.';
    const soon = day >= 2 && hour >= RULES.decideHour ? '\n\nIt is after ' + at(RULES.decideHour) + ', so if nothing was decided today, it can decide within 5 minutes.' : '';
    return `Turn Autopilot ON? It will decide by itself, without asking.\n\n${RULE_TEXT}\n\nIt only touches ads: it never turns the campaign on or off, and ads you turned off stay off. It never raises the total over ${usd(RULES.dailyMax)} a day.${soon}`;
  }

  // Zdanie w rubryce z propozycjami, gdy Autopilot jest wlaczony.
  function proposalNote({ on, day, hour, plan, decided }) {
    if (!on || !plan || day < 1) return '';
    if (day === 1) return plan.off.length ? 'Autopilot does this by itself within 5 minutes. Thumbnails that do not fit the genre are still your call.' : '';
    if (decided || (!plan.off.length && !plan.raise && !plan.waiting)) return '';
    const when = plan.waiting ? `at ${at(RULES.eveningHour)}` : hour < RULES.decideHour ? `at ${at(RULES.decideHour)}` : 'within 5 minutes';
    return `Autopilot decides this by itself ${when}. You can still approve or change it before that.`;
  }

  root.MM_AUTOPILOT = { barHtml, statusText, confirmText, proposalNote, RULE_TEXT };
})(typeof window !== 'undefined' ? window : globalThis);
