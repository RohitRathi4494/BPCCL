"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { franchiseSlug } from "@/lib/franchises";
import { PHOTO_MIME_TYPES } from "@/lib/registration";
import { uploadPublicPhoto } from "@/lib/storage";

export type FranchiseState = { error?: string; ok?: boolean };

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Verify the caller is a signed-in admin (returns null if OK, else an error). */
async function ensureAdmin(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return "Your session expired — please sign in again.";
  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile || profile.role !== "admin") return "Admins only.";
  return null;
}

/** Rename a franchise / set its short code (admin, RLS-enforced). */
export async function updateFranchise(
  _prev: FranchiseState,
  formData: FormData,
): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const id = String(formData.get("franchise_id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid franchise." };
  const name = String(formData.get("name") ?? "").trim();
  const short_code = String(formData.get("short_code") ?? "").trim() || null;
  if (!name) return { error: "Franchise name is required." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("franchises")
    .update({ name, short_code })
    .eq("id", id);
  if (error) {
    console.error("updateFranchise:", error.message);
    return { error: "Could not save the franchise. Please try again." };
  }
  revalidatePath("/admin/franchises");
  // The name/short code is shown on the public squads page and the fixtures
  // schedule + points table, both now statically rendered (ISR) — refresh them.
  revalidatePath("/franchises");
  revalidatePath("/fixtures");
  return { ok: true };
}

/**
 * Create (or update) the login for a franchise owner and link it to the
 * franchise. Uses the service-role admin client, so SUPABASE_SERVICE_ROLE_KEY
 * must be set. Re-using an existing email resets its password + re-links it.
 */
export async function setFranchiseOwnerLogin(
  _prev: FranchiseState,
  formData: FormData,
): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return {
      error:
        "Set SUPABASE_SERVICE_ROLE_KEY in the environment to create owner logins.",
    };
  }

  const franchiseId = String(formData.get("franchise_id") ?? "");
  if (!UUID_RE.test(franchiseId)) return { error: "Invalid franchise." };
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!EMAIL_RE.test(email)) return { error: "Enter a valid email." };
  if (password.length < 8)
    return { error: "Password must be at least 8 characters." };

  const admin = createAdminClient();

  // Create the auth user, or find + re-password an existing one.
  let userId: string | undefined;
  const { data: created, error: createErr } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (createErr) {
    if (/registered|already|exists/i.test(createErr.message)) {
      const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
      const found = list?.users.find(
        (u) => u.email?.toLowerCase() === email,
      );
      if (!found) return { error: "That email exists but couldn't be found." };
      userId = found.id;
      await admin.auth.admin.updateUserById(userId, { password });
    } else {
      console.error("createUser:", createErr.message);
      return { error: "Could not create the login. Please try again." };
    }
  } else {
    userId = created?.user?.id;
  }
  if (!userId) return { error: "Could not resolve the user account." };

  // Link the profile to the franchise as its owner.
  const { error: profErr } = await admin.from("profiles").upsert({
    id: userId,
    role: "franchise_owner",
    franchise_id: franchiseId,
  });
  if (profErr) {
    console.error("link profile:", profErr.message);
    return { error: "Login created but linking failed. Please try again." };
  }

  revalidatePath("/admin/franchises");
  return { ok: true };
}

/** Limits match the CHECK constraints in 20261229020000_franchise_pages.sql. */
const DESCRIPTION_MAX = 1000;
const BIO_MAX = 300;
/** The browser compresses to ~200 KB; Server Actions reject bodies over 1 MB. */
const OWNER_PHOTO_MAX_BYTES = 900_000;

type OwnerRef =
  | { conflict: "player_id"; row: { player_id: string } }
  | { conflict: "non_playing_owner_id"; row: { non_playing_owner_id: string } };

/** Parse a `PublicOwner.key` ("player:<id>" | "npo:<id>"). */
function parseOwnerKey(key: string): OwnerRef | null {
  const [kind, id] = key.split(":");
  if (!UUID_RE.test(id ?? "")) return null;
  if (kind === "player") return { conflict: "player_id", row: { player_id: id } };
  if (kind === "npo")
    return { conflict: "non_playing_owner_id", row: { non_playing_owner_id: id } };
  return null;
}

async function refreshFranchisePage(franchiseId: string) {
  const supabase = await createClient();
  const { data } = await supabase
    .from("franchises")
    .select("name")
    .eq("id", franchiseId)
    .maybeSingle();
  revalidatePath("/admin/franchises");
  revalidatePath("/franchises");
  if (data) revalidatePath(`/franchises/${franchiseSlug(data.name)}`);
}

/** Save the public page's text: team description + one bio per owner. */
export async function saveFranchisePage(
  _prev: FranchiseState,
  formData: FormData,
): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const id = String(formData.get("franchise_id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid franchise." };
  // Browsers submit line breaks as CRLF, which would count double.
  const text = (v: FormDataEntryValue | null) =>
    String(v ?? "").replace(/\r\n/g, "\n").trim();
  const description = text(formData.get("description"));
  if (description.length > DESCRIPTION_MAX)
    return { error: `Keep the description under ${DESCRIPTION_MAX} characters.` };

  const bios: { ref: OwnerRef; bio: string | null }[] = [];
  for (const [field, value] of formData.entries()) {
    if (!field.startsWith("bio:")) continue;
    const ref = parseOwnerKey(field.slice(4));
    if (!ref) return { error: "Invalid owner." };
    const bio = text(value);
    if (bio.length > BIO_MAX)
      return { error: `Keep each owner's text under ${BIO_MAX} characters.` };
    bios.push({ ref, bio: bio || null });
  }

  const supabase = await createClient();
  const results = await Promise.all([
    supabase
      .from("franchises")
      .update({ description: description || null })
      .eq("id", id),
    ...bios.map(({ ref, bio }) =>
      supabase
        .from("owner_profiles")
        .upsert({ ...ref.row, bio }, { onConflict: ref.conflict }),
    ),
  ]);
  const failed = results.find((r) => r.error);
  if (failed?.error) {
    console.error("saveFranchisePage:", failed.error.message);
    return { error: "Could not save everything. Please try again." };
  }
  await refreshFranchisePage(id);
  return { ok: true };
}

/** Set an owner's page photo, or clear it when no file is sent. */
export async function setOwnerPhoto(formData: FormData): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const franchiseId = String(formData.get("franchise_id") ?? "");
  const ref = parseOwnerKey(String(formData.get("owner") ?? ""));
  if (!UUID_RE.test(franchiseId) || !ref) return { error: "Invalid owner." };

  const file = formData.get("file");
  let photo_url: string | null = null;
  if (file instanceof File) {
    if (file.size === 0 || !PHOTO_MIME_TYPES.includes(file.type))
      return { error: "Use a JPG, PNG or WebP image." };
    if (file.size > OWNER_PHOTO_MAX_BYTES)
      return { error: "Image is too large. Please try a different photo." };
    try {
      ({ url: photo_url } = await uploadPublicPhoto({
        bytes: new Uint8Array(await file.arrayBuffer()),
        contentType: file.type,
        ext: file.type === "image/webp" ? "webp" : file.type === "image/png" ? "png" : "jpg",
      }));
    } catch (e) {
      console.error("setOwnerPhoto upload:", e);
      return { error: "Upload failed. Please try again." };
    }
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("owner_profiles")
    .upsert({ ...ref.row, photo_url }, { onConflict: ref.conflict });
  if (error) {
    console.error("setOwnerPhoto:", error.message);
    return { error: "Could not save the photo. Please try again." };
  }
  await refreshFranchisePage(franchiseId);
  return { ok: true };
}
