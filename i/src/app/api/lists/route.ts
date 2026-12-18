import { NextRequest, NextResponse } from "next/server";
import { dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, jsonErr } from "@/lib/http";
import {
  BEHAVIORS,
  COMPETENCE,
  type BehaviorItem,
  type CompetenceGroup,
} from "@/lib/dailyGoals";
import { withUndo } from "@/lib/undo";

// 今日提醒两类清单（每天会做的事 + 认知/见识/能力）的增删改查
// 整份 JSON 存 identity 表 key='lists'
// GET  /api/lists → { behaviors, competence }（库空时返回默认种子）
// POST /api/lists body: { behaviors, competence } → 整体写回

const KEY = "lists";

function strItem(v: unknown, maxLabel = 60, maxDesc = 200): { key: string; label: string; desc: string } | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const key = typeof o.key === "string" ? o.key.slice(0, 40) : "";
  const label = typeof o.label === "string" ? o.label.slice(0, maxLabel) : "";
  const desc = typeof o.desc === "string" ? o.desc.slice(0, maxDesc) : "";
  if (!key || !label) return null;
  return { key, label, desc };
}

function sanitize(v: unknown): { behaviors: BehaviorItem[]; competence: CompetenceGroup[] } {
  const def = { behaviors: BEHAVIORS, competence: COMPETENCE };
  if (!v || typeof v !== "object") return def;
  const o = v as Record<string, unknown>;
  const behaviors = Array.isArray(o.behaviors)
    ? (o.behaviors as unknown[]).map((x) => strItem(x)).filter((x): x is BehaviorItem => !!x)
    : def.behaviors;
  const competence = Array.isArray(o.competence)
    ? (o.competence as unknown[])
        .map((g) => {
          if (!g || typeof g !== "object") return null;
          const gg = g as Record<string, unknown>;
          const group = typeof gg.group === "string" ? gg.group.slice(0, 30) : "";
          const items = Array.isArray(gg.items)
            ? (gg.items as unknown[]).map((x) => strItem(x)).filter((x): x is { key: string; label: string; desc: string } => !!x)
            : [];
          if (!group) return null;
          return { group, items };
        })
        .filter((x): x is CompetenceGroup => !!x)
    : def.competence;
  return { behaviors, competence };
}

export async function GET() {
  try {
    const row = await dbGet<Row>("SELECT data FROM identity WHERE `key` = ?", KEY);
    if (row?.data) {
      try {
        return NextResponse.json(sanitize(JSON.parse(row.data as string)));
      } catch {
        return NextResponse.json(sanitize(null));
      }
    }
    return NextResponse.json(sanitize(null));
  } catch {
    return jsonErr("读取清单失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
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
    return jsonErr("保存清单失败", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("保存清单", handlePOST, { coalesceSec: 30 });
