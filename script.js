/* ===========================
   MAGNETICMARK – script.js
   =========================== */

// ===== LANGUAGE =====
// Język strony wynika z adresu: /, /en/ albo /de/
const LANG_PATHS = { pl: '/', en: '/en/', de: '/de/' };
const TRANSLATED_ATTRS = ['placeholder', 'content', 'alt'];
let currentLang = Object.keys(LANG_PATHS).find(lang => LANG_PATHS[lang] === location.pathname) || 'pl';

function saveLang(lang) {
  try { localStorage.setItem('mm-lang', lang); } catch (e) { /* tryb prywatny */ }
}

// Pierwsza wizyta zapamiętuje język strony; potem zmienia go tylko wybór z menu
function rememberFirstLang() {
  try {
    if (!localStorage.getItem('mm-lang')) saveLang(currentLang);
  } catch (e) { /* tryb prywatny */ }
}

function setLang(lang) {
  currentLang = lang;
  document.getElementById('langToggle').textContent = lang.toUpperCase();
  document.querySelectorAll('[data-pl]').forEach(el => {
    const val = el.getAttribute('data-' + lang) || el.getAttribute('data-en');
    if (val) el.innerHTML = val;
  });
  // Placeholdery pól, opisy zdjęć i metadane
  TRANSLATED_ATTRS.forEach(name => {
    document.querySelectorAll(`[data-pl-${name}]`).forEach(el => {
      const val = el.getAttribute(`data-${lang}-${name}`);
      if (val) el.setAttribute(name, val);
    });
  });
  document.documentElement.lang = lang;
  // Aktywna opcja w menu
  document.querySelectorAll('.lang-option').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.lang === lang);
  });
}

// Rozwijane menu języka
const langDropdown = document.getElementById('langDropdown');
const langMenu = document.getElementById('langMenu');
const langToggle = document.getElementById('langToggle');

langToggle.addEventListener('click', (e) => {
  e.stopPropagation();
  langMenu.classList.toggle('open');
});

document.querySelectorAll('.lang-option').forEach(btn => {
  btn.addEventListener('click', (e) => {
    saveLang(btn.dataset.lang);
    // nowa karta (Ctrl, Cmd, Shift) otwiera się normalnie
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    // Zmiana w miejscu, bez przeładowania, żeby nie przerywać muzyki
    e.preventDefault();
    e.stopPropagation();
    setLang(btn.dataset.lang);
    history.replaceState(null, '', LANG_PATHS[btn.dataset.lang] + location.search + location.hash);
    langMenu.classList.remove('open');
  });
});

document.addEventListener('click', () => {
  langMenu.classList.remove('open');
});

// ===== NAVBAR =====
const navbar = document.getElementById('navbar');
window.addEventListener('scroll', () => {
  navbar.classList.toggle('scrolled', window.scrollY > 50);
}, { passive: true });

// ===== HAMBURGER =====
const hamburger = document.getElementById('hamburger');
const navLinks = document.getElementById('navLinks');

function closeMenu() {
  navLinks.classList.remove('open');
  hamburger.setAttribute('aria-expanded', false);
  hamburger.querySelectorAll('span').forEach(s => {
    s.style.transform = '';
    s.style.opacity = '';
  });
  const scrollY = parseInt(document.body.style.top || '0') * -1;
  document.body.classList.remove('menu-open');
  document.body.style.top = '';
  if (scrollY) window.scrollTo(0, scrollY);
}

hamburger.addEventListener('click', () => {
  const isOpen = !navLinks.classList.contains('open');
  if (isOpen) {
    const scrollY = window.scrollY;
    document.body.style.top = `-${scrollY}px`;
    document.body.classList.add('menu-open');
    navLinks.classList.add('open');
    hamburger.setAttribute('aria-expanded', true);
    const spans = hamburger.querySelectorAll('span');
    spans[0].style.transform = 'translateY(7px) rotate(45deg)';
    spans[1].style.opacity = '0';
    spans[2].style.transform = 'translateY(-7px) rotate(-45deg)';
  } else {
    closeMenu();
  }
});

navLinks.querySelectorAll('a').forEach(a => {
  a.addEventListener('click', () => closeMenu());
});

// ===== SMOOTH SCROLL =====
document.querySelectorAll('a[href^="#"]').forEach(a => {
  a.addEventListener('click', e => {
    e.preventDefault();
    const target = document.querySelector(a.getAttribute('href'));
    if (target) {
      const heading = target.querySelector('.section-title, .section-label, h2') || target;
      const offset  = navbar.offsetHeight + 24;
      const top     = heading.getBoundingClientRect().top + window.scrollY - offset;
      window.scrollTo({ top, behavior: 'smooth' });
    }
  });
});

