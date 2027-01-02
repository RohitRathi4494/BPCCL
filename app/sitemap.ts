import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site";
import { franchiseSlug } from "@/lib/franchises";
import { getPublicFranchises } from "@/lib/queries/franchises";
import { getLeagueSettings } from "@/lib/queries/settings";
import { isRegistrationOpen } from "@/lib/key-dates";

export const revalidate = 3600;

/**
 * Generates /sitemap.xml. Lists only the public, indexable content pages —
 * admin / franchise / auction consoles are private and excluded (also blocked
 * in robots.ts). Add /fixtures and live scorecard routes here as
 * those pages ship.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = getSiteUrl();
  const now = new Date();
  const registrationOpen = isRegistrationOpen(await getLeagueSettings());

  return [
    {
      url: `${base}/`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 1,
    },
    ...(registrationOpen
      ? [
          {
            url: `${base}/register`,
            lastModified: now,
            changeFrequency: "weekly" as const,
            priority: 0.9,
          },
        ]
      : []),
    {
      url: `${base}/sponsors`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: `${base}/franchises`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.8,
    },
    ...(await getPublicFranchises()).map((f) => ({
      url: `${base}/franchises/${franchiseSlug(f.name)}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
