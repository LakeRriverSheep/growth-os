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

  /** 加了动作、还没加第一组的（存 localStorage，刷新不丢） */
  const [pending, setPending] = useState<string[]>([]);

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

  const moveNames = useMemo(() => listAllMoves().map((m) => m.name), []);

  // ---------- 日期 / 偏好 ----------
  useEffect(() => {
    const d = todayYmd(new Date());
    setToday(d);
    setDate(d);
    try {
      setAutoRest(localStorage.getItem("i:fit:autorest") === "1");
      const s = Number(localStorage.getItem("i:fit:restsec"));
      if (REST_PRESETS.includes(s)) setRestSec(s);
    } catch {
      // 忽略
    }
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
        // 隐私模式
      }
    },
    [pendingKey],
  );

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

  const groups = useMemo(() => {
    const map = new Map<string, SetRow[]>();
    for (const r of rows) {
      const arr = map.get(r.exercise_name);
      if (arr) arr.push(r);
      else map.set(r.exercise_name, [r]);
    }
    for (const name of pending) if (!map.has(name)) map.set(name, []);
    return [...map.entries()];
  }, [rows, pending]);

  const totalSets = rows.length;
  const totalLoad = rows.reduce((s, r) => s + num(r.weight) * num(r.reps), 0);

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
  function addExercise(name: string) {
    const n = name.trim();
    if (!n) return;
    if (!groups.some(([x]) => x === n)) savePending([...pending, n]);
  }

  function rowsOf(name: string): SetRow[] {
    return rows.filter((r) => r.exercise_name === name);
  }

  /** ＋加一组：照上一组的重量次数复制一行，立刻落库；不起计时器 */
  async function addSet(name: string) {
    const list = rowsOf(name);
    const last = list[list.length - 1];
    if (last && !last.reps.trim() && !last.weight.trim()) {
      setHint({ rowId: last.id, text: "先把上一组的次数填上" });
      return;
    }
    const weight = last?.weight ?? "";
    const reps = last?.reps ?? "";
    try {
      const res = await fetch("/api/exercise-sets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ date, name, weight, reps }),
      });
      const data = res.ok ? await res.json() : null;
      const id = Number(data?.id ?? 0);
      setRows((prev) => [
        ...prev,
        { id: id || -Date.now(), exercise_name: name, weight, reps, rest_sec: 0, done_at: "" },
      ]);
      if (pending.includes(name)) savePending(pending.filter((x) => x !== name));
      setHint(null);
    } catch {
      setHint({ rowId: last?.id ?? 0, text: "保存失败，检查一下网络" });
    }
  }

  /** 做完这一组：记时间；开了自动休息才起倒计时 */
  function finishSet(row: SetRow) {
    if (!row.reps.trim() || num(row.reps) <= 0) {
      setHint({ rowId: row.id, text: "次数要填大于 0 的数" });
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

  async function removeExercise(name: string) {
    savePending(pending.filter((x) => x !== name));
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
        <div className="grid gap-3 lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-6">
          <aside className="space-y-3 lg:sticky lg:top-[76px]">
            {/* 日期 + 汇总 */}
            <section className="rounded-xl border border-zinc-800 px-3 py-2 lg:px-4 lg:py-3">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className="text-lg font-bold tabular-nums lg:text-xl">{monthDayCn(date)}</span>
                <span className="text-xs text-zinc-500">
                  {weekdayCn(date)}
                  {isToday ? " · 今天" : ""}
                </span>
                <button
                  type="button"
                  onClick={toggleAutoRest}
                  className={`ml-auto rounded-md px-1.5 py-0.5 text-[11px] transition-colors lg:hidden ${
                    autoRest ? "bg-emerald-500/15 text-emerald-400" : "text-zinc-600"
                  }`}
                >
                  {autoRest ? "自动休息 开" : "自动休息 关"}
                </button>
              </div>
              <p className="mt-1 text-[11px] tabular-nums text-zinc-500">
                {groups.length} 动作 · {totalSets} 组
                {totalLoad > 0 ? ` · ${Math.round(totalLoad)} kg` : ""}
              </p>
            </section>

            {/* 休息设置：只在桌面显示 */}
            <section className="hidden rounded-xl border border-zinc-800 px-4 py-3 lg:block">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-zinc-500">做完自动休息</span>
                <button
                  type="button"
                  onClick={toggleAutoRest}
                  aria-pressed={autoRest}
                  aria-label="做完自动休息"
                  className={`relative h-5 w-9 rounded-full transition-colors ${
                    autoRest ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-zinc-950 transition-transform ${
                      autoRest ? "translate-x-[18px]" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </div>
              <div className="mt-2.5 flex gap-1.5">
                {REST_PRESETS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => chooseRest(s)}
                    className={`flex-1 rounded-md py-1 text-[11px] tabular-nums transition-colors ${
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

            {/* 添加动作 */}
            <section className="rounded-xl border border-zinc-800 px-3 py-2 lg:px-4 lg:py-3">
              <p className="hidden text-[11px] text-zinc-500 lg:block">添加动作</p>
              <div className="lg:mt-2">
                <MovePicker names={moveNames} onPick={addExercise} />
              </div>
            </section>
          </aside>

          <main className="space-y-3">
            {loading ? (
              <p className="py-10 text-center text-sm text-zinc-600">加载中…</p>
            ) : groups.length === 0 ? (
              <div className="rounded-xl border border-dashed border-zinc-800 py-12 text-center text-sm text-zinc-600">
                今天还没记录，左边加一个动作
              </div>
            ) : (
              groups.map(([name, list]) => {
                const vol = list.reduce((s, r) => s + num(r.weight) * num(r.reps), 0);
                return (
                  <section key={name} className="overflow-hidden rounded-xl border border-zinc-800">
                    <div className="flex items-center gap-2 px-3 py-2.5">
                      <h2 className="min-w-0 truncate text-[15px] font-semibold">{name}</h2>
                      <span className="shrink-0 text-[11px] tabular-nums text-zinc-500">
                        {list.length > 0 ? `${list.length} 组` : "未开始"}
                        {vol > 0 ? ` · ${Math.round(vol)} kg` : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => void removeExercise(name)}
                        aria-label={`删除 ${name}`}
                        className="ml-auto shrink-0 rounded px-1 text-zinc-600 transition-colors hover:text-red-400"
                      >
                        ×
                      </button>
                    </div>

                    {/* 列头 */}
                    <div className="grid grid-cols-[22px_minmax(0,1fr)_minmax(0,1fr)_48px_auto] items-center gap-2 border-y border-zinc-800/70 px-3 py-1 text-[10px] text-zinc-600 sm:grid-cols-[28px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_72px_auto]">
                      <span>组</span>
                      <span>重量 kg</span>
                      <span>次数</span>
                      <span className="hidden sm:block">容量</span>
                      <span>时间</span>
                      <span />
                    </div>

                    {list.map((r, i) => (
                      <div key={r.id} className="border-b border-zinc-800/50">
                        <div className="grid grid-cols-[22px_minmax(0,1fr)_minmax(0,1fr)_48px_auto] items-center gap-2 px-3 py-1.5 hover:bg-zinc-900/40 sm:grid-cols-[28px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_72px_auto]">
                          <span className="text-[11px] tabular-nums text-zinc-600">{i + 1}</span>
                          <NumInput value={r.weight} onChange={(v) => editSet(r, { weight: v })} />
                          <NumInput value={r.reps} onChange={(v) => editSet(r, { reps: v })} />
                          <span className="hidden text-[11px] tabular-nums text-zinc-600 sm:block">
                            {num(r.weight) && num(r.reps)
                              ? `${Math.round(num(r.weight) * num(r.reps))}`
                              : "—"}
                          </span>
                          <span className="text-[11px] tabular-nums text-zinc-600">
                            {r.done_at || "—"}
                          </span>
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
                    ))}

                    <button
                      type="button"
                      onClick={() => void addSet(name)}
                      className="flex w-full items-center justify-center gap-1 py-2 text-xs text-zinc-500 transition-colors hover:bg-zinc-900/60 hover:text-emerald-400"
                    >
                      <span className="text-sm leading-none">＋</span> 加一组
                    </button>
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

/** 动作选择：自绘下拉。原生 datalist 的弹层是系统画的，会盖住半屏内容 */
function MovePicker({ names, onPick }: { names: string[]; onPick: (name: string) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  const list = useMemo(() => {
    const s = q.trim();
    const src = s ? names.filter((n) => n.includes(s)) : names;
    return src.slice(0, 80);
  }, [q, names]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: Event) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  function choose(name: string) {
    const n = name.trim();
    if (!n) return;
    onPick(n);
    setQ("");
    setOpen(false);
  }

  return (
    <div ref={boxRef} className="relative">
      <div className="flex gap-2">
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") choose(list[0] ?? q);
            if (e.key === "Escape") setOpen(false);
          }}
          placeholder="输入一个字选动作"
          className="min-w-0 flex-1 rounded-lg bg-zinc-900 px-2.5 py-1.5 text-sm outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-emerald-500"
        />
        <button
          type="button"
          onClick={() => choose(list[0] ?? q)}
          disabled={!q.trim()}
          className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-40"
        >
          添加
        </button>
      </div>

      {open && list.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-50 mt-1 max-h-64 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-900 py-1 shadow-2xl shadow-black/70">
          {list.map((n) => (
            <li key={n}>
              <button
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  choose(n);
                }}
                className="block w-full truncate px-2.5 py-1.5 text-left text-[13px] text-zinc-300 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
              >
                {n}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
