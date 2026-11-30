import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { isEntryType, type DailyEntry, type EntryType } from "@/lib/entries";

// 规划反思条目
// GET    /api/entries?from=YYYY-MM-DD&to=YYYY-MM-DD → { entries: DailyEntry[] }
// POST   /api/entries   body { date, type, content } → { ok, id }
// DELETE /api/entries?id=1 → { ok }

const MAX_CONTENT = 20000;

function toEntry(r: Row): DailyEntry {
  return {
    id: Number(r.id),
    date: (r.date as string) ?? "",
    type: isEntryType(r.type) ? r.type : "plan",
    content: (r.content as string) ?? "",
    updated_at: (r.updated_at as string) ?? "",
  };
}

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get("from") ?? "";
  const to = req.nextUrl.searchParams.get("to") ?? "";
  if (!isDateStr(from) || !isDateStr(to)) return jsonErr("from / to 必须是 YYYY-MM-DD");
  try {
    const rows = await dbAll<Row>(
      "SELECT * FROM daily_entries WHERE date >= ? AND date <= ? ORDER BY date, type",
      from,
      to,
    );
    return NextResponse.json({ entries: rows.map(toEntry) });
  } catch {
    return jsonErr("读取失败", 500);
  }
}

export async function POST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const date = strField(body.date, 10);
  if (!isDateStr(date)) return jsonErr("date 必须是 YYYY-MM-DD");
  const type: EntryType | null = isEntryType(body.type) ? body.type : null;
  if (!type) return jsonErr("type 不合法");
  const content = strField(body.content, MAX_CONTENT);

  try {
    // 同天同类 upsert
    const existing = await dbGet<Row>(
      "SELECT id FROM daily_entries WHERE date = ? AND type = ?",
      date,
      type,
    );
    if (existing) {
      await dbRun(
        "UPDATE daily_entries SET content = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        content,
        Number(existing.id),
      );
      return NextResponse.json({ ok: true, id: Number(existing.id) });
    }
    const id = await dbRun(
      "INSERT INTO daily_entries (date, type, content, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))",
      date,
      type,
      content,
    );
    return NextResponse.json({ ok: true, id });
  } catch {
    return jsonErr("保存失败", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");
  try {
    await dbRun("DELETE FROM daily_entries WHERE id = ?", id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("删除失败", 500);
  }
}
