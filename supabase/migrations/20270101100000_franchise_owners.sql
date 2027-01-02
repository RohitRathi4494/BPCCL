-- ---------------------------------------------------------------------------
-- Owners shown on the public franchise pages, written by the admin in
-- Admin -> Franchises. Independent of the auction: squad owner locks and
-- non_playing_owners are untouched. A team with no rows here still shows the
-- owners from Auction Setup. Replaces owner_profiles (never used; left in place).
-- ---------------------------------------------------------------------------
create table if not exists public.franchise_owners (
  id            uuid primary key default gen_random_uuid(),
  franchise_id  uuid not null references public.franchises(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 100),
  designation   text check (designation is null or char_length(designation) <= 100),
  description   text check (description is null or char_length(description) <= 1000),
  photo_url     text,
  -- Lower shows first; ties fall back to created_at.
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now()
);

create index if not exists franchise_owners_franchise_idx
  on public.franchise_owners (franchise_id, sort_order, created_at);

alter table public.franchise_owners enable row level security;

create policy "franchise_owners public read"
  on public.franchise_owners for select to anon, authenticated using (true);
create policy "franchise_owners admin write"
  on public.franchise_owners for all to authenticated
  using (public.current_app_role() = 'admin')
  with check (public.current_app_role() = 'admin');

grant select on public.franchise_owners to anon;
grant select, insert, update, delete on public.franchise_owners to authenticated;
