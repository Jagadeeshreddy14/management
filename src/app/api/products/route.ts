import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import {
  getCurrentUserFromSession,
  handleApiError,
  resolveStoreIdForUser,
} from "@/lib/server/api-helpers";
import { productInputSchema } from "@/lib/validation/schemas";
import { upsertProductInState } from "@/lib/server/store-engine";
import { getProductImageUrl } from "@/lib/product-images";

export async function GET(req: NextRequest) {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "products:view");
    const storeIdParam = req.nextUrl.searchParams.get("storeId");
    const storeId = resolveStoreIdForUser(user, storeIdParam, state);

    const search = (req.nextUrl.searchParams.get("q") || "").trim().toLowerCase();
    const categoryId = req.nextUrl.searchParams.get("categoryId") || "";

    const categories = state.categories.filter((c) => c.businessId === user.businessId);
    const invMap = new Map(
      state.inventory
        .filter((i) => i.businessId === user.businessId && i.storeId === storeId)
        .map((i) => [i.productId, i.quantity])
    );

    const products = state.products
      .filter((p) => p.businessId === user.businessId && !p.deletedAt)
      .filter((p) => (categoryId ? p.categoryId === categoryId : true))
      .filter((p) => {
        if (!search) return true;
        const inVariants = p.variants.some(
          (v) =>
            v.barcode.toLowerCase().includes(search) || v.sku.toLowerCase().includes(search)
        );
        return (
          p.name.toLowerCase().includes(search) ||
          p.sku.toLowerCase().includes(search) ||
          p.barcode.toLowerCase().includes(search) ||
          p.brand.toLowerCase().includes(search) ||
          inVariants
        );
      })
      .map((p) => ({
        ...p,
        imageUrl: getProductImageUrl(p),
        stockQuantity: invMap.get(p.id) ?? 0,
      }));

    return NextResponse.json({ products, categories, storeId });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = productInputSchema.parse(body);

    const product = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "products:write");
      return upsertProductInState(state, user, parsed);
    });

    return NextResponse.json({ product }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