// ===== FOOTER YEAR =====
document.getElementById('year').textContent = new Date().getFullYear();

// ===== FADE IN ON SCROLL (bez gallery-grid!) =====
const observer = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (e.isIntersecting) {
      e.target.classList.add('visible');
      observer.unobserve(e.target);
    }
  });
}, { threshold: 0.08, rootMargin: '0px 0px -40px 0px' });

// Celowo NIE dodajemy gallery-grid do observera - to powodowało reload zdjęć
document.querySelectorAll('.bio-grid, .section-title, .event-item, .track-card').forEach(el => {
  el.classList.add('fade-in');
  observer.observe(el);
});

// ===== ANIMOWANE LICZNIKI =====
// Uruchamiane TYLKO przez enterSite() - nie przez scroll
let countersStarted = false;
const COUNTER_DURATION_MS = 2200;
const COUNTER_DELAY_MS = 300;

// Cele są w milionach. Licznik leci tysiącami i dopiero na końcu staje na milionach
// (Marek, 2026-12-16). Końcową jednostkę trzymają atrybuty data-pl/en/de.
const THOUSANDS = { pl: '\u00a0TYS.', en: 'K', de: '\u00a0TSD.' };
const NUMBER_LOCALES = { pl: 'pl-PL', en: 'en-US', de: 'de-DE' };

function showCounter(el, progress) {
  const unit = el.nextElementSibling;
  const target = Number(el.dataset.target);
  if (progress >= 1) {
    el.textContent = String(target);
    unit.textContent = unit.getAttribute('data-' + currentLang);
    return;
  }
  const eased = 1 - Math.pow(1 - progress, 2);
  const thousands = Math.floor(eased * target * 1000);
  el.textContent = thousands.toLocaleString(NUMBER_LOCALES[currentLang]);
  unit.textContent = THOUSANDS[currentLang];
}

function animateCounter(el) {
  const startTime = performance.now();
  function update(now) {
    const progress = Math.max(0, Math.min((now - startTime) / COUNTER_DURATION_MS, 1));
    showCounter(el, progress);
    if (progress < 1) requestAnimationFrame(update);
  }
  requestAnimationFrame(update);
}

// W HTML są prawdziwe liczby (dla botów i bez JavaScriptu), animacja startuje od zera
const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const counters = Array.from(document.querySelectorAll('.stat-value'));
function resetCounters() {
  if (!prefersReducedMotion) counters.forEach(el => showCounter(el, 0));
}
resetCounters();

function startCounters() {
  if (countersStarted || prefersReducedMotion) return;
  countersStarted = true;
  setTimeout(() => counters.forEach(animateCounter), COUNTER_DELAY_MS);
}

// ===== TRĄBKA POPUP =====
function animateTrumpet() {
  const trumpet = document.querySelector('.stat-trumpet');
  if (!trumpet) return;
  trumpet.style.display = 'inline-block';
  trumpet.style.transition = 'transform 0.6s cubic-bezier(0.34,1.56,0.64,1)';
  // Wolniejsza sekwencja
  setTimeout(() => { trumpet.style.transform = 'scale(0.5) rotate(-20deg)'; }, 0);
  setTimeout(() => { trumpet.style.transform = 'scale(2) rotate(-10deg)'; }, 600);
  setTimeout(() => { trumpet.style.transform = 'scale(0.95) rotate(5deg)'; }, 1200);
  setTimeout(() => { trumpet.style.transform = 'scale(1) rotate(0deg)'; }, 1600);
}


// ===== PRELOAD IMAGES PODCZAS INTRO =====
function preloadAllImages() {
  // Galerię ładuje initGallery, tutaj bio i okładki wydań
  const covers = Array.from(document.querySelectorAll('.track-card img')).map(img => img.src);
  ['/images/bio.webp', ...covers].forEach(src => {
    const img = new Image();
    img.src = src;
  });
}

// ===== GALLERY BLUR + CACHE FIX =====
function initGallery() {
  document.querySelectorAll('.gallery-item img').forEach(img => {
    if (img.dataset.galleryInit) return;
    img.dataset.galleryInit = '1';

    // Zmień loading na eager - przeglądarka nie wyrzuci z pamięci
    img.loading = 'eager';
    img.classList.add('img-loading');

    function onLoad() {
      img.classList.remove('img-loading');
      img.classList.add('img-loaded');
    }

    if (img.complete && img.naturalWidth > 0) {
      onLoad();
    } else {
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onLoad, { once: true });
    }
  });

  // Prefetch wszystkich zdjęć galerii do pamięci cache
  document.querySelectorAll('.gallery-item img').forEach(img => {
    const src = img.getAttribute('src');
    if (src) {
      const preload = new Image();
      preload.src = src;
    }
  });
}

