import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { PRIVATE_NO_STORE_HEADERS } from "@/lib/security/redact";

const PROTECTED_PREFIXES = [
  "/dashboard",
  "/scan",
  "/reports",
  "/history",
  "/remediation",
  "/documents",
  "/settings",
  "/status",
];
const AUTH_PAGES = ["/sign-in", "/sign-up"];

export default function proxy(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const hasToken = Boolean(token && token.startsWith("shw_"));
  const { pathname } = request.nextUrl;

  const isProtected = PROTECTED_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );

  if (!hasToken && isProtected) {
    const url = request.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = `?next=${encodeURIComponent(pathname)}`;
    return NextResponse.redirect(url);
  }

  if (hasToken && AUTH_PAGES.includes(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  const res = NextResponse.next();
  if (isProtected) {
    for (const [k, v] of Object.entries(PRIVATE_NO_STORE_HEADERS)) {
      res.headers.set(k, v);
    }
  }
  return res;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/scan/:path*",
    "/reports/:path*",
    "/history/:path*",
    "/remediation/:path*",
    "/documents/:path*",
    "/settings/:path*",
    "/status/:path*",
    "/sign-in",
    "/sign-up",
  ],
};
