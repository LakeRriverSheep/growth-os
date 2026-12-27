// 全局撤销（服务端）：每个写接口用 withUndo(label, handler) 包一层。
// 成功且真的写了表 → 把写之前快照下来的表存进 undo_log；
// 撤销 = 取最新一条，把快照里的表整表还原（保留原 id / 原字段，等同于「没发生过」）。

import type { NextRequest } from "next/server";
import {
  dbAll,
  dbGet,
  dbRun,
  currentUndoCapture,
  withUndoCapture,
  type Row,
  type UndoCapture,
} from "./db.ts";

/** 只保留最近 1 步可撤销（单步撤销，不再做全局多步整表快照） */
export const UNDO_LIMIT = 1;
/** 撤销记录总占用上限（字节）：meal_logs 带 base64 图片，快照可能很大，超了就丢最旧的几步 */
const KEEP_BYTES = 8 * 1024 * 1024;

/** 包一层写接口：label 是给用户看的动作名（「删除日程」「保存身份层」…）
 *  opts.coalesceSec：连续自动保存（打字 400ms 存一次）合并成一步，窗口内同 label 不再新开记录
 *  请求头 X-Undo-Group：同一次用户动作发出的多个请求（框选批量删、每周日程换天…）归并成一步 */
export function withUndo<R extends Response>(
  label: string,
  handler: (req: NextRequest) => Promise<R>,
  opts?: { coalesceSec?: number },
): (req: NextRequest) => Promise<R> {
  return async (req: NextRequest): Promise<R> => {
    const group = req.headers.get("x-undo-group") ?? "";
    const { res, cap } = await withUndoCapture(async () => {
      const res = await handler(req);
      return { res, cap: currentUndoCapture() };
    });
    // 只记成功的、且确实动了表的；记失败不能影响正常请求
    if (cap && cap.tables.size > 0 && res.status < 400) {
      try {
        await saveUndo(label, cap, opts?.coalesceSec ?? 0, group);
      } catch {
        // 忽略：撤销记录只是兜底能力
      }
    }
    return res;
  };
}

/** Date → { $d: ISO }（MySQL 的 DATETIME 列读出来是 Date，JSON 直接转会丢类型） */
function replacer(_k: string, v: unknown): unknown {
  return v instanceof Date ? { $d: v.toISOString() } : v;
}

function serialize(cap: UndoCapture): string {
  return JSON.stringify({ tables: Object.fromEntries(cap.tables) }, replacer);
}

