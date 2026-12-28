"use client";

/* eslint-disable @next/next/no-img-element */
// Plain <img> is used throughout: every image is sized by height in container-
// query units (cqh) from the CSS module, which next/image's fill/intrinsic
// sizing can't express cleanly. These are a fixed set of small, local assets.

import { useAuction } from "@/lib/auction/use-auction";
import {
  formatMoney,
  type AuctionSnapshot,
  type SaleResult,
  type CurrentBid,
  type SealedRound,
} from "@/lib/auction/snapshot";
import { FRANCHISE_META } from "@/lib/franchises";
import { deriveStyleFromRoles } from "@/lib/registration";
import { SoldCelebration } from "@/components/auction/sold-celebration";
import { site } from "@/lib/site";
import { leagueConfig } from "@/lib/league.config";
import styles from "./auction-display.module.css";

export type DisplaySponsor = {
  id: string;
  name: string;
  logo_url: string | null;
  tier: string | null;
};

/** Optional franchise crest artwork path for a short code (from FRANCHISE_META). */
function crestFor(code: string | null): string | null {
  if (!code) return null;
  return FRANCHISE_META[code.toUpperCase()]?.logo ?? null;
}

/** Decorative gold gavel next to the LIVE AUCTION title. */
function Gavel() {
  return (
    <svg className={styles.gavel} viewBox="0 0 64 64" aria-hidden>
      <defs>
        <linearGradient id="gav-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#f6e4a6" />
          <stop offset="1" stopColor="#c6962f" />
        </linearGradient>
      </defs>
      <g
        fill="url(#gav-g)"
        stroke="#7a5a18"
        strokeWidth="1.2"
        strokeLinejoin="round"
      >
        {/* mallet head */}
        <rect x="26" y="6" width="26" height="15" rx="3" transform="rotate(45 39 13.5)" />
        {/* handle */}
        <rect x="21" y="27" width="26" height="7" rx="3.5" transform="rotate(45 34 30.5)" />
        {/* base/block */}
        <rect x="8" y="52" width="30" height="7" rx="2" />
        <rect x="14" y="46" width="18" height="5" rx="1.5" />
      </g>
    </svg>
  );
}

/** Shield with a question mark — the "highest bidder" placeholder before any bid. */
function Shield() {
  return (
    <svg className={styles.shield} viewBox="0 0 48 56" aria-hidden>
      <defs>
        <linearGradient id="sh-g" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#1a3a72" />
          <stop offset="1" stopColor="#0a1f45" />
        </linearGradient>
      </defs>
      <path
        d="M24 2 L44 10 V26 C44 40 35 50 24 54 C13 50 4 40 4 26 V10 Z"
        fill="url(#sh-g)"
        stroke="#ecc766"
        strokeWidth="2"
      />
      <text
        x="24"
        y="36"
        textAnchor="middle"
        fontSize="26"
        fontWeight="800"
        fill="#ecc766"
        fontFamily="Barlow Condensed, sans-serif"
      >
        ?
      </text>
    </svg>
  );
}

/**
 * Read-only big-screen view for the venue projector. No login. A 16:9 stage
 * scales to fill the screen (container-query units), so it never scrolls:
 * branded top bar (league crest · LIVE AUCTION + gavel · LIVE | venue), a
 * full-width player profile with the portrait photo inside, a current-bid card,
 * a recently-sold feed under the profile, the live per-franchise purse board,
 * and the official-partners strip. Everything updates live via `useAuction`.
 */
