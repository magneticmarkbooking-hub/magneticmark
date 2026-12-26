/* Okienko presave: przełącza kartę z naszą stroną na HyperFollow, czeka aż się wczyta,
   potem przechodzi do zgody Spotify. Opis całości w presave.js. */
(function() {
  var ARTIST = 'magneticmark';
  var POLL_MS = 100;
  var MAX_WAIT_MS = 12000;
  // Zapas, żeby HyperFollow zdążył wczytać swoje skrypty. Potrzebny, gdy fan dał zgodę
  // już wcześniej: Spotify odsyła wtedy natychmiast, bez pytania.
  var SETTLE_MS = 1500;
  var BACK_KEY = 'mm_presave_back';
  var BACK_PATH = /^\/[a-z0-9]{2,60}\/presave\/(\?|$)/;

  var shortcut = new URLSearchParams(location.search).get('r') || '';
  if (!/^[a-z0-9-]{1,80}$/.test(shortcut)) {
    showOpenInBrowser();
    return;
  }

  var hyperfollowUrl = 'https://distrokid.com/hyperfollow/' + ARTIST + '/' + shortcut;
  var authUrl = 'https://distrokid.com/spotify/auth/?action=hyperfollow&artistNameShortcut=' + ARTIST +
    '&albumIdShortcut=' + shortcut;

  function showOpenInBrowser() {
    document.querySelector('.presave-spinner').hidden = true;
    document.getElementById('goText').textContent =
      'Spotify could not open here. Open this page in Safari or Chrome and tap Pre-save again.';
  }

  // Aplikacja otworzyła "okienko" w tej samej karcie: wracamy na stronę presave,
  // a ona zamieni przycisk na wyjście do przeglądarki.
  function returnToPresave() {
    var back = '';
    try {
      back = sessionStorage.getItem(BACK_KEY) || '';
      sessionStorage.removeItem(BACK_KEY);
    } catch (e) { /* tryb prywatny */ }
    if (!BACK_PATH.test(back)) return false;
    location.replace(back + (back.indexOf('?') === -1 ? '?' : '&') + 'nopopup=1');
    return true;
  }

  // Karta przeszła na HyperFollow, gdy nie mamy już dostępu do jej adresu (inna domena).
  function openerMovedAway() {
    try {
      void window.opener.location.href;
      return false;
    } catch (e) {
      return true;
    }
  }

  // Bez karty, która nas otworzyła, wynik nie miałby dokąd wrócić.
  if (!window.opener || window.opener.closed) {
    if (!returnToPresave()) showOpenInBrowser();
    return;
  }

  window.opener.location.href = hyperfollowUrl;

  var startedAt = Date.now();
  var timer = setInterval(function() {
    var isLost = !window.opener || window.opener.closed;
    if (isLost || Date.now() - startedAt > MAX_WAIT_MS) {
      clearInterval(timer);
      // Połączenie z kartą zerwane: HyperFollow ma własny przycisk presave.
      location.replace(hyperfollowUrl);
      return;
    }
    if (!openerMovedAway()) return;
    clearInterval(timer);
    setTimeout(function() { location.replace(authUrl); }, SETTLE_MS);
  }, POLL_MS);
})();
