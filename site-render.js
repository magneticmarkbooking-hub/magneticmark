// Wspolny szablon list na stronie glownej: wydania, eventy, press.
// Uzywa go worker (homepage.js), zeby tresc byla w HTML od razu (boty AI i wyszukiwarki),
// oraz script.js jako zapas, gdy strona przyszla bez wypelnionych list.

const SPOTIFY_ARTIST_ID = '7qnCu8Un2e3gvg1ELX3HNg';
const MAX_TRACKS = 10;

const MONTHS = {
  pl: ['STY', 'LUT', 'MAR', 'KWI', 'MAJ', 'CZE', 'LIP', 'SIE', 'WRZ', 'PAŹ', 'LIS', 'GRU'],
  en: ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'],
  de: ['JAN', 'FEB', 'MÄR', 'APR', 'MAI', 'JUN', 'JUL', 'AUG', 'SEP', 'OKT', 'NOV', 'DEZ'],
};
const DATE_LOCALES = { pl: 'pl-PL', en: 'en-US', de: 'de-DE' };

const ICONS = {
  spotify: '<svg viewBox="0 0 24 24" fill="white"><path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z"/></svg>',
  youtube: '<svg viewBox="0 0 24 24" fill="white"><path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>',
  beatport: '<svg viewBox="550 415 220 200" fill="white"><path d="M715.4,539.8c0,28.1-22.5,50.8-51.1,50.8c-28.5,0-50.8-22.2-50.8-50.8c0-13.5,5.1-25.4,13.3-34.4l-34.5,34.4l-18.1-18l38.9-38.4c5.3-5.3,8-12.1,8-19.6v-48.1h25.5v48.1c0,14.8-5.3,27.3-15.5,37.5l-1.1,1.1c9-8.2,21.3-13.2,34.4-13.2C693.3,489.3,715.4,512.1,715.4,539.8z M692.3,539.8c0-15.1-12.6-27.3-28-27.3c-15.4,0-27.7,12.8-27.7,27.3c0,14.5,12.3,27.6,27.7,27.6C679.8,567.4,692.3,554.4,692.3,539.8z"/></svg>',
};

export function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

// Atrybuty data-pl/en/de dla przelacznika jezyka ze script.js
function langAttrs(texts) {
  return `data-pl="${esc(texts.pl)}" data-en="${esc(texts.en)}" data-de="${esc(texts.de)}"`;
}

function translated(tag, className, texts, lang) {
  return `<${tag} class="${className}" ${langAttrs(texts)}>${esc(texts[lang])}</${tag}>`;
}

// Data "RRRR-MM-DD" bez przesuniecia o strefe czasowa
function utcDate(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`);
}

// Wpis bez poprawnej daty nie moze wywrocic calej strony
function hasDate(entry) {
  return /^\d{4}-\d{2}-\d{2}$/.test(entry.date || '');
}

export function isUpcoming(event, now = new Date()) {
  return event.date >= now.toISOString().slice(0, 10);
}

function spotifyAlbumId(url) {
  return url ? url.split('/').pop().split('?')[0] : '';
}

function platformLink(href, app, label, icon) {
  const appAttr = app ? ` data-app="${esc(app)}"` : '';
  return `<a href="${esc(href)}"${appAttr} target="_blank" rel="noopener" aria-label="${label}" onclick="event.stopPropagation()">${icon}</a>`;
}

function trackPlatforms(track) {
  const links = [];
  if (track.spotify) {
    links.push(platformLink(track.spotify, `spotify:album:${spotifyAlbumId(track.spotify)}`, 'Spotify', ICONS.spotify));
  }
  if (track.youtube) {
    const app = `vnd.youtube://${track.youtube.replace('https://', '').replace('youtu.be/', 'youtube.com/watch?v=')}`;
    links.push(platformLink(track.youtube, app, 'YouTube', ICONS.youtube));
  }
  if (track.beatport) links.push(platformLink(track.beatport, '', 'Beatport', ICONS.beatport));
  return links.join('');
}

