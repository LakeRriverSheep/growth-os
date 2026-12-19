import { NextResponse } from "next/server";
import { dbGet } from "@/lib/db";

// 健康检查：部署后访问 /api/health
// 返回 {"ok":true,"db":"up"} 表示应用和数据库都正常
export async function GET() {
  try {
    const row = await dbGet<{ ok: number | string }>("SELECT 1 AS ok");
    const dbUp = String(row?.ok) === "1";
    return NextResponse.json({
      ok: dbUp,
      db: dbUp ? "up" : "down",
      time: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      { ok: false, db: "down", time: new Date().toISOString() },
      { status: 500 },
    );
  }
}
