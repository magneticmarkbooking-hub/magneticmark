/* Film w tle na stronie głównej. Zdjęcie ładuje się pierwsze, film dopiero po całej stronie.
   Plik jest pobierany w całości (blob), bo hosting nie obsługuje zakresów, a bez nich Safari na iPhone nie odtworzy filmu. */
(() => {
  const SMALL_SCREEN = '(max-width: 768px), (max-height: 480px)';
  const TALL_SCREEN = '(max-width: 768px) and (orientation: portrait)';
  const SOURCES = {
    tall: { av1: '/video/hero-pion-av1.mp4', h264: '/video/hero-pion.mp4', width: 720, height: 1280 },
    large: { av1: '/video/hero-1080-av1.mp4', h264: '/video/hero-900.mp4', width: 1920, height: 1080 },
    small: { av1: '/video/hero-720-av1.mp4', h264: '/video/hero-720.mp4', width: 1280, height: 720 },
  };
  const AV1_TYPE = 'video/mp4; codecs="av01.0.08M.10"';

  const video = document.querySelector('.hero-video');
  const hero = document.getElementById('hero');
  if (!video || !hero) return;

  const connection = navigator.connection || {};
  const isSlow = connection.saveData || /(^|-)(2g|3g)$/.test(connection.effectiveType || '');
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches || isSlow) return;

  async function canPlayAv1({ width, height }) {
    if (!video.canPlayType(AV1_TYPE)) return false;
    if (!navigator.mediaCapabilities) return true;
    try {
      const info = await navigator.mediaCapabilities.decodingInfo({
        type: 'file',
        video: { contentType: AV1_TYPE, width, height, bitrate: 1500000, framerate: 24 },
      });
      return info.supported && info.smooth;
    } catch (error) {
      return false;
    }
  }

  function playOnlyWhenVisible() {
    let isVisible = true;
    const update = () => {
      if (isVisible && !document.hidden) video.play().catch(() => { /* oszczędzanie baterii: zostaje zdjęcie */ });
      else video.pause();
    };
    new IntersectionObserver(([entry]) => { isVisible = entry.isIntersecting; update(); }).observe(hero);
    document.addEventListener('visibilitychange', update);
  }

  async function start() {
    const isTall = window.matchMedia(TALL_SCREEN).matches;
    const isSmall = window.matchMedia(SMALL_SCREEN).matches;
    const source = isTall ? SOURCES.tall : isSmall ? SOURCES.small : SOURCES.large;
    try {
      const url = (await canPlayAv1(source)) ? source.av1 : source.h264;
      const response = await fetch(url);
      if (!response.ok) return;
      video.src = URL.createObjectURL(await response.blob());
      video.addEventListener('playing', () => {
        video.classList.add('is-playing');
        video.parentElement.classList.toggle('has-tall-video', isTall);
      }, { once: true });
      playOnlyWhenVisible();
    } catch (error) {
      console.warn('Film w tle niedostępny, zostaje zdjęcie', error);
    }
  }

  const whenIdle = window.requestIdleCallback || (callback => setTimeout(callback, 300));
  if (document.readyState === 'complete') whenIdle(start);
  else window.addEventListener('load', () => whenIdle(start), { once: true });
})();
