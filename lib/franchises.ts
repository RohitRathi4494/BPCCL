/**
 * Presentation metadata for the public Franchises page.
 *
 * Franchise *identity* (name, owner, purse) is owned by the `franchises` DB
 * table — that stays the source of truth. This module only adds an optional
 * curated marketing layer the DB doesn't carry: crest artwork, a home region,
 * a short tagline, and a per-team accent colour used for subtle glows.
 *
 * Keyed by the franchise `short_code`. A team with no entry falls back to the
 * default accent and its initials — nothing breaks if a team has no entry.
 *
 * Keyed by the franchise `short_code` (upper-cased on lookup) — these match the
 * codes seeded in `20261206000000_seed_ballpark_franchises.sql`. A team with no
 * entry falls back to the default accent and its initials, so nothing breaks.
 * Crest files live in `public/franchises/` (compressed WebP).
 */
export type FranchiseMeta = {
  logo: string;
  region: string;
  tagline: string;
  /** Hex accent for glow/hairline. */
  accent: string;
};

export const FRANCHISE_META: Record<string, FranchiseMeta> = {
  BB: {
    logo: "/franchises/bangalore-blasters.webp",
    region: "Bangalore",
    tagline: "",
    accent: "#f2651f",
  },
  CK: {
    logo: "/franchises/cali-kings.webp",
    region: "Cali",
    tagline: "",
    accent: "#e0a92a",
  },
  DF: {
    logo: "/franchises/delhi-falcons.webp",
    region: "Delhi",
    tagline: "",
    accent: "#e0b544",
  },
  DR: {
    logo: "/franchises/dubai-renewtronics.webp",
    region: "Dubai",
    tagline: "",
    accent: "#3bb54a",
  },
  MMR: {
    logo: "/franchises/manchester-miglani-realtors.webp",
    region: "Manchester",
    tagline: "",
    accent: "#f28c00",
  },
  GDK: {
    logo: "/franchises/gurgaon-dark-knights.webp",
    region: "Gurgaon",
    tagline: "",
    accent: "#d4af37",
  },
  MA: {
    logo: "/franchises/monaco-aces.webp",
    region: "Monaco",
    tagline: "",
    accent: "#e8c046",
  },
  MS: {
    logo: "/franchises/mumbai-spartans.webp",
    region: "Mumbai",
    tagline: "",
    accent: "#b02a30",
  },
  NN: {
    logo: "/franchises/nagpur-ninjas.webp",
    region: "Nagpur",
    tagline: "",
    accent: "#2f8f46",
  },
  PP: {
    logo: "/franchises/pune-punters.webp",
    region: "Pune",
    tagline: "",
    accent: "#ef7d00",
  },
  RP: {
    logo: "/franchises/rajasthan-panthers.webp",
    region: "Rajasthan",
    tagline: "",
    accent: "#e63f8c",
  },
  RG: {
    logo: "/franchises/rome-gladiators.webp",
    region: "Rome",
    tagline: "",
    accent: "#c0392b",
  },
  TH: {
    logo: "/franchises/texas-holdem.webp",
    region: "Texas",
    tagline: "",
    accent: "#d4a017",
  },
};

/** Initials fallback (e.g. "Bengal Tigers" → "BT") when no logo is available. */
export function initialsOf(name: string): string {
  return name
    .replace(/[^\p{L}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** URL slug of a franchise's public page: "Texas Hold'em" → "texas-holdem". */
export function franchiseSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}
