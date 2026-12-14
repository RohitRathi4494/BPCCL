import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

// Next.js 16 "proxy" convention (formerly "middleware"). Runs on every matched
// request to keep the Supabase auth session fresh — see lib/supabase/middleware.ts.
export async function proxy(request: NextRequest) {
  return await updateSession(request);
}

export const config = {
  /*
   * Scope the session refresh to ONLY the auth-gated areas. Running it on every
   * public request (home, /register, /franchises, /fixtures, /sponsors,
   * /ballpark, /shop, /api/*, /auction/display, /auction/ticker, assets) was
   * pure waste — anonymous visitors have no session to refresh — and was the
   * bulk of the middleware CPU bill on Vercel.
   *
   * The prefixes below cover every route that reads or writes a Supabase auth
   * session, so no gated page loses functionality:
   *   - /admin/:path*     — admin login + every (protected) admin page/action
   *   - /franchise/:path* — franchise login, dashboard, AND the password-reset
   *                         flow: /franchise/forgot-password,
   *                         /franchise/reset-password (the PKCE code→session
   *                         callback), /franchise/update-password
   *   - /pools/:path*     — /pools/edit is the admin pool editor (auth-gated);
   *                         /pools is its public display but shares the prefix
   *
   * `:path*` matches zero-or-more segments, so each prefix also matches its own
   * bare path (e.g. "/admin" as well as "/admin/registrations").
   */
  matcher: ["/admin/:path*", "/franchise/:path*", "/pools/:path*"],
};
