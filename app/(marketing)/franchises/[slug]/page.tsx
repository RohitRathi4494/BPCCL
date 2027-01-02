import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getPublicFranchises, type PublicSquadPlayer } from "@/lib/queries/franchises";
import { getLeagueSettings, settingsCategories } from "@/lib/queries/settings";
import { FRANCHISE_META, franchiseSlug, initialsOf } from "@/lib/franchises";
import { site } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

// ISR: auction sales are written straight from the console with no server
// action to revalidate this page, so keep the window short.
export const revalidate = 60;

export async function generateStaticParams() {
  return (await getPublicFranchises()).map((f) => ({ slug: franchiseSlug(f.name) }));
}

async function loadFranchise(slug: string) {
  const all = await getPublicFranchises();
  // An empty list means the read failed. Throwing keeps the last good page
  // instead of caching a 404.
  if (all.length === 0) throw new Error("Franchises could not be loaded.");
  return all.find((f) => franchiseSlug(f.name) === slug) ?? null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const f = await loadFranchise((await params).slug);
  if (!f) return {};
  return {
    title: f.name,
    description:
      f.description?.replace(/\s+/g, " ").slice(0, 160) ||
      `Owners and squad of ${f.name} in ${site.name} ${site.season}.`,
  };
}

export default async function FranchisePage({ params }: Props) {
  const [f, settings] = await Promise.all([
    loadFranchise((await params).slug),
    getLeagueSettings(),
  ]);
  if (!f) notFound();

  const meta = f.short_code ? FRANCHISE_META[f.short_code.toUpperCase()] : undefined;

  // Manual sequence first (set in Admin → Squads), then category, then name.
  const categories = settingsCategories(settings);
  const rank = (p: PublicSquadPlayer) => {
    const i = categories.indexOf(p.category ?? "");
    return i < 0 ? categories.length : i;
  };
  const byType = (type: string) =>
    f.squad
      .filter((p) => p.type === type)
      .sort(
        (a, b) =>
          (a.order ?? 1000) - (b.order ?? 1000) ||
          rank(a) - rank(b) ||
          a.name.localeCompare(b.name),
      );
  const retained = byType("retention");
  const bought = byType("auction");

  return (
    <div
      className="theme-navy bg-navy-950"
      style={{ "--team": meta?.accent ?? "#f4b324" } as React.CSSProperties}
    >
      {/* ---- Team header ---- */}
      <section className="relative overflow-hidden border-b border-border">
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(90% 100% at 50% 0%, color-mix(in srgb, var(--team) 28%, transparent) 0%, transparent 70%)",
          }}
        />
        <div className="relative mx-auto max-w-6xl px-5 pt-28 pb-12 sm:pt-32">
          <Link
            href="/franchises"
            className="inline-flex items-center gap-2 py-1 text-sm text-foreground/80 transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> All franchises
          </Link>
          <div className="mt-6 flex flex-col items-center gap-6 text-center sm:flex-row sm:gap-10 sm:text-left">
            {meta?.logo ? (
              <Image
                src={meta.logo}
                alt={`${f.name} crest`}
                width={192}
                height={192}
                priority
                className="size-36 shrink-0 object-contain drop-shadow-[0_8px_24px_rgba(0,0,0,0.5)] sm:size-48"
              />
            ) : (
              <span className="grid size-36 shrink-0 place-items-center rounded-full border border-[var(--team)]/50 font-heading text-4xl font-black text-foreground sm:size-48">
                {f.short_code || initialsOf(f.name)}
              </span>
            )}
            <div className="min-w-0">
              <h1 className="font-heading text-4xl font-extrabold tracking-tight text-balance text-foreground uppercase sm:text-6xl">
                {f.name}
              </h1>
              {f.description && (
                <p className="mt-4 max-w-2xl text-base leading-relaxed whitespace-pre-line text-foreground/85 sm:text-lg">
                  {f.description}
                </p>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto flex max-w-6xl flex-col gap-14 px-5 py-12">
        {/* ---- Owners ---- */}
        {f.owners.length > 0 && (
          <section>
            <Heading>{f.owners.length > 1 ? "Owners" : "Owner"}</Heading>
            <ul className="mt-6 grid items-start gap-4 sm:gap-6 lg:grid-cols-2">
              {f.owners.map((o) => (
                <li
                  key={o.key}
                  className="overflow-hidden rounded-2xl border border-[var(--team)]/40 bg-card sm:flex"
                >
                  <div className="sm:w-52 sm:shrink-0">
                    <Portrait name={o.name} photo={o.photo} />
                  </div>
                  <div className="min-w-0 p-5">
                    <h3 className="font-heading text-xl font-bold break-words text-foreground uppercase">
                      {o.name}
                    </h3>
                    {o.designation && (
                      <p className="mt-1 text-sm font-medium break-words text-accent">
                        {o.designation}
                      </p>
                    )}
                    {o.description && (
                      <p className="mt-3 text-left text-sm leading-relaxed break-words whitespace-pre-line text-foreground/80">
                        {o.description}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {retained.length > 0 && (
          <section>
            <Heading>Retained Players</Heading>
            <PlayerGrid players={retained} />
          </section>
        )}

        {/* ---- Bought at the auction ---- */}
        <section>
          <Heading>Players Bought at Auction</Heading>
          {bought.length > 0 ? (
            <PlayerGrid players={bought} />
          ) : (
            <p className="mt-4 text-foreground/75">
              Players will appear here once {f.name} buys them at the live auction.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="border-l-4 border-[var(--team)] pl-3 font-heading text-2xl font-bold tracking-tight text-foreground uppercase sm:text-3xl">
      {children}
    </h2>
  );
}

function PlayerGrid({ players }: { players: PublicSquadPlayer[] }) {
  return (
    <ul className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
      {players.map((p) => (
        <li key={p.id} className="overflow-hidden rounded-xl border border-border bg-card">
          <Portrait name={p.name} photo={p.photo} />
          <div className="p-3">
            <h3 className="text-sm font-semibold break-words text-foreground">{p.name}</h3>
            {p.category && (
              <p className="mt-0.5 text-xs font-medium text-accent">{p.category}</p>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** 4:5 photo, or initials when there is none. */
function Portrait({ name, photo }: { name: string; photo: string | null }) {
  return (
    <div className="relative grid aspect-4/5 place-items-center bg-white/5">
      {photo ? (
        <Image
          src={photo}
          alt={name}
          fill
          sizes="(min-width: 1024px) 270px, 50vw"
          className="object-cover object-top"
        />
      ) : (
        <span aria-hidden className="font-heading text-5xl font-black text-white/25">
          {initialsOf(name)}
        </span>
      )}
    </div>
  );
}
