-- ---------------------------------------------------------------------------
-- Season 1 key dates.
--   * Registration closes 27 Dec 2026, 10:00 PM IST. The app treats registration
--     as closed once this passes (lib/key-dates.ts), as well as whenever
--     registration_open is switched off.
--   * Player auction: 9 Jan 2027. The start time isn't announced yet; midnight
--     IST means "date only", so the site shows no time. Set the real timestamp
--     here once it's known and the time appears everywhere.
-- ---------------------------------------------------------------------------
update public.league_settings
  set registration_closes_at = '2026-12-27 22:00:00+05:30',
      auction_day_at         = '2027-01-09 00:00:00+05:30'
  where true;  -- singleton row; `where true` satisfies the safe-update guard
