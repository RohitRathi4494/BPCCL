-- ---------------------------------------------------------------------------
-- Reopen player registration until 29 Dec 2026, 3:00 PM IST (it had closed at
-- 10 PM on 27 Dec). It closes itself again then (lib/key-dates.ts).
-- ---------------------------------------------------------------------------
update public.league_settings
  set registration_closes_at = '2026-12-29 15:00:00+05:30'
  where true;  -- singleton row; `where true` satisfies the safe-update guard
