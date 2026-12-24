/**
 * Server-only. Renders a per-player "SOLD" card as a PNG (1080×1350) for the
 * WhatsApp selection message. Do NOT import into a Client Component.
 *
 * Layout + text are rendered with `next/og` (satori); images are fetched over
 * HTTP from the public site/R2 and transcoded to PNG with sharp first, because
 * satori does not decode WebP (player photos and crests are WebP) and serverless
 * functions on Vercel can't fs-read files under /public. Barlow fonts are read
 * from this module's own folder via import.meta.url, so Next's file tracer
 * bundles them into the serverless function.
 *
 * Best-effort by design: any missing image degrades gracefully (silhouette /
 * initials), and callers wrap this in try/catch so a render failure never blocks
 * a sale notification.
 */
import { readFileSync } from "node:fs";
import { ImageResponse } from "next/og";
import sharp from "sharp";
import { FRANCHISE_META } from "@/lib/franchises";
import { getSiteUrl } from "@/lib/site";

export type SoldCardInput = {
  playerName: string;
  photoUrl?: string | null;
  category?: string | null;
  /** e.g. "Right Hand Batsman · All Rounder" */
  roleLine?: string | null;
  teamName: string;
  teamShortCode?: string | null;
  price: number;
  viaRtm?: boolean;
};

const WIDTH = 1080;
const HEIGHT = 1350;

const NAVY = "#071734";
const NAVY_PANEL = "rgba(10, 30, 66, 0.72)";
const GOLD = "#ecc766";
const GOLD_HI = "#f6e4a6";
const GOLD_DEEP = "#c6962f";
const INK = "#f3f7ff";
const MUTED = "#9fb4d6";

function font(file: string): Buffer {
  return readFileSync(new URL(`./fonts/${file}`, import.meta.url));
}

/** Fetch an image (any format) and return a PNG data URI, or null on failure. */
async function toPngDataUri(
  url: string,
  opts: { width: number; height?: number; fit?: "cover" | "contain" },
): Promise<string | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const input = Buffer.from(await res.arrayBuffer());
    const pipeline = sharp(input).resize({
      width: opts.width,
      height: opts.height,
      fit: opts.fit ?? "cover",
      withoutEnlargement: false,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    });
    const out = await pipeline.png().toBuffer();
    return `data:image/png;base64,${out.toString("base64")}`;
  } catch {
    return null;
  }
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

function formatMoney(n: number): string {
  return new Intl.NumberFormat("en-IN").format(n);
}

