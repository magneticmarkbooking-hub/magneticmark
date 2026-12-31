/* Reguly optymalizacji reklam: ranking, co wylaczyc, komu podniesc budzet (lekcje Marka, vault 13.25).
   Same obliczenia, bez strony i bez bazy. Ten sam plik czyta panel (proposals.js, adguard.js) i Autopilot na
   serwerze (funkcja Supabase ad-guard), wiec oba zawsze decyduja tak samo. Zmiana tutaj = nowe wdrozenie funkcji.
   Wydzielone z proposals.js 2026-12-31.
   - dzien 1: 0,50 USD bez klikniecia albo klik powyzej 1 USD odpada. Miedzy 0,50 a 1 USD tak, jak Marek robil to
     28 grudnia 2026 (62 decyzje, vault 13.25, lekcja 24): do 0,65 USD zostaje, wyzej odpada, gdy przez 30 minut nie
     ma nowego klikniecia, a gdy kazdy klik dal odsluch 30 s+, dopiero po 60 minutach. Tani klik bez odsluchow tez
     odpada: od 4 klikniec, gdy odsluchow jest najwyzej 25%. Miniature ocenia Marek,
   - wydatek (Marek 2026-12-31): dzien 1 razem 200 do 300 USD, dzien 2 do 100 USD, dzien 3 do 50 USD, liczone
     z faktycznych pieniedzy: wydane dzis plus to, co reklamom zostalo do konca dnia (zadane 5, wydane 2, zostaja 3).
     Potem tyle dziennie, zeby kwota starczyla do konca planu (zwykle okolo 30 USD). Tyle reklam z dolu odpada, ile trzeba,
   - od dnia 3 odpadaja zawsze najnizsze w rankingu (Marek 2026-12-30), jedna decyzja dziennie:
     dzien 3 co najmniej tyle, ile reklam ma klik powyzej 0,30 USD od startu,
     od dnia 4 co najmniej tyle, ile reklam ma 3 dni z rzedu powyzej 0,30 USD, a gdy kazda ma juz 15 USD danych,
     kolejne najnizsze, az zostana 2 najlepsze (lekcja 20), ale tak, zeby dzienna kwota nie spadla wiecej niz
     5 USD ponizej planu; ranking wtedy z ostatnich 3 pelnych dni,
   - niepewna decyzja czeka do 20:00 (lekcje 19 i 26): miejsca na granicy sa prawie rowne w ostatnich 3 pelnych dniach
     albo robia sie prawie rowne po doliczeniu dzisiaj; o 20:00 decyduja 3 dni razem z dzisiaj,
   - budzet w gore dostaje tylko numer 1 w rankingu i tylko 5 USD na raz (Marek 2026-12-31), gdy nie jest za droga
     i gdy pozwala na to plan budzetu,
   - klik do 0,15 USD od startu zawsze zostaje; budzet nie schodzi ponizej 20 USD dziennie,
   - klik podrozal: tylko ostrzezenie, bo koszt moze znowu spasc (Marek 2026-12-29),
   - po 28 dniach albo 1000 USD zostaja tylko reklamy z klikiem do 0,15 USD z ostatnich 3 dni.
   Ranking (Marek 2026-12-29 i 2026-12-31): najwiecej odsluchow i klikow z TEJ SAMEJ kwoty, zeby reklama nie byla
   lepsza tylko dlatego, ze ma wiekszy budzet. Reklama z malym wydatkiem jest blizej sredniej (evenOut), bo jeden
   tani klik nic jeszcze nie znaczy. Do okolo 5 USD na reklame kolejnosc mocno sie zmienia (rankSteady). */
