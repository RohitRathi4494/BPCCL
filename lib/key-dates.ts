/**
 * Rules for the season's key dates, all of which live in `league_settings`.
 *
 * A timestamp of exactly midnight IST means "date announced, time not yet
 * announced": the date is shown and the time is omitted.
 */
const TZ = "Asia/Kolkata";

/**
 * Registration is open only while the manual `registration_open` switch is on
 * AND the closing time (if set) hasn't passed. This is what the public site
 * shows; whether the form itself works is `isRegistrationFormOpen`.
 */
export function isRegistrationOpen(
  settings: {
    registration_open?: boolean | null;
    registration_closes_at?: string | null;
  } | null,
): boolean {
  if (settings?.registration_open === false) return false;
  const closesAt = settings?.registration_closes_at;
  if (!closesAt) return true;
  const t = new Date(closesAt).getTime();
  return Number.isNaN(t) || Date.now() < t;
}

/**
 * True when the /register form accepts entries: registration is publicly open,
 * or it is open by link only (`registration_unlisted`) for players the admins
 * add after closing. Used by the form page and the server-side submit/upload
 * gates so they can't disagree.
 */
export function isRegistrationFormOpen(
  settings:
    | (NonNullable<Parameters<typeof isRegistrationOpen>[0]> & {
        registration_unlisted?: boolean | null;
      })
    | null,
): boolean {
  return settings?.registration_unlisted === true || isRegistrationOpen(settings);
}

/** True when the timestamp is midnight IST, i.e. only the date is known. */
export function isDateOnly(iso: string): boolean {
  // IST is a fixed UTC+05:30, so midnight IST is always 18:30 UTC.
  return new Date(iso).toISOString().slice(11, 19) === "18:30:00";
}

/** YYYY-MM-DD in IST. */
export function istDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
}

export type AuctionDate = {
  /** "Saturday, 9 January 2027" */
  long: string;
  /** "9 Jan" */
  short: string;
  /** Exact start, or null while the time is unannounced. */
  startsAt: string | null;
};

/** The auction date for display; null if unset or if the day is already over. */
export function upcomingAuction(iso: string | null | undefined): AuctionDate | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  if (istDate(iso) < istDate(new Date().toISOString())) return null;
  const part = (o: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString("en-IN", { ...o, timeZone: TZ });
  return {
    long: `${part({ weekday: "long" })}, ${part({ day: "numeric" })} ${part({ month: "long" })} ${part({ year: "numeric" })}`,
    short: `${part({ day: "numeric" })} ${part({ month: "short" })}`,
    startsAt: isDateOnly(iso) ? null : iso,
  };
}
