import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { businessSettingsSchema } from "@/lib/validation/schemas";
import { appendAudit } from "@/lib/server/store-engine";

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:view");
    const business = state.businesses.find((b) => b.id === user.businessId);
    if (!business) throw new HttpError(404, "Business not found");
    const branches = state.stores.filter((s) => s.businessId === user.businessId);
    const categories = state.categories.filter((c) => c.businessId === user.businessId);
    return NextResponse.json({ business, branches, categories });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = businessSettingsSchema.parse(body);

    const updated = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      const biz = state.businesses.find((b) => b.id === user.businessId);
      if (!biz) throw new HttpError(404, "Business not found");

      Object.assign(biz, parsed, { updatedAt: new Date().toISOString() });

      appendAudit(state, {
        businessId: user.businessId,
        user,
        action: "SETTINGS_UPDATED",
        entity: "business",
        entityId: biz.id,
        details: `Updated business/GST settings for ${biz.name}`,
      });
      return biz;
    });

    return NextResponse.json({ business: updated });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const categoryName = typeof body?.categoryName === "string" ? body.categoryName.trim() : "";
    if (!categoryName) {
      throw new HttpError(400, "Category name is required");
    }

    const category = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "products:write");
      const exists = state.categories.some(
        (c) => c.businessId === user.businessId && c.name.toLowerCase() === categoryName.toLowerCase()
      );
      if (exists) throw new HttpError(409, "Category already exists");
      const cat = {
        id: `cat_${crypto.randomUUID().slice(0, 8)}`,
        businessId: user.businessId,
        name: categoryName,
        isActive: true,
        createdAt: new Date().toISOString(),
      };
      state.categories.push(cat);
      return cat;
    });

    return NextResponse.json({ category }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
