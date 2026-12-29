// 周计划：日期 / 课表周次 / 时间轴布局 单元测试
// 运行：node --experimental-strip-types --test tests/planner.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, mondayOf, termWeek, weekdayCn, weekdayIndex } from "../src/lib/date.ts";
import {
  courseOnWeek,
  coursesOnDate,
  parseWeeks,
  CLASS_SCHEDULE,
  PERIOD_TIME,
} from "../src/lib/schedule.ts";
import {
  axisRange,
  buildDay,
  defaultNewStart,
  DAY_START_MIN,
  layoutColumn,
  MIN_BLOCK_PX,
  parityLabel,
  pctHeight,
  pctTop,
  eventsForDate,
  snapDropStart,
  splitSeriesAt,
  FULL_RANGE,
  type EventOverride,
  type PlanEvent,
} from "../src/lib/planner.ts";

test("学期周次：9/14（周一）是第 3 周，今天 9/17 也在第 3 周", () => {
  assert.equal(weekdayCn("2026-09-14"), "周一");
  assert.equal(termWeek("2026-09-14"), 3);
  assert.equal(termWeek("2026-09-17"), 3); // 周四，同一周
  assert.equal(termWeek("2026-09-20"), 3); // 周日，同一周
  assert.equal(termWeek("2026-09-21"), 4); // 下周一
  assert.equal(termWeek("2026-08-31"), 1); // 第 1 周周一
});

test("日期工具：周一索引 / 取本周一 / 加减天", () => {
  assert.equal(weekdayIndex("2026-09-14"), 0);
  assert.equal(weekdayIndex("2026-09-20"), 6);
  assert.equal(mondayOf("2026-09-17"), "2026-09-14");
  assert.equal(mondayOf("2026-09-14"), "2026-09-14");
  assert.equal(addDays("2026-09-14", 6), "2026-09-20");
  assert.equal(addDays("2026-09-14", -7), "2026-09-07");
});

test("周次解析：连上 / 单周 / 双周", () => {
  assert.deepEqual(parseWeeks("3-19"), { from: 3, to: 19, parity: 0 });
  assert.deepEqual(parseWeeks("4-18双"), { from: 4, to: 18, parity: 2 });
  assert.deepEqual(parseWeeks("3-9单"), { from: 3, to: 9, parity: 1 });
  assert.deepEqual(parseWeeks("7-8"), { from: 7, to: 8, parity: 0 });
});

test("单双周过滤：范围外的周不上课", () => {
  const algo = CLASS_SCHEDULE.find((c) => c.id === "mon1")!; // 算法设计与分析 4-18双
  assert.equal(courseOnWeek(algo, 3), false); // 第 3 周是单周
  assert.equal(courseOnWeek(algo, 4), true);
  assert.equal(courseOnWeek(algo, 5), false);
  assert.equal(courseOnWeek(algo, 18), true); // 上界内含
  assert.equal(courseOnWeek(algo, 19), false); // 范围外
  assert.equal(courseOnWeek(algo, 2), false); // 范围外

  const java = CLASS_SCHEDULE.find((c) => c.id === "mon4")!; // Java EE 3-19 每周
  assert.equal(courseOnWeek(java, 3), true);
  assert.equal(courseOnWeek(java, 4), true);
  assert.equal(courseOnWeek(java, 2), false);
});

test("按日期取课：第 3 周周一是 3 门、周四是 1 门（单双周生效）", () => {
  // 周一：算法(3-19)、AI 数学基础(3-19)、Java EE(3-19)；算法 mon1 是双周 → 不上
  const mon = coursesOnDate("2026-09-14");
  assert.deepEqual(
    mon.map((c) => c.name),
    ["算法设计与分析", "人工智能数学基础", "Java EE企业级开发"],
  );

  // 周四：就业指导(11-19)不上、近代史(4-18双，第3周单周)不上 → 只剩形势与政策5(3-9单)
  const thu = coursesOnDate("2026-09-17");
  assert.deepEqual(
    thu.map((c) => c.name),
    ["形势与政策5"],
  );

  // 第 4 周周四：近代史是双周 → 上；形势与政策 3-9 单 → 不上
  const thu4 = coursesOnDate("2026-09-24");
  assert.deepEqual(
    thu4.map((c) => c.name),
    ["中国近代史纲要"],
  );

  // 周五没课
  assert.deepEqual(coursesOnDate("2026-09-18"), []);
});

