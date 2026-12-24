/**
 * Design-preview for the WhatsApp sold card. Renders the card with SAMPLE data
 * (no DB, no personal data) so the artwork can be reviewed in a browser:
 *   /api/auction/sold-card/preview
 *   /api/auction/sold-card/preview?team=MS&category=Category%20B&rtm=1
 *
 * The real per-sale card is generated server-side in notifyPlayerSold(); this
 * route is purely for iterating on the design.
 */
import { renderSoldCardPng } from "@/lib/auction/sold-card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const png = await renderSoldCardPng({
    playerName: url.searchParams.get("name") ?? "Abhay Mayer",
    photoUrl: url.searchParams.get("photo"),
    category: url.searchParams.get("category") ?? "Category B",
    roleLine: url.searchParams.get("role") ?? "Right Hand Batsman · All Rounder",
    teamName: url.searchParams.get("team_name") ?? "Mumbai Spartans",
    teamShortCode: url.searchParams.get("team") ?? "MS",
    price: Number(url.searchParams.get("price") ?? "175000"),
    viaRtm: url.searchParams.get("rtm") === "1",
  });

  // Set Content-Length explicitly: some media fetchers (e.g. WhatsApp via
  // Chatflow) reject a media URL that streams without it. Also allow caching so
  // the full response is buffered with a known length rather than chunked.
  return new Response(new Uint8Array(png), {
    headers: {
      "content-type": "image/png",
      "content-length": String(png.byteLength),
      "cache-control": "public, max-age=3600",
    },
  });
}
