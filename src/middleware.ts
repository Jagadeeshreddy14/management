import { NextRequest, NextResponse } from "next/server";

function getSessionRole(token: string | undefined): string | null {
  if (!token) return null;

  try {
    const encodedPayload = token.split(".")[0];
    if (!encodedPayload) return null;
    const base64 = encodedPayload.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
    const payload = JSON.parse(atob(padded)) as {
      role?: unknown;
      exp?: unknown;
    };
    if (
      typeof payload.role !== "string" ||
      typeof payload.exp !== "number" ||
      payload.exp <= Date.now()
    ) {
      return null;
    }
    return payload.role;
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  if (request.nextUrl.pathname === "/") {
    const role = getSessionRole(request.cookies.get("kirana_session")?.value);
    const roleLanding: Record<string, string> = {
      customer: "/shop",
      cashier: "/pos",
      inventory_staff: "/inventory",
      purchase_staff: "/products",
      delivery_person: "/delivery",
    };
    const destination = role ? roleLanding[role] : "/shop";

    if (destination) {
      const targetUrl = request.nextUrl.clone();
      targetUrl.pathname = destination;
      return NextResponse.redirect(targetUrl);
    }
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/"],
};
