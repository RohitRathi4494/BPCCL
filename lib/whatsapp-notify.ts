/**
 * Server-only. Do NOT import into a Client Component — it uses the service-role
 * Supabase client. This is a plain server module (NOT a "use server" action
 * file) so its functions are never exposed as client-callable endpoints; the
 * auction path reaches it through a guarded server action instead.
 *
 * Wraps `sendWhatsAppEvent` (lib/whatsapp.ts → Pabbly) with:
 *   • de-duplication   — using the whatsapp_log table, so a player never gets
 *                        the same registration message twice (e.g. on a re-save,
 *                        a retry, or a double submit);
 *   • logging          — every attempt is recorded (success or failure);
 *   • category cleanup  — the approved template says "Category {{2}}", so the
 *                        stored "Category A" is reduced to "A" before sending.
 *
 * Every function is best-effort and never throws — a WhatsApp/Pabbly failure must
 * never block or roll back a registration, approval, rejection or auction sale.
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { sendWhatsAppEvent } from "@/lib/whatsapp";
import { sendEmail, SOLD_CARD_CID } from "@/lib/email/send";
import { soldEmail } from "@/lib/email/templates";
import { renderSoldCardPng } from "@/lib/auction/sold-card";
import { uploadPublicObject, publicObjectUrl } from "@/lib/storage";

type RegistrationEvent =
  | "registration_received"
  | "registration_approved"
  | "registration_rejected";

type RegistrationEventData = {
  /** Known for approved/rejected (we have the row id). */
  playerId?: string;
  /** Known for registration_received — the player id is looked up from this. */
  registrationCode?: string;
  phone: string;
  name?: string | null;
  /** registration_approved only — "Category A" is reduced to "A". */
  category?: string | null;
  /** registration_rejected only. */
  reason?: string | null;
};

/** "Category A" → "A"; "Icon" → "Icon". The template already prints "Category". */
function stripCategoryPrefix(value: string): string {
  return value.replace(/^category\s+/i, "").trim();
}

/**
 * Fire a registration-lifecycle WhatsApp event (received / approved / rejected),
 * de-duplicated per (player, event) and logged. Best-effort; never throws.
 */
export async function sendRegistrationEvent(
  event: RegistrationEvent,
  data: RegistrationEventData,
): Promise<void> {
  try {
    const admin = createAdminClient();

    // Resolve the player id (registration_received only knows the code).
    let playerId = data.playerId ?? null;
    if (!playerId && data.registrationCode) {
      const { data: row } = await admin
        .from("players")
        .select("id")
        .eq("registration_code", data.registrationCode)
        .maybeSingle();
      playerId = row?.id ?? null;
    }

    // Dedup: skip if this player already got a SUCCESSFUL send for this event.
    if (playerId) {
      const { data: existing } = await admin
        .from("whatsapp_log")
        .select("id")
        .eq("player_id", playerId)
        .eq("event", event)
        .eq("success", true)
        .limit(1)
        .maybeSingle();
      if (existing) return;
    }

    const category =
      event === "registration_approved" && data.category
        ? stripCategoryPrefix(data.category)
        : undefined;

    const ok = await sendWhatsAppEvent(event, {
      phone: data.phone,
      name: data.name ?? undefined,
      category,
      reason: data.reason ?? undefined,
    });

    await admin
      .from("whatsapp_log")
      .insert({ player_id: playerId, event, success: ok });
  } catch (e) {
    console.error(`[whatsapp-notify] ${event} failed:`, e);
  }
}

/**
 * Fire the auction_sold WhatsApp event for a player, once per sale. A re-sale
 * after an undo IS notified again (its squad_members row has a newer timestamp),
 * but the same sale is never notified twice (page refresh / double click).
 * Best-effort; never throws. Call ONLY from a staff-gated server action.
 */
export async function notifyPlayerSold(playerId: string): Promise<void> {
  try {
    const admin = createAdminClient();

    // The sale record — most recent auction acquisition for this player.
    const { data: sale } = await admin
      .from("squad_members")
      .select("created_at, franchise_id, price")
      .eq("player_id", playerId)
      .eq("acquisition_type", "auction")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!sale) return; // not actually sold via the auction

    // Dedup per sale: a successful auction_sold logged AT/AFTER this sale's
    // timestamp means we've already notified THIS sale. A fresh sale after undo
    // has a newer created_at, so the earlier log won't block it.
    const { data: existing } = await admin
      .from("whatsapp_log")
      .select("id")
      .eq("player_id", playerId)
      .eq("event", "auction_sold")
      .eq("success", true)
      .gte("created_at", sale.created_at)
      .limit(1)
      .maybeSingle();
    if (existing) return;

    const { data: player } = await admin
      .from("players")
      .select("full_name, phone, email, photo_url, assigned_category, roles, role")
      .eq("id", playerId)
      .maybeSingle();
    if (!player) return;

    // Buying franchise name + short code, for the WhatsApp/email body + card.
    let teamName: string | null = null;
    let teamShortCode: string | null = null;
    if (sale.franchise_id) {
      const { data: fr } = await admin
        .from("franchises")
        .select("name, short_code")
        .eq("id", sale.franchise_id)
        .maybeSingle();
      teamName = fr?.name ?? null;
      teamShortCode = fr?.short_code ?? null;
    }

    // Generate the "SOLD" card once — reused for the inline email image AND the
    // R2-hosted WhatsApp image. Best-effort: if it can't be built, the email
    // and WhatsApp still send without it.
    let cardPng: Buffer | undefined;
    try {
      const roleLine = (
        player.roles && player.roles.length
          ? player.roles
          : player.role
            ? [player.role]
            : []
      ).join(" · ");
      cardPng = await renderSoldCardPng({
        playerName: player.full_name,
        photoUrl: player.photo_url,
        category: player.assigned_category,
        roleLine: roleLine || null,
        teamName: teamName ?? "—",
        teamShortCode,
        price: sale.price ?? 0,
      });
    } catch (e) {
      console.error("[whatsapp-notify] sold card render:", e);
    }

    // Host the card on R2 for the WhatsApp image (best-effort; email doesn't
    // depend on this — it embeds the card inline).
    let imageUrl: string | undefined;
    if (cardPng) {
      try {
        const key = `auction-cards/${playerId}-${new Date(sale.created_at).getTime()}.png`;
        await uploadPublicObject({ key, bytes: cardPng, contentType: "image/png" });
        imageUrl = publicObjectUrl(key);
      } catch (e) {
        console.error("[whatsapp-notify] sold card upload:", e);
      }
    }

    // Branded email with the card embedded inline — best effort, independent of
    // the WhatsApp send.
    if (player.email) {
      try {
        const mail = soldEmail(player.full_name, teamName, cardPng ? SOLD_CARD_CID : undefined);
        await sendEmail({
          to: player.email,
          subject: mail.subject,
          html: mail.html,
          attachments: cardPng
            ? [{ filename: "sold-card.png", content: cardPng, cid: SOLD_CARD_CID }]
            : undefined,
        });
      } catch (e) {
        console.error("[whatsapp-notify] sold email:", e);
      }
    }

    // WhatsApp via Pabbly (needs a valid phone).
    let ok = false;
    if (player.phone) {
      ok = await sendWhatsAppEvent("auction_sold", {
        phone: player.phone,
        name: player.full_name,
        team: teamName ?? undefined,
        bid: sale.price ?? undefined,
        image_url: imageUrl,
      });
    }

    await admin
      .from("whatsapp_log")
      .insert({ player_id: playerId, event: "auction_sold", success: ok });
  } catch (e) {
    console.error("[whatsapp-notify] auction_sold failed:", e);
  }
}
