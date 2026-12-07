import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (
    request.nextUrl.pathname === "/" &&
    !request.cookies.has("kirana_session")
  ) {
    const shopUrl = request.nextUrl.clone();
    shopUrl.pathname = "/shop";
    return NextResponse.redirect(shopUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/"],
};
