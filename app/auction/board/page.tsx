import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { fetchAuctionSnapshot } from "@/lib/auction/snapshot";
import { AuctionBoard } from "@/components/auction/auction-board";

export const metadata: Metadata = {
  title: "Auction · Teams & Recent Sales",
  description: "Second auction screen: recent sales, live purses and squads.",
  robots: { index: false, follow: false },
};

export default async function AuctionBoardPage() {
  const supabase = await createClient();
  const initial = await fetchAuctionSnapshot(supabase);
  return <AuctionBoard initial={initial} />;
}
