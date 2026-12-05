import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { getProductImageUrl } from "@/lib/product-images";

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

    return NextResponse.json({ products, categories, branches, storeId });
  } catch (err) {
    return handleApiError(err);
  }
}
