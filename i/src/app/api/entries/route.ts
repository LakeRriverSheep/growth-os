import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { isEntryType, type DailyEntry, type EntryType } from "@/lib/entries";
import { upsertEntrySummary } from "@/lib/entrySummary";
import { withUndo } from "@/lib/undo";

// 规划反思条目
// GET    /api/entries?from=YYYY-MM-DD&to=YYYY-MM-DD → { entries: DailyEntry[] }（含 AI summary）
// POST   /api/entries   body { date, type, content?, summary? } → { ok, id }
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
    // 总结单独一张表：一次查回来，按「日期|类型」合并进条目对象
    const sums = await dbAll<Row>(
      "SELECT date, type, summary FROM entry_summaries WHERE date >= ? AND date <= ?",
      from,
      to,
    );
    const sumMap = new Map(
      sums.map((r) => [`${String(r.date)}|${String(r.type)}`, (r.summary as string) ?? ""]),
    );
    const entries = rows.map((r) => {
      const e = toEntry(r);
      return { ...e, summary: sumMap.get(`${e.date}|${e.type}`) ?? "" };
    });
    // 只有总结、还没落正文的极端情况（总结刚生成、自动保存还没触发）也补一条
    const seen = new Set(entries.map((e) => `${e.date}|${e.type}`));
    for (const r of sums) {
      const key = `${String(r.date)}|${String(r.type)}`;
      const summary = (r.summary as string) ?? "";
      if (summary && !seen.has(key)) {
        entries.push({
          id: 0,
          date: String(r.date),
          type: isEntryType(r.type) ? r.type : "plan",
          content: "",
          summary,
          updated_at: "",
        });
      }
    }
    entries.sort((a, b) => (a.date === b.date ? a.type.localeCompare(b.type) : a.date.localeCompare(b.date)));
    return NextResponse.json({ entries });
  } catch {
    return jsonErr("读取失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const date = strField(body.date, 10);
  if (!isDateStr(date)) return jsonErr("date 必须是 YYYY-MM-DD");
  const type: EntryType | null = isEntryType(body.type) ? body.type : null;
  if (!type) return jsonErr("type 不合法");

  // content 与 summary 独立：自动保存只传 content，AI 总结只传 summary，互不覆盖
  const hasContent = Object.prototype.hasOwnProperty.call(body, "content");
  const hasSummary = Object.prototype.hasOwnProperty.call(body, "summary");
  if (!hasContent && !hasSummary) return jsonErr("content 或 summary 至少传一个");

  try {
    let id = 0;
    if (hasContent) {
      const content = strField(body.content, MAX_CONTENT);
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
        id = Number(existing.id);
      } else {
        id = await dbRun(
          "INSERT INTO daily_entries (date, type, content, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))",
          date,
          type,
          content,
        );
      }
    }
    if (hasSummary) {
      const summary = typeof body.summary === "string" ? body.summary.slice(0, MAX_CONTENT) : "";
      await upsertEntrySummary(date, type, summary);
    }
    return NextResponse.json({ ok: true, id });
  } catch {
    return jsonErr("保存失败", 500);
  }
}

async function handleDELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");
  try {
    const row = await dbGet<Row>("SELECT date, type FROM daily_entries WHERE id = ?", id);
    await dbRun("DELETE FROM daily_entries WHERE id = ?", id);
    if (row) {
      await dbRun(
        "DELETE FROM entry_summaries WHERE date = ? AND type = ?",
        String(row.date),
        String(row.type),
      );
    }
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("删除失败", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("保存规划反思", handlePOST, { coalesceSec: 30 });
export const DELETE = withUndo("删除规划反思", handleDELETE);
