"use client";
import { useState } from "react";
import { fromMin, monthDayCn, toMin, weekdayCn } from "@/lib/date";
import { KIND_LIST, KIND_META, type EventKind, type PlanEvent } from "@/lib/planner";

export type SheetState =
  | { mode: "new"; date: string; start: string; end: string; title?: string }
  | {
      mode: "edit";
      event: PlanEvent;
      /** 用户点开这一块时所在的日期；weekly 事件「仅这一天」的例外要落到这天 */
      date: string;
    };

export type SheetPayload = {
  date: string;
  start: string;
  end: string;
  title: string;
  kind: EventKind;
  note: string;
  weekly: boolean;
};

const MAX_MIN = 23 * 60 + 59;

export default function EventSheet({
  state,
  onClose,
  onSave,
  onDelete,
}: {
  state: SheetState;
  onClose: () => void;
  onSave: (p: SheetPayload, scopeDate?: string, clearDate?: string) => Promise<void>;
  onDelete: (id: number, date?: string) => Promise<void>;
}) {
  const init: PlanEvent =
    state.mode === "edit"
      ? state.event
      : {
          id: 0,
          date: state.date,
          start: state.start,
          end: state.end,
          title: state.title ?? "",
          kind: "life",
          note: "",
          weekly: false,
        };

  const [title, setTitle] = useState(init.title);
  const [start, setStart] = useState(init.start);
  const [end, setEnd] = useState(init.end);
  const [kind, setKind] = useState<EventKind>(init.kind);
  const [note, setNote] = useState(init.note);
  const [weekly, setWeekly] = useState(init.weekly);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  /** weekly 事件改「仅这一天」还是「每个同星期几」 */
  const [scope, setScope] = useState<"day" | "all">("day");

  const isEdit = state.mode === "edit";
  const viewDate = state.mode === "edit" ? state.date : init.date;
  /** 源事件本身就是每周重复的，才谈得上「仅这一天」 */
  const isWeekly = isEdit && init.weekly;
  /** 取消勾选「每周重复」= 退回单次日程，只能整条改 */
  const canScopeDay = isWeekly && weekly;

  /** 改开始时间时保持原时长，结束时间跟着走 */
  function changeStart(v: string) {
    const dur = Math.max(30, toMin(end) - toMin(start));
    setStart(v);
    const ns = toMin(v);
    if (!Number.isNaN(ns)) setEnd(fromMin(Math.min(MAX_MIN, ns + dur)));
  }

  async function submit() {
    if (busy || !title.trim()) return;
    setBusy(true);
    try {
      const payload: SheetPayload = {
        date: init.date,
        start,
        end,
        title: title.trim(),
        kind,
        note,
        weekly,
      };
      // 只有「每周重复 + 仅这一天」才写单日例外；其余都是改整条。
      // 整条改时顺手清掉当前这一天的旧例外，否则用户选「所有周」后今天仍被旧例外盖住。
      await onSave(
        payload,
        canScopeDay && scope === "day" ? viewDate : undefined,
        canScopeDay && scope === "all" ? viewDate : undefined,
      );
      onClose();
    } finally {
      setBusy(false);
    }
  }

  /** 删整条（所有周都删）；第一次点只展开确认，避免误删 */
  async function removeAll() {
    if (busy) return;
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    setBusy(true);
    try {
      await onDelete(init.id);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  /** 仅这一天隐藏，其他周照旧 */
  async function removeDay() {
    if (busy) return;
    setBusy(true);
    try {
      await onDelete(init.id, viewDate);
      onClose();
    } finally {
      setBusy(false);
    }
  }

  const timeInput =
    "rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-600 [color-scheme:dark]";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        className="w-full rounded-t-2xl border border-zinc-800 bg-zinc-900 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:w-[400px] md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") submit();
            if (e.key === "Escape") onClose();
          }}
          placeholder="要做什么？"
          className="w-full bg-transparent text-base font-medium text-zinc-100 outline-none placeholder:text-zinc-600"
        />

        <div className="mt-3 flex items-center gap-2 text-sm text-zinc-400">
          <input type="time" value={start} onChange={(e) => changeStart(e.target.value)} className={timeInput} />
          <span className="text-zinc-600">–</span>
          <input
            type="time"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={timeInput}
          />
          <span className="ml-1 text-[11px] text-zinc-600">
            {viewDate}
            {isWeekly && <span className="ml-1 text-zinc-500">· 每周{weekdayCn(init.date)}</span>}
          </span>
        </div>

        <div className="mt-3 flex items-center gap-2">
          {KIND_LIST.map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                kind === k
                  ? KIND_META[k].soft
                  : "border-zinc-800 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300"
              }`}
            >
              <span className={`h-2 w-2 rounded-full ${KIND_META[k].dot}`} />
              {KIND_META[k].label}
            </button>
          ))}
        </div>

        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="备注（地点、要点…可留空）"
          className="mt-3 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm text-zinc-300 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
        />

        <label className="mt-3 flex cursor-pointer select-none items-center gap-2 text-xs text-zinc-400">
          <input
            type="checkbox"
            checked={weekly}
            onChange={(e) => setWeekly(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          每周重复（按星期几）
        </label>

        {canScopeDay && !confirmDel && (
          <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-2">
            <p className="mb-1.5 px-1 text-[11px] text-zinc-500">修改范围</p>
            <div className="flex gap-1">
              <button
                onClick={() => setScope("day")}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                  scope === "day"
                    ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/40"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                }`}
              >
                仅 {monthDayCn(viewDate)} {weekdayCn(viewDate)}
              </button>
              <button
                onClick={() => setScope("all")}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                  scope === "all"
                    ? "bg-zinc-700/60 text-zinc-100 ring-1 ring-inset ring-zinc-500/50"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                }`}
              >
                所有{weekdayCn(init.date)}
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] leading-4 text-zinc-600">
              {scope === "day" ? "只改这一天，其他周同一天保持原样" : "整条重复日程一起改"}
            </p>
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {isEdit && !confirmDel && (
            <button
              onClick={removeAll}
              disabled={busy}
              className="rounded-lg border border-zinc-800 px-3 py-2 text-xs text-zinc-500 transition-colors hover:border-zinc-700 hover:text-zinc-300"
            >
              删除
            </button>
          )}

          {isEdit && confirmDel && isWeekly && (
            <>
              <button
                onClick={removeDay}
                disabled={busy}
                className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-300 transition-colors hover:bg-amber-500/20"
              >
                仅 {monthDayCn(viewDate)} · {weekdayCn(viewDate)}
              </button>
              <button
                onClick={removeAll}
                disabled={busy}
                className="rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2 text-xs text-red-300 transition-colors hover:bg-red-500/20"
              >
                所有{weekdayCn(init.date)}
              </button>
              <button
                onClick={() => setConfirmDel(false)}
                disabled={busy}
                className="rounded-lg px-2 py-2 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
              >
                取消
              </button>
            </>
          )}

          {isEdit && confirmDel && !isWeekly && (
            <>
              <button
                onClick={removeAll}
                disabled={busy}
                className="rounded-lg border border-red-500 bg-red-500/15 px-3 py-2 text-xs text-red-300 transition-colors hover:bg-red-500/25"
              >
                再点一次删除
              </button>
              <button
                onClick={() => setConfirmDel(false)}
                disabled={busy}
                className="rounded-lg px-2 py-2 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
              >
                取消
              </button>
            </>
          )}

          {!confirmDel && (
            <button
              onClick={onClose}
              className="ml-auto rounded-lg px-3 py-2 text-xs text-zinc-400 hover:text-zinc-200"
            >
              取消
            </button>
          )}
          {!confirmDel && (
            <button
              onClick={submit}
              disabled={busy || !title.trim()}
              className="rounded-lg bg-zinc-100 px-4 py-2 text-xs font-medium text-zinc-950 transition-opacity hover:opacity-90 disabled:opacity-30"
            >
              {canScopeDay && scope === "day" ? "保存这一天" : "保存"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