/** Date → MySQL DATETIME 字符串（本地时区，和 mysql2 读出来的口径一致） */
function mysqlDateTime(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(
    d.getMinutes(),
  )}:${p(d.getSeconds())}`;
}

/** created_at 在 SQLite 是字符串、在 MySQL 读出来是 Date，统一成毫秒 */
function createdMs(v: unknown): number {
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") return v;
  if (typeof v === "string") {
    const t = Date.parse(v.replace(" ", "T"));
    return Number.isFinite(t) ? t : 0;
  }
  return 0;
}

async function saveUndo(
  label: string,
  cap: UndoCapture,
  coalesceSec: number,
  group: string,
): Promise<void> {
  const last = await dbGet<{ id: number; label: string; created_at: unknown; grp: string }>(
    "SELECT id, label, created_at, grp FROM undo_log ORDER BY id DESC LIMIT 1",
  );
  // 同一次动作的后续请求：不新开记录，把这一请求新碰到的表补进最新那条（已有的表保留最早的快照）
  if (last && group && last.grp === group) {
    const row = await dbGet<{ payload: string }>("SELECT payload FROM undo_log WHERE id = ?", last.id);
    if (row) {
      try {
        const parsed = JSON.parse(row.payload) as { tables?: Record<string, unknown> };
        const tables = parsed.tables ?? {};
        let added = false;
        for (const [t, rows] of cap.tables) {
          if (!(t in tables)) {
            tables[t] = rows;
            added = true;
          }
        }
        if (added) {
          await dbRun(
            "UPDATE undo_log SET payload = ? WHERE id = ?",
            JSON.stringify({ tables }, replacer),
            last.id,
          );
        }
      } catch {
        // 旧记录解析不了就算了，保留原样
      }
    }
    return;
  }
  // 自动保存合并：窗口内同 label 的连续写入不新开记录，保留最早的快照
  if (
    last &&
    coalesceSec > 0 &&
    last.label === label &&
    Date.now() - createdMs(last.created_at) < coalesceSec * 1000
  ) {
    return;
  }
  // created_at 由 Node 写入（统一时区，跨 SQLite / MySQL 口径一致）
  await dbRun(
    "INSERT INTO undo_log (label, payload, created_at, grp) VALUES (?, ?, ?, ?)",
    label,
    serialize(cap),
    mysqlDateTime(new Date()),
    group,
  );
  // 只留最近 UNDO_LIMIT 步，且总大小不超过 KEEP_BYTES（至少留最新 1 条）
  // 安全阀：恢复接口还没跑过（recover_backup 表不存在）时，一条旧快照都不许删，
  // 否则会把用来找回日程的历史快照清掉。
  let canCleanup = false;
  try {
    await dbAll("SELECT id FROM recover_backup LIMIT 1");
    canCleanup = true;
  } catch {
    canCleanup = false;
  }
  if (!canCleanup) return;
  const rows = await dbAll<{ id: number; len: number }>(
    "SELECT id, LENGTH(payload) AS len FROM undo_log ORDER BY id DESC",
  );
  const del: number[] = [];
  let total = 0;
  rows.forEach((r, i) => {
    total += Number(r.len ?? 0);
    if (i >= UNDO_LIMIT || (i > 0 && total > KEEP_BYTES)) del.push(Number(r.id));
  });
  if (del.length) {
    await dbRun(`DELETE FROM undo_log WHERE id IN (${del.map(() => "?").join(", ")})`, ...del);
  }
}

const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export type UndoResult =
  | { ok: true; label: string; remaining: number }
  | { ok: false; error: string };

/** 回滚最近一步：把快照里的表整表还原，然后删掉这条记录 */
export async function undoLast(): Promise<UndoResult> {
  const row = await dbGet<{ id: number; label: string; payload: string }>(
    "SELECT id, label, payload FROM undo_log ORDER BY id DESC LIMIT 1",
  );
  if (!row) return { ok: false, error: "没有可撤销的操作" };

  let tables: Record<string, Row[]> = {};
  try {
    const parsed = JSON.parse(row.payload, (_k, v) => {
      const d = v && typeof v === "object" ? (v as { $d?: unknown }).$d : undefined;
      return typeof d === "string" ? new Date(d) : v;
    }) as { tables?: Record<string, Row[]> };
    tables = parsed.tables ?? {};
  } catch {
    // 坏数据直接扔掉，别卡住后面的撤销
    await dbRun("DELETE FROM undo_log WHERE id = ?", row.id);
    return { ok: false, error: "这条撤销记录已损坏，已跳过" };
  }

  /** 把一张表还原为 rows（先清空再插回）。
   *  还原前先备份「当前现场」，一旦插回失败就回滚现场——绝不能让表变成空表。 */
  async function restoreTable(table: string, rows: Row[]): Promise<void> {
    const before = await dbAll<Row>(`SELECT * FROM ${table}`);
    const insertRows = async (list: Row[]) => {
      for (const r of list) {
        const cols = Object.keys(r).filter((c) => IDENT_RE.test(c));
        if (!cols.length) continue;
        const vals: (string | number | null)[] = cols.map((c) => {
          const v = r[c];
          if (v === null || v === undefined) return null;
          if (v instanceof Date) return mysqlDateTime(v);
          if (typeof v === "string" || typeof v === "number") return v;
          if (typeof v === "boolean") return v ? 1 : 0;
          return JSON.stringify(v);
        });
        await dbRun(
          `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`,
          ...vals,
        );
      }
    };
    await dbRun(`DELETE FROM ${table}`);
    try {
      await insertRows(rows);
    } catch (e) {
      // 插回失败：用「撤销前现场」把表原样恢复，避免数据被清空
      await dbRun(`DELETE FROM ${table}`);
      await insertRows(before);
      throw e;
    }
  }

  try {
    for (const [table, rows] of Object.entries(tables)) {
      if (table === "undo_log" || !IDENT_RE.test(table)) continue;
      await restoreTable(table, rows);
    }
  } catch {
    return { ok: false, error: "撤销失败，数据可能只恢复了一半，请刷新后再试" };
  }

  await dbRun("DELETE FROM undo_log WHERE id = ?", row.id);
  const rest = await dbGet<{ c: number }>("SELECT COUNT(*) AS c FROM undo_log");
  return { ok: true, label: row.label, remaining: Number(rest?.c ?? 0) };
}