test("时间轴换算：06:00–24:00 映射成 0–100%", () => {
  assert.equal(pctTop(6 * 60), 0);
  assert.equal(pctTop(15 * 60), 50); // 15:00 正好在正中间
  assert.equal(pctTop(24 * 60), 100);
  assert.equal(pctHeight(15 * 60, 16 * 60), 100 / 18);
});

test("时间轴钳制：超出 06:00–24:00 的部分被裁掉，完全在外则不渲染", () => {
  assert.deepEqual(axisRange("08:20", "10:00"), { s: 500, e: 600 });
  assert.equal(axisRange("04:30", "06:00"), null); // 完全在 06:00 之前
  assert.deepEqual(axisRange("22:00", "23:30"), { s: 1320, e: 1410 }); // 终点不再被 23:00 截断
  assert.equal(axisRange("00:00", "04:00"), null);
  assert.deepEqual(axisRange("23:30", "23:50"), { s: 1410, e: 1430 }); // 深夜时段可正常显示
  assert.deepEqual(axisRange("09:00", "09:00"), { s: 540, e: 570 }); // 异常时长兜底 30 分钟
});

test("重叠布局：同时段的日程并排，不重叠的各占满宽", () => {
  const placed = layoutColumn([
    { start: "09:00", end: "10:00" },
    { start: "09:30", end: "10:30" },
    { start: "10:15", end: "11:00" },
  ]);
  assert.deepEqual(
    placed.map((p) => [p.col, p.cols]),
    [
      [0, 2],
      [1, 2],
      [0, 2],
    ],
  );

  const apart = layoutColumn([
    { start: "08:00", end: "09:00" },
    { start: "09:00", end: "10:00" },
  ]);
  assert.deepEqual(
    apart.map((p) => [p.col, p.cols]),
    [
      [0, 1],
      [0, 1],
    ],
  );
});

test("每周重复的日程：按星期几命中，单次日程只命中当天", () => {
  const evs: PlanEvent[] = [
    // 周四创建 → 之后每个周四都出现
    { id: 1, date: "2026-09-17", start: "06:30", end: "08:00", title: "训练", kind: "train", note: "", weekly: true },
    // 单次：只在 9/17
    { id: 2, date: "2026-09-17", start: "21:00", end: "22:00", title: "复盘", kind: "life", note: "", weekly: false },
  ];
  assert.deepEqual(
    eventsForDate("2026-09-17", evs).map((e) => e.id),
    [1, 2], // 当天：两个都在
  );
  assert.deepEqual(
    eventsForDate("2026-09-24", evs).map((e) => e.id),
    [1], // 下个周四：只剩每周重复的那个
  );
  assert.deepEqual(eventsForDate("2026-09-21", evs).map((e) => e.id), []); // 周一：都不命中
});

