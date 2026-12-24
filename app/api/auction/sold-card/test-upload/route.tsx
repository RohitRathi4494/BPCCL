/**
 * Staff-only diagnostic: runs the real sold-card pipeline end to end —
 * render (next/og + sharp) → upload to the public R2 bucket — and returns the
 * resulting public URL. Confirms the production card→R2 path works and yields a
 * real .png URL (with Content-Length, served by R2) to map/test in Pabbly,
 * WITHOUT marking a player sold or messaging anyone.
 *
 * Open it in a browser while logged into the admin portal:
 *   /api/auction/sold-card/test-upload
 *   /api/auction/sold-card/test-upload?email=you@example.com  (also sends the
 *                                       sold email with the card inline)
 */
import { createClient } from "@/lib/supabase/server";
import { renderSoldCardPng } from "@/lib/auction/sold-card";
import { uploadPublicObject, publicObjectUrl, publicStorageConfigured } from "@/lib/storage";
import { sendEmail, SOLD_CARD_CID } from "@/lib/email/send";
import { soldEmail } from "@/lib/email/templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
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

  const url = new URL(req.url);
  const q = url.searchParams;

  try {
    // Default to a REAL approved player (with a photo) so the diagnostic card
    // shows real data; override any field via query params.
    let name = q.get("name");
    let photoUrl = q.get("photo");
    let category = q.get("category");
    if (!name) {
      const { data: player } = await supabase
        .from("players")
        .select("full_name, photo_url, assigned_category")
        .eq("status", "approved")
        .not("photo_url", "is", null)
        .order("full_name", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (player) {
        name = player.full_name;
        photoUrl = player.photo_url;
        category = player.assigned_category;
      }
    }

    const png = await renderSoldCardPng({
      playerName: name ?? "Test Player",
      photoUrl,
      category,
      teamName: q.get("team_name") ?? "Delhi Falcons",
      teamShortCode: q.get("team") ?? "DF",
      price: Number(q.get("price") ?? "225000"),
    });
    const key = "auction-cards/_diagnostic.png";
    await uploadPublicObject({ key, bytes: png, contentType: "image/png" });

    // Optional: send the real sold email (card embedded inline) to a test address.
    let emailResult: unknown;
    const emailTo = q.get("email");
    if (emailTo) {
      const mail = soldEmail(name ?? "Test Player", q.get("team_name") ?? "Delhi Falcons", SOLD_CARD_CID);
      emailResult = await sendEmail({
        to: emailTo,
        subject: mail.subject,
        html: mail.html,
        attachments: [{ filename: "sold-card.png", content: png, cid: SOLD_CARD_CID }],
      });
    }

    return Response.json({
      ok: true,
      player: name,
      hasPhoto: Boolean(photoUrl),
      bytes: png.byteLength,
      url: publicObjectUrl(key),
      ...(emailTo ? { emailTo, emailResult } : {}),
    });
  } catch (e) {
    return Response.json({ ok: false, error: String(e instanceof Error ? e.message : e) }, { status: 500 });
  }
}