/** Render the sold card and return the PNG bytes. */
export async function renderSoldCardPng(input: SoldCardInput): Promise<Buffer> {
  const site = getSiteUrl();
  const meta = input.teamShortCode
    ? FRANCHISE_META[input.teamShortCode.toUpperCase()]
    : undefined;
  const accent = meta?.accent ?? GOLD;

  const [bg, logo, photo, crest] = await Promise.all([
    toPngDataUri(`${site}/auction-bg.png`, { width: WIDTH, height: HEIGHT, fit: "cover" }),
    toPngDataUri(`${site}/brand/bpccl-logo.png`, { width: 120, fit: "contain" }),
    input.photoUrl
      ? toPngDataUri(input.photoUrl, { width: 760, height: 760, fit: "cover" })
      : Promise.resolve(null),
    meta?.logo
      ? toPngDataUri(`${site}${meta.logo}`, { width: 120, fit: "contain" })
      : Promise.resolve(null),
  ]);

  const fonts = [
    { name: "Barlow Condensed", data: font("BarlowCondensed-Bold.ttf"), weight: 700 as const, style: "normal" as const },
    { name: "Barlow Condensed", data: font("BarlowCondensed-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
    { name: "Barlow", data: font("Barlow-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
    { name: "Barlow", data: font("Barlow-Regular.ttf"), weight: 400 as const, style: "normal" as const },
  ];

  const element = (
    <div
      style={{
        width: WIDTH,
        height: HEIGHT,
        display: "flex",
        flexDirection: "column",
        position: "relative",
        backgroundColor: NAVY,
        fontFamily: "Barlow",
        color: INK,
      }}
    >
      {/* Background */}
      {bg && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={bg}
          alt=""
          width={WIDTH}
          height={HEIGHT}
          style={{ position: "absolute", top: 0, left: 0, width: WIDTH, height: HEIGHT, objectFit: "cover" }}
        />
      )}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: WIDTH,
          height: HEIGHT,
          background:
            "linear-gradient(180deg, rgba(4,12,31,0.55) 0%, rgba(4,12,31,0.2) 38%, rgba(4,12,31,0.82) 100%)",
          display: "flex",
        }}
      />

      {/* Content */}
      <div
        style={{
          position: "relative",
          display: "flex",
          flexDirection: "column",
          width: WIDTH,
          height: HEIGHT,
          padding: "56px 64px",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
            {logo && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logo} alt="" width={84} height={84} style={{ objectFit: "contain" }} />
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontFamily: "Barlow Condensed", fontWeight: 700, fontSize: 40, letterSpacing: 2, lineHeight: 1 }}>
                BPCCL
              </span>
              <span style={{ fontSize: 18, letterSpacing: 3, color: MUTED, textTransform: "uppercase" }}>
                Season 1 Player Auction
              </span>
            </div>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              fontFamily: "Barlow Condensed",
              fontWeight: 700,
              fontSize: 30,
              letterSpacing: 4,
              color: NAVY,
              background: `linear-gradient(180deg, ${GOLD_HI}, ${GOLD})`,
              padding: "10px 26px",
              borderRadius: 999,
            }}
          >
            {input.viaRtm ? "SOLD · RTM" : "SOLD"}
          </div>
        </div>

        {/* Player photo */}
        <div
          style={{
            display: "flex",
            marginTop: 40,
            alignSelf: "center",
            width: 620,
            height: 620,
            borderRadius: 28,
            border: `4px solid ${GOLD}`,
            overflow: "hidden",
            backgroundColor: NAVY_PANEL,
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 24px 60px rgba(0,0,0,0.5)",
          }}
        >
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="" width={620} height={620} style={{ objectFit: "cover" }} />
          ) : (
            <span style={{ fontFamily: "Barlow Condensed", fontWeight: 700, fontSize: 220, color: GOLD }}>
              {initials(input.playerName)}
            </span>
          )}
        </div>

        {/* Name */}
        <span
          style={{
            display: "flex",
            marginTop: 34,
            fontFamily: "Barlow Condensed",
            fontWeight: 700,
            fontSize: 92,
            lineHeight: 0.95,
            letterSpacing: 1,
            color: "#ffffff",
            textTransform: "uppercase",
          }}
        >
          {input.playerName}
        </span>

        {/* Category + role */}
        <div style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 14 }}>
          {input.category && (
            <span
              style={{
                display: "flex",
                fontFamily: "Barlow Condensed",
                fontWeight: 700,
                fontSize: 26,
                letterSpacing: 2,
                color: NAVY,
                background: `linear-gradient(180deg, ${GOLD_HI}, ${GOLD})`,
                padding: "6px 18px",
                borderRadius: 999,
                textTransform: "uppercase",
              }}
            >
              {input.category}
            </span>
          )}
          {input.roleLine && (
            <span style={{ display: "flex", fontSize: 26, color: MUTED, letterSpacing: 1 }}>
              {input.roleLine}
            </span>
          )}
        </div>

        {/* Spacer */}
        <div style={{ display: "flex", flex: 1 }} />

        {/* Footer: team + price */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "26px 30px",
            borderRadius: 22,
            border: `1px solid ${GOLD}`,
            backgroundColor: "rgba(6,18,44,0.82)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
            {crest ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={crest} alt="" width={96} height={96} style={{ objectFit: "contain" }} />
            ) : (
              <div
                style={{
                  display: "flex",
                  width: 96,
                  height: 96,
                  borderRadius: 16,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: accent,
                  fontFamily: "Barlow Condensed",
                  fontWeight: 700,
                  fontSize: 40,
                  color: "#ffffff",
                }}
              >
                {input.teamShortCode ?? initials(input.teamName)}
              </div>
            )}
            <div style={{ display: "flex", flexDirection: "column" }}>
              <span style={{ fontSize: 22, letterSpacing: 3, color: MUTED, textTransform: "uppercase" }}>
                Sold to
              </span>
              <span
                style={{
                  fontFamily: "Barlow Condensed",
                  fontWeight: 700,
                  fontSize: 46,
                  lineHeight: 1,
                  color: "#ffffff",
                  textTransform: "uppercase",
                }}
              >
                {input.teamName}
              </span>
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
            <span style={{ fontSize: 22, letterSpacing: 3, color: MUTED, textTransform: "uppercase" }}>
              Winning Bid
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  display: "flex",
                  width: 40,
                  height: 40,
                  borderRadius: 999,
                  background: `linear-gradient(135deg, ${GOLD_HI}, ${GOLD_DEEP})`,
                  border: "2px solid rgba(255,255,255,0.45)",
                }}
              />
              <span
                style={{
                  fontFamily: "Barlow Condensed",
                  fontWeight: 700,
                  fontSize: 66,
                  lineHeight: 1,
                  color: GOLD,
                }}
              >
                {formatMoney(input.price)}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const res = new ImageResponse(element, { width: WIDTH, height: HEIGHT, fonts });
  return Buffer.from(await res.arrayBuffer());
}