test("短任务不被裁掉：10 分钟事件也撑到最小高度，相邻短事件左右分列", () => {
  const events: PlanEvent[] = [
    { id: 1, date: "2026-09-16", start: "10:00", end: "10:10", title: "喝水", kind: "life", note: "", weekly: false },
    { id: 2, date: "2026-09-16", start: "10:10", end: "10:20", title: "拉伸", kind: "life", note: "", weekly: false },
  ];
  const hourH = 56;
  const blocks = buildDay("2026-09-16", [], events, hourH);

  assert.equal(blocks.length, 2);
  const contentH = hourH * 18; // 05:00–23:00 共 18 格
  for (const b of blocks) {
    const px = (b.height / 100) * contentH;
    assert.ok(
      px >= MIN_BLOCK_PX - 0.5,
      `${b.title} 块高 ${px.toFixed(1)}px，应不小于 ${MIN_BLOCK_PX}px`,
    );
  }

  // 两个 10 分钟任务视觉高度被拉长后时间重叠 → 左右分列，而不是上下叠成细条
  assert.deepEqual(
    blocks.map((b) => [b.col, b.cols]),
    [
      [0, 2],
      [1, 2],
    ],
  );
});

test("短事件后跟着正常事件：不挤成窄列，各自占整列宽", () => {
  const events: PlanEvent[] = [
    { id: 4, date: "2026-09-16", start: "10:00", end: "10:10", title: "喝水", kind: "life", note: "", weekly: false },
    { id: 5, date: "2026-09-16", start: "10:20", end: "12:00", title: "人工智能数学基础", kind: "study", note: "", weekly: false },
  ];
  const blocks = buildDay("2026-09-16", [], events, 56);

  assert.equal(blocks.length, 2);
  // 两者真实时间不重叠（10:10 → 10:20 有空档）：短事件的最小高度不该把长事件挤成半列
  assert.deepEqual(
    blocks.map((b) => [b.col, b.cols]),
    [
      [0, 1],
      [0, 1],
    ],
  );
});

test("贴近时间轴底部的短任务：整体上移补足最小高度，不溢出时间轴", () => {
  const events: PlanEvent[] = [
    { id: 3, date: "2026-09-16", start: "23:55", end: "24:00", title: "收尾", kind: "life", note: "", weekly: false },
  ];
  const hourH = 56;
  const [b] = buildDay("2026-09-16", [], events, hourH);

  const contentH = hourH * 18;
  const px = (b.height / 100) * contentH;
  assert.ok(px >= MIN_BLOCK_PX - 0.5, `块高 ${px.toFixed(1)}px 应不小于 ${MIN_BLOCK_PX}px`);
  // 底边不能越过 23:00（100%）
  assert.ok(b.top + b.height <= 100 + 1e-9, `底边 ${(b.top + b.height).toFixed(2)}% 应不越过 100%`);
});

test("buildDay：课程与自定义日程合并，既带定位也带可编辑原对象", () => {
  const courses = [
    {
      id: "wed1",
      name: "软件工程",
      teacher: "甘利",
      place: "图书馆5楼5机房",
      start: "08:20",
      end: "10:00",
      weeks: "3-19",
    },
  ];
  const events: PlanEvent[] = [
    { id: 9, date: "2026-09-16", start: "10:00", end: "11:00", title: "自习", kind: "study", note: "算法", weekly: false },
  ];

  const blocks = buildDay("2026-09-16", courses, events);
  assert.equal(blocks.length, 2);

  const [cls, own] = blocks;
  assert.equal(cls.title, "软件工程");
  assert.equal(cls.kind, "class");
  assert.equal(cls.event, null); // 课表来的不可编辑
  assert.equal(cls.top, pctTop(500));
  assert.equal(cls.height, pctHeight(500, 600));

  assert.equal(own.title, "自习");
  assert.equal(own.event?.id, 9); // 自己排的带原对象，点击可编辑
  assert.equal(own.sub, "算法");
});

