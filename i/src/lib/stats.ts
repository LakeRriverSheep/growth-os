// 周计划 · 时长统计（纯函数，可单测）
// 口径与时间轴渲染完全一致：时长来自 axisRange（非法 end<=start 按 30 分钟、
// 裁剪到 06:00–24:00、最短 10 分钟），看到的就是统计到的。
// 同一分类的重叠时段合并只算一次；不同分类各自计时。

import { axisRange, eventsForDate, KIND_LIST, type EventKind, type EventOverride, type PlanEvent } from "./planner.ts";
import { coursesOnDate } from "./schedule.ts";

export type KindMinutes = Record<EventKind, number>;

export type DayMinutes = {
  byKind: KindMinutes;
  /** 当天所有日程（不分分类）并集分钟数，用于算空闲 */
  union: number;
};

export function zeroMinutes(): KindMinutes {
  return Object.fromEntries(KIND_LIST.map((k) => [k, 0])) as KindMinutes;
}

/** 某天参与统计的时段：课表课程（class）+ 自排日程（含每周展开与单日例外） */
export function dayItems(
  date: string,
  events: PlanEvent[],
  overrides: EventOverride[] = [],
): { kind: EventKind; start: string; end: string }[] {
  return [
    ...coursesOnDate(date).map((c) => ({ kind: "class" as EventKind, start: c.start, end: c.end })),
    ...eventsForDate(date, events, overrides).map((e) => ({
      kind: e.kind,
      start: e.start,
      end: e.end,
    })),
  ];
}

type Interval = [number, number];

function mergedSum(list: Interval[]): number {
  if (list.length === 0) return 0;
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [s, e] = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const [ns, ne] = sorted[i];
    if (ns > e) {
      total += e - s;
      s = ns;
      e = ne;
    } else if (ne > e) {
      e = ne;
    }
  }
  total += e - s;
  return total;
}

function intervalsOf(items: { kind: EventKind; start: string; end: string }[]): {
  byKind: Map<EventKind, Interval[]>;
  all: Interval[];
} {
  const byKind = new Map<EventKind, Interval[]>();
  const all: Interval[] = [];
  for (const it of items) {
    const r = axisRange(it.start, it.end);
    if (!r) continue;
    const arr = byKind.get(it.kind) ?? [];
    arr.push([r.s, r.e]);
    byKind.set(it.kind, arr);
    all.push([r.s, r.e]);
  }
  return { byKind, all };
}

/** 单个分类的时长（分钟），同分类重叠合并 */
export function kindMinutesOf(items: { kind: EventKind; start: string; end: string }[]): KindMinutes {
  const out = zeroMinutes();
  const { byKind } = intervalsOf(items);
  for (const [k, arr] of byKind) out[k] = mergedSum(arr);
  return out;
}

/** 一天的统计：按分类时长 + 全部日程并集 */
export function dayMinutes(items: { kind: EventKind; start: string; end: string }[]): DayMinutes {
  const { byKind, all } = intervalsOf(items);
  const out = zeroMinutes();
  for (const [k, arr] of byKind) out[k] = mergedSum(arr);
  return { byKind: out, union: mergedSum(all) };
}

export function addInto(acc: KindMinutes, add: KindMinutes): void {
  for (const k of KIND_LIST) acc[k] += add[k];
}

export function sumMinutes(list: KindMinutes[]): KindMinutes {
  const out = zeroMinutes();
  for (const m of list) addInto(out, m);
  return out;
}

/** 空闲分钟：清醒轴（06:00–24:00）里没有任何日程的部分 */
export function freeMinutes(union: number): number {
  const span = 24 * 60 - 6 * 60;
  return Math.max(0, span - union);
}

/** 短格式：6.5h / 40m（chip 用） */
export function fmtShort(min: number): string {
  if (min < 60) return `${Math.round(min)}m`;
  const h = min / 60;
  const s = h.toFixed(1).replace(/\.0$/, "");
  return `${s}h`;
}

/** 全称：6小时30分 / 40分钟（tooltip 用） */
export function fmtFull(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m}分钟`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r === 0 ? `${h}小时` : `${h}小时${r}分`;
}

/** 环比百分比；上周为 0 时返回 null（无对比基准） */
export function deltaPct(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 100);
}
