-- =============================================================================
-- Season 1 auction rules
--
--   1. Purse 250,000; ONE top-up (a paid ₹50k top-up) worth +100,000 points.
--   2. Per-category bid cap. Open bidding stops at the cap; franchises then
--      submit one sealed ("closed") bid each from their portal, between the cap
--      and the category's closed-bid maximum:
--        Marquee, Category A: cap 75,000, closed bids 75,000 - 100,000
--        Category B:          cap 50,000, closed bids 50,000 -  75,000
--   3. Non-playing owners: names only. No purse deduction, no squad slot.
--   4. No Legend slot and no RTM in this league. (Their columns stay, unused, so
--      nothing already deployed breaks. The marketing `legends` table is separate.)
--
-- Closed-bid secrecy: amounts live in `sealed_bids`. Until the round is
-- revealed RLS shows a bid only to the franchise that placed it, NOT to the
-- admin. `sealed_bid_rounds` is public but carries only the count.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Purse + single top-up. Existing locks and applied top-ups are preserved:
--    every team is shifted by the difference between the new and old default.
-- ---------------------------------------------------------------------------
update public.franchises f
  set purse_total     = f.purse_total     + (250000 - s.default_purse),
      purse_remaining = f.purse_remaining + (250000 - s.default_purse)
  from (select default_purse from public.league_settings
        order by created_at asc limit 1) s
  where true;

update public.league_settings
  set default_purse = 250000,
      purse_per_franchise = 250000,
      topup_1 = 100000,
      topup_2 = 0,          -- 0 = this top-up doesn't exist
      rtm_per_franchise = 0
  where true;

alter table public.league_settings alter column default_purse set default 250000;

