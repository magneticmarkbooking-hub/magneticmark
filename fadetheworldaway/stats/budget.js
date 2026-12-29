/* Plan budzetu kampanii (Marek 2026-12-29): ile z kwoty poszlo, ile zostalo i na ile dni starczy.
   Kwota to cel do wydania w calosci, nie sufit (vault 13.25, lekcja 2). Same obliczenia i wyglad,
   dane i zapis zmian (ad_budget_plan) daje adguard.js. Niczego nie zmienia w Mecie. */
(function (root) {
  const DAY_MS = 24 * 3600 * 1000;
  const DEFAULTS = { total: 1000, days: 28 };
  const SMALL_SHARE = 0.05;   // tyle kwoty wte albo wewte to dalej "zgodnie z planem"

  const money = (n) => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 });
  const usd = (n) => '$' + Number(n).toFixed(2);
  const addDays = (day, n) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);
  const dayLabel = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  /* ads: wlaczone reklamy {budget, spentToday}; spent: wszystko od startu razem z dzisiaj. */
  function plan({ total, days, day1, today, spent, ads }) {
    const day = Math.round((Date.parse(today) - Date.parse(day1)) / DAY_MS) + 1;
    const lastDay = addDays(day1, days - 1);
    const rate = ads.reduce((s, a) => s + a.budget, 0);
    const restOfToday = ads.reduce((s, a) => s + Math.max(0, a.budget - a.spentToday), 0);
    const daysLeft = Math.max(0, days - Math.max(day, 0));
    const after = Math.max(0, total - spent - (day >= 1 ? restOfToday : 0));   // zostanie na dni po dzisiejszym
    const even = daysLeft ? after / daysLeft : 0;
    const base = { total, days, day, lastDay, spent, left: Math.max(0, total - spent), daysLeft, rate, even };
    if (day < 1) return Object.assign(base, { state: 'before' });
    if (!daysLeft || after <= 0) return Object.assign(base, { state: 'done' });
    if (!rate) return Object.assign(base, { state: 'stopped' });
    const difference = rate * daysLeft - after;
    if (Math.abs(difference) <= total * SMALL_SHARE) return Object.assign(base, { state: 'even' });
    if (difference < 0) return Object.assign(base, { state: 'slow', unspent: -difference });
    const runs = Math.ceil(after / rate);
    if (runs >= daysLeft) return Object.assign(base, { state: 'even' });
    return Object.assign(base, { state: 'fast', endDay: addDays(today, runs), daysEarly: daysLeft - runs });
  }

  function message(p) {
    const until = dayLabel(p.lastDay);
    const early = p.daysEarly ? `, ${p.daysEarly} day${p.daysEarly === 1 ? '' : 's'} early` : '';
    switch (p.state) {
      case 'before': return `Starts on ${dayLabel(addDays(p.lastDay, 1 - p.days))}. ${money(p.total)} for ${p.days} days is ${usd(p.total / p.days)} a day on average.`;
      case 'done': return p.left > 0 && !p.daysLeft ? `The plan ends today or has ended, <b>${usd(p.left)}</b> is not spent.` : 'The planned money is spent.';
      case 'stopped': return `Nothing is running now. <b>${usd(p.even)}</b> a day would last until ${until}.`;
      case 'even': return `Ads can spend ${usd(p.rate)} a day, on track until ${until}.`;
      case 'slow': return `At ${usd(p.rate)} a day about <b>${usd(p.unspent)}</b> stays unspent on ${until}. To use it all: <b>${usd(p.even)}</b> a day.`;
      default: return `At ${usd(p.rate)} a day the money ends on <b>${dayLabel(p.endDay)}</b>${early}. To last until ${until}: <b>${usd(p.even)}</b> a day.`;
    }
  }

  function html(p) {
    const share = Math.min(100, Math.round((p.spent / p.total) * 100));
    const dayText = p.day < 1 ? '' : p.day > p.days ? 'plan over, it was ' : `day ${p.day} of `;
    return `<div class="ag-budgetplan">
      <div class="ag-budgetplan-row"><b>Budget</b><span><b>${usd(p.spent)}</b> of <button type="button" class="ag-budget" data-plan="total_usd" title="Change the planned amount">${money(p.total)}</button> spent (${share}%)</span>
        <span>${dayText}<button type="button" class="ag-budget" data-plan="days" title="Change the number of days">${p.days} days</button></span><span><b>${usd(p.left)}</b> left</span></div>
      <div class="ag-meter" role="img" aria-label="${share}% of the planned budget is spent"><i style="width:${share}%"></i></div>
      <p>${message(p)}</p></div>`;
  }

  root.MM_BUDGET = { plan, html, message, DEFAULTS };
})(typeof window !== 'undefined' ? window : globalThis);
