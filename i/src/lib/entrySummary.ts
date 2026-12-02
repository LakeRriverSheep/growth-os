// AI 总结的持久化：按「日期 + 类型」存到 entry_summaries，与 daily_entries 正文分开。
// 这样重新打开页面、或切到周视图，总结都还在；正文改动也不会把总结写丢。
import { dbGet, dbRun } from "./db";

export async function upsertEntrySummary(
  date: string,
  type: string,
  summary: string,
): Promise<void> {
  const existing = await dbGet<{ x: number }>(
    "SELECT 1 AS x FROM entry_summaries WHERE date = ? AND type = ?",
    date,
    type,
  );
  if (existing) {
    await dbRun(
      "UPDATE entry_summaries SET summary = ?, updated_at = datetime('now','localtime') WHERE date = ? AND type = ?",
      summary,
      date,
      type,
    );
    return;
  }
  await dbRun(
    "INSERT INTO entry_summaries (date, type, summary, updated_at) VALUES (?, ?, ?, datetime('now','localtime'))",
    date,
    type,
    summary,
  );
}