create or replace function public.apply_topup(p_franchise uuid, p_which int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_amount int;
  v_used boolean;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;
  if p_which not in (1, 2) then
    return jsonb_build_object('ok', false, 'error', 'Invalid top-up');
  end if;

  select case when p_which = 1 then topup_1 else topup_2 end into v_amount
  from public.league_settings order by created_at asc limit 1;
  if coalesce(v_amount, 0) <= 0 then
    return jsonb_build_object('ok', false, 'error', 'That top-up is not available');
  end if;

  select case when p_which = 1 then topup_1_used else topup_2_used end into v_used
  from public.franchises where id = p_franchise for update;
  if v_used is null then
    return jsonb_build_object('ok', false, 'error', 'Franchise not found');
  end if;
  if v_used then
    return jsonb_build_object('ok', false, 'error', 'That top-up is already applied');
  end if;

  update public.franchises
    set purse_total     = purse_total + v_amount,
        purse_remaining = purse_remaining + v_amount,
        topup_1_used    = topup_1_used or p_which = 1,
        topup_2_used    = topup_2_used or p_which = 2
  where id = p_franchise;

  insert into public.auction_log (action, franchise_id, amount, payload)
  values ('topup_applied', p_franchise, v_amount, jsonb_build_object('which', p_which));

  return jsonb_build_object('ok', true, 'amount', v_amount);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Remove RTM + the Legend slot
-- ---------------------------------------------------------------------------
drop function if exists public.sell_player_rtm(uuid, uuid, uuid, int);

create or replace function public.lock_squad_member(
  p_franchise uuid,
  p_player uuid,
  p_type text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat text;
  v_status text;
  v_price int;
  v_purse int;
  v_count int;
  v_max int;
  v_sm_id uuid;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;
  if p_type is null or p_type not in ('owner','retention') then
    return jsonb_build_object('ok', false, 'error', 'Invalid lock type');
  end if;

  select assigned_category, status into v_cat, v_status
  from public.players where id = p_player;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Player not found');
  end if;
  if v_status <> 'approved' then
    return jsonb_build_object('ok', false, 'error', 'Player is not approved');
  end if;

  -- Per-type cap: 3 owners, 2 retentions per franchise.
  v_max := case p_type when 'owner' then 3 else 2 end;
  select count(*) into v_count from public.squad_members
    where franchise_id = p_franchise and acquisition_type = p_type;
  if v_count >= v_max then
    return jsonb_build_object('ok', false, 'error',
      case p_type
        when 'owner' then 'This franchise already has 3 owners'
        else 'This franchise already has 2 retentions' end);
  end if;

  select coalesce(
           ((case p_type
               when 'owner' then owner_base_price
               else retention_base_price end) ->> v_cat)::int, 0)
    into v_price
  from public.league_settings order by created_at asc limit 1;

  select purse_remaining into v_purse from public.franchises where id = p_franchise for update;
  if v_purse is null then
    return jsonb_build_object('ok', false, 'error', 'Franchise not found');
  end if;
  if v_purse < v_price then
    return jsonb_build_object('ok', false, 'error', 'Not enough purse for this lock');
  end if;

  begin
    insert into public.squad_members
      (franchise_id, player_id, acquisition_type, price, category_at_acquisition)
    values (p_franchise, p_player, p_type, v_price, v_cat)
    returning id into v_sm_id;
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'Player already belongs to a franchise');
  end;

  update public.franchises
    set purse_remaining = purse_remaining - v_price
  where id = p_franchise;

  insert into public.auction_log (action, player_id, franchise_id, amount, payload)
  values (p_type || '_locked', p_player, p_franchise, v_price,
          jsonb_build_object('squad_member_id', v_sm_id, 'category', v_cat, 'type', p_type));

  return jsonb_build_object('ok', true, 'price', v_price);
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Non-playing owners
-- ---------------------------------------------------------------------------
create table public.non_playing_owners (
  id           uuid primary key default gen_random_uuid(),
  franchise_id uuid not null references public.franchises(id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 2 and 80),
  created_at   timestamptz not null default now()
);
create unique index non_playing_owners_unique_name
  on public.non_playing_owners (franchise_id, lower(btrim(name)));

alter table public.non_playing_owners enable row level security;
create policy "non_playing_owners public read"
  on public.non_playing_owners for select to anon, authenticated using (true);
create policy "non_playing_owners staff write"
  on public.non_playing_owners for all to authenticated
  using (public.is_auction_staff()) with check (public.is_auction_staff());

-- ---------------------------------------------------------------------------
-- 4. Bid caps + closed bids
-- ---------------------------------------------------------------------------
-- {"Marquee": 100000, ...}. Missing or 0 = no cap for that category.
alter table public.league_settings
  add column bid_cap jsonb not null default '{}'::jsonb,
  -- Most a franchise may enter in a closed bid. Missing or 0 = only its purse.
  add column closed_bid_max jsonb not null default '{}'::jsonb;

update public.league_settings
  set bid_cap        = '{"Marquee":75000,"Category A":75000,"Category B":50000}'::jsonb,
      closed_bid_max = '{"Marquee":100000,"Category A":100000,"Category B":75000}'::jsonb
  where true;

create table public.sealed_bid_rounds (
  id          uuid primary key default gen_random_uuid(),
  player_id   uuid not null references public.players(id) on delete cascade,
  cap_amount  int  not null check (cap_amount > 0),
  max_amount  int  check (max_amount >= cap_amount),  -- null = no maximum
  status      text not null default 'open' check (status in ('open','revealed','cancelled')),
  bid_count   int  not null default 0,
  opened_at   timestamptz not null default now(),
  revealed_at timestamptz
);
create unique index sealed_bid_rounds_one_open
  on public.sealed_bid_rounds ((true)) where status = 'open';

create table public.sealed_bids (
  id           uuid primary key default gen_random_uuid(),
  round_id     uuid not null references public.sealed_bid_rounds(id) on delete cascade,
  franchise_id uuid not null references public.franchises(id) on delete cascade,
  amount       int  not null check (amount > 0),
  submitted_at timestamptz not null default now(),
  unique (round_id, franchise_id)   -- one bid, final once submitted
);

-- The round belonging to the player currently on the block (null = none).
alter table public.auction_state
  add column sealed_round_id uuid references public.sealed_bid_rounds(id) on delete set null;

-- Read-only through the API; every write goes through the RPCs below.
alter table public.sealed_bid_rounds enable row level security;
alter table public.sealed_bids enable row level security;
revoke insert, update, delete on public.sealed_bid_rounds from anon, authenticated;
revoke insert, update, delete on public.sealed_bids from anon, authenticated;

create policy "sealed_bid_rounds public read"
  on public.sealed_bid_rounds for select to anon, authenticated using (true);
create policy "sealed_bids own or revealed"
  on public.sealed_bids for select to anon, authenticated
  using (
    franchise_id = public.current_franchise_id()
    or exists (select 1 from public.sealed_bid_rounds r
               where r.id = round_id and r.status = 'revealed')
  );

-- Only the round is broadcast. sealed_bids is deliberately NOT published.
alter publication supabase_realtime add table public.sealed_bid_rounds;
alter publication supabase_realtime add table public.non_playing_owners;

-- Moving to another player, or marking this one unsold, abandons an open round.
create or replace function public.auction_state_sealed_round_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.current_player_id is distinct from old.current_player_id
     or (new.current_result = 'unsold' and old.current_result is distinct from 'unsold') then
    update public.sealed_bid_rounds set status = 'cancelled'
      where id = old.sealed_round_id and status = 'open';
    new.sealed_round_id := null;
  end if;
  return new;
end;
$$;
create trigger trg_auction_state_sealed_round
  before update on public.auction_state
  for each row execute function public.auction_state_sealed_round_guard();

create or replace function public.open_sealed_bids(p_player uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_cap int;
  v_max int;
  v_round uuid;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  select * into v_state from public.auction_state
    order by updated_at desc limit 1 for update;
  if not found or v_state.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'error', 'Auction is not in progress');
  end if;
  if v_state.current_player_id is distinct from p_player or v_state.current_result is not null then
    return jsonb_build_object('ok', false, 'error', 'That player is not on the block');
  end if;
  if exists (select 1 from public.sealed_bid_rounds
             where id = v_state.sealed_round_id and status = 'open') then
    return jsonb_build_object('ok', false, 'error', 'Closed bidding is already open');
  end if;

  select nullif((s.bid_cap ->> p.assigned_category)::int, 0),
         nullif((s.closed_bid_max ->> p.assigned_category)::int, 0)
    into v_cap, v_max
  from public.players p,
       (select bid_cap, closed_bid_max from public.league_settings order by created_at asc limit 1) s
  where p.id = p_player;
  if v_cap is null then
    return jsonb_build_object('ok', false, 'error', 'No bid cap is set for this category');
  end if;
  if v_max < v_cap then
    return jsonb_build_object('ok', false, 'error', 'The closed-bid maximum is below the cap for this category');
  end if;
  if coalesce(v_state.current_bid, 0) < v_cap then
    return jsonb_build_object('ok', false, 'error', 'Open bidding has not reached the cap yet');
  end if;

  insert into public.sealed_bid_rounds (player_id, cap_amount, max_amount)
  values (p_player, v_cap, v_max) returning id into v_round;
  update public.auction_state
    set sealed_round_id = v_round, updated_at = now() where id = v_state.id;

  return jsonb_build_object('ok', true, 'round_id', v_round);
end;
$$;

-- Franchise owner: one final bid, from the cap up to the category maximum (and never
-- more than their remaining purse).
create or replace function public.submit_sealed_bid(p_round uuid, p_amount int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_franchise uuid;
  v_round public.sealed_bid_rounds%rowtype;
  v_purse int;
  v_count int;
  v_max int;
begin
  v_franchise := public.current_franchise_id();
  if v_franchise is null or public.current_app_role() is distinct from 'franchise_owner' then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  -- Serialises against reveal/cancel, so no bid can land after the reveal.
  select * into v_round from public.sealed_bid_rounds where id = p_round for update;
  if not found or v_round.status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'Closed bidding is not open');
  end if;
  if not exists (select 1 from public.auction_state
                 where sealed_round_id = p_round and status = 'in_progress') then
    return jsonb_build_object('ok', false, 'error', 'The auction is paused');
  end if;
  if p_amount is null or p_amount < v_round.cap_amount then
    return jsonb_build_object('ok', false, 'error',
      'Your bid must be at least ' || v_round.cap_amount);
  end if;
  if p_amount > v_round.max_amount then
    return jsonb_build_object('ok', false, 'error',
      'Your bid can be at most ' || v_round.max_amount);
  end if;

  select purse_remaining into v_purse from public.franchises where id = v_franchise;
  if p_amount > coalesce(v_purse, 0) then
    return jsonb_build_object('ok', false, 'error', 'That is more than your remaining purse');
  end if;
  select squad_max into v_max from public.league_settings order by created_at asc limit 1;
  select count(*) into v_count from public.squad_members where franchise_id = v_franchise;
  if v_count >= coalesce(v_max, 25) then
    return jsonb_build_object('ok', false, 'error', 'Your squad is already full');
  end if;

  begin
    insert into public.sealed_bids (round_id, franchise_id, amount)
    values (p_round, v_franchise, p_amount);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'Your bid is already sealed');
  end;
  update public.sealed_bid_rounds set bid_count = bid_count + 1 where id = p_round;

  return jsonb_build_object('ok', true);
