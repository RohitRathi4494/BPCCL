import { createPublicClient } from "@/lib/supabase/public";
import { toTitleCase } from "@/lib/registration";

export type PublicSquadPlayer = {
  id: string;
  name: string;
  photo: string | null;
  category: string | null;
  /** owner | retention | auction (display_as_owner collapses to owner). */
  type: string;
  /** Manual sequence set by the admin; null = default ordering. */
  order: number | null;
};

export type PublicOwner = {
  key: string;
  name: string;
  photo: string | null;
  designation: string | null;
  description: string | null;
};

export type PublicFranchise = {
  id: string;
  name: string;
  short_code: string | null;
  /** Short text for the franchise's own page. */
  description: string | null;
  /** Owners written in Admin → Franchises, else the Auction Setup owners. */
  owners: PublicOwner[];
  /** The full published squad (no prices), owners/retentions first. */
  squad: PublicSquadPlayer[];
};

// Display order for squad grouping: setup locks first, then auction buys.
const TYPE_RANK: Record<string, number> = {
  owner: 0,
  retention: 1,
  auction: 2,
};

/**
 * All franchises for the public Franchises page. `franchises` is anon-readable
 * (RLS: "franchises public read"), so no auth is required. Ordered by name for a
 * stable, alphabetical grid.
 *
 * Owners are the ones the admin wrote for the page (`franchise_owners`). A team
 * with none falls back to the `owner` squad locks from auction setup (up to 3 per
 * franchise) plus its non-playing owners. `squad_members` is anon-readable, and owner player names come from
 * the `players_public` view (both public) — we join the two in JS because the
 * underlying `players` table is not anon-readable, so PostgREST can't embed it.
 */
export async function getPublicFranchises(): Promise<PublicFranchise[]> {
  const supabase = createPublicClient();

  const [
    { data: franchises, error: fErr },
    { data: members, error: mErr },
    { data: nonPlaying },
    { data: pageOwners, error: poErr },
  ] =
    await Promise.all([
      supabase
        .from("franchises")
        .select("id, name, short_code, owner_name, description")
        .order("name"),
      supabase
        .from("squad_members")
        .select(
          "franchise_id, player_id, created_at, acquisition_type, display_as_owner, display_order, category_at_acquisition",
        )
        .order("created_at", { ascending: true }),
      supabase
        .from("non_playing_owners")
        .select("id, franchise_id, name")
        .order("created_at", { ascending: true }),
      supabase
        .from("franchise_owners")
        .select("id, franchise_id, name, designation, description, photo_url")
        .order("sort_order")
        .order("created_at"),
    ]);

  if (fErr) {
    console.error("getPublicFranchises:", fErr.message);
    return [];
  }
  if (mErr) {
    // Non-fatal — fall back to no squads, we can still render franchises.
    console.error("getPublicFranchises (members):", mErr.message);
  }

  if (poErr) console.error("getPublicFranchises (page owners):", poErr.message);

  const memberRows = members ?? [];

  const setupOwner = (key: string, name: string, photo: string | null): PublicOwner => ({
    key,
    name,
    photo,
    designation: null,
    description: null,
  });

  // Resolve player names + categories via the public view (no PII beyond name).
  const playerIds = [...new Set(memberRows.map((m) => m.player_id))];
  const nameById = new Map<string, string>();
  const photoById = new Map<string, string | null>();
  const catById = new Map<string, string | null>();
  if (playerIds.length > 0) {
    const { data: people, error: pErr } = await supabase
      .from("players_public")
      .select("id, full_name, assigned_category, photo_url")
      .in("id", playerIds);
    if (pErr) {
      console.error("getPublicFranchises (player names):", pErr.message);
    }
    for (const p of people ?? []) {
      if (!p.id) continue;
      if (p.full_name) nameById.set(p.id, toTitleCase(p.full_name));
      photoById.set(p.id, p.photo_url ?? null);
      catById.set(p.id, p.assigned_category ?? null);
    }
  }

  // Treat a member flagged "display as owner" (e.g. an owner locked in another
  // slot) as an owner for both the owners list and the squad type tag.
  const effectiveType = (m: (typeof memberRows)[number]) =>
    m.display_as_owner ? "owner" : m.acquisition_type;

  const ownersByFranchise = new Map<string, (PublicOwner & { order: number })[]>();
  const squadByFranchise = new Map<
    string,
    (Omit<PublicSquadPlayer, "order"> & { order: number })[]
  >();
  for (const m of memberRows) {
    const name = nameById.get(m.player_id);
    if (!name) continue;
    const type = effectiveType(m);
    const order = m.display_order ?? Number.POSITIVE_INFINITY;
    const squad = squadByFranchise.get(m.franchise_id) ?? [];
    squad.push({
      id: m.player_id,
      name,
      photo: photoById.get(m.player_id) ?? null,
      // Prefer the player's current category so admin category edits show live.
      category: catById.get(m.player_id) ?? m.category_at_acquisition ?? null,
      type,
      order,
    });
    squadByFranchise.set(m.franchise_id, squad);
    if (type === "owner") {
      const list = ownersByFranchise.get(m.franchise_id) ?? [];
      list.push({
        ...setupOwner(m.player_id, name, photoById.get(m.player_id) ?? null),
        order,
      });
      ownersByFranchise.set(m.franchise_id, list);
    }
  }

  // Sort each squad: a manual sequence (display_order, lower first) wins; members
  // without one fall back to setup locks first (owner → retention), then
  // auction buys, each group alphabetical by name.
  for (const squad of squadByFranchise.values()) {
    squad.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      const r = (TYPE_RANK[a.type] ?? 9) - (TYPE_RANK[b.type] ?? 9);
      return r !== 0 ? r : a.name.localeCompare(b.name);
    });
  }
  // Owners list honours the same manual sequence (lower first), then name.
  for (const list of ownersByFranchise.values()) {
    list.sort((a, b) =>
      a.order !== b.order ? a.order - b.order : a.name.localeCompare(b.name),
    );
  }

  return (franchises ?? []).map((f) => {
    const written: PublicOwner[] = (pageOwners ?? [])
      .filter((o) => o.franchise_id === f.id)
      .map((o) => ({
        key: o.id,
        name: o.name,
        photo: o.photo_url,
        designation: o.designation,
        description: o.description,
      }));
    const owners: PublicOwner[] = written.length > 0 ? written : [
      // Strip the internal `order` sort key before returning the public shape.
      ...(ownersByFranchise.get(f.id) ?? []).map(
        ({ key, name, photo, designation, description }) => ({
          key,
          name,
          photo,
          designation,
          description,
        }),
      ),
      ...(nonPlaying ?? [])
        .filter((o) => o.franchise_id === f.id)
        .map((o) => setupOwner(o.id, o.name, null)),
    ];
    // Fall back to the single owner_name text field if no owner locks exist.
    if (owners.length === 0 && f.owner_name) {
      owners.push(setupOwner("name", toTitleCase(f.owner_name), null));
    }
    // Infinity is only a sort key; expose "no manual sequence" as null.
    const squad: PublicSquadPlayer[] = (squadByFranchise.get(f.id) ?? []).map((p) => ({
      ...p,
      order: Number.isFinite(p.order) ? p.order : null,
    }));
    return {
      id: f.id,
      name: f.name,
      short_code: f.short_code,
      description: f.description,
      owners,
      squad,
    };
  });
}
