-- The big screen shows the logos of franchises that have submitted a closed bid.
-- WHO has submitted is therefore public; the AMOUNTS stay hidden by the RLS on
-- sealed_bids until the round is revealed.
create or replace function public.sealed_bid_submitters(p_round uuid)
returns table (franchise_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select b.franchise_id from public.sealed_bids b
  where b.round_id = p_round
  order by b.submitted_at;
$$;
grant execute on function public.sealed_bid_submitters(uuid) to anon, authenticated;