test("作息时间：第 9-10 节是 19:00–20:30（19:30–21:20 是「大一晚修」，专升本不适用）", () => {
  assert.deepEqual(PERIOD_TIME["9-10"], ["19:00", "20:30"]);
  assert.deepEqual(PERIOD_TIME["1-2"], ["08:20", "10:00"]);
  assert.deepEqual(PERIOD_TIME["3-4"], ["10:20", "12:00"]);
  assert.deepEqual(PERIOD_TIME["5-6"], ["14:30", "16:10"]);
  assert.deepEqual(PERIOD_TIME["7-8"], ["16:30", "18:10"]);

  const tue = coursesOnDate("2026-09-15");
  const java = tue.find((c) => c.name.startsWith("Java"))!;
  assert.equal(java.start, "19:00");
  assert.equal(java.end, "20:30");

  const thu = coursesOnDate("2026-09-17");
  assert.equal(thu[0].start, "19:00"); // 形势与政策5 也是 9-10 节
  assert.equal(thu[0].end, "20:30");
});

// ── 金标准：把课表逐格钉死 ─────────────────────────────────────
// 对照源：26软件工程（专升本）2026 秋季学期课表（含 9/16 教室调整）
// 第 3 周（9/14-9/18，单周）；周五起无课
const GOLDEN_WEEK3: Record<string, string[]> = {
  "2026-09-14": [
    // 算法设计与分析 1-2 节是「双周 4-18」→ 第 3 周（单周）不排
    "3-4 算法设计与分析 赵小蕾 图书馆6楼11机房 3-19",
    "5-6 人工智能数学基础 吴志寒 图书馆506 3-19",
    "9-10 Java EE企业级开发 黄勇 图书馆5楼4机房 3-19",
  ],
  "2026-09-15": [
    "3-4 人工智能数学基础 吴志寒 图书馆506 3-19",
    // 国家安全教育「仅 7-8 周」→ 第 3 周不排
    "9-10 Java EE企业级开发 黄勇 图书馆5楼4机房 3-19",
  ],
  "2026-09-16": [
    "1-2 软件工程 甘利 图书馆5楼5机房 3-19", // 9/16 起由 16机房 调整为 5机房
    "3-4 软件工程 甘利 图书馆5楼5机房 3-19",
    "5-6 中国近代史纲要 彭语嫣 明德楼601 3-16",
    "7-8 软件体系结构 钟泽荣 图书馆6楼9机房 3-19",
    "9-10 软件体系结构 钟泽荣 图书馆6楼9机房 3-19单",
  ],
  "2026-09-17": [
    // 就业指导 11-19 周才开；中国近代史纲要 4-18双 在第 3 周（单周）不排
    // → 周四第 3 周只剩晚上的形势与政策5
    "9-10 形势与政策5 腰蓝 弘德楼201 3-9单",
  ],
  "2026-09-18": [],
  "2026-09-19": [],
  "2026-09-20": [],
};

test("金标准：第 3 周（9/14-9/18）逐格与课表一致", () => {
  for (const [date, expected] of Object.entries(GOLDEN_WEEK3)) {
    const got = coursesOnDate(date).map(
      (c) => `${c.period} ${c.name} ${c.teacher} ${c.place} ${c.weeks}`,
    );
    assert.deepEqual(got, expected, `${date} ${weekdayCn(date)}`);
  }
});

test("金标准：单双周 + 起始周过滤真的生效", () => {
  // 算法设计与分析：1-2 节是「双周 4-18」，3-4 节是「3-19 每周」
  const algo = (d: string) =>
    coursesOnDate(d).filter((c) => c.name === "算法设计与分析").map((c) => c.period);
  assert.deepEqual(algo("2026-09-14"), ["3-4"]); // 第 3 周（单周）
  assert.deepEqual(algo("2026-09-21"), ["1-2", "3-4"]); // 第 4 周（双周）：两节都上
  assert.deepEqual(algo("2026-09-28"), ["3-4"]); // 第 5 周（单周）

  // 形势与政策5：单周 3-9
  const policy = (d: string) => coursesOnDate(d).some((c) => c.name === "形势与政策5");
  assert.equal(policy("2026-09-17"), true); // 第 3 周
  assert.equal(policy("2026-09-24"), false); // 第 4 周（双周）
  assert.equal(policy("2026-10-01"), true); // 第 5 周
  assert.equal(policy("2026-10-29"), true); // 第 9 周（末周）
  assert.equal(policy("2026-11-05"), false); // 第 10 周：超范围

  // 国家安全教育：仅 7-8 周（周二）
  const nse = (d: string) => coursesOnDate(d).some((c) => c.name === "国家安全教育");
  assert.equal(nse("2026-09-15"), false); // 第 3 周
  assert.equal(nse("2026-10-13"), true); // 第 7 周
  assert.equal(nse("2026-10-20"), true); // 第 8 周
  assert.equal(nse("2026-10-27"), false); // 第 9 周

  // 就业指导：11-19 周（周四）
  const career = (d: string) => coursesOnDate(d).some((c) => c.name === "就业指导");
  assert.equal(career("2026-09-24"), false); // 第 4 周
  assert.equal(career("2026-11-12"), true); // 第 11 周
});

