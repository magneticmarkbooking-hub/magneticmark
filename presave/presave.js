/* ===========================================================
   MAGNETICMARK, strona presave (/<wydanie>/presave/), wspólna dla wszystkich wydań.
   Presave zapisuje DistroKid (HyperFollow), my nie widzimy żadnych tokenów Spotify.

   Jak to działa (2026-12-26):
     1. Klik otwiera okienko go.html (musi być z prawdziwego kliknięcia, inaczej blokada).
     2. go.html przełącza tę kartę na HyperFollow, a samo przechodzi do zgody Spotify.
     3. Po zgodzie okienko DistroKid oddaje wynik karcie, która je otworzyła. Karta jest już
        stroną HyperFollow, więc zapis się udaje i okienko samo się zamyka.
   Bez kroku 2 fan zobaczyłby ekran "Click here to continue".

   Instagram, Facebook i TikTok nie otwierają okienek (Android ładuje je w tej samej karcie),
   więc tam przycisk najpierw przenosi stronę do przeglądarki telefonu (?again=1).
   =========================================================== */
(function() {
  var POPUP_WIDTH = 550;
  var POPUP_HEIGHT = 700;
  var NO_TRACK_ID = 'WKLEJ_TU_ID_UTWORU';
  var BACK_KEY = 'mm_presave_back';
  var LEAVE_CHECK_MS = 2500;
  var IN_APP_UA = /Instagram|Barcelona|FBAN|FBAV|FB_IAB|TikTok|musical_ly|BytedanceWebview|Snapchat|; wv\)/i;
  var IOS_UA = /iPhone|iPad|iPod/i;

  // Dzień premiery: worker wstawił ID utworu, presave nie ma już sensu, idziemy na stronę wydania.
  if (typeof RELEASE_LINK === 'string' && RELEASE_LINK.indexOf(NO_TRACK_ID) === -1) {
    location.replace('../' + location.search);
    return;
  }

  var button = document.getElementById('spotifyBtn');
  var hint = document.getElementById('presaveHint');
  if (!button) return;

  var ua = navigator.userAgent;
  var params = new URLSearchParams(location.search);
  // nopopup: go.html wróciło tutaj, bo aplikacja otworzyła okienko w tej samej karcie.
  var hasNoPopup = params.has('nopopup');
  var isInApp = IN_APP_UA.test(ua) || (IOS_UA.test(ua) && !/Safari\//.test(ua));

  function browserUrl() {
    var query = new URLSearchParams(location.search);
    query.delete('nopopup');
    query.set('again', '1');
    return 'https://' + location.host + location.pathname + '?' + query;
  }

  // Adres, który wyprowadza stronę z aplikacji do przeglądarki. Pusty, gdy nie ma takiej drogi.
  function exitHref() {
    var url = browserUrl();
    if (/Android/i.test(ua)) {
      return 'intent://' + url.replace('https://', '') +
        '#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end';
    }
    if (!IOS_UA.test(ua)) return '';
    if (/Instagram/i.test(ua)) return 'instagram://extbrowser/?url=' + encodeURIComponent(url);
    if (/Barcelona/i.test(ua)) return 'barcelona://extbrowser/?url=' + encodeURIComponent(url);
    return 'x-safari-' + url;
  }

  var hyperfollowHref = button.href;
  var exit = isInApp || hasNoPopup ? exitHref() : '';
  // Zwykły link, nie przejście ze skryptu: iPhone gubi przejścia ze skryptu do innych aplikacji.
  if (exit) button.href = exit;
  if (hasNoPopup && !exit && hint) hint.hidden = false;
  if (params.has('again')) button.querySelector('span').textContent = 'Tap again to pre-save';

  // Informacja o DistroKid siedzi w panelu cookies, nie pod przyciskiem (Marek, 2026-12-26).
  function addPanelInfo() {
    var saveButton = document.querySelector('#mmConsentPanel .mmc-save');
    if (!saveButton) return;
    var info = document.createElement('p');
    info.className = 'mmc-text';
    info.append('Pre-save runs through DistroKid. On release day the track is added to your Spotify library. ' +
      'It also follows MagneticMark on Spotify and shares your email with the artist. ');
    var link = document.createElement('a');
    link.href = hyperfollowHref;
    link.textContent = 'Pre-save without sharing email';
    info.append(link);
    saveButton.before(info);
  }
  // consent.js buduje panel w swoim DOMContentLoaded, zapisanym wcześniej (jest w <head>).
  document.addEventListener('DOMContentLoaded', addPanelInfo);

  function popupFeatures() {
    var left = Math.max(0, (screen.width - POPUP_WIDTH) / 2);
    var top = Math.max(0, (screen.height - POPUP_HEIGHT) / 2);
    return 'width=' + POPUP_WIDTH + ',height=' + POPUP_HEIGHT + ',left=' + left + ',top=' + top;
  }

  function trackClick() {
    if (typeof fbq === 'undefined' || (window.mmConsent && !window.mmConsent.ads)) return;
    // Własne zdarzenie, nie ViewContent: ViewContent to cel kampanii wydania.
    fbq('trackCustom', 'PresaveClick', { content_name: button.dataset.hyperfollow });
  }

  function showHintIfStillHere() {
    setTimeout(function() {
      if (document.visibilityState === 'visible' && hint) hint.hidden = false;
    }, LEAVE_CHECK_MS);
  }

  button.addEventListener('click', function(event) {
    trackClick();
    if (exit) {
      showHintIfStillHere();
      return;
    }
    event.preventDefault();
    try { sessionStorage.setItem(BACK_KEY, location.pathname + location.search); } catch (e) { /* tryb prywatny */ }
    var popup = window.open('/presave/go.html?r=' + encodeURIComponent(button.dataset.hyperfollow),
      'mmPresave', popupFeatures());
    // Przeglądarki wbudowane (np. Instagram) potrafią nie otworzyć okienka.
    if (!popup && hint) hint.hidden = false;
  });
})();