function renderTrack(track) {
  const title = esc(track.title);
  const albumId = spotifyAlbumId(track.spotify);
  const web = track.spotify || `https://open.spotify.com/artist/${SPOTIFY_ARTIST_ID}`;
  const app = albumId ? `spotify:album:${albumId}` : `spotify:artist:${SPOTIFY_ARTIST_ID}`;
  const date = utcDate(track.date);
  const time = hasDate(track)
    ? `<time datetime="${track.date}">${MONTHS.en[date.getUTCMonth()]} ${date.getUTCFullYear()}</time>`
    : '';
  return `<div class="track-card" onclick="trackCardClick(this)" data-web="${esc(web)}" data-app="${esc(app)}" data-title="${title}" style="cursor:pointer" role="button" tabindex="0" aria-label="${title} on Spotify">
        <img src="${esc(track.cover)}" alt="${title}" loading="lazy" decoding="async">
        <div class="track-info-overlay"><div class="track-title">${title}</div><div class="track-date">${time}</div></div>
        <div class="track-overlay"><div class="track-platforms">${trackPlatforms(track)}</div></div>
      </div>`;
}

export function renderTracks(tracks) {
  return tracks.slice(0, MAX_TRACKS).map(renderTrack).join('\n');
}

function eventLink(event, upcoming, lang) {
  const hasTickets = upcoming && Boolean(event.tickets);
  const href = hasTickets ? event.tickets : event.link;
  if (!href) return '';
  const texts = hasTickets
    ? { pl: 'BILETY', en: 'TICKETS', de: 'TICKETS' }
    : { pl: 'Dołącz', en: 'Join', de: 'Beitreten' };
  return `<a href="${esc(href)}" target="_blank" rel="noopener" class="${hasTickets ? 'event-tickets' : 'event-link'}" ${langAttrs(texts)}>${esc(texts[lang])}</a>`;
}

function renderEvent(event, lang, now) {
  const upcoming = isUpcoming(event, now);
  const date = utcDate(event.date);
  const month = date.getUTCMonth();
  const monthTexts = { pl: MONTHS.pl[month], en: MONTHS.en[month], de: MONTHS.de[month] };
  const stage = event.stage ? `<div class="event-stage">${esc(event.stage)}</div>` : '';
  return `<div class="event-item${upcoming ? '' : ' event-past'}">
        <div class="event-date">
          <div class="event-day">${String(date.getUTCDate()).padStart(2, '0')}</div>
          ${translated('div', 'event-month', monthTexts, lang)}
          <div class="event-year">${date.getUTCFullYear()}</div>
        </div>
        <div class="event-info"><h3>${esc(event.name)}</h3><div class="event-location">${esc(event.location)}</div>${stage}</div>
        ${eventLink(event, upcoming, lang)}
      </div>`;
}

export function renderEvents(events, lang, now = new Date()) {
  return events
    .filter(hasDate)
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((event) => renderEvent(event, lang, now))
    .join('\n');
}

function renderArticle(article, lang) {
  const formatDate = (code) => utcDate(article.date).toLocaleDateString(
    DATE_LOCALES[code],
    { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' },
  );
  const dates = { pl: formatDate('pl'), en: formatDate('en'), de: formatDate('de') };
  const excerpts = {
    pl: article.excerpt_pl,
    en: article.excerpt_en,
    de: article.excerpt_de || article.excerpt_en,
  };
  const linkTexts = { pl: 'Czytaj artykuł', en: 'Read article', de: 'Artikel lesen' };
  return `<article class="press-card">
        <div class="press-tag">${esc(article.tag)}</div>
        <div class="press-content">
          ${translated('p', 'press-date', dates, lang)}
          <h3 class="press-title">${esc(article.title)}</h3>
          ${translated('p', 'press-excerpt', excerpts, lang)}
        </div>
        <a href="${esc(article.url)}" target="_blank" rel="noopener" class="press-link" ${langAttrs(linkTexts)}>${linkTexts[lang]}</a>
      </article>`;
}

export function renderPress(articles, lang) {
  return articles.map((article) => renderArticle(article, lang)).join('\n');
}
