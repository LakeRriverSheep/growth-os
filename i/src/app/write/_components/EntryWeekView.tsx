"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { addDays, mondayOf, weekDates, weekdayCn, monthDayCn } from "@/lib/date";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, type DailyEntry } from "@/lib/entries";

/** 反思内容是 `【标签】\n内容` 格式，展示时剥掉标签行，只留回答 */
function previewOf(content: string): string {
  const text = content
    .split("\n")
    .filter((l) => !/^【[^】]*】$/.test(l.trim())) // 去掉纯标签行
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .join("\n");
  return text;
}

export default function EntryWeekView({
  today,
  initialMonday,
}: {
  today: string;
  initialMonday: string;
}) {
  const [monday, setMonday] = useState(initialMonday);
  const [entries, setEntries] = useState<DailyEntry[]>([]);
  const [loading, setLoading] = useState(true);

  const days = weekDates(monday);

  const fetchWeek = useCallback(async (m: string) => {
    setLoading(true);
    const from = m;
    const to = addDays(m, 6);
    try {
      const r = await fetch(`/api/entries?from=${from}&to=${to}`);
      if (r.ok) {
        const data = await r.json();
        setEntries(data.entries ?? []);
      } else {
        setEntries([]);
      }
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWeek(monday);
  }, [monday, fetchWeek]);

  const shift = useCallback((n: number) => {
    setMonday((m) => addDays(m, n * 7));
  }, []);

  const entryFor = useCallback(
    (date: string, type: string): DailyEntry | undefined =>
      entries.find((e) => e.date === date && e.type === type),
    [entries],
  );

  const isThisWeek = monday === mondayOf(today);

  return (
    <main className="flex min-h-[calc(100dvh-57px)] w-full flex-col px-4 pb-6 pt-4 sm:px-6">
      {/* 周切换 */}
      <div className="mb-4 flex items-center justify-between">
        <button
          onClick={() => shift(-1)}
          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600"
        >
          ← 上周
        </button>
        <div className="text-center">
          <p className="text-sm font-semibold">
            {monthDayCn(monday)} - {monthDayCn(addDays(monday, 6))}
          </p>
          {isThisWeek ? (
            <span className="text-[11px] text-amber-400">本周</span>
          ) : (
            <button
              onClick={() => setMonday(mondayOf(today))}
              className="text-[11px] text-zinc-500 hover:text-zinc-300"
            >
              回本周
            </button>
          )}
        </div>
        <button
          onClick={() => shift(1)}
          className="rounded-lg border border-zinc-800 px-3 py-1.5 text-sm text-zinc-300 transition-colors hover:border-zinc-600"
        >
          下周 →
        </button>
      </div>

      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
      ) : (
        /* 横向 7 天：grid 等宽占满，每张卡片撑满剩余高度 */
        <div className="grid min-h-0 flex-1 grid-cols-7 gap-2 sm:gap-3">
          {days.map((date) => {
            const isToday = date === today;
            return (
              <Link
                key={date}
                href={`/write/${date}`}
                className={`flex min-h-0 flex-col rounded-2xl border p-3 transition-colors ${
                  isToday
                    ? "border-amber-500/50 bg-zinc-900/60"
                    : "border-zinc-800 bg-zinc-900/30 hover:border-zinc-600"
                }`}
              >
                <div className="mb-2 flex items-baseline justify-between">
                  <p className="text-sm font-semibold">{weekdayCn(date)}</p>
                  <p className="text-xs text-zinc-500">{monthDayCn(date)}</p>
                </div>
                <div className="flex min-h-0 flex-1 flex-col gap-2">
                  {ENTRY_TYPES.map((type) => {
                    const entry = entryFor(date, type);
                    const text = entry ? previewOf(entry.content) : "";
                    return (
                      <div
                        key={type}
                        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-zinc-950/40 p-2"
                      >
                        <p className="shrink-0 text-[11px] text-zinc-500">
                          {ENTRY_EMOJI[type]} {ENTRY_LABELS[type]}
                        </p>
                        {text ? (
                          <p className="mt-1 min-h-0 flex-1 overflow-hidden text-[12px] leading-5 text-zinc-300">
                            {text}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-zinc-600">未记录</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
