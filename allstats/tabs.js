/* Zakladki allstats (Marek 2027-01-01: panel zrobil sie za dlugi, ma sie ladowac tylko to, co klikne).
   Kazda rubryka z atrybutem data-tab to osobna zakladka. Skrypt rubryki nie startuje sam po otwarciu strony, tylko mowi
   MMTabs.onFirstShow([...], load): dane pobieraja sie raz, przy pierwszym otwarciu jednej z podanych zakladek.
   Payouts i Tax licza sie z modelu Earnings, dlatego payback.js podaje wszystkie trzy.
   Adres pamieta zakladke (#tax), a bez niej otwiera sie ostatnio ogladana. Ten plik musi byc przed skryptami rubryk. */
(function (root) {
  const STORE_KEY = 'mm-allstats-tab';

  // ---------- logika (testy: tests/tabs.test.mjs) ----------
  const pick = ({ hash, saved, ids }) => [String(hash || '').replace(/^#/, ''), saved].find((id) => ids.includes(id)) || ids[0];

  function createLoader() {
    const waiting = [];
    const shown = new Set();
    const runReady = () => waiting.splice(0).forEach((w) => (w.ids.some((id) => shown.has(id)) ? w.load() : waiting.push(w)));
    return {
      onFirstShow(ids, load) { waiting.push({ ids, load }); runReady(); },
      show(id) { shown.add(id); runReady(); },
      wasShown: (id) => shown.has(id),
    };
  }

  // Strzalki, Home i End w pasku zakladek.
  function nextIndex(key, index, count) {
    return { ArrowRight: (index + 1) % count, ArrowLeft: (index - 1 + count) % count, Home: 0, End: count - 1 }[key] ?? null;
  }

  const loader = createLoader();
  root.MMTabs = { pick, createLoader, nextIndex, onFirstShow: loader.onFirstShow, wasShown: loader.wasShown };
  if (typeof document === 'undefined') return;

  // ---------- strona ----------
  const readSaved = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };   // prywatne okno: bez pamieci
  const writeSaved = (id) => { try { localStorage.setItem(STORE_KEY, id); } catch { /* nie szkodzi, zostaje adres */ } };

  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.getElementById('tabBar');
    const panels = [...document.querySelectorAll('[data-tab]')];
    const ids = panels.map((p) => p.id);
    bar.innerHTML = '';
    const tabs = panels.map((p) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.id = `tab-${p.id}`;
      tab.textContent = p.dataset.tab;
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-controls', p.id);
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', tab.id);
      bar.append(tab);
      return tab;
    });

    function open(id) {
      panels.forEach((p, i) => {
        const on = p.id === id;
        p.hidden = !on;
        tabs[i].setAttribute('aria-selected', String(on));
        tabs[i].tabIndex = on ? 0 : -1;
        // tylko w poziomie: scrollIntoView przewijaloby tez strone
        if (on) bar.scrollLeft = tabs[i].offsetLeft - (bar.clientWidth - tabs[i].offsetWidth) / 2;
      });
      writeSaved(id);
      loader.show(id);
    }

    function choose(id) {
      if (location.hash !== `#${id}`) history.pushState(null, '', `#${id}`);
      open(id);
      // pasek jest przyklejony u gory: nowa zakladka zaczyna sie od poczatku, a nie od miejsca, do ktorego przewinieto poprzednia
      // (polozenie przyklejonego paska to zawsze gora okna, dlatego liczy sie element nad nim)
      const top = bar.parentElement.previousElementSibling.getBoundingClientRect().bottom + scrollY;
      if (scrollY > top) scrollTo({ top, behavior: 'instant' });
    }

    tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => choose(ids[i]));
      tab.addEventListener('keydown', (ev) => {
        if (ev.altKey || ev.ctrlKey || ev.metaKey) return;   // Alt i strzalka w lewo to cofanie w przegladarce
        const next = nextIndex(ev.key, i, tabs.length);
        if (next === null) return;
        ev.preventDefault();
        choose(ids[next]);
        tabs[next].focus({ preventScroll: true });
      });
    });
    addEventListener('popstate', () => open(pick({ hash: location.hash, saved: null, ids })));
    const first = pick({ hash: location.hash, saved: readSaved(), ids });
    history.replaceState(history.state, '', `#${first}`);   // zeby cofniecie wrocilo do tej zakladki, a nie do Earnings
    open(first);
  });
})(typeof window === 'undefined' ? globalThis : window);
