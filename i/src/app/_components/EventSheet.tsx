"use client";
import { useEffect, useRef, useState } from "react";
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

/** 保存范围：day = 只改这一天；from = 从这天起改（拆分，过去不动） */
export type SaveScope = { day?: string; from?: string };

const MAX_MIN = 23 * 60 + 59;

export default function EventSheet({
  state,
  today,
  onClose,
  onSave,
  onDelete,
}: {
  state: SheetState;
  /** 客户端本地「今天」，用来判断这一天是不是已经过去 */
  today: string;
  onClose: () => void;
  onSave: (p: SheetPayload, scope?: SaveScope) => Promise<void>;
  onDelete: (id: number, opts?: { date?: string; fromDate?: string }) => Promise<void>;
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
  const [error, setError] = useState<string | null>(null);
  /** weekly 事件改「仅这一天」还是「这天及以后」 */
  const [scopeMode, setScopeMode] = useState<"day" | "from">("day");

  const isEdit = state.mode === "edit";
  const viewDate = state.mode === "edit" ? state.date : init.date;
  /** 源事件本身就是每周重复的，才谈得上「仅这一天 / 这天及以后」 */
  const isWeeklySrc = isEdit && init.weekly;
  /** 已经过去的日子：只能改这一天，不能动整条系列 */
  const isPast = viewDate < today;
  /** 取消勾选「每周重复」= 从这一天起不再重复，之前的记录不动 */
  const stopRepeat = isWeeklySrc && !weekly && !isPast;
  const canScope = isWeeklySrc && weekly && !isPast;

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
    setError(null);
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
      // 单次日程：整条改。
      // weekly 源：过去只能改这一天；今天/未来按用户选的范围拆段。
      let scope: SaveScope = {};
      if (isWeeklySrc) {
        if (isPast) scope = { day: viewDate };
        else if (!weekly) scope = { from: viewDate }; // 从这天起不再重复
        else if (scopeMode === "day") scope = { day: viewDate };
        else scope = { from: viewDate };
      }
      await onSave(payload, scope);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  /** 删整条（不是 weekly 就整条删；weekly 已开始的只删未来，过去保留） */
  async function removeAll() {
    if (busy) return;
    if (!confirmDel) {
      setConfirmDel(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onDelete(init.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  /** 仅这一天隐藏，其他周照旧 */
  async function removeDay() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(init.id, { date: viewDate });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  /** 删这天及以后，过去保留 */
  async function removeFrom() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete(init.id, { fromDate: viewDate });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "删除失败，请稍后重试");
    } finally {
      setBusy(false);
    }
  }

  const timeInput =
    "rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-sm text-zinc-100 outline-none focus:border-zinc-600 [color-scheme:dark]";

  // APG Dialog：Esc 关闭、Tab 焦点陷阱、关闭后焦点归还触发器
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((n) => n.offsetParent !== null);
      if (!nodes.length) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, []);

  const saveLabel =
    isWeeklySrc && (isPast || (weekly && scopeMode === "day")) ? "保存这一天" : "保存";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 md:items-center md:p-4"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={state.mode === "new" ? "新建日程" : "编辑日程"}
        className="flex w-full flex-col rounded-t-2xl border border-zinc-800 bg-zinc-900 md:w-[780px] md:flex-row md:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 左栏：标题 / 时间 / 分类 / 重复 / 范围 / 按钮 */}
        <div className="flex min-w-0 flex-1 flex-col p-4 pb-[max(1rem,env(safe-area-inset-bottom))] md:pb-4">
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
            {isWeeklySrc && <span className="ml-1 text-zinc-500">· 每周{weekdayCn(init.date)}</span>}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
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

        <label
          className={`mt-3 flex select-none items-center gap-2 text-xs text-zinc-400 ${
            isWeeklySrc && isPast ? "cursor-not-allowed opacity-50" : "cursor-pointer"
          }`}
        >
          <input
            type="checkbox"
            checked={weekly}
            disabled={isWeeklySrc && isPast}
            onChange={(e) => setWeekly(e.target.checked)}
            className="h-3.5 w-3.5 accent-emerald-500"
          />
          每周重复（按星期几）
        </label>

        {canScope && !confirmDel && (
          <div className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 p-2">
            <p className="mb-1.5 px-1 text-[11px] text-zinc-500">修改范围</p>
            <div className="flex gap-1">
              <button
                onClick={() => setScopeMode("day")}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                  scopeMode === "day"
                    ? "bg-amber-500/15 text-amber-300 ring-1 ring-inset ring-amber-500/40"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                }`}
              >
                仅 {monthDayCn(viewDate)} {weekdayCn(viewDate)}
              </button>
              <button
                onClick={() => setScopeMode("from")}
                className={`flex-1 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                  scopeMode === "from"
                    ? "bg-zinc-700/60 text-zinc-100 ring-1 ring-inset ring-zinc-500/50"
                    : "text-zinc-500 hover:bg-zinc-800 hover:text-zinc-300"
                }`}
              >
                这天及以后
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] leading-4 text-zinc-600">
              {scopeMode === "day"
                ? "只改这一天，其他周（包括过去）保持原样"
                : "从这天起改，这天之前已经过去的保持原样"}
            </p>
          </div>
        )}

        {isWeeklySrc && isPast && !confirmDel && (
          <p className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px] leading-4 text-zinc-500">
            这一天已经过去，只能改这一天；要改以后的重复安排，请点那一天/之后的块。
          </p>
        )}

        {stopRepeat && !confirmDel && (
          <p className="mt-3 rounded-xl border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-[11px] leading-4 text-zinc-500">
            取消「每周重复」后，从这一天起不再重复；这天之前的记录保持原样。
          </p>
        )}

        {error && (
          <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </p>
        )}

        {/* 撑满剩余高度，把按钮顶到底部，左栏不再留一大块空白 */}
        <div className="min-h-4 flex-1" />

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

          {isEdit && confirmDel && isWeeklySrc && (
            <>
              <button
                onClick={removeDay}
                disabled={busy}
                className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-xs text-amber-300 transition-colors hover:bg-amber-500/20"
              >
                仅 {monthDayCn(viewDate)} · {weekdayCn(viewDate)}
              </button>
              {!isPast && (
                <button
                  onClick={removeFrom}
                  disabled={busy}
                  className="rounded-lg border border-red-500/50 bg-red-500/10 px-3 py-2 text-xs text-red-300 transition-colors hover:bg-red-500/20"
                >
                  这天及以后
                </button>
              )}
              <button
                onClick={() => setConfirmDel(false)}
                disabled={busy}
                className="rounded-lg px-2 py-2 text-xs text-zinc-500 transition-colors hover:text-zinc-300"
              >
                取消
              </button>
            </>
          )}

          {isEdit && confirmDel && !isWeeklySrc && (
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
              {saveLabel}
            </button>
          )}
        </div>
        </div>

        {/* 右栏：备注（大块区域） */}
        <div className="flex min-h-0 flex-col border-t border-zinc-800 md:w-[340px] md:border-l md:border-t-0">
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="text-xs font-medium text-zinc-400">备注</span>
            <span className="text-[11px] text-zinc-600">可留空</span>
          </div>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="地点、要点、具体做法…"
            className="min-h-[150px] w-full flex-1 resize-none bg-transparent px-4 py-2 text-sm leading-6 text-zinc-300 outline-none placeholder:text-zinc-700 md:min-h-0"
          />
        </div>
      </div>
    </div>
  );
}
