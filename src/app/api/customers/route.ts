import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getDatabaseState, mutateDatabaseState } from "@/lib/server/repository";
import { assertAuthorized } from "@/lib/server/auth";
import { getCurrentUserFromSession, handleApiError } from "@/lib/server/api-helpers";

const customerSchema = z.object({
  name: z.string().min(2).max(100),
  phone: z.string().regex(/^[6-9]\d{9}$/, "Valid 10-digit Indian mobile number required"),
  address: z.string().max(240).optional(),
  creditLimitPaise: z.number().int().min(0).default(500000),
});

export async function GET() {
  try {
    const state = await getDatabaseState();
    const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:bill");
    const customers = state.customers.filter((c) => c.businessId === user.businessId);
    return NextResponse.json({ customers });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = customerSchema.parse(body);

    const customer = await mutateDatabaseState(async (state) => {
      const user = assertAuthorized(await getCurrentUserFromSession(state), "pos:bill");
      const created = {
        id: `cust_${crypto.randomUUID().slice(0, 8)}`,
        businessId: user.businessId,
        name: parsed.name,
        phone: parsed.phone,
        address: parsed.address,
        creditLimitPaise: parsed.creditLimitPaise,
        outstandingUdhaarPaise: 0,
        loyaltyPoints: 0,
        totalPurchasesPaise: 0,
        createdAt: new Date().toISOString(),
      };
      state.customers.push(created);
      return created;
    });

    return NextResponse.json({ customer }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
