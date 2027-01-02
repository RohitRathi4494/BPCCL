-- ---------------------------------------------------------------------------
-- "Open by link only" registration. While true, /register accepts entries even
-- though public registration has closed, and the rest of the site still shows
-- registration as closed (lib/key-dates.ts). Set to false to shut the form.
-- ---------------------------------------------------------------------------
alter table public.league_settings
  add column if not exists registration_unlisted boolean not null default false;

update public.league_settings
  set registration_unlisted = true
  where true;  -- singleton row; `where true` satisfies the safe-update guard