export function AuctionDisplay({
  initial,
  sponsors = [],
}: {
  initial: AuctionSnapshot;
  sponsors?: DisplaySponsor[];
}) {
  const { data } = useAuction(initial);
  const { currentPlayer, state, result, currentBid, sealed, franchises, recentSales, settings } =
    data;
  const paused = state.status === "paused";
  // Denominator is the squad MAX — the most players a team can buy.
  const squadMax = settings.squadMax;

  // Bottom strip: official-partner logos (no tier labels), in display order.
  const STRIP_TIERS = [
    "Title",
    "Associate",
    "Style Partner",
    "Statistics Partner",
    "Healthcare Partner",
    "Media Partner",
  ];
  const stripSponsors = STRIP_TIERS.flatMap((tier) =>
    sponsors.filter((s) => s.tier === tier && s.logo_url),
  );

  // The team to highlight on the purse board: the winner if sold, else the
  // current highest bidder.
  const highlightId = result.franchise_id ?? currentBid.franchise_id;

  // Batting/bowling style + skill: the dedicated columns are empty (the v2 form
  // only collects grouped roles), so derive them from `roles`, preferring the DB
  // columns if a player ever has them set.
  const derived = deriveStyleFromRoles(currentPlayer?.roles);
  const skill = currentPlayer?.role || derived.skill || "—";
  const battingStyle = currentPlayer?.batting_style || derived.batting || "—";
  const bowlingStyle = currentPlayer?.bowling_style || derived.bowling || "—";

  return (
    <div className={styles.root}>
      <div className={styles.stage}>
        <img
          className={styles.bgimg}
          src={leagueConfig.logos.bigScreenBackground}
          alt=""
          aria-hidden
        />

        <div className={styles.frame}>
          {/* ---- Top bar ---- */}
          <header className={styles.topbar}>
            <div className={styles.brand}>
              <img
                className={styles.brandLogo}
                src={leagueConfig.logos.main}
                alt={site.shortName}
              />
              <span className={styles.brandDiv} />
              <div className={styles.brandTxt}>
                <span className={styles.brandName}>{site.shortName}</span>
                <span className={styles.brandSub}>{site.name}</span>
              </div>
            </div>

            <div className={styles.titleWrap}>
              <div className={styles.title}>
                <span className={`${styles.titleMain} ${styles.goldText}`}>
                  Live Auction
                </span>
                <span className={styles.titleSub}>
                  {site.season} – Live Player Auction
                </span>
              </div>
              <Gavel />
            </div>

            <div className={styles.livePill}>
              <span className={styles.dot} />
              Live
              <span className={styles.sep} />
              <span className={styles.venue}>{site.venue.name}</span>
            </div>
          </header>

          {/* ---- Middle: profile + current bid, sold feed under profile ---- */}
          <div className={styles.middle}>
            {currentPlayer ? (
              <section className={styles.profile}>
                <div className={styles.profilePhoto}>
                  {currentPlayer.jersey_number && (
                    <span className={styles.photoJersey}>#{currentPlayer.jersey_number}</span>
                  )}
                  <span className={styles.photoBlock}>On the block</span>
                  {currentPlayer.photo_url ? (
                    <img
                      className={styles.photoImg}
                      src={currentPlayer.photo_url}
                      alt={currentPlayer.full_name}
                    />
                  ) : (
                    <svg
                      viewBox="0 0 100 120"
                      preserveAspectRatio="xMidYMax meet"
                      className={styles.silh}
                      aria-hidden
                    >
                      <defs>
                        <linearGradient id="player-silh" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
                          <stop offset="1" stopColor="#ffffff" stopOpacity="0.06" />
                        </linearGradient>
                      </defs>
                      <circle cx="50" cy="34" r="20" fill="url(#player-silh)" />
                      <path
                        d="M15 120 C15 86 30 66 50 66 C70 66 85 86 85 120 Z"
                        fill="url(#player-silh)"
                      />
                    </svg>
                  )}
                </div>

                <div className={styles.profileBody}>
                  <span className={styles.profileEy}>Player Profile</span>
                  <h1 className={styles.profileName}>{currentPlayer.full_name}</h1>

                  <div className={styles.chips}>
                    {currentPlayer.assigned_category && (
                      <span className={`${styles.chip} ${styles.chipCat}`}>
                        {currentPlayer.assigned_category}
                      </span>
                    )}
                    {(currentPlayer.roles.length > 0
                      ? currentPlayer.roles
                      : currentPlayer.role
                        ? [currentPlayer.role]
                        : []
                    ).map((r) => (
                      <span key={r} className={styles.chip}>
                        {r}
                      </span>
                    ))}
                  </div>

                  <div className={styles.attrs}>
                    <div className={styles.attr}>
                      <span>Age</span>
                      <b>{currentPlayer.age ?? "—"}</b>
                    </div>
                    <div className={styles.attr}>
                      <span>Skill</span>
                      <b>{skill}</b>
                    </div>
                    <div className={styles.attr}>
                      <span>Batting Style</span>
                      <b>{battingStyle}</b>
                    </div>
                    <div className={styles.attr}>
                      <span>Bowling Style</span>
                      <b>{bowlingStyle}</b>
                    </div>
                  </div>

                  {currentPlayer.stats.length > 0 && (
                    <div className={styles.stats}>
                      {currentPlayer.stats.map((s) => (
                        <div key={s.label} className={styles.stat}>
                          <span>{s.label}</span>
                          <b>{s.value}</b>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            ) : (
              <section className={styles.waiting}>
                <span className={styles.waitingTitle}>
                  {state.status === "completed"
                    ? "Auction Complete"
                    : state.status === "setup"
                      ? "Auction Not Started"
                      : "Waiting for Next Player"}
                </span>
                {state.status !== "completed" && (
                  <span className={styles.waitingSub}>
                    The auctioneer will bring the next player up shortly.
                  </span>
                )}
              </section>
            )}

            {/* ---- Current bid / result card (right column) ---- */}
            {currentPlayer && <BidCard result={result} bid={currentBid} sealed={sealed} />}

            {/* ---- Recently sold feed (under profile) ---- */}
            <section className={styles.soldstrip}>
              <span className={styles.soldstripLbl}>Recently Sold</span>
              <div className={styles.soldstripFeed}>
                {recentSales.length === 0 ? (
                  <span className={styles.soldEmpty}>No sales yet</span>
                ) : (
                  recentSales.map((s, i) => {
                    const crest = crestFor(s.franchise_short_code);
                    return (
                      <div key={`${s.player_name}-${i}`} className={styles.sold}>
                        {crest && <img src={crest} alt="" aria-hidden />}
                        <div className={styles.soldTxt}>
                          <span className={styles.soldPlayer}>{s.player_name}</span>
                          <span className={styles.soldMeta}>
                            {(s.franchise_short_code ?? s.franchise_name) + " · 🪙 " + formatMoney(s.price)}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>

          {/* ---- Team purse board ---- */}
          <section className={styles.purse}>
            <div className={styles.purseHead}>
              <div className={styles.purseBanner}>
                <span className={styles.chev}>
                  <i /><i /><i />
                </span>
                Team Purse Board
                <span className={styles.chev}>
                  <i /><i /><i />
                </span>
              </div>
              <span className={styles.purseMeta}>
                {franchises.length} Teams – Remaining Purse – Squad to Max {squadMax}
              </span>
            </div>
            <div className={styles.pgrid}>
              {franchises.map((f) => {
                const crest = crestFor(f.short_code);
                const lead = f.id === highlightId;
                return (
                  <div
                    key={f.id}
                    className={`${styles.pcard} ${lead ? styles.pcardLead : ""}`}
                  >
                    <div className={styles.pcardTop}>
                      {crest && <img className={styles.pcardCrest} src={crest} alt="" aria-hidden />}
                      <span className={styles.pcardName}>{f.name}</span>
                    </div>
                    <div className={styles.pcardRow}>
                      <span className={styles.pcardPurse}>
                        🪙 {formatMoney(f.purse_remaining)}
                      </span>
                      <span className={styles.pcardSq}>
                        Squad {f.squadCount}/{squadMax}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* ---- Official partners strip: logos only (hidden until sponsors added) ---- */}
          {stripSponsors.length > 0 && (
            <section className={styles.sponsors}>
              <span className={styles.sponsorsLbl}>
                Official
                <br />
                Partners
              </span>
              <div className={styles.sponsorsRow}>
                {stripSponsors.map((s) => (
                  <span key={s.id} className={styles.sponPill}>
                    <img src={s.logo_url!} alt={s.name} />
                  </span>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Every closed bid, highest first, until the sale is recorded. */}
        {sealed?.status === "revealed" && result.status === null && (
          <ClosedBidReveal round={sealed} player={currentPlayer?.full_name ?? ""} />
        )}

        {/* Confetti + "SOLD!" celebration whenever a player is sold. */}
        <SoldCelebration result={result} />
      </div>

      {/* PAUSED overlay */}
      {paused && (
        <div className={styles.paused}>
          <span className={styles.pausedTitle}>Paused</span>
          <span className={styles.pausedSub}>The auction will resume shortly</span>
        </div>
      )}
    </div>
  );
}

/** Current-bid card: gold "CURRENT BID" tab, big value, and the highest bidder. */
function BidCard({
  result,
  bid,
  sealed,
}: {
  result: SaleResult;
  bid: CurrentBid;
  sealed: SealedRound | null;
}) {
  // SOLD
  if (result.status === "sold") {
    const crest = crestFor(result.franchise_short_code ?? null);
    return (
      <section className={`${styles.bidbar} ${styles.bidbarSold}`}>
        <span className={styles.bidbarTab}>Sold</span>
        <div className={styles.bidbarBody}>
          <span className={`${styles.bidbarVal} ${styles.bidbarValSold}`}>
            🪙 {formatMoney(result.amount)}
          </span>
          <div className={styles.bidderTeam}>
            {crest && <img src={crest} alt="" aria-hidden />}
            <span className={styles.bidderName}>{result.franchise_name ?? "—"}</span>
          </div>
        </div>
      </section>
    );
  }

  // UNSOLD
  if (result.status === "unsold") {
    return (
      <section className={`${styles.bidbar} ${styles.bidbarUnsold}`}>
        <span className={styles.bidbarTab}>Result</span>
        <div className={styles.bidbarBody}>
          <span className={`${styles.bidbarVal} ${styles.bidbarValUnsold}`}>Unsold</span>
        </div>
      </section>
    );
  }

  // CLOSED BIDS being submitted from the franchise portals
  if (sealed?.status === "open") {
    return (
      <section className={styles.bidbar}>
        <span className={styles.bidbarTab}>Closed Bids Open</span>
        <div className={styles.bidbarBody}>
          <span className={styles.bidderLbl}>
            {sealed.submitted.length === 0 ? "Waiting for bids" : "Bids received from"}
          </span>
          {sealed.submitted.length > 0 && (
            <div className={styles.submitted}>
              {sealed.submitted.map((f) => {
                const crest = crestFor(f.short_code);
                return crest ? (
                  <img key={f.id} src={crest} alt={f.name} />
                ) : (
                  <span key={f.id}>{f.short_code ?? f.name}</span>
                );
              })}
            </div>
          )}
          <span className={styles.bidderUnderline} />
          <span className={styles.bidderLbl}>
            🪙 {formatMoney(sealed.cap)}
            {sealed.max != null ? ` – ${formatMoney(sealed.max)}` : "+"}
          </span>
        </div>
      </section>
    );
  }

  // LIVE BID
  return (
    <section className={styles.bidbar}>
      <span className={styles.bidbarTab}>Current Bid</span>
      <div className={styles.bidbarBody}>
        <span className={styles.bidbarVal}>
          {bid.amount != null ? `🪙 ${formatMoney(bid.amount)}` : "—"}
        </span>
        {bid.amount != null ? (
          <div className={styles.bidder}>
            <div className={styles.bidderTeam}>
              {crestFor(bid.franchise_short_code ?? null) && (
                <img src={crestFor(bid.franchise_short_code ?? null)!} alt="" aria-hidden />
              )}
              <span className={styles.bidderName}>{bid.franchise_name ?? "—"}</span>
            </div>
          </div>
        ) : (
          <div className={styles.bidder}>
            <div className={styles.bidderPlaceholder}>
              <Shield />
              <span className={styles.bidderLbl}>Highest Bidder</span>
            </div>
            <span className={styles.bidderUnderline} />
          </div>
        )}
      </div>
    </section>
  );
}

/** Full-stage reveal of every closed bid, highest first. */
function ClosedBidReveal({ round, player }: { round: SealedRound; player: string }) {
  const top = round.bids[0]?.amount;
  return (
    <div className={styles.reveal}>
      <span className={styles.revealTitle}>
        {round.tie ? "It’s a Tie" : "Closed Bids Revealed"}
      </span>
      <span className={styles.revealSub}>
        {player}
        {round.tie && " · to be decided by toss or chit"}
      </span>
      <ol className={styles.revealGrid}>
        {round.bids.map((b) => {
          const crest = crestFor(b.franchise_short_code);
          return (
            <li
              key={b.franchise_id}
              className={`${styles.revealRow} ${b.amount === top ? styles.revealTop : ""}`}
            >
              {crest && <img src={crest} alt="" aria-hidden />}
              <span>{b.franchise_name}</span>
              <b>🪙 {formatMoney(b.amount)}</b>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
