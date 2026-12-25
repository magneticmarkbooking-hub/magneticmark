/* Obliczenia pieniedzy dla allstats, bez DOM (Marek 2026-12-25): spodziewane wyplaty DistroKid
   i PIT za rok. Uzywaja ich payback.js (kafelki), payouts.js (tabela wyplat) i tax.js (rubryka Tax).
   Testy: node --test tests/earnings-math.test.mjs */
(function (root) {
  const REQUEST_DAYS = 2;        // zaksiegowanie w DistroKid -> prosba o wyplate (dni)
  const PROCESS_DAYS = 3;        // prosba -> wyplata wyslana (dni robocze)
  const BANK_DAYS = 2;           // wyplata wyslana -> pieniadze na koncie (dni robocze)
  const READY_MIN_USD = 50;      // od tego salda wyplata jest gotowa do zlecenia, mniejsze saldo czeka na nastepna
  const MIN_POSTED_SHARE = 0.2;  // najnowszy miesiac ponizej tej czesci poprzedniego to ksiegowanie w toku
  const US_TAX_RATIO = 0.0039;   // szacunek podatku USA, gdy brak kwoty z maila (2026: 72,44 USD z 18 531 USD)

  // Zasady PIT dla 2026 i 2027 sa takie same: prezydent zawetowal nowa skale 27.11.2026,
  // a limit 50% kosztow to gorna granica pierwszego progu (art. 22 ust. 9a ustawy o PIT).
  const TAX = { checkedTo: 2027, kupRate: 0.5, kupLimit: 120000, threshold: 120000, reduction: 3600, low: 0.12, high: 0.32 };

  const isoDay = (d) => d.toISOString().slice(0, 10);
  const addDays = (day, n) => { const d = new Date(day + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); };
  const isWeekend = (day) => [0, 6].includes(new Date(day + 'T00:00:00Z').getUTCDay());
  function addBusinessDays(day, n) {
    let d = day;
    for (let left = n; left > 0;) { d = addDays(d, 1); if (!isWeekend(d)) left -= 1; }
    return d;
  }
  const daysIn = (m) => new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate();
  const monthEnd = (m) => `${m}-${String(daysIn(m)).padStart(2, '0')}`;
  const nextMonth = (m) => addDays(monthEnd(m), 1).slice(0, 7);
  const min = (a, b) => (a < b ? a : b);
  const max = (a, b) => (a > b ? a : b);
  const sum = (list, fn) => list.reduce((s, x) => s + fn(x), 0);

  // Miesiace zaksiegowane przez DistroKid, rosnaco. Raport przychodzi codziennie, wiec najnowszy miesiac
  // moze miec dopiero pierwsze grosze albo korekte (25.09.2026: Spotify -587 USD, dzien pozniej +3277);
  // taki miesiac liczymy dalej jako czekajacy.
  function postedMonths(byMonth) {
    const months = Object.keys(byMonth).sort();
    while (months.length > 1 && byMonth[months[months.length - 1]] < MIN_POSTED_SHARE * byMonth[months[months.length - 2]]) months.pop();
    return months;
  }

  const bankDate = (w) => w.bank_date || addBusinessDays(w.withdrawn_on, BANK_DAYS);
  const expectedBank = (postedDay) => addBusinessDays(addDays(postedDay, REQUEST_DAYS), PROCESS_DAYS + BANK_DAYS);
  const usTax = (w) => (w.us_tax_usd != null ? Number(w.us_tax_usd) : Number(w.amount_usd) * US_TAX_RATIO);

  // Wyplaty, ktore jeszcze nie przyszly, po jednej na miesiac Spotify. DistroKid ksieguje Spotify za
  // miesiac M ok. 57 dni po jego koncu, razem z YouTube i reszta sklepow za M+1. Liczone tylko do
  // ostatniego dnia z danymi (lastDay), bez prognozy, wiec kwoty rosna z kazdym odswiezeniem.
  // Saldo juz zaksiegowane jest osobna pozycja "ready" (mozna je zlecic od razu).
  // Zaksiegowana juz czesc otwartego miesiaca YouTube (ytPartial) jest w saldzie, wiec schodzi z szacunku.
  function upcomingPayouts({ pending, balance, ytLastMonth, lastDay, ytDay, otherDaily, today, ytPartial = {}, balanceSpotify = 0 }) {
    const isReady = balance >= READY_MIN_USD;
    const ytFirst = ytLastMonth ? nextMonth(ytLastMonth) + '-01' : null;   // pierwszy niezaksiegowany dzien YouTube
    const lines = pending.map((p, i) => {
      const ytMonth = nextMonth(p.month);
      const from = i === 0 ? ytFirst : ytFirst && max(ytFirst, ytMonth + '-01');
      const to = lastDay ? min(monthEnd(ytMonth), lastDay) : null;
      let youtube = 0, days = 0;
      if (from && to) for (let d = from; d <= to; d = addDays(d, 1)) { youtube += ytDay(d); days += 1; }
      const inBalance = sum(Object.keys(ytPartial).filter((m) => from && m >= from.slice(0, 7) && m <= ytMonth), (m) => ytPartial[m]);
      youtube = Math.max(0, youtube - inBalance);
      const other = days * otherDaily;
      const carried = i === 0 && !isReady ? balance : 0;
      const expected = max(p.expected, today);
      return {
        month: p.month, ytMonth, streams: p.streams, spotify: p.amount, youtube, other, balance: carried,
        total: p.amount + youtube + other + carried, expected, bank: expectedBank(expected),
        complete: Boolean(p.complete && lastDay && monthEnd(ytMonth) <= lastDay),
      };
    });
    const ready = isReady ? { total: balance, spotify: balanceSpotify, rest: balance - balanceSpotify, bank: expectedBank(today) } : null;
    return { ready, lines, total: sum(lines, (l) => l.total) + (ready ? ready.total : 0) };
  }

  // Wyplacone kwoty z podzialem: Spotify i reszta z zaksiegowan od poprzedniej wyplaty.
  function paidPayouts(withdrawals, postings) {
    const sorted = [...withdrawals].sort((a, b) => (a.withdrawn_on < b.withdrawn_on ? -1 : 1));
    return sorted.map((w, i) => {
      const since = i ? sorted[i - 1].withdrawn_on : '';
      const spotify = sum(postings.filter((p) => p.inserted >= since && p.inserted < w.withdrawn_on), (p) => Number(p.spotify || 0));
      const total = Number(w.amount_usd);
      return { bank: bankDate(w), isBankExact: Boolean(w.bank_date), total, spotify, rest: total - spotify };
    });
  }

  // Ile pieniedzy wplywa na konto w danym miesiacu kalendarzowym (Marek 2026-12-25: miesiac wplywu,
  // nie miesiac streamow). Kilka wyplat w jednym miesiacu sumuje sie w jeden wiersz.
  function byBankMonth(payouts) {
    const months = [...new Set(payouts.map((p) => p.bank.slice(0, 7)))].sort();
    return months.map((month) => {
      const list = payouts.filter((p) => p.bank.startsWith(month));
      return {
        month, banks: list.map((p) => p.bank).sort(), total: sum(list, (p) => p.total), spotify: sum(list, (p) => p.spotify),
        rest: sum(list, (p) => p.rest), isBankExact: list.every((p) => p.isBankExact), isGrowing: list.some((p) => p.complete === false),
        readyTotal: sum(list.filter((p) => p.isReady), (p) => p.total),
      };
    });
  }

  // Miesiace z pieniedzmi w drodze (rosnaco) i ostatnie miesiace, w ktorych pieniadze juz wplynely (od najnowszego).
  function payoutMonths({ ready, lines, paid, paidMonths }) {
    const onTheWay = [...(ready ? [{ ...ready, isReady: true }] : []), ...lines.map((l) => ({ ...l, rest: l.total - l.spotify }))];
    return { expected: byBankMonth(onTheWay), received: byBankMonth(paid).slice(-paidMonths).reverse() };
  }

  function taxScale(income) {
    if (income <= 0) return 0;
    const low = TAX.low * Math.min(income, TAX.threshold) - TAX.reduction;
    return Math.max(0, low) + Math.max(0, income - TAX.threshold) * TAX.high;
  }

  // PIT za rok: tantiemy (50% kosztow z limitem) razem z etatem, minus zaliczki i podatek z USA.
  function yearTax({ musicPln, usTaxPln, inputs }) {
    const n = (k) => Number(inputs[k] || 0);
    const musicIncome = musicPln + n('other_income');
    const costs = Math.min(musicIncome * TAX.kupRate, TAX.kupLimit);
    const musicNet = musicIncome - costs;
    const employment = n('employment_income');
    const people = inputs.joint ? 2 : 1;
    const base = employment + (inputs.joint ? n('spouse_income') : 0);
    const tax = people * taxScale((base + musicNet) / people);
    // odliczenie podatku z USA (PIT/ZG) nie moze przekroczyc podatku przypadajacego na muzyke
    const usTax = musicNet > 0 ? Math.min(usTaxPln, tax * musicNet / (base + musicNet)) : 0;
    const paid = n('employment_tax_paid') + (inputs.joint ? n('spouse_tax_paid') : 0);
    return {
      musicIncome, costs, isCostLimit: musicIncome * TAX.kupRate > TAX.kupLimit, musicNet, employment,
      tax, paid, usTax, due: tax - paid - usTax, musicTax: tax - people * taxScale(base / people),
    };
  }

  root.MMEarnings = {
    TAX, BANK_DAYS, US_TAX_RATIO, addDays, addBusinessDays, monthEnd, nextMonth, bankDate, usTax, postedMonths,
    upcomingPayouts, paidPayouts, payoutMonths, taxScale, yearTax,
  };
})(typeof window === 'undefined' ? globalThis : window);
