// 26软件工程（专升本）· 2026 秋季学期课表（第 3-19 周 / 9.14-2027.1.10，考试 1.11-1.13）
// 来源：班级课表（26.9.4）.xlsx + 校历 + 教务处课调通知（9/16 教室调整）
// 课表按星期几重复；单双周写在 weeks 字段里（如 "4-18双"），由 courseOnWeek 过滤
// 已含 9/16 教室调整：周三 1-4 节《软件工程》图书馆5楼16机房 → 图书馆5楼5机房

import { termWeek, weekdayCn } from "./date.ts";

export type Course = {
  id: string;
  /** 周一..周日 */
  day: string;
  /** 节次，如 "1-2" */
  period: string;
  /** 上课时间 HH:mm */
  start: string;
  end: string;
  name: string;
  teacher: string;
  place: string;
  /** 上课周次，如 "3-19"、"4-18双" */
  weeks: string;
};

// 节次 → 起止时间（与课表附页「作息」一致：每节 45 min，两节连上）
// 上午 1 节 08:20-09:05 · 2 节 09:15-10:00 ｜ 3 节 10:20-11:05 · 4 节 11:15-12:00
// 下午 5 节 14:30-15:15 · 6 节 15:25-16:10 ｜ 7 节 16:30-17:15 · 8 节 17:25-18:10
// 晚上 9 节 19:00-19:45 · 10 节 19:55-20:30
// ⚠ 19:30-21:20 是「大一晚修」时间，专升本不适用，别拿它当 9-10 节
export const PERIOD_TIME: Record<string, [string, string]> = {
  "1-2": ["08:20", "10:00"],
  "3-4": ["10:20", "12:00"],
  "5-6": ["14:30", "16:10"],
  "7-8": ["16:30", "18:10"],
  "9-10": ["19:00", "20:30"],
  // 全天实训（1-8 节连上，含午休），仅实训周使用
  "1-8": ["08:20", "18:10"],
};

/** 课表的 5 个时段槽位（左侧时间轴按它标节次） */
export const PERIOD_SLOTS = Object.entries(PERIOD_TIME).map(([period, [start, end]]) => ({
  period,
  start,
  end,
}));

function mk(id: string, day: string, period: string, name: string, teacher: string, place: string, weeks: string): Course {
  const [start, end] = PERIOD_TIME[period];
  return { id, day, period, start, end, name, teacher, place, weeks };
}

export const CLASS_SCHEDULE: Course[] = [
  // 周一（第18周为 JavaEE 实训周，1-6 节被实训顶掉）
  mk("mon1", "周一", "1-2", "算法设计与分析", "赵小蕾", "图书馆6楼11机房", "4-16双"),
  mk("mon2", "周一", "3-4", "算法设计与分析", "赵小蕾", "图书馆6楼11机房", "3-17,19"),
  mk("mon3", "周一", "5-6", "人工智能数学基础", "吴志寒", "图书馆506", "3-17,19"),
  mk("mon4", "周一", "9-10", "Java EE企业级开发", "黄勇", "图书馆5楼4机房", "3-19"),
  // 周二（第18周周二 9-10 为 JavaEE 期末考）
  mk("tue1", "周二", "3-4", "人工智能数学基础", "吴志寒", "图书馆506", "3-19"),
  mk("tue2", "周二", "7-8", "国家安全教育", "陈丽颖", "崇德楼205", "7-8"),
  mk("tue3", "周二", "9-10", "Java EE企业级开发", "黄勇", "图书馆5楼4机房", "3-17"),
  // 周三
  mk("wed1", "周三", "1-2", "软件工程", "甘利", "图书馆5楼5机房", "3-19"),
  mk("wed2", "周三", "3-4", "软件工程", "甘利", "图书馆5楼5机房", "3-19"),
  mk("wed3", "周三", "5-6", "中国近代史纲要", "彭语嫣", "明德楼601", "3-18"),
  mk("wed4", "周三", "7-8", "软件体系结构", "钟泽荣", "图书馆6楼9机房", "3-19"),
  mk("wed5", "周三", "9-10", "软件体系结构", "钟泽荣", "图书馆6楼9机房", "3-19单"),
  // 周四（第18周为 JavaEE 实训周，1-8 节被实训顶掉）
  mk("thu1", "周四", "3-4", "就业指导", "谭剑音", "弘德楼3楼阶梯教室", "11-17,19"),
  mk("thu2", "周四", "5-6", "中国近代史纲要", "彭语嫣", "明德楼601", "4-16双"),
  mk("thu3", "周四", "9-10", "形势与政策5", "腰蓝", "弘德楼201", "3-9单"),
  // 周五～周日：无课

  // ── JavaEE 第 17/18 周单独安排（实训 + 期末考） ──
  // 第 17 周：周一 7-8 实训 + 周一/周二 9-10 正常课
  mk("jee17_mon78", "周一", "7-8", "JavaEE 实训", "黄勇", "创业楼3楼软件实训室", "17"),
  // 第 18 周：周一/周四全天实训，周二 9-10 期末考
  mk("jee18_mon", "周一", "1-8", "JavaEE 实训", "黄勇", "图书馆5楼5机房", "18"),
  mk("jee18_tue", "周二", "9-10", "JavaEE 期末考", "黄勇", "图书馆5楼4机房", "18"),
  mk("jee18_thu", "周四", "1-8", "JavaEE 实训", "黄勇", "图书馆5楼5机房", "18"),
];

