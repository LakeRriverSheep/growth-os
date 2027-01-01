// 语音/文字添加日程 · 解析纯逻辑单元测试
// 运行：node --experimental-strip-types --test tests/voice.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchDelEvents, normalizeVoiceOps, voiceSystemPrompt } from "../src/lib/voice.ts";
import type { PlanEvent } from "../src/lib/planner.ts";

const today = "2027-01-01";

function ev(partial: Partial<PlanEvent> & { id: number }): PlanEvent {
  return {
    date: "2027-01-02",
    start: "06:00",
    end: "06:30",
    title: "",
    kind: "life",
    note: "",
    weekly: false,
    ...partial,
  };
}

test("语音解析：缺结束时间静默按 30 分钟补齐", () => {
  const ops = normalizeVoiceOps(
    { ops: [{ action: "add", date: "2027-01-02", start: "06:00", end: "", title: "仰卧起坐" }] },
    today,
  );
  assert.equal(ops.length, 1);
  assert.equal(ops[0].end, "06:30");
  assert.equal(ops[0].problem, undefined);
  assert.equal(ops[0].kind, undefined);
});

test("语音解析：结束不晚于开始 → 顺延 30 分钟并标问题", () => {
  const ops = normalizeVoiceOps(
    { ops: [{ action: "add", date: "2027-01-02", start: "06:00", end: "05:00", title: "跑步" }] },
    today,
  );
  assert.equal(ops[0].end, "06:30");
  assert.match(ops[0].problem ?? "", /顺延/);
});

test("语音解析：日期超出范围 / 缺标题 / 缺开始时间 → 标问题", () => {
  const ops = normalizeVoiceOps(
    {
      ops: [
        { action: "add", date: "2026-01-01", start: "06:00", end: "06:30", title: "太远了" },
        { action: "add", date: "2027-01-02", start: "06:00", end: "06:30", title: "" },
        { action: "add", date: "2027-01-02", start: "", end: "06:30", title: "没时间" },
      ],
    },
    today,
  );
  assert.match(ops[0].problem ?? "", /日期超出/);
  assert.match(ops[1].problem ?? "", /缺少标题/);
  assert.match(ops[2].problem ?? "", /缺少开始时间/);
});

test("语音解析：kind 白名单外丢弃；垃圾输入给空数组；最多 20 条", () => {
  const withKind = normalizeVoiceOps(
    { ops: [{ action: "add", date: "2027-01-02", start: "06:00", end: "06:30", title: "卧推", kind: "train" }] },
    today,
  );
  assert.equal(withKind[0].kind, "train");

  const badKind = normalizeVoiceOps(
    { ops: [{ action: "add", date: "2027-01-02", start: "06:00", end: "06:30", title: "卧推", kind: "hack" }] },
    today,
  );
  assert.equal(badKind[0].kind, undefined);

  assert.deepEqual(normalizeVoiceOps("垃圾", today), []);
  assert.deepEqual(normalizeVoiceOps({ ops: "不是数组" }, today), []);

  const many = Array.from({ length: 25 }, (_, i) => ({
    action: "add",
    date: "2027-01-02",
    start: "06:00",
    end: "06:30",
    title: `第${i}条`,
  }));
  assert.equal(normalizeVoiceOps({ ops: many }, today).length, 20);
});

test("语音解析：del 缺时间允许为空，交给匹配", () => {
  const ops = normalizeVoiceOps(
    { ops: [{ action: "del", date: "2027-01-02", start: "00:00", end: "00:00", title: "起床" }] },
    today,
  );
  assert.equal(ops[0].action, "del");
  assert.equal(ops[0].problem, undefined);
});

test("删除匹配：日期+标题包含即命中；标题带空格标点也匹配", () => {
  const events = [ev({ id: 7, title: "仰卧起坐（器械）" })];
  const ops = matchDelEvents(
    normalizeVoiceOps(
      { ops: [{ action: "del", date: "2027-01-02", start: "00:00", end: "00:00", title: "仰卧 起坐" }] },
      today,
    ),
    events,
  );
  assert.equal(ops[0].eventId, 7);
});

test("删除匹配：每周重复的按星期几+标题命中", () => {
  const events = [ev({ id: 9, date: "2026-12-29", title: "雅思听力", weekly: true })]; // 周二锚点
  // 2027-01-05 是周二
  const ops = matchDelEvents(
    normalizeVoiceOps(
      { ops: [{ action: "del", date: "2027-01-05", start: "00:00", end: "00:00", title: "雅思听力" }] },
      today,
    ),
    events,
  );
  assert.equal(ops[0].eventId, 9);
});

test("删除匹配：找不到 → 标问题，不产生 eventId", () => {
  const ops = matchDelEvents(
    normalizeVoiceOps(
      { ops: [{ action: "del", date: "2027-01-02", start: "00:00", end: "00:00", title: "不存在的日程" }] },
      today,
    ),
    [ev({ id: 1, title: "起床" })],
  );
  assert.equal(ops[0].eventId, undefined);
  assert.match(ops[0].problem ?? "", /没找到/);
});

test("系统提示词：包含今天日期与输出格式约束", () => {
  const p = voiceSystemPrompt("2027-01-01", "星期五", "19:30");
  assert.match(p, /2027-01-01/);
  assert.match(p, /星期五/);
  assert.match(p, /19:30/);
  assert.match(p, /只输出 JSON/);
});
