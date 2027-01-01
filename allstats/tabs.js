/* Zakladki allstats (Marek 2027-01-01: panel zrobil sie za dlugi). Kazda rubryka z atrybutem data-tab to zakladka.
   Skrypt rubryki nie startuje sam, tylko mowi MMTabs.register([...], load), a load oddaje Promise. Najpierw wczytuje sie
   otwarta zakladka, potem w tle reszta, jedna po drugiej ("niech laduje sie wszystko po kolei, zeby potem nie czekac").
   Klikniecie zakladki, ktora jeszcze czeka, wczytuje ja od razu. Kropka przy nazwie = ta zakladka wlasnie pobiera dane.
   Payouts i Tax licza sie z modelu Earnings, dlatego payback.js podaje wszystkie trzy.
   Adres pamieta zakladke (#tax), a bez niej otwiera sie ostatnio ogladana. Ten plik musi byc przed skryptami rubryk. */
(function (root) {
  const STORE_KEY = 'mm-allstats-tab';
  const FIRST_MS = 1600;      // tyle trwa najdluzsze wejscie z motion.css razem z opoznieniami

  // ---------- logika (testy: tests/tabs.test.mjs) ----------
  const pick = ({ hash, saved, ids }) => [String(hash || '').replace(/^#/, ''), saved].find((id) => ids.includes(id)) || ids[0];

  /* onChange: wolane, gdy jakas rubryka zaczyna albo konczy pobieranie. */
  function createLoader(onChange = () => {}) {
    const sections = [];
    const shown = new Set();

    function start(section) {
      section.isStarted = section.isBusy = true;
      const finish = () => { section.isBusy = false; onChange(); };
      // blad jednej rubryki nie moze zatrzymac kolejki; komunikat pokazuje sama rubryka
      const loading = (async () => section.load())();
      section.done = loading.catch((err) => console.error('tabs', section.ids, err)).then(finish);
      onChange();
    }
    const startShown = () => sections.filter((s) => !s.isStarted && s.ids.some((id) => shown.has(id))).forEach(start);
    const of = (id) => sections.filter((s) => s.ids.includes(id));

    return {
      register(ids, load) { sections.push({ ids, load, isStarted: false, isBusy: false, done: null }); startShown(); },
      show(id) { shown.add(id); startShown(); return Promise.all(of(id).map((s) => s.done)); },
      // order: kolejnosc zakladek, zeby w tle najpierw wczytalo sie to, co jest na pasku pierwsze
      async loadRest(pause = async () => {}, order = []) {
        const place = (s) => Math.min(...s.ids.map((id) => (order.includes(id) ? order.indexOf(id) : order.length)));
        const waiting = () => sections.filter((s) => !s.isStarted).sort((a, b) => place(a) - place(b))[0];
        for (let next = waiting(); next; next = waiting()) {
          await pause();
          if (!next.isStarted) start(next);
          await next.done;
        }
      },
      isBusy: (id) => of(id).some((s) => s.isBusy),
      isReady: (id) => of(id).every((s) => s.isStarted && !s.isBusy),
      wasLoaded: (id) => of(id).some((s) => s.isStarted),
    };
  }

  // Strzalki, Home i End w pasku zakladek.
  function nextIndex(key, index, count) {
    return { ArrowRight: (index + 1) % count, ArrowLeft: (index - 1 + count) % count, Home: 0, End: count - 1 }[key] ?? null;
  }

  let showBusy = () => {};
  const loader = createLoader(() => showBusy());
  root.MMTabs = { pick, createLoader, nextIndex, register: loader.register, wasLoaded: loader.wasLoaded };
  if (typeof document === 'undefined') return;

  // ---------- strona ----------
  const whenIdle = () => new Promise((done) => { if ('requestIdleCallback' in root) requestIdleCallback(done, { timeout: 600 }); else setTimeout(done, 200); });
  const readSaved = () => { try { return localStorage.getItem(STORE_KEY); } catch { return null; } };   // prywatne okno: bez pamieci
  const writeSaved = (id) => { try { localStorage.setItem(STORE_KEY, id); } catch { /* nie szkodzi, zostaje adres */ } };

  document.addEventListener('DOMContentLoaded', () => {
    const bar = document.getElementById('tabBar');
    const panels = [...document.querySelectorAll('[data-tab]')];
    const ids = panels.map((p) => p.id);
    const seen = new Set();
    bar.innerHTML = '<i class="tab-line" aria-hidden="true"></i>';
    const line = bar.firstElementChild;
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

    showBusy = () => tabs.forEach((tab, i) => tab.classList.toggle('is-busy', loader.isBusy(ids[i])));

    // Podkreslenie to jeden element, ktory przesuwa sie miedzy zakladkami (transform, bez przeliczania ukladu).
    function moveLine() {
      const tab = tabs.find((x) => x.getAttribute('aria-selected') === 'true');
      if (tab) line.style.transform = `translateX(${tab.offsetLeft}px) scaleX(${tab.offsetWidth / 100})`;
    }

    // Wykresy rysuja sie, a karty wchodza tylko przy pierwszym obejrzeniu zakladki z danymi, nie przy kazdym powrocie.
    // Karty (is-fresh) tylko wtedy, gdy dane byly gotowe przed otwarciem: inaczej znikalyby i wchodzily drugi raz.
    function playOnce(panel, wasReady) {
      if (seen.has(panel.id) || panel.hidden) return;
      seen.add(panel.id);
      const names = wasReady ? ['is-first', 'is-fresh'] : ['is-first'];
      panel.classList.add(...names);
      setTimeout(() => panel.classList.remove(...names), FIRST_MS);
    }

    function open(id) {
      panels.forEach((p, i) => {
        const on = p.id === id;
        p.hidden = !on;
        tabs[i].setAttribute('aria-selected', String(on));
        tabs[i].tabIndex = on ? 0 : -1;
        // tylko w poziomie: scrollIntoView przewijaloby tez strone
        if (on) bar.scrollLeft = tabs[i].offsetLeft - (bar.clientWidth - tabs[i].offsetWidth) / 2;
      });
      moveLine();
      writeSaved(id);
      const panel = panels[ids.indexOf(id)], wasReady = loader.isReady(id);
      return loader.show(id).then(() => playOnce(panel, wasReady));
    }

    function choose(id, { isKey = false } = {}) {
      bar.parentElement.classList.toggle('by-key', isKey);   // klawiatura: bez animacji, zmiana od razu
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
        choose(ids[next], { isKey: true });
        tabs[next].focus({ preventScroll: true });
      });
    });
    addEventListener('popstate', () => open(pick({ hash: location.hash, saved: null, ids })));
    const first = pick({ hash: location.hash, saved: readSaved(), ids });
    history.replaceState(history.state, '', `#${first}`);   // zeby cofniecie wrocilo do tej zakladki, a nie do Earnings
    open(first).then(() => loader.loadRest(whenIdle, ids));
    // szerokosc zakladek zmienia sie po wczytaniu fontu i przy zmianie okna
    new ResizeObserver(moveLine).observe(bar);
    document.fonts.ready.then(moveLine);
  });
})(typeof window === 'undefined' ? globalThis : window);
