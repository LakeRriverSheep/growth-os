// 带 .ts 后缀：Node 原生跑单测时才能解析（与 fitness.ts / planner.ts 同一约定）
import { addDays } from "./date.ts";
import type { PlanEvent } from "./planner.ts";

// 日期校验：与 lib/http.isDateStr 同一正则；这里自带一份，避免单测把 next/server 拉进模块图
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isDateStr = (v: string): boolean => DATE_RE.test(v);

/**
 * 语音/文字添加日程（MVP 第一步：文本 → LLM 结构化 ops → 预览确认 → 批量执行）。
 * 这里只放纯逻辑：系统提示词、ops 清洗校验、删除目标匹配 —— 方便单测，不碰 AI 与数据库。
 */

export type VoiceAction = "add" | "del";

export type VoiceOp = {
  action: VoiceAction;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM；del 允许为空 */
  start: string;
  end: string;
  title: string;
  /** add 的日程分类（EventKind），缺省由 /api/events 兜底为 life */
  kind?: string;
  /** del 命中的现有日程 id；没找到就没有这个字段 */
  eventId?: number;
  /** 非空 = 这条有问题，预览里标红、执行时跳过 */
  problem?: string;
};

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const MAX_OPS = 20;
const KINDS = new Set(["class", "train", "study", "meal", "work", "sleep", "fun", "life"]);

function shiftMin(hhmm: string, delta: number): string {
  const m = toMinSafe(hhmm);
  const v = Math.max(0, Math.min(23 * 60 + 59, (m < 0 ? 0 : m) + delta));
  const hh = String(Math.floor(v / 60)).padStart(2, "0");
  const mm = String(v % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

function toMinSafe(hhmm: string): number {
  if (!TIME_RE.test(hhmm)) return -1;
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** 匹配用标题归一化：去空白和常见标点，避免「仰卧起坐」匹配不上「仰卧起坐（器械）」之外的手滑空格 */
function normTitle(t: string): string {
  return t.replace(/[\s，。！!？?、·．.（）()【】\[\]-—_]/g, "").toLowerCase();
}

function dow(date: string): number {
  return new Date(`${date}T12:00:00`).getDay();
}

/** LLM 的系统提示词：把相对时间钉死在「今天」，让模型只输出绝对日期与 HH:MM */
export function voiceSystemPrompt(today: string, weekday: string, now: string): string {
  return [
    '你是「I · 电子版的自己」的日程解析器。把用户的一句中文日程指令解析成结构化操作。',
    `今天是 ${today}（${weekday}），当前时间 ${now}。`,
    '只输出 JSON：{"ops":[{"action":"add","date":"YYYY-MM-DD","start":"HH:MM","end":"HH:MM","title":"...","kind":"life"}]}',
    "规则：",
    "1. action 只有 add（新增）和 del（删除/取消）。",
    "2. 相对日期（今天/明天/后天/大后天/下周X/周X/星期X）以今天为基准推算成绝对日期 YYYY-MM-DD。",
    "3. 「早上6点」= 06:00；「6点半」= 06:30；「做到6点半」表示结束时间 06:30；用户没说结束时间就 end = start + 30 分钟。",
    "4. title 是简短名词短语（去掉「我要做」这类动词壳），比如「仰卧起坐」。",
    "5. kind 从 class/train/study/meal/work/sleep/fun/life 里选一个最贴的（健身动作用 train，吃饭用 meal，上课用 class）；拿不准就 life。",
    "6. 一句话包含多个日程就输出多条 ops，保持用户说的顺序。",
    "7. 删除指令 action=del，date/start/end/title 按用户描述填；时间不确定 start/end 都填 00:00。",
    "8. 只输出 JSON，不要任何解释。",
  ].join("\n");
}

/** LLM 原始输出 → 可预览的 ops：逐条校验，问题写进 problem（预览标红、执行跳过） */
export function normalizeVoiceOps(raw: unknown, today: string): VoiceOp[] {
  const lo = addDays(today, -31);
  const hi = addDays(today, 92);
  const arr = (raw as { ops?: unknown } | null)?.ops;
  if (!Array.isArray(arr)) return [];

  const out: VoiceOp[] = [];
  for (const item of arr.slice(0, MAX_OPS)) {
    const o = (item ?? {}) as Record<string, unknown>;
    const action: VoiceAction = o.action === "del" ? "del" : o.action === "add" ? "add" : "add";
    const date = String(o.date ?? "").trim();
    const title = String(o.title ?? "")
      .trim()
      .slice(0, 60);
    const start = String(o.start ?? "").trim();
    let end = String(o.end ?? "").trim();

    const problems: string[] = [];
    if (o.action !== "add" && o.action !== "del") problems.push("未知操作，已按新增处理");
    if (!isDateStr(date) || date < lo || date > hi) problems.push("日期超出可操作范围（近 1 月 ~ 3 月内）");
    if (!TIME_RE.test(start)) problems.push("开始时间格式不对");

    if (action === "del") {
      if (!TIME_RE.test(end)) end = ""; // del 的时间只是匹配提示，允许为空
    } else if (!TIME_RE.test(end)) {
      end = TIME_RE.test(start) ? shiftMin(start, 30) : ""; // 缺结束时间：按 30 分钟，静默补齐
    } else if (toMinSafe(end) <= toMinSafe(start)) {
      end = TIME_RE.test(start) ? shiftMin(start, 30) : "";
      problems.push("结束不晚于开始，已顺延 30 分钟");
    }
    if (!title) problems.push("缺少标题");
    if (action === "add" && !TIME_RE.test(start)) problems.push("缺少开始时间，执行时会跳过");

    let kind: string | undefined;
    if (action === "add") {
      const k = String(o.kind ?? "").trim();
      if (KINDS.has(k)) kind = k;
    }

    out.push({
      action,
      date,
      start: TIME_RE.test(start) ? start : "",
      end,
      title,
      ...(kind ? { kind } : {}),
      ...(problems.length ? { problem: problems.join("；") } : {}),
    });
  }
  return out;
}

/** 给 del ops 找要删的现有日程：先精确日期+标题，再每周重复（星期几+标题）；找不到写 problem */
export function matchDelEvents(ops: VoiceOp[], events: PlanEvent[]): VoiceOp[] {
  return ops.map((op) => {
    if (op.action !== "del" || op.eventId) return op;
    if (!isDateStr(op.date)) return op;
    const want = normTitle(op.title);
    if (!want) return { ...op, problem: op.problem ?? "缺少标题，没法定位要删的日程" };

    const sameDate = events.filter((e) => e.date === op.date && normTitle(e.title).includes(want));
    const hit = sameDate[0];
    if (hit) return { ...op, eventId: hit.id };

    const weekly = events.find(
      (e) => e.weekly && dow(e.date) === dow(op.date) && normTitle(e.title).includes(want),
    );
    if (weekly) return { ...op, eventId: weekly.id };

    return { ...op, problem: op.problem ?? "没找到要删除的日程" };
  });
}