test("课程块第三行带节次与地点，单双周单独做角标", () => {
  assert.equal(parityLabel("3-19"), "");
  assert.equal(parityLabel("4-18双"), "双周");
  assert.equal(parityLabel("3-9单"), "单周");

  const wed = buildDay("2026-09-16", coursesOnDate("2026-09-16"), []);
  const first = wed[0];
  assert.equal(first.title, "软件工程");
  assert.equal(first.sub, "第1-2节 · 图书馆5楼5机房"); // 9/16 调整后的教室
  assert.equal(first.weeks, "");

  // 软件体系结构 9-10 节是单周课 → 角标显示「单周」
  const single = wed.find((b) => b.weeks === "单周")!;
  assert.ok(single);
  assert.equal(single.title, "软件体系结构");
  assert.equal(single.sub, "第9-10节 · 图书馆6楼9机房");
});

// ── 拖拽落点 ────────────────────────────────────────────────
test("拖拽落点：对齐 5 分钟，横向平拖回原时间", () => {
  // 06:00–06:30 抓起，指针落在 06:02 → 差 2 分钟，吸附回 06:00
  assert.equal(snapDropStart(6 * 60 + 2, 0, 30, 6 * 60), 6 * 60);
  // 落点 09:03 → 对齐到 09:05
  assert.equal(snapDropStart(9 * 60 + 3, 0, 30, 6 * 60), 9 * 60 + 5);
  // 落点 09:02 → 对齐到 09:00
  assert.equal(snapDropStart(9 * 60 + 2, 0, 30, 6 * 60), 9 * 60);
  // 在块中间抓起（抓取偏移 15 分钟）：落下时块顶回到 09:00
  assert.equal(snapDropStart(9 * 60 + 15, 15, 30, 6 * 60), 9 * 60);
});

test("拖拽落点：整块不出界，轴尾按 24 分钟压回来", () => {
  // 30 分钟的块拖到最底：起点最多 23:30，不能算出 23:45 这种尾巴越界的值
  assert.equal(snapDropStart(24 * 60, 0, 30, 6 * 60), 24 * 60 - 30);
  // 拖到最顶：不早于 06:00
  assert.equal(snapDropStart(1 * 60, 0, 30, 6 * 60), 6 * 60);
  // 已经贴着底的长块（2 小时）→ 起点 22:00
  assert.equal(snapDropStart(24 * 60, 0, 120, 6 * 60), 22 * 60);
  // 起点 08:00 没越界就照落点走；贴着范围尾部（11:00 结束）才往回压
  assert.equal(snapDropStart(8 * 60, 0, 60, 7 * 60, { startMin: 7 * 60, endMin: 11 * 60 }), 8 * 60);
  assert.equal(snapDropStart(10 * 60 + 50, 0, 60, 7 * 60, { startMin: 7 * 60, endMin: 11 * 60 }), 10 * 60);
  void FULL_RANGE;
});

