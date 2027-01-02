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

/** Limits match the CHECK constraints in the franchise_pages / franchise_owners migrations. */
const DESCRIPTION_MAX = 1000;
const OWNER_SHORT_TEXT_MAX = 100;
/** The browser compresses to ~250 KB; Server Actions reject bodies over 1 MB. */
const OWNER_PHOTO_MAX_BYTES = 900_000;

/** Trimmed text. Browsers submit line breaks as CRLF, which would count double. */
const text = (v: FormDataEntryValue | null) =>
  String(v ?? "").replace(/\r\n/g, "\n").trim();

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

/** Save the team description shown on the public page. */
export async function saveFranchisePage(
  _prev: FranchiseState,
  formData: FormData,
): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const id = String(formData.get("franchise_id") ?? "");
  if (!UUID_RE.test(id)) return { error: "Invalid franchise." };
  const description = text(formData.get("description"));
  if (description.length > DESCRIPTION_MAX)
    return { error: `Keep the description under ${DESCRIPTION_MAX} characters.` };

  const supabase = await createClient();
  const { error } = await supabase
    .from("franchises")
    .update({ description: description || null })
    .eq("id", id);
  if (error) {
    console.error("saveFranchisePage:", error.message);
    return { error: "Could not save the description. Please try again." };
  }
  await refreshFranchisePage(id);
  return { ok: true };
}

/** Add an owner to the public page (no `owner_id`) or update an existing one. */
export async function saveOwner(formData: FormData): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const franchiseId = String(formData.get("franchise_id") ?? "");
  const ownerId = String(formData.get("owner_id") ?? "");
  if (!UUID_RE.test(franchiseId) || (ownerId && !UUID_RE.test(ownerId)))
    return { error: "Invalid owner." };

  const name = text(formData.get("name"));
  const designation = text(formData.get("designation"));
  const description = text(formData.get("description"));
  if (!name) return { error: "Enter the owner's name." };
  if (name.length > OWNER_SHORT_TEXT_MAX || designation.length > OWNER_SHORT_TEXT_MAX)
    return { error: `Keep the name and designation under ${OWNER_SHORT_TEXT_MAX} characters.` };
  if (description.length > DESCRIPTION_MAX)
    return { error: `Keep the description under ${DESCRIPTION_MAX} characters.` };

  // undefined = leave the stored photo alone; null = remove it.
  let photo_url: string | null | undefined = formData.has("remove_photo") ? null : undefined;
  const file = formData.get("file");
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
      console.error("saveOwner upload:", e);
      return { error: "Photo upload failed. Please try again." };
    }
  }

  const supabase = await createClient();
  const row = {
    name,
    designation: designation || null,
    description: description || null,
    ...(photo_url === undefined ? {} : { photo_url }),
  };
  let error;
  if (ownerId) {
    const res = await supabase
      .from("franchise_owners")
      .update(row)
      .eq("id", ownerId)
      .eq("franchise_id", franchiseId)
      .select("id");
    error = res.error;
    if (!error && res.data?.length === 0)
      return { error: "That owner was already deleted. Refresh the page." };
  } else {
    // New owners go last.
    const { data: last, error: lastErr } = await supabase
      .from("franchise_owners")
      .select("sort_order")
      .eq("franchise_id", franchiseId)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    error =
      lastErr ??
      (
        await supabase.from("franchise_owners").insert({
          ...row,
          franchise_id: franchiseId,
          sort_order: (last?.sort_order ?? -1) + 1,
        })
      ).error;
  }
  if (error) {
    console.error("saveOwner:", error.message);
    return { error: "Could not save the owner. Please try again." };
  }
  await refreshFranchisePage(franchiseId);
  return { ok: true };
}

/** Remove an owner from the public page. Auction data is not affected. */
export async function deleteOwner(formData: FormData): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const franchiseId = String(formData.get("franchise_id") ?? "");
  const ownerId = String(formData.get("owner_id") ?? "");
  if (!UUID_RE.test(franchiseId) || !UUID_RE.test(ownerId))
    return { error: "Invalid owner." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("franchise_owners")
    .delete()
    .eq("id", ownerId)
    .eq("franchise_id", franchiseId);
  if (error) {
    console.error("deleteOwner:", error.message);
    return { error: "Could not delete the owner. Please try again." };
  }
  await refreshFranchisePage(franchiseId);
  return { ok: true };
}

/** Move an owner one place up or down on the public page. */
export async function moveOwner(formData: FormData): Promise<FranchiseState> {
  const authErr = await ensureAdmin();
  if (authErr) return { error: authErr };

  const franchiseId = String(formData.get("franchise_id") ?? "");
  const ownerId = String(formData.get("owner_id") ?? "");
  if (!UUID_RE.test(franchiseId) || !UUID_RE.test(ownerId))
    return { error: "Invalid owner." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("franchise_owners")
    .select("id, sort_order")
    .eq("franchise_id", franchiseId)
    .order("sort_order")
    .order("created_at");
  if (error) {
    console.error("moveOwner:", error.message);
    return { error: "Could not change the order. Please try again." };
  }
  const from = data.findIndex((o) => o.id === ownerId);
  const to = from + (formData.get("direction") === "up" ? -1 : 1);
  if (from < 0 || to < 0 || to >= data.length) return { ok: true };
  const order = [...data];
  [order[from], order[to]] = [order[to], order[from]];

  const results = await Promise.all(
    order.flatMap((o, i) =>
      o.sort_order === i
        ? []
        : [supabase.from("franchise_owners").update({ sort_order: i }).eq("id", o.id)],
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) {
    console.error("moveOwner:", failed.error.message);
    return { error: "Could not change the order. Please try again." };
  }
  await refreshFranchisePage(franchiseId);
  return { ok: true };
}
