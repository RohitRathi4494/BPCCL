/**
 * Server-only. Renders a per-player "Congratulations / SOLD" card as a PNG for
 * the WhatsApp selection message. Do NOT import into a Client Component.
 *
 * Built as TEMPLATE + OVERLAY: `assets/player-card-template.png` carries all the
 * static artwork (red stadium, laurels, CONGRATULATIONS, the gold shield frame,
 * the name ribbon, the SOLD-TO + WINNING-BID banners). This module composites
 * the four dynamic fields onto it:
 *   1. player photo  — masked to the shield interior (assets/shield-mask.png) and
 *                      composited behind the gold frame, with sharp;
 *   2. player name   — on the ribbon;
 *   3. team crest + name — in the SOLD-TO row;
 *   4. winning bid   — coin + amount in the WINNING-BID banner.
 * Text is rendered with next/og (satori) for crisp, bundled Barlow fonts.
 *
 * Remote images (photo from R2, crest from the site) are fetched and transcoded
 * to PNG with sharp first (satori can't decode WebP; serverless can't fs-read
 * /public). Local assets + fonts load from this module's folder via
 * import.meta.url so Next's tracer bundles them.
 *
 * Best-effort: a missing photo leaves the empty shield; callers wrap this in
 * try/catch so a render failure never blocks a sale notification.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import sharp, { type ResizeOptions } from "sharp";
import { FRANCHISE_META } from "@/lib/franchises";
import { getSiteUrl } from "@/lib/site";

export type SoldCardInput = {
  playerName: string;
  photoUrl?: string | null;
  /** Unused on this template (kept for caller compatibility). */
  category?: string | null;
  roleLine?: string | null;
  teamName: string;
  teamShortCode?: string | null;
  price: number;
  viaRtm?: boolean;
};

// Template canvas size.
const W = 1122;
const H = 1402;

// Measured zones (px, in the template's own coordinate space).
const SHIELD = { x: 291, y: 352, w: 539, h: 478 };
const NAME = { left: 165, top: 858, width: 792, height: 104 };
const CREST = { left: 158, top: 1052, width: 240, height: 120 };
const TEAM = { left: 452, top: 1056, width: 420, height: 112 };
const BID = { left: 492, top: 1210, width: 486, height: 90 };

const GOLD = "#f6cf5a";

// Read from the project tree (bundled on Vercel via outputFileTracingIncludes in
// next.config.ts). process.cwd() is the project root in both dev and the
// serverless runtime, and always reflects the current file (no stale bundler copy
// like import.meta.url can produce in the dev server).
function asset(file: string): Buffer {
  return readFileSync(join(process.cwd(), "lib/auction/assets", file));
}
function font(file: string): Buffer {
  return readFileSync(join(process.cwd(), "lib/auction/fonts", file));
}

/** Fetch a remote image and return PNG bytes (sharp-decoded), or null. */
async function fetchPng(url: string, resize?: ResizeOptions): Promise<Buffer | null> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    let pipe = sharp(Buffer.from(await res.arrayBuffer()));
    if (resize) pipe = pipe.resize(resize);
    return await pipe.png().toBuffer();
  } catch {
    return null;
  }
}

function toDataUri(png: Buffer): string {
  return `data:image/png;base64,${png.toString("base64")}`;
}

function formatMoney(n: number): string {
  return new Intl.NumberFormat("en-IN").format(n);
}

// Approx average glyph width as a fraction of font size for Barlow Condensed Bold
// uppercase (slightly conservative so text never overflows its box).
const CHAR_W = 0.52;