// ── 同一时段打包 ──────────────────────────────────────────────
const mkEv = (id: number, start: string, end: string, title: string): PlanEvent => ({
  id,
  date: "2026-09-16",
  start,
  end,
  title,
  kind: "life",
  note: "",
  weekly: false,
});

test("同一时段 3 个事件：打包成一个块，占满整列，点开才展开", () => {
  const events = [
    mkEv(11, "10:00", "11:00", "背单词"),
    mkEv(12, "10:00", "11:00", "听力"),
    mkEv(13, "10:10", "11:10", "写作"),
  ];
  const blocks = buildDay("2026-09-16", [], events, 80);

  assert.equal(blocks.length, 1);
  const g = blocks[0];
  assert.equal(g.count, 3);
  assert.equal(g.group?.length, 3);
  assert.equal(g.title, "3 个日程");
  // 打包块占满整列，不再被分成 1/3 宽
  assert.equal(g.col, 0);
  assert.equal(g.cols, 1);
  // 时间范围取簇内最早开始 → 最晚结束
  assert.equal(g.start, "10:00");
  assert.equal(g.end, "11:10");
  // 打包块本身不是单条日程：不可拖、不可当事件编辑
  assert.equal(g.event, null);
  // 子事件按开始时间排好，内容一条不少
  assert.deepEqual(
    g.group?.map((b) => b.title),
    ["背单词", "听力", "写作"],
  );
});

test("只有 2 个重叠时仍然并排分列，不打包", () => {
  const events = [mkEv(21, "10:00", "11:00", "背单词"), mkEv(22, "10:00", "11:00", "听力")];
  const blocks = buildDay("2026-09-16", [], events, 80);

  assert.equal(blocks.length, 2);
  assert.deepEqual(
    blocks.map((b) => [b.col, b.cols]),
    [
      [0, 2],
      [1, 2],
    ],
  );
  assert.equal(blocks[0].group, undefined);
});

test("4 个重叠打包成 1 块，且不吞掉相邻时段的日程", () => {
  const events = [
    mkEv(31, "10:00", "11:00", "A"),
    mkEv(32, "10:00", "11:00", "B"),
    mkEv(33, "10:00", "11:00", "C"),
    mkEv(34, "10:05", "11:00", "D"),
    mkEv(35, "12:00", "13:00", "午休"),
  ];
  const blocks = buildDay("2026-09-16", [], events, 80);

  assert.equal(blocks.length, 2);
  const g = blocks.find((b) => b.group)!;
  assert.equal(g.count, 4);
  assert.equal(g.end, "11:00");
  // 12:00 的午休仍然是独立块，整列宽
  const rest = blocks.find((b) => b.title === "午休")!;
  assert.equal(rest.cols, 1);
  assert.ok(rest.top > g.top + g.height - 0.01, "午休应在打包块下方");
});

// ── 每周重复日程的单日例外 ────────────────────────────────────
const weeklyTue: PlanEvent = {
  id: 51,
  date: "2026-09-15",
  start: "08:00",
  end: "09:00",
  title: "晨跑",
  kind: "train",
  note: "操场",
  weekly: true,
};

test("单日例外 hide：只藏这一天，其他周同一天照旧", () => {
  const ovs: EventOverride[] = [{ event_id: 51, date: "2026-12-01", action: "hide" }];
  assert.deepEqual(eventsForDate("2026-12-01", [weeklyTue], ovs), []);
  // 下一个周二不受影响
  assert.equal(eventsForDate("2026-12-08", [weeklyTue], ovs).length, 1);
  // 同一天的单次日程也不会被误伤
  const once: PlanEvent = {
    id: 52,
    date: "2026-12-01",
    start: "08:00",
    end: "09:00",
    title: "只此一次",
    kind: "life",
    note: "",
    weekly: false,
  };
  assert.deepEqual(eventsForDate("2026-12-01", [weeklyTue, once], ovs).map((e) => e.id), [52]);
});

