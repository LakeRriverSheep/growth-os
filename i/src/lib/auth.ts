// 整站访问密码（单用户密码门）
// - 密码来自环境变量 SITE_PASSWORD（本地写 .env.local；线上在微信云托管控制台配置）
// - 登录成功后下发 HttpOnly cookie，值为 HMAC-SHA256(SITE_PASSWORD, "i-auth-v1")，30 天有效
// - 没配 SITE_PASSWORD 时一律视为未登录（fail closed），不会裸奔
// - 改密码 → 旧 cookie 自动失效

export const AUTH_COOKIE = "i_auth";
export const AUTH_MAX_AGE = 60 * 60 * 24 * 30; // 30 天

export function authPassword(): string {
  return (process.env.SITE_PASSWORD ?? "").trim();
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// 用 Web Crypto（proxy 与 route 都能用）
export async function authToken(password: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode("i-auth-v1"));
  return b64url(new Uint8Array(sig));
}

// 定长比较，避免时序泄漏
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function isAuthed(cookieValue: string | undefined | null): Promise<boolean> {
  const pw = authPassword();
  if (!pw || !cookieValue) return false;
  return safeEqual(cookieValue, await authToken(pw));
}