(function (root) {
  const RULES = {
    day1Click: 0.5, day1Keep: 0.65, day1Max: 1, day1Quiet: 30, day1QuietEqual: 60,
    day1Few: 4, day1FewShare: 0.25, day1FewQuiet: 15, day1Low: 200, day1High: 300, day2Max: 100, day3Max: 50,
    clickLimit: 0.3, clickSuper: 0.15, badDays: 3,
    recentFromDay: 4, rankMin: 0.01, rankSteady: 5, evenOut: 3, warnTimes: 1.5, clickNormal: 0.2,
    dailyMax: 40, dailyMin: 20, days: 28, totalBudget: 1000, lowEurope: 0.5,
    targetAds: 2, dataMin: 15, trackedMin: 5, nearTie: 5, decideHour: 10, eveningHour: 20, raiseStep: 5, raiseWarn: 10,
  };
  // Wagi w procentach, razem 100.
  const WEIGHTS = { listens: 65, clicks: 35 };

  const usd = (n) => '$' + Number(n || 0).toFixed(2);
  // Koszt klikniecia; wydatek bez klikniecia to nieskonczonosc, brak wydatku nie jest oceniany (null).
  const clickCost = (x) => (x.spend > 0 ? (x.clicks > 0 ? x.spend / x.clicks : Infinity) : null);
  const listenCost = (x) => (x.spend > 0 && x.listens > 0 ? x.spend / x.listens : Infinity);
  const sum = (list, key) => list.reduce((s, x) => s + Number(x[key] || 0), 0);
  const total = (days) => ({ spend: sum(days, 'spend'), clicks: sum(days, 'clicks'), listens: sum(days, 'listens') });
  const bestFirst = (a, b) => b.score - a.score || b.listens - a.listens || b.clicks - a.clicks;

  // Wynik od 0 do 100 (score), numer w rankingu (rank, 1 = najlepsza), miejsca: [koszt odsluchu, koszt klikniecia].
  function withRanking(ads) {
    const all = total(ads);
    // ile reklama daje z dolara, z dolozonymi evenOut dolarami przecietnej reklamy
    const perDollar = (ad, key) => (all.spend > 0 ? (Number(ad[key] || 0) + RULES.evenOut * all[key] / all.spend) / (Number(ad.spend || 0) + RULES.evenOut) : 0);
    const best = Object.fromEntries(Object.keys(WEIGHTS).map((key) => [key, Math.max(0, ...ads.map((ad) => perDollar(ad, key)))]));
    const place = (ad, cost) => 1 + ads.filter((other) => (cost(other) ?? Infinity) < (cost(ad) ?? Infinity)).length;
    const scored = ads.map((ad) => Object.assign({}, ad, {
      score: Object.keys(WEIGHTS).reduce((s, key) => s + (best[key] > 0 ? WEIGHTS[key] * perDollar(ad, key) / best[key] : 0), 0),
      places: [place(ad, listenCost), place(ad, clickCost)],
    }));
    const order = scored.slice().sort(bestFirst).map((ad) => ad.adset_id);
    return scored.map((ad) => Object.assign(ad, { rank: order.indexOf(ad.adset_id) + 1 }));
  }

  const sinceStart = (ad) => ad.start || ad;
  const isSuper = (ad) => { const c = clickCost(sinceStart(ad)); return c != null && c <= RULES.clickSuper; };
  // Porownanie w pelnych centach, tak jak na ekranie: 0,3005 to dalej 0,30.
  const overLimit = (cost) => cost != null && Math.round(cost * 100) > Math.round(RULES.clickLimit * 100);

  // listensWork: w calej kampanii sa odsluchy; bez nich brak odsluchu przy jednej reklamie nic nie znaczy
  const judgeDay1 = (listensWork) => (ad) => {
    const cost = clickCost(ad);
    if (cost == null || ad.spend < RULES.day1Click && !ad.clicks) return { off: false, code: 'waiting', reason: 'Too early to judge' };
    if (!ad.clicks) return { off: true, code: 'no_click', reason: `${usd(ad.spend)} spent, no click` };
    if (cost > RULES.day1Max) return { off: true, code: 'over_1', reason: `Click over ${usd(RULES.day1Max)}` };
    if (listensWork && ad.clicks >= RULES.day1Few && ad.listens <= ad.clicks * RULES.day1FewShare && ad.quiet >= RULES.day1FewQuiet) {
      return { off: true, code: 'few_listens', reason: `${ad.clicks} clicks, only ${ad.listens} listen${ad.listens === 1 ? '' : 's'}` };
    }
    if (cost <= RULES.day1Click) return { off: false, code: 'good', reason: `Click at ${usd(RULES.day1Click)} or less` };
    if (cost <= RULES.day1Keep) return { off: false, code: 'close', reason: `Click just over ${usd(RULES.day1Click)}, gets the whole day` };
    // quiet: minuty od ostatniego klikniecia; bez tej liczby nie ma decyzji
    const equal = ad.listens >= ad.clicks, limit = equal ? RULES.day1QuietEqual : RULES.day1Quiet, over = `Click over ${usd(RULES.day1Keep)}`;
    if (!(ad.quiet >= limit)) return { off: false, code: 'watch', reason: `${over}, goes after ${limit} minutes with no new click${equal ? '. Check if the thumbnail fits' : ''}` };
    return { off: true, code: equal ? 'quiet_equal' : 'quiet', reason: `${over}, no new click for ${limit} minutes` };
  };

  // Ile reklama moze jeszcze dzis wydac: zadane 5 USD, wydane 2, zostaja 3.
  const restOfToday = (ad) => Math.max(0, ad.budget - ad.today.spend);

  /* Dzien 1 ma wydac 200 do 300 USD. Wydane do teraz plus reszta dnia reklam, ktore zostaja: za malo, to wracaja
     najlepsze z odpadajacych (nigdy reklama bez klikniecia); za duzo, to odpadaja najnizsze, ale dopiero od 200 USD
     wydanych, gdy ranking cos juz znaczy. */
  function day1Range(judged, spent) {
    const list = judged.slice();
    const atEnd = () => spent + list.filter((x) => !x.off).reduce((s, x) => s + restOfToday(x), 0);
    while (atEnd() < RULES.day1Low) {
      const back = list.filter((x) => x.off && x.code !== 'no_click').sort(bestFirst)[0];
      if (!back) break;
      list[list.indexOf(back)] = Object.assign({}, back, { off: false, code: 'minimum', reason: `Stays so day 1 spends about ${usd(RULES.day1Low)} (${back.reason})` });
    }
    while (spent >= RULES.day1Low && atEnd() > RULES.day1High) {
      const last = list.filter((x) => !x.off && restOfToday(x) > 0).sort(bestFirst).pop();
      if (!last) break;
      list[list.indexOf(last)] = Object.assign({}, last, { off: true, code: 'day1_max', reason: `Day 1 would go over ${usd(RULES.day1High)}, lowest in the ranking` });
    }
    return list;
  }

  // Dzien 2 i 3: ile kampania ma wydac tego dnia. Od dnia 4: ile razem dziennie moga miec wlaczone reklamy.
  function dayLimit(day, day1Spend, pace) {
    if (day === 2) return Math.max(RULES.dailyMin, Math.min(RULES.day2Max, day1Spend / 2));
    if (day === 3) return RULES.day3Max;
    return pace == null ? Infinity : Math.max(RULES.dailyMin, Math.min(RULES.dailyMax, pace + RULES.raiseStep / 2));
  }

  // Najlepsze reklamy, ktorych budzety mieszcza sie w kwocie; klik do 0,15 USD zostaje zawsze.
  // Gdy jedna sie nie zmiesci, nizsze od niej tez odpadaja, nawet z mniejszym budzetem. always: tyle najlepszych zostaje zawsze.
  function judgeByBudget(ads, limit, always = 0) {
    return keepBest(ads, (ad, i, kept) => i < always || sum(kept, 'budget') + ad.budget <= limit + 0.001, `Weaker than the best ads that fit ${usd(limit)} a day`);
  }

  /* Dzien 2 i 3: wydane dzis (takze przez reklamy juz wylaczone) plus reszta dnia reklam, ktore zostaja, ma sie zmiescic
     w kwocie dnia. Zostaje jednak co najmniej tyle reklam, ile potrzeba na nastepny dzien (least), takze pozno wieczorem. */
  function judgeByToday(ads, limit, spentToday, least) {
    const fits = (ad, i, kept) => spentToday + kept.reduce((s, x) => s + restOfToday(x), 0) + restOfToday(ad) <= limit + 0.001
      || sum(kept, 'budget') + ad.budget <= least + 0.001;
    return keepBest(ads, fits, `Today would go over ${usd(limit)}, weaker than the ads that stay`);
  }

  function keepBest(ads, fits, reason) {
    const kept = [];
    let full = false;
    ads.slice().sort(bestFirst).forEach((ad, i) => {
      full = full || (!isSuper(ad) && !fits(ad, i, kept));
      if (!full || isSuper(ad)) kept.push(ad);
    });
    const ids = new Set(kept.map((ad) => ad.adset_id));
    return (ad) => (ids.has(ad.adset_id) ? { off: false, code: 'best', reason: 'One of the best' } : { off: true, code: 'weaker', reason });
  }

  const badStreak = (ad) => {
    const days = ad.days.slice(-RULES.badDays);
    return days.length === RULES.badDays && days.every((d) => overLimit(clickCost(d)));
  };

  // Ile reklam jest za drogich (isBad), tyle najnizszych z rankingu odpada, nawet gdy za droga stoi wyzej.
  // narrow: danych jest dosc, wiec odpadaja tez kolejne najnizsze, az zostana 2 najlepsze (settle pilnuje kwoty).
  function judgeLowest(ads, isBad, badText, narrow) {
    const open = ads.filter((ad) => !isSuper(ad));
    const count = open.filter(isBad).length;
    const lowest = new Set(open.slice().sort((a, b) => bestFirst(b, a)).slice(0, count).map((ad) => ad.adset_id));
    const judge = (ad) => {
      const low = lowest.has(ad.adset_id), stays = isBad(ad) ? `Higher in the ranking, but ${badText}` : 'Higher in the ranking';
      if (low || narrow && !isSuper(ad) && ad.rank > RULES.targetAds) return { off: true, code: low ? 'lowest' : 'narrow', reason: 'Lowest in the ranking' + (isBad(ad) ? ', ' + badText : ''), stays };
      if (isSuper(ad)) return { off: false, code: 'super', reason: `Click at ${usd(RULES.clickSuper)} or less since start always stays` };
      return { off: false, code: 'good', reason: stays };
    };
    const why = count ? `${count} of ${ads.length} ads: ${badText}. So the ${count === 1 ? 'lowest ad' : count + ' lowest ads'} in the ranking should go.`
      : narrow ? `Every ad has at least ${usd(RULES.dataMin)} of data, so the lowest ads go step by step, until the ${RULES.targetAds} best are left.` : '';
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

  // Granica miedzy najlepsza z odpadajacych a najslabsza z zostajacych jest prawie zadna: czekamy do wieczora.
  // scoreOf: wynik, na ktory patrzymy (3 pelne dni albo 3 dni razem z dzisiaj).
  function almostEqual(judged, scoreOf = (x) => x.score) {
    const off = judged.filter((x) => x.off), stay = judged.filter((x) => !x.off && x.rank && x.code !== 'super');
    if (!off.length || !stay.length || off.some((x) => x.code !== 'lowest' && x.code !== 'narrow')) return null;
    const byScore = (a, b) => scoreOf(b) - scoreOf(a);
    const above = stay.slice().sort(byScore).pop(), below = off.slice().sort(byScore)[0];
    return scoreOf(above) - scoreOf(below) < RULES.nearTie ? [above, below] : null;
  }

  /* 5 USD wiecej dla numeru 1, najwyzej do planu budzetu (pace: ile dziennie, zeby kwota starczyla do konca)
     i do 40 USD dziennie. Bez podwyzki, gdy klik jest powyzej 0,30 USD albo wyraznie podrozal. */
  function pickRaise(judged, pace) {
    const best = judged.find((x) => x.rank === 1);
    if (!best || best.off || pace == null || !(best.budget > 0) || best.warning) return null;
    const cost = clickCost(best);
    if (cost == null || overLimit(cost)) return null;
    const after = sum(judged.filter((x) => !x.off), 'budget') + RULES.raiseStep;
    if (after > Math.min(RULES.dailyMax, pace + RULES.raiseStep / 2) + 0.001) return null;
    const to = best.budget + RULES.raiseStep;
    return { adset_id: best.adset_id, label: best.label, nn: best.nn, from: best.budget, to, high: to > RULES.raiseWarn };
  }

  // Nie schodzimy ponizej 20 USD dziennie (podwyzka tez sie liczy): z listy do wylaczenia wracaja najlepsze.
  function keepMinimum(judged, pace, minimum = RULES.dailyMin, mayReturn = () => true) {
    const list = judged.slice();
    for (;;) {
      const raise = pickRaise(list, pace);
      const budget = sum(list.filter((x) => !x.off), 'budget') + (raise ? RULES.raiseStep : 0);
      const back = list.filter((x) => x.off && mayReturn(x)).sort(bestFirst)[0];
      if (!back || budget >= minimum - 0.001) return { judged: list, raise };
      list[list.indexOf(back)] = Object.assign({}, back, back.code === 'narrow' ? { off: false, code: 'good', reason: back.stays }
        : { off: false, code: 'minimum', reason: `Stays so the campaign keeps ${usd(minimum)} a day (${back.reason})` });
    }
  }

  // Zejscie do 2 najlepszych nie moze zabrac wiecej niz 5 USD z dziennego planu; za drogie odpadaja nawet do 20 USD.
  function settle(judged, pace) {
    const goal = pace == null ? sum(judged, 'budget') : pace;
    const first = keepMinimum(judged, pace, Math.max(RULES.dailyMin, goal - RULES.raiseStep), (x) => x.code === 'narrow');
    return keepMinimum(first.judged, pace);
  }

  // Wczoraj wydatek, a ani jednego klikniecia w zadnej reklamie: zepsuty pomiar, nie zle reklamy.
  function trackingLost(ads) {
    const yesterday = ads.map((ad) => ad.days[ad.days.length - 1]).filter(Boolean);
    return sum(yesterday, 'spend') >= RULES.trackedMin && !sum(yesterday, 'clicks');
  }

  /* ads: wlaczone reklamy {adset_id, name, budget, spend, clicks, listens, europe, today, days}, liczby od startu,
     days = ostatnie pelne dni od najstarszego {spend, clicks, listens}, today = dzis do tej pory,
     quiet = minuty od ostatniego klikniecia (potrzebne w dniu 1).
     hour: godzina w Polsce; pace: ile dziennie wedlug planu budzetu (null: bez podwyzki).
     spentToday: ile cala kampania wydala dzis do tej pory, razem z reklamami juz wylaczonymi.
     kept: {adset_id: kod}, reklamy zostawione dzis przez Marka, z tego samego powodu nie wracaja na liste.
     decidedToday: dzis juz byla decyzja, od dnia 3 nastepna propozycja dopiero jutro. */
  function plan({ day, hour = 0, ads: liveAds, day1Spend, totalSpend, spentToday = 0, pace = null, kept, decidedToday, planDays = RULES.days, planTotal = RULES.totalBudget }) {
    const ended = day > planDays || totalSpend >= planTotal;
    const recent = !ended && day >= RULES.recentFromDay, byRank = !ended && day >= 3, evening = hour >= RULES.eveningHour;
    const isNew = (ad) => byRank && !ad.days.slice(-RULES.badDays).every((d) => d.spend > 0);
    // od dnia 4 ranking i liczby na liscie z ostatnich 3 pelnych dni (wieczorem razem z dzisiaj), start = liczby od startu
    const lastDays = (ad, withToday) => ad.days.slice(-RULES.badDays).concat(withToday ? [ad.today] : []);
    const period = (ad) => (recent ? Object.assign({}, ad, total(lastDays(ad, evening)), { start: { spend: ad.spend, clicks: ad.clicks, listens: ad.listens } }) : ad);
    // dzien 1: reklama, ktora jeszcze nic nie wydala, nie ma numeru
    const tooLittle = (ad) => day <= 1 && ad.spend < RULES.rankMin;
    const judgedAds = liveAds.filter((ad) => !isNew(ad));
    const ads = withRanking(judgedAds.filter((ad) => !tooLittle(ad)).map(period))
      .concat(judgedAds.filter(tooLittle).map((ad) => Object.assign({}, ad, { score: 0, rank: null, places: null })));
    const fresh = liveAds.filter(isNew).map((ad) => Object.assign(period(ad), { score: 0, rank: null, places: null, off: false, code: 'new', reason: 'Too new to judge', warning: '' }));
    const limit = dayLimit(day, day1Spend, pace) - (day >= RULES.recentFromDay ? sum(fresh, 'budget') : 0);
    const spentBefore = spentToday + fresh.reduce((s, x) => s + restOfToday(x), 0);
    const lost = day >= 2 && trackingLost(liveAds);
    let judge, why = '';
    if (lost) {
      judge = () => ({ off: false, code: 'no_tracking', reason: 'Stays on, clicks are not measured' });
      why = 'Ads spent money yesterday, but no click was measured. Tracking may be broken, so nothing is proposed.';
    } else if (ended) judge = judgeAfterEnd;
    else if (day <= 1) judge = judgeDay1(sum(liveAds, 'listens') > sum(liveAds, 'clicks') * RULES.day1FewShare);
    else if (day === 2) judge = judgeByToday(ads, limit, spentBefore, Math.min(limit, RULES.day3Max));
    else if (decidedToday) {
      judge = () => ({ off: false, code: 'decided', reason: 'Stays on today' });
      why = "Today's decision is made. The next one comes tomorrow.";
    } else if (day === 3) {
      const byBudget = judgeByToday(ads, limit, spentBefore, pace == null ? RULES.dailyMin : dayLimit(RULES.recentFromDay, 0, pace));
      const lowest = judgeLowest(ads, (ad) => overLimit(clickCost(ad)), `click over ${usd(RULES.clickLimit)} since start`, false);
      judge = (ad) => { const j = lowest.judge(ad), b = byBudget(ad); return !j.off && b.off ? b : j; };
      why = lowest.why;
    } else {
      const enoughData = ads.length > RULES.targetAds && ads.every((ad) => sinceStart(ad).spend >= RULES.dataMin);
      const byBudget = judgeByBudget(ads, limit, RULES.targetAds);
      const lowest = judgeLowest(ads, badStreak, `click over ${usd(RULES.clickLimit)} for ${RULES.badDays} days in a row`, enoughData);
      judge = (ad) => { const j = lowest.judge(ad), b = byBudget(ad); return b.off && j.code !== 'lowest' ? b : j; };
      why = lowest.why;
    }
    let judged = ads.map((ad) => Object.assign({}, ad, judge(ad), { warning: priceWarning(ad) })).concat(fresh);
    let raise = null;
    if (byRank && !decidedToday && !lost) ({ judged, raise } = settle(judged, pace));
    else if (day === 2 && !ended && !lost) ({ judged } = keepMinimum(judged, null));
    else if (day <= 1 && !ended) judged = day1Range(judged, totalSpend);
    // rano: czy dzisiejsze liczby nie podwazaja decyzji z 3 pelnych dni (w dniu 3 dzisiaj juz jest w liczbach)
    const nowScore = recent && !evening ? Object.fromEntries(withRanking(judgedAds.map((ad) => Object.assign({}, ad, total(lastDays(ad, true))))).map((ad) => [ad.adset_id, ad.score])) : null;
    const equal = byRank && !evening && (almostEqual(judged) || (nowScore && almostEqual(judged, (x) => nowScore[x.adset_id])));
    if (equal) {
      raise = null;
      judged = judged.map((x) => (x.off ? Object.assign({}, x, { off: false, code: 'wait', reason: `Almost equal to the next ad, decided at ${RULES.eveningHour}:00` }) : x));
      why = `Not sure yet: ${equal[0].label} and ${equal[1].label} are almost equal${equal[0].score - equal[1].score < RULES.nearTie ? '' : ' with today counted in'}. The decision waits until ${RULES.eveningHour}:00.`;
    }
    judged = judged.map((x) => (x.off && kept && kept[x.adset_id] === x.code ? Object.assign({}, x, { off: false, code: 'kept', reason: `You kept it today (${x.reason})` }) : x));
    const off = judged.filter((x) => x.off).sort((a, b) => bestFirst(b, a));
    const stay = judged.filter((x) => !x.off).sort(bestFirst);
    return {
      day, ended, off, stay, why, recent, evening, raise, waiting: !!equal,
      spentToday: day <= 1 ? totalSpend : spentToday, todayEnd: (day <= 1 ? totalSpend : spentToday) + stay.reduce((s, x) => s + restOfToday(x), 0) + (raise ? RULES.raiseStep : 0),
      budgetBefore: sum(judged, 'budget'), budgetAfter: sum(stay, 'budget') + (raise ? RULES.raiseStep : 0),
    };
  }

  root.MM_AD_RULES = { plan, withRanking, clickCost, usd, RULES, WEIGHTS };
})(typeof window !== 'undefined' ? window : globalThis);
