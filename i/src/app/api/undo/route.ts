// 全局撤销：看下一步能撤什么 / 执行撤销
// GET  /api/undo → { label, remaining }    label=最近一步的动作名，remaining=可撤销步数
// POST /api/undo → { ok, label, remaining } | { ok: false, error }

import { NextResponse } from "next/server";
import { dbGet } from "@/lib/db";
import { undoLast } from "@/lib/undo";

export async function GET() {
  try {
    const last = await dbGet<{ label: string }>("SELECT label FROM undo_log ORDER BY id DESC LIMIT 1");
    const cnt = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM undo_log");
    return NextResponse.json({ label: last?.label ?? "", remaining: Number(cnt?.c ?? 0) });
  } catch {
    return NextResponse.json({ label: "", remaining: 0 });
  }
}

export async function POST() {
  try {
    const r = await undoLast();
    return NextResponse.json(r, { status: r.ok ? 200 : 400 });
  } catch {
    return NextResponse.json({ ok: false, error: "撤销失败，请稍后再试" }, { status: 500 });
  }
}
