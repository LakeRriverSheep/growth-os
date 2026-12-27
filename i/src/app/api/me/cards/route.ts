import { NextRequest, NextResponse } from "next/server";
import { dbAll } from "@/lib/db";
import { AUTH_COOKIE, isAuthed } from "@/lib/auth";

// 「我」页的思想卡片分区：只读，复用整站登录态（无需 APP_TOKEN）
// 数据仍来自 cards 表，与旧 /cards.html 完全同源，不迁移、不改写用户数据
export async function GET(req: NextRequest) {
  if (!(await isAuthed(req.cookies.get(AUTH_COOKIE)?.value))) {
    return NextResponse.json({ error: "未登录" }, { status: 401 });
  }
  try {
    const rows = await dbAll<{ id: string; data: string; updated: number }>(
      "SELECT id, data, updated FROM cards",
    );
    const cards = rows.map((r) => {
      try {
        return { id: r.id, updated: r.updated, ...(JSON.parse(r.data) as Record<string, unknown>) };
      } catch {
        return { id: r.id, updated: r.updated };
      }
    });
    cards.sort((a, b) => Number(b.updated ?? 0) - Number(a.updated ?? 0));
    return NextResponse.json({ cards });
  } catch {
    return NextResponse.json({ error: "读取卡片失败" }, { status: 500 });
  }
}