// ===== GALLERY LIGHTBOX =====
let lightboxImages = [];
let lightboxIndex = 0;

function showLightboxImage() {
  const { src, alt } = lightboxImages[lightboxIndex];
  const img = document.getElementById('lightboxImg');
  img.src = src;
  img.alt = alt;
  updateLightboxCounter();
}

// Strzałki przewijają tylko zdjęcia z tej samej grupy (MagneticMark albo Shows)
function openLightbox(item) {
  const items = Array.from(item.closest('.gallery-group').querySelectorAll('.gallery-item'));
  lightboxImages = items.map(i => {
    const img = i.querySelector('img');
    return { src: img.dataset.full, alt: img.alt };
  });
  lightboxIndex = items.indexOf(item);
  document.getElementById('lightbox').classList.add('open');
  document.body.style.overflow = 'hidden';
  showLightboxImage();
}

function updateLightboxCounter() {
  const counter = document.getElementById('lightboxCounter');
  if (counter) counter.textContent = lightboxImages.length > 1 ? `${lightboxIndex + 1} / ${lightboxImages.length}` : '';
}

function lightboxNav(dir) {
  if (!lightboxImages.length) return;
  lightboxIndex = (lightboxIndex + dir + lightboxImages.length) % lightboxImages.length;
  const img = document.getElementById('lightboxImg');
  img.style.opacity = '0';
  img.style.transition = 'opacity 0.15s ease';
  setTimeout(() => {
    showLightboxImage();
    img.style.opacity = '1';
  }, 150);
}

function closeLightbox() {
  document.getElementById('lightbox').classList.remove('open');
  document.body.style.overflow = '';
}

document.addEventListener('keydown', e => {
  const lb = document.getElementById('lightbox');
  if (!lb || !lb.classList.contains('open')) return;
  if (e.key === 'Escape') closeLightbox();
  if (e.key === 'ArrowLeft') lightboxNav(-1);
  if (e.key === 'ArrowRight') lightboxNav(1);
});

function setupGalleryClicks() {
  document.querySelectorAll('.gallery-item').forEach(item => {
    item.addEventListener('click', () => openLightbox(item));
  });
}

