/**
 * Staff-only diagnostic: runs the real sold-card pipeline end to end —
 * render (next/og + sharp) → upload to the public R2 bucket — and returns the
 * resulting public URL. Confirms the production card→R2 path works and yields a
 * real .png URL (with Content-Length, served by R2) to map/test in Pabbly,
 * WITHOUT marking a player sold or messaging anyone.
 *
 * Open it in a browser while logged into the admin portal:
 *   /api/auction/sold-card/test-upload
 */
import { createClient } from "@/lib/supabase/server";
import { renderSoldCardPng } from "@/lib/auction/sold-card";
import { uploadPublicObject, publicObjectUrl, publicStorageConfigured } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: isStaff } = await supabase.rpc("is_auction_staff");
  if (!isStaff) {
    return Response.json({ ok: false, error: "Not authorised (auction staff only)" }, { status: 403 });
  }

  if (!publicStorageConfigured()) {
    return Response.json(
      { ok: false, error: "Public R2 bucket is not configured (R2_PUBLIC_BUCKET / R2_PUBLIC_URL)." },
      { status: 500 },
    );
  }

  try {
    const png = await renderSoldCardPng({
      playerName: "Test Player",
      photoUrl: null,
      category: "Category B",
      teamName: "Delhi Falcons",
      teamShortCode: "DF",
      price: 225000,
    });
    const key = "auction-cards/_diagnostic.png";
    await uploadPublicObject({ key, bytes: png, contentType: "image/png" });
    return Response.json({ ok: true, bytes: png.byteLength, url: publicObjectUrl(key) });
  } catch (e) {
    return Response.json({ ok: false, error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}
