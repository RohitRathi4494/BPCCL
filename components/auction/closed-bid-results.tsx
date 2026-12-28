import { formatMoney, type SealedRound } from "@/lib/auction/snapshot";
import { cn } from "@/lib/utils";

/** All revealed closed bids, highest first. Tied leaders are all highlighted. */
export function ClosedBidResults({
  round,
  highlightId,
}: {
  round: SealedRound;
  /** The viewer's own franchise, tagged "You". */
  highlightId?: string;
}) {
  const top = round.bids[0]?.amount;
  return (
    <ol className="flex flex-col divide-y divide-border/60 rounded-lg border border-border bg-background/60">
      {round.bids.map((b) => (
        <li
          key={b.franchise_id}
          className="flex items-center justify-between gap-3 px-4 py-2.5"
        >
          <span
            className={cn(
              "min-w-0 truncate text-sm",
              b.amount === top ? "font-bold text-accent" : "text-foreground",
            )}
          >
            {b.franchise_name}
            {b.franchise_id === highlightId && " (You)"}
          </span>
          <span
            className={cn(
              "shrink-0 font-mono text-sm tabular-nums",
              b.amount === top ? "font-bold text-accent" : "text-foreground",
            )}
          >
            ₹{formatMoney(b.amount)}
          </span>
        </li>
      ))}
    </ol>
  );
}
