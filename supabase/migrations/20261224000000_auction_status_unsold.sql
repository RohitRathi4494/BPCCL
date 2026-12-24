-- =============================================================================
-- Ballpark — persistent per-player auction disposition (`players.auction_status`)
--
-- Goal: when a player is marked UNSOLD at the block, remember it, so the
-- auctioneer can later filter the pool to "Unsold only" and run an unsold-players
-- round. Previously "unsold" was only a transient auction_state result + an
-- auction_log entry, so unsold players were indistinguishable from never-seen
-- players in the pool.
--
-- `players.auction_status`:
--   'pending' — not yet resolved at the auction (default; available in the pool)
--   'sold'    — currently sits in a squad (auction pick OR owner/retention/legend
--               lock — anything in squad_members)
--   'unsold'  — brought to the block and marked unsold, not currently in a squad
--
-- How it's kept in sync:
--   * Triggers on squad_members keep 'sold' ↔ 'pending' for EVERY path that adds
--     or removes a squad row — sell_player, sell_player_rtm, the setup locks,
--     release_player, post_release/add/replace, undo-of-a-sale, and reset (which
--     deletes the auction squad rows). No need to touch those functions.
--   * mark_player_unsold() sets 'unsold' (patched below).
--   * undo_last_action() reverts an undone 'unsold' back to 'pending' (patched).
--   * reset_auction() returns any lingering 'unsold' players to 'pending'
--     (patched) — the squad-row deletes already return the sold ones via trigger.
--
-- All bulk UPDATEs carry an explicit WHERE to satisfy supautils' safe-update
-- guard. No new table, so no new Data-API grants needed (column inherits the
-- players table's existing grants + RLS).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Column + constraint + index
-- ---------------------------------------------------------------------------
alter table public.players
  add column if not exists auction_status text not null default 'pending';

alter table public.players drop constraint if exists players_auction_status_check;
alter table public.players
  add constraint players_auction_status_check
  check (auction_status in ('pending', 'sold', 'unsold'));

create index if not exists players_auction_status_idx
  on public.players (auction_status);

-- ---------------------------------------------------------------------------
-- 2. Backfill from current state (safe to re-run)
-- ---------------------------------------------------------------------------
-- Anyone currently in a squad is 'sold'.
update public.players p
  set auction_status = 'sold'
  where exists (select 1 from public.squad_members sm where sm.player_id = p.id)
    and auction_status is distinct from 'sold';

-- Anyone with a live (not-undone) 'unsold' log entry and not in a squad is 'unsold'.
update public.players p
  set auction_status = 'unsold'
  where auction_status <> 'sold'
    and exists (
      select 1 from public.auction_log al
      where al.player_id = p.id
        and al.action = 'unsold'
        and al.undone_at is null
    )
    and auction_status is distinct from 'unsold';

-- ---------------------------------------------------------------------------
-- 3. squad_members triggers — keep 'sold' ↔ 'pending' for every add/remove path
-- ---------------------------------------------------------------------------
create or replace function public.sync_auction_status_on_squad_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    update public.players set auction_status = 'sold'
      where id = new.player_id and auction_status is distinct from 'sold';
    return new;
  elsif tg_op = 'DELETE' then
    -- Player left a squad (sale undone / released / replaced out / reset). They
    -- return to the available pool as 'pending'. A player can hold only one
    -- squad row (unique player_id), so no second membership to consider.
    update public.players set auction_status = 'pending'
      where id = old.player_id and auction_status is distinct from 'pending';
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_squad_members_auction_status_ins on public.squad_members;
create trigger trg_squad_members_auction_status_ins
  after insert on public.squad_members
  for each row execute function public.sync_auction_status_on_squad_change();

drop trigger if exists trg_squad_members_auction_status_del on public.squad_members;
create trigger trg_squad_members_auction_status_del
  after delete on public.squad_members
  for each row execute function public.sync_auction_status_on_squad_change();

-- ---------------------------------------------------------------------------
-- 4. mark_player_unsold(): also flag the player 'unsold' (recreated verbatim
--    from 20260915000000 with the one extra UPDATE).
-- ---------------------------------------------------------------------------
create or replace function public.mark_player_unsold(p_player uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_state public.auction_state%rowtype;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  select * into v_state from public.auction_state
    order by updated_at desc limit 1 for update;
  if not found or v_state.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'error', 'Auction is not in progress');
  end if;

  insert into public.auction_log (action, player_id, payload)
  values ('unsold', p_player, '{}'::jsonb);

  -- Remember the unsold disposition. Never downgrade a player who is somehow
  -- already in a squad (status 'sold').
  update public.players
    set auction_status = 'unsold'
  where id = p_player and auction_status <> 'sold';

  update public.auction_state
    set current_player_id = p_player,
        current_result = 'unsold',
        current_result_franchise_id = null,
        current_result_amount = null,
        current_result_via_rtm = false,
        updated_at = now()
  where id = v_state.id;

  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.mark_player_unsold(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 5. undo_last_action(): when undoing an 'unsold', return the player to
--    'pending' (recreated verbatim from 20261006000000 with the one extra line
--    in the 'unsold' branch). Sale undos are handled by the delete trigger.
-- ---------------------------------------------------------------------------
create or replace function public.undo_last_action()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_log public.auction_log%rowtype;
  v_state public.auction_state%rowtype;
  v_which int;
  v_primary uuid;
  v_latest text;
begin
  if not public.is_auction_staff() then
    return jsonb_build_object('ok', false, 'error', 'Not authorised');
  end if;

  -- Undo boundary: a release or any post-auction edit is deliberate and
  -- non-undoable; don't reach past it to an older sale.
  select action into v_latest from public.auction_log
    where action <> 'undo' and undone_at is null
    order by created_at desc limit 1;
  if v_latest = 'released' then
    return jsonb_build_object('ok', false,
      'error', 'The last action was a player release, which cannot be undone');
  end if;
  if v_latest in ('post_released','post_added','post_replaced') then
    return jsonb_build_object('ok', false,
      'error', 'The last action was a post-auction squad edit, which cannot be undone here');
  end if;

  select * into v_log from public.auction_log
    where action in ('sold','sold_rtm','unsold','owner_locked','retention_locked','legend_locked','topup_applied')
      and undone_at is null
    order by created_at desc limit 1 for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Nothing to undo');
  end if;

  select * into v_state from public.auction_state
    order by updated_at desc limit 1 for update;

  if v_log.action = 'sold_rtm' then
    delete from public.squad_members where player_id = v_log.player_id;
    update public.franchises
      set purse_remaining = purse_remaining + coalesce(v_log.amount, 0),
          rtm_used = greatest(rtm_used - 1, 0)
    where id = v_log.franchise_id;
    v_primary := nullif(v_log.payload ->> 'primary_franchise_id', '')::uuid;
    if v_primary is not null then
      update public.franchises
        set rtm_against_count = greatest(rtm_against_count - 1, 0)
      where id = v_primary;
    end if;
    if v_state.id is not null
       and v_state.current_player_id = v_log.player_id
       and v_state.current_result = 'sold' then
      update public.auction_state
        set current_result = null,
            current_result_franchise_id = null,
            current_result_amount = null,
            current_result_via_rtm = false,
            updated_at = now()
      where id = v_state.id;
    end if;

  elsif v_log.action in ('sold','owner_locked','retention_locked','legend_locked') then
    delete from public.squad_members where player_id = v_log.player_id;
    update public.franchises
      set purse_remaining = purse_remaining + coalesce(v_log.amount, 0)
    where id = v_log.franchise_id;
    if v_log.action = 'sold' and v_state.id is not null
       and v_state.current_player_id = v_log.player_id
       and v_state.current_result = 'sold' then
      update public.auction_state
        set current_result = null,
            current_result_franchise_id = null,
            current_result_amount = null,
            current_result_via_rtm = false,
            updated_at = now()
      where id = v_state.id;
    end if;

  elsif v_log.action = 'topup_applied' then
    v_which := (v_log.payload ->> 'which')::int;
    if v_which = 1 then
      update public.franchises
        set purse_total = purse_total - coalesce(v_log.amount, 0),
            purse_remaining = purse_remaining - coalesce(v_log.amount, 0),
            topup_1_used = false
      where id = v_log.franchise_id;
    else
      update public.franchises
        set purse_total = purse_total - coalesce(v_log.amount, 0),
            purse_remaining = purse_remaining - coalesce(v_log.amount, 0),
            topup_2_used = false
      where id = v_log.franchise_id;
    end if;

  elsif v_log.action = 'unsold' then
    -- Return the player to the general pool.
    update public.players
      set auction_status = 'pending'
    where id = v_log.player_id and auction_status = 'unsold';
    if v_state.id is not null
       and v_state.current_player_id = v_log.player_id
       and v_state.current_result = 'unsold' then
      update public.auction_state
        set current_result = null, updated_at = now()
      where id = v_state.id;
    end if;
  end if;

  update public.auction_log set undone_at = now() where id = v_log.id;
  insert into public.auction_log (action, player_id, franchise_id, amount, payload)
  values ('undo', v_log.player_id, v_log.franchise_id, v_log.amount,
          jsonb_build_object('undone_id', v_log.id, 'undone_action', v_log.action));

  return jsonb_build_object('ok', true, 'undone_action', v_log.action);
end;
$$;
grant execute on function public.undo_last_action() to authenticated;

-- ---------------------------------------------------------------------------
-- 6. reset_auction(): return lingering 'unsold' players to 'pending' (recreated
--    verbatim from 20260918010000 with the one extra UPDATE). The auction squad
--    rows it deletes already return the sold players via the delete trigger.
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
  v_purse := coalesce(v_purse, 175000);

  -- Clear only auction picks; keep owners + retentions. (Delete trigger returns
  -- each released player's auction_status to 'pending'.)
  delete from public.squad_members where acquisition_type = 'auction';

  -- Clear only auction-time history; keep the setup lock entries.
  delete from public.auction_log
    where action in ('sold', 'sold_rtm', 'unsold', 'topup_applied', 'undo');

  -- Return any players still flagged unsold (never in a squad) to the pool.
  update public.players
    set auction_status = 'pending'
    where auction_status = 'unsold';

  -- Restore purses: base = default_purse, minus the retention/owner spend that
  -- remains from setup. Top-ups and RTM usage (auction-time) are cleared.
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
        updated_at = now()
    where true;

  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.reset_auction() to authenticated;
