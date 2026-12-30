"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { SITE_HEADER_CLASS, SITE_HEADER_INNER_CLASS } from "@/app/_components/PageHeader";
import BackButton from "@/app/_components/ui/BackButton";
import WeekNav from "@/app/_components/WeekNav";
import { useSnapToToday } from "@/app/_components/useSnapToToday";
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

/**
 * 所有行（列头 / 单组行 / 折叠行）必须共用同一套列宽模板。
 * 之前折叠行末列用 auto，和单组行的 32px 不一样，1fr 分到的宽度就不同，
 * 「次数」列的左边缘自然对不齐。末列固定 80px：每行都放「按本行加一组」+「删除」（各 36px + 8px 间距），不再二选一。
 */
const SET_GRID = "grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)_80px]";
const SET_GRID_CARDIO = "grid-cols-[32px_minmax(0,1fr)_80px]";
/** 折叠行前三列合成一个可点开的按钮，子网格扣除末列后与主网格严格同宽 */
const SET_SUBGRID = "grid-cols-[32px_minmax(0,1fr)_minmax(0,1fr)]";
const SET_SUBGRID_CARDIO = "grid-cols-[32px_minmax(0,1fr)]";

/** 乐观追加的临时 id（负数，不与真实自增 id 冲突）。放在模块级，组件内不碰时钟/随机数。 */
let tempIdSeq = 0;
function makeTempIds(n: number): number[] {
  return Array.from({ length: n }, () => --tempIdSeq);
}

/** 真实组号的紧凑显示：连续段 1-3，不连续 4,8-9（下标 0-based → 显示 1-based） */
function formatIndices(indices: number[]): string {
  const nums = indices.map((i) => i + 1).sort((a, b) => a - b);
  const parts: string[] = [];
  let s = 0;
  for (let i = 1; i <= nums.length; i++) {
    if (i === nums.length || nums[i] !== nums[i - 1] + 1) {
      parts.push(i - 1 === s ? String(nums[s]) : `${nums[s]}-${nums[i - 1]}`);
      s = i;
    }
  }
  return parts.join(",");
}

