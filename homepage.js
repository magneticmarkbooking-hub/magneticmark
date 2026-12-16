// Strona glowna w trzech jezykach z jednego index.html: / (PL), /en/ i /de/, oraz /llms.txt.
// Worker podstawia teksty z atrybutow data-pl/en/de, wydania z tracks.json, eventy z events.json
// i press.json, zeby boty bez JavaScriptu widzialy pelna tresc. Nowe wydanie albo event wystarczy
// dopisac do pliku JSON, reszta (HTML, dane strukturalne, llms.txt) aktualizuje sie sama.

import { isUpcoming, renderEvents, renderPress, renderTracks } from "./site-render.js";

const SITE = "https://magneticmarkdj.com";
const ARTIST_ID = `${SITE}/#artist`;
const HOME_LANGS = { "/": "pl", "/en/": "en", "/de/": "de" };
const HOME_REDIRECTS = { "/en": "/en/", "/de": "/de/" };
const LLMS_PATH = "/llms.txt";
const LLMS_RELEASES = "{{RELEASES}}";
// atrybuty tlumaczone przez data-<jezyk>-<nazwa>
const TRANSLATED_ATTRS = ["placeholder", "content", "alt"];
// naglowek listy eventow, gdy wszystkie juz minely
const PAST_EVENTS_HEADING = { pl: "Ostatnie eventy", en: "Recent events", de: "Letzte Events" };
const REVALIDATE = "public, max-age=0, must-revalidate";

async function loadAsset(env, url, path) {
  const res = await env.ASSETS.fetch(new Request(new URL(path, url)));
  if (!res.ok) throw new Error(`Asset ${path}: HTTP ${res.status}`);
  return res;
}

async function loadJson(env, url, path) {
  return (await loadAsset(env, url, path)).json();
}

// "<" jako <, zeby tekst z JSON nie zamknal znacznika <script>
function jsonForScript(data) {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function albumSchema(track) {
  return {
    "@type": "MusicAlbum",
    albumReleaseType: "https://schema.org/SingleRelease",
    name: track.title,
    datePublished: track.date,
    image: track.cover,
    url: track.spotify,
    byArtist: { "@id": ARTIST_ID },
  };
}

function eventSchema(event) {
  const place = { "@type": "Place", name: event.location, address: event.location };
  const offers = event.tickets ? { offers: { "@type": "Offer", url: event.tickets } } : {};
  return {
    "@context": "https://schema.org",
    "@type": "MusicEvent",
    name: `MagneticMark @ ${event.name}`,
    startDate: event.date,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: place,
    performer: { "@type": "MusicGroup", "@id": ARTIST_ID, name: "MagneticMark" },
    image: `${SITE}/images/og.jpg`,
    ...offers,
  };
}

// Dane artysty w index.html dostaja opis w jezyku strony i liste wydan.
function artistSchemaHandler(lang, tracks) {
  let description = null;
  let source = "";
  return {
    element(el) {
      description = el.getAttribute(`data-${lang}-description`);
    },
    text(chunk) {
      source += chunk.text;
      if (!chunk.lastInTextNode) {
        chunk.remove();
        return;
      }
      const artist = JSON.parse(source);
      const full = { ...artist, ...(description ? { description } : {}), album: tracks.map(albumSchema) };
      chunk.replace(jsonForScript(full), { html: true });
    },
  };
}

function pageRewriter(lang, { tracks, events, press }) {
  const pageUrl = `${SITE}${Object.keys(HOME_LANGS).find((path) => HOME_LANGS[path] === lang)}`;
  const upcoming = events.filter((event) => isUpcoming(event));
  const fill = (html) => ({ element(el) { el.setInnerContent(html, { html: true }); } });

  const rewriter = new HTMLRewriter()
    .on("html", { element(el) { el.setAttribute("lang", lang); } })
    .on('link[rel="canonical"]', { element(el) { el.setAttribute("href", pageUrl); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute("content", pageUrl); } })
    // przed [data-pl], bo tamten wpisuje tekst z tych atrybutow
    .on("#events-heading", {
      element(el) {
        if (upcoming.length || !events.length) return;
        for (const [code, text] of Object.entries(PAST_EVENTS_HEADING)) el.setAttribute(`data-${code}`, text);
      },
    })
    .on("[data-pl]", {
      element(el) {
        const text = el.getAttribute(`data-${lang}`) ?? el.getAttribute("data-en");
        if (text) el.setInnerContent(text, { html: true });
      },
    })
    .on("script#ld-artist", artistSchemaHandler(lang, tracks))
    .on("#tracksGrid", fill(renderTracks(tracks)))
    .on("#pressGrid", fill(renderPress(press, lang)));

  for (const name of TRANSLATED_ATTRS) {
    rewriter.on(`[data-pl-${name}]`, {
      element(el) {
        const text = el.getAttribute(`data-${lang}-${name}`);
        if (text) el.setAttribute(name, text);
      },
    });
  }
  if (events.length) {
    rewriter
      .on("#eventsList", fill(renderEvents(events, lang)))
      .on("#eventsEmpty", { element(el) { el.remove(); } });
  }
  if (upcoming.length) {
    const scripts = upcoming
      .map((event) => `<script type="application/ld+json">${jsonForScript(eventSchema(event))}</script>`)
      .join("\n");
    rewriter.on("head", { element(el) { el.append(scripts, { html: true }); } });
  }
  return rewriter;
}

async function renderHome(env, url, lang) {
  const page = await loadAsset(env, url, "/");
  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": REVALIDATE };
  try {
    const [tracks, events, press] = await Promise.all(
      ["/tracks.json", "/events.json", "/press.json"].map((path) => loadJson(env, url, path)),
    );
    // caly tekst naraz: blad przepisywania trafia do catch, a nie urywa strony w polowie
    const html = await pageRewriter(lang, { tracks, events, press }).transform(page.clone()).text();
    return new Response(html, { headers });
  } catch (error) {
    // zapas: surowy index.html, listy dorysuje script.js
    console.error("homepage render failed", lang, error);
    return new Response(page.body, { headers });
  }
}

async function renderLlms(env, url) {
  const [template, tracks] = await Promise.all([
    loadAsset(env, url, LLMS_PATH).then((res) => res.text()),
    loadJson(env, url, "/tracks.json"),
  ]);
  const releases = tracks.map((track) => `- [${track.title}](${track.spotify}): single, released ${track.date}`);
  return new Response(template.replace(LLMS_RELEASES, () => releases.join("\n")), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": REVALIDATE },
  });
}

// Zwraca odpowiedz dla strony glownej i llms.txt albo null, gdy adres nalezy do reszty workera.
export async function serveHomepage(request, env, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  const path = url.pathname;
  if (Object.hasOwn(HOME_REDIRECTS, path)) {
    return Response.redirect(new URL(HOME_REDIRECTS[path] + url.search, url).toString(), 301);
  }

  let response = null;
  if (Object.hasOwn(HOME_LANGS, path)) response = await renderHome(env, url, HOME_LANGS[path]);
  if (path === LLMS_PATH) response = await renderLlms(env, url);
  if (!response) return null;
  return request.method === "HEAD" ? new Response(null, response) : response;
}
