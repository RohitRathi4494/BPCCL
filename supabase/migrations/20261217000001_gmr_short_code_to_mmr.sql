-- ============================================================================
-- Change the Manchester Miglani Realtors short code: GMR -> MMR.
-- ----------------------------------------------------------------------------
-- Follows 20261217000000 (the Goa -> Manchester rebrand). The team now uses a
-- short code matching its new name. Safe pre-auction: no squad_members, auction
-- results or wishlists reference this franchise yet, so nothing denormalises the
-- old code. Matched by the stable franchise name set in the prior migration.
-- ============================================================================

update public.franchises
  set short_code = 'MMR'
  where name = 'Manchester Miglani Realtors';
