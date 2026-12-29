// 日程规划的数据模型 + 时间轴布局算法（纯函数，可单测）
// 时间轴范围：05:00 – 23:00，共 1080 分钟

import { addDays, fromMin, toMin, weekdayCn } from "./date.ts";

export type EventKind =
  | "class"
  | "train"
  | "study"
  | "meal"
  | "work"
  | "sleep"
  | "fun"
  | "life";

export const KIND_LIST: EventKind[] = [
  "class",
  "train",
  "study",
  "meal",
  "work",
  "sleep",
  "fun",
  "life",
];

/**
 * 八个分类的配色。日程块走「实心色块」而不是半透明淡底：
 * 15% 透明的底在纯黑上几乎看不出边界，而且网格线会直接穿透块内部。
 * 实心填充 + 四周 1px 描边 + 左侧 4px 主色条，边界在任何背景上都立得住。
 */
export const KIND_META: Record<
  EventKind,
  {
    label: string;
    /** 高饱和主色：选择器小圆点 + 日程块左侧色条 */
    dot: string;
    /** 选择器选中态 */
    soft: string;
    /** 日程块填充：不透明深色（黑底上边界可见）+ hover 提亮 */
    bg: string;
    /** 日程块四周描边：同色系半透明，负责把块的轮廓勾出来 */
    edge: string;
  }
> = {
  class: {
    label: "课程",
    dot: "bg-sky-400",
    soft: "border-sky-400/70 bg-[#0f3a56] text-sky-50",
    bg: "bg-[#0f3a56] hover:bg-[#154d70]",
    edge: "border-sky-400/40",
  },
  train: {
    label: "训练",
    dot: "bg-emerald-400",
    soft: "border-emerald-400/70 bg-[#0a3f2e] text-emerald-50",
    bg: "bg-[#0a3f2e] hover:bg-[#0d5540]",
    edge: "border-emerald-400/40",
  },
  study: {
    label: "学习",
    dot: "bg-amber-400",
    soft: "border-amber-400/70 bg-[#3e2c08] text-amber-50",
    bg: "bg-[#3e2c08] hover:bg-[#543b0b]",
    edge: "border-amber-400/40",
  },
  meal: {
    label: "饮食",
    dot: "bg-orange-400",
    soft: "border-orange-400/70 bg-[#3d2206] text-orange-50",
    bg: "bg-[#3d2206] hover:bg-[#522e08]",
    edge: "border-orange-400/40",
  },
  work: {
    label: "事业",
    dot: "bg-rose-400",
    soft: "border-rose-400/70 bg-[#4a1226] text-rose-50",
    bg: "bg-[#4a1226] hover:bg-[#5c1730]",
    edge: "border-rose-400/40",
  },
  sleep: {
    label: "睡眠",
    dot: "bg-indigo-400",
    soft: "border-indigo-400/70 bg-[#1e1b4b] text-indigo-50",
    bg: "bg-[#1e1b4b] hover:bg-[#262263]",
    edge: "border-indigo-400/40",
  },
  fun: {
    label: "娱乐",
    dot: "bg-pink-400",
    soft: "border-pink-400/70 bg-[#4a1030] text-pink-50",
    bg: "bg-[#4a1030] hover:bg-[#5c1440]",
    edge: "border-pink-400/40",
  },
  life: {
    label: "生活",
    dot: "bg-violet-400",
    soft: "border-violet-400/70 bg-[#2e1b4a] text-violet-50",
    bg: "bg-[#2e1b4a] hover:bg-[#3d2461]",
    edge: "border-violet-400/40",
  },
};

export function isKind(v: unknown): v is EventKind {
  return typeof v === "string" && (KIND_LIST as string[]).includes(v);
}

/** 一条自己排的日程（课程不在此表，由课表自动生成） */
export type PlanEvent = {
  id: number;
  /** YYYY-MM-DD；weekly=true 时只看它的星期几 */
  date: string;
  start: string;
  end: string;
  title: string;
  kind: EventKind;
  note: string;
  weekly: boolean;
  /** 每周重复的截止日（含，YYYY-MM-DD）；空 = 一直重复。
   *  「从某天起改/删」会把过去那一段的截止日定住，未来那一半另起一条，避免改写历史。 */
  until?: string;
};

