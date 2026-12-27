import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE, AUTH_MAX_AGE, authPassword, authToken, safeEqual } from "@/lib/auth";

// 登录：POST { password } → 成功下发 HttpOnly cookie（30 天）
export async function POST(request: NextRequest) {
  const expected = authPassword();
  if (!expected) {
    return NextResponse.json(
      { error: "服务端还没配置访问密码（环境变量 SITE_PASSWORD）" },
      { status: 503 },
    );
  }

  let password = "";
  try {
    const body = await request.json();
    password = String(body?.password ?? "");
  } catch {
    return NextResponse.json({ error: "请求格式不对" }, { status: 400 });
  }

  if (!safeEqual(password, expected)) {
    return NextResponse.json({ error: "密码不对" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(AUTH_COOKIE, await authToken(expected), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: AUTH_MAX_AGE,
  });
  return res;
}
