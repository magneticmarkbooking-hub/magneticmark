/* ===========================================================
   DANE DLA PANELI STATYSTYK (/allstats/ i /<wydanie>/stats/)
   ===========================================================
   Panele nie lacza sie juz z Supabase bezposrednio kluczem anon.
   Czytaja przez worker (/api/sb), ktory sprawdza haslo do paneli
   i sam dodaje klucz serwisowy. Klucz anon ma tylko prawo zapisu
   zdarzen ze stron wydan (SUPABASE_DANE.js zostaje dla landingow).

   Skrypty paneli dalej uzywaja SUPABASE_URL i SUPABASE_ANON_KEY,
   wiec wystarczy, ze strona panelu laduje ten plik zamiast
   SUPABASE_DANE.js. Wartosc klucza ponizej nic nie otwiera,
   worker ja ignoruje.
   =========================================================== */
const SUPABASE_URL = location.origin + "/api/sb";
const SUPABASE_ANON_KEY = "via-worker";