// ── 时间轴 ──────────────────────────────────────────────────
export const DAY_START_MIN = 6 * 60; // 06:00
export const DAY_END_MIN = 24 * 60; // 24:00（午夜）
export const DAY_SPAN_MIN = DAY_END_MIN - DAY_START_MIN; // 1080
export const HOURS = Array.from({ length: 18 }, (_, i) => 6 + i); // 6..23（共 18 格）

/** 可视时间范围。默认全天 05:00–23:00；实际渲染时按当周事件裁剪，让格子跟着事件自适应伸缩。 */
export type ViewRange = { startMin: number; endMin: number };
export const FULL_RANGE: ViewRange = { startMin: DAY_START_MIN, endMin: DAY_END_MIN };

function spanOf(range: ViewRange): number {
  return Math.max(1, range.endMin - range.startMin);
}

/** 范围内的整点刻度（含起点，不含终点边界） */
export function hoursInRange(range: ViewRange): number[] {
  const out: number[] = [];
  const first = Math.ceil(range.startMin / 60);
  const last = Math.floor((range.endMin - 1) / 60);
  for (let h = first; h <= last; h++) out.push(h);
  return out;
}

/** 分钟 → 时间轴上的百分比位置（0–100） */
export function pctTop(min: number, range: ViewRange = FULL_RANGE): number {
  return ((min - range.startMin) / spanOf(range)) * 100;
}

/** 时长 → 高度百分比 */
export function pctHeight(startMin: number, endMin: number, range: ViewRange = FULL_RANGE): number {
  return ((endMin - startMin) / spanOf(range)) * 100;
}

function clampMin(min: number): number {
  return Math.max(DAY_START_MIN, Math.min(DAY_END_MIN, min));
}

/** 拖动的落点 → 目标起点（分钟）。
 *  - 对齐到 5 分钟，避免拖出 07:23 这种脏时间；
 *  - 落点离原起点 7 分钟内直接吸附回原起点：横向平拖到另一天就是「同样的时间」；
 *  - 钳制在可视范围内，并保证整块不出界（end ≤ 轴尾）。 */
export function snapDropStart(
  pointerMin: number,
  grabMin: number,
  durMin: number,
  origStartMin: number,
  range: ViewRange = FULL_RANGE,
): number {
  let s = Math.round((pointerMin - grabMin) / 5) * 5;
  if (Math.abs(s - origStartMin) <= 7) s = origStartMin;
  const maxStart = Math.max(range.startMin, range.endMin - durMin);
  return Math.max(range.startMin, Math.min(maxStart, s));
}

/** 点空白新建日程时，默认开始时间的吸附步长：整点或半点 */
export const NEW_START_STEP_MIN = 30;

/** 点时间轴空白处新建日程：默认开始时间（分钟）。按两层规则定：
 *  1) 基准 = 点击位置向下取整到半小时（:00 / :30）——新日程落在「你点的那一格的格头」；
 *  2) 如果上一条日程的结束时间**也落在这同一个半小时格里**（比基准晚、且不晚于点击处），
 *     说明是紧挨着它往后排，就沿用它的结束时间（允许 13:25 这种非整点）。
 *  所以点得离上一条日程很远时不会被拽回它的结束时间，而是按点击处的整点/半点来。
 *  例：上一条 12:00–13:00 → 点 13:05 得 13:00（同一格，紧接）；点 15:20 得 15:00；点 15:40 得 15:30。
 *      上一条 12:00–12:20 → 点 12:25 得 12:20（同一格）；点 12:40 得 12:30。 */
export function defaultNewStart(clickMin: number, prevEndMin: number | null): number {
  const slot = Math.floor(clickMin / NEW_START_STEP_MIN) * NEW_START_STEP_MIN;
  if (prevEndMin !== null && prevEndMin <= clickMin && prevEndMin > slot) return prevEndMin;
  return Math.max(DAY_START_MIN, slot);
}

/** 把 [start,end] 钳到时间轴内；完全在轴外返回 null */
export function axisRange(start: string, end: string): { s: number; e: number } | null {
  let s = toMin(start);
  let e = toMin(end);
  if (Number.isNaN(s)) return null;
  if (Number.isNaN(e) || e <= s) e = s + 30;
  if (e <= DAY_START_MIN || s >= DAY_END_MIN) return null;
  s = clampMin(s);
  e = clampMin(e);
  if (e - s < 10) e = Math.min(DAY_END_MIN, s + 10);
  return { s, e };
}

