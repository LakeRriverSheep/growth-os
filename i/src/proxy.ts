import { NextResponse, type NextRequest } from "next/server";
import { AUTH_COOKIE, isAuthed } from "@/lib/auth";

// 整站密码门：除登录页、登录接口、健康检查、静态资源外，一律要求已登录
// 未登录：页面 → 302 到 /login?next=...；API → 401 JSON
const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/health",
  "/robots.txt",
  "/favicon.ico",
  "/icon.png",
  "/manifest.webmanifest",
]);

export default async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // 临时开关：环境变量 AUTH_OPEN=1 时关闭整站密码门（审核/调试期间用）
  // 审核完删掉这个变量或改成 0，重新部署即恢复登录墙
  if (process.env.AUTH_OPEN === "1") return NextResponse.next();

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  // 首页公开：访客能看到完整首页 + 底部备案号；点进任何板块才要求登录
  if (pathname === "/") return NextResponse.next();
  if (pathname.startsWith("/_next/") || pathname.startsWith("/icons/")) {
    return NextResponse.next();
  }

  const ok = await isAuthed(request.cookies.get(AUTH_COOKIE)?.value);
  if (ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }

  const url = request.nextUrl.clone();
  url.pathname = "/login";
  url.search = "";
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|icon\\.png|icons/|manifest\\.webmanifest).*)",
  ],
};
