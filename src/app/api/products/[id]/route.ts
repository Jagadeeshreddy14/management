import { NextRequest, NextResponse } from "next/server";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { productInputSchema } from "@/lib/validation/schemas";
import { appendAudit, upsertProductInState } from "@/lib/server/store-engine";

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = productInputSchema.parse(body);

    const product = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "products:write");
      return upsertProductInState(state, user, { ...parsed, id });
    });

    return NextResponse.json({ product });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "products:write");
      const product = state.products.find(
        (p) => p.id === id && p.businessId === user.businessId && !p.deletedAt
      );
      if (!product) throw new HttpError(404, "Product not found");
      product.deletedAt = new Date().toISOString();
      product.isActive = false;

      appendAudit(state, {
        businessId: user.businessId,
        user,
        action: "PRODUCT_DELETED",
        entity: "product",
        entityId: id,
        details: `Soft-deleted product ${product.name} (${product.sku})`,
      });
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