// ── 重叠布局 ────────────────────────────────────────────────
export type Placed<E> = {
  item: E;
  col: number;
  cols: number;
  /** 连通簇编号：同一次重叠关系里的块共用一个值，供上层决定要不要打包 */
  cluster: number;
};

/** 事件块最小可视高度（px）：短事件也至少撑到能显示「标题 + 起止时间」一行的高度，不再被裁成细条 */
export const MIN_BLOCK_PX = 30;

/** 同一时段重叠到这个数量，就不再并排分列（会窄得看不清），改成打包成一个块，点开看详情 */
export const MERGE_MIN = 3;

/**
 * 同一列里时间上「真正撞到一起」的日程并排摆放。
 * 做法：按开始时间排序 → 贪心分配到第一个空闲子列 → 同一「连通簇」内统一列数。
 *
 * minDurMin（最短可视时长，分钟）用于处理短事件：
 * - 两个相邻短事件：各自视觉时长都被拉长，于是左右分列，而不是上下叠成细条互相盖标题；
 * - 短事件后面跟着一个「有间隔的正常事件」：不挤成窄列。短事件的视觉尾巴对长事件是「良性
 *   重叠」（长事件照旧用真实结束时间找列、DOM 靠后自然盖在短事件空白尾巴之上），
 *   两者都保持整列宽，谁的内容都不被裁。
 */
export function layoutColumn<E extends { start: string; end: string }>(
  items: E[],
  minDurMin = 0,
): Placed<E>[] {
  const list = items
    .map((item) => {
      const s = toMin(item.start);
      let e = toMin(item.end);
      if (Number.isNaN(e) || e <= s) e = s + 30;
      const isShort = minDurMin > 0 && e - s < minDurMin;
      const ve = isShort ? Math.max(e, s + minDurMin) : e; // 视觉终点
      return { item, s, e, ve, isShort };
    })
    .sort((a, b) => a.s - b.s || a.e - b.e);

  const out: Placed<E>[] = [];
  let cluster: { item: E; col: number }[] = [];
  let clusterSeq = 0;
  // 每列两个终点：真实结束（长事件找列用）、视觉终点（短事件找列用）
  let colTrueEnd: number[] = [];
  let colVe: number[] = [];
  let clusterTrueEnd = -1;
  let clusterVe = -1;

  const flush = () => {
    if (!cluster.length) return;
    const cols = Math.max(1, colVe.length);
    const id = clusterSeq++;
    for (const c of cluster) out.push({ item: c.item, col: c.col, cols, cluster: id });
    cluster = [];
    colTrueEnd = [];
    colVe = [];
    clusterTrueEnd = -1;
    clusterVe = -1;
  };

  for (const it of list) {
    // 断簇的判据因长短而异：短事件只要视觉上没碰到簇就断；长事件只认真实时间重叠
    // （短事件的视觉尾巴不算冲突），这样短×长不会被强行并进同一簇。
    const mustFlush =
      cluster.length > 0 && (it.isShort ? it.s >= clusterVe : it.s >= clusterTrueEnd);
    if (mustFlush) flush();

    let col = it.isShort
      ? colVe.findIndex((end) => end <= it.s)
      : colTrueEnd.findIndex((end) => end <= it.s);
    if (col === -1) {
      colTrueEnd.push(it.e);
      colVe.push(it.ve);
      col = colTrueEnd.length - 1;
    } else {
      colTrueEnd[col] = Math.max(colTrueEnd[col], it.e);
      colVe[col] = Math.max(colVe[col], it.ve);
    }
    cluster.push({ item: it.item, col });
    clusterTrueEnd = Math.max(clusterTrueEnd, it.e);
    clusterVe = Math.max(clusterVe, it.ve);
  }
  flush();
  return out;
}

// ── 一天的可视块 ────────────────────────────────────────────
export type DayBlock = {
  key: string;
  /** 有 event = 自己排的（可点开编辑）；null = 课表来的，只读 */
  event: PlanEvent | null;
  title: string;
  /** 第三行：课程的「第1-2节 · 图书馆5楼5机房」，自己排的就是备注 */
  sub: string;
  /** 第二行尾部的角标：课程的「单周 / 双周」 */
  weeks?: string;
  kind: EventKind;
  start: string;
  end: string;
  top: number;
  height: number;
  col: number;
  cols: number;
  /** 打包块：同一时段 ≥ MERGE_MIN 个事件被塞进这一个块里，点开才展开 */
  group?: DayBlock[];
  /** 打包块里的事件数（列表角标用） */
  count?: number;
};