// ===== LISTY: WYDANIA, EVENTY, PRESS =====
// Normalnie wypełnia je worker (homepage.js). Tu tylko zapas, gdy strona przyszła bez nich.
async function fillMissingLists() {
  const missing = ['tracks', 'events', 'press'].filter(name => {
    const list = document.getElementById({ tracks: 'tracksGrid', events: 'eventsList', press: 'pressGrid' }[name]);
    return list && !list.children.length;
  });
  if (!missing.length) return;

  const { renderTracks, renderEvents, renderPress } = await import('/site-render.js');
  const loaders = {
    tracks: items => { document.getElementById('tracksGrid').innerHTML = renderTracks(items); },
    press: items => { document.getElementById('pressGrid').innerHTML = renderPress(items, currentLang); },
    events: items => {
      document.getElementById('eventsList').innerHTML = renderEvents(items, currentLang);
      document.getElementById('eventsEmpty').style.display = items.length ? 'none' : 'block';
    },
  };
  await Promise.all(missing.map(async name => {
    const res = await fetch(`/${name}.json`);
    if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`);
    loaders[name](await res.json());
  }));
}

// ===== BACK TO TOP =====
const backToTop = document.getElementById('backToTop');
window.addEventListener('scroll', () => {
  backToTop?.classList.toggle('visible', window.scrollY > 400);
}, { passive: true });

// ===== AUDIO CONTROLS =====
const FADE_STEP = 0.02;
const FADE_INTERVAL_MS = 80;
const bgAudio = document.getElementById('bgAudio');
const volumeSlider = document.getElementById('volumeSlider');
let isMuted = false;
let lastVolume = 0.6;
let fadeTimer = null;

function updateSoundControls() {
  document.getElementById('iconSound').style.display = isMuted ? 'none' : 'block';
  document.getElementById('iconMute').style.display = isMuted ? 'block' : 'none';
}

function toggleMute() {
  isMuted = !isMuted;
  bgAudio.muted = isMuted;
  volumeSlider.value = isMuted ? 0 : Math.round(lastVolume * 100);
  updateSoundControls();
}

function setVolume(val) {
  clearInterval(fadeTimer);
  const volume = val / 100;
  bgAudio.volume = volume;
  if (volume > 0) lastVolume = volume;
  isMuted = volume === 0;
  bgAudio.muted = isMuted;
  updateSoundControls();
}

// Start od ciszy do głośności z suwaka
function fadeInMusic() {
  clearInterval(fadeTimer);
  let volume = 0;
  fadeTimer = setInterval(() => {
    volume = Math.min(volume + FADE_STEP, lastVolume);
    bgAudio.volume = volume;
    if (!isMuted) volumeSlider.value = Math.round(volume * 100);
    if (volume >= lastVolume) clearInterval(fadeTimer);
  }, FADE_INTERVAL_MS);
}

function playMusic() {
  bgAudio.volume = 0;
  return bgAudio.play().then(() => {
    fadeInMusic();
    stopAutoStart();
  });
}

// Przeglądarka blokuje muzykę do pierwszej interakcji, więc startuje ją pierwszy klik.
// Przycisk play obsługuje się sam, inaczej dotknięcie włączyłoby i od razu zatrzymało muzykę.
function autoStartMusic(event) {
  if (event.target.closest('#playBtn') || !bgAudio.paused) return;
  playMusic().catch(() => {});
}

function stopAutoStart() {
  document.removeEventListener('click', autoStartMusic);
  document.removeEventListener('touchend', autoStartMusic);
}

// Po użyciu przycisku decyduje użytkownik: kolejne kliknięcia nie włączą muzyki same
function toggleMusic() {
  stopAutoStart();
  if (!bgAudio.paused) {
    clearInterval(fadeTimer);
    bgAudio.pause();
    return;
  }
  if (isMuted) toggleMute();
  playMusic().catch(e => console.error('Audio:', e));
}

function updatePlayButton() {
  const isPlaying = !bgAudio.paused;
  document.getElementById('iconPlay').style.display = isPlaying ? 'none' : 'block';
  document.getElementById('iconPause').style.display = isPlaying ? 'block' : 'none';
  document.getElementById('playBtn').setAttribute('aria-label', isPlaying ? 'Pause music' : 'Play music');
}
bgAudio.addEventListener('play', updatePlayButton);
bgAudio.addEventListener('pause', updatePlayButton);

// ===== INTRO OVERLAY + AUDIO =====
function enterSite() {
  document.body.classList.remove('locked');
  document.getElementById('introOverlay').classList.add('hidden');

  // Liczniki startują po wejściu
  setTimeout(startCounters, 500);
  // Trąbka popup
  setTimeout(animateTrumpet, 1200);

  playMusic().catch(e => console.log('Audio:', e));
}


// ===== TRĄBKA BOUNCE W BIO =====
let trumpetBioPlayed = false;
const bioObserver = new IntersectionObserver((entries) => {
  entries.forEach(e => {
    if (e.isIntersecting && !trumpetBioPlayed) {
      trumpetBioPlayed = true;
      bioObserver.disconnect();
      // Znajdź trąbkę w hero stats i zrób bounce
      const trumpet = document.querySelector('.stat-trumpet');
      if (trumpet) {
        trumpet.style.display = 'inline-block';
        trumpet.style.transition = 'transform 0.5s cubic-bezier(0.34,1.56,0.64,1)';
        setTimeout(() => { trumpet.style.transform = 'scale(0.3) rotate(-30deg)'; }, 0);
        setTimeout(() => { trumpet.style.transform = 'scale(2.2) rotate(-10deg)'; }, 500);
        setTimeout(() => { trumpet.style.transform = 'scale(0.9) rotate(8deg)'; }, 1100);
        setTimeout(() => { trumpet.style.transform = 'scale(1.1) rotate(-3deg)'; }, 1500);
        setTimeout(() => { trumpet.style.transform = 'scale(1) rotate(0deg)'; }, 1800);
      }
    }
  });
}, { threshold: 0.4 });

const bioSection = document.querySelector('#bio');
if (bioSection) bioObserver.observe(bioSection);

// ===== INIT =====

// ===== CONVERSIONS API (CAPI) =====
const CAPI_ENDPOINT = 'https://igtyglcyithqpvgimgif.supabase.co/functions/v1/meta-capi';

function generateEventId(prefix) {
  return prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);
}

function getFbp() {
  const m = document.cookie.match(/_fbp=([^;]+)/);
  return m ? m[1] : '';
}

function getFbc() {
  const c = document.cookie.match(/_fbc=([^;]+)/);
  if (c) return c[1];
  const fbclid = new URLSearchParams(window.location.search).get('fbclid');
  if (fbclid) return 'fb.1.' + Date.now() + '.' + fbclid;
  return '';
}

function sendCAPI(eventName, eventId) {
  // Bez zgody marketingowej nie wysylamy nic do Meta.
  // Stan ustawia cookies.js; brak obiektu = brak zgody.
  if (!window.mmConsent || !window.mmConsent.marketing) return;
  try {
    fetch(CAPI_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event_name:       eventName,
        event_id:         eventId,
        event_source_url: window.location.href,
        fbp:              getFbp(),
        fbc:              getFbc(),
      }),
    }).catch(function() {});
  } catch(e) {}
}
// ===== END CAPI =====

// ===== BOOKING FORM =====
async function submitBooking(e) {
  e.preventDefault();
  const btn  = document.getElementById('bookingBtnText');
  const msg  = document.getElementById('bookingMsg');
  const form = document.getElementById('bookingForm');

  const email   = document.getElementById('bookingEmail').value.trim();
  const subject = document.getElementById('bookingSubject').value.trim();
  const message = document.getElementById('bookingMessage').value.trim();

  const labels = {
    pl: { sending: 'Wysyłanie...', ok: 'Wiadomość wysłana! Odezwę się wkrótce 🎺', err: 'Błąd wysyłania. Napisz bezpośrednio na management@magneticmarkdj.com', send: 'Wyślij wiadomość' },
    en: { sending: 'Sending...', ok: 'Message sent! I\'ll get back to you soon 🎺', err: 'Send error. Write directly to management@magneticmarkdj.com', send: 'Send message' },
    de: { sending: 'Senden...', ok: 'Nachricht gesendet! Ich melde mich bald 🎺', err: 'Fehler. Schreib direkt an management@magneticmarkdj.com', send: 'Nachricht senden' },
  };
  const t = labels[currentLang] || labels.pl;

  btn.textContent = t.sending;
  msg.textContent = '';
  msg.className   = 'booking-msg';

  try {
    const res = await fetch('https://formspree.io/f/xlgybyaj', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ email, subject, message }),
    });

    if (res.ok) {
      // Pixel + CAPI Contact event
      if (typeof fbq !== 'undefined') {
        const evId = generateEventId('contact_form');
        fbq('track', 'Contact', {
          content_name: 'booking_form',
          content_category: 'booking',
        }, { eventID: evId });
        sendCAPI('Contact', evId);
      }
      msg.textContent = t.ok;
      msg.classList.add('success');
      form.reset();
      btn.textContent = t.send;
    } else {
      throw new Error('server');
    }
  } catch {
    msg.textContent = t.err;
    msg.classList.add('error');
    btn.textContent = t.send;
  }
}
// ===== END BOOKING FORM =====

document.addEventListener('DOMContentLoaded', () => {
  setLang(currentLang);
  resetCounters(); // setLang wpisuje końcową jednostkę, a licznik zaczyna od tysięcy
  rememberFirstLang();
  document.body.classList.add('locked');
  fillMissingLists().catch(e => console.error('Listy na stronie:', e));
  initGallery();
  setupGalleryClicks();
  preloadAllImages(); // ładuj zdjęcia podczas intro

  // Auto-skip intro – overlay ukryty od razu, kod overlay pozostaje niezmieniony
  enterSite();

  // Muzyka – uruchom przy pierwszej interakcji (iOS wymaga touchend, nie scroll)
  document.addEventListener('click', autoStartMusic);
  document.addEventListener('touchend', autoStartMusic);

  // Klawiatura na overlay (zachowane na wypadek ręcznego przywrócenia intro)
  document.addEventListener('keydown', e => {
    const overlay = document.getElementById('introOverlay');
    if (overlay && !overlay.classList.contains('hidden') &&
        (e.key === 'Enter' || e.key === ' ')) {
      enterSite();
    }
  });
});

// ===== APP DEEP LINK FALLBACK =====
// Próbuje otworzyć aplikację, jeśli nie ma - otwiera web
function trackCardClick(el) {
  const webUrl = el.dataset.web;
  const appUrl = el.dataset.app;
  const title  = el.dataset.title;
  // Pixel
  if (typeof fbq !== 'undefined') {
    const evId1 = generateEventId('vc_track');
    fbq('track', 'ViewContent', {
      content_name: title,
      content_category: 'Music Release',
      content_type: 'music_release'
    }, { eventID: evId1 });
    sendCAPI('ViewContent', evId1);
  }
  trackSiteEvent('ViewContent', title || 'Track Card');
  // Popup trigger
  triggerPopupOnViewContent();
  // Przekierowanie
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);
  if (isIOS || isAndroid) {
    let fallbackTimer = setTimeout(() => { window.open(webUrl, '_blank'); }, 1200);
    document.addEventListener('visibilitychange', function onHide() {
      if (document.hidden) { clearTimeout(fallbackTimer); }
      document.removeEventListener('visibilitychange', onHide);
    }, { once: true });
    window.location.href = appUrl;
  } else {
    window.open(webUrl, '_blank');
  }
}

function handleAppLink(e) {
  const el = e.currentTarget;
  const appUrl = el.getAttribute('data-app');
  const webUrl = el.getAttribute('href') || webUrl;
  if (!appUrl) return;

  e.preventDefault();

  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
  const isAndroid = /Android/.test(navigator.userAgent);

  if (isIOS || isAndroid) {
    // Mobile: próbuj app, fallback do web po 1.2s
    let fallbackTimer = setTimeout(() => {
      window.open(webUrl, '_blank');
    }, 1200);

    document.addEventListener('visibilitychange', function onHide() {
      if (document.hidden) {
        clearTimeout(fallbackTimer);
        document.removeEventListener('visibilitychange', onHide);
      }
    }, { once: true });

    window.location.href = appUrl;
  } else {
    // Desktop: otwórz web link bezpośrednio
    window.open(webUrl, '_blank');
  }

  // Dummy - zachowaj zgodność ze starym kodem
  setTimeout(() => {
    try { void(0); } catch(e) {}
  }, 100);
}

// Dodaj handler do wszystkich linków z data-app
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('a[data-app]').forEach(link => {
    link.addEventListener('click', handleAppLink);
  });
});

// Też dla dynamicznie dodanych elementów (tracki ładowane przez JS)
const appLinkObserver = new MutationObserver(() => {
  document.querySelectorAll('a[data-app]:not([data-app-init])').forEach(link => {
    link.setAttribute('data-app-init', '1');
    link.addEventListener('click', handleAppLink);
  });
});
appLinkObserver.observe(document.body, { childList: true, subtree: true });

// ===== META PIXEL EVENTS =====

// ViewContent – wszystkie linki muzyczne i social media
function setupPixelEvents() {

  // Linki muzyczne i social (ViewContent)
  const viewContentSelectors = [
    'a.platform-link',        // Spotify, YouTube, SoundCloud, Beatport, Apple Music
    'a.social-link',          // Instagram, TikTok, Facebook, YouTube, Spotify, Shazam, Beatport, Apple Music
    // '.track-card' - obsługiwane inline w renderTrack()
  ];

  viewContentSelectors.forEach(sel => {
    document.querySelectorAll(sel).forEach(el => {
      el.addEventListener('click', function() {
        if (typeof fbq !== 'undefined') {
          const evId2 = generateEventId('vc_social');
          fbq('track', 'ViewContent', {
            content_name: 'MagneticMark Music & Social',
            content_category: 'DJ Producer',
            content_type: 'music_social'
          }, { eventID: evId2 });
          sendCAPI('ViewContent', evId2);
          trackSiteEvent('ViewContent', el.getAttribute('aria-label') || el.href || 'Social Link');
        }
      });
    });
  });

  // Booking – przycisk hero
  const bookingBtn = document.querySelector('a.btn-primary');
  if (bookingBtn) {
    bookingBtn.addEventListener('click', function() {
      if (typeof fbq !== 'undefined') {
        const evId3 = generateEventId('contact_booking');
        fbq('track', 'Contact', {
          content_name: 'Booking Button',
          content_category: 'Booking'
        }, { eventID: evId3 });
        sendCAPI('Contact', evId3);
        trackSiteEvent('Contact', 'Booking Button');
      }
    });
  }

  // Słuchaj – przycisk hero
  const listenBtn = document.querySelector('a.btn-secondary');
  if (listenBtn) {
    listenBtn.addEventListener('click', function() {
      if (typeof fbq !== 'undefined') {
        const evId4 = generateEventId('vc_listen');
        fbq('track', 'ViewContent', {
          content_name: 'Listen Button',
          content_category: 'Music',
          content_type: 'music_social'
        }, { eventID: evId4 });
        sendCAPI('ViewContent', evId4);
        trackSiteEvent('ViewContent', 'Listen Button');
      }
    });
  }

  // Kontakt – link w nawigacji
  document.querySelectorAll('nav a[href="#contact"]').forEach(function(el) {
    el.addEventListener('click', function() {
      if (typeof fbq !== 'undefined') {
        const evId5 = generateEventId('contact_nav');
        fbq('track', 'Contact', {
          content_name: 'Nav Contact',
          content_category: 'Booking'
        }, { eventID: evId5 });
        sendCAPI('Contact', evId5);
        trackSiteEvent('Contact', 'Nav Contact');
      }
    });
  });

  // Contact – pobranie Press Pack
  const pressPackBtn = document.querySelector('a[href*="dropbox"]');
  if (pressPackBtn) {
    pressPackBtn.addEventListener('click', function() {
      if (typeof fbq !== 'undefined') {
        const evId6 = generateEventId('contact_presspack');
        fbq('track', 'Contact', {
          content_name: 'Press Pack Download',
          content_category: 'Booking'
        }, { eventID: evId6 });
        sendCAPI('Contact', evId6);
        trackSiteEvent('Contact', 'Press Pack Download');
      }
    });
  }

  // Lead – klik w mailto
  const mailtoBtn = document.getElementById('mailtoBtn');
  if (mailtoBtn) {
    mailtoBtn.addEventListener('click', function(e) {
      if (e.target.id === 'copyEmailBtn') return; // COPY obsługuje osobno
      if (typeof fbq !== 'undefined') {
        const evId7 = generateEventId('contact_email_click');
        fbq('track', 'Contact', {
          content_name: 'Email Click',
          content_category: 'Booking'
        }, { eventID: evId7 });
        sendCAPI('Contact', evId7);
        trackSiteEvent('Contact', 'Email Click');
      }
    });
  }
}

// ===== SITE EVENT TRACKING (Supabase) =====
function trackSiteEvent(event_type, content_name) {
  const url = (typeof SUPABASE_URL !== 'undefined') ? SUPABASE_URL : '';
  const key = (typeof SUPABASE_ANON_KEY !== 'undefined') ? SUPABASE_ANON_KEY : '';
  if (!url || !key) return;
  fetch(url + '/rest/v1/site_events', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': key,
      'Prefer': 'return=minimal'
    },
    body: JSON.stringify({ event_type, content_name })
  }).catch(() => {}); // cicho ignoruj błędy sieciowe
}

// Lead + kopiowanie – przycisk COPY
function copyEmail() {
  const email = 'management@magneticmarkdj.com';
  navigator.clipboard.writeText(email).then(() => {
    const btn = document.getElementById('copyEmailBtn');
    if (btn) {
      btn.textContent = '✓ OK';
      setTimeout(() => { btn.textContent = 'COPY'; }, 2000);
    }
    if (typeof fbq !== 'undefined') {
      const evId8 = generateEventId('contact_email_copy');
      fbq('track', 'Contact', {
        content_name: 'Email Copy',
        content_category: 'Booking'
      }, { eventID: evId8 });
      sendCAPI('Contact', evId8);
      trackSiteEvent('Contact', 'Email Copy');
    }
  });
}

// Inicjalizacja po załadowaniu strony
document.addEventListener('DOMContentLoaded', setupPixelEvents);

// ===== EMAIL POPUP =====
let popupShown = false;
let popupTimer = null;

function showEmailPopup() {
  if (popupShown || localStorage.getItem('mm_popup_closed')) return;
  const popup = document.getElementById('emailPopup');
  if (!popup) return;
  // Zastosuj aktualny język do elementów popupu
  popup.querySelectorAll('[data-pl]').forEach(el => {
    const val = el.getAttribute('data-' + currentLang) || el.getAttribute('data-en');
    if (val) el.innerHTML = val;
  });
  popup.querySelectorAll('[data-pl-placeholder]').forEach(el => {
    const val = el.getAttribute('data-' + currentLang + '-placeholder') || el.getAttribute('data-en-placeholder');
    if (val) el.placeholder = val;
  });
  popup.classList.add('open');
  popupShown = true;
  // Focus na input
  setTimeout(() => {
    const input = document.getElementById('popupEmail');
    if (input) input.focus();
  }, 100);
}

function closeEmailPopup() {
  const popup = document.getElementById('emailPopup');
  if (popup) popup.classList.remove('open');
  localStorage.setItem('mm_popup_closed', '1');
}

function submitEmailPopup() {
  const email = document.getElementById('popupEmail').value.trim();
  const msg = document.getElementById('popupMsg');

  if (!email || !email.includes('@')) {
    msg.style.color = '#ff4466';
    msg.textContent = 'Wpisz poprawny adres email.';
    return;
  }

  msg.style.color = 'rgba(170,170,204,0.6)';
  msg.textContent = 'Zapisuję...';

  // Supabase — zapisz email
  const supaUrl = (typeof SUPABASE_URL !== 'undefined') ? SUPABASE_URL : '';
  const supaKey = (typeof SUPABASE_ANON_KEY !== 'undefined') ? SUPABASE_ANON_KEY : '';

  if (!supaUrl || !supaKey) {
    msg.style.color = '#ff4466';
    msg.textContent = 'Błąd konfiguracji. Spróbuj ponownie.';
    return;
  }

  fetch(supaUrl + '/rest/v1/email_signups', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'apikey': supaKey,
      'Prefer': 'return=minimal'
    },
    body: JSON.stringify({ email: email })
  })
  .then(res => {
    if (res.status === 201 || res.status === 409) {
      // 201 = nowy zapis, 409 = email już istnieje — oba traktujemy jako sukces
      msg.style.color = '#44ff88';
      msg.textContent = '✓ Zapisano! Dzięki 🎺';
      document.getElementById('popupEmail').value = '';
      setTimeout(closeEmailPopup, 2000);
      if (typeof fbq !== 'undefined') {
        fbq('track', 'Lead', {
          content_name: 'Email Signup',
          content_category: 'Newsletter'
        });
      }
    } else {
      throw new Error('HTTP ' + res.status);
    }
  })
  .catch(() => {
    msg.style.color = '#ff4466';
    msg.textContent = 'Coś poszło nie tak. Spróbuj ponownie.';
  });
}

// Trigger 1: po 20 sekundach
function initEmailPopup() {
  if (localStorage.getItem('mm_popup_closed')) return;
  popupTimer = setTimeout(showEmailPopup, 20000);
}

// Trigger 2: po ViewContent (klik w wydanie) - min. 3s na stronie
let timeOnPage = 0;
setInterval(() => { timeOnPage++; }, 1000);

function triggerPopupOnViewContent() {
  if (timeOnPage >= 3 && !popupShown && !localStorage.getItem('mm_popup_closed')) {
    clearTimeout(popupTimer);
    setTimeout(showEmailPopup, 1500);
  }
}

// Init - używamy load zamiast DOMContentLoaded żeby mieć pewność że DOM jest gotowy
window.addEventListener('load', initEmailPopup);

// Debug helper - wpisz w konsoli: resetPopup() żeby wyczyścić localStorage i przetestować
window.resetPopup = function() {
  localStorage.removeItem('mm_popup_closed');
  popupShown = false;
  console.log('Popup reset - pojawi się za 20s lub po kliknięciu w wydanie');
};


// ===== ENTER BUTTON PARTICLES =====
(function() {
  const canvas = document.getElementById('enterParticles');
  if (!canvas) return;

  const ctx = canvas.getContext('2d');
  let W, H, particles = [], raf;

  const COLORS = [
    'rgba(102,0,255,',    // fiolet (--accent)
    'rgba(123,47,255,',   // fiolet jasny
    'rgba(0,100,255,',    // niebieski (--accent2)
    'rgba(80,60,255,',    // fiolet-niebieski
    'rgba(160,80,255,'    // środek gradientu
  ];

  function resize() {
    const btn = document.getElementById('enterBtn');
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    W = canvas.width  = r.width  + 120;
    H = canvas.height = r.height + 120;
  }

  function spawn() {
    const cx = W / 2;
    const cy = H / 2;
    // losowo wzdłuż krawędzi przycisku (±30px wokół centrum)
    const edge = Math.floor(Math.random() * 4);
    let x, y;
    const bw = W - 120, bh = H - 120;
    if (edge === 0) { x = 60 + Math.random() * bw; y = 60; }
    else if (edge === 1) { x = 60 + Math.random() * bw; y = 60 + bh; }
    else if (edge === 2) { x = 60; y = 60 + Math.random() * bh; }
    else { x = 60 + bw; y = 60 + Math.random() * bh; }

    const angle = Math.atan2(y - cy, x - cx) + (Math.random() - 0.5) * 1.2;
    const speed = 0.4 + Math.random() * 1.2;
    particles.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 1,
      decay: 0.012 + Math.random() * 0.018,
      size: 1.2 + Math.random() * 2.2,
      color: COLORS[Math.floor(Math.random() * COLORS.length)]
    });
  }

  let frameCount = 0;
  function loop() {
    // Zatrzymaj jeśli overlay już niewidoczny
    const overlay = document.getElementById('introOverlay');
    if (overlay && overlay.style.display === 'none') {
      ctx.clearRect(0, 0, W, H);
      cancelAnimationFrame(raf);
      return;
    }

    raf = requestAnimationFrame(loop);
    ctx.clearRect(0, 0, W, H);
    frameCount++;

    // Spawnuj 1-2 cząsteczki co klatkę
    if (frameCount % 2 === 0) spawn();
    if (frameCount % 5 === 0) spawn();

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.015; // delikatna grawitacja
      p.life -= p.decay;

      if (p.life <= 0) { particles.splice(i, 1); continue; }

      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fillStyle = p.color + p.life.toFixed(2) + ')';
      ctx.fill();
    }
  }

  function init() {
    const overlay = document.getElementById('introOverlay');
    if (!overlay) return;
    // Startuj tylko gdy overlay widoczny
    const observer = new MutationObserver(() => {
      if (overlay.style.display === 'none') {
        cancelAnimationFrame(raf);
        ctx.clearRect(0, 0, W, H);
      }
    });
    observer.observe(overlay, { attributes: true, attributeFilter: ['style'] });

    resize();
    window.addEventListener('resize', resize);
    loop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
