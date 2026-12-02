import { NextRequest, NextResponse } from "next/server";
import { dbAll, dbGet, dbRun, type Row } from "@/lib/db";
import { safeJson, strField, isDateStr, jsonErr } from "@/lib/http";
import { fromMin, toMin, weekdayCn } from "@/lib/date";
import { isKind, type EventKind, type EventOverride, type PlanEvent } from "@/lib/planner";

// 周计划日历里自己排的日程
// GET    /api/events?from=YYYY-MM-DD&to=YYYY-MM-DD
//          → { events: PlanEvent[], overrides: EventOverride[] }
//            范围命中的 + 所有「每周重复」的；overrides 是该范围内的单日例外
// POST   /api/events   body { date, start, end, title, kind, note, weekly } → { ok }
// PATCH  /api/events   body { id, ...同上 }                                → { ok }
//          body 里带 scopeDate=YYYY-MM-DD 时：只改这一天（写单日例外），其他周照旧
// DELETE /api/events?id=1                                                  → 删掉整条（含所有例外）
// DELETE /api/events?id=1&date=YYYY-MM-DD                                  → 仅这一天隐藏，其他周照旧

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
    note: strField(body.note, 200).trim(),
    weekly: body.weekly ? 1 : 0,
  };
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

export async function POST(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const ev = readEvent(body);
  if (!ev) return jsonErr("请填写标题和合法的日期、时间");
  try {
    const id = await dbRun(
      "INSERT INTO events (date, start, end, title, kind, note, weekly, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now','localtime'))",
      ev.date,
      ev.start,
      ev.end,
      ev.title,
      ev.kind,
      ev.note,
      ev.weekly,
    );
    return NextResponse.json({ ok: true, id });
  } catch {
    return jsonErr("保存日程失败，请稍后重试", 500);
  }
}

export async function PATCH(req: NextRequest) {
  const body = await safeJson(req);
  if (!body) return jsonErr("请求体必须是 JSON 对象");
  const id = Number(body.id);
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");
  const ev = readEvent(body);
  if (!ev) return jsonErr("请填写标题和合法的日期、时间");

  const scopeDate = strField(body.scopeDate, 10);
  if (scopeDate && !isDateStr(scopeDate)) return jsonErr("scopeDate 必须是 YYYY-MM-DD");
  const clearDate = strField(body.clearDate, 10);
  if (clearDate && !isDateStr(clearDate)) return jsonErr("clearDate 必须是 YYYY-MM-DD");

  try {
    // 只改这一天：写一条单日例外，源事件完全不动，其他周照旧
    if (scopeDate && ev.weekly) {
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
    // 整条改成功后，清掉当前这一天的旧例外，让今天也立刻用上新值
    if (clearDate && ev.weekly) {
      await dbRun("DELETE FROM event_overrides WHERE event_id = ? AND date = ?", id, clearDate);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("更新日程失败，请稍后重试", 500);
  }
}

export async function DELETE(req: NextRequest) {
  const id = Number(req.nextUrl.searchParams.get("id"));
  if (!Number.isInteger(id) || id <= 0) return jsonErr("id 不合法");

  const date = req.nextUrl.searchParams.get("date") ?? "";
  if (date && !isDateStr(date)) return jsonErr("date 格式应为 YYYY-MM-DD");

  try {
    // 带 date = 仅这一天隐藏（写单日例外）；不带 = 删掉整条（含所有例外）
    if (date) {
      await dbRun(
        "INSERT INTO event_overrides (event_id, date, action) VALUES (?, ?, 'hide') " +
          "ON CONFLICT(event_id, date) DO UPDATE SET action = 'hide', start = NULL, end = NULL, " +
          "title = NULL, kind = NULL, note = NULL",
        id,
        date,
      );
    } else {
      await dbRun("DELETE FROM events WHERE id = ?", id);
      await dbRun("DELETE FROM event_overrides WHERE event_id = ?", id);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return jsonErr("删除日程失败，请稍后重试", 500);
  }
}