/** "4-18双" → "双周"；每周的课返回空串 */
export function parityLabel(weeks: string): string {
  const m = /(单|双)\s*$/.exec(weeks.trim());
  return m ? `${m[1]}周` : "";
}

/** 每周重复日程的单日例外：某一天把它藏起来、或只改这一天的时间/内容，其他周照旧。
 *  - hide：这一天不显示；
 *  - edit：这一天用 override 里的字段覆盖（可选字段为空表示沿用原事件）；
 *  - move：旧版本只存了起止时间的例外，仍兼容读取。 */
export type EventOverride = {
  event_id: number;
  date: string;
  action: "hide" | "edit" | "move";
  start?: string;
  end?: string;
  title?: string;
  kind?: EventKind;
  note?: string;
};

/** 该日期命中的自定义日程：weekly 的按星期几匹配，其余按日期精确匹配；
 *  被 override 覆盖的那一天会先过滤掉（hide）或替换字段（edit / move）。 */
export function eventsForDate(
  date: string,
  events: PlanEvent[],
  overrides: EventOverride[] = [],
): PlanEvent[] {
  const wd = weekdayCn(date);
  const ov = new Map<number, EventOverride>();
  for (const o of overrides) if (o.date === date) ov.set(o.event_id, o);
  return events
    .filter((e) => {
      if (!e.weekly) return e.date === date;
      if (weekdayCn(e.date) !== wd) return false;
      // 每周重复只从「第一次出现」那天起、到「截止日」为止，不往前/往后无限铺
      if (date < e.date) return false;
      if (e.until && date > e.until) return false;
      return true;
    })
    .filter((e) => ov.get(e.id)?.action !== "hide")
    .map((e) => {
      const o = ov.get(e.id);
      if (!o || o.action === "hide") return e;
      const patch: Partial<PlanEvent> = {};
      if (o.start) patch.start = o.start;
      if (o.end) patch.end = o.end;
      // move 是旧版「只改时间」的例外；edit 才是整条字段覆盖（note 可以改成空串）
      if (o.action === "edit") {
        if (o.title != null) patch.title = o.title;
        if (o.kind) patch.kind = o.kind;
        if (o.note != null) patch.note = o.note;
      }
      return { ...e, ...patch };
    });
}

/** 「从这一天起」修改/删除每周重复日程时的拆段规则：
 *  旧系列保留到 fromDate 前一天（过去不动），新系列从 fromDate 开始。
 *  返回 null 表示不需要拆（fromDate 不在系列中间、或不是同一个星期几、或已超出截止日）。 */
export type SeriesSplit = {
  /** 旧系列新的截止日（含） */
  oldUntil: string;
  /** 新系列的起始日 */
  newDate: string;
  /** 新系列是否仍每周重复 */
  newWeekly: boolean;
  /** 新系列截止日（沿用旧系列的截止日；非 weekly 为 null） */
  newUntil: string | null;
};

export function splitSeriesAt(
  src: { date: string; until?: string; weekly: boolean },
  fromDate: string,
  nextWeekly: boolean,
): SeriesSplit | null {
  if (!src.weekly) return null;
  if (fromDate <= src.date) return null;
  if (weekdayCn(fromDate) !== weekdayCn(src.date)) return null;
  const until = src.until || "";
  if (until && fromDate > until) return null;
  return {
    oldUntil: addDays(fromDate, -1),
    newDate: fromDate,
    newWeekly: nextWeekly,
    newUntil: nextWeekly ? until || null : null,
  };
}

/** 课程 → 可视块（供日历渲染） */
export type CourseLike = {
  id: string;
  name: string;
  place: string;
  teacher: string;
  start: string;
  end: string;
  weeks: string;
  /** 节次，如 "1-2"（课表来的才有） */
  period?: string;
};

/** 把「课程 + 自定义日程」合并成一天的可视块列表，附带并排布局与百分比定位。
 *  hourH：每小时对应的像素高度（日历缩放），用于把 MIN_BLOCK_PX 换算成最短可视时长，
 *  保证短任务也至少显示「标题 + 起止时间」一行，不会被裁成看不见的细条。
 *  range：可视时间范围（默认全天）。传入了裁剪后的范围时，块按该范围定位。 */