test("单日例外 edit：只改 12/1 的时间/标题/分类/备注，12/8 仍用原值", () => {
  const ovs: EventOverride[] = [
    {
      event_id: 51,
      date: "2026-12-01",
      action: "edit",
      start: "10:00",
      end: "11:30",
      title: "睡过头，改成上午跑",
      kind: "life",
      note: "今天晚起",
    },
  ];

  const today = eventsForDate("2026-12-01", [weeklyTue], ovs)[0];
  assert.equal(today.start, "10:00");
  assert.equal(today.end, "11:30");
  assert.equal(today.title, "睡过头，改成上午跑");
  assert.equal(today.kind, "life");
  assert.equal(today.note, "今天晚起");

  // 下一周同一天：完全回到源事件
  const next = eventsForDate("2026-12-08", [weeklyTue], ovs)[0];
  assert.deepEqual(
    { start: next.start, end: next.end, title: next.title, kind: next.kind, note: next.note },
    { start: "08:00", end: "09:00", title: "晨跑", kind: "train", note: "操场" },
  );
});

test("单日例外兼容旧版 move：只换时间，标题/备注保持原样", () => {
  const ovs: EventOverride[] = [
    { event_id: 51, date: "2026-12-01", action: "move", start: "19:00", end: "20:00" },
  ];
  const e = eventsForDate("2026-12-01", [weeklyTue], ovs)[0];
  assert.equal(e.start, "19:00");
  assert.equal(e.end, "20:00");
  assert.equal(e.title, "晨跑");
  assert.equal(e.note, "操场");
});

test("buildDay 应用单日例外后，块的位置和内容都按例外走", () => {
  const ovs: EventOverride[] = [
    {
      event_id: 51,
      date: "2026-12-01",
      action: "edit",
      start: "20:00",
      end: "21:00",
      title: "今晚补跑",
      kind: "train",
      note: "",
    },
  ];
  const [block] = buildDay("2026-12-01", [], [weeklyTue], 56, FULL_RANGE, ovs);
  assert.equal(block.title, "今晚补跑");
  assert.equal(block.start, "20:00");
  assert.equal(block.top, pctTop(20 * 60));
  assert.equal(block.height, pctHeight(20 * 60, 21 * 60));
});

// ── 每周重复：开始日 / 截止日 / 从某天起拆段 ────────────────────
test("eventsForDate 尊重开始日：第一次出现之前的同星期几不显示", () => {
  const ev: PlanEvent = { ...weeklyTue, date: "2026-12-01" };
  assert.deepEqual(eventsForDate("2026-11-24", [ev]), []); // 开始前一周
  assert.equal(eventsForDate("2026-12-01", [ev]).length, 1); // 第一次
  assert.equal(eventsForDate("2026-12-08", [ev]).length, 1);
});

test("eventsForDate 尊重截止日：until 之后不再重复", () => {
  const ev: PlanEvent = { ...weeklyTue, until: "2026-12-01" };
  assert.equal(eventsForDate("2026-12-01", [ev]).length, 1);
  assert.equal(eventsForDate("2026-12-08", [ev]).length, 0);
  assert.equal(eventsForDate("2026-11-24", [ev]).length, 1); // 截止前照旧
});

test("splitSeriesAt：从某天起改，旧系列到前一天、新系列从当天开始", () => {
  const s = splitSeriesAt({ date: "2026-09-15", weekly: true }, "2026-12-15", true);
  assert.deepEqual(s, {
    oldUntil: "2026-12-14",
    newDate: "2026-12-15",
    newWeekly: true,
    newUntil: null,
  });
});

test("splitSeriesAt：沿用原截止日；取消每周则不重复", () => {
  const s = splitSeriesAt(
    { date: "2026-09-15", until: "2027-01-31", weekly: true },
    "2026-12-15",
    true,
  );
  assert.equal(s?.newUntil, "2027-01-31");
  const single = splitSeriesAt({ date: "2026-09-15", weekly: true }, "2026-12-15", false);
  assert.equal(single?.newWeekly, false);
  assert.equal(single?.newUntil, null);
});