export default function TrainingLog() {
  const [today, setToday] = useState("");
  /** 当前周所在周一（YYYY-MM-DD），周视图按它定位整周 */
  const [monday, setMonday] = useState("");
  const [rows, setRows] = useState<SetRow[]>([]);
  const [loading, setLoading] = useState(true);

  /** 手机端横向按天吸附：首屏落到今天那一列，之后交给 CSS scroll-snap */
  const dayScrollRef = useRef<HTMLDivElement>(null);
  useSnapToToday(dayScrollRef, today, !loading, monday);

  /** 加了动作、还没加第一组的（存 localStorage，刷新不丢）。key = 日期 */
  const [pending, setPending] = useState<Record<string, string[]>>({});

  /** 动作使用统计：历史训练里出现在多少天（服务端）+ 本机点「加动作」的次数（localStorage） */
  const [historyDays, setHistoryDays] = useState<Record<string, number>>({});
  const [addCounts, setAddCounts] = useState<Record<string, number>>({});

  /** 哪些「完全一样的连续组」被展开了；默认收起，只显示 ×N 的缩略行 */
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const [hint, setHint] = useState<{ rowId: number; text: string } | null>(null);

  /** 刚点「加动作」加进来的卡片（key = 日期|动作名）：挂载时播一次淡入上移，播完就摘掉，重渲染不再重复播 */
  const [freshMoves, setFreshMoves] = useState<Record<string, true>>({});

  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});
  const freshTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  // ---------- 日期 / 偏好 ----------
  useEffect(() => {
    const d = todayYmd(new Date());
    setToday(d);
    setMonday(mondayOf(d));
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
  }, [monday]); // eslint-disable-line react-hooks/exhaustive-deps

  const savePending = useCallback((date: string, list: string[]) => {
    setPending((prev) => ({ ...prev, [date]: list }));
    try {
      localStorage.setItem(`i:fit:pending:${date}`, JSON.stringify(list));
    } catch {
      // 隐私模式
    }
  }, []);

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

  // ---------- 动作 ----------
  useEffect(() => {
    const t = timers.current;
    const ft = freshTimers.current;
    return () => {
      for (const id of Object.values(t)) clearTimeout(id);
      for (const id of Object.values(ft)) clearTimeout(id);
    };
  }, []);

  function addExercise(date: string, name: string) {
    const n = name.trim();
    if (!n) return;
    if (groupsOf(date).some(([x]) => x === n)) return;
    savePending(date, [...(pending[date] ?? []), n]);
    // 新卡片播一次出现动画（fadein：淡入 + 轻微上移），之后摘掉标记，避免别处重渲染时重复播
    const key = `${date}|${n}`;
    setFreshMoves((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
    clearTimeout(freshTimers.current[key]);
    freshTimers.current[key] = setTimeout(() => {
      delete freshTimers.current[key];
      setFreshMoves((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, 400);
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

  /**
   * 加组的唯一出口：参数由调用方给，不再写死「照最后一组复制」。
   * 三处复用：折叠行的「按本行加一组」、底部「新组」面板、组数输入框批量补组。
   */
  async function appendSets(date: string, name: string, weight: string, reps: string, add: number) {
    const tempIds = makeTempIds(add);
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
      setHint({ rowId: rowsOf(date, name)[0]?.id ?? 0, text: "保存失败，检查一下网络" });
    }
  }

  /** 直接把组数设成 n：多了补（照上一组的重量次数复制）、少了从尾部删掉。不用一组一组点。 */
  async function setSetCount(date: string, name: string, target: number) {
    const want = Math.max(0, Math.min(30, Math.floor(target)));
    const list = rowsOf(date, name);
    const cur = list.length;
    if (want === cur || !Number.isFinite(want)) return;

    if (want > cur) {
      const last = list[cur - 1];
      await appendSets(date, name, last?.weight ?? "", last?.reps ?? "", want - cur);
      return;
    }

    // 减少：从尾部删掉多出来的组（与折叠行删整组共用同一套逻辑）
    await removeGroup(list.slice(want));
  }

  /** 删一组或多组：同一个撤销组，按一次 Ctrl+Z 整步还原 */
  async function removeGroup(drop: SetRow[]) {
    const ids = drop.map((r) => r.id);
    if (!ids.length) return;
    setRows((prev) => prev.filter((r) => !ids.includes(r.id)));
    if (hint && ids.includes(hint.rowId)) setHint(null);
    const group = newUndoGroup();
    for (const id of ids) {
      await fetch(`/api/exercise-sets?id=${id}`, {
        method: "DELETE",
        headers: { "X-Undo-Group": group },
      }).catch(() => {});
    }
  }

  /** 改重量/次数：提交（在输入框失焦/回车时调用）。输入过程不更新 rows，
   *  这样「相同组折叠」不会在打字中途重算把输入框弹掉，改完再分组。 */
  function commitSet(row: SetRow, patch: Partial<Pick<SetRow, "weight" | "reps">>) {
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
    if (hint?.rowId === row.id) setHint(null);
    clearTimeout(timers.current[row.id]);
    void fetch("/api/exercise-sets", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: row.id, weight: patch.weight ?? row.weight, reps: patch.reps ?? row.reps }),
    }).catch(() => {});
  }

  async function removeSet(id: number) {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    setRows((prev) => prev.filter((r) => r.id !== id));
    if (hint?.rowId === id) setHint(null);
    await fetch(`/api/exercise-sets?id=${id}`, { method: "DELETE" }).catch(() => {});
  }

  async function removeExercise(date: string, name: string) {
    savePending(date, (pending[date] ?? []).filter((x) => x !== name));
    setRows((prev) => prev.filter((r) => !(r.date === date && r.exercise_name === name)));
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
            cardio ? SET_GRID_CARDIO : SET_GRID
          }`}
        >
          <span className="text-[11px] tabular-nums text-zinc-500">{i + 1}</span>
          <NumInput
            value={r.weight}
            zeroText={cardio || loadKindOf(name) === "assisted" ? undefined : "自重"}
            onCommit={(v) => commitSet(r, { weight: v })}
          />
          {!cardio && <NumInput value={r.reps} onCommit={(v) => commitSet(r, { reps: v })} />}
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => void appendSets(r.date, name, r.weight, r.reps, 1)}
              aria-label={`按 ${r.weight} ${r.reps} 再加一组`}
              title="按这一行的数据加一组"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-base leading-none text-emerald-400 transition-colors hover:bg-emerald-500/20 hover:text-emerald-300 active:bg-emerald-500/25"
            >
              ＋
            </button>
            <button
              type="button"
              onClick={() => void removeSet(r.id)}
              aria-label="删掉这一组"
              className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800/70 text-base leading-none text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-red-400 active:bg-zinc-700"
            >
              ×
            </button>
          </div>
        </div>

        {hint?.rowId === r.id && (
          <p className="px-3 pb-1.5 text-[11px] text-amber-400">{hint.text}</p>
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
      <header className={SITE_HEADER_CLASS}>
        <div className={SITE_HEADER_INNER_CLASS}>
          <BackButton />
          <h1 className="shrink-0 text-[22px] font-semibold leading-tight tracking-[-0.02em] text-zinc-100">
            训练记录
          </h1>

          {/* 周汇总：日期范围交给共用 WeekNav 显示，这里只留本周训练量 */}
          <div className="hidden min-w-0 items-baseline gap-2 text-xs md:flex">
            <span className="truncate tabular-nums text-zinc-500">
              练了 {activeDays.length} 天 · {weekSets} 组
              {weekLoad > 0 ? ` · 总量 ${Math.round(weekLoad)} kg` : ""}
            </span>
          </div>

          <div className="ml-auto flex w-full flex-wrap items-center justify-end gap-1.5 sm:w-auto sm:justify-start">
            <AddExerciseMenu
              days={days}
              today={today}
              freq={moveFreq}
              onPick={(date, name) => addExercise(date, name)}
            />

            <div className="ml-0.5 border-l border-zinc-800 pl-1">
              <WeekNav
                monday={monday}
                isThisWeek={isThisWeek}
                onShift={(n) => setMonday(addDays(monday, 7 * n))}
                onToday={() => setMonday(mondayOf(today))}
              />
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1600px] px-4 pb-20 pt-3 lg:px-6 lg:py-4 lg:pb-24">

        {/* 训练内容：横向 7 天，只显示有记录的天 */}
        <div className="min-h-[50dvh]">
          {loading ? (
            <p className="py-16 text-center text-sm text-zinc-500">加载中…</p>
          ) : activeDays.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-800 py-16 text-center text-sm text-zinc-500">
              这一周还没有记录，点右上角「＋ 加动作」开始（可以提前规划未来某周）
            </div>
          ) : (
            <div
              ref={dayScrollRef}
              className="flex snap-x snap-mandatory items-stretch gap-3 overflow-x-auto pb-4 sm:snap-none"
            >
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
                    data-date={d}
                    // 手机端一列占满内容宽（100vw - px-4 左右各 16px），snap-start 把当天完整显示出来；
                    // 桌面（≥sm）恢复原来的 7 天均分 + 最小 280px。
                    className={`flex min-h-0 w-[calc(100vw-2rem)] shrink-0 snap-start flex-col overflow-hidden rounded-xl border sm:w-auto sm:min-w-[280px] sm:shrink sm:flex-1 ${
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
                          <div
                            key={name}
                            className="border-b border-zinc-800/60 last:border-b-0"
                            style={
                              freshMoves[`${d}|${name}`]
                                ? { animation: "fadein 160ms ease-out" }
                                : undefined
                            }
                          >
                            <div className="flex items-center gap-2 px-3 py-2">
                              <h2 className="min-w-0 truncate text-[15px] font-semibold">{name}</h2>
                              {cardio && (
                                <span className="shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[11px] text-emerald-400">
                                  有氧
                                </span>
                              )}
                              {kind === "assisted" && (
                                <span className="shrink-0 rounded bg-amber-500/10 px-1.5 py-0.5 text-[11px] text-amber-400">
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
                                className="-my-2 -mr-2 ml-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-base text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-red-400"
                              >
                                ×
                              </button>
                            </div>

                            {/* 列头：有氧只记时长，不显示次数；和下面每组同一套列，数字严格对齐 */}
                            <div
                              className={`grid items-center gap-2 border-y border-zinc-800/50 px-3 py-1 text-[11px] text-zinc-500 ${
                                cardio ? SET_GRID_CARDIO : SET_GRID
                              }`}
                            >
                              <span>组</span>
                              <span className="px-1.5">{weightFieldLabel(name)}</span>
                              {!cardio && <span className="px-1.5">次数</span>}
                              <span />
                            </div>

                            {groupSameSets(glist).map((g) => {
                              const key = `${name}:${g.rows[0].id}`;
                              const open = openGroups[key] === true;
                              if (g.rows.length === 1) {
                                return renderSetRow(g.rows[0], g.indices[0], name);
                              }
                              const badge = (
                                <span className="ml-auto shrink-0 rounded bg-emerald-500/10 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-emerald-400">
                                  ×{g.rows.length} {open ? "⌃" : "⌄"}
                                </span>
                              );
                              return (
                                <div key={key}>
                                  {/* 参数完全一样的组收成一行（不要求相邻）：显示「1-3,8 / 10kg / 10 / ×4」，点开才逐组编辑。
                                      外层与主网格同模板；前三列合成一个展开按钮，子网格扣除末列后严格对齐。 */}
                                  <div
                                    className={`grid w-full items-center gap-2 border-b border-zinc-800/40 bg-zinc-900/25 px-3 py-1.5 transition-colors hover:bg-zinc-900/60 ${
                                      cardio ? SET_GRID_CARDIO : SET_GRID
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setOpenGroups((prev) => ({ ...prev, [key]: !open }))
                                      }
                                      title={open ? "收起这几组" : "展开查看 / 编辑这几组"}
                                      className={`grid items-center gap-2 text-left ${
                                        cardio
                                          ? `col-span-2 ${SET_SUBGRID_CARDIO}`
                                          : `col-span-3 ${SET_SUBGRID}`
                                      }`}
                                    >
                                      <span className="truncate text-[11px] tabular-nums text-zinc-500">
                                        {formatIndices(g.indices)}
                                      </span>
                                      <span className="flex min-w-0 items-center justify-between gap-1 px-1.5 text-sm tabular-nums text-zinc-200">
                                        {/* 数值优先完整显示：以前 truncate 会被 ×N 徽标挤成「1..」 */}
                                        <span className="shrink-0">{weightDisplay(name, g.weight)}</span>
                                        {cardio && badge}
                                      </span>
                                      {!cardio && (
                                        <span className="flex min-w-0 items-center justify-between gap-1 px-1.5 text-sm tabular-nums text-zinc-200">
                                          <span className="shrink-0">{g.reps || "—"}</span>
                                          {badge}
                                        </span>
                                      )}
                                    </button>
                                    <div className="flex items-center justify-end gap-2">
                                      {/* 按这一组的数据直接再加一组；因为按参数归组，会自动并进这一组 */}
                                      <button
                                        type="button"
                                        onClick={() => void appendSets(d, name, g.weight, g.reps, 1)}
                                        aria-label={`按 ${weightDisplay(name, g.weight)} ${g.reps} 再加一组`}
                                        title="按这一组的数据加一组"
                                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 text-base leading-none text-emerald-400 transition-colors hover:bg-emerald-500/20 hover:text-emerald-300 active:bg-emerald-500/25"
                                      >
                                        ＋
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void removeGroup(g.rows)}
                                        aria-label={`删掉这 ${g.rows.length} 组`}
                                        title={`删掉这 ${g.rows.length} 组（可 Ctrl/⌘+Z 撤销）`}
                                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800/70 text-base leading-none text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-red-400 active:bg-zinc-700"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  </div>

                                  {open &&
                                    g.rows.map((r, k) => renderSetRow(r, g.indices[k], name))}
                                </div>
                              );
                            })}

                            <SetCountBar
                              current={glist.length}
                              name={name}
                              cardio={cardio}
                              last={glist[glist.length - 1]}
                              onSet={(n) => void setSetCount(d, name, n)}
                              onAddWith={(w, r) => void appendSets(d, name, w, r, 1)}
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

/**
 * 组数设置条：直接输入或点 −，把组数设成 N（少了删）；
 * 点 ＋ 先填「这一组的重量 / 次数」再添加，参数完全由用户定，不再默认复制最后一组。
 */
function SetCountBar({
  current,
  name,
  cardio,
  last,
  onSet,
  onAddWith,
}: {
  current: number;
  name: string;
  cardio: boolean;
  last?: { weight: string; reps: string };
  onSet: (n: number) => void;
  onAddWith: (weight: string, reps: string) => void;
}) {
  /** 正在输入中的值；null = 显示当前真实组数 */
  const [draft, setDraft] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [w, setW] = useState("");
  const [r, setR] = useState("");

  function commit() {
    if (draft === null) return;
    const n = Number.parseInt(draft, 10);
    setDraft(null);
    if (Number.isFinite(n) && n !== current) onSet(n);
  }

  function openAdd() {
    setDraft(null);
    setW(last?.weight ?? "");
    setR(last?.reps ?? "");
    setAdding(true);
  }

  const numInput =
    "w-16 rounded-lg bg-zinc-950/60 px-2 py-1.5 text-center text-sm tabular-nums text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 hover:bg-zinc-800 focus:bg-zinc-800 focus:ring-1 focus:ring-emerald-500";

  // 与全站 iOS 卡片语言一致：圆角淡卡片、左右分区、绿色强调按钮（同顶栏「＋ 加动作」）
  return (
    <div className="px-3 pb-2 pt-1.5">
      <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-1.5">
        <span className="text-[11px] text-zinc-500">组数</span>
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
          className="w-9 rounded-lg bg-transparent py-0.5 text-center text-base font-semibold tabular-nums text-zinc-100 outline-none transition-colors hover:bg-zinc-800/60 focus:bg-zinc-800 focus:ring-1 focus:ring-emerald-500"
        />
        <span className="text-[11px] text-zinc-500">组</span>
        <div className="ml-auto flex items-center gap-1.5">
          <button
            type="button"
            aria-label="减一组"
            onClick={() => {
              setDraft(null);
              if (current > 0) onSet(current - 1);
            }}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-800/70 text-base leading-none text-zinc-300 transition-colors hover:bg-zinc-700 hover:text-white"
          >
            −
          </button>
          <button
            type="button"
            aria-label="加一组（可指定重量次数）"
            aria-expanded={adding}
            onClick={openAdd}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500 text-base font-semibold leading-none text-zinc-950 transition-colors hover:bg-emerald-400"
          >
            ＋
          </button>
        </div>
      </div>

      {adding && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/40 px-3 py-2">
          <span className="text-[11px] text-zinc-500">新组</span>
          <input
            autoFocus
            value={w}
            onChange={(e) => setW(e.target.value.replace(/[^\d.]/g, ""))}
            onKeyDown={(e) => {
              if (e.key === "Enter") onAddWith(w, cardio ? "" : r);
              if (e.key === "Escape") setAdding(false);
            }}
            inputMode="decimal"
            aria-label="新组重量"
            placeholder={weightFieldLabel(name)}
            className={numInput}
          />
          {!cardio && (
            <>
              <span className="text-[11px] text-zinc-500">×</span>
              <input
                value={r}
                onChange={(e) => setR(e.target.value.replace(/[^\d.]/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onAddWith(w, r);
                  if (e.key === "Escape") setAdding(false);
                }}
                inputMode="decimal"
                aria-label="新组次数"
                placeholder="次数"
                className={numInput}
              />
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                onAddWith(w, cardio ? "" : r);
                setAdding(false);
              }}
              className="inline-flex min-h-10 items-center rounded-lg bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
            >
              添加
            </button>
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="inline-flex min-h-10 items-center rounded-lg px-3 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
            >
              取消
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** 行内数字框：平时像文本，点一下就能改。
 *  输入时只改本地草稿、不通知父组件——这样「相同组折叠」不会在打字中途重算把输入框弹掉，
 *  失焦/回车才提交一次（改完再分组）。 */
function NumInput({
  value,
  onCommit,
  zeroText,
}: {
  value: string;
  onCommit: (v: string) => void;
  /** 0 / 空时非编辑态显示这个文案（如「自重」）；聚焦后露出原始数字以便修改 */
  zeroText?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const isZero = !!zeroText && (value.trim() === "" || Number(value) === 0);
  const shown = draft ?? (isZero && !focused ? zeroText! : value);
  return (
    <input
      value={shown}
      onChange={(e) => setDraft(e.target.value.replace(/[^\d.]/g, ""))}
      onFocus={(e) => {
        setFocused(true);
        e.target.select();
      }}
      onBlur={() => {
        setFocused(false);
        if (draft !== null && draft !== value) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(null);
          (e.target as HTMLInputElement).blur();
        }
      }}
      inputMode="decimal"
      placeholder="—"
      className="w-full rounded bg-transparent px-1.5 py-1 text-left text-sm tabular-nums text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 hover:bg-zinc-800/60 focus:bg-zinc-800 focus:ring-1 focus:ring-emerald-500"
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
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  /** compact 菜单的固定定位坐标（挂到 body 上，避免被当天卡片的 overflow-hidden 裁掉） */
  const [compactPos, setCompactPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const panelId = useId();

  // 触屏防误触：只有「按下到抬起几乎没移动」才算点击选中。
  // 之前用 onPointerDown 直接选中，手指在列表上一滑就被判成点中，列表根本滚不动。
  const pointerRef = useRef<{ x: number; y: number; id: number; moved: boolean } | null>(null);
  /** 列表刚滚动过（含惯性滚动）：这期间的 click 当作「碰停」，不算选中 */
  const scrollGuard = useRef(false);
  const scrollGuardTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (scrollGuardTimer.current) clearTimeout(scrollGuardTimer.current);
    };
  }, []);

  function onScrollPointerDown(e: ReactPointerEvent) {
    pointerRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId, moved: false };
  }

  function onScrollPointerMove(e: ReactPointerEvent) {
    const p = pointerRef.current;
    if (!p || p.id !== e.pointerId || p.moved) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 8) p.moved = true;
  }

  /** 列表滚动时调用：滚动（含惯性）结束后 250ms 内的 click 一律忽略 */
  function onScrollAreaScroll() {
    scrollGuard.current = true;
    if (scrollGuardTimer.current) clearTimeout(scrollGuardTimer.current);
    scrollGuardTimer.current = setTimeout(() => {
      scrollGuardTimer.current = null;
      scrollGuard.current = false;
    }, 250);
  }

  /** 这次 click 能不能当成真正的「点选」 */
  function isTap() {
    if (pointerRef.current?.moved) return false;
    return !scrollGuard.current;
  }

  /** compact：按按钮位置算出菜单贴在哪，高度不超过视口剩余空间 */
  function placeCompact() {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = 288;
    const margin = 8;
    const left = Math.min(
      Math.max(margin, r.left + r.width / 2 - width / 2),
      Math.max(margin, window.innerWidth - width - margin),
    );
    const top = r.bottom + 4;
    const maxHeight = Math.max(200, Math.min(window.innerHeight * 0.7, window.innerHeight - top - margin));
    setCompactPos({ left, top, maxHeight });
  }

  function closeMenu() {
    setOpen(false);
    setPart(null);
    setEquip("全部");
  }

  // 打开时初始化：非 compact 默认选今天（不在本周则第一个可选日）
  function openMenu() {
    setOpen(true);
    if (!date) {
      const target = days.includes(today) ? today : days[0];
      setDate(target);
    }
    if (compact) placeCompact();
  }

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      const t = e.target as Node;
      // 菜单可能被 portal 到 body 上，panelRef 也要算「点在菜单里」
      if (boxRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      closeMenu();
    };
    // Esc 收起并把焦点还给触发按钮，键盘用户不会掉进页面空白里
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      closeMenu();
      btnRef.current?.focus();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // 打开后把焦点移进面板（并等 compact 定位完成、portal 真正挂上之后）
  useEffect(() => {
    if (!open) return;
    if (compact && !compactPos) return;
    panelRef.current?.focus();
  }, [open, compact, compactPos]);

  // compact 菜单挂在 body 上：页面滚动 / 尺寸变化时收起或重新贴回按钮
  useEffect(() => {
    if (!open || !compact) return;
    const onResize = () => placeCompact();
    const onScroll = (e: Event) => {
      if (panelRef.current?.contains(e.target as Node)) return;
      closeMenu();
    };
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, compact]);

  /** 动作分组：选中具体器械大类时是一组平铺；「全部」时按器械大类分段排好，避免各器械混在一起显得凌乱 */
  const moveGroups = useMemo(() => {
    if (!part) return [];
    if (equip !== "全部") {
      return [{ key: equip as string, label: "", moves: rankMovesByFreq(movesByPartEquip(part, equip), freq) }];
    }
    return EQUIPMENT_GROUP_KEYS.map((g) => ({
      key: g as string,
      label: g,
      moves: rankMovesByFreq(movesByPartEquip(part, g), freq),
    })).filter((g) => g.moves.length > 0);
  }, [part, equip, freq]);

  function pickMove(name: string) {
    const d = compact ? days[0] : date;
    if (d) onPick(d, name);
    closeMenu();
  }

  const panel = (
    <div
      ref={panelRef}
      id={panelId}
      role="dialog"
      aria-label="添加动作"
      tabIndex={-1}
      data-add-exercise-panel=""
      style={
        compact
          ? {
              position: "fixed",
              left: compactPos?.left ?? 0,
              top: compactPos?.top ?? 0,
              maxHeight: compactPos?.maxHeight ?? "70vh",
            }
          : undefined
      }
      className={
        compact
          ? "z-50 flex w-72 select-none flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-2xl shadow-black/70 outline-none"
          : "absolute left-1/2 top-full z-50 mt-1 flex max-h-[70vh] w-72 -translate-x-1/2 select-none flex-col overflow-hidden rounded-xl border border-zinc-700 bg-zinc-900 p-2 shadow-2xl shadow-black/70 outline-none"
      }
    >
      {/* 第一级：日期（仅非 compact 多天时显示） */}
      {!compact && days.length > 1 && (
        <div className="mb-2 flex shrink-0 flex-wrap gap-1">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDate(d)}
              aria-pressed={date === d}
              className={`min-h-9 rounded-lg px-2.5 py-1 text-xs tabular-nums transition-colors ${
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
        <div
          onPointerDown={onScrollPointerDown}
          onPointerMove={onScrollPointerMove}
          onScroll={onScrollAreaScroll}
          className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain"
        >
          <ul>
            {PARTS.map((p) => (
              <li key={p}>
                <button
                  type="button"
                  onClick={() => {
                    if (isTap()) setPart(p);
                  }}
                  className="flex min-h-11 w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[13px] text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white"
                >
                  <span>{p}</span>
                  <span className="text-[11px] text-zinc-500">›</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          {/* 返回部位 */}
          <button
            type="button"
            onClick={() => {
              setPart(null);
              setEquip("全部");
            }}
            className="-my-1 mb-0 flex min-h-10 shrink-0 items-center gap-1 self-start rounded-lg px-1.5 text-xs text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
          >
            ‹ 返回部位
          </button>

          {/* 第三级：器械大类 */}
          <div className="mb-2 flex shrink-0 flex-wrap gap-1">
            {(["全部", ...EQUIPMENT_GROUP_KEYS] as const).map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => setEquip(e as EquipmentGroupKey | "全部")}
                aria-pressed={equip === e}
                className={`min-h-9 rounded-lg px-2.5 py-1 text-xs transition-colors ${
                  equip === e
                    ? "bg-emerald-500/15 text-emerald-400"
                    : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
                }`}
              >
                {e}
              </button>
            ))}
          </div>

          {/* 动作列表：自己滚动，滑动不选中 */}
          <div
            onPointerDown={onScrollPointerDown}
            onPointerMove={onScrollPointerMove}
            onScroll={onScrollAreaScroll}
            className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-contain"
          >
            <ul>
              {moveGroups.length === 0 ? (
                <li className="px-2 py-3 text-center text-[11px] text-zinc-500">
                  这个部位没有「{equip}」类动作
                </li>
              ) : (
                moveGroups.map((g) => (
                  <li key={g.key}>
                    {g.label && (
                      <div className="px-2 pb-0.5 pt-2 text-[11px] font-medium text-zinc-500">
                        {g.label} <span className="tabular-nums text-zinc-500">· {g.moves.length}</span>
                      </div>
                    )}
                    <ul>
                      {g.moves.map((m) => (
                        <li key={m.name}>
                          <button
                            type="button"
                            onClick={() => {
                              if (isTap()) pickMove(m.name);
                            }}
                            className="block min-h-11 w-full truncate rounded-lg px-2.5 py-2 text-left text-[13px] text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                          >
                            {m.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))
              )}
            </ul>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div ref={boxRef} className="relative">
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? closeMenu() : openMenu())}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={
          compact
            ? "-my-1 flex min-h-9 shrink-0 items-center rounded-lg px-2.5 text-xs font-medium text-emerald-400 transition-colors hover:bg-emerald-500/10"
            : "flex min-h-10 shrink-0 items-center gap-1 rounded-lg bg-emerald-500 px-3.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
        }
      >
        ＋ {compact ? "加动作" : "加动作"}
      </button>

      {open &&
        (compact
          ? compactPos && typeof document !== "undefined"
            ? createPortal(panel, document.body)
            : null
          : panel)}
    </div>
  );
}
