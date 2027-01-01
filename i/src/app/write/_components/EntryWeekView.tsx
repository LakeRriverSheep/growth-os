"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { addDays, mondayOf, weekDates, weekdayCn, monthDayCn } from "@/lib/date";
import PageHeader from "@/app/_components/PageHeader";
import WeekNav from "@/app/_components/WeekNav";
import { useSnapToToday } from "@/app/_components/useSnapToToday";
import { ENTRY_TYPES, ENTRY_LABELS, ENTRY_EMOJI, type DailyEntry } from "@/lib/entries";
import { UNDO_EVENT } from "@/lib/undoClient";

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

/** 周视图空间小：把「- 」换成「• 」，去掉加粗/代码标记，保留换行 */
function formatSummary(summary: string): string {
  return summary
    .split("\n")
    .map((l) =>
      l
        .replace(/^\s*[-*+]\s+/, "• ")
        .replace(/\*\*|__/g, "")
        .replace(/`/g, "")
        .trimEnd(),
    )
    .filter((l) => l.length > 0)
    .join("\n");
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

  /** 手机端横向按天吸附：首屏落到今天，之后交给 CSS scroll-snap */
  const dayScrollRef = useRef<HTMLDivElement>(null);
  useSnapToToday(dayScrollRef, today, !loading, monday);

  const days = weekDates(monday);

  useEffect(() => {
    let alive = true;
    const from = monday;
    const to = addDays(monday, 6);
    const pull = () =>
      fetch(`/api/entries?from=${from}&to=${to}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (alive) setEntries(d?.entries ?? []);
        })
        .catch(() => {
          if (alive) setEntries([]);
        })
        .finally(() => {
          if (alive) setLoading(false);
        });
    void pull();
    // 全局撤销后重新拉本周规划反思
    const onUndo = () => void pull();
    window.addEventListener(UNDO_EVENT, onUndo);
    return () => {
      alive = false;
      window.removeEventListener(UNDO_EVENT, onUndo);
    };
  }, [monday]);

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
    <div className="flex h-[100dvh] flex-col bg-zinc-950 text-zinc-100">
      <PageHeader
        title="规划反思"
        sub="每天写一点 · 每周回顾"
        backHiddenOnMobile
        collapseOnScroll
        right={
          <WeekNav
            monday={monday}
            isThisWeek={isThisWeek}
            onShift={shift}
            onToday={() => setMonday(mondayOf(today))}
          />
        }
      />
      <main className="flex min-h-0 w-full flex-1 flex-col px-4 pb-28 pt-3 sm:px-6 sm:pb-6">
        {loading ? (
          <div className="mt-6 h-40 animate-pulse rounded-2xl bg-zinc-900/40" />
        ) : (
          /* 手机：一天一张大卡，左右滑吸附到具体某天（原来 7 列等宽会把文字挤成竖排）；
             桌面（≥sm）仍是 7 列网格占满 */
          <div
            ref={dayScrollRef}
            className="flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto pb-4 sm:grid sm:grid-cols-7 sm:snap-none sm:gap-3 sm:overflow-hidden sm:pb-0"
          >
          {days.map((date) => {
            const isToday = date === today;
            return (
              <Link
                key={date}
                href={`/write/${date}`}
                data-date={date}
                className={`flex min-h-0 w-[calc(100vw-2rem)] shrink-0 snap-start flex-col rounded-2xl border p-3 transition-colors sm:w-auto ${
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
                    const summary = entry?.summary?.trim() ?? "";
                    const usingSummary = summary.length > 0;
                    // 有 AI 总结就优先展示总结，否则退回原文预览
                    const text = usingSummary
                      ? formatSummary(summary)
                      : entry
                        ? previewOf(entry.content)
                        : "";
                    return (
                      <div
                        key={type}
                        className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg bg-zinc-950/40 p-2"
                      >
                        <p className="shrink-0 text-[11px] text-zinc-500">
                          {ENTRY_EMOJI[type]} {ENTRY_LABELS[type]}
                          {usingSummary && (
                            <span className="ml-1 rounded bg-amber-500/15 px-1 text-[11px] font-medium text-amber-400">
                              AI
                            </span>
                          )}
                        </p>
                        {text ? (
                          <p className="mt-1 min-h-0 flex-1 overflow-y-auto whitespace-pre-line break-words text-[12px] leading-5 text-zinc-300">
                            {text}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] text-zinc-500">未记录</p>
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
    </div>
  );
}
