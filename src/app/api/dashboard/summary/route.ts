import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "dashboard:view");
    const storeIdParam = req.nextUrl.searchParams.get("storeId");
    const allStores = storeIdParam === "all";
    const storeId = allStores ? "all" : resolveStoreIdForUser(user, storeIdParam, state);

    const range = req.nextUrl.searchParams.get("range") || "today";
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    let fromMs = startOfToday;
    let toMs = Date.now();

    if (range === "yesterday") {
      fromMs = startOfToday - 24 * 60 * 60 * 1000;
      toMs = startOfToday;
    } else if (range === "7d") {
      fromMs = startOfToday - 6 * 24 * 60 * 60 * 1000;
    } else if (range === "30d") {
      fromMs = startOfToday - 29 * 24 * 60 * 60 * 1000;
    }

    const products = state.products.filter(
      (p) => p.businessId === user.businessId && !p.deletedAt
    );
    const productMap = new Map(products.map((p) => [p.id, p]));

    const relevantSales = state.sales.filter((s) => {
      if (s.businessId !== user.businessId) return false;
      if (!allStores && s.storeId !== storeId) return false;
      if (s.status !== "completed" && s.status !== "partial_return") return false;
      const t = new Date(s.createdAt).getTime();
      return t >= fromMs && t <= toMs;
    });

    let salesTotalPaise = 0;
    let cogsTotalPaise = 0;
    const paymentBreakdown: Record<string, number> = {
      cash: 0,
      upi: 0,
      card: 0,
      bank_transfer: 0,
      udhaar: 0,
    };
    const productSalesMap = new Map<string, { name: string; qty: number; revenuePaise: number }>();
    const categorySalesMap = new Map<string, number>();

    for (const sale of relevantSales) {
      salesTotalPaise += sale.grandTotalPaise;
      for (const p of sale.payments) {
        if (p.status === "success") {
          paymentBreakdown[p.method] = (paymentBreakdown[p.method] ?? 0) + p.amountPaise;
        }
      }
      for (const item of sale.items) {
        const prod = productMap.get(item.productId);
        if (prod) {
          cogsTotalPaise += prod.purchasePricePaise * item.quantity;
          categorySalesMap.set(
            prod.categoryName,
            (categorySalesMap.get(prod.categoryName) ?? 0) + item.lineTotalPaise
          );
        }
        const prev = productSalesMap.get(item.productId) ?? {
          name: item.productName,
          qty: 0,
          revenuePaise: 0,
        };
        prev.qty += item.quantity;
        prev.revenuePaise += item.lineTotalPaise;
        productSalesMap.set(item.productId, prev);
      }
    }

    const grossProfitPaise = salesTotalPaise - cogsTotalPaise;

    // Inventory alerts
    const storeInventory = state.inventory.filter(
      (i) => i.businessId === user.businessId && (allStores || i.storeId === storeId)
    );
    const qtyByProduct = new Map<string, number>();
    for (const inv of storeInventory) {
      qtyByProduct.set(inv.productId, (qtyByProduct.get(inv.productId) ?? 0) + inv.quantity);
    }

    const lowStockProducts = products
      .filter((p) => {
        const q = qtyByProduct.get(p.id) ?? 0;
        return q <= p.minStock;
      })
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        quantity: qtyByProduct.get(p.id) ?? 0,
        minStock: p.minStock,
      }));

    const nearExpiryCutoff = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const expiringBatches = state.batches.filter(
      (b) =>
        b.businessId === user.businessId &&
        (allStores || b.storeId === storeId) &&
        b.quantity > 0 &&
        b.expiryDate &&
        b.expiryDate <= nearExpiryCutoff
    );

    const customerOutstandingPaise = state.customers
      .filter((c) => c.businessId === user.businessId)
      .reduce((acc, c) => acc + c.outstandingUdhaarPaise, 0);

    const heldBillsCount = state.sales.filter(
      (s) =>
        s.businessId === user.businessId &&
        (allStores || s.storeId === storeId) &&
        s.status === "held"
    ).length;

    const unresolvedConflictsCount = state.sales.filter(
      (s) =>
        s.businessId === user.businessId &&
        s.syncConflict?.hasConflict &&
        !s.syncConflict.resolved
    ).length;

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.revenuePaise - a.revenuePaise)
      .slice(0, 5);

    const categorySales = Array.from(categorySalesMap.entries())
      .map(([category, revenuePaise]) => ({ category, revenuePaise }))
      .sort((a, b) => b.revenuePaise - a.revenuePaise);

    // 7-day sales trend
    const dailySeries: Array<{ label: string; salesPaise: number }> = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(startOfToday - i * 24 * 60 * 60 * 1000);
      const dayStart = d.getTime();
      const dayEnd = dayStart + 24 * 60 * 60 * 1000;
      const daySum = state.sales
        .filter(
          (s) =>
            s.businessId === user.businessId &&
            (allStores || s.storeId === storeId) &&
            (s.status === "completed" || s.status === "partial_return") &&
            new Date(s.createdAt).getTime() >= dayStart &&
            new Date(s.createdAt).getTime() < dayEnd
        )
        .reduce((acc, s) => acc + s.grandTotalPaise, 0);
      dailySeries.push({
        label: d.toLocaleDateString("en-IN", { weekday: "short" }),
        salesPaise: daySum,
      });
    }

    return NextResponse.json({
      storeId,
      range,
      cards: {
        salesTotalPaise,
        grossProfitPaise,
        ordersCount: relevantSales.length,
        heldBillsCount,
        totalProducts: products.length,
        lowStockCount: lowStockProducts.length,
        expiringBatchesCount: expiringBatches.length,
        customerOutstandingPaise,
        unresolvedConflictsCount,
      },
      paymentBreakdown,
      topProducts,
      categorySales,
      dailySeries,
      lowStockProducts: lowStockProducts.slice(0, 6),
      expiringBatches: expiringBatches.slice(0, 6),
      recentSales: state.sales
        .filter((s) => s.businessId === user.businessId && (allStores || s.storeId === storeId))
        .slice(0, 8),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
