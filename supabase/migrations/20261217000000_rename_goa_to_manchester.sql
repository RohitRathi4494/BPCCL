-- ============================================================================
-- Rebrand franchise GMR: "Goa Miglani Realtors" -> "Manchester Miglani Realtors".
-- ----------------------------------------------------------------------------
-- The team keeps its short code (GMR) and franchise row; only the display name
-- and crest change. 20261206000000 already seeded this row on the live DB, so
-- that migration's edit only affects fresh setups -- this migration updates the
-- existing row in place, matched by its stable short_code.
-- ============================================================================

update public.franchises
  set name = 'Manchester Miglani Realtors',
      logo_url = '/franchises/manchester-miglani-realtors.webp'
  where short_code = 'GMR';
