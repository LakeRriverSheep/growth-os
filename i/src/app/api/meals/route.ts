import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { isMealKey, type MealLog, type MealKey } from "@/lib/meals";
import { withUndo } from "@/lib/undo";

// 饮食记录（三餐）
// GET    /api/meals?from=YYYY-MM-DD&to=YYYY-MM-DD → { logs: MealLog[] }
// POST   /api/meals   body { date, meal, images[], note } → { ok, id }
// DELETE /api/meals?id=1 → { ok }

const MAX_IMAGES = 9;
const MAX_IMAGE_SIZE = 3 * 1024 * 1024; // 单图 3MB（前端已压缩到 3MB 内，后端兜底拦截）

function parseImages(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((x): x is string => typeof x === "string" && x.startsWith("data:image/"))
    .filter((x) => x.length <= MAX_IMAGE_SIZE)
    .slice(0, MAX_IMAGES);
}

function toLog(r: Row): MealLog {
  let images: string[] = [];
  try {
    const parsed = JSON.parse((r.images as string) || "[]");
    if (Array.isArray(parsed)) images = parsed.filter((x) => typeof x === "string");
  } catch {
    images = [];
  }
  return {
    id: Number(r.id),
    date: (r.date as string) ?? "",
    meal: isMealKey(r.meal) ? r.meal : "breakfast",
    images,
    note: (r.note as string) ?? "",
    updated_at: (r.updated_at as string) ?? "",
  };
}

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get("from") ?? "";
  const to = req.nextUrl.searchParams.get("to") ?? "";
  if (!isDateStr(from) || !isDateStr(to)) return jsonErr("from / to 必须是 YYYY-MM-DD");
  try {
    const rows = await dbAll<Row>(
      "SELECT * FROM meal_logs WHERE date >= ? AND date <= ? ORDER BY date, meal",
      from,
      to,
    );
    return NextResponse.json({ logs: rows.map(toLog) });
  } catch {
    return jsonErr("读取记录失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const date = strField(body.date, 10);
  if (!isDateStr(date)) return jsonErr("date 必须是 YYYY-MM-DD");
  const meal = isMealKey(body.meal) ? body.meal : null;
  if (!meal) return jsonErr("meal 不合法");
  const images = parseImages(body.images);
  const note = strField(body.note, 2000).trim();
  if (images.length === 0 && !note) return jsonErr("请至少记录一张图片或一句感受");

  try {
    // 同一顿 upsert：当天同餐已有记录则覆盖
    const existing = await dbGet<Row>(
      "SELECT id FROM meal_logs WHERE date = ? AND meal = ?",
      date,
      meal,
    );
    if (existing) {
      await dbRun(
        "UPDATE meal_logs SET images = ?, note = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        JSON.stringify(images),
        note,
        Number(existing.id),
      );
      return NextResponse.json({ ok: true, id: Number(existing.id) });
    }
    const id = await dbRun(
      "INSERT INTO meal_logs (date, meal, images, note, updated_at) VALUES (?, ?, ?, ?, datetime('now','localtime'))",
      date,
      meal,
      JSON.stringify(images),
      note,
    );
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    // 打印真实错误，便于定位（图片超长/列类型不足等）
    console.error("[meals] save failed:", e);
    return jsonErr("保存记录失败，可能是图片太大，请尝试压缩后重试", 500);
  }
}

async function handleDELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");
  try {
    await dbRun("DELETE FROM meal_logs WHERE id = ?", id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("删除记录失败", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("记录饮食", handlePOST);
export const DELETE = withUndo("删除饮食", handleDELETE);
