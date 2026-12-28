-- Public franchise pages (/franchises/<slug>). The admin writes a short team
-- description and, per owner, an optional page photo + one-line bio. Owner NAMES
-- still come from Auction Setup (owner locks + non-playing owners).
alter table public.franchises
  add column if not exists description text
    check (description is null or char_length(description) <= 1000);

create table if not exists public.owner_profiles (
  id                    uuid primary key default gen_random_uuid(),
  -- Exactly one of these: a playing owner (player) or a non-playing owner.
  player_id             uuid unique references public.players(id) on delete cascade,
  non_playing_owner_id  uuid unique references public.non_playing_owners(id) on delete cascade,
  -- Null = fall back to the player's registration photo.
  photo_url             text,
  bio                   text check (bio is null or char_length(bio) <= 300),
  created_at            timestamptz not null default now(),
  constraint owner_profiles_one_owner check (num_nonnulls(player_id, non_playing_owner_id) = 1)
);

alter table public.owner_profiles enable row level security;

create policy "owner_profiles public read"
  on public.owner_profiles for select to anon, authenticated using (true);
create policy "owner_profiles admin write"
  on public.owner_profiles for all to authenticated
  using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');

grant select on public.owner_profiles to anon;
grant select, insert, update, delete on public.owner_profiles to authenticated;
