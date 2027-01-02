// 周计划 · 时长统计 单元测试
// 运行：node --experimental-strip-types --test tests/stats.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dayItems,
  dayMinutes,
  deltaPct,
  fmtFull,
  fmtShort,
  freeMinutes,
  kindMinutesOf,
} from "../src/lib/stats.ts";
import { mondayOf } from "../src/lib/date.ts";
import type { EventKind } from "../src/lib/planner.ts";

const ev = (kind: EventKind, start: string, end: string) => ({ kind, start, end });

test("同分类重叠时段合并只算一次", () => {
  const m = kindMinutesOf([ev("study", "09:00", "10:00"), ev("study", "09:30", "10:30")]);
  assert.equal(m.study, 90);
});

test("同分类相邻不重叠按时段相加", () => {
  const m = kindMinutesOf([ev("study", "09:00", "10:00"), ev("study", "10:00", "11:00")]);
  assert.equal(m.study, 120);
});

test("不同分类重叠各自计时", () => {
  const m = kindMinutesOf([ev("study", "09:00", "10:00"), ev("train", "09:30", "10:30")]);
  assert.equal(m.study, 60);
  assert.equal(m.train, 60);
});

test("口径与时间轴一致：end<=start 按 30 分钟计", () => {
  const m = kindMinutesOf([ev("study", "10:00", "10:00")]);
  assert.equal(m.study, 30);
});

test("口径与时间轴一致：裁剪到 06:00–24:00", () => {
  const m = kindMinutesOf([ev("sleep", "05:00", "07:00"), ev("study", "23:00", "23:59")]);
  assert.equal(m.sleep, 60); // 05:00–07:00 裁成 06:00–07:00
  assert.equal(m.study, 59);
});

test("dayMinutes 的 union 是全部日程并集", () => {
  const d = dayMinutes([ev("study", "09:00", "10:00"), ev("train", "09:30", "10:30")]);
  assert.equal(d.union, 90);
  assert.equal(d.byKind.study, 60);
  assert.equal(d.byKind.train, 60);
});

test("空闲 = 清醒轴减去日程并集", () => {
  assert.equal(freeMinutes(0), 1080);
  assert.equal(freeMinutes(90), 1080 - 90);
  assert.equal(freeMinutes(2000), 0); // 不可能超过轴长，防御
});

test("格式化：短格式与全称", () => {
  assert.equal(fmtShort(0), "0m");
  assert.equal(fmtShort(40), "40m");
  assert.equal(fmtShort(60), "1h");
  assert.equal(fmtShort(390), "6.5h");
  assert.equal(fmtFull(40), "40分钟");
  assert.equal(fmtFull(60), "1小时");
  assert.equal(fmtFull(390), "6小时30分");
});

test("环比：上周为 0 时无基准", () => {
  assert.equal(deltaPct(100, 50), 100);
  assert.equal(deltaPct(50, 100), -50);
  assert.equal(deltaPct(100, 0), null);
});

test("dayItems 含课表课程（第 3 周周一有课）", () => {
  const monday = mondayOf("2026-09-14");
  const items = dayItems(monday, [], []);
  assert.ok(items.length > 0, "第 3 周周一应有课");
  assert.ok(items.every((i) => i.kind === "class"));
  const m = dayMinutes(items);
  assert.ok(m.byKind.class > 0);
});
