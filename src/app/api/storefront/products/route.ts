import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { getProductImageUrl } from "@/lib/product-images";
import { getStorefrontCoupons } from "@/lib/storefront-promotions";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "storefront:view");
    const branches = state.stores.filter(
      (s) => s.businessId === user.businessId && s.isActive && s.onlineOrderingEnabled
    );

    const requestedStoreId = req.nextUrl.searchParams.get("storeId");
    let storeId = branches[0]?.id || "";
    if (requestedStoreId && branches.some((b) => b.id === requestedStoreId)) {
      storeId = resolveStoreIdForUser(user, requestedStoreId, state);
    } else if (!storeId) {
      storeId = resolveStoreIdForUser(user, null, state);
    }

    const invMap = new Map(
      state.inventory
        .filter((i) => i.businessId === user.businessId && i.storeId === storeId)
        .map((i) => [i.productId, i.quantity])
    );

    const products = state.products
      .filter((p) => p.businessId === user.businessId && !p.deletedAt && p.isActive)
      .map((p) => ({
        id: p.id,
        name: p.name,
        brand: p.brand,
        categoryId: p.categoryId,
        categoryName: p.categoryName,
        sellingPricePaise: p.sellingPricePaise,
        mrpPaise: p.mrpPaise,
        unit: p.unit,
        gstRatePercent: p.gstRatePercent,
        imageUrl: getProductImageUrl(p),
        stockQuantity: invMap.get(p.id) ?? 0,
      }));

    const categories = state.categories.filter((c) => c.businessId === user.businessId);
    const business = state.businesses.find(
      (candidate) => candidate.id === user.businessId
    );
    const activeCoupons = getStorefrontCoupons(business).filter(
      (coupon) => coupon.isActive
    );
    const storefront = business
      ? {
          name: business.name,
          logoUrl: business.logoUrl,
          storefrontPosters: (business.storefrontPosters ?? []).filter(
            (poster) => poster.isActive
          ),
          storefrontOffers: (business.storefrontOffers ?? []).filter(
            (offer) =>
              offer.isActive &&
              (!offer.couponCode ||
                activeCoupons.some((coupon) => coupon.code === offer.couponCode))
          ),
          storefrontCoupons: activeCoupons,
        }
      : null;

    return NextResponse.json({
      products,
      categories,
      branches,
      storeId,
      business: storefront,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
