"use client";

/* eslint-disable @next/next/no-img-element */
// Plain <img>: sized in container-query units, like the main big screen.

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

/**
 * Seamless right-to-left marquee. The content is rendered twice and the track
 * slides by exactly half its width, so the loop has no visible jump. Speed is
 * constant whatever the length: `seconds` scales with the amount of content.
 */
function Marquee({
  label,
  seconds,
  children,
}: {
  label: string;
  seconds: number;
  children: React.ReactNode;
}) {
  return (
    <section className={styles.marquee}>
      <h2 className={styles.marqueeLabel}>{label}</h2>
      <div className={styles.marqueeWindow}>
        <div className={styles.track} style={{ animationDuration: `${seconds}s` }}>
          <div className={styles.half}>{children}</div>
          <div className={styles.half} aria-hidden>
            {children}
          </div>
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
 * recent sales up top, then two marquees with every team's live purse + player
 * count, and the players each team has bought. Read-only, no login.
 */
export function AuctionBoard({ initial }: { initial: AuctionSnapshot }) {
  const { data } = useAuction(initial);
  const { franchises, recentSales, settings } = data;
  const [latest, ...earlier] = recentSales;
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
                {earlier.slice(0, 6).map((s) => (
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

          <Marquee label="Team purse" seconds={franchises.length * 5}>
            {franchises.map((f) => (
              <span key={f.id} className={styles.item}>
                <Crest code={f.short_code} name={f.name} />
                <b>{f.name}</b>
                <em>🪙 {formatMoney(f.purse_remaining)}</em>
                <span>
                  Bought {f.boughtCount} · Squad {f.squadCount}/{settings.squadMax}
                </span>
              </span>
            ))}
          </Marquee>

          <Marquee
            label="Players bought"
            seconds={franchises.length * 3 + totalBought * 3.5}
          >
            {franchises.map((f) => (
              <span key={f.id} className={styles.item}>
                <Crest code={f.short_code} name={f.name} />
                <b>{f.short_code ?? f.name}</b>
                {f.boughtCount === 0 ? (
                  <span>No players bought yet</span>
                ) : (
                  f.squad
                    .filter((s) => s.acquisition_type === "auction")
                    .map((s) => (
                      <span key={s.player_id}>
                        {s.full_name} <em>{formatMoney(s.price)}</em>
                      </span>
                    ))
                )}
              </span>
            ))}
          </Marquee>
        </div>
      </div>
    </div>
  );
}
