import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

/** One acquired player on a franchise (owner / retention / auction). */
export type SquadEntry = {
  player_id: string;
  full_name: string;
  price: number;
  acquisition_type: "owner" | "retention" | "auction";
  category: string | null;
  /** Admin-set: show this member as an Owner even if locked in another slot. */
  display_as_owner: boolean;
};

export type FranchiseView = {
  id: string;
  name: string;
  short_code: string | null;
  purse_total: number;
  purse_remaining: number;
  topup_1_used: boolean;
  topup_2_used: boolean;
  /** Names only: no squad slot, no purse deduction. */
  nonPlayingOwners: { id: string; name: string }[];
  squad: SquadEntry[];
  squadCount: number;
  /** Players won at the auction (excludes owner/retention locks). */
  boughtCount: number;
};

/** The player currently "on the block" — rich fields for the big screen. */
export type CurrentPlayer = {
  id: string;
  full_name: string;
  photo_url: string | null;
  assigned_category: string | null;
  age: number | null;
  jersey_number: string | null;
  role: string | null;
  roles: string[];
  batting_style: string | null;
  bowling_style: string | null;
  cricheroes_url: string | null;
  stats: { label: string; value: string }[];
};

/** The result overlay for the on-block player. */
export type SaleResult = {
  status: "sold" | "unsold" | null;
  franchise_id: string | null;
  franchise_name: string | null;
  franchise_short_code: string | null;
  amount: number | null;
};

/**
 * The closed-bid round for the player on the block. While `open`, RLS returns
 * only the viewer's own franchise's bid in `bids` (nobody else's, and nothing
 * for admins/screens); once `revealed` it holds every bid, highest first.
 */
export type SealedRound = {
  id: string;
  status: "open" | "revealed";
  /** Lowest closed bid allowed. */
  cap: number;
  /** Highest closed bid allowed; null = limited only by purse. */
  max: number | null;
  bidCount: number;
  /** Franchises that have submitted, in order. Never includes amounts. */
  submitted: { id: string; name: string; short_code: string | null }[];
  bids: {
    franchise_id: string;
    franchise_name: string;
    franchise_short_code: string | null;
    amount: number;
  }[];
  /** Two or more franchises share the highest revealed bid. */
  tie: boolean;
};

/** The live "current highest bid" while a player is on the block. */
export type CurrentBid = {
  amount: number | null;
  franchise_id: string | null;
  franchise_name: string | null;
  franchise_short_code: string | null;
};

export type AuctionSnapshot = {
  state: {
    id: string | null;
    status: string; // setup | in_progress | paused | completed
    current_player_id: string | null;
    current_category: string | null;
  };
  currentPlayer: CurrentPlayer | null;
  currentBid: CurrentBid;
  result: SaleResult;
  sealed: SealedRound | null;
  franchises: FranchiseView[];
  recentSales: {
    player_id: string;
    photo_url: string | null;
    category: string | null;
    player_name: string;
    franchise_name: string;
    franchise_short_code: string | null;
    price: number;
  }[];
  settings: {
    id: string | null;
    categories: string[];
    retentionBasePrice: Record<string, number>;
    ownerBasePrice: Record<string, number>;
    basePrice: Record<string, number>;
    stepPrice: Record<string, number>;
    /** Max open bid per category; missing/0 = no cap. */
    bidCap: Record<string, number>;
    /** Max closed bid per category; missing/0 = no maximum. */
    closedBidMax: Record<string, number>;
    bidIncrement: number;
    defaultPurse: number;
    squadMin: number;
    squadMax: number;
    topup1: number;
    /** 0 = this top-up isn't offered. */
    topup2: number;
  };
};

/** Format a mock-currency integer with Indian digit grouping. */
export function formatMoney(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("en-IN").format(n);
}

const EMPTY_STATE = {
  id: null,
  status: "setup",
  current_player_id: null,
  current_category: null,
};

// The self-reported career stats we surface on the big screen, in order.
const STAT_LABELS: { key: keyof StatsRow; label: string }[] = [
  { key: "matches_played", label: "Matches" },
  { key: "runs_scored", label: "Runs" },
  { key: "batting_average", label: "Bat Avg" },
  { key: "batting_strike_rate", label: "Bat SR" },
  { key: "wickets_taken", label: "Wickets" },
  { key: "economy", label: "Econ" },
];

type StatsRow = {
  matches_played: string | null;
  runs_scored: string | null;
  batting_average: string | null;
  batting_strike_rate: string | null;
  wickets_taken: string | null;
  bowling_strike_rate: string | null;
  economy: string | null;
};

