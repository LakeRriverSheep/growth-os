"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, mondayOf, monthDayCn, todayYmd, weekDates, weekdayCn } from "@/lib/date";
import {
  movesByPartEquip,
  rankMovesByFreq,
  groupSameSets,
  loadKindOf,
  setVolume,
  weightFieldLabel,
  weightDisplay,
  EQUIPMENT_GROUP_KEYS,
  PARTS,
  type PartKey,
  type EquipmentGroupKey,
} from "@/lib/fitness";
import { UNDO_EVENT, newUndoGroup } from "@/lib/undoClient";

/** 一组 = 一条记录。同一个动作一天可以有多组，重量次数各不同。 */
type SetRow = {
  id: number;
  date: string;
  exercise_name: string;
  weight: string;
  reps: string;
  rest_sec: number;
  done_at: string;
};

const REST_PRESETS = [60, 90, 120, 180];

function num(v: string): number {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function mmss(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function hhmm(d = new Date()): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 休息结束的提示音：两声 880Hz + 手机震动 */
function beep() {
  try {
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (Ctx) {
      const ctx = new Ctx();
      const t0 = ctx.currentTime;
      [0, 0.35].forEach((off) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, t0 + off);
        gain.gain.exponentialRampToValueAtTime(0.3, t0 + off + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0 + off);
        osc.stop(t0 + off + 0.32);
      });
      setTimeout(() => void ctx.close(), 1500);
    }
  } catch {
    // 没有音频权限就静默，别打断训练
  }
  navigator.vibrate?.([220, 120, 220]);
}

