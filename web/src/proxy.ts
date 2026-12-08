// Next 16 proxy (formerly middleware). Mounts Auth0's /auth/* routes and rolls sessions.
// With NEXT_PUBLIC_AUTH_DISABLED=true (local dev) it does nothing, so no Auth0 env is needed.
import { NextResponse } from "next/server";

export async function proxy(request: Request) {
  if (process.env.NEXT_PUBLIC_AUTH_DISABLED === "true") return NextResponse.next();
  const { auth0 } = await import("./lib/auth0");
  return auth0.middleware(request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|sitemap.xml|robots.txt).*)"],
};
