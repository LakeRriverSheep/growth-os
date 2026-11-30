"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, monthDayCn, todayYmd, weekdayCn } from "@/lib/date";
import { listAllMoves } from "@/lib/fitness";

/** 一组 = 一条记录。同一个动作一天可以有多组，重量次数各不同。 */
type SetRow = {
  id: number;
  exercise_name: string;
  weight: string;
  reps: string;
  rest_sec: number;
  done_at: string;
};

type Draft = { w: string; r: string };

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
  const [date, setDate] = useState("");
  const [rows, setRows] = useState<SetRow[]>([]);
  const [loading, setLoading] = useState(true);

  /** 已添加、还没做第一组的动作（存 localStorage，刷新后还在） */
  const [pending, setPending] = useState<string[]>([]);

  /** 每个动作「下一组」的输入值；没填就沿用上一组 */
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  const [newName, setNewName] = useState("");
  const [restSec, setRestSec] = useState(90);

  /** 正在走的休息：绑在哪个动作上 */
  const [rest, setRest] = useState<{ name: string; endAt: number; total: number } | null>(null);
  const [leftSec, setLeftSec] = useState(0);

  /** 上一组完成的时间戳，用来算实际组间休息 */
  const doneAtRef = useRef<Record<string, number>>({});
  const timers = useRef<Record<number, ReturnType<typeof setTimeout>>>({});

  const moves = useMemo(() => listAllMoves().map((m) => m.name), []);

  // ---------- 日期 ----------
  useEffect(() => {
    const d = todayYmd(new Date());
    setToday(d);
    setDate(d);
  }, []);

  const pendingKey = date ? `i:fit:pending:${date}` : "";

  useEffect(() => {
    if (!pendingKey) return;
    try {
      const raw = localStorage.getItem(pendingKey);
      const arr = raw ? (JSON.parse(raw) as unknown) : [];
      setPending(Array.isArray(arr) ? (arr as string[]).filter((x) => typeof x === "string") : []);
    } catch {
      setPending([]);
    }
    setDrafts({});
    setRest(null);
    doneAtRef.current = {};
  }, [pendingKey]);

  const savePending = useCallback(
    (list: string[]) => {
      setPending(list);
      if (!pendingKey) return;
      try {
        localStorage.setItem(pendingKey, JSON.stringify(list));
      } catch {
        // 隐私模式下写不了，无所谓
      }
    },
    [pendingKey],
  );

  // ---------- 读数据 ----------
  const load = useCallback(async (d: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exercise-sets?date=${d}`);
      const data = res.ok ? await res.json() : [];
      setRows(Array.isArray(data) ? (data as SetRow[]) : []);
    } catch {
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (date) void load(date);
  }, [date, load]);

  /** 刷新后没有实时时间戳，用最后一组的 done_at 兜底 */
  useEffect(() => {
    for (const r of rows) {
      if (doneAtRef.current[r.exercise_name]) continue;
      const [h, m] = r.done_at.split(":").map(Number);
      if (!Number.isFinite(h) || !Number.isFinite(m)) continue;
      const d = new Date();
      d.setHours(h, m, 0, 0);
      doneAtRef.current[r.exercise_name] = d.getTime();
    }
  }, [rows]);

  // ---------- 分组 ----------
  const groups = useMemo(() => {
    const map = new Map<string, SetRow[]>();
    for (const r of rows) {
      const arr = map.get(r.exercise_name);
      if (arr) arr.push(r);
      else map.set(r.exercise_name, [r]);
    }
    // 只加了动作、还没做第一组的也排进来
    for (const name of pending) if (!map.has(name)) map.set(name, []);
    return [...map.entries()];
  }, [rows, pending]);

  const totalSets = rows.length;
  const totalLoad = rows.reduce((sum, r) => sum + num(r.weight) * num(r.reps), 0);

  const lastOf = useCallback(
    (name: string): SetRow | undefined => {
      for (let i = rows.length - 1; i >= 0; i--) if (rows[i].exercise_name === name) return rows[i];
      return undefined;
    },
    [rows],
  );

  const draftOf = useCallback(
    (name: string): Draft =>
      drafts[name] ?? { w: lastOf(name)?.weight ?? "", r: lastOf(name)?.reps ?? "" },
    [drafts, lastOf],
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

  // 卸载时清掉未落库的编辑
  useEffect(() => {
    const t = timers.current;
    return () => {
      for (const id of Object.values(t)) clearTimeout(id);
    };
  }, []);

  // ---------- 动作 ----------
  function addExercise() {
    const name = newName.trim();
    if (!name) return;
    if (!groups.some(([n]) => n === name)) savePending([...pending, name]);
    setNewName("");
    setDrafts((prev) => ({ ...prev, [name]: { w: "", r: "" } }));
  }

  /** 完成一组：写库 → 紧跟着这一组下面是休息倒计时 */
  async function completeSet(name: string) {
    const d = draftOf(name);
    const w = d.w.trim();
    const r = d.r.trim();
    const last = lastOf(name);
    const gap = last ? Math.round((Date.now() - (doneAtRef.current[name] ?? Date.now())) / 1000) : 0;
    const restTaken = gap > 0 && gap < 3600 ? gap : 0;
    const now = hhmm();

    try {
      const res = await fetch("/api/exercise-sets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, name, weight: w, reps: r, rest: restTaken, doneAt: now }),
      });
      const data = res.ok ? await res.json() : null;
      const id = Number(data?.id ?? 0);
      setRows((prev) => [
        ...prev,
        {
          id: id || -Date.now(),
          exercise_name: name,
          weight: w,
          reps: r,
          rest_sec: restTaken,
          done_at: now,
        },
      ]);
    } catch {
      return;
    }

    doneAtRef.current[name] = Date.now();
    if (pending.includes(name)) savePending(pending.filter((n) => n !== name));
    // 下一组沿用这一组的重量次数：直接连点「完成」就能连续记
    setDrafts((prev) => ({ ...prev, [name]: { w, r } }));
    setRest({ name, endAt: Date.now() + restSec * 1000, total: restSec });
  }

  function editSet(row: SetRow, patch: Partial<Pick<SetRow, "weight" | "reps">>) {
    setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, ...patch } : r)));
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
    await fetch(`/api/exercise-sets?id=${id}`, { method: "DELETE" }).catch(() => {});
  }

  async function removeExercise(name: string) {
    savePending(pending.filter((n) => n !== name));
    setRows((prev) => prev.filter((r) => r.exercise_name !== name));
    if (rest?.name === name) setRest(null);
    await fetch(`/api/exercise-sets?date=${date}&name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  if (!date) return <div className="min-h-[100dvh] bg-zinc-950" />;

  const isToday = date === today;

  return (
    <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-3 px-4 lg:px-6">
          <Link
            href="/"
            aria-label="返回"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M19 12H5" />
              <path d="M12 19l-7-7 7-7" />
            </svg>
          </Link>
          <span className="text-base font-semibold">训练记录</span>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setDate(addDays(date, -1))}
              className="rounded-lg px-2 py-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="前一天"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => setDate(today)}
              className={`rounded-lg px-2.5 py-1 text-xs transition-colors ${
                isToday ? "text-zinc-300" : "text-emerald-400 hover:bg-zinc-800"
              }`}
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => setDate(addDays(date, 1))}
              className="rounded-lg px-2 py-1 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              aria-label="后一天"
            >
              ›
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto w-full max-w-[1400px] px-4 py-4 lg:px-6 lg:py-6">
        <div className="grid gap-3 lg:grid-cols-[288px_minmax(0,1fr)] lg:items-start lg:gap-6">
          {/* 左栏：日期 / 汇总 / 休息预设 / 加动作（手机上压成两行） */}
          <aside className="space-y-3 lg:sticky lg:top-[76px]">
            <section className="rounded-2xl border border-zinc-800 px-3 py-2 lg:px-4 lg:py-3">
              <div className="flex items-baseline gap-2">
                <span className="text-lg font-bold tabular-nums lg:text-2xl">
                  {monthDayCn(date)}
                </span>
                <span className="text-xs text-zinc-500 lg:text-sm">
                  {weekdayCn(date)}
                  {isToday ? " · 今天" : ""}
                </span>
                <span className="ml-auto flex shrink-0 gap-2.5 text-[11px] tabular-nums text-zinc-500 lg:hidden">
                  <span>{groups.length} 动作</span>
                  <span>{totalSets} 组</span>
                  <span>{totalLoad > 0 ? `${Math.round(totalLoad)} kg` : "—"}</span>
                </span>
              </div>
              <dl className="mt-3 hidden grid-cols-3 gap-2 text-center lg:grid">
                <div className="rounded-xl bg-zinc-900/60 py-2">
                  <dt className="text-[10px] text-zinc-500">动作</dt>
                  <dd className="text-lg font-semibold tabular-nums">{groups.length}</dd>
                </div>
                <div className="rounded-xl bg-zinc-900/60 py-2">
                  <dt className="text-[10px] text-zinc-500">总组数</dt>
                  <dd className="text-lg font-semibold tabular-nums">{totalSets}</dd>
                </div>
                <div className="rounded-xl bg-zinc-900/60 py-2">
                  <dt className="text-[10px] text-zinc-500">总容量</dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {totalLoad > 0 ? Math.round(totalLoad) : "—"}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="hidden rounded-2xl border border-zinc-800 px-4 py-3 lg:block">
              <p className="text-[11px] text-zinc-500">组间休息</p>
              <div className="mt-2 flex gap-1.5">
                {REST_PRESETS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setRestSec(s)}
                    className={`flex-1 rounded-lg py-1.5 text-xs tabular-nums transition-colors ${
                      restSec === s
                        ? "bg-zinc-800 text-emerald-400"
                        : "text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200"
                    }`}
                  >
                    {s}s
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-zinc-800 px-3 py-2 lg:px-4 lg:py-3">
              <p className="hidden text-[11px] text-zinc-500 lg:block">添加动作</p>
              <div className="flex gap-2 lg:mt-2 lg:block lg:space-y-2">
                <input
                  list="move-names"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") addExercise();
                  }}
                  placeholder="添加动作，输入一个字就能选"
                  className="min-w-0 flex-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-sm outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-emerald-500 lg:w-full lg:py-2"
                />
                <button
                  type="button"
                  onClick={addExercise}
                  disabled={!newName.trim()}
                  className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-40 lg:w-full lg:py-2 lg:text-sm"
                >
                  添加
                </button>
              </div>
              <datalist id="move-names">
                {moves.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </section>
          </aside>

          {/* 右栏：今天的动作卡片 */}
          <main className="space-y-3">
            {loading ? (
              <p className="py-10 text-center text-sm text-zinc-600">加载中…</p>
            ) : groups.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-zinc-800 py-12 text-center text-sm text-zinc-600">
                今天还没记录，左边加一个动作
              </div>
            ) : (
              groups.map(([name, list]) => {
                const d = draftOf(name);
                const vol = list.reduce((s, r) => s + num(r.weight) * num(r.reps), 0);
                const resting = rest?.name === name;
                return (
                  <section key={name} className="overflow-hidden rounded-2xl border border-zinc-800">
                    <div className="flex items-center gap-2 border-b border-zinc-800/70 px-3 py-2.5">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                      <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</h2>
                      <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
                        {list.length > 0 ? `${list.length} 组` : "未开始"}
                        {vol > 0 ? ` · ${Math.round(vol)} kg` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => void removeExercise(name)}
                        aria-label={`删除 ${name}`}
                        className="shrink-0 rounded px-1.5 text-zinc-600 transition-colors hover:text-red-400"
                      >
                        ×
                      </button>
                    </div>

                    <ol>
                      {list.map((r, i) => (
                        <li key={r.id}>
                          {i > 0 && r.rest_sec > 0 && (
                            <div className="py-0.5 text-center text-[10px] tabular-nums text-zinc-700">
                              休息 {mmss(r.rest_sec)}
                            </div>
                          )}
                          <div className="flex items-center gap-2 px-3 py-1.5">
                            <span className="w-5 shrink-0 text-[11px] tabular-nums text-zinc-600">
                              {i + 1}
                            </span>
                            <NumInput value={r.weight} onChange={(v) => editSet(r, { weight: v })} />
                            <span className="text-[11px] text-zinc-500">kg ×</span>
                            <NumInput value={r.reps} onChange={(v) => editSet(r, { reps: v })} />
                            <span className="text-[11px] text-zinc-500">次</span>
                            <span className="ml-auto shrink-0 text-[11px] tabular-nums text-zinc-600">
                              {r.done_at}
                            </span>
                            <button
                              type="button"
                              onClick={() => void removeSet(r.id)}
                              aria-label="删掉这一组"
                              className="shrink-0 rounded px-1 text-zinc-700 transition-colors hover:text-red-400"
                            >
                              ×
                            </button>
                          </div>
                        </li>
                      ))}

                      {/* 休息条：紧跟在刚做完的那一组后面 */}
                      {resting && rest && (
                        <li className="border-y border-emerald-900/50 bg-emerald-500/[0.07] px-3 py-2.5">
                          <div className="flex items-center gap-3">
                            <span
                              className={`text-2xl font-bold tabular-nums ${
                                leftSec <= 3 ? "text-amber-400" : "text-emerald-400"
                              }`}
                            >
                              {mmss(leftSec)}
                            </span>
                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                              <div
                                className="h-full rounded-full bg-emerald-500 transition-[width] duration-200 ease-linear"
                                style={{ width: `${rest.total ? (leftSec / rest.total) * 100 : 0}%` }}
                              />
                            </div>
                            <button
                              type="button"
                              onClick={() => setRest(null)}
                              className="shrink-0 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-400 transition-colors hover:text-zinc-100"
                            >
                              跳过
                            </button>
                          </div>
                          <div className="mt-1.5 flex items-center gap-2 text-[11px] text-zinc-500">
                            <span>休息中 · 结束响铃</span>
                            <span className="ml-auto flex gap-1">
                              {REST_PRESETS.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  onClick={() =>
                                    setRest({ name, endAt: Date.now() + s * 1000, total: s })
                                  }
                                  className="rounded px-1 tabular-nums text-zinc-600 transition-colors hover:text-zinc-300"
                                >
                                  {s}s
                                </button>
                              ))}
                            </span>
                          </div>
                        </li>
                      )}

                      {/* 下一组的输入行 */}
                      <li className="flex items-center gap-2 border-t border-zinc-800/70 bg-zinc-900/40 px-3 py-2">
                        <span className="w-5 shrink-0 text-[11px] tabular-nums text-emerald-500">
                          {list.length + 1}
                        </span>
                        <NumInput
                          value={d.w}
                          onChange={(v) => setDrafts((prev) => ({ ...prev, [name]: { ...d, w: v } }))}
                        />
                        <span className="text-[11px] text-zinc-500">kg ×</span>
                        <NumInput
                          value={d.r}
                          onChange={(v) => setDrafts((prev) => ({ ...prev, [name]: { ...d, r: v } }))}
                        />
                        <span className="text-[11px] text-zinc-500">次</span>
                        <button
                          type="button"
                          onClick={() => void completeSet(name)}
                          className="ml-auto shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
                        >
                          完成这组
                        </button>
                      </li>
                    </ol>
                  </section>
                );
              })
            )}
          </main>
        </div>
      </div>
    </div>
  );
}

/** 行内数字框：看起来像文本，点一下就能改 */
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
      className="w-12 shrink-0 rounded-md bg-zinc-800/60 px-1 py-0.5 text-center text-sm tabular-nums text-zinc-100 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-emerald-500"
    />
  );
}
