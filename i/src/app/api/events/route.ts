import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { addDays, fromMin, toMin, todayYmd, weekdayCn } from "@/lib/date";
import {
  isKind,
  splitSeriesAt,
  type EventKind,
  type EventOverride,
  type PlanEvent,
} from "@/lib/planner";
import { withUndo } from "@/lib/undo";

// 周计划日历里自己排的日程
// GET    /api/events?from=YYYY-MM-DD&to=YYYY-MM-DD
//          → { events: PlanEvent[], overrides: EventOverride[] }
//            范围命中的 + 所有「每周重复」的；overrides 是该范围内的单日例外
// POST   /api/events   body { date, start, end, title, kind, note, weekly, until? } → { ok, id }
// PATCH  /api/events   body { id, ...同上, scopeDate?, fromDate?, today? }           → { ok }
//          scopeDate=YYYY-MM-DD：只改这一天（写单日例外），其他周照旧
//          fromDate=YYYY-MM-DD ：从这一天起改（拆分系列），之前的过去完全不动
// DELETE /api/events?id=1&hard=1                                           → 硬删整条（撤销复制用）
// DELETE /api/events?id=1                                                  → 删整条；weekly 已开始的只删未来
// DELETE /api/events?id=1&date=YYYY-MM-DD                                  → 仅这一天隐藏，其他周照旧
// DELETE /api/events?id=1&fromDate=YYYY-MM-DD&today=YYYY-MM-DD             → 删这天及以后，过去不动

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_MIN = 23 * 60 + 59;

type Clean = {
  date: string;
  start: string;
  end: string;
  title: string;
  kind: EventKind;
  note: string;
  weekly: number;
};

function toEvent(r: Row): PlanEvent {
  return {
    id: Number(r.id),
    date: (r.date as string) ?? "",
    start: (r.start as string) ?? "",
    end: (r.end as string) ?? "",
    title: (r.title as string) ?? "",
    kind: isKind(r.kind) ? r.kind : "life",
    note: (r.note as string) ?? "",
    weekly: !!r.weekly,
    until: r.until ? String(r.until) : "",
  };
}

function toOverride(r: Row): EventOverride {
  const action: EventOverride["action"] =
    r.action === "edit" ? "edit" : r.action === "move" ? "move" : "hide";
  const o: EventOverride = {
    event_id: Number(r.event_id),
    date: (r.date as string) ?? "",
    action,
  };
  if (r.start) o.start = String(r.start);
  if (r.end) o.end = String(r.end);
  if (r.title != null) o.title = String(r.title);
  if (isKind(r.kind)) o.kind = r.kind;
  if (r.note != null) o.note = String(r.note);
  return o;
}

/** 字段清洗 + 时间合理性兜底；不合法返回 null */
function readEvent(body: Record<string, unknown>): Clean | null {
  const date = strField(body.date, 10);
  if (!isDateStr(date)) return null;

  const title = strField(body.title, 60).trim();
  if (!title) return null;

  const rawStart = strField(body.start, 5);
  if (!TIME_RE.test(rawStart)) return null;

  const rawEnd = strField(body.end, 5);
  const s = toMin(rawStart);
  let e = TIME_RE.test(rawEnd) ? toMin(rawEnd) : s + 60;
  if (e <= s) e = Math.min(MAX_MIN, s + 60);

  return {
    date,
    start: rawStart,
    end: fromMin(e),
    title,
    kind: isKind(body.kind) ? body.kind : "life",
    note: strField(body.note, 2000).trim(),
    weekly: body.weekly ? 1 : 0,
  };
}

/** 「今天」优先用客户端本地日期（容器时区未必是东八区），没有才用服务器本地日期 */
function resolveToday(v: unknown): string {
  const s = strField(v, 10);
  return isDateStr(s) ? s : todayYmd();
}

export async function GET(req: NextRequest) {
  const from = req.nextUrl.searchParams.get("from") ?? "";
  const to = req.nextUrl.searchParams.get("to") ?? "";
  if (!isDateStr(from) || !isDateStr(to)) return jsonErr("from / to 必须是 YYYY-MM-DD");
  try {
    const rows = await dbAll<Row>(
      "SELECT * FROM events WHERE weekly = 1 OR (date >= ? AND date <= ?) ORDER BY start, id",
      from,
      to,
    );
    const ovs = await dbAll<Row>(
      "SELECT event_id, date, action, start, end, title, kind, note FROM event_overrides WHERE date >= ? AND date <= ?",
      from,
      to,
    );
    return NextResponse.json({ events: rows.map(toEvent), overrides: ovs.map(toOverride) });
  } catch {
    return jsonErr("读取日程失败", 500);
  }
}

