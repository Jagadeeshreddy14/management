import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { toggleStoreBranchStatusInState } from "@/lib/server/store-engine";

const statusSchema = z.object({
  isActive: z.boolean().optional(),
  acceptsOrders: z.boolean().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = statusSchema.parse(body);

    const store = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return toggleStoreBranchStatusInState(state, user, id, parsed);
    });

    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}