/** 实践/实训课程（整周性质，某周整周停课，只作提示，不进时间线） */
export const PRACTICE_NOTE = "另记：JAVA 程序开发实训（黄勇，1 周，3-19 周内某周整周停课）";

/** 本学期上课周次区间（含），考试周另计 */
export const TERM_WEEK_RANGE: [number, number] = [3, 19];

/** 取某一天的课程，按开始时间升序 */
export function coursesOf(day: string): Course[] {
  return CLASS_SCHEDULE.filter((c) => c.day === day).sort((a, b) => a.start.localeCompare(b.start));
}

/** 课程卡片上显示的周次备注 */
export function weeksLabel(c: Course): string {
  const { from, to, parity } = parseWeeks(c.weeks);
  return `${from}-${to} 周${parity === 1 ? "（单）" : parity === 2 ? "（双）" : ""}`;
}

/** 解析周次字段："3-19" | "4-18双" | "3-9单" → parity 0=每周 1=单周 2=双周 */
export function parseWeeks(weeks: string): { from: number; to: number; parity: 0 | 1 | 2 } {
  const m = /^(\d+)\s*[-–~]\s*(\d+)\s*(单|双)?/.exec(weeks.trim());
  if (!m) return { from: 1, to: 99, parity: 0 };
  return {
    from: Number(m[1]),
    to: Number(m[2]),
    parity: m[3] === "单" ? 1 : m[3] === "双" ? 2 : 0,
  };
}

type WeekSeg = { from: number; to: number; parity: 0 | 1 | 2 };

/** 解析周次字段，支持逗号分隔多段 + 单周：如 "3-17,19"、"17"、"4-16双"。
 *  每段形如 "from-to[单双]" 或单周 "N"。 */
export function parseWeeksList(weeks: string): WeekSeg[] {
  return weeks
    .split(/[,，、]/)
    .map((seg) => {
      const m = /^(\d+)\s*(?:[-–~]\s*(\d+))?\s*(单|双)?/.exec(seg.trim());
      if (!m) return null;
      const from = Number(m[1]);
      const to = m[2] ? Number(m[2]) : from;
      const parity = m[3] === "单" ? 1 : m[3] === "双" ? 2 : 0;
      return { from, to, parity };
    })
    .filter((x): x is WeekSeg => x !== null);
}

/** 该课程在第 week 周是否要上 */
export function courseOnWeek(c: Course, week: number): boolean {
  for (const { from, to, parity } of parseWeeksList(c.weeks)) {
    if (week < from || week > to) continue;
    if (parity === 1 && week % 2 === 0) continue;
    if (parity === 2 && week % 2 === 1) continue;
    return true;
  }
  return false;
}

/** 某一天（YYYY-MM-DD）实际要上的课：按星期匹配 + 周次/单双周过滤 */
export function coursesOnDate(date: string): Course[] {
  const week = termWeek(date);
  const day = weekdayCn(date);
  return CLASS_SCHEDULE.filter((c) => c.day === day && courseOnWeek(c, week)).sort((a, b) =>
    a.start.localeCompare(b.start),
  );
}