async function handlePOST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const ev = readEvent(body);
  if (!ev) return jsonErr("请填写标题和合法的日期、时间");
  // 复制一条重复日程时可带上原来的截止日；单次日程忽略
  const rawUntil = strField(body.until, 10);
  const until = ev.weekly && isDateStr(rawUntil) ? rawUntil : null;
  try {
    const id = await dbRun(
      "INSERT INTO events (date, start, end, title, kind, note, weekly, until, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
      ev.date,
      ev.start,
      ev.end,
      ev.title,
      ev.kind,
      ev.note,
      ev.weekly,
      until,
    );
    return NextResponse.json({ ok: true, id });
  } catch {
    return jsonErr("保存日程失败，请稍后重试", 500);
  }
}

async function handlePATCH(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");
  const ev = readEvent(body);
  if (!ev) return jsonErr("请填写标题和合法的日期、时间");

  const scopeDate = strField(body.scopeDate, 10);
  if (scopeDate && !isDateStr(scopeDate)) return jsonErr("scopeDate 必须是 YYYY-MM-DD");
  const fromDate = strField(body.fromDate, 10);
  if (fromDate && !isDateStr(fromDate)) return jsonErr("fromDate 必须是 YYYY-MM-DD");
  const today = resolveToday(body.today);

  try {
    // 只改这一天：写一条单日例外，源事件完全不动，其他周照旧
    if (scopeDate) {
      const src = await dbGet<Row>("SELECT date, weekly FROM events WHERE id = ?", id);
      if (!src) return jsonErr("日程不存在", 404);
      if (!src.weekly) return jsonErr("这条日程不是每周重复");
      if (weekdayCn(String(src.date)) !== weekdayCn(scopeDate)) {
        return jsonErr("例外日期必须和重复日程是同一天（星期几）");
      }
      await dbRun(
        "INSERT INTO event_overrides (event_id, date, action, start, end, title, kind, note) " +
          "VALUES (?, ?, 'edit', ?, ?, ?, ?, ?) " +
          "ON CONFLICT(event_id, date) DO UPDATE SET action = excluded.action, start = excluded.start, " +
          "end = excluded.end, title = excluded.title, kind = excluded.kind, note = excluded.note",
        id,
        scopeDate,
        ev.start,
        ev.end,
        ev.title,
        ev.kind,
        ev.note,
      );
      return NextResponse.json({ ok: true, scoped: true });
    }

    // 「从这一天起改」：把每周重复拆成两段，过去不动、未来用新值
    if (fromDate) {
      const src = await dbGet<Row>("SELECT date, weekly, until FROM events WHERE id = ?", id);
      if (!src) return jsonErr("日程不存在", 404);
      if (!src.weekly) return jsonErr("这条日程不是每周重复");
      const srcDate = String(src.date);
      if (weekdayCn(srcDate) !== weekdayCn(fromDate)) {
        return jsonErr("日期必须和重复日程是同一天（星期几）");
      }
      if (fromDate < today) {
        return jsonErr("过去的日子不能整条修改，只能改这一天");
      }
      const split = splitSeriesAt(
        { date: srcDate, until: src.until ? String(src.until) : "", weekly: true },
        fromDate,
        ev.weekly === 1,
      );
      if (split) {
        // 旧系列：截止到拆分日前一天，过去的 occurrence 原样保留
        await dbRun(
          "UPDATE events SET until = ?, updated_at = datetime('now','localtime') WHERE id = ?",
          split.oldUntil,
          id,
        );
        // 新系列：从拆分日开始，沿用原来的截止日
        const newId = await dbRun(
          "INSERT INTO events (date, start, end, title, kind, note, weekly, until, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
          split.newDate,
          ev.start,
          ev.end,
          ev.title,
          ev.kind,
          ev.note,
          split.newWeekly ? 1 : 0,
          split.newUntil,
        );
        // 旧系列 >= 拆分日的单日例外已经没有意义，清掉
        await dbRun("DELETE FROM event_overrides WHERE event_id = ? AND date >= ?", id, fromDate);
        return NextResponse.json({ ok: true, split: true, id: newId });
      }
      if (fromDate > srcDate) {
        return jsonErr("这个日期已经不在重复日程里了");
      }
      // fromDate === srcDate：没有更早的 occurrence，退化成整条改
    }

    await dbRun(
      "UPDATE events SET date = ?, start = ?, end = ?, title = ?, kind = ?, note = ?, weekly = ?, updated_at = datetime('now','localtime') WHERE id = ?",
      ev.date,
      ev.start,
      ev.end,
      ev.title,
      ev.kind,
      ev.note,
      ev.weekly,
      id,
    );
    if (fromDate) {
      await dbRun("DELETE FROM event_overrides WHERE event_id = ? AND date >= ?", id, fromDate);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("更新日程失败，请稍后重试", 500);
  }
}

async function handleDELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");

  const date = req.nextUrl.searchParams.get("date") ?? "";
  if (date && !isDateStr(date)) return jsonErr("date 格式应为 YYYY-MM-DD");
  const fromDate = req.nextUrl.searchParams.get("fromDate") ?? "";
  if (fromDate && !isDateStr(fromDate)) return jsonErr("fromDate 格式应为 YYYY-MM-DD");
  const hard = req.nextUrl.searchParams.get("hard") === "1";
  const today = resolveToday(req.nextUrl.searchParams.get("today"));

  try {
    // 仅这一天隐藏：写单日例外，其他周照旧
    if (date) {
      await dbRun(
        "INSERT INTO event_overrides (event_id, date, action) VALUES (?, ?, 'hide') " +
          "ON CONFLICT(event_id, date) DO UPDATE SET action = 'hide', start = NULL, end = NULL, " +
          "title = NULL, kind = NULL, note = NULL",
        id,
        date,
      );
      return NextResponse.json({ ok: true });
    }

    // 硬删：撤销「刚复制出来的那一条」用，不受「过去不动」限制
    if (hard) {
      await dbRun("DELETE FROM events WHERE id = ?", id);
      await dbRun("DELETE FROM event_overrides WHERE event_id = ?", id);
      return NextResponse.json({ ok: true });
    }

    const src = await dbGet<Row>("SELECT date, weekly, until FROM events WHERE id = ?", id);
    if (!src) return NextResponse.json({ ok: true }); // 已不存在，幂等
    const srcDate = String(src.date);
    const srcWeekly = !!src.weekly;
    const srcUntil = src.until ? String(src.until) : "";

    // 「删这天及以后」：只删未来，过去的 occurrence 保留
    if (fromDate) {
      if (!srcWeekly) return jsonErr("这条日程不是每周重复");
      if (weekdayCn(srcDate) !== weekdayCn(fromDate)) {
        return jsonErr("日期必须和重复日程是同一天（星期几）");
      }
      if (fromDate < today) return jsonErr("过去的日子不能整条删除，只能删这一天");
      if (srcUntil && fromDate > srcUntil) return NextResponse.json({ ok: true });
      if (fromDate <= srcDate) {
        await dbRun("DELETE FROM events WHERE id = ?", id);
        await dbRun("DELETE FROM event_overrides WHERE event_id = ?", id);
        return NextResponse.json({ ok: true });
      }
      await dbRun(
        "UPDATE events SET until = ?, updated_at = datetime('now','localtime') WHERE id = ?",
        addDays(fromDate, -1),
        id,
      );
      await dbRun("DELETE FROM event_overrides WHERE event_id = ? AND date >= ?", id, fromDate);
      return NextResponse.json({ ok: true, truncated: true });
    }

    // 没带 fromDate：weekly 且已经开始 → 只删未来（保留过去）；否则整条删
    if (srcWeekly && srcDate < today) {
      if (!srcUntil || srcUntil >= today) {
        await dbRun(
          "UPDATE events SET until = ?, updated_at = datetime('now','localtime') WHERE id = ?",
          addDays(today, -1),
          id,
        );
      }
      await dbRun("DELETE FROM event_overrides WHERE event_id = ? AND date >= ?", id, today);
      return NextResponse.json({ ok: true, truncated: true });
    }

    await dbRun("DELETE FROM events WHERE id = ?", id);
    await dbRun("DELETE FROM event_overrides WHERE event_id = ?", id);
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("删除日程失败，请稍后重试", 500);
  }
}

// 全局撤销：成功后记一步（见 lib/undo.ts）
export const POST = withUndo("新建日程", handlePOST);
export const PATCH = withUndo("修改日程", handlePATCH);
export const DELETE = withUndo("删除日程", handleDELETE);
