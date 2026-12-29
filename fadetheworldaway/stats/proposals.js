/* Propozycje wylaczenia reklam nad tabela "Ad sets in Meta" (Marek 2026-12-29).
   Same reguly i wyglad rubryki, bez zapytan do bazy: dane podaje i polecenia wysyla adguard.js.
   Nic nie wylacza sie samo. Marek zatwierdza (Approve) albo sam zaznacza reklamy (Make changes).
   Reguly z lekcji Marka (vault 13.25):
   - dzien 1: do 0,50 USD za klik zostaje; od 0,50 do 1 USD zostaje tylko, gdy odsluchow 30 s+ jest tyle,
     co klikniec (miniature ocenia Marek); powyzej 1 USD albo 0,50 USD bez klikniecia odpada,
   - dzien 2: zostaja najlepsze z rankingu, budzet do polowy dnia 1, najwyzej 40 USD,
   - od dnia 3 odpadaja zawsze najnizsze w rankingu (Marek 2026-12-30: "raczej powinny to byc te najnizsze
     w rankingu"); granica 0,30 USD za klik mowi tylko, ile ich odpada:
     dzien 3 tyle, ile reklam ma klik powyzej 0,30 USD od startu (i najwyzej 40 USD dziennie),
     od dnia 4 tyle, ile reklam ma 3 dni z rzedu powyzej 0,30 USD; ranking wtedy z ostatnich 3 pelnych dni,
     jedna decyzja dziennie, a reklama bez pelnych dni w tym okresie jest za nowa do oceny,
   - klik do 0,15 USD od startu zawsze zostaje; budzet nie schodzi ponizej 20 USD dziennie,
   - klik podrozal: tylko ostrzezenie, o ile razy, bo koszt moze znowu spasc (Marek 2026-12-29),
   - po 28 dniach albo 1000 USD zostaja tylko reklamy z klikiem do 0,15 USD z ostatnich 3 dni.
   Ranking (Marek 2026-12-29): "zalezy nam na maksymalizacji odsluchow przy najnizszym koszcie". Kazda reklama
   dostaje w czterech liczbach procent najlepszej (koszt 0,40 przy najlepszym 0,20 to 50%), razy waga z WEIGHTS.
   Procent zamiast samych miejsc, bo miejsca gubia to, czy roznica jest mala, czy duza.
   Numer dopiero od rankMin wydanych na reklame w tym okresie (Marek 2026-12-30: po polnocy ranking "zle dzialal"):
   ponizej 1 USD to 1 lub 2 klikniecia, a do okolo 5 USD kolejnosc jeszcze mocno sie zmienia (rankSteady). */
