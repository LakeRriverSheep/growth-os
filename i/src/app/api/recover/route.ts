// 数据恢复专用（只读诊断）：从 undo_log 快照里盘点 events 数据，确认丢失前的最新完整快照。
// GET /api/recover → 当前表行数 + 每条 undo 快照里 events/event_overrides 的行数 + 最佳候选的标题预览
// 只读，不改任何数据；等确认后再写恢复逻辑。

import { NextResponse } from "next/server";
import { dbAll, dbGet } from "@/lib/db";

type UndoRow = {
  id: number;
  label: string;
  created_at: unknown;
  payload: string;
};

// Date 在快照里被 replacer 存成 {$d: ISO}，这里只数行数/取标题，无需精确还原 Date
function parsePayload(payload: string): {
  tables: Record<string, unknown[]>;
  events: unknown[];
  overrides: unknown[];
} {
  const empty = { tables: {}, events: [], overrides: [] };
  try {
    const parsed = JSON.parse(payload) as { tables?: Record<string, unknown[]> };
    const tables = parsed?.tables ?? {};
    const events = Array.isArray(tables.events) ? tables.events : [];
    const overrides = Array.isArray(tables.event_overrides) ? tables.event_overrides : [];
    return { tables, events, overrides };
  } catch {
    return empty;
  }
}

function fmt(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 19);
  if (typeof v === "string") return v.replace("T", " ").slice(0, 19);
  return String(v ?? "");
}

export async function GET() {
  try {
    const nowEvents = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM events");
    const nowOverrides = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM event_overrides");

    const rows = await dbAll<UndoRow>(
      "SELECT id, label, created_at, payload FROM undo_log ORDER BY id DESC",
    );

    const snapshots = rows.map((r) => {
      const { tables, events, overrides } = parsePayload(r.payload);
      return {
        id: r.id,
        label: r.label,
        created_at: fmt(r.created_at),
        tables: Object.keys(tables),
        events: events.length,
        overrides: overrides.length,
        payloadBytes: r.payload?.length ?? 0,
      };
    });

    // 最佳候选：events 行数最多的那条快照（丢失前的最后完整状态）
    let best: UndoRow | null = null;
    let bestEvents = -1;
    for (const r of rows) {
      const { events } = parsePayload(r.payload);
      if (events.length > bestEvents) {
        bestEvents = events.length;
        best = r;
      }
    }

    let bestPreview: string[] = [];
    let bestMeta: Record<string, unknown> = {};
    if (best) {
      const { events, overrides } = parsePayload(best.payload);
      bestMeta = {
        id: best.id,
        label: best.label,
        created_at: fmt(best.created_at),
        events: events.length,
        overrides: overrides.length,
      };
      const seen = new Set<string>();
      for (const e of events) {
        const t = (e as { title?: unknown }).title;
        if (t && typeof t === "string" && !seen.has(t)) {
          seen.add(t);
          bestPreview.push(t);
          if (bestPreview.length >= 40) break;
        }
      }
    }

    return NextResponse.json({
      now: {
        events: nowEvents?.c ?? 0,
        overrides: nowOverrides?.c ?? 0,
      },
      undoCount: rows.length,
      snapshots,
      best: bestMeta,
      bestPreview,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}
