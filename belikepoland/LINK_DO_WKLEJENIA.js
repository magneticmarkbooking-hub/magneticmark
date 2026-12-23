/* ===========================================================
   TUTAJ WKLEJ LINK, JAK BĘDZIESZ GO MIAŁ
   ===========================================================
   Podmień TYLKO fragment WKLEJ_TU_ID_UTWORU na ID utworu ze Spotify
   (link do samego UTWORU, nie do albumu). Bez kontekstu artysty: Spotify
   wyłączył odtwarzanie utworu w kontekście profilu (2026-12-05, Marek).
   W dniu premiery od 5:30 worker sam podstawia tu ID znalezione przez
   funkcję s4a-sync (release-link), więc ręcznie zwykle nie trzeba.

   Skąd wziąć ID: w Spotify prawy klik na utwór -> Udostępnij ->
   Kopiuj link do utworu. Dostaniesz coś takiego:

     https://open.spotify.com/track/11Dse1nbPerwED98N9W3D3?si=abc123

   ID to ciąg między "/track/" a "?" - czyli tutaj:
   11Dse1nbPerwED98N9W3D3
   (fragment ?si=... pomijasz, jest niepotrzebny)
   =========================================================== */
const RELEASE_LINK = "https://open.spotify.com/track/WKLEJ_TU_ID_UTWORU";

/* ===========================================================
   LINK NA TELEFON (opcjonalny)
   ===========================================================
   Spotify na telefonie przy linku z kontekstem artysty puszcza pierwszy
   utwór z profilu zamiast tego singla (od jesieni 2026, na PC działa).
   Zostaw puste "", a telefon dostanie sam utwór (gra dobry singiel).

   Lepiej: link do utworu w kontekście Twojej playlisty, na której jest ten
   singiel. Wtedy po singlu lecą Twoje kolejne kawałki. Format:

     https://open.spotify.com/track/ID_UTWORU?context=spotify%3Aplaylist%3AID_PLAYLISTY
   =========================================================== */
const RELEASE_LINK_MOBILE = "";
