/* Propozycje nad tabela "Ad sets in Meta" (Marek 2026-12-29): co wylaczyc i komu podniesc budzet.
   Sam wyglad rubryki. Reguly sa w ad-rules.js, dane podaje i polecenia wysyla adguard.js.
   Autopilot wylaczony: nic nie dzieje sie samo, Marek zatwierdza (Approve) albo sam zaznacza (Make changes).
   Autopilot wlaczony (autopilot.js): to samo robi serwer, raz dziennie; rubryka mowi, kiedy. */
(function (root) {
  const { plan, withRanking, usd, RULES, WEIGHTS } = root.MM_AD_RULES;
  const EUROPE = new Set('AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA VA XK'.split(' '));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function numbers(ad) {
    const eu = ad.europe == null ? '' : ` · <span class="${ad.europe < RULES.lowEurope ? 'agp-warn' : ''}">Europe ${Math.round(ad.europe * 100)}%</span>`;
    return `${usd(ad.spend)} spent · ${ad.clicks} clicks${ad.clicks ? ' at ' + usd(ad.spend / ad.clicks) : ''} · ${ad.listens} listens${ad.listens ? ' at ' + usd(ad.spend / ad.listens) : ''}${eu}`;
  }

  const placesText = ([listen, click]) => `Listen cost #${listen} · click cost #${click}`;
  const thumbHtml = (ad) => (ad.nn ? `<img src="thumbs/${esc(ad.nn)}.jpg" alt="" loading="lazy">` : '');
  const lastDays = (p) => `Last ${RULES.badDays} days${p.evening ? ' and today' : ''}`;

  function itemHtml(ad, ui, p) {
    const box = ui.editing ? `<input type="checkbox" data-propose="${esc(ad.adset_id)}" ${ui.picked.has(ad.adset_id) ? 'checked' : ''} aria-label="Turn off ${esc(ad.label)}">` : '';
    const tag = ui.editing ? 'label' : 'div';
    return `<li class="agp-item"><${tag}>${box}${thumbHtml(ad)}<strong class="agp-rank">${ad.rank ? '#' + ad.rank : ad.code === 'new' ? 'New' : '—'}</strong><span><b>${esc(ad.label)}</b> <em>${esc(ad.reason)}</em><small>${ad.start ? `${lastDays(p)}: ` : ''}${numbers(ad)}</small>${ad.places ? `<small>${placesText(ad.places)}</small>` : ''}</span></${tag}></li>`;
  }

  // Podwyzka: zawsze tylko numer 1 i tylko o RULES.raiseStep.
  function raiseHtml(raise, ui) {
    if (!raise) return '';
    const box = ui.editing ? `<input type="checkbox" id="agpRaise" ${ui.raise ? 'checked' : ''} aria-label="Raise the budget of ${esc(raise.label)}">` : '';
    const tag = ui.editing ? 'label' : 'div';
    const high = raise.high ? `<small class="agp-warn">Over ${usd(RULES.raiseWarn)} a day clicks usually get a bit more expensive</small>` : '';
    return `<ul><li class="agp-item agp-raise"><${tag}>${box}${thumbHtml(raise)}<strong class="agp-rank">#1</strong><span><b>${esc(raise.label)}</b> <em>Budget from ${usd(raise.from)} to ${usd(raise.to)} a day, best in the ranking</em>${high}</span></${tag}></li></ul>`;
  }

  const ads = (k) => `${k} ad${k === 1 ? '' : 's'}`;
  function saveLabel(n, raise) {
    if (n && raise) return `Turn off ${ads(n)}, raise 1`;
    return n ? 'Turn off ' + ads(n) : raise ? 'Raise the budget' : 'Keep all ads on';
  }
  const legend = (p) => `<p class="agp-note">Ranking ${p.recent ? `from the last ${RULES.badDays} full days${p.evening ? ' and today' : ''}` : 'since start'}, #1 is the best ad: the most 30 s+ listens and clicks for the same money, so a bigger budget does not help. Listens count ${WEIGHTS.listens}%, clicks ${WEIGHTS.clicks}%.</p>`;

  function headline(p) {
    const n = p.off.length, count = n + p.stay.length;
    const budget = p.budgetBefore === p.budgetAfter ? `daily budget stays ${usd(p.budgetAfter)}` : `daily budget ${usd(p.budgetBefore)} to ${usd(p.budgetAfter)}`;
    if (n) return `Turn off ${n} of ${ads(count)}, ${budget}`;
    if (p.waiting) return `Decision at ${RULES.eveningHour}:00, ${ads(count)} on, ${usd(p.budgetBefore)} a day`;
    if (p.raise) return `Nothing to turn off, raise the best ad, ${budget}`;
    return `Nothing to turn off: ${ads(count)} on, ${usd(p.budgetBefore)} a day`;
  }

  /* ui: {editing, picked: Set, raise, showStay, busy, message, auto}; auto: zdanie, kiedy zrobi to Autopilot */
  function html(p, ui) {
    const n = p.off.length, todo = n > 0 || !!p.raise;
    const title = `<div class="agp-head"><b>Proposal, day ${p.day}</b><span>${headline(p)}</span></div>`;
    const warnings = p.stay.concat(p.off).filter((ad) => ad.warning)
      .map((ad) => `<p class="agp-alert">⚠ <b>${esc(ad.label)}</b>: ${esc(ad.warning)}</p>`).join('');
    const why = p.why ? `<p class="agp-note">${esc(p.why)}</p>` : '';
    const auto = ui.auto ? `<p class="agp-note agp-auto">${esc(ui.auto)}</p>` : '';
    const money = p.ended ? '' : `<p class="agp-note">Spent today: ${usd(p.spentToday)}. With the ads that stay about ${usd(p.todayEnd)} by midnight.</p>`;
    const note = why + money + auto + warnings + (ui.message ? `<p class="agp-note">${esc(ui.message)}</p>` : '');
    if (ui.editing) {
      return `<section class="agp">${title}${why}${warnings}<p class="agp-note">Tick the ads to turn off. The rest stay on.</p>${legend(p)}
        <ul>${p.off.concat(p.stay).map((ad) => itemHtml(ad, ui, p)).join('')}</ul>${raiseHtml(p.raise, ui)}
        <div class="agp-actions"><button type="button" class="agp-main" id="agpSave">${saveLabel(ui.picked.size, ui.raise)}</button>
        <button type="button" class="ag-tab" id="agpCancel">Cancel</button></div></section>`;
    }
    const list = n ? `<ul>${p.off.map((ad) => itemHtml(ad, ui, p)).join('')}</ul>` : '';
    const stay = ui.showStay ? `<ul class="agp-stay">${p.stay.map((ad) => itemHtml(ad, ui, p)).join('')}</ul>` : '';
    const approve = todo ? `<button type="button" class="agp-main" id="agpApprove" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Saving…' : 'Approve'}</button>` : '';
    return `<section class="agp${todo ? '' : ' agp-quiet'}">${title}${note}${todo || ui.showStay ? legend(p) : ''}${list}${raiseHtml(p.raise, ui)}
      <div class="agp-actions">${approve}
        <button type="button" class="ag-tab" id="agpEdit" ${ui.busy ? 'disabled' : ''}>Make changes</button>
        <button type="button" class="ag-tab" id="agpStay" aria-expanded="${ui.showStay}">${ui.showStay ? 'Hide' : 'Show'} ads that stay (${p.stay.length})</button></div>${stay}</section>`;
  }

  root.MM_PROPOSALS = { plan, html, saveLabel, withRanking, RULES, WEIGHTS, EUROPE };
})(typeof window !== 'undefined' ? window : globalThis);
