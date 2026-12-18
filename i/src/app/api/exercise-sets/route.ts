import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun } from "@/lib/db";
import { safeJson, isDateStr, strField, jsonErr } from "@/lib/http";
import { withUndo } from "@/lib/undo";

// 一组一行：同一动作一天可以有多组、每组重量次数各不相同。
// GET    /api/exercise-sets?date=2026-11-30            → 那天全部组（按 id 升序 = 做的顺序）
// POST   { date, name, weight, reps, rest? }           → 追加一组，返回 { ok, id }
// PATCH  { id, weight?, reps? }                        → 改某一组
// DELETE ?id=1                                         → 删某一组
// DELETE ?date=...&name=...                            → 删掉整个动作（它当天所有组）

type SetRow = {
  id: number;
  date: string;
  exercise_name: string;
  weight: string;
  reps: string;
  rest_sec: number;
  done_at: string;
};

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date") ?? "";
  const from = req.nextUrl.searchParams.get("from") ?? "";
  const to = req.nextUrl.searchParams.get("to") ?? "";

  // 周视图：?from=YYYY-MM-DD&to=YYYY-MM-DD（含首尾），一次性拉整周
  if (isDateStr(from) && isDateStr(to)) {
    try {
      const rows = await dbAll<SetRow>(
        "SELECT id, date, exercise_name, weight, reps, rest_sec, done_at FROM exercise_sets WHERE date >= ? AND date <= ? ORDER BY date ASC, id ASC",
        from,
        to,
      );
      return NextResponse.json(rows);
    } catch {
      return jsonErr("读取训练组失败", 500);
    }
  }

  if (!isDateStr(date)) return jsonErr("date 必填，格式应为 YYYY-MM-DD");
  try {
    const rows = await dbAll<SetRow>(
      "SELECT id, date, exercise_name, weight, reps, rest_sec, done_at FROM exercise_sets WHERE date = ? ORDER BY id ASC",
      date,
    );
    return NextResponse.json(rows);
  } catch {
    return jsonErr("读取训练组失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");

  const date = typeof body.date === "string" ? body.date : "";
  const name = strField(body.name, 120);
  if (!isDateStr(date) || !name) return jsonErr("date 与 name 必填（date 格式 YYYY-MM-DD）");

  const weight = strField(body.weight, 50);
  const reps = strField(body.reps, 50);
  const rest = Number(body.rest);
  const restSec = Number.isFinite(rest) && rest > 0 ? Math.min(Math.round(rest), 3600) : 0;
  const doneAt = strField(body.doneAt, 16);
  // 一次建多组（「直接设组数」用）：count=4 → 连插 4 行，返回 ids
  const countRaw = Math.floor(Number(body.count));
  const count = Number.isFinite(countRaw) && countRaw > 1 ? Math.min(countRaw, 30) : 1;

  try {
    const ids: number[] = [];
    for (let i = 0; i < count; i++) {
      const id = await dbRun(
        "INSERT INTO exercise_sets (date, exercise_name, weight, reps, rest_sec, done_at) VALUES (?, ?, ?, ?, ?, ?)",
        date,
        name,
        weight,
        reps,
        restSec,
        doneAt,
      );
      ids.push(Number(id));
    }
    return NextResponse.json({ ok: true, id: ids[0] ?? 0, ids });
  } catch {
    return jsonErr("保存这一组失败，请稍后重试", 500);
  }
}

async function handlePATCH(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");

  const id = Number(body.id);
  if (!Number.isFinite(id) || id <= 0) return jsonErr("id 必填");

  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (typeof body.weight === "string") {
    sets.push("weight = ?");
    params.push(strField(body.weight, 50));
  }
  if (typeof body.reps === "string") {
    sets.push("reps = ?");
    params.push(strField(body.reps, 50));
  }
  if (typeof body.doneAt === "string") {
    sets.push("done_at = ?");
    params.push(strField(body.doneAt, 16));
  }
  if (!sets.length) return jsonErr("没有要改的字段");

  try {
    await dbRun(`UPDATE exercise_sets SET ${sets.join(", ")} WHERE id = ?`, ...params, id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("修改这一组失败，请稍后重试", 500);
  }
}

async function handleDELETE(req: NextRequest) {
  const idRaw = req.nextUrl.searchParams.get("id");
  const date = req.nextUrl.searchParams.get("date") ?? "";
  const name = req.nextUrl.searchParams.get("name") ?? "";

  try {
    if (idRaw) {
      const id = Number(idRaw);
      if (!Number.isFinite(id) || id <= 0) return jsonErr("id 不合法");
      await dbRun("DELETE FROM exercise_sets WHERE id = ?", id);
      return NextResponse.json({ ok: true });
    }
    if (!isDateStr(date) || !name) {
      return jsonErr("要删单组给 id；要删整个动作给 date + name");
    }
    const n = await dbGet<{ c: number }>(
      "SELECT COUNT(*) AS c FROM exercise_sets WHERE date = ? AND exercise_name = ?",
      date,
      name,
    );
    await dbRun("DELETE FROM exercise_sets WHERE date = ? AND exercise_name = ?", date, name);
    return NextResponse.json({ ok: true, deleted: Number(n?.c ?? 0) });  } catch {
    return jsonErr("删除失败，请稍后重试", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("记录训练组", handlePOST);
export const PATCH = withUndo("修改训练组", handlePATCH);
export const DELETE = withUndo("删除训练组", handleDELETE);
