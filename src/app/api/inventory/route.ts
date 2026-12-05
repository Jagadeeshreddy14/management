import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { sortBatchesFefo } from "@/lib/server/store-engine";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "inventory:view");
    const storeId = resolveStoreIdForUser(
      user,
      req.nextUrl.searchParams.get("storeId"),
      state
    );

    const products = state.products.filter(
      (p) => p.businessId === user.businessId && !p.deletedAt
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const nearExpiryThreshold = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    const items = products.map((product) => {
      const inv = state.inventory.find(
        (i) => i.businessId === user.businessId && i.storeId === storeId && i.productId === product.id
      );
      const qty = inv?.quantity ?? 0;
      const batches = sortBatchesFefo(
        state.batches.filter(
          (b) =>
            b.businessId === user.businessId &&
            b.storeId === storeId &&
            b.productId === product.id &&
            b.quantity > 0
        )
      );
      const hasExpired = batches.some((b) => b.expiryDate && b.expiryDate < todayStr);
      const hasNearExpiry = batches.some(
        (b) => b.expiryDate && b.expiryDate >= todayStr && b.expiryDate <= nearExpiryThreshold
      );

      return {
        productId: product.id,
        name: product.name,
        sku: product.sku,
        barcode: product.barcode,
        categoryName: product.categoryName,
        unit: product.unit,
        minStock: product.minStock,
        purchasePricePaise: product.purchasePricePaise,
        sellingPricePaise: product.sellingPricePaise,
        quantity: qty,
        valuationPaise: qty * product.purchasePricePaise,
        isOutOfStock: qty <= 0,
        isLowStock: qty > 0 && qty <= product.minStock,
        hasExpired,
        hasNearExpiry,
        batches,
      };
    });

    const movements = state.movements
      .filter((m) => m.businessId === user.businessId && m.storeId === storeId)
      .slice(0, 60);

    const branches = state.stores.filter((s) => s.businessId === user.businessId && s.isActive);

    return NextResponse.json({
      storeId,
      branches,
      items,
      movements,
      summary: {
        totalProducts: items.length,
        totalValuationPaise: items.reduce((a, i) => a + i.valuationPaise, 0),
        lowStockCount: items.filter((i) => i.isLowStock).length,
        outOfStockCount: items.filter((i) => i.isOutOfStock).length,
        nearExpiryCount: items.filter((i) => i.hasNearExpiry).length,
        expiredCount: items.filter((i) => i.hasExpired).length,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
