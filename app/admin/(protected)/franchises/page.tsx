import type { Metadata } from "next";
import { requireAdmin } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getPublicFranchises } from "@/lib/queries/franchises";
import { FranchiseManager } from "@/components/admin/franchise-manager";

export const metadata: Metadata = {
  title: "Franchises",
  robots: { index: false, follow: false },
};

export type OwnerRow = {
  id: string;
  name: string;
  designation: string | null;
  description: string | null;
  photo_url: string | null;
};

export type FranchiseRow = {
  id: string;
  name: string;
  short_code: string | null;
  purse_total: number;
  purse_remaining: number;
  ownerEmail: string | null;
  hasOwner: boolean;
  description: string | null;
  /** Owners written here for the public page. */
  owners: OwnerRow[];
  /** Names from Auction Setup, which the page shows while `owners` is empty. */
  setupOwners: string[];
};

export default async function AdminFranchisesPage() {
  await requireAdmin();
  const supabase = await createClient();

  const { data: franchises } = await supabase
    .from("franchises")
    .select("id, name, short_code, purse_total, purse_remaining")
    .order("created_at", { ascending: true });

  const { data: pageOwners, error: pageOwnersErr } = await supabase
    .from("franchise_owners")
    .select("id, franchise_id, name, designation, description, photo_url")
    .order("sort_order")
    .order("created_at");
  // Don't show an empty list as if no owners had been added.
  if (pageOwnersErr) throw new Error(`Owners could not be loaded: ${pageOwnersErr.message}`);

  const publicById = new Map((await getPublicFranchises()).map((f) => [f.id, f]));

  const { data: owners } = await supabase
    .from("profiles")
    .select("id, franchise_id")
    .eq("role", "franchise_owner");

  const ownerUserByFranchise = new Map<string, string>();
  for (const o of owners ?? []) {
    if (o.franchise_id) ownerUserByFranchise.set(o.franchise_id, o.id);
  }

  // Try to resolve owner login emails (needs the service-role key).
  const emailByUser = new Map<string, string>();
  let serviceKeyMissing = false;
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      const admin = createAdminClient();
      const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
      for (const u of data?.users ?? []) {
        if (u.email) emailByUser.set(u.id, u.email);
      }
    } catch (e) {
      console.error("listUsers:", e);
    }
  } else {
    serviceKeyMissing = true;
  }

  const rows: FranchiseRow[] = (franchises ?? []).map((f) => {
    const ownerUserId = ownerUserByFranchise.get(f.id);
    return {
      ...f,
      hasOwner: !!ownerUserId,
      description: publicById.get(f.id)?.description ?? null,
      owners: (pageOwners ?? []).filter((o) => o.franchise_id === f.id),
      setupOwners: (publicById.get(f.id)?.owners ?? []).map((o) => o.name),
      ownerEmail: ownerUserId ? emailByUser.get(ownerUserId) ?? null : null,
    };
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground uppercase">
          Franchises
        </h1>
        <p className="text-sm text-muted-foreground">
          Name each franchise, set its short code, and create the login
          they&apos;ll use for the franchise dashboard. Under Public Page, add the
          description and owners visitors see. Players appear on the page
          automatically from Auction Setup and the auction.
        </p>
      </div>

      {serviceKeyMissing && (
        <p className="rounded-sm border border-accent/40 bg-accent/10 px-4 py-3 text-sm text-foreground">
          To create owner logins, add <code className="font-mono">SUPABASE_SERVICE_ROLE_KEY</code>{" "}
          to your environment (Supabase → Project Settings → API → service_role
          key), then restart. Franchise names/owners can still be edited without
          it.
        </p>
      )}

      <FranchiseManager rows={rows} />
    </div>
  );
}
