import { NextRequest, NextResponse } from "next/server";
import { dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, jsonErr } from "@/lib/http";
import { REFLECT_QUESTIONS, type ReflectQuestion } from "@/lib/entries";
import { withUndo } from "@/lib/undo";

// 反思引导问题模板的增删改查
// 整份 JSON 存 identity 表 key='reflect_questions'
// GET  /api/reflect-questions → ReflectQuestion[]（库空时返回默认种子）
// POST /api/reflect-questions body: ReflectQuestion[] → 整体写回

const KEY = "reflect_questions";

function sanitize(v: unknown): ReflectQuestion[] {
  if (!Array.isArray(v)) return REFLECT_QUESTIONS;
  const out = (v as unknown[])
    .map((x) => {
      if (!x || typeof x !== "object") return null;
      const o = x as Record<string, unknown>;
      const key = typeof o.key === "string" ? o.key.slice(0, 40) : "";
      const label = typeof o.label === "string" ? o.label.slice(0, 40) : "";
      const hint = typeof o.hint === "string" ? o.hint.slice(0, 120) : "";
      if (!key || !label) return null;
      return { key, label, hint };
    })
    .filter((x): x is ReflectQuestion => !!x);
  return out;
}

export async function GET() {
  try {
    const row = await dbGet<Row>("SELECT data FROM identity WHERE `key` = ?", KEY);
    if (row?.data) {
      try {
        return NextResponse.json(sanitize(JSON.parse(row.data as string)));
      } catch {
        return NextResponse.json(REFLECT_QUESTIONS);
      }
    }
    return NextResponse.json(REFLECT_QUESTIONS);
  } catch {
    return jsonErr("读取反思问题失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 数组");
  const data = sanitize(body);
  try {
    await dbRun(
      `INSERT INTO identity (\`key\`, data, updated_at)
       VALUES (?, ?, datetime('now', 'localtime'))
       ON CONFLICT(\`key\`) DO UPDATE SET
         data = excluded.data,
         updated_at = excluded.updated_at`,
      KEY,
      JSON.stringify(data),
    );
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("保存反思问题失败", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("保存反思问题", handlePOST);