export default function TrainingLog() {
  const [today, setToday] = useState("");
  /** 当前周所在周一（YYYY-MM-DD），周视图按它定位整周 */
  const [monday, setMonday] = useState("");
  const [rows, setRows] = useState<SetRow[]>([]);
  const [loading, setLoading] = useState(true);

  /** 加了动作、还没加第一组的（存 localStorage，刷新不丢）。key = 日期 */
  const [pending, setPending] = useState<Record<string, string[]>>({});

  /** 动作使用统计：历史训练里出现在多少天（服务端）+ 本机点「加动作」的次数（localStorage） */
  const [historyDays, setHistoryDays] = useState<Record<string, number>>({});
  const [addCounts, setAddCounts] = useState<Record<string, number>>({});

  /** 哪些「完全一样的连续组」被展开了；默认收起，只显示 ×N 的缩略行 */
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const [restSec, setRestSec] = useState(90);
  /** 做完一组是否自动起休息倒计时；默认关 —— 补录时不该被打扰 */
  const [autoRest, setAutoRest] = useState(false);

  const [rest, setRest] = useState<{
    rowId: number;
    name: string;
    endAt: number;
    total: number;
  } | null>(null);
  const [leftSec, setLeftSec] = useState(0);
  const [hint, setHint] = useState<{ rowId: number; text: string } | null>(null);

  const doneAtRef = useRef<Record<string, number>>({});
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  // ---------- 日期 / 偏好 ----------
  useEffect(() => {
    const d = todayYmd(new Date());
    setToday(d);
    setMonday(mondayOf(d));
    try {
      setAutoRest(localStorage.getItem("i:fit:autorest") === "1");
      const s = Number(localStorage.getItem("i:fit:restsec"));
      if (REST_PRESETS.includes(s)) setRestSec(s);
    } catch {
      // 忽略
    }
  }, []);

  // 本机「加动作」计数：服务端统计只算已经落库的组，待开始的动作先靠它补上
  useEffect(() => {
    try {
      const raw = localStorage.getItem("i:fit:move-adds");
      if (!raw) return;
      const data = JSON.parse(raw) as unknown;
      if (!data || typeof data !== "object") return;
      const map: Record<string, number> = {};
      for (const [name, n] of Object.entries(data as Record<string, unknown>)) {
        const count = Number(n);
        if (name && Number.isFinite(count) && count > 0) map[name] = count;
      }
      setAddCounts(map);
    } catch {
      // 忽略坏数据
    }
  }, []);

  // 服务端动作统计：有历史数据时「常用」入口第一次打开就有内容
  useEffect(() => {
    let alive = true;
    fetch("/api/exercise-stats")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!alive || !Array.isArray(data)) return;
        const map: Record<string, number> = {};
        for (const item of data as { name?: unknown; days?: unknown }[]) {
          const name = typeof item?.name === "string" ? item.name : "";
          const days = Number(item?.days);
          if (name && Number.isFinite(days) && days > 0) map[name] = days;
        }
        setHistoryDays(map);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  /** 排序分数：练过的天数 + 本机添加次数，越大越常练 */
  const moveFreq = useMemo(() => {
    const map: Record<string, number> = { ...historyDays };
    for (const [name, n] of Object.entries(addCounts)) {
      map[name] = (map[name] ?? 0) + n;
    }
    return map;
  }, [historyDays, addCounts]);

  // 当前周一对应的 7 天（周一 → 周日）
  const days = useMemo(() => (monday ? weekDates(monday) : []), [monday]);

  // 从 localStorage 载入整周的 pending（key 用日期拼）
  useEffect(() => {
    if (!days.length) return;
    try {
      const next: Record<string, string[]> = {};
      for (const d of days) {
        const raw = localStorage.getItem(`i:fit:pending:${d}`);
        const arr = raw ? (JSON.parse(raw) as unknown) : [];
        next[d] = Array.isArray(arr) ? (arr as string[]).filter((x) => typeof x === "string") : [];
      }
      setPending(next);
    } catch {
      setPending({});
    }
    setRest(null);
    doneAtRef.current = {};
  }, [monday]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePending = useCallback((date: string, list: string[]) => {
    setPending((prev) => ({ ...prev, [date]: list }));
    try {
      localStorage.setItem(`i:fit:pending:${date}`, JSON.stringify(list));
    } catch {
      // 隐私模式
    }
  }, []);

  function toggleAutoRest() {
    setAutoRest((v) => {
      const next = !v;
      try {
        localStorage.setItem("i:fit:autorest", next ? "1" : "0");
      } catch {
        // 忽略
      }
      return next;
    });
  }

  function chooseRest(s: number) {
    setRestSec(s);
    try {
      localStorage.setItem("i:fit:restsec", String(s));
    } catch {
      // 忽略
    }
  }

  // ---------- 数据 ----------
  const load = useCallback(async (from: string, to: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exercise-sets?from=${from}&to=${to}`);
      const data = res.ok ? await res.json() : [];
      setRows(Array.isArray(data) ? (data as SetRow[]) : []);
    } catch {
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (days.length) void load(days[0], days[6]);
    // 全局撤销后重新拉本周训练组
    const onUndo = () => {
      if (days.length) void load(days[0], days[6]);
    };
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => window.removeEventListener(UNDO_EVENT, onUndo);
  }, [monday, load]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    for (const r of rows) {
      if (doneAtRef.current[r.exercise_name] || !r.done_at) continue;
      const [h, m] = r.done_at.split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) continue;
      const d = new Date();
      d.setHours(h, m, 0, 0);
      doneAtRef.current[r.exercise_name] = d.getTime();
    }
  }, [rows]);

  /** 整周数据按日期分组；再按动作名聚合 */
  const byDate = useMemo(() => {
    const map = new Map<string, SetRow[]>();
    for (const r of rows) {
      const arr = map.get(r.date);
      if (arr) arr.push(r);
      else map.set(r.date, [r]);
    }
    return map;
  }, [rows]);

  const groupsOf = useCallback(
    (date: string) => {
      const list = byDate.get(date) ?? [];
      const map = new Map<string, SetRow[]>();
      for (const r of list) {
        const arr = map.get(r.exercise_name);
        if (arr) arr.push(r);
        else map.set(r.exercise_name, [r]);
      }
      for (const name of pending[date] ?? []) if (!map.has(name)) map.set(name, []);
      return [...map.entries()];
    },
    [byDate, pending],
  );

  /** 有记录（或有待开始动作）的日期，按周一到周日顺序 */
  const activeDays = useMemo(
    () => days.filter((d) => (byDate.get(d)?.length ?? 0) > 0 || (pending[d]?.length ?? 0) > 0),
    [days, byDate, pending],
  );

  // ---------- 休息倒计时 ----------
  useEffect(() => {
    if (!rest) return;
    const tick = () => {
      const remain = Math.max(0, Math.ceil((rest.endAt - Date.now()) / 1000));
      setLeftSec(remain);
      if (remain === 0) {
        setRest(null);
        beep();
      }
    };
    tick();
    const id = setInterval(tick, 250);
    return () => clearInterval(id);
  }, [rest]);

  useEffect(() => {
    const t = timers.current;
    return () => {
      for (const id of Object.values(t)) clearTimeout(id);
    };
  }, []);

  // ---------- 动作 ----------
  function addExercise(date: string, name: string) {
    const n = name.trim();
    if (!n) return;
    if (groupsOf(date).some(([x]) => x === n)) return;
    savePending(date, [...(pending[date] ?? []), n]);
    // 记一次「加动作」，下次打开选择器时常用的会排到前面
    setAddCounts((prev) => {
      const next = { ...prev, [n]: (prev[n] ?? 0) + 1 };
      try {
        localStorage.setItem("i:fit:move-adds", JSON.stringify(next));
      } catch {
        // 隐私模式
      }
      return next;
    });
  }

  function rowsOf(date: string, name: string): SetRow[] {
    return (byDate.get(date) ?? []).filter((r) => r.exercise_name === name);
  }

  /** 直接把组数设成 n：多了补（照上一组的重量次数复制）、少了从尾部删掉。不用一组一组点。 */
  async function setSetCount(date: string, name: string, target: number) {
    const want = Math.max(0, Math.min(30, Math.floor(target)));
    const list = rowsOf(date, name);
    const cur = list.length;
    if (want === cur || !Number.isFinite(want)) return;

    if (want > cur) {
      const last = list[cur - 1];
      const weight = last?.weight ?? "";
      const reps = last?.reps ?? "";
      const add = want - cur;
      const stamp = Date.now();
      const tempIds = Array.from({ length: add }, (_, i) => -(stamp + i));
      // 先乐观加进界面，点得快也不会重复加
      setRows((prev) => [
        ...prev,
        ...tempIds.map((id) => ({
          id,
          date,
          exercise_name: name,
          weight,
          reps,
          rest_sec: 0,
          done_at: "",
        })),
      ]);
      if (pending[date]?.includes(name)) savePending(date, (pending[date] ?? []).filter((x) => x !== name));
      setHint(null);
      try {
        const res = await fetch("/api/exercise-sets", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ date, name, weight, reps, count: add }),
        });
        const data = res.ok ? await res.json() : null;
        const ids: number[] = Array.isArray(data?.ids) ? (data.ids as unknown[]).map(Number) : [];
        if (ids.length) {
          setRows((prev) =>
            prev.map((r) => {
              const k = tempIds.indexOf(r.id);
              return k >= 0 && ids[k] ? { ...r, id: ids[k] } : r;
            }),
          );
        }
      } catch {
        setRows((prev) => prev.filter((r) => !tempIds.includes(r.id)));
        setHint({ rowId: list[0]?.id ?? 0, text: "保存失败，检查一下网络" });
      }
      return;
    }

    // 减少：从尾部删掉多出来的组（同一个撤销组，按一次 Ctrl+Z 整步还原）
    const drop = list.slice(want);
    const dropIds = drop.map((r) => r.id);
    setRows((prev) => prev.filter((r) => !dropIds.includes(r.id)));
    if (rest && dropIds.includes(rest.rowId)) setRest(null);
    if (hint && dropIds.includes(hint.rowId)) setHint(null);
    const group = newUndoGroup();
    for (const id of dropIds) {
      await fetch(`/api/exercise-sets?id=${id}`, {
        method: "DELETE",
        headers: { "X-Undo-Group": group },
      }).catch(() => {});
    }
  }

  /** 做完这一组：记时间；开了自动休息才起倒计时 */
  function finishSet(row: SetRow) {
    const cardio = loadKindOf(row.exercise_name) === "cardio";
    // 有氧填的是时长（分钟），其余填次数；辅助/自重同样按次数记
    const ok = cardio ? num(row.weight) > 0 : num(row.reps) > 0;
    if (!ok) {
      setHint({
        rowId: row.id,
        text: cardio ? "时长要填大于 0 的分钟数" : "次数要填大于 0 的数",
      });
      return;
    }
    setHint(null);
    const t = hhmm();
    const prevDone = doneAtRef.current[row.exercise_name];
    const gap = prevDone ? Math.round((Date.now() - prevDone) / 1000) : 0;
    const restTaken = gap > 0 && gap < 3600 ? gap : 0;

    setRows((p) => p.map((r) => (r.id === row.id ? { ...r, done_at: t, rest_sec: restTaken } : r)));
    doneAtRef.current[row.exercise_name] = Date.now();
    void fetch("/api/exercise-sets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.id, doneAt: t }),
    }).catch(() => {});

    if (autoRest) {
      setRest({
        rowId: row.id,
        name: row.exercise_name,
        endAt: Date.now() + restSec * 1000,
        total: restSec,
      });
    }
  }

  function editSet(row: SetRow, patch: Partial<Pick<SetRow, "weight" | "reps">>) {
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
    if (hint?.rowId === row.id) setHint(null);
    clearTimeout(timers.current[row.id]);
    const next = { ...row, ...patch };
    timers.current[row.id] = setTimeout(() => {
      void fetch("/api/exercise-sets", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, weight: next.weight, reps: next.reps }),
      }).catch(() => {});
    }, 600);
  }

  async function removeSet(id: number) {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (rest?.rowId === id) setRest(null);
    if (hint?.rowId === id) setHint(null);
    await fetch(`/api/exercise-sets?id=${id}`, { method: "DELETE" }).catch(() => {});
  }

  async function removeExercise(date: string, name: string) {
    savePending(date, (pending[date] ?? []).filter((x) => x !== name));
    setRows((prev) => prev.filter((r) => !(r.date === date && r.exercise_name === name)));
    if (rest?.name === name) setRest(null);
    await fetch(`/api/exercise-sets?date=${date}&name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  /** 单组行：折叠时只显示上面那行 ×N，展开后才逐组编辑 */
  const renderSetRow = (r: SetRow, i: number, name: string) => {
    const cardio = loadKindOf(name) === "cardio";
    return (
      <div key={r.id} className="border-b border-zinc-800/40 last:border-b-0">
        <div
          className={`grid items-center gap-2 px-3 py-1.5 hover:bg-zinc-900/40 ${
            cardio
              ? "grid-cols-[38px_minmax(0,1fr)_48px_auto]"
              : "grid-cols-[38px_minmax(0,1fr)_minmax(0,1fr)_48px_auto]"
          }`}
        >
          <span className="text-[11px] tabular-nums text-zinc-600">{i + 1}</span>
          <NumInput value={r.weight} onChange={(v) => editSet(r, { weight: v })} />
          {!cardio && <NumInput value={r.reps} onChange={(v) => editSet(r, { reps: v })} />}
          <span className="text-[11px] tabular-nums text-zinc-600">{r.done_at || "—"}</span>
          <span className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => finishSet(r)}
              title="做完这组"
              className={`rounded-md px-1.5 py-0.5 text-[11px] transition-colors ${
                r.done_at
                  ? "text-emerald-500 hover:bg-emerald-500/10"
                  : "text-zinc-500 hover:bg-zinc-800 hover:text-emerald-400"
              }`}
            >
              做完
            </button>
            <button
              type="button"
              onClick={() => void removeSet(r.id)}
              aria-label="删掉这一组"
              className="rounded px-1 text-zinc-700 transition-colors hover:text-red-400"
            >
              ×
            </button>
          </span>
        </div>

        {hint?.rowId === r.id && (
          <p className="px-3 pb-1.5 text-[11px] text-amber-400">{hint.text}</p>
        )}

        {rest && rest.rowId === r.id && (
          <div className="border-t border-emerald-900/50 bg-emerald-500/[0.07] px-3 py-2">
            <div className="flex items-center gap-3">
              <span
                className={`text-xl font-bold tabular-nums ${
                  leftSec <= 3 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {mmss(leftSec)}
              </span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-[width] duration-200 ease-linear"
                  style={{
                    width: `${rest.total ? (leftSec / rest.total) * 100 : 0}%`,
                  }}
                />
              </div>
              <span className="flex shrink-0 gap-1">
                {REST_PRESETS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      chooseRest(s);
                      setRest({
                        rowId: r.id,
                        name,
                        endAt: Date.now() + s * 1000,
                        total: s,
                      });
                    }}
                    className="rounded px-1 text-[10px] tabular-nums text-zinc-600 transition-colors hover:text-zinc-300"
                  >
                    {s}s
                  </button>
                ))}
              </span>
              <button
                type="button"
                onClick={() => setRest(null)}
                className="shrink-0 rounded-md border border-zinc-700 px-2 py-0.5 text-[11px] text-zinc-400 transition-colors hover:text-zinc-100"
              >
                跳过
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  if (!monday) return <div className="min-h-[100dvh] bg-zinc-950" />;

  const isThisWeek = monday === mondayOf(today);
  const weekSets = rows.length;
  const weekLoad = rows.reduce((s, r) => s + setVolume(r.exercise_name, r.weight, r.reps), 0);

  return (
    <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-[1600px] flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2 lg:flex-nowrap lg:py-0">
          <Link
            href="/"
            aria-label="返回"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </Link>
          <span className="shrink-0 text-base font-semibold">训练记录</span>

          {/* 周汇总：原来独占一行，现在直接进页头 */}
          <div className="hidden min-w-0 items-baseline gap-2 text-xs md:flex">
            <span className="shrink-0 font-semibold tabular-nums">
              {monthDayCn(days[0])} – {monthDayCn(days[6])}
            </span>
            {isThisWeek && <span className="shrink-0 text-emerald-400">本周</span>}
            <span className="truncate tabular-nums text-zinc-500">
              练了 {activeDays.length} 天 · {weekSets} 组
              {weekLoad > 0 ? ` · 总量 ${Math.round(weekLoad)} kg` : ""}
            </span>
          </div>

          <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:justify-start">
            {/* 休息设置 */}
            <div className="flex items-center gap-1.5">
              <span className="hidden text-[11px] text-zinc-500 xl:inline">做完自动休息</span>
              <button
                type="button"
                onClick={toggleAutoRest}
                aria-pressed={autoRest}
                aria-label="做完自动休息"
                className={`relative h-5 w-9 shrink-0 rounded-full p-0.5 transition-colors ${
                  autoRest ? "bg-emerald-500" : "bg-zinc-700"
                }`}
              >
                <span
                  className={`block h-4 w-4 rounded-full bg-zinc-950 shadow transition-transform duration-200 ${
                    autoRest ? "translate-x-4" : "translate-x-0"
                  }`}
                />
              </button>
            </div>
            <div className="hidden items-center gap-1 border-l border-zinc-800 pl-2 sm:flex">
              <span className="hidden text-[10px] text-zinc-600 xl:inline">休息</span>
              {REST_PRESETS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => chooseRest(s)}
                  className={`rounded-md px-1.5 py-1 text-[11px] tabular-nums transition-colors ${
                    restSec === s
                      ? "bg-zinc-800 text-emerald-400"
                      : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
                  }`}
                >
                  {s}s
                </button>
              ))}
            </div>

            <AddExerciseMenu
              days={days}
              today={today}
              freq={moveFreq}
              onPick={(date, name) => addExercise(date, name)}
            />

            <div className="ml-0.5 flex items-center gap-0.5 border-l border-zinc-800 pl-1.5">
              <button
                type="button"
                onClick={() => setMonday(addDays(monday, -7))}
                className="rounded-lg px-1.5 py-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="上一周"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => setMonday(mondayOf(today))}
                className={`rounded-lg px-2 py-1 text-xs transition-colors ${
                  isThisWeek ? "text-zinc-300" : "text-emerald-400 hover:bg-zinc-800"
                }`}
              >
                本周
              </button>
              <button
                type="button"
                onClick={() => setMonday(addDays(monday, 7))}
                className="rounded-lg px-1.5 py-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                aria-label="下一周"
              >
                ›
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1600px] px-4 pb-20 pt-3 lg:px-6 lg:py-4 lg:pb-24">

        {/* 训练内容：横向 7 天，只显示有记录的天 */}
        <div className="min-h-[50dvh]">
          {loading ? (
            <p className="py-16 text-center text-sm text-zinc-600">加载中…</p>
          ) : activeDays.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 py-16 text-center text-sm text-zinc-600">
              这一周还没有记录，点右上角「＋ 加动作」开始（可以提前规划未来某周）
            </div>
          ) : (
            <div className="flex items-stretch gap-3 overflow-x-auto pb-4">
              {activeDays.map((d) => {
                const list = byDate.get(d) ?? [];
                const groups = groupsOf(d);
                const totalSets = list.length;
                const totalLoad = list.reduce(
                  (s, r) => s + setVolume(r.exercise_name, r.weight, r.reps),
                  0,
                );
                const isToday = d === today;
                return (
                  <section
                    key={d}
                    className={`flex min-h-0 min-w-[280px] flex-1 flex-col overflow-hidden rounded-xl border ${
                      isToday ? "border-emerald-500/40" : "border-zinc-800"
                    }`}
                  >
                    {/* 天头部 */}
                    <div className="flex items-center gap-2 border-b border-zinc-800 bg-zinc-900/40 px-3 py-2">
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-sm font-bold tabular-nums ${
                          isToday ? "bg-emerald-500/15 text-emerald-400" : "text-zinc-200"
                        }`}
                      >
                        {weekdayCn(d)}
                      </span>
                      <span className="text-sm text-zinc-400">{monthDayCn(d)}</span>
                      {isToday && <span className="text-[11px] text-emerald-400">今天</span>}
                      <span className="text-[11px] tabular-nums text-zinc-500">
                        {totalSets} 组{totalLoad > 0 ? ` · ${Math.round(totalLoad)}kg` : ""}
                      </span>
                      <div className="ml-auto">
                        <AddExerciseMenu days={[d]} today={today} freq={moveFreq} onPick={(_, name) => addExercise(d, name)} compact />
                      </div>
                    </div>

                    {/* 该天所有动作组 */}
                    <div className="min-h-0 flex-1 overflow-y-auto">
                      {groups.map(([name, glist]) => {
                        const vol = glist.reduce(
                          (s, r) => s + setVolume(r.exercise_name, r.weight, r.reps),
                          0,
                        );
                        const kind = loadKindOf(name);
                        const cardio = kind === "cardio";
                        return (
                          <div key={name} className="border-b border-zinc-800/60 last:border-b-0">
                            <div className="flex items-center gap-2 px-3 py-2">
                              <h2 className="min-w-0 truncate text-[15px] font-semibold">{name}</h2>
                              {cardio && (
                                <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-400">
                                  有氧
                                </span>
                              )}
                              {kind === "assisted" && (
                                <span className="shrink-0 rounded bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-400">
                                  辅助
                                </span>
                              )}
                              <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
                                {glist.length > 0 ? `${glist.length} 组` : "未开始"}
                                {vol > 0 ? ` · ${Math.round(vol)}kg` : ""}
                              </span>
                              <button
                                type="button"
                                onClick={() => void removeExercise(d, name)}
                                aria-label={`删除 ${name}`}
                                className="ml-auto shrink-0 rounded px-1 text-zinc-600 transition-colors hover:text-red-400"
                              >
                                ×
                              </button>
                            </div>

                            {/* 列头：有氧只记时长，不显示重量/次数 */}
                            <div
                              className={`grid items-center gap-2 border-y border-zinc-800/50 px-3 py-1 text-[10px] text-zinc-600 ${
                                cardio
                                  ? "grid-cols-[38px_minmax(0,1fr)_48px_auto]"
                                  : "grid-cols-[38px_minmax(0,1fr)_minmax(0,1fr)_48px_auto]"
                              }`}
                            >
                              <span>组</span>
                              <span>{weightFieldLabel(name)}</span>
                              {!cardio && <span>次数</span>}
                              <span>时间</span>
                              <span />
                            </div>

                            {groupSameSets(glist).map((g) => {
                              const key = `${name}:${g.rows[0].id}`;
                              const open = openGroups[key] === true;
                              if (g.rows.length === 1) {
                                return renderSetRow(g.rows[0], g.start, name);
                              }
                              return (
                                <div key={key}>
                                  {/* 完全一样的连续组收成一行：显示「1-4 / 重量 / 次数 / ×4 组」，点开才逐组编辑 */}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setOpenGroups((prev) => ({ ...prev, [key]: !open }))
                                    }
                                    title={open ? "收起这几组" : "展开查看 / 编辑这几组"}
                                    className={`grid w-full items-center gap-2 border-b border-zinc-800/40 bg-zinc-900/25 px-3 py-1.5 text-left transition-colors hover:bg-zinc-900/60 ${
                                      cardio
                                        ? "grid-cols-[38px_minmax(0,1fr)_48px_auto]"
                                        : "grid-cols-[38px_minmax(0,1fr)_minmax(0,1fr)_48px_auto]"
                                    }`}
                                  >
                                    <span className="text-[11px] tabular-nums text-zinc-500">
                                      {g.start + 1}-{g.start + g.rows.length}
                                    </span>
                                    <span className="truncate text-sm tabular-nums text-zinc-200">
                                      {weightDisplay(name, g.weight)}
                                    </span>
                                    {!cardio && (
                                      <span className="truncate text-sm tabular-nums text-zinc-200">
                                        {g.reps || "—"}
                                      </span>
                                    )}
                                    <span className="text-[11px] tabular-nums text-zinc-600">
                                      {g.rows[g.rows.length - 1].done_at || "—"}
                                    </span>
                                    <span className="flex items-center justify-end gap-1.5">
                                      <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-emerald-400">
                                        ×{g.rows.length}
                                      </span>
                                      <span className="text-[10px] text-zinc-500">
                                        {open ? "收起" : "展开"}
                                      </span>
                                    </span>
                                  </button>

                                  {open &&
                                    g.rows.map((r, k) => renderSetRow(r, g.start + k, name))}
                                </div>
                              );
                            })}

                            <SetCountBar
                              current={glist.length}
                              onSet={(n) => void setSetCount(d, name, n)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 组数设置条：直接输入或点 ±，把这个动作的组数设成 N（多了补、少了删），不用一组一组点。 */
function SetCountBar({ current, onSet }: { current: number; onSet: (n: number) => void }) {
  /** 正在输入中的值；null = 显示当前真实组数 */
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n) && n !== current) onSet(n);
  }

  return (
    <div className="flex items-center justify-center gap-1 border-t border-zinc-800/40 bg-zinc-900/20 py-1.5">
      <span className="text-[11px] text-zinc-500">组数</span>
      <button
        type="button"
        aria-label="减一组"
        onClick={() => {
          setDraft(null);
          if (current > 0) onSet(current - 1);
        }}
        className="flex h-5 w-5 items-center justify-center rounded text-sm leading-none text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
      >
        −
      </button>
      <input
        value={draft ?? String(current)}
        onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, ""))}
        onFocus={(e) => e.target.select()}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(null);
        }}
        inputMode="numeric"
        aria-label="组数"
        className="w-10 rounded bg-transparent px-1 py-0.5 text-center text-sm font-semibold tabular-nums text-zinc-100 outline-none transition-colors hover:bg-zinc-800/60 focus:bg-zinc-800 focus:ring-1 focus:ring-emerald-500"
      />
      <button
        type="button"
        aria-label="加一组"
        onClick={() => {
          setDraft(null);
          onSet(current + 1);
        }}
        className="flex h-5 w-5 items-center justify-center rounded text-sm leading-none text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
      >
        ＋
      </button>
      <span className="text-[11px] text-zinc-600">组</span>
    </div>
  );
}

/** 行内数字框：平时像文本，点一下就能改 */
function NumInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
      inputMode="decimal"
      placeholder="—"
      className="w-full rounded bg-transparent px-1.5 py-1 text-left text-sm tabular-nums text-zinc-100 outline-none transition-colors placeholder:text-zinc-700 hover:bg-zinc-800/60 focus:bg-zinc-800 focus:ring-1 focus:ring-emerald-500"
    />
  );
}

/** 添加动作：三级选择（部位 → 器械 → 动作）。
 *  非 compact：完整按钮，先选日期（某天）再选部位/器械/动作。
 *  compact：只针对某一天，直接选部位/器械/动作。 */
function AddExerciseMenu({
  days,
  today,
  freq = {},
  onPick,
  compact = false,
}: {
  days: string[];
  today: string;
  /** 动作 → 常用分数（历史天数 + 本机添加次数），用于排序和「常用」快捷入口 */
  freq?: Record<string, number>;
  onPick: (date: string, name: string) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [part, setPart] = useState<PartKey | null>(null);
  const [equip, setEquip] = useState<EquipmentGroupKey | "全部">("全部");
  const boxRef = useRef<HTMLDivElement | null>(null);

  // 打开时初始化：非 compact 默认选今天（不在本周则第一个可选日）
  function openMenu() {
    setOpen(true);
    if (!date) {
      const target = days.includes(today) ? today : days[0];
      setDate(target);
    }
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setPart(null);
        setEquip("全部");
      }
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  const moves = useMemo(() => {
    if (!part) return [];
    // 常练的排前面，其次按业内热度；没有统计时就是原来的热度排序
    return rankMovesByFreq(movesByPartEquip(part, equip), freq);
  }, [part, equip, freq]);

  function pickMove(name: string) {
    const d = compact ? days[0] : date;
    if (d) onPick(d, name);
    setOpen(false);
    setPart(null);
    setEquip("全部");
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openMenu())}
        className={
          compact
            ? "shrink-0 rounded-md px-2 py-1 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/10"
            : "flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
        }
      >
        ＋ {compact ? "加动作" : "加动作"}
      </button>

      {open && (
        <div className="absolute left-1/2 top-full z-50 mt-1 max-h-[70vh] w-72 -translate-x-1/2 overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-2xl shadow-black/70">
          {/* 第一级：日期（仅非 compact 多天时显示） */}
          {!compact && days.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1">
              {days.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDate(d)}
                  className={`rounded-md px-2 py-1 text-[11px] tabular-nums transition-colors ${
                    date === d
                      ? "bg-emerald-500/15 text-emerald-400"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                  }`}
                >
                  {weekdayCn(d)}
                </button>
              ))}
            </div>
          )}

          {/* 第二级：部位 */}
          {!part ? (
            <ul>
              {PARTS.map((p) => (
                <li key={p}>
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      setPart(p);
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-[13px] text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
                  >
                    <span>{p}</span>
                    <span className="text-[11px] text-zinc-600">›</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <>
              {/* 返回部位 */}
              <button
                type="button"
                onClick={() => {
                  setPart(null);
                  setEquip("全部");
                }}
                className="mb-1 flex items-center gap-1 text-[11px] text-zinc-500 transition-colors hover:text-zinc-200"
              >
                ‹ 返回部位
              </button>

              {/* 第三级：器械大类 */}
              <div className="mb-2 flex flex-wrap gap-1">
                {(["全部", ...EQUIPMENT_GROUP_KEYS] as const).map((e) => (
                  <button
                    key={e}
                    type="button"
                    onClick={() => setEquip(e as EquipmentGroupKey | "全部")}
                    className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                      equip === e
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                    }`}
                  >
                    {e}
                  </button>
                ))}
              </div>

              {/* 动作列表 */}
              <ul className="max-h-64 overflow-y-auto">
                {moves.length === 0 ? (
                  <li className="px-2 py-3 text-center text-[11px] text-zinc-600">
                    这个部位没有「{equip}」类动作
                  </li>
                ) : (
                  moves.map((m) => (
                    <li key={m.name}>
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          pickMove(m.name);
                        }}
                        className="block w-full truncate rounded-md px-2 py-1.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                      >
                        {m.name}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </>
          )}
        </div>
      )}
    </div>
  );
}
