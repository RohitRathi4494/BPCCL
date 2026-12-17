-- ============================================================================
-- Seed the 13 real Ballpark franchises (Season 1).
-- ----------------------------------------------------------------------------
-- Replaces the 8 placeholder teams ("Team 1"…"Team 8", T1…T8) created by the
-- baseline migration with the confirmed Season-1 line-up: real names, short
-- codes and crest paths (crests live in public/franchises/*.webp), and bumps
-- league_settings.franchise_count to 13.
--
-- Safe to run pre-auction: no squad_members, wishlists or auction results
-- reference the placeholder rows yet, so the delete has no dependents. Each new
-- franchise starts on the configured default purse, exactly like the baseline.
-- The public Franchises page + home marquee order teams alphabetically by name.
-- ============================================================================

-- 1. Set the real franchise count (single-row settings table).
update public.league_settings
  set franchise_count = 13
  where true;

-- 2. Remove the placeholder franchises.
delete from public.franchises where true;

-- 3. Seed the 13 real franchises on the configured default purse.
insert into public.franchises (name, short_code, logo_url, purse_total, purse_remaining)
select v.name, v.short_code, v.logo_url, s.default_purse, s.default_purse
from public.league_settings s
cross join (values
  ('Bangalore Blasters',   'BB',  '/franchises/bangalore-blasters.webp'),
  ('Cali Kings',           'CK',  '/franchises/cali-kings.webp'),
  ('Delhi Falcons',        'DF',  '/franchises/delhi-falcons.webp'),
  ('Dubai Renewtronics',   'DR',  '/franchises/dubai-renewtronics.webp'),
  ('Manchester Miglani Realtors', 'GMR', '/franchises/manchester-miglani-realtors.webp'),
  ('Gurgaon Dark Knights', 'GDK', '/franchises/gurgaon-dark-knights.webp'),
  ('Monaco Aces',          'MA',  '/franchises/monaco-aces.webp'),
  ('Mumbai Spartans',      'MS',  '/franchises/mumbai-spartans.webp'),
  ('Nagpur Ninjas',        'NN',  '/franchises/nagpur-ninjas.webp'),
  ('Pune Punters',         'PP',  '/franchises/pune-punters.webp'),
  ('Rajasthan Panthers',   'RP',  '/franchises/rajasthan-panthers.webp'),
  ('Rome Gladiators',      'RG',  '/franchises/rome-gladiators.webp'),
  ('Texas Hold''em',       'TH',  '/franchises/texas-holdem.webp')
) as v(name, short_code, logo_url);
