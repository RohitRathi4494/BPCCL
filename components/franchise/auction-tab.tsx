"use client";

import { useState } from "react";
import Image from "next/image";
import { ChevronDown, Loader2, Lock, User } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import {
  formatMoney,
  type AuctionSnapshot,
  type FranchiseView,
  type SealedRound,
} from "@/lib/auction/snapshot";
import { FRANCHISE_META } from "@/lib/franchises";
import { ClosedBidResults } from "@/components/auction/closed-bid-results";
import { AuctionStatusPill, LiveBadge } from "@/components/auction/live-badge";
import { cn } from "@/lib/utils";

/**
 * Live auction view for franchise owners: the player on the block, their own
 * closed-bid form when a round opens, and every team's purse and squad.
 */
export function AuctionTab({
  data,
  live,
  franchiseId,
  onChanged,
}: {
  data: AuctionSnapshot;
  live: boolean;
  franchiseId: string;
  onChanged: () => Promise<void>;
}) {
  const { currentPlayer: player, currentBid, result, sealed, franchises, settings } = data;
  const mine = franchises.find((f) => f.id === franchiseId);
  const ordered = [
    ...franchises.filter((f) => f.id === franchiseId),
    ...franchises.filter((f) => f.id !== franchiseId),
  ];

  const headline =
    result.status === "sold"
      ? { label: `Sold to ${result.franchise_name ?? "—"}`, value: `₹${formatMoney(result.amount)}` }
      : result.status === "unsold"
        ? { label: "Result", value: "Unsold" }
        : sealed?.status === "revealed"
          ? {
              label: sealed.tie
                ? "Tie — decided by toss or chit"
                : `Highest closed bid · ${currentBid.franchise_name ?? ""}`,
              value: `₹${formatMoney(currentBid.amount)}`,
            }
          : currentBid.amount != null
            ? {
                label: `Current bid · ${currentBid.franchise_name ?? "—"}`,
                value: `₹${formatMoney(currentBid.amount)}`,
              }
            : {
                label: "Opening bid",
                value: `₹${formatMoney(settings.basePrice[player?.assigned_category ?? ""] ?? 0)}`,
              };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-center gap-3">
        <AuctionStatusPill status={data.state.status} />
        <LiveBadge live={live} />
      </div>

      {/* On the block */}
      {player ? (
        <section className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="relative grid size-24 shrink-0 place-items-center overflow-hidden rounded-md border border-border bg-background">
              {player.photo_url ? (
                <Image src={player.photo_url} alt="" fill sizes="96px" className="object-cover object-top" />
              ) : (
                <User className="size-8 text-muted-foreground/40" />
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="font-heading text-xl font-bold text-foreground">{player.full_name}</h2>
              <p className="text-sm text-muted-foreground">
                {[player.assigned_category, player.age != null && `${player.age} yrs`, ...player.roles]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <p className="text-xs text-foreground/80">
                {player.stats.map((s) => `${s.label} ${s.value}`).join(" · ")}
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:items-end">
            <span className="text-sm text-muted-foreground">{headline.label}</span>
            <span className="font-heading text-3xl font-extrabold text-accent tabular-nums">
              {headline.value}
            </span>
          </div>
        </section>
      ) : (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          {data.state.status === "completed"
            ? "The auction is complete."
            : "No player on the block yet. Bidding will show here live."}
        </p>
      )}

      {/* Closed bids */}
      {sealed?.status === "open" && mine && (
        <ClosedBidForm
          key={sealed.id}
          round={sealed}
          mine={mine}
          squadMax={settings.squadMax}
          paused={data.state.status !== "in_progress"}
          onChanged={onChanged}
        />
      )}
      {sealed?.status === "revealed" && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-bold text-foreground">Closed bids</h3>
          <ClosedBidResults round={sealed} highlightId={franchiseId} />
        </section>
      )}

      {/* All teams */}
      <section className="flex flex-col gap-2">
        <h3 className="font-heading text-lg font-bold text-foreground">All teams</h3>
        <p className="text-sm text-muted-foreground">Open a team to see its squad.</p>
        <div className="flex flex-col divide-y divide-border/60 rounded-lg border border-border bg-card">
          {ordered.map((f) => (
            <TeamRow key={f.id} f={f} mine={f.id === franchiseId} squadMax={settings.squadMax} />
          ))}
        </div>
      </section>

      {/* Recent sales */}
      {data.recentSales.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="font-heading text-lg font-bold text-foreground">Recently sold</h3>
          <ul className="flex flex-col divide-y divide-border/60 rounded-lg border border-border bg-card">
            {data.recentSales.map((s) => (
              <li key={s.player_id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-medium text-foreground">{s.player_name}</span>{" "}
                  <span className="text-muted-foreground">to {s.franchise_name}</span>
                </span>
                <span className="shrink-0 font-mono text-foreground tabular-nums">₹{formatMoney(s.price)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function TeamRow({ f, mine, squadMax }: { f: FranchiseView; mine: boolean; squadMax: number }) {
  const logo = FRANCHISE_META[(f.short_code ?? "").toUpperCase()]?.logo;
  return (
    <details className="group">
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center gap-3 px-4 py-3 [&::-webkit-details-marker]:hidden",
          mine && "bg-primary/5",
        )}
      >
        {logo && <Image src={logo} alt="" width={36} height={36} className="size-9 shrink-0 object-contain" />}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="font-medium text-foreground">
            {f.name}
            {mine && " (You)"}
          </span>
          <span className="text-xs text-muted-foreground">
            {f.boughtCount} bought · squad {f.squadCount}/{squadMax}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end">
          <span className="font-mono font-bold text-foreground tabular-nums">₹{formatMoney(f.purse_remaining)}</span>
          <span className="text-xs text-muted-foreground">left</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ul className="flex flex-col gap-1 border-t border-border/60 bg-background/50 px-4 py-3 text-sm">
        {f.nonPlayingOwners.map((o) => (
          <li key={o.id} className="flex justify-between gap-3 text-muted-foreground">
            <span>{o.name}</span>
            <span className="shrink-0">Non-playing owner</span>
          </li>
        ))}
        {f.squad.map((s) => (
          <li key={s.player_id} className="flex justify-between gap-3">
            <span className="min-w-0 text-foreground">
              {s.full_name}{" "}
              <span className="text-xs text-muted-foreground">
                {[s.category, s.acquisition_type !== "auction" && s.acquisition_type]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </span>
            <span className="shrink-0 font-mono text-foreground tabular-nums">₹{formatMoney(s.price)}</span>
          </li>
        ))}
        {f.squad.length === 0 && <li className="text-muted-foreground">No players yet.</li>}
      </ul>
    </details>
  );
}

/** One sealed bid per round: enter, confirm, locked. */
function ClosedBidForm({
  round,
  mine,
  squadMax,
  paused,
  onChanged,
}: {
  round: SealedRound;
  mine: FranchiseView;
  squadMax: number;
  paused: boolean;
  onChanged: () => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // While a round is open RLS only ever returns this franchise's own bid.
  const sealedBid = round.bids.find((b) => b.franchise_id === mine.id);

  const amount = Number(value);
  // The category maximum, or the purse if that is smaller.
  const highest = Math.min(round.max ?? Infinity, mine.purse_remaining);
  const problem =
    value === ""
      ? null
      : amount < round.cap
        ? `Your bid must be at least ₹${formatMoney(round.cap)}.`
        : amount > mine.purse_remaining
          ? `You have ₹${formatMoney(mine.purse_remaining)} left.`
          : amount > highest
            ? `Your bid can be at most ₹${formatMoney(highest)}.`
            : null;
  const blocked =
    mine.squadCount >= squadMax
      ? "Your squad is full, so you can't bid on this player."
      : mine.purse_remaining < round.cap
        ? `You need at least ₹${formatMoney(round.cap)} to bid. You have ₹${formatMoney(mine.purse_remaining)} left.`
        : paused
          ? "The auction is paused. You can submit once it resumes."
          : null;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: err } = await createClient().rpc("submit_sealed_bid", {
      p_round: round.id,
      p_amount: amount,
    });
    const res = data as { ok: boolean; error?: string } | null;
    if (err || !res?.ok) {
      setError(err ? "Your bid didn't go through. Check your connection and try again." : (res?.error ?? "Your bid didn't go through. Try again."));
      setConfirming(false);
    }
    await onChanged();
    setBusy(false);
  };

  return (
    <section className="flex flex-col gap-3 rounded-lg border-2 border-accent bg-accent/5 p-4 sm:p-5">
      <h3 className="flex items-center gap-2 font-heading text-lg font-bold text-foreground">
        <Lock className="size-4 text-accent" /> Closed bidding is open
      </h3>
      {sealedBid ? (
        <p className="text-sm text-foreground" role="status">
          Your bid of <strong className="font-mono">₹{formatMoney(sealedBid.amount)}</strong> is
          sealed. Nobody else can see it until the auctioneer reveals all bids.
        </p>
      ) : blocked ? (
        <p className="text-sm text-foreground">{blocked}</p>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Enter one final bid between ₹{formatMoney(round.cap)} and ₹
            {formatMoney(highest)}. The highest bid wins the player. You
            can&apos;t change it after submitting. If you don&apos;t want the player,
            do nothing.
          </p>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (value && !problem) setConfirming(true);
            }}
          >
            <label className="flex flex-col gap-1 text-sm text-foreground">
              Your bid (₹)
              <input
                value={value}
                disabled={confirming || busy}
                onChange={(e) => {
                  setValue(e.target.value.replace(/\D/g, "").slice(0, 9));
                  setError(null);
                }}
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={!!problem}
                className="w-48 rounded-sm border border-input bg-background px-3 py-2.5 font-mono text-lg text-foreground outline-none focus:border-primary focus:ring-1 focus:ring-primary"
              />
            </label>
            {!confirming && (
              <button
                type="submit"
                disabled={!value || !!problem}
                className="rounded-sm bg-accent px-5 py-3 font-heading text-sm font-bold text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                Review bid
              </button>
            )}
          </form>
          {confirming && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-foreground">
                Submit <strong className="font-mono">₹{formatMoney(amount)}</strong>? This is final.
              </span>
              <button
                type="button"
                onClick={submit}
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-sm bg-accent px-5 py-2.5 font-heading text-sm font-bold text-accent-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Lock className="size-4" />}
                Submit sealed bid
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="rounded-sm border border-border px-4 py-2.5 text-sm text-foreground hover:border-primary"
              >
                Change amount
              </button>
            </div>
          )}
          {(problem || error) && (
            <p role="alert" className="text-sm text-[var(--closed)]">
              {error ?? problem}
            </p>
          )}
        </>
      )}
    </section>
  );
}
