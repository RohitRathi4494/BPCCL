"use client";

/* eslint-disable @next/next/no-img-element */
// Plain <img>: sized in container-query units, like the main big screen.

import { Fragment } from "react";
import { useAuction } from "@/lib/auction/use-auction";
import { formatMoney, type AuctionSnapshot } from "@/lib/auction/snapshot";
import { FRANCHISE_META, initialsOf } from "@/lib/franchises";
import { site } from "@/lib/site";
import { leagueConfig } from "@/lib/league.config";
import styles from "./auction-board.module.css";

type Sale = AuctionSnapshot["recentSales"][number];

function Crest({ code, name }: { code: string | null; name: string }) {
  const logo = code ? FRANCHISE_META[code.toUpperCase()]?.logo : null;
  return logo ? (
    <img className={styles.crest} src={logo} alt="" aria-hidden />
  ) : (
    <span className={styles.crestText}>{code ?? initialsOf(name)}</span>
  );
}

/** Rows that fit in a column (matches the CSS); fewer than this stay still. */
const VISIBLE_ROWS = 5;
/** Scroll speed: how long one row takes to move up by its own height. */
const SECONDS_PER_ROW = 4;

/**
 * Seamless bottom-to-top scroller. The rows are rendered twice and the track
 * slides up by exactly half its height, so the loop has no visible jump. All
 * rows are the same height, so the speed is constant whatever the length.
 */
function ScrollColumn({
  label,
  rows,
  children,
}: {
  label: string;
  rows: number;
  children: React.ReactNode;
}) {
  const scrolls = rows > VISIBLE_ROWS;
  return (
    <section className={styles.column}>
      <h2 className={styles.columnLabel}>{label}</h2>
      <div className={styles.columnWindow}>
        <div
          className={scrolls ? styles.track : undefined}
          style={scrolls ? { animationDuration: `${rows * SECONDS_PER_ROW}s` } : undefined}
        >
          <div>{children}</div>
          {scrolls && <div aria-hidden>{children}</div>}
        </div>
      </div>
    </section>
  );
}

function Photo({ sale, className }: { sale: Sale; className: string }) {
  return (
    <div className={className}>
      {sale.photo_url ? (
        <img src={sale.photo_url} alt="" aria-hidden />
      ) : (
        <span>{initialsOf(sale.player_name)}</span>
      )}
    </div>
  );
}

/**
 * Second venue screen (`/auction/board`), shown beside `/auction/display`:
 * recent sales up top, then two slow upward-scrolling columns: every team's live
 * purse + player count (left) and the players each team has bought (right). Read-only, no login.
 */
export function AuctionBoard({ initial }: { initial: AuctionSnapshot }) {
  const { data } = useAuction(initial);
  const { franchises, recentSales, settings } = data;
  const [latest, ...earlier] = recentSales;
  const buyers = franchises.filter((f) => f.boughtCount > 0);
  const totalBought = franchises.reduce((n, f) => n + f.boughtCount, 0);

  return (
    <div className={styles.root}>
      <div className={styles.stage}>
        <img
          className={styles.bg}
          src={leagueConfig.logos.bigScreenBackground}
          alt=""
          aria-hidden
        />
        <div className={styles.frame}>
          <header className={styles.top}>
            <img className={styles.logo} src={leagueConfig.logos.main} alt={site.shortName} />
            <h1 className={styles.title}>Recently Sold</h1>
            <span className={styles.total}>
              <b>{totalBought}</b> players sold
            </span>
          </header>

          {latest ? (
            <div className={styles.sales}>
              <section key={latest.player_id} className={styles.latest}>
                <Photo sale={latest} className={styles.latestPhoto} />
                <div className={styles.latestBody}>
                  <span className={styles.tag}>Latest sale</span>
                  <span className={styles.latestName}>{latest.player_name}</span>
                  {latest.category && (
                    <span className={styles.category}>{latest.category}</span>
                  )}
                  <span className={styles.latestPrice}>🪙 {formatMoney(latest.price)}</span>
                  <span className={styles.latestTeam}>
                    <Crest code={latest.franchise_short_code} name={latest.franchise_name} />
                    {latest.franchise_name}
                  </span>
                </div>
              </section>
              <ol className={styles.earlier}>
                {earlier.slice(0, 4).map((s) => (
                  <li key={s.player_id} className={styles.row}>
                    <Photo sale={s} className={styles.rowPhoto} />
                    <span className={styles.rowText}>
                      <b>{s.player_name}</b>
                      <span>{s.franchise_name}</span>
                    </span>
                    <span className={styles.rowPrice}>🪙 {formatMoney(s.price)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ) : (
            <div className={styles.empty}>
              <span>No sales yet</span>
              <small>Players will appear here as soon as they are sold.</small>
            </div>
          )}

          <div className={styles.columns}>
            <ScrollColumn label="Team purse" rows={franchises.length}>
              {franchises.map((f) => (
                <div key={f.id} className={styles.item}>
                  <Crest code={f.short_code} name={f.name} />
                  <b>{f.name}</b>
                  <span>
                    Bought {f.boughtCount} · Squad {f.squadCount}/{settings.squadMax}
                  </span>
                  <em>🪙 {formatMoney(f.purse_remaining)}</em>
                </div>
              ))}
            </ScrollColumn>

            <ScrollColumn label="Players bought" rows={buyers.length + totalBought}>
              {buyers.length === 0 && (
                <div className={styles.item}>
                  <span>No players bought yet</span>
                </div>
              )}
              {buyers.map((f) => (
                <Fragment key={f.id}>
                  <div className={`${styles.item} ${styles.teamHead}`}>
                    <Crest code={f.short_code} name={f.name} />
                    <b>{f.name}</b>
                    <span>{f.boughtCount} bought</span>
                  </div>
                  {f.squad
                    .filter((s) => s.acquisition_type === "auction")
                    .map((s) => (
                      <div key={s.player_id} className={styles.item}>
                        <b>{s.full_name}</b>
                        <span>{s.category}</span>
                        <em>🪙 {formatMoney(s.price)}</em>
                      </div>
                    ))}
                </Fragment>
              ))}
            </ScrollColumn>
          </div>
        </div>
      </div>
    </div>
  );
}