export function buildDay(
  date: string,
  courses: CourseLike[],
  events: PlanEvent[],
  hourH = 56,
  range: ViewRange = FULL_RANGE,
  overrides: EventOverride[] = [],
): DayBlock[] {
  type Raw = {
    key: string;
    event: PlanEvent | null;
    title: string;
    sub: string;
    weeks?: string;
    kind: EventKind;
    start: string;
    end: string;
    s: number;
    e: number;
  };

  const raws: Raw[] = [];

  for (const c of courses) {
    const r = axisRange(c.start, c.end);
    if (!r) continue;
    raws.push({
      key: `c:${c.id}`,
      event: null,
      title: c.name,
      sub: [c.period ? `第${c.period}节` : "", c.place || c.teacher].filter(Boolean).join(" · "),
      weeks: parityLabel(c.weeks),
      kind: "class",
      start: c.start,
      end: c.end,
      s: r.s,
      e: r.e,
    });
  }

  for (const e of eventsForDate(date, events, overrides)) {
    const r = axisRange(e.start, e.end);
    if (!r) continue;
    raws.push({
      key: `e:${e.id}`,
      event: e,
      title: e.title,
      sub: e.note,
      kind: e.kind,
      start: e.start,
      end: e.end,
      s: r.s,
      e: r.e,
    });
  }

  raws.sort((a, b) => a.s - b.s || a.e - b.e);

  // 最短可视时长：把 MIN_BLOCK_PX 按小时高度换算成分钟，短事件据此参与重叠判断并撑开高度。
  const minDurMin = Math.ceil((MIN_BLOCK_PX / hourH) * 60);

  const placed = layoutColumn(
    raws.map((r) => ({ start: fromMin(r.s), end: fromMin(r.e), raw: r })),
    minDurMin,
  );

  const span = spanOf(range);

  const blocks: DayBlock[] = placed.map((p) => {
    const raw = p.item.raw;
    const s = raw.s;
    const e = raw.e;
    // 短事件的高度撑到至少 minDurMin：优先向下扩，顶到可视范围底部就把整块上移补足，保证不被裁。
    const visDur = Math.min(minDurMin, span);
    let topMin = s;
    let botMin = Math.min(range.endMin, Math.max(e, s + visDur));
    if (botMin - topMin < visDur) {
      topMin = Math.max(range.startMin, botMin - visDur);
    }
    return {
      key: raw.key,
      event: raw.event,
      title: raw.title,
      sub: raw.sub,
      weeks: raw.weeks,
      kind: raw.kind,
      start: raw.start,
      end: raw.end,
      top: pctTop(topMin, range),
      height: pctHeight(topMin, botMin, range),
      col: p.col,
      cols: p.cols,
    };
  });

  // 把「同时重叠 ≥ MERGE_MIN 个」的簇打包成一个块：
  // 并排分到 3 列以上时每列只剩 1/3 宽，标题全被截断，不如收成一个可点开的块。
  const clusters = new Map<number, DayBlock[]>();
  const clusterCols = new Map<number, number>();
  placed.forEach((p, i) => {
    clusterCols.set(p.cluster, p.cols);
    const arr = clusters.get(p.cluster);
    if (arr) arr.push(blocks[i]);
    else clusters.set(p.cluster, [blocks[i]]);
  });

  const out: DayBlock[] = [];
  for (const [cid, list] of clusters) {
    if ((clusterCols.get(cid) ?? 1) < MERGE_MIN) {
      for (const b of list) out.push(b);
      continue;
    }
    const items = [...list].sort((a, b) => a.top - b.top);
    const top = Math.max(0, Math.min(...items.map((b) => b.top)));
    // 底部钳到 100%：短事件被撑高后可能算到 100 之外，不裁就会顶出列
    const bottom = Math.min(100, Math.max(...items.map((b) => b.top + b.height)));
    const head = items[0];
    const tailMin = Math.max(...items.map((b) => toMin(b.end)));
    const preview = items.map((b) => b.title);
    out.push({
      key: `g:${date}:${cid}`,
      event: null,
      title: `${items.length} 个日程`,
      sub: preview.slice(0, 2).join("、") + (preview.length > 2 ? " 等" : ""),
      kind: head.kind,
      start: head.start,
      end: fromMin(tailMin),
      top,
      height: bottom - top,
      col: 0,
      cols: 1,
      group: items,
      count: items.length,
    });
  }

  return out.sort((a, b) => a.top - b.top);
}
