import { SiteHeader } from "@/components/site/site-header";
import { SiteFooter } from "@/components/site/site-footer";
import { getLeagueSettings } from "@/lib/queries/settings";
import { isRegistrationOpen, upcomingAuction } from "@/lib/key-dates";
import { createPublicClient } from "@/lib/supabase/public";

/** Fixtures become public once the auction is complete. */
async function auctionCompleted(): Promise<boolean> {
  try {
    const supabase = createPublicClient();
    const { data } = await supabase
      .from("auction_state")
      .select("status")
      .limit(1)
      .maybeSingle();
    return data?.status === "completed";
  } catch {
    return false;
  }
}

export default async function MarketingLayout({ children }: LayoutProps<"/">) {
  const [settings, showFixtures] = await Promise.all([
    getLeagueSettings(),
    auctionCompleted(),
  ]);

  const registrationOpen = isRegistrationOpen(settings);
  const auction = upcomingAuction(settings?.auction_day_at);

  return (
    <div id="top" className="flex min-h-dvh flex-col bg-navy-950">
      <SiteHeader
        showFixtures={showFixtures}
        registrationOpen={registrationOpen}
        auctionLabel={auction ? `Auction · ${auction.short}` : null}
      />
      <main className="flex-1">{children}</main>
      <SiteFooter
        showFixtures={showFixtures}
        registrationOpen={registrationOpen}
      />
    </div>
  );
}