end;
$$;

-- Staff: WHO has submitted (never the amounts), so they can chase the rest.
create or replace function public.sealed_bid_submitters(p_round uuid)
returns table (franchise_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select b.franchise_id from public.sealed_bids b
  where b.round_id = p_round and public.is_auction_staff();
$$;

-- Reveal every bid. A single highest bidder becomes the leading team at that
-- amount; on a tie the leader is left empty for the admin to pick after the toss.
create or replace function public.reveal_sealed_bids(p_round uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_status text;
  v_top int;
  v_ties int;
  v_winner uuid;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  select * into v_state from public.auction_state
    where sealed_round_id = p_round for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'That closed-bid round is not active');
  end if;
  select status into v_status from public.sealed_bid_rounds where id = p_round for update;
  if v_status <> 'open' then
    return jsonb_build_object('ok', false, 'error', 'Closed bidding is not open');
  end if;

  select max(amount) into v_top from public.sealed_bids where round_id = p_round;
  if v_top is null then
    return jsonb_build_object('ok', false, 'error', 'No closed bids have been submitted yet');
  end if;
  select count(*) into v_ties from public.sealed_bids
    where round_id = p_round and amount = v_top;
  if v_ties = 1 then
    select franchise_id into v_winner from public.sealed_bids
      where round_id = p_round and amount = v_top;
  end if;

  update public.sealed_bid_rounds
    set status = 'revealed', revealed_at = now() where id = p_round;
  update public.auction_state
    set current_bid = v_top, current_bid_franchise_id = v_winner, updated_at = now()
  where id = v_state.id;

  return jsonb_build_object('ok', true, 'amount', v_top, 'tie', v_ties > 1);
end;
$$;

-- Abandon an open round; its bids are never shown. The open-bidding leader stands.
create or replace function public.cancel_sealed_bids(p_round uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state uuid;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;
  select id into v_state from public.auction_state
    where sealed_round_id = p_round for update;
  update public.sealed_bid_rounds set status = 'cancelled'
    where id = p_round and status = 'open';
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Closed bidding is not open');
  end if;
  update public.auction_state
    set sealed_round_id = null, updated_at = now() where id = v_state;
  return jsonb_build_object('ok', true);
end;
$$;

revoke all on function public.open_sealed_bids(uuid) from public, anon;
revoke all on function public.submit_sealed_bid(uuid, int) from public, anon;
revoke all on function public.sealed_bid_submitters(uuid) from public, anon;
revoke all on function public.reveal_sealed_bids(uuid) from public, anon;
revoke all on function public.cancel_sealed_bids(uuid) from public, anon;
grant execute on function public.open_sealed_bids(uuid) to authenticated;
grant execute on function public.submit_sealed_bid(uuid, int) to authenticated;
grant execute on function public.sealed_bid_submitters(uuid) to authenticated;
grant execute on function public.reveal_sealed_bids(uuid) to authenticated;
grant execute on function public.cancel_sealed_bids(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. sell_player(): nothing sells above the cap without a revealed round, and
--    nothing sells while closed bids are still open. Otherwise unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.sell_player(
  p_player uuid,
  p_franchise uuid,
  p_amount int
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
  v_cat text;
  v_status text;
  v_purse int;
  v_count int;
  v_max int;
  v_cap int;
  v_round_status text;
  v_round_max int;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;
  if p_amount is null or p_amount < 0 then
    return jsonb_build_object('ok', false, 'error', 'Enter a valid amount');
  end if;

  select * into v_state from public.auction_state
    order by updated_at desc limit 1 for update;
  if not found or v_state.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'error', 'Auction is not in progress');
  end if;

  select assigned_category, status into v_cat, v_status
  from public.players where id = p_player;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Player not found');
  end if;
  if v_status <> 'approved' then
    return jsonb_build_object('ok', false, 'error', 'Player is not approved');
  end if;

  select squad_max, nullif((bid_cap ->> v_cat)::int, 0) into v_max, v_cap
  from public.league_settings order by created_at asc limit 1;

  select status, max_amount into v_round_status, v_round_max from public.sealed_bid_rounds
    where id = v_state.sealed_round_id and player_id = p_player;
  if v_round_status = 'open' then
    return jsonb_build_object('ok', false, 'error', 'Reveal or cancel the closed bids first');
  end if;
  if v_cap is not null and p_amount > v_cap and v_round_status is distinct from 'revealed' then
    return jsonb_build_object('ok', false, 'error',
      'Above the ' || v_cap || ' cap for ' || v_cat || ' — use closed bids');
  end if;
  if v_round_status = 'revealed' and p_amount > v_round_max then
    return jsonb_build_object('ok', false, 'error',
      'Above the ' || v_round_max || ' closed-bid maximum');
  end if;

  select count(*) into v_count from public.squad_members where franchise_id = p_franchise;
  if v_count >= coalesce(v_max, 25) then
    return jsonb_build_object('ok', false, 'error', 'That franchise squad is already full');
  end if;

  select purse_remaining into v_purse from public.franchises where id = p_franchise for update;
  if v_purse is null then
    return jsonb_build_object('ok', false, 'error', 'Franchise not found');
  end if;
  if v_purse < p_amount then
    return jsonb_build_object('ok', false, 'error', 'Not enough purse for that amount');
  end if;

  begin
    insert into public.squad_members
      (franchise_id, player_id, acquisition_type, price, category_at_acquisition)
    values (p_franchise, p_player, 'auction', p_amount, v_cat);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'Player already sold');
  end;

  update public.franchises
    set purse_remaining = purse_remaining - p_amount
  where id = p_franchise;

  insert into public.auction_log (action, player_id, franchise_id, amount, payload)
  values ('sold', p_player, p_franchise, p_amount,
          jsonb_build_object('category', v_cat,
                             'closed_bid', v_round_status is not distinct from 'revealed'));

  update public.auction_state
    set current_player_id = p_player,
        current_result = 'sold',
        current_result_franchise_id = p_franchise,
        current_result_amount = p_amount,
        current_result_via_rtm = false,
        updated_at = now()
  where id = v_state.id;

  return jsonb_build_object('ok', true);
end;
$$;

-- ---------------------------------------------------------------------------
-- 6. reset_auction(): also clear closed-bid rounds. Otherwise unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.reset_auction()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_purse int;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  select default_purse into v_purse
  from public.league_settings order by created_at asc limit 1;
  v_purse := coalesce(v_purse, 250000);

  delete from public.squad_members where acquisition_type = 'auction';

  delete from public.auction_log
    where action in ('sold', 'sold_rtm', 'unsold', 'topup_applied', 'undo');

  update public.players
    set auction_status = 'pending'
    where auction_status = 'unsold';

  update public.franchises f
    set purse_total = v_purse,
        purse_remaining = v_purse - coalesce((
          select sum(sm.price) from public.squad_members sm
          where sm.franchise_id = f.id
        ), 0),
        topup_1_used = false,
        topup_2_used = false,
        rtm_used = 0,
        rtm_against_count = 0
    where true;

  update public.auction_state
    set status = 'setup',
        current_player_id = null,
        current_category = null,
        current_result = null,
        current_result_franchise_id = null,
        current_result_amount = null,
        current_result_via_rtm = false,
        current_bid = null,
        current_bid_franchise_id = null,
        sealed_round_id = null,
        updated_at = now()
    where true;

  delete from public.sealed_bid_rounds where true;  -- cascades to sealed_bids

  return jsonb_build_object('ok', true);
end;
$$;
