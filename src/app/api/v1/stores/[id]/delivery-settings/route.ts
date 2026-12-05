import { NextRequest, NextResponse } from "next/server";
import { mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";
import { storeDeliverySettingsSchema } from "@/lib/validation/schemas";
import { updateStoreDeliverySettingsInState } from "@/lib/server/store-engine";

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = storeDeliverySettingsSchema.parse(body);

    const store = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "settings:manage");
      return updateStoreDeliverySettingsInState(state, user, id, parsed);
    });

    return NextResponse.json({ store });
  } catch (err) {
    return handleApiError(err);
  }
}
