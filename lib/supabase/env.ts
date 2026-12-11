/**
 * Required-environment guard for the Supabase clients.
 *
 * This project has its OWN Supabase backend — it must never silently fall back
 * to another league's project. If a required variable is missing we throw a
 * clear, actionable error instead of letting the SDK construct a client against
 * `undefined` (which fails later with an opaque message).
 *
 * IMPORTANT: callers must pass the value via a STATIC `process.env.THE_NAME`
 * read, not a dynamic `process.env[name]` lookup. Next.js only inlines
 * `NEXT_PUBLIC_*` vars into the browser bundle when they are referenced by
 * their literal name; a dynamic index is left as `undefined` client-side, which
 * would make this guard throw on every Realtime page in production. `name` here
 * is used only for the error message.
 */
export function requireEnv(name: string, value: string | undefined): string {
  const v = value;
  if (!v || !v.trim()) {
    throw new Error(
      `[config] Missing required environment variable ${name}. ` +
        `This project needs its own Supabase project — copy .env.example to ` +
        `.env.local and set ${name}. Never reuse another league's backend.`,
    );
  }
  return v.trim();
}
