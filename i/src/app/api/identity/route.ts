import { NextRequest, NextResponse } from "next/server";
import { dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, jsonErr } from "@/lib/http";
import { IDENTITY_DEFAULT, type Identity, type IdentityNote } from "@/lib/identity";
import { withUndo } from "@/lib/undo";

// 身份层 CRUD：整份 JSON 存 identity 表（key='main'）
// GET  /api/identity            → 返回整份（库空时返回默认值）
// POST /api/identity            body: 完整 Identity → 整体写回

const KEY = "main";

function strArr(x: unknown, max = 400): string[] {
  return Array.isArray(x)
    ? x
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.slice(0, max))
    : [];
}

/** 字段缺失（旧版数据）时回落默认值；给了数组就用数组 */
function listOr(x: unknown, fallback: string[], max = 400): string[] {
  return Array.isArray(x) ? strArr(x, max) : fallback;
}

function sanitize(v: unknown): Identity {
  const d = IDENTITY_DEFAULT;
  if (!v || typeof v !== "object") return d;
  const o = v as Record<string, unknown>;
  const notes: IdentityNote[] = Array.isArray(o.notes)
    ? (o.notes as any[])
        .map((n) => ({
          title: typeof n?.title === "string" ? n.title.slice(0, 60) : "",
          text: typeof n?.text === "string" ? n.text.slice(0, 2000) : "",
        }))
        .filter((n) => n.title || n.text)
    : d.notes;
  return {
    updatedAt: typeof o.updatedAt === "string" ? o.updatedAt.slice(0, 20) : d.updatedAt,
    statement: typeof o.statement === "string" ? o.statement.slice(0, 500) : d.statement,
    traits: listOr(o.traits, d.traits, 60),
    profile: Array.isArray(o.profile)
      ? (o.profile as any[])
          .map((p) => ({
            group: typeof p?.group === "string" ? p.group.slice(0, 30) : "",
            tags: strArr(p?.tags, 60),
          }))
          .filter((p) => p.group)
      : d.profile,
    antiProfile: listOr(o.antiProfile, d.antiProfile),
    motives: listOr(o.motives, d.motives),
    actions: Array.isArray(o.actions)
      ? (o.actions as any[])
          .map((a) => ({
            goal: typeof a?.goal === "string" ? a.goal.slice(0, 40) : "",
            action: typeof a?.action === "string" ? a.action.slice(0, 600) : "",
          }))
          .filter((a) => a.goal)
      : d.actions,
    dailyMusts: listOr(o.dailyMusts, d.dailyMusts, 500),
    weeklyMusts: listOr(o.weeklyMusts, d.weeklyMusts, 500),
    reminders: listOr(o.reminders, d.reminders),
    notes,
    bans: listOr(o.bans, d.bans),
    quotes: listOr(o.quotes, d.quotes, 500),
    dailyQuestions: listOr(o.dailyQuestions, d.dailyQuestions),
    checklist: listOr(o.checklist, d.checklist, 60),
  };
}

export async function GET() {
  try {
    const row = await dbGet<Row>("SELECT data FROM identity WHERE `key` = ?", KEY);
    if (row?.data) {
      try {
        const parsed = JSON.parse(row.data as string);
        return NextResponse.json(sanitize(parsed));
      } catch {
        return NextResponse.json(IDENTITY_DEFAULT);
      }
    }
    return NextResponse.json(IDENTITY_DEFAULT);
  } catch {
    return jsonErr("读取身份层失败", 500);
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
    return jsonErr("保存身份层失败", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("保存身份层", handlePOST);
