-- ===========================================================
-- MAGNETICMARK - panele statystyk za haslem (2026-12-02)
-- ===========================================================
-- Panele /allstats/ i /<wydanie>/stats/ czytaja baze przez worker
-- magneticmark-page (/api/sb), ktory sprawdza haslo i dodaje klucz
-- serwisowy. Klucz anon (publiczny, jest w SUPABASE_DANE.js) traci
-- prawo odczytu maili, zdarzen strony i recznych statystyk oraz prawo
-- zapisu recznych statystyk. Strony wydan dalej tylko dopisuja wiersze
-- (INSERT, Prefer: return=minimal), tego nie ruszamy.
--
-- Uruchomic dopiero PO wdrozeniu workera i ustawieniu sekretow
-- STATS_PASSWORD i SUPABASE_SERVICE_KEY, inaczej panele nie pokaza danych.
--
-- release_events: odczyt anon zostaje na razie, bo czytaja go wtyczka
-- MagneticMark-S4A i skrypt rank_adsets.py. Tabela nie ma IP ani maili.

drop policy if exists "Każdy może czytać zapisane maile" on public.email_signups;
drop policy if exists "anon select" on public.site_events;
drop policy if exists "Każdy może czytać ręczne statystyki" on public.release_manual_stats;
drop policy if exists "Każdy może wpisywać/aktualizować ręczne statystyki" on public.release_manual_stats;
drop policy if exists "Każdy może aktualizować ręczne statystyki" on public.release_manual_stats;
