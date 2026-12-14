-- Admin "request a clear photo" nudge.
--
-- When a player's registration photo isn't clear, the admin opens a WhatsApp
-- click-to-chat from the review page with a pre-filled message. The wording is
-- league-owner-editable and lives here (single-row league_settings table), so it
-- can be changed without a deploy. {{name}} is substituted with the player's
-- first name when the chat is opened.

alter table public.league_settings
  add column if not exists photo_request_message text;

-- Seed a sensible default only where it's not already set (real predicate, so the
-- supautils safe-update guard is satisfied without a bare `where true`).
update public.league_settings
  set photo_request_message =
    'Hi {{name}}, this is the Ballpark Corporate Cricket League team. The photo on your registration isn''t clear enough for your player profile. Please reply to this message with a clear, front-facing, passport-style photo at your earliest. Thank you!'
  where photo_request_message is null;