test("splitSeriesAt：不是系列中间 / 星期几不匹配 / 超出截止 → 不拆", () => {
  assert.equal(splitSeriesAt({ date: "2026-12-15", weekly: true }, "2026-12-15", true), null);
  assert.equal(splitSeriesAt({ date: "2026-09-15", weekly: true }, "2026-12-16", true), null);
  assert.equal(splitSeriesAt({ date: "2026-09-15", weekly: false }, "2026-12-15", true), null);
  assert.equal(
    splitSeriesAt({ date: "2026-09-15", until: "2026-12-01", weekly: true }, "2026-12-08", true),
    null,
  );
});

// ── 点空白新建：默认开始时间 ──────────────────────────────────
test("defaultNewStart：前面没有日程 / 上一条离得远 → 点击处的整点或半点", () => {
  assert.equal(defaultNewStart(15 * 60 + 20, null), 15 * 60); // 15:20 → 15:00
  assert.equal(defaultNewStart(15 * 60 + 40, null), 15 * 60 + 30); // 15:40 → 15:30
  assert.equal(defaultNewStart(15 * 60, null), 15 * 60); // 正好整点
  assert.equal(defaultNewStart(15 * 60 + 30, null), 15 * 60 + 30); // 正好半点
  assert.equal(defaultNewStart(30, null), DAY_START_MIN); // 轴前钳到 06:00
});

test("defaultNewStart：离上一条很远时，不再被拽回上一条的结束时间", () => {
  // 上一条 12:00–13:00，点 15:20 / 15:40（截图里的缺陷场景）→ 15:00 / 15:30，而不是 13:00
  assert.equal(defaultNewStart(15 * 60 + 20, 13 * 60), 15 * 60);
  assert.equal(defaultNewStart(15 * 60 + 40, 13 * 60), 15 * 60 + 30);
  // 上一条 12:00–12:20，点 12:40（已经出了 12:00–12:30 这半格）→ 12:30，而不是 12:20
  assert.equal(defaultNewStart(12 * 60 + 40, 12 * 60 + 20), 12 * 60 + 30);
  // 上一条 12:00–13:00，点 13:30 / 13:31（已过半点线，按点击处取整）→ 13:30
  assert.equal(defaultNewStart(13 * 60 + 30, 13 * 60), 13 * 60 + 30);
  assert.equal(defaultNewStart(13 * 60 + 31, 13 * 60), 13 * 60 + 30);
});

test("defaultNewStart：紧挨着上一条（同一半小时格）→ 沿用上一条的结束时间（可非整点）", () => {
  // 上一条 12:00–12:20，点 12:25（仍在 12:00–12:30 这半格）→ 12:20
  assert.equal(defaultNewStart(12 * 60 + 25, 12 * 60 + 20), 12 * 60 + 20);
  // 上一条 12:00–13:00，点 13:05 → 13:00
  assert.equal(defaultNewStart(13 * 60 + 5, 13 * 60), 13 * 60);
  // 上一条 14:00–15:45，点 15:50 → 15:45
  assert.equal(defaultNewStart(15 * 60 + 50, 15 * 60 + 45), 15 * 60 + 45);
  // 上一条 15:45 结束后 2 分钟就点，但已跨过 15:30 半点线：取整 15:30，仍不早于上一条结束
  assert.equal(defaultNewStart(15 * 60 + 31, 15 * 60 + 29), 15 * 60 + 30);
  // 上一条结束时间晚于点击处（例如点在同列另一条日程的左侧/上方）不参与
  assert.equal(defaultNewStart(10 * 60 + 10, 10 * 60 + 30), 10 * 60);
  // 轴尾：23:50 → 23:30
  assert.equal(defaultNewStart(23 * 60 + 50, null), 23 * 60 + 30);
});