type PublicPlayer = {
  id: string | null;
  full_name: string | null;
  photo_url: string | null;
  role: string | null;
  roles: string[] | null;
  assigned_category: string | null;
  batting_style: string | null;
  bowling_style: string | null;
  cricheroes_url: string | null;
  age: number | null;
  jersey_number: string | null;
} & StatsRow;

/**
 * Assemble the full read model for the auction room from public tables +
 * the players_public view. Works with either the server or browser client.
 */
export async function fetchAuctionSnapshot(
  supabase: SupabaseClient<Database>,
): Promise<AuctionSnapshot> {
  const [stateR, settingsR, franchisesR, membersR, playersR, npoR] = await Promise.all([
    supabase
      .from("auction_state")
      .select("*")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("league_settings")
      .select("*")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
    supabase.from("franchises").select("*").order("name", { ascending: true }),
    supabase
      .from("squad_members")
      .select("*")
      .order("created_at", { ascending: false }),
    supabase.from("players_public").select("*"),
    supabase
      .from("non_playing_owners")
      .select("id, franchise_id, name")
      .order("created_at", { ascending: true }),
  ]);
  // A dropped request must not blank a live screen; useAuction keeps the last
  // good snapshot when this throws.
  const failed = [stateR, settingsR, franchisesR, membersR, playersR].find((r) => r.error);
  if (failed?.error && typeof window !== "undefined") throw new Error(failed.error.message);

  const stateRow = stateR.data;
  const state = stateRow
    ? {
        id: stateRow.id,
        status: stateRow.status,
        current_player_id: stateRow.current_player_id,
        current_category: stateRow.current_category,
      }
    : { ...EMPTY_STATE };

  const settingsRow = settingsR.data;
  const categories = Array.isArray(settingsRow?.categories)
    ? (settingsRow!.categories as string[])
    : [];
  const retentionBasePrice = (settingsRow?.retention_base_price ?? {}) as Record<
    string,
    number
  >;
  const ownerBasePrice = (settingsRow?.owner_base_price ?? {}) as Record<
    string,
    number
  >;
  const basePrice = (settingsRow?.base_price ?? {}) as Record<string, number>;
  const stepPrice = (settingsRow?.step_price ?? {}) as Record<string, number>;
  const bidCap = (settingsRow?.bid_cap ?? {}) as Record<string, number>;
  const closedBidMax = (settingsRow?.closed_bid_max ?? {}) as Record<string, number>;

  const players = (playersR.data ?? []) as PublicPlayer[];
  const byId = new Map<string, PublicPlayer>();
  for (const p of players) if (p.id) byId.set(p.id, p);

  const members = membersR.data ?? [];
  const franchises: FranchiseView[] = (franchisesR.data ?? []).map((f) => {
    const squad: SquadEntry[] = members
      .filter((m) => m.franchise_id === f.id)
      .map((m) => ({
        player_id: m.player_id,
        full_name: byId.get(m.player_id)?.full_name ?? "Player",
        price: m.price,
        acquisition_type: m.acquisition_type as SquadEntry["acquisition_type"],
        // Prefer the player's CURRENT category so admin category edits flow
        // through live; fall back to the category captured at acquisition.
        category:
          byId.get(m.player_id)?.assigned_category ?? m.category_at_acquisition,
        display_as_owner: m.display_as_owner ?? false,
      }));
    return {
      id: f.id,
      name: f.name,
      short_code: f.short_code,
      purse_total: f.purse_total,
      purse_remaining: f.purse_remaining,
      topup_1_used: f.topup_1_used,
      topup_2_used: f.topup_2_used,
      nonPlayingOwners: (npoR.data ?? [])
        .filter((o) => o.franchise_id === f.id)
        .map(({ id, name }) => ({ id, name })),
      squad,
      squadCount: squad.length,
      boughtCount: squad.filter((s) => s.acquisition_type === "auction").length,
    };
  });

  const franchiseNameById = new Map(franchises.map((f) => [f.id, f.name]));
  const franchiseCodeById = new Map(franchises.map((f) => [f.id, f.short_code]));
  const recentSales = members
    .filter((m) => m.acquisition_type === "auction")
    .slice(0, 8)
    .map((m) => ({
      player_id: m.player_id,
      photo_url: byId.get(m.player_id)?.photo_url ?? null,
      category:
        byId.get(m.player_id)?.assigned_category ?? m.category_at_acquisition,
      player_name: byId.get(m.player_id)?.full_name ?? "Player",
      franchise_name: franchiseNameById.get(m.franchise_id) ?? "—",
      franchise_short_code: franchiseCodeById.get(m.franchise_id) ?? null,
      price: m.price,
    }));

  let currentPlayer: CurrentPlayer | null = null;
  if (state.current_player_id) {
    const p = byId.get(state.current_player_id);
    if (p) {
      currentPlayer = {
        id: state.current_player_id,
        full_name: p.full_name ?? "Player",
        photo_url: p.photo_url,
        assigned_category: p.assigned_category,
        age: p.age ?? null,
        jersey_number: p.jersey_number ?? null,
        role: p.role,
        roles: p.roles ?? [],
        batting_style: p.batting_style,
        bowling_style: p.bowling_style,
        cricheroes_url: p.cricheroes_url,
        stats: STAT_LABELS.map(({ key, label }) => ({
          label,
          value: (p[key] ?? "").toString().trim() || "—",
        })).filter((s) => s.value !== "—"),
      };
    }
  }

  const currentBid: CurrentBid = {
    amount: stateRow?.current_bid ?? null,
    franchise_id: stateRow?.current_bid_franchise_id ?? null,
    franchise_name: stateRow?.current_bid_franchise_id
      ? franchiseNameById.get(stateRow.current_bid_franchise_id) ?? null
      : null,
    franchise_short_code: stateRow?.current_bid_franchise_id
      ? franchiseCodeById.get(stateRow.current_bid_franchise_id) ?? null
      : null,
  };

  const result: SaleResult = {
    status: (stateRow?.current_result as SaleResult["status"]) ?? null,
    franchise_id: stateRow?.current_result_franchise_id ?? null,
    franchise_name: stateRow?.current_result_franchise_id
      ? franchiseNameById.get(stateRow.current_result_franchise_id) ?? null
      : null,
    franchise_short_code: stateRow?.current_result_franchise_id
      ? franchiseCodeById.get(stateRow.current_result_franchise_id) ?? null
      : null,
    amount: stateRow?.current_result_amount ?? null,
  };

  let sealed: SealedRound | null = null;
  if (stateRow?.sealed_round_id) {
    const [roundR, bidsR, submittersR] = await Promise.all([
      supabase
        .from("sealed_bid_rounds")
        .select("*")
        .eq("id", stateRow.sealed_round_id)
        .maybeSingle(),
      supabase
        .from("sealed_bids")
        .select("franchise_id, amount")
        .eq("round_id", stateRow.sealed_round_id)
        .order("amount", { ascending: false }),
      supabase.rpc("sealed_bid_submitters", { p_round: stateRow.sealed_round_id }),
    ]);
    const sealedError = roundR.error ?? bidsR.error ?? submittersR.error;
    if (sealedError && typeof window !== "undefined") throw new Error(sealedError.message);
    const round = roundR.data;
    if (round && (round.status === "open" || round.status === "revealed")) {
      const bids = (bidsR.data ?? []).map((b) => ({
        franchise_id: b.franchise_id,
        franchise_name: franchiseNameById.get(b.franchise_id) ?? "—",
        franchise_short_code: franchiseCodeById.get(b.franchise_id) ?? null,
        amount: b.amount,
      }));
      sealed = {
        id: round.id,
        status: round.status,
        cap: round.cap_amount,
        max: round.max_amount,
        bidCount: round.bid_count,
        submitted: (submittersR.data ?? []).map(({ franchise_id: id }) => ({
          id,
          name: franchiseNameById.get(id) ?? "—",
          short_code: franchiseCodeById.get(id) ?? null,
        })),
        bids,
        tie:
          round.status === "revealed" &&
          bids.length > 1 &&
          bids[0].amount === bids[1].amount,
      };
    }
  }

  return {
    state,
    currentPlayer,
    currentBid,
    result,
    sealed,
    franchises,
    recentSales,
    settings: {
      id: settingsRow?.id ?? null,
      categories,
      retentionBasePrice,
      ownerBasePrice,
      basePrice,
      stepPrice,
      bidCap,
      closedBidMax,
      bidIncrement: settingsRow?.bid_increment ?? 0,
      defaultPurse: settingsRow?.default_purse ?? 250000,
      squadMin: settingsRow?.squad_min ?? 17,
      squadMax: settingsRow?.squad_max ?? 25,
      topup1: settingsRow?.topup_1 ?? 100000,
      topup2: settingsRow?.topup_2 ?? 0,
    },
  };
}
