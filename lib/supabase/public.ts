import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";
import { requireEnv } from "@/lib/supabase/env";

/**
 * Cookie-FREE Supabase client for PUBLIC reads (anon key, RLS-respecting).
 *
 * Why this exists: the cookie-based server client in `server.ts` calls
 * `cookies()`, which opts the whole route into DYNAMIC rendering. That made
 * every public page server-render on every request (the bulk of the Vercel
 * function CPU bill). This client never touches `cookies()`/`headers()`, so a
 * page that reads data only through it can be statically rendered + revalidated
 * on an interval (ISR) instead of per-request.
 *
 * Use it ONLY for reads of anon-readable (public) tables/views — e.g.
 * league_settings, sponsors, franchises, squad_members, players_public,
 * ground_media, reels, faqs, clients, ground_facts, matches. It carries no
 * session, so it must NEVER be used for owner/admin-scoped reads or any write.
 * For those, keep using the cookie client in `server.ts`.
 *
 * Session persistence/refresh are off — there is no user here, just the anon
 * role. The env vars are read via STATIC `process.env.*` references (see
 * env.ts) so the values inline correctly.
 */
export function createPublicClient() {
  return createClient<Database>(
    requireEnv("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL),
    requireEnv(
      "NEXT_PUBLIC_SUPABASE_ANON_KEY",
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    ),
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    },
  );
}
