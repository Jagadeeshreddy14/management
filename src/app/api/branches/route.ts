import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized, HttpError } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { branchSchema } from "@/lib/validation/schemas";
import { appendAudit } from "@/lib/server/store-engine";

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "dashboard:view");
    const branches = state.stores.filter((s) => s.businessId === user.businessId);
    return NextResponse.json({ branches });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = branchSchema.parse(body);

    const branch = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      const dup = state.stores.some(
        (s) => s.businessId === user.businessId && s.code.toLowerCase() === parsed.code.toLowerCase()
      );
      if (dup) throw new HttpError(409, "Branch code already exists");

      const now = new Date().toISOString();
      const newStore = {
        id: `store_${crypto.randomUUID().slice(0, 8)}`,
        businessId: user.businessId,
        name: parsed.name,
        code: parsed.code.toUpperCase(),
        address: parsed.address,
        phone: parsed.phone,
        isPrimary: false,
        isActive: true,
        onlineOrderingEnabled: parsed.onlineOrderingEnabled,
        restrictDeliveryToZipcodes: true,
        serviceableZipcodes: [],
        createdAt: now,
        updatedAt: now,
      };
      state.stores.push(newStore);

      // Initialize zero inventory rows for all existing products in this new branch
      const bizProducts = state.products.filter(
        (p) => p.businessId === user.businessId && !p.deletedAt
      );
      for (const p of bizProducts) {
        state.inventory.push({
          id: `inv_${crypto.randomUUID().slice(0, 8)}`,
          businessId: user.businessId,
          storeId: newStore.id,
          productId: p.id,
          quantity: 0,
          reservedQuantity: 0,
          updatedAt: now,
        });
      }

      // Grant owner access to new branch
      const owner = state.users.find((u) => u.id === user.id);
      if (owner && !owner.storeIds.includes(newStore.id)) {
        owner.storeIds.push(newStore.id);
      }

      appendAudit(state, {
        businessId: user.businessId,
        storeId: newStore.id,
        user,
        action: "BRANCH_CREATED",
        entity: "store",
        entityId: newStore.id,
        details: `Created branch ${newStore.name} (${newStore.code})`,
      });

      return newStore;
    });

    return NextResponse.json({ branch }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
