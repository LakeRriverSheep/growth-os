"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { addDays, monthDayCn } from "@/lib/date";
import { KIND_LIST, KIND_META, type EventKind } from "@/lib/planner";
import {
  dayItems,
  dayMinutes,
  deltaPct,
  fmtFull,
  fmtShort,
  freeMinutes,
  sumMinutes,
  zeroMinutes,
  type KindMinutes,
} from "@/lib/stats";

const DAY_LABELS = ["一", "二", "三", "四", "五", "六", "日"];

export type DayStat = { date: string; byKind: KindMinutes; free: number };
type WeekAgg = { byKind: KindMinutes; free: number };

function dayTooltip(d: DayStat): string {
  const parts = KIND_LIST.filter((k) => d.byKind[k] > 0).map(
    (k) => `${KIND_META[k].label} ${fmtFull(d.byKind[k])}`,
  );
  parts.push(`空闲 ${fmtFull(d.free)}`);
  return `${monthDayCn(d.date)}：${parts.join("、")}`;
}

/** 周计划顶部的时长统计条：8 类本周合计 + 上周环比 + 7 天构成条。
 *  口径与时间轴渲染一致（axisRange）；课程与自排日程都计入。 */
export default function WeekStats({
  byDay,
  today,
  right,
}: {
  byDay: DayStat[];
  today: string;
  /** 右侧插槽：周切换等控件，与本条融为一体 */
  right?: ReactNode;
}) {
  const totals = useMemo(() => sumMinutes(byDay.map((d) => d.byKind)), [byDay]);
  const weekFree = useMemo(() => byDay.reduce((s, d) => s + d.free, 0), [byDay]);
  const totalAll = useMemo(
    () => KIND_LIST.reduce((s, k) => s + totals[k], 0),
    [totals],
  );

  // 上周同期：自排日程走接口，课程按课表直接算
  const first = byDay[0]?.date ?? "";
  const [prev, setPrev] = useState<WeekAgg | null>(null);
  useEffect(() => {
    if (!first) return;
    let alive = true;
    const from = addDays(first, -7);
    (async () => {
      try {
        const r = await fetch(`/api/events?from=${from}&to=${addDays(first, -1)}`);
        if (!r.ok) throw new Error(String(r.status));
        const d = await r.json();
        const evs = Array.isArray(d.events) ? d.events : [];
        const ovs = Array.isArray(d.overrides) ? d.overrides : [];
        const acc = zeroMinutes();
        let free = 0;
        for (let i = 0; i < 7; i++) {
          const m = dayMinutes(dayItems(addDays(from, i), evs, ovs));
          for (const k of KIND_LIST) acc[k] += m.byKind[k];
          free += freeMinutes(m.union);
        }
        if (alive) setPrev({ byKind: acc, free });
      } catch {
        if (alive) setPrev(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [first]);

  const chip = (k: EventKind | "free", dotCls: string, label: string, value: number) => {
    const prevVal = prev ? (k === "free" ? prev.free : prev.byKind[k as EventKind]) : 0;
    const d = prev ? deltaPct(value, prevVal) : null;
    return (
      <div
        key={k}
        className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1"
        title={`${label} 本周 ${fmtFull(value)}${
          prev ? `（上周 ${fmtFull(prevVal)}）` : ""
        }`}
      >
        <span className={`h-2 w-2 shrink-0 rounded-full ${dotCls}`} aria-hidden="true" />
        <span className="text-[12px] text-zinc-400">{label}</span>
        <span className="text-[12px] font-semibold tabular-nums text-zinc-100">
          {fmtShort(value)}
        </span>
        {d !== null && d !== 0 && (
          <span
            className={`text-[11px] tabular-nums ${d > 0 ? "text-emerald-400" : "text-red-400"}`}
          >
            {d > 0 ? "↑" : "↓"}
            {Math.abs(d)}%
          </span>
        )}
        {d === 0 && <span className="text-[11px] text-zinc-500">±0</span>}
      </div>
    );
  };

  return (
    <section className="glass mx-2 mb-1.5 shrink-0 rounded-2xl" role="group" aria-label="本周时长统计">
      <div className="flex items-center gap-2.5 overflow-x-auto px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="shrink-0 pr-0.5">
          <p className="text-[11px] leading-3 text-zinc-500">本周</p>
          <p className="text-[15px] font-semibold tabular-nums text-zinc-100">
            {fmtShort(totalAll)}
          </p>
        </div>
        <span className="h-8 w-px shrink-0 bg-white/10" aria-hidden="true" />

        {KIND_LIST.map((k) =>
          chip(k, KIND_META[k].dot, KIND_META[k].label, totals[k]),
        )}
        {chip("free", "bg-zinc-600", "空闲", weekFree)}

        <span className="h-8 w-px shrink-0 bg-white/10" aria-hidden="true" />

        {/* 7 天构成条：每根按分类时长占比堆叠 */}
        <div className="flex shrink-0 items-end gap-1.5" aria-hidden="true">
          {byDay.map((d, i) => {
            const sum = KIND_LIST.reduce((s, k) => s + d.byKind[k], 0);
            return (
              <div key={d.date} className="flex flex-col items-center gap-1">
                <div
                  title={dayTooltip(d)}
                  className={`flex h-10 w-6 flex-col justify-end overflow-hidden rounded-md bg-white/[0.05] ${
                    d.date === today ? "ring-1 ring-white/40" : ""
                  }`}
                >
                  {sum > 0 &&
                    KIND_LIST.map((k) => {
                      const v = d.byKind[k];
                      if (!v) return null;
                      return (
                        <div
                          key={k}
                          className={KIND_META[k].dot}
                          style={{ height: `${(v / sum) * 100}%` }}
                        />
                      );
                    })}
                </div>
                <span
                  className={`text-[10px] leading-none ${
                    d.date === today ? "font-semibold text-zinc-100" : "text-zinc-500"
                  }`}
                >
                  {DAY_LABELS[i]}
                </span>
              </div>
            );
          })}
        </div>

        {totalAll === 0 && (
          <p className="shrink-0 whitespace-nowrap pl-1 text-[12px] text-zinc-500">
            本周还没有日程安排
          </p>
        )}
        {right && <div className="ml-auto flex shrink-0 items-center pr-1">{right}</div>}
      </div>
    </section>
  );
}
