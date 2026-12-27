// 数据恢复接口：
// GET  /api/recover            → 只读诊断：当前表行数 + 每条 undo 快照里 events/overrides 行数 + 最佳候选标题预览
// POST /api/recover            → 执行恢复：从最佳快照（或 body.id 指定）还原 events / event_overrides
//                                恢复前自动把当前 events + overrides 备份到 recover_backup 表，可回滚。

import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";

type UndoRow = {
  id: number;
  label: string;
  created_at: unknown;
  payload: string;
};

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

function str(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 19).replace("T", " ");
  return String(v);
}

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Date → {$d: ISO}（与 undo_log 快照同格式，便于备份后原样回滚）
function replacer(_k: string, v: unknown): unknown {
  return v instanceof Date ? { $d: v.toISOString() } : v;
}

function pickBest(rows: UndoRow[], targetId?: number): UndoRow | null {
  if (targetId !== undefined) return rows.find((r) => r.id === targetId) ?? null;
  let best: UndoRow | null = null;
  let max = -1;
  for (const r of rows) {
    const { events } = parsePayload(r.payload);
    if (events.length > max) {
      max = events.length;
      best = r;
    }
  }
  return best;
}

export async function GET(req: NextRequest) {
  // 浏览器直接访问 ?restore=1 即可触发恢复，不用发 POST
  if (req.nextUrl.searchParams.get("restore") === "1") return doRecover();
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

    const best = pickBest(rows);
    let bestMeta: Record<string, unknown> = {};
    let bestPreview: string[] = [];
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
      now: { events: nowEvents?.c ?? 0, overrides: nowOverrides?.c ?? 0 },
      undoCount: rows.length,
      snapshots,
      best: bestMeta,
      bestPreview,
    });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  let targetId: number | undefined;
  try {
    const body = await req.json().catch(() => ({}));
    if (typeof body?.id === "number") targetId = body.id as number;
  } catch {
    // 无 body：自动选最佳快照
  }
  return doRecover(targetId);
}

async function doRecover(targetId?: number) {
  try {

    const rows = await dbAll<UndoRow>(
      "SELECT id, label, created_at, payload FROM undo_log ORDER BY id DESC",
    );
    let best = pickBest(rows, targetId);
    // undo_log 万一已被清理：回退到 recover_backup 里的永久快照备份
    if (targetId === undefined && (!best || parsePayload(best.payload).events.length === 0)) {
      try {
        const bk = await dbAll<{ payload: string }>(
          "SELECT payload FROM recover_backup ORDER BY id DESC LIMIT 20",
        );
        for (const r of bk) {
          const p = JSON.parse(r.payload) as { kind?: string; payload?: string };
          if (p.kind === "snapshot" && p.payload && parsePayload(p.payload).events.length > 0) {
            best = { id: 0, label: "永久备份快照", created_at: "", payload: p.payload };
            break;
          }
        }
      } catch {
        // 备份表不存在就算了
      }
    }
    if (!best) return NextResponse.json({ ok: false, error: "没找到可用快照" }, { status: 400 });

    const { tables, events, overrides } = parsePayload(best.payload);
    if (events.length === 0) {
      return NextResponse.json({ ok: false, error: "该快照里 events 为空，无法恢复" }, { status: 400 });
    }

    // 1. 备份到 recover_backup 表：① 当前现场（可回滚）② 最佳快照本体（永久保险，undo_log 清了也能再恢复）
    const curEvents = await dbAll<Row>("SELECT * FROM events");
    const curOverrides = await dbAll<Row>("SELECT * FROM event_overrides");
    await dbRun(
      "CREATE TABLE IF NOT EXISTS recover_backup (id INT AUTO_INCREMENT PRIMARY KEY, created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, payload LONGTEXT NOT NULL)",
    );
    await dbRun(
      "INSERT INTO recover_backup (payload) VALUES (?)",
      JSON.stringify({ kind: "pre", events: curEvents, overrides: curOverrides }, replacer),
    );
    await dbRun(
      "INSERT INTO recover_backup (payload) VALUES (?)",
      JSON.stringify({ kind: "snapshot", payload: best.payload }),
    );

    // 2. 还原 events（保留原始 id，overrides 才能对得上）
    await dbRun("DELETE FROM events");
    let inserted = 0;
    for (const r of events) {
      const row = r as Record<string, unknown>;
      await dbRun(
        "INSERT INTO events (id, date, start, end, title, kind, note, weekly, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        num(row.id),
        str(row.date),
        str(row.start),
        str(row.end),
        str(row.title),
        str(row.kind) || "life",
        str(row.note),
        num(row.weekly),
        row.until === null || row.until === undefined ? null : str(row.until),
      );
      inserted++;
    }

    // 3. overrides：快照里有配套的（非空）才一起还原；否则保留当前
    let overridesResult = "保留当前";
    const hasOverrides = Array.isArray(tables.event_overrides) && overrides.length > 0;
    if (hasOverrides) {
      await dbRun("DELETE FROM event_overrides");
      let oi = 0;
      for (const r of overrides) {
        const row = r as Record<string, unknown>;
        await dbRun(
          "INSERT INTO event_overrides (id, event_id, date, action, start, end, title, kind, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          num(row.id),
          num(row.event_id),
          str(row.date),
          str(row.action) || "hide",
          row.start === null || row.start === undefined ? null : str(row.start),
          row.end === null || row.end === undefined ? null : str(row.end),
          row.title === null || row.title === undefined ? null : str(row.title),
          row.kind === null || row.kind === undefined ? null : str(row.kind),
          row.note === null || row.note === undefined ? null : str(row.note),
        );
        oi++;
      }
      overridesResult = `已恢复 ${oi} 条`;
    }

    // 4. 旧快照已完成使命，清掉：避免「单步撤销」误把数据撤回到 12/27 的旧状态
    await dbRun("DELETE FROM undo_log");

    const nowEvents = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM events");
    const nowOverrides = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM event_overrides");

    return NextResponse.json({
      ok: true,
      snapshotId: best.id,
      snapshotLabel: best.label,
      snapshotCreatedAt: fmt(best.created_at),
      inserted,
      overridesResult,
      now: { events: nowEvents?.c ?? 0, overrides: nowOverrides?.c ?? 0 },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e) }, { status: 500 });
  }
}