(function (root) {
  const RULES = {
    day1Click: 0.5, day1Max: 1, clickLimit: 0.3, clickSuper: 0.15, badDays: 3,
    recentFromDay: 4, rankMin: 1, rankSteady: 5, warnTimes: 1.5, clickNormal: 0.2, dailyMax: 40, dailyMin: 20, days: 28, totalBudget: 1000, lowEurope: 0.5,
  };
  const EUROPE = new Set('AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA VA XK'.split(' '));

  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Koszt klikniecia; wydatek bez klikniecia to nieskonczonosc, brak wydatku nie jest oceniany (null).
  const clickCost = (x) => (x.spend > 0 ? (x.clicks > 0 ? x.spend / x.clicks : Infinity) : null);
  const listenCost = (x) => (x.spend > 0 && x.listens > 0 ? x.spend / x.listens : Infinity);
  // Wagi w procentach, razem 100.
  const WEIGHTS = { listenCost: 40, listens: 25, clickCost: 20, clicks: 15 };
  const RANKING = [
    { weight: WEIGHTS.listenCost, cost: true, value: listenCost },
    { weight: WEIGHTS.listens, value: (x) => x.listens },
    { weight: WEIGHTS.clickCost, cost: true, value: (x) => clickCost(x) ?? Infinity },
    { weight: WEIGHTS.clicks, value: (x) => x.clicks },
  ];
  // Jak blisko najlepszej reklamy, od 0 do 1; brak klikniec albo odsluchow to 0.
  const closeness = (mine, best, cost) => (cost ? (Number.isFinite(mine) ? best / mine : 0) : (best > 0 ? mine / best : 0));
  const sum = (list, key) => list.reduce((s, x) => s + Number(x[key] || 0), 0);
  const total = (days) => ({ spend: sum(days, 'spend'), clicks: sum(days, 'clicks'), listens: sum(days, 'listens') });
  const bestFirst = (a, b) => b.score - a.score || b.listens - a.listens || b.clicks - a.clicks;

  // Wynik od 0 do 100 (score), numer w rankingu (rank, 1 = najlepsza) i miejsca w kazdej z czterech liczb.
  function withRanking(ads) {
    const factors = RANKING.map((f) => {
      const values = ads.map(f.value);
      return Object.assign({ best: f.cost ? Math.min(...values) : Math.max(...values) }, f);
    });
    const scored = ads.map((ad) => Object.assign({}, ad, {
      score: factors.reduce((s, f) => s + f.weight * closeness(f.value(ad), f.best, f.cost), 0),
      places: factors.map((f) => 1 + ads.filter((other) => (f.cost ? f.value(other) < f.value(ad) : f.value(other) > f.value(ad))).length),
    }));
    const order = scored.slice().sort(bestFirst).map((ad) => ad.adset_id);
    return scored.map((ad) => Object.assign(ad, { rank: order.indexOf(ad.adset_id) + 1 }));
  }
  const sinceStart = (ad) => ad.start || ad;
  const isSuper = (ad) => { const c = clickCost(sinceStart(ad)); return c != null && c <= RULES.clickSuper; };
  // Porownanie w pelnych centach, tak jak na ekranie: 0,3005 to dalej 0,30.
  const overLimit = (cost) => cost != null && Math.round(cost * 100) > Math.round(RULES.clickLimit * 100);

  function judgeDay1(ad) {
    const cost = clickCost(ad);
    if (cost == null || ad.spend < RULES.day1Click && !ad.clicks) return { off: false, code: 'waiting', reason: 'Too early to judge' };
    if (!ad.clicks) return { off: true, code: 'no_click', reason: `${usd(ad.spend)} spent, no click` };
    if (cost > RULES.day1Max) return { off: true, code: 'over_1', reason: `Click over ${usd(RULES.day1Max)}` };
    if (cost <= RULES.day1Click) return { off: false, code: 'good', reason: `Click under ${usd(RULES.day1Click)}` };
    if (!ad.listens) return { off: true, code: 'no_listen', reason: `Click over ${usd(RULES.day1Click)}, no 30 s+ listen` };
    if (ad.listens < ad.clicks) return { off: true, code: 'fewer_listens', reason: `Click over ${usd(RULES.day1Click)}, fewer listens than clicks` };
    return { off: false, code: 'check_thumb', reason: `Click over ${usd(RULES.day1Click)}, listens equal clicks: check if the thumbnail fits` };
  }

  // Najlepsze reklamy, ktorych budzety mieszcza sie w kwocie; klik do 0,15 USD zostaje zawsze.
  // Gdy jedna sie nie zmiesci, nizsze od niej tez odpadaja, nawet z mniejszym budzetem.
  function judgeByBudget(ads, limit) {
    const kept = new Set();
    let budget = 0, full = false;
    ads.slice().sort(bestFirst).forEach((ad) => {
      full = full || (!isSuper(ad) && budget + ad.budget > limit + 0.001);
      if (full && !isSuper(ad)) return;
      budget += ad.budget;
      kept.add(ad.adset_id);
    });
    return (ad) => (kept.has(ad.adset_id)
      ? { off: false, code: 'best', reason: 'One of the best' }
      : { off: true, code: 'weaker', reason: `Weaker than the best ads that fit ${usd(limit)} a day` });
  }

  const badStreak = (ad) => {
    const days = ad.days.slice(-RULES.badDays);
    return days.length === RULES.badDays && days.every((d) => overLimit(clickCost(d)));
  };

  // Ile reklam jest za drogich (isBad), tyle najnizszych z rankingu odpada, nawet gdy za droga stoi wyzej.
  function judgeLowest(ads, isBad, badText) {
    const open = ads.filter((ad) => !isSuper(ad));
    const count = open.filter(isBad).length;
    const lowest = new Set(open.slice().sort((a, b) => bestFirst(b, a)).slice(0, count).map((ad) => ad.adset_id));
    const judge = (ad) => {
      if (lowest.has(ad.adset_id)) return { off: true, code: 'lowest', reason: 'Lowest in the ranking' + (isBad(ad) ? ', ' + badText : '') };
      if (isSuper(ad)) return { off: false, code: 'super', reason: `Click at ${usd(RULES.clickSuper)} or less since start always stays` };
      return { off: false, code: 'good', reason: isBad(ad) ? `Higher in the ranking, but ${badText}` : 'Higher in the ranking' };
    };
    const why = count ? `${count} of ${ads.length} ads: ${badText}. So the ${count === 1 ? 'lowest ad' : count + ' lowest ads'} in the ranking should go.` : '';
    return { judge, why };
  }

  // Ostatnie 3 pelne dni wobec wszystkiego przed nimi. Klik do 0,20 USD jest dalej w normie, wiec bez ostrzezenia.
  function priceWarning(ad) {
    const days = ad.days.slice(-RULES.badDays);
    if (days.length < RULES.badDays) return '';
    const last = total(days);
    const all = sinceStart(ad);
    const before = { spend: all.spend - last.spend - ad.today.spend, clicks: all.clicks - last.clicks - ad.today.clicks };
    if (before.clicks <= 0 || before.spend <= 0 || last.spend < RULES.day1Click) return '';
    if (!last.clicks) return `no click in the last ${RULES.badDays} days, ${usd(last.spend)} spent`;
    const now = last.spend / last.clicks, then = before.spend / before.clicks;
    if (now <= RULES.clickNormal || now < then * RULES.warnTimes) return '';
    return `click is ${(now / then).toFixed(1)}x more expensive, ${usd(now)} in the last ${RULES.badDays} days, ${usd(then)} before`;
  }

  function judgeAfterEnd(ad) {
    const cost = ad.days.length ? clickCost(total(ad.days.slice(-3))) : null;
    if (cost != null && cost > RULES.clickSuper) return { off: true, code: 'campaign_end', reason: `Campaign plan is done and the click costs over ${usd(RULES.clickSuper)}` };
    return { off: false, code: 'good', reason: `Click at ${usd(RULES.clickSuper)} or less keeps running` };
  }

  // Nie schodzimy ponizej 20 USD dziennie: z listy do wylaczenia wracaja najlepsze.
  function keepMinimum(judged) {
    let budget = sum(judged.filter((x) => !x.off), 'budget');
    judged.filter((x) => x.off).sort(bestFirst).forEach((x) => {
      if (budget >= RULES.dailyMin - 0.001) return;
      budget += x.budget;
      Object.assign(x, { off: false, code: 'minimum', reason: `Stays so the campaign keeps ${usd(RULES.dailyMin)} a day (${x.reason})` });
    });
    return judged;
  }

  /* ads: wlaczone reklamy {adset_id, name, budget, spend, clicks, listens, europe, today, days}, liczby od startu,
     days = ostatnie pelne dni od najstarszego {spend, clicks, listens}, today = dzis do tej pory.
     kept: {adset_id: kod}, reklamy zostawione dzis przez Marka, z tego samego powodu nie wracaja na liste.
     decidedToday: Marek juz dzis zdecydowal, od dnia 3 nastepna propozycja dopiero jutro. */
  function plan({ day, ads: liveAds, day1Spend, totalSpend, kept, decidedToday, planDays = RULES.days, planTotal = RULES.totalBudget }) {
    const ended = day > planDays || totalSpend >= planTotal;
    const recent = !ended && day >= RULES.recentFromDay, byRank = !ended && day >= 3;
    const isNew = (ad) => byRank && !ad.days.slice(-RULES.badDays).every((d) => d.spend > 0);
    // od dnia 4 ranking i liczby na liscie z ostatnich 3 pelnych dni, start = liczby od startu
    const period = (ad) => (recent ? Object.assign({}, ad, total(ad.days.slice(-RULES.badDays)), { start: { spend: ad.spend, clicks: ad.clicks, listens: ad.listens } }) : ad);
    // dzien 1 ocenia koszt, nie ranking, wiec reklama z mala kwota jest oceniana, ale bez numeru
    const tooLittle = (ad) => day <= 1 && ad.spend < RULES.rankMin;
    const judgedAds = liveAds.filter((ad) => !isNew(ad));
    const ads = withRanking(judgedAds.filter((ad) => !tooLittle(ad)).map(period))
      .concat(judgedAds.filter(tooLittle).map((ad) => Object.assign({}, ad, { score: 0, rank: null, places: null })));
    const fresh = liveAds.filter(isNew).map((ad) => Object.assign(period(ad), { score: 0, rank: null, places: null, off: false, code: 'new', reason: 'Too new to judge', warning: '' }));
    const limit = day === 2 ? Math.max(RULES.dailyMin, Math.min(RULES.dailyMax, day1Spend / 2)) : RULES.dailyMax;
    let judge, why = '';
    if (ended) judge = judgeAfterEnd;
    else if (day <= 1) judge = judgeDay1;
    else if (day === 2) judge = judgeByBudget(ads, limit);
    else if (decidedToday) {
      judge = () => ({ off: false, code: 'decided', reason: 'Stays on today' });
      why = 'You already decided today. The next proposal comes tomorrow.';
    } else if (day === 3) {
      const byBudget = judgeByBudget(ads, limit);
      const lowest = judgeLowest(ads, (ad) => overLimit(clickCost(ad)), `click over ${usd(RULES.clickLimit)} since start`);
      judge = (ad) => { const j = lowest.judge(ad), b = byBudget(ad); return !j.off && b.off ? b : j; };
      why = lowest.why;
    } else ({ judge, why } = judgeLowest(ads, badStreak, `click over ${usd(RULES.clickLimit)} for ${RULES.badDays} days in a row`));
    let judged = ads.map((ad) => Object.assign({}, ad, judge(ad), { warning: priceWarning(ad) })).concat(fresh);
    if (!ended && day >= 2) judged = keepMinimum(judged);
    judged.forEach((x) => {
      if (x.off && kept && kept[x.adset_id] === x.code) Object.assign(x, { off: false, code: 'kept', reason: `You kept it today (${x.reason})` });
    });
    const off = judged.filter((x) => x.off).sort((a, b) => bestFirst(b, a));
    const stay = judged.filter((x) => !x.off).sort(bestFirst);
    return { day, ended, off, stay, why, recent, budgetBefore: sum(judged, 'budget'), budgetAfter: sum(stay, 'budget') };
  }

  function numbers(ad) {
    const eu = ad.europe == null ? '' : ` · <span class="${ad.europe < RULES.lowEurope ? 'agp-warn' : ''}">Europe ${Math.round(ad.europe * 100)}%</span>`;
    return `${usd(ad.spend)} spent · ${ad.clicks} clicks${ad.clicks ? ' at ' + usd(ad.spend / ad.clicks) : ''} · ${ad.listens} listens${ad.listens ? ' at ' + usd(ad.spend / ad.listens) : ''}${eu}`;
  }

  const placesText = ([listen, listens, click, clicks]) => `Listen cost #${listen} · listens #${listens} · click cost #${click} · clicks #${clicks}`;

  function itemHtml(ad, ui) {
    const box = ui.editing ? `<input type="checkbox" data-propose="${esc(ad.adset_id)}" ${ui.picked.has(ad.adset_id) ? 'checked' : ''} aria-label="Turn off ${esc(ad.label)}">` : '';
    const thumb = ad.nn ? `<img src="thumbs/${esc(ad.nn)}.jpg" alt="" loading="lazy">` : '';
    const tag = ui.editing ? 'label' : 'div';
    return `<li class="agp-item"><${tag}>${box}${thumb}<strong class="agp-rank">${ad.rank ? '#' + ad.rank : ad.code === 'new' ? 'New' : '—'}</strong><span><b>${esc(ad.label)}</b> <em>${esc(ad.reason)}</em><small>${ad.start ? `Last ${RULES.badDays} days: ` : ''}${numbers(ad)}</small>${ad.places ? `<small>${placesText(ad.places)}</small>` : ''}</span></${tag}></li>`;
  }

  const ads = (k) => `${k} ad${k === 1 ? '' : 's'}`;
  const saveLabel = (n) => (n ? 'Turn off ' + ads(n) : 'Keep all ads on');
  const legend = (p) => `<p class="agp-note">Ranking ${p.recent ? `from the last ${RULES.badDays} full days` : 'since start'}, #1 is the best ad: the most 30 s+ listens at the lowest cost. Cost per listen counts ${WEIGHTS.listenCost}%, number of listens ${WEIGHTS.listens}%, cost per click ${WEIGHTS.clickCost}%, number of clicks ${WEIGHTS.clicks}%.</p>`;

  /* ui: {editing, picked: Set, showStay, busy, message} */
  function html(p, ui) {
    const n = p.off.length, count = p.off.length + p.stay.length;
    const head = n ? `Turn off ${n} of ${ads(count)}, daily budget ${usd(p.budgetBefore)} to ${usd(p.budgetAfter)}`
      : `Nothing to turn off: ${ads(count)} on, ${usd(p.budgetBefore)} a day`;
    const title = `<div class="agp-head"><b>Proposal, day ${p.day}</b><span>${head}</span></div>`;
    const warnings = p.stay.concat(p.off).filter((ad) => ad.warning)
      .map((ad) => `<p class="agp-alert">⚠ <b>${esc(ad.label)}</b>: ${esc(ad.warning)}</p>`).join('');
    const why = p.why ? `<p class="agp-note">${esc(p.why)}</p>` : '';
    const note = why + warnings + (ui.message ? `<p class="agp-note">${esc(ui.message)}</p>` : '');
    if (ui.editing) {
      return `<section class="agp">${title}${why}${warnings}<p class="agp-note">Tick the ads to turn off. The rest stay on.</p>${legend(p)}
        <ul>${p.off.concat(p.stay).map((ad) => itemHtml(ad, ui)).join('')}</ul>
        <div class="agp-actions"><button type="button" class="agp-main" id="agpSave">${saveLabel(ui.picked.size)}</button>
        <button type="button" class="ag-tab" id="agpCancel">Cancel</button></div></section>`;
    }
    const list = n ? `<ul>${p.off.map((ad) => itemHtml(ad, ui)).join('')}</ul>` : '';
    const stay = ui.showStay ? `<ul class="agp-stay">${p.stay.map((ad) => itemHtml(ad, ui)).join('')}</ul>` : '';
    const approve = n ? `<button type="button" class="agp-main" id="agpApprove" ${ui.busy ? 'disabled' : ''}>${ui.busy ? 'Turning off…' : 'Approve'}</button>` : '';
    return `<section class="agp${n ? '' : ' agp-quiet'}">${title}${note}${n || ui.showStay ? legend(p) : ''}${list}
      <div class="agp-actions">${approve}
        <button type="button" class="ag-tab" id="agpEdit" ${ui.busy ? 'disabled' : ''}>Make changes</button>
        <button type="button" class="ag-tab" id="agpStay" aria-expanded="${ui.showStay}">${ui.showStay ? 'Hide' : 'Show'} ads that stay (${p.stay.length})</button></div>${stay}</section>`;
  }

  root.MM_PROPOSALS = { plan, html, saveLabel, withRanking, RULES, WEIGHTS, EUROPE };
})(typeof window !== 'undefined' ? window : globalThis);
