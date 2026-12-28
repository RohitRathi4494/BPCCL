import { requireFranchiseOwner } from "@/lib/auth";
import {
  getApprovedPool,
  getWishlist,
  getSquad,
  getSoldPlayerIds,
} from "@/lib/queries/franchise";
import { createClient } from "@/lib/supabase/server";
import { fetchAuctionSnapshot } from "@/lib/auction/snapshot";
import { FranchiseDashboard } from "@/components/franchise/franchise-dashboard";

export default async function FranchiseDashboardPage() {
  const { franchise } = await requireFranchiseOwner();
  const pool = await getApprovedPool();
  const [wishlist, squad, soldIds, auction] = await Promise.all([
    getWishlist(pool),
    getSquad(franchise.id, pool),
    getSoldPlayerIds(),
    createClient().then(fetchAuctionSnapshot),
  ]);

  return (
    <FranchiseDashboard
      franchise={{
        id: franchise.id,
        name: franchise.name,
        purse_total: franchise.purse_total,
        purse_remaining: franchise.purse_remaining,
      }}
      pool={pool}
      soldIds={soldIds}
      wishlist={wishlist}
      squad={squad}
      auction={auction}
    />
  );
}
