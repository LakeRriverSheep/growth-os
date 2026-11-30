"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { addDays, mondayOf, weekDates, weekdayCn, monthDayCn } from "@/lib/date";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, type DailyEntry } from "@/lib/entries";

function firstLine(content: string): string {
  const line = content.split("\n").find((l) => l.trim()) ?? "";
  return line.trim();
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
    <main className="w-full px-4 pb-16 pt-4 sm:px-6">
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
        /* 横向 7 天 */
        <div className="flex gap-3 overflow-x-auto pb-4">
          {days.map((date) => {
            const isToday = date === today;
            return (
              <Link
                key={date}
                href={`/write/${date}`}
                className={`w-48 shrink-0 rounded-2xl border p-3 transition-colors ${
                  isToday
                    ? "border-amber-500/50 bg-zinc-900/60"
                    : "border-zinc-800 bg-zinc-900/30 hover:border-zinc-600"
                }`}
              >
                <div className="mb-2 flex items-baseline justify-between">
                  <p className="text-sm font-semibold">{weekdayCn(date)}</p>
                  <p className="text-xs text-zinc-500">{monthDayCn(date)}</p>
                </div>
                <div className="space-y-2">
                  {ENTRY_TYPES.map((type) => {
                    const entry = entryFor(date, type);
                    const line = entry ? firstLine(entry.content) : "";
                    return (
                      <div key={type} className="rounded-lg bg-zinc-950/40 p-2">
                        <p className="text-[11px] text-zinc-500">
                          {ENTRY_EMOJI[type]} {ENTRY_LABELS[type]}
                        </p>
                        {line ? (
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-zinc-300">
                            {line}
                          </p>
                        ) : (
                          <p className="mt-0.5 text-[11px] text-zinc-600">未记录</p>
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
