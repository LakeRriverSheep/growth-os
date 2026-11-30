"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDays, monthDayCn, todayYmd, weekdayCn } from "@/lib/date";
import { listAllMoves } from "@/lib/fitness";

/** 一行训练记录：和 exercise_logs 表一一对应 */
type LogRow = {
  exercise_name: string;
  checked: number;
  weight: string;
  reps: string;
  sets: string;
};

const REST_PRESETS = [60, 90, 120, 180];

function mmss(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export default function TrainingLog() {
  const [today, setToday] = useState("");
  const [date, setDate] = useState("");
  const [rows, setRows] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState({ name: "", weight: "", reps: "", sets: "" });

  const rowsRef = useRef<LogRow[]>([]);
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const nameInput = useRef<HTMLInputElement | null>(null);

  /** 休息倒计时 */
  const [restSec, setRestSec] = useState(90);
  const [left, setLeft] = useState(0);
  const [total, setTotal] = useState(0);
  const [running, setRunning] = useState(false);
  const endAt = useRef(0);

  /** 动作库（按热门度排好），只取名字给联想用 */
  const moves = useMemo(() => listAllMoves().map((m) => m.name), []);

  useEffect(() => {
    const d = todayYmd(new Date());
    setToday(d);
    setDate(d);
  }, []);

  useEffect(() => {
    rowsRef.current = rows;
  }, [rows]);

  const load = useCallback(async (d: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/exercise-logs?date=${d}`);
      const data = res.ok ? await res.json() : [];
      setRows(Array.isArray(data) ? (data as LogRow[]) : []);
    } catch {
      setRows([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (date) void load(date);
  }, [date, load]);

  const save = useCallback(
    async (name: string) => {
      const row = rowsRef.current.find((r) => r.exercise_name === name);
      if (!row || !date) return;
      await fetch("/api/exercise-logs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date,
          name,
          checked: !!row.checked,
          weight: row.weight,
          reps: row.reps,
          sets: row.sets,
        }),
      }).catch(() => {});
    },
    [date],
  );

  /** 改一格：本地立刻生效，停手 600ms 再落库（避免每敲一下打一次接口） */
  function edit(name: string, patch: Partial<LogRow>) {
    setRows((prev) => prev.map((r) => (r.exercise_name === name ? { ...r, ...patch } : r)));
    clearTimeout(timers.current[name]);
    timers.current[name] = setTimeout(() => void save(name), 600);
  }

  async function add() {
    const name = draft.name.trim();
    if (!name || !date) return;
    await fetch("/api/exercise-logs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date,
        name,
        checked: 0,
        weight: draft.weight.trim(),
        reps: draft.reps.trim(),
        sets: draft.sets.trim(),
      }),
    }).catch(() => {});
    setDraft({ name: "", weight: "", reps: "", sets: "" });
    await load(date);
    nameInput.current?.focus();
  }

  async function remove(name: string) {
    // 先掐掉这个动作还没落库的 debounce，否则删掉后它又被写回去
    clearTimeout(timers.current[name]);
    delete timers.current[name];
    setRows((prev) => prev.filter((r) => r.exercise_name !== name));
    await fetch(`/api/exercise-logs?date=${date}&name=${encodeURIComponent(name)}`, {
      method: "DELETE",
    }).catch(() => {});
  }

  /** 休息结束的提示音：两声 880Hz + 手机震动 */
  const beep = useCallback(() => {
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
          gain.gain.exponentialRampToValueAtTime(0.28, t0 + off + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.28);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0 + off);
          osc.stop(t0 + off + 0.3);
        });
        setTimeout(() => void ctx.close(), 1400);
      }
    } catch {
      // 没有音频权限就静默，别打断训练
    }
    navigator.vibrate?.([220, 120, 220]);
  }, []);

  const startRest = useCallback(
    (sec?: number) => {
      const s = sec ?? restSec;
      endAt.current = Date.now() + s * 1000;
      setTotal(s);
      setLeft(s);
      setRunning(true);
    },
    [restSec],
  );

  function stopRest() {
    setRunning(false);
    setLeft(0);
    setTotal(0);
  }

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const remain = Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000));
      setLeft(remain);
      if (remain <= 0) {
        setRunning(false);
        beep();
      }
    }, 250);
    return () => clearInterval(id);
  }, [running, beep]);

  // 卸载时清掉未落库的 debounce
  useEffect(() => {
    const t = timers.current;
    return () => {
      for (const id of Object.values(t)) clearTimeout(id);
    };
  }, []);

  if (!date) return <div className="min-h-[100dvh] bg-zinc-950" />;

  const isToday = date === today;
  const doneCount = rows.filter((r) => r.checked).length;

  return (
    <div className="min-h-[100dvh] bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-30 border-b border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-2xl items-center gap-3 px-4">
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

      <main className="mx-auto w-full max-w-2xl px-4 pb-44 pt-4">
        <div className="mb-3 flex items-baseline gap-2">
          <span className="text-2xl font-bold tabular-nums">{monthDayCn(date)}</span>
          <span className="text-sm text-zinc-500">
            {weekdayCn(date)}
            {isToday ? " · 今天" : ""}
          </span>
          {rows.length > 0 && (
            <span className="ml-auto text-xs tabular-nums text-zinc-500">
              {doneCount}/{rows.length} 完成
            </span>
          )}
        </div>

        {loading ? (
          <p className="py-10 text-center text-sm text-zinc-600">加载中…</p>
        ) : rows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 py-10 text-center text-sm text-zinc-600">
            今天还没记录，下面加一个动作
          </div>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => (
              <li
                key={r.exercise_name}
                className={`rounded-xl border px-3 py-2.5 transition-colors ${
                  r.checked
                    ? "border-zinc-800/60 bg-zinc-900/30"
                    : "border-zinc-800 bg-zinc-900/60"
                }`}
              >
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => edit(r.exercise_name, { checked: r.checked ? 0 : 1 })}
                    aria-label={r.checked ? "取消完成" : "标记完成"}
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[11px] transition-colors ${
                      r.checked
                        ? "border-emerald-500 bg-emerald-500 text-zinc-950"
                        : "border-zinc-600 text-transparent hover:border-emerald-500"
                    }`}
                  >
                    ✓
                  </button>
                  <span
                    className={`min-w-0 flex-1 truncate text-sm font-medium ${
                      r.checked ? "text-zinc-500 line-through" : "text-zinc-100"
                    }`}
                  >
                    {r.exercise_name}
                  </span>
                  <button
                    type="button"
                    onClick={() => void remove(r.exercise_name)}
                    aria-label="删除这个动作"
                    className="shrink-0 rounded px-1.5 text-zinc-600 transition-colors hover:text-red-400"
                  >
                    ×
                  </button>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1 pl-7 text-sm text-zinc-400">
                  <NumInput
                    value={r.weight}
                    onChange={(v) => edit(r.exercise_name, { weight: v })}
                  />
                  <span className="text-[11px] text-zinc-500">kg</span>
                  <span className="mx-0.5 text-zinc-600">×</span>
                  <NumInput value={r.reps} onChange={(v) => edit(r.exercise_name, { reps: v })} />
                  <span className="text-[11px] text-zinc-500">次</span>
                  <span className="mx-0.5 text-zinc-600">×</span>
                  <NumInput value={r.sets} onChange={(v) => edit(r.exercise_name, { sets: v })} />
                  <span className="text-[11px] text-zinc-500">组</span>

                  <button
                    type="button"
                    onClick={() => startRest()}
                    className="ml-auto shrink-0 rounded-lg border border-zinc-700 px-2 py-1 text-[11px] text-zinc-400 transition-colors hover:border-emerald-600 hover:text-emerald-400"
                  >
                    ⏱ 休息 {restSec}s
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* 添加动作 */}
        <section className="mt-4 rounded-2xl border border-zinc-800 p-3">
          <input
            ref={nameInput}
            list="move-names"
            value={draft.name}
            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
            onKeyDown={(e) => {
              if (e.key === "Enter") void add();
            }}
            placeholder="动作名（输入一个字就能选）"
            className="w-full rounded-lg bg-zinc-900 px-3 py-2 text-sm text-zinc-100 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-emerald-500"
          />
          <datalist id="move-names">
            {moves.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>

          <div className="mt-2 flex items-center gap-2">
            <AddInput
              label="kg"
              value={draft.weight}
              onChange={(v) => setDraft((d) => ({ ...d, weight: v }))}
            />
            <AddInput
              label="次"
              value={draft.reps}
              onChange={(v) => setDraft((d) => ({ ...d, reps: v }))}
            />
            <AddInput
              label="组"
              value={draft.sets}
              onChange={(v) => setDraft((d) => ({ ...d, sets: v }))}
            />
            <button
              type="button"
              onClick={() => void add()}
              className="ml-auto rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:opacity-40"
              disabled={!draft.name.trim()}
            >
              添加
            </button>
          </div>
        </section>
      </main>

      {/* 底部固定的组间休息计时器 */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto max-w-2xl px-4 py-3">
          {running || left > 0 ? (
            <div className="flex items-center gap-3">
              <span
                className={`text-2xl font-bold tabular-nums ${
                  left <= 3 && left > 0 ? "text-amber-400" : "text-emerald-400"
                }`}
              >
                {mmss(left)}
              </span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-[width] duration-200 ease-linear"
                  style={{ width: `${total ? (left / total) * 100 : 0}%` }}
                />
              </div>
              <button
                type="button"
                onClick={() => startRest(restSec)}
                className="shrink-0 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:text-zinc-100"
              >
                重来
              </button>
              <button
                type="button"
                onClick={stopRest}
                className="shrink-0 rounded-lg border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-400 transition-colors hover:text-zinc-100"
              >
                停止
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-zinc-600">休息</span>
              {REST_PRESETS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setRestSec(s)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs tabular-nums transition-colors ${
                    restSec === s
                      ? "bg-zinc-800 text-emerald-400"
                      : "text-zinc-500 hover:text-zinc-200"
                  }`}
                >
                  {s}s
                </button>
              ))}
              <button
                type="button"
                onClick={() => startRest()}
                className="ml-auto rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400"
              >
                开始休息
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** 行内数字框：看起来像文本，点一下就能改 */
function NumInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
      inputMode="decimal"
      placeholder="—"
      className="w-12 rounded-md bg-zinc-800/60 px-1 py-0.5 text-center text-sm tabular-nums text-zinc-100 outline-none placeholder:text-zinc-600 focus:ring-1 focus:ring-emerald-500"
    />
  );
}

/** 添加区的小输入框（带单位后缀） */
function AddInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex items-center gap-1 rounded-lg bg-zinc-900 px-2 py-1.5">
      <input
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))}
        inputMode="decimal"
        placeholder="—"
        className="w-10 bg-transparent text-center text-sm tabular-nums text-zinc-100 outline-none placeholder:text-zinc-600"
      />
      <span className="text-[11px] text-zinc-500">{label}</span>
    </label>
  );
}