/** Greedy word-wrap into lines no wider than `maxChars`. */
function wrapWords(words: string[], maxChars: number): string[] {
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (t.length <= maxChars || !cur) cur = t;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Largest font (down to 20px) at which `text` wraps to fit boxW×boxH. */
function fitMultiline(
  text: string,
  boxW: number,
  boxH: number,
  maxFont: number,
  lineHeight = 1.02,
): { lines: string[]; fontSize: number } {
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const longest = Math.max(1, ...words.map((w) => w.length));
  for (let f = maxFont; f >= 20; f--) {
    const maxChars = Math.floor(boxW / (f * CHAR_W));
    if (longest > maxChars) continue; // a single word is too wide at this size
    const lines = wrapWords(words, maxChars);
    if (lines.length * f * lineHeight <= boxH) return { lines, fontSize: f };
  }
  const f = 20;
  const maxChars = Math.max(1, Math.floor(boxW / (f * CHAR_W)));
  return { lines: wrapWords(words, maxChars), fontSize: f };
}

/** Largest single-line font (<= maxFont, >= minFont) so `text` fits boxW. */
function fitSingleLine(text: string, boxW: number, maxFont: number, minFont = 40): number {
  const len = Math.max(1, text.length);
  return Math.max(minFont, Math.min(maxFont, Math.floor(boxW / (len * CHAR_W))));
}

/** Render the sold card and return the PNG bytes. */
export async function renderSoldCardPng(input: SoldCardInput): Promise<Buffer> {
  const site = getSiteUrl();
  const meta = input.teamShortCode
    ? FRANCHISE_META[input.teamShortCode.toUpperCase()]
    : undefined;

  const [photo, crestPng] = await Promise.all([
    input.photoUrl
      ? fetchPng(input.photoUrl, { width: SHIELD.w, height: SHIELD.h, fit: "cover", position: "top" })
      : Promise.resolve(null),
    meta?.logo ? fetchPng(`${site}${meta.logo}`, { width: 240, fit: "inside" }) : Promise.resolve(null),
  ]);

  // ---- sharp: composite the photo into the shield, behind the gold frame ----
  const template = asset("player-card-template.png");
  let base = template;
  if (photo) {
    const mask = asset("shield-mask.png");
    const photoOnCanvas = await sharp({
      create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([{ input: photo, left: SHIELD.x, top: SHIELD.y }])
      .png()
      .toBuffer();
    const photoMasked = await sharp(photoOnCanvas)
      .composite([{ input: mask, blend: "dest-in" }])
      .png()
      .toBuffer();
    base = await sharp(template).composite([{ input: photoMasked, left: 0, top: 0 }]).png().toBuffer();
  }
  const baseUri = toDataUri(base);
  const crestUri = crestPng ? toDataUri(crestPng) : null;

  const fonts = [
    { name: "Barlow Condensed", data: font("BarlowCondensed-Bold.ttf"), weight: 700 as const, style: "normal" as const },
    { name: "Barlow Condensed", data: font("BarlowCondensed-SemiBold.ttf"), weight: 600 as const, style: "normal" as const },
  ];

  const abs = (z: { left: number; top: number; width: number; height: number }) =>
    ({ position: "absolute" as const, left: z.left, top: z.top, width: z.width, height: z.height, display: "flex" as const });

  // Auto-fit the dynamic text so long names never overflow their banners.
  const nameFont = fitSingleLine(input.playerName, NAME.width - 24, 80, 44);
  const teamFit = fitMultiline(input.teamName, TEAM.width - 8, TEAM.height, 56);

  const element = (
    <div style={{ position: "relative", width: W, height: H, display: "flex" }}>
      {/* Base = template with the player photo composited into the shield */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={baseUri} alt="" width={W} height={H} style={{ position: "absolute", top: 0, left: 0 }} />

      {/* Player name — centered on the ribbon */}
      <div style={{ ...abs(NAME), alignItems: "center", justifyContent: "center" }}>
        <span
          style={{
            fontFamily: "Barlow Condensed",
            fontWeight: 700,
            fontSize: nameFont,
            letterSpacing: 1,
            color: "#ffffff",
            textTransform: "uppercase",
            textAlign: "center",
            lineHeight: 1,
            textShadow: "0 3px 10px rgba(0,0,0,0.45)",
            whiteSpace: "nowrap",
          }}
        >
          {input.playerName}
        </span>
      </div>

      {/* Team crest */}
      {crestUri && (
        <div style={{ ...abs(CREST), alignItems: "center", justifyContent: "center" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={crestUri} alt="" style={{ maxWidth: CREST.width, maxHeight: CREST.height, objectFit: "contain" }} />
        </div>
      )}

      {/* Team name — auto-fit to one or more lines */}
      <div style={{ ...abs(TEAM), flexDirection: "column", justifyContent: "center" }}>
        {teamFit.lines.map((ln, i) => (
          <span
            key={i}
            style={{
              fontFamily: "Barlow Condensed",
              fontWeight: 700,
              fontSize: teamFit.fontSize,
              lineHeight: 1.02,
              letterSpacing: 1,
              color: "#ffffff",
              textTransform: "uppercase",
            }}
          >
            {ln}
          </span>
        ))}
      </div>

      {/* Winning bid — coin + amount */}
      <div style={{ ...abs(BID), alignItems: "center", gap: 16 }}>
        <div
          style={{
            display: "flex",
            width: 58,
            height: 58,
            borderRadius: 999,
            background: "linear-gradient(135deg, #f8e6a6, #c6962f)",
            border: "2px solid rgba(255,255,255,0.5)",
            flex: "none",
          }}
        />
        <span
          style={{
            fontFamily: "Barlow Condensed",
            fontWeight: 700,
            fontSize: 92,
            lineHeight: 1,
            color: GOLD,
            textShadow: "0 3px 10px rgba(0,0,0,0.4)",
          }}
        >
          {formatMoney(input.price)}
        </span>
      </div>
    </div>
  );

  const res = new ImageResponse(element, { width: W, height: H, fonts });
  return Buffer.from(await res.arrayBuffer());
}
