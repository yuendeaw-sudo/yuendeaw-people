import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";
import { isWorkSiteHost, peopleSiteUrl, workSiteAllows, workSiteNeedsSession } from "@/lib/work-site";

export async function middleware(request: NextRequest) {
  if (["/robots.txt", "/sitemap.xml"].includes(request.nextUrl.pathname)) return NextResponse.next();
  // The AI gateway verifies its own host-bound office session on every request.
  if (request.nextUrl.hostname === "aioffice.yuendeaw.com") return NextResponse.next();
  // work.yuendeaw.com renders only the Work workspace; People OS pages live on people.yuendeaw.com.
  // Same Host header the beforeFiles rewrite and the layout read (nextUrl can carry the server bind host).
  const workHost = isWorkSiteHost(request.headers.get("host") ?? request.nextUrl.hostname);
  if (workHost && !workSiteAllows(request.nextUrl.pathname)) {
    return NextResponse.redirect(peopleSiteUrl(request.nextUrl.pathname, request.nextUrl.search));
  }
  // The standalone internship presentation contains no HR data or live application API.
  // Match this namespace exactly; all existing staff routes retain session checks.
  const publicInternshipPath = request.nextUrl.pathname;
  if (publicInternshipPath === "/join-crew" || publicInternshipPath.startsWith("/join-crew/") || publicInternshipPath === "/apply/team" || publicInternshipPath === "/internship" || publicInternshipPath.startsWith("/internship/")) {
    return NextResponse.next();
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh session — required by @supabase/ssr
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;

  // Public routes (no auth required)
  // On the Work host "/" is the Work home, so a signed-out visitor signs in first.
  const isPublic = !(workHost && workSiteNeedsSession(path)) && (
    path === "/" ||
    path === "/office" ||
    path === "/oauth/consent" ||
    path.startsWith("/login") ||
    path.startsWith("/apply") || // public application forms
    path.startsWith("/api") || // API routes self-authorize (cron secret, session, etc.)
    path.startsWith("/auth"));

  if (!user && !isPublic) {
    const url = new URL("/login", request.url);
    // PPL-84: เก็บ query ด้วย (เช่น ?eval=…&from=email จากอีเมลสรุปเช้า) — localReturnPath ฝั่ง login รองรับ query อยู่แล้ว
    url.searchParams.set("next", path + request.nextUrl.search);
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    // run on everything except next internals & static assets
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
